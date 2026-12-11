// -----------------------------------------------------------------------------
// The integration, wired to a Gladys client (the SDK's GladysIntegration, or
// its fake Gladys in the tests).
//
// Life of the integration:
// 1. On connection and on every configuration change: the device kept in
//    /data is published at once, then the inverter is read whole (identity
//    and measurements) and the device published again.
// 2. Every refresh interval (15 s to 5 min), the container's own timer reads
//    the measurements, publishes the states that changed, fires the scene
//    events and nudges the widget. Gladys's onPoll is only a fallback,
//    skipped when the timer just ran (GladysAssistant/Gladys#3198: a device
//    created without should_poll is never polled by Gladys 5.2).
// 3. While the device is not added to Gladys, the inverter is read every 10
//    minutes at most (enough to find it and to fill the widget).
// 4. At night the inverter is off and stops answering: this is normal. The
//    device then shows a power of 0 and the state "Off", and the connection
//    status stays green, unless the inverter has not answered for 24 hours,
//    or has never answered at the address configured.
//
// Logs: info for the life cycle only (start, inverter found, off and back,
// one line per user action); a normal cycle writes debug lines only. The
// password is never written.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { DEFAULT_CONFIG, isConfigured, normalizeConfig } from './config.js';
import { createClient, httpGet } from './saj/client.js';
import { createSajService } from './saj/service.js';
import { buildInverter, deviceName, inverterIds, inverterStates } from './devices/inverter.js';
import { createSceneActions } from './scenes.js';
import { createIssueLog } from './issues.js';
import { createTriggerWatcher, dayOf } from './triggers.js';
import { ActionFailure } from './errors.js';
import { MESSAGES, stateText } from './i18n.js';
import { WIDGET_KEY, buildWidgetContent, noDataContent, notConfiguredContent } from './widgets.js';

export const ACTIONS = { testConnection: 'test_connection' };
export const WIDGETS = [WIDGET_KEY];

// A value that does not change is published again after this delay, so
// Gladys never shows "no recent value" (it does past 48 hours).
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
// The identity page is read again this often (a replaced inverter).
export const REDISCOVERY_MS = 6 * 60 * 60 * 1000;
// Pace of the reads while the device is not added to Gladys.
export const IDLE_READ_MS = 10 * 60 * 1000;
// Silent for longer than this: no longer the night, a real problem.
export const OFFLINE_ALERT_MS = 24 * 60 * 60 * 1000;
// The widget content follows the states: one nudge a minute at most.
const WIDGET_NUDGE_MS = 60 * 1000;

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration or the SDK's fake Gladys
 * @param {{ read: Function, write: Function }} options.store /data
 * @param {Function} [options.transport] HTTP transport (node:http by default)
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 * @param {boolean} [options.timers] run the refresh timer (tests may drive cycles by hand)
 * @param {string} [options.timeZone] defaults to TZ
 */
