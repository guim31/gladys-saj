// -----------------------------------------------------------------------------
// A whole integration under test: the app wired to the SDK's fake Gladys and
// to a fake SAJ module, a clock the test moves, an in-memory /data and a
// logger that records every line.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../../src/app.js';
import { createMemoryStore } from '../../src/store.js';
import { SYSTEMS, TEST_PASSWORD, TEST_USER, createFakeSaj } from './fakeSaj.js';

export const TEST_HOST = '192.0.2.10';
// A summer afternoon in Paris (14:00 local), panels producing.
export const AFTERNOON = Date.parse('2026-06-21T12:00:00Z');

/** A logger recording its lines: `{ level, text }`. */
export function createRecordingLogger() {
  const lines = [];
  const write =
    (level) =>
    (...args) =>
      lines.push({
        level,
        text: args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '),
      });
  const logger = {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    child: () => logger,
  };
  return { logger, lines, at: (level) => lines.filter((line) => line.level === level) };
}

export function createClock(start = AFTERNOON) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/**
 * @param {object} [options]
 * @param {string} [options.system] a key of SYSTEMS
 * @param {object} [options.config] config values
 * @param {boolean} [options.night] the inverter is off from the start
 * @param {boolean} [options.create] the user adds the discovered device
 * @param {boolean} [options.timers] run the app's refresh timer
 * @param {object} [options.store]
 * @param {object} [options.clock]
 */
export async function createWorld({
  system = 'ethernet_sununo',
  config = {},
  night = false,
  create = true,
  timers = false,
  store = createMemoryStore(),
  clock = createClock(),
} = {}) {
  const saj = createFakeSaj(system, { night });
  const logs = createRecordingLogger();
  const gladys = createFakeGladys({
    config: {
      host: TEST_HOST,
      connection: SYSTEMS[system].connection,
      username: TEST_USER,
      password: TEST_PASSWORD,
      ...config,
    },
  });
  const app = createApp({
    gladys,
    store,
    transport: saj.transport,
    logger: logs.logger,
    now: clock.now,
    timers,
    timeZone: 'Europe/Paris',
  });
  app.register();
  await gladys.connect();
  if (create) {
    for (const device of gladys.fake.discoveredDevices) {
      await gladys.fake.deviceCreated(device);
    }
  }
  return {
    gladys,
    app,
    saj,
    logs,
    clock,
    store,
    /** The published inverter device. */
    get device() {
      return gladys.fake.discoveredDevices.at(-1);
    },
    /** The last state of a feature of the inverter, by key. */
    state(key) {
      return gladys.fake.lastState(`${gladys.fake.discoveredDevices.at(-1).external_id}:${key}`);
    },
  };
}