export function createApp({
  gladys,
  store,
  transport = httpGet,
  logger = createLogger({ name: 'saj' }),
  now = () => Date.now(),
  timers = true,
  timeZone = process.env.TZ || undefined,
}) {
  const issues = createIssueLog(logger);

  let config = normalizeConfig(DEFAULT_CONFIG);
  let service = null;
  let triggers = null;
  let timer = null;
  let stopped = false;
  let running = null; // the cycle in progress
  let generation = 0; // bumped at each configuration
  let lastNudgeAt = -Infinity;
  let lastStatus = null;

  // The inverter, as this run sees it.
  let online = false; // answered at the last attempt
  let failure = null; // { kind, message } of the last failed attempt
  let offlineSince = null; // when it stopped answering
  let discoveredAt = -Infinity;
  let lastAttemptAt = -Infinity;
  let publishError = null;

  // --- Helpers --------------------------------------------------------------------

  const inventory = () => service?.inventory ?? null;

  /** The device (if the user added it) and its feature ids. */
  function createdOnGladys() {
    const features = new Set();
    if (!inventory()) {
      return { device: null, features };
    }
    const id = inverterIds(gladys, inventory()).device;
    const device = (gladys.devices ?? []).find((entry) => entry.external_id === id) ?? null;
    for (const feature of device?.features ?? []) {
      features.add(feature.external_id);
    }
    return { device, features };
  }

  /** The last reading is from a previous day (the day's counters restart). */
  function newDay() {
    const fetchedAt = service?.snapshot?.fetchedAt ?? service?.lastSeenAt;
    return fetchedAt !== null && fetchedAt !== undefined
      ? dayOf(fetchedAt, timeZone) !== dayOf(now(), timeZone)
      : false;
  }

  // --- Connection status --------------------------------------------------------

  function currentStatus() {
    if (config.invalidHost) {
      return { connected: false, message: MESSAGES.invalidHost };
    }
    if (!isConfigured(config)) {
      return { connected: false, message: MESSAGES.notConfigured };
    }
    if (publishError) {
      return { connected: false, message: MESSAGES.publishFailed(publishError) };
    }
    if (online) {
      return { connected: true };
    }
    if (!failure) {
      return null; // not tried yet
    }
    if (failure.kind === 'auth') {
      return { connected: false, message: MESSAGES.authFailed };
    }
    if (failure.kind === 'protocol' || failure.kind === 'http') {
      return { connected: false, message: MESSAGES.badAnswer(failure.message) };
    }
    // Network: the night, unless it lasts.
    if (!inventory()) {
      return { connected: false, message: MESSAGES.unreachable(failure.message) };
    }
    const silentSince = service.lastSeenAt ?? offlineSince ?? now();
    if (now() - silentSince >= OFFLINE_ALERT_MS) {
      return { connected: false, message: MESSAGES.offlineLong };
    }
    return { connected: true };
  }

  async function refreshStatus() {
    const status = currentStatus();
    const key = JSON.stringify(status);
    if (!status || key === lastStatus) {
      return;
    }
    lastStatus = key;
    await gladys.setConnectionStatus(status.connected, status.message).catch((err) => {
      logger.debug(`Connection status not sent (${err.message})`);
    });
  }

  // --- Devices, states, widget ------------------------------------------------------

  async function publishDevice() {
    if (!inventory()) {
      return;
    }
    try {
      await gladys.publishDiscoveredDevices([buildInverter(gladys, inventory(), config)]);
      issues.ok('publish', 'Device accepted by Gladys again');
      publishError = null;
    } catch (err) {
      issues.fail('publish', `Gladys refused the device (${err.message})`);
      publishError = err.message;
    }
    await refreshStatus();
  }

  async function publishStates() {
    const { features } = createdOnGladys();
    if (!inventory() || features.size === 0) {
      return;
    }
    if (online && !service.snapshot) {
      return;
    }
    // A refused login or a wrong page is not the night: no "Off", no false 0.
    if (!online && failure && failure.kind !== 'network') {
      return;
    }
    const states = inverterStates(gladys, inventory(), {
      reading: service.snapshot,
      online,
      newDay: newDay(),
      config,
    }).filter((state) => features.has(state.device_feature_external_id));
    try {
      const { count } = await gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      issues.ok('states', 'States accepted by Gladys again');
      logger.debug(`${count} state(s) published out of ${states.length}`);
    } catch (err) {
      issues.fail('states', `States not published (${err.message})`);
    }
  }

  let lastTransport = null;

  /** The badge of the device: local, or unreachable while the inverter is off. */
  async function publishTransport(force = false) {
    const { device } = createdOnGladys();
    const transportNow = online ? 'local' : 'unreachable';
    if (!device || (!force && transportNow === lastTransport)) {
      return;
    }
    lastTransport = transportNow;
    await gladys
      .publishTransports([{ external_id: device.external_id, transport: transportNow }])
      .catch((err) => logger.debug(`Transport badge not sent (${err.message})`));
  }

  function nudgeWidget(force = false) {
    if (!force && now() - lastNudgeAt < WIDGET_NUDGE_MS) {
      return;
    }
    lastNudgeAt = now();
    try {
      // Synchronous, fire and forget: dropped by the SDK while disconnected.
      gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget nudge not sent (${err.message})`);
    }
  }

  // --- Reading the inverter ---------------------------------------------------------

  /**
   * One exchange with the inverter: identity + measurements when due, the
   * measurements otherwise. Never throws: the failure is kept in `failure`.
   * @returns {Promise<boolean>} true when the inverter answered
   */
  async function readInverter() {
    const mine = generation;
    const current = service;
    lastAttemptAt = now();
    const wasOnline = online;
    let changed;
    try {
      if (!current.inventory || !current.snapshot || now() - discoveredAt >= REDISCOVERY_MS) {
        ({ changed } = await current.discover());
        discoveredAt = now();
      } else {
        ({ changed } = await current.refresh());
      }
    } catch (err) {
      if (mine !== generation) return false;
      const kind = err.kind ?? 'network';
      failure = { kind, message: err.message };
      if (online || offlineSince === null) {
        offlineSince = now();
      }
      online = false;
      if (wasOnline) {
        await current.wentOffline();
      }
      if (kind === 'network') {
        // Expected every evening: one line, the morning brings the other.
        issues.fail('inverter', `The SAJ inverter does not answer (${err.message})`);
      } else {
        issues.fail('inverter', `The SAJ inverter answered wrongly (${err.message})`);
      }
      await publishTransport();
      await refreshStatus();
      return false;
    }
    if (mine !== generation) return false;
    failure = null;
    online = true;
    offlineSince = null;
    if (changed || !wasOnline) {
      const { inventory: inv } = current;
      if (changed) {
        logger.info(
          `SAJ inverter found: ${deviceName(inv, 'en')} (${inv.connection}), ` +
            `PV input(s) ${inv.pvInputs.join(', ') || 'none'}`,
        );
      }
      issues.ok('inverter', 'The SAJ inverter answers again');
    }
    // A refused publication is tried again at each cycle.
    if (changed || publishError) {
      await publishDevice();
    }
    await publishTransport();
    await refreshStatus();
    return true;
  }

  // --- The cycle -------------------------------------------------------------------

  async function runCycle({ force = false } = {}) {
    if (!service || gladys.connected === false) {
      logger.debug('Cycle skipped (not configured or Gladys unreachable)');
      return;
    }
    const added = Boolean(createdOnGladys().device);
    if (!added && !force && inventory() && now() - lastAttemptAt < IDLE_READ_MS) {
      logger.debug('SAJ inverter not added to Gladys yet: read skipped');
      return;
    }
    const answered = await readInverter();
    await publishStates();
    await triggers.evaluate({
      inventory: inventory(),
      reading: answered ? service.snapshot : null,
      offlineSince,
      config,
    });
    nudgeWidget();
  }

  /** One cycle at a time: a caller arriving during a cycle waits for it. */
  function cycle(options) {
    if (!running) {
      running = runCycle(options)
        .catch((err) => logger.error(`Refresh cycle failed (${err.message})`))
        .finally(() => {
          running = null;
        });
    }
    return running;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped || !service) {
      return;
    }
    timer = setTimeout(async () => {
      timer = null;
      await cycle();
      schedule();
    }, config.pollIntervalMs);
  }

  // --- Configuration -------------------------------------------------------------

  async function applyConfig(raw) {
    await running;
    generation += 1;
    config = normalizeConfig(raw ?? {});
    lastStatus = null; // said again after a (re)connection or a save
    online = false;
    failure = null;
    offlineSince = null;
    discoveredAt = -Infinity;
    lastAttemptAt = -Infinity;
    clearTimeout(timer);
    timer = null;
    if (!isConfigured(config)) {
      service = null;
      logger.info(
        config.invalidHost ? 'Invalid inverter address' : 'Waiting for the address of the inverter',
      );
      await refreshStatus();
      return;
    }
    const client = createClient({
      baseUrl: config.baseUrl,
      connection: config.connection,
      username: config.username,
      password: config.password,
      transport,
    });
    service = createSajService({ client, host: config.host, store, now });
    triggers = createTriggerWatcher({ gladys, logger, now, timeZone });
    // Known from a previous run: its device is there even at night.
    if (await service.load()) {
      await publishDevice();
    }
    await cycle({ force: true });
    await refreshStatus();
    schedule();
  }

  const sceneActions = createSceneActions({
    config: () => config,
    current: () => ({
      inventory: inventory(),
      snapshot: service?.snapshot ?? null,
      online,
      newDay: newDay(),
    }),
  });

  // --- Handlers --------------------------------------------------------------------

  const handlers = {
    async scanRequest() {
      logger.info('Discovery requested from Gladys');
      if (service) {
        discoveredAt = -Infinity;
        await cycle({ force: true });
      }
      await publishDevice();
    },

    /** The core's onPoll: a fallback, skipped while the timer is on time. */
    async poll(device) {
      if (!inventory() || device.external_id !== inverterIds(gladys, inventory()).device) {
        return;
      }
      const age = now() - lastAttemptAt;
      if (age < config.pollIntervalMs * 0.9) {
        logger.debug(`onPoll: read ${age} ms ago, skipped`);
        return;
      }
      await cycle();
    },

    /** A device was just added (or updated): Gladys needs all its states now. */
    async deviceChanged(device) {
      if (!inventory() || device.external_id !== inverterIds(gladys, inventory()).device) {
        return;
      }
      // The SDK forgot this device's published values: everything goes again.
      await publishStates();
      await publishTransport(true);
      nudgeWidget(true);
    },

    async testConnection() {
      logger.info('Action: test the connection');
      if (!service) {
        throw new ActionFailure(config.invalidHost ? MESSAGES.invalidHost : MESSAGES.notConfigured);
      }
      await running;
      discoveredAt = -Infinity;
      await cycle({ force: true });
      if (!online) {
        const status = currentStatus();
        const message =
          failure?.kind === 'network'
            ? MESSAGES.unreachable(failure.message)
            : (status?.message ?? MESSAGES.unreachable('?'));
        throw new ActionFailure(message);
      }
      const inv = inventory();
      return MESSAGES.found({
        name: deviceName(inv, config.language),
        serial: inv.serial,
        power: service.snapshot.power,
        state: stateText(service.snapshot.state, service.snapshot.stateText),
      });
    },

    async widgetGet({ settings } = {}) {
      if (!service) {
        return notConfiguredContent();
      }
      const { features } = createdOnGladys();
      if (!inventory() || !service.snapshot) {
        return noDataContent();
      }
      return buildWidgetContent({
        gladys,
        inventory: inventory(),
        snapshot: service.snapshot,
        online,
        newDay: newDay(),
        created: features,
        settings: settings ?? {},
        timeZone,
      });
    },

    sceneActions,
  };

  return {
    handlers,
    get config() {
      return config;
    },
    get service() {
      return service;
    },
    get online() {
      return online;
    },
    cycle,

    /** Register every handler on the Gladys client (before connect()). */
    register() {
      gladys.onScanRequest(() => handlers.scanRequest());
      gladys.onPoll((device) => handlers.poll(device));
      gladys.onDeviceCreated((device) => handlers.deviceChanged(device));
      gladys.onDeviceUpdated((device) => handlers.deviceChanged(device));
      // The widget is bound to the device's features: drop them at once.
      gladys.onDeviceDeleted(() => nudgeWidget(true));
      gladys.onAction(ACTIONS.testConnection, () => handlers.testConnection());
      gladys.onWidgetGet(WIDGET_KEY, (request) => handlers.widgetGet(request));
      for (const [key, handler] of Object.entries(sceneActions)) {
        gladys.onSceneAction(key, (fields) => handler(fields));
      }
      gladys.onConfigUpdated(async (raw) => {
        logger.info('Configuration updated');
        await applyConfig(raw);
      });
      gladys.on('connected', async () => {
        try {
          await applyConfig(await gladys.getConfig());
        } catch (err) {
          logger.error(`Initialization failed (${err.message})`);
        }
      });
    },

    async stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
      await running;
    },
  };
}
