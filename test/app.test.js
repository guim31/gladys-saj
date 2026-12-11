// -----------------------------------------------------------------------------
// The whole integration against the SDK's fake Gladys and a fake SAJ module:
// discovery, states, the night, the connection status, the action, the scene
// action, the scene triggers, the widget and the logs.
// -----------------------------------------------------------------------------

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createMemoryStore } from '../src/store.js';
import { IDLE_READ_MS, OFFLINE_ALERT_MS } from '../src/app.js';
import { OFF_CONFIRM_MS } from '../src/triggers.js';
import { MESSAGES } from '../src/i18n.js';
import { createWorld } from './helpers/world.js';

const DEVICE = 'ext:test-integration:inverter:H1S2502J2001E00001';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const OFF_FR = 'Éteint (nuit ou sans réponse)';

test('discovery: one device keyed on the serial number, all its states once added', async () => {
  const w = await createWorld();
  try {
    assert.equal(w.device.external_id, DEVICE);
    assert.equal(w.device.name, 'SAJ Sununo Plus 5K-M');
    assert.equal(w.state('power'), 4986);
    assert.equal(w.state('energy_today'), 14.7);
    assert.equal(w.state('energy_total'), 2340.2);
    assert.equal(w.state('pv2_voltage'), 343.2);
    assert.equal(w.state('temperature'), 46.8);
    assert.equal(w.state('state'), 'En production');
    assert.deepEqual(w.gladys.fake.connectionStatus, { connected: true });
    assert.equal(w.gladys.fake.transports.at(-1).transport, 'local');
    assert.ok(w.gladys.fake.widgetRefreshes.includes('solar_production'));
  } finally {
    await w.app.stop();
  }
});

test('a normal cycle publishes only the changes and writes nothing at info level', async () => {
  const w = await createWorld();
  try {
    const before = w.gladys.fake.states.length;
    const infoBefore = w.logs.at('info').length;
    w.clock.advance(30 * 1000);
    w.saj.setData('p-ac', '5100');
    await w.app.cycle();
    const sent = w.gladys.fake.states.slice(before);
    assert.deepEqual(
      sent.map((s) => s.device_feature_external_id),
      [`${DEVICE}:power`],
    );
    assert.equal(w.logs.at('info').length, infoBefore);
    assert.equal(w.logs.at('warn').length, 0);
  } finally {
    await w.app.stop();
  }
});

test('the container timer refreshes the device without any onPoll', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const w = await createWorld({ timers: true, config: { poll_interval: '15' } });
  try {
    const requests = w.saj.requests.length;
    w.saj.setData('p-ac', '3000');
    mock.timers.tick(15 * 1000);
    // Let the cycle's promises settle.
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.ok(w.saj.requests.length > requests, 'the timer read the inverter');
    assert.equal(w.state('power'), 3000);
  } finally {
    await w.app.stop();
    mock.timers.reset();
  }
});

test('onPoll is a fallback: skipped right after a cycle', async () => {
  const w = await createWorld();
  try {
    const requests = w.saj.requests.length;
    await w.gladys.fake.poll(w.device);
    assert.equal(w.saj.requests.length, requests);
    w.clock.advance(MINUTE);
    await w.gladys.fake.poll(w.device);
    assert.equal(w.saj.requests.length, requests + 1);
  } finally {
    await w.app.stop();
  }
});

test('night: power 0, state off, status still green, one warning and one line back', async () => {
  const w = await createWorld();
  try {
    w.saj.night = true;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(w.state('power'), 0);
    assert.equal(w.state('pv1_voltage'), 0);
    assert.equal(w.state('state'), OFF_FR);
    // The day's production stays until midnight.
    assert.equal(w.state('energy_today'), 14.7);
    assert.deepEqual(w.gladys.fake.connectionStatus, { connected: true });
    assert.equal(w.gladys.fake.transports.at(-1).transport, 'unreachable');
    assert.equal(w.logs.at('warn').length, 1);

    w.saj.night = false;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(w.state('power'), 4986);
    assert.equal(w.gladys.fake.transports.at(-1).transport, 'local');
    assert.ok(w.logs.at('info').some((l) => /answers again/.test(l.text)));
  } finally {
    await w.app.stop();
  }
});

test('night past midnight: the day production starts again at 0', async () => {
  const w = await createWorld();
  try {
    w.saj.night = true;
    w.clock.advance(8 * HOUR); // 22:00 in Paris
    await w.app.cycle();
    assert.equal(w.state('energy_today'), 14.7);
    w.clock.advance(3 * HOUR); // 01:00 the next day
    await w.app.cycle();
    assert.equal(w.state('energy_today'), 0);
    // Never a lifetime counter at 0.
    assert.equal(w.state('energy_total'), 2340.2);
  } finally {
    await w.app.stop();
  }
});

test('silent for 24 hours: the connection status turns red', async () => {
  const w = await createWorld();
  try {
    w.saj.night = true;
    w.clock.advance(OFFLINE_ALERT_MS - MINUTE);
    await w.app.cycle();
    assert.deepEqual(w.gladys.fake.connectionStatus, { connected: true });
    w.clock.advance(2 * MINUTE);
    await w.app.cycle();
    assert.deepEqual(w.gladys.fake.connectionStatus, {
      connected: false,
      message: MESSAGES.offlineLong,
    });
  } finally {
    await w.app.stop();
  }
});

test('installed at night: no device, an explaining status, found in the morning', async () => {
  const w = await createWorld({ night: true });
  try {
    assert.equal(w.gladys.fake.discoveredDevices.length, 0);
    const status = w.gladys.fake.connectionStatus;
    assert.equal(status.connected, false);
    assert.match(status.message.fr, /lever du soleil/);
    w.saj.night = false;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(w.gladys.fake.discoveredDevices.length, 1);
    assert.deepEqual(w.gladys.fake.connectionStatus, { connected: true });
  } finally {
    await w.app.stop();
  }
});

test('restarted at night: the device comes back from /data, its states say off', async () => {
  const store = createMemoryStore();
  const day = await createWorld({ store });
  await day.app.stop();
  assert.ok(store.files.has('inventory'));
  assert.doesNotMatch(store.files.get('inventory'), /admin/);
  const night = await createWorld({ store, night: true });
  try {
    assert.equal(night.device.external_id, DEVICE);
    assert.equal(night.device.features.length, day.device.features.length);
    assert.equal(night.state('power'), 0);
    assert.equal(night.state('state'), OFF_FR);
    assert.deepEqual(night.gladys.fake.connectionStatus, { connected: true });
  } finally {
    await night.app.stop();
  }
});

test('Wi-Fi: a refused password turns the status red and fails the test action', async () => {
  const w = await createWorld({ system: 'wifi_short', config: { password: 'wrong' } });
  try {
    assert.equal(w.gladys.fake.discoveredDevices.length, 0);
    assert.deepEqual(w.gladys.fake.connectionStatus, {
      connected: false,
      message: MESSAGES.authFailed,
    });
    const ack = await w.gladys.fake.action('test_connection');
    assert.equal(ack.success, false);
    assert.match(ack.error.fr, /mot de passe/);
  } finally {
    await w.app.stop();
  }
});

test('Wi-Fi: empty login fields use the factory admin / admin', async () => {
  const w = await createWorld({ system: 'wifi_long', config: { username: '', password: '' } });
  try {
    assert.equal(w.gladys.fake.discoveredDevices.length, 1);
    assert.equal(w.state('power'), 4963);
  } finally {
    await w.app.stop();
  }
});

test('the wrong module type: a status that says to check it', async () => {
  const w = await createWorld({ system: 'ethernet_sununo', config: { connection: 'wifi' } });
  try {
    const status = w.gladys.fake.connectionStatus;
    assert.equal(status.connected, false);
    assert.match(status.message.fr, /type de connexion/);
  } finally {
    await w.app.stop();
  }
});

test('not configured, or an invalid address: red status, the action fails in red', async () => {
  const w = await createWorld({ config: { host: '' } });
  try {
    assert.deepEqual(w.gladys.fake.connectionStatus, {
      connected: false,
      message: MESSAGES.notConfigured,
    });
    const ack = await w.gladys.fake.action('test_connection');
    assert.equal(ack.success, false);
    assert.equal(ack.error.fr, MESSAGES.notConfigured.fr);
    await w.gladys.fake.configUpdated({ host: 'https://192.0.2.10' });
    assert.equal(w.gladys.fake.connectionStatus.message.fr, MESSAGES.invalidHost.fr);
  } finally {
    await w.app.stop();
  }
});

test('test the connection: green with the model, red at night', async () => {
  const w = await createWorld();
  try {
    const ok = await w.gladys.fake.action('test_connection');
    assert.equal(ok.success, true);
    assert.equal(
      ok.data.message.fr,
      'SAJ Sununo Plus 5K-M trouvé (numéro de série H1S2502J2001E00001) : 4986 W, En production.',
    );
    w.saj.night = true;
    const ko = await w.gladys.fake.action('test_connection');
    assert.equal(ko.success, false);
    assert.match(ko.error.fr, /ne répond pas/);
  } finally {
    await w.app.stop();
  }
});

test('scene action read_production: the figures, off at night, red without data', async () => {
  const w = await createWorld();
  try {
    const day = await w.gladys.fake.sceneAction('read_production', {});
    assert.equal(day.success, true);
    assert.deepEqual(day.data.outputs, {
      power: 4986,
      energy_today: 14.7,
      energy_total: 2340.2,
      state: 'En production',
      online: true,
    });
    w.saj.night = true;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    const night = await w.gladys.fake.sceneAction('read_production', {});
    assert.equal(night.data.outputs.power, 0);
    assert.equal(night.data.outputs.online, false);
    assert.equal(night.data.outputs.state, OFF_FR);
  } finally {
    await w.app.stop();
  }
  const empty = await createWorld({ night: true });
  try {
    const ack = await empty.gladys.fake.sceneAction('read_production', {});
    assert.equal(ack.success, false);
    assert.match(ack.error.fr, /Aucune lecture/);
  } finally {
    await empty.app.stop();
  }
});

test('trigger inverter_fault: on the change only, never on the first reading', async () => {
  const w = await createWorld();
  try {
    const faults = () => w.gladys.fake.sceneEvents.filter((e) => e.key === 'inverter_fault');
    w.saj.setData('state', 'Fault');
    w.clock.advance(MINUTE);
    await w.app.cycle();
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(faults().length, 1);
    assert.deepEqual(faults()[0].data, { device: w.device.external_id, state: 'En défaut' });
    assert.equal(w.state('state'), 'En défaut');
  } finally {
    await w.app.stop();
  }
  // Already in fault when the integration starts: no event.
  const started = await createWorld({ system: 'wifi_short' });
  try {
    started.saj.setData(22, 3);
    await started.gladys.fake.configUpdated(started.gladys.fake.config);
    assert.equal(started.gladys.fake.sceneEvents.length, 0);
  } finally {
    await started.app.stop();
  }
});

test('trigger production_ended: once a day, after 15 minutes off, not for a short cut', async () => {
  const w = await createWorld();
  try {
    const ended = () => w.gladys.fake.sceneEvents.filter((e) => e.key === 'production_ended');
    // A 10-minute cut at 14:00: nothing.
    w.saj.night = true;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    w.clock.advance(10 * MINUTE);
    await w.app.cycle();
    w.saj.night = false;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(ended().length, 0);
    // The evening.
    w.saj.setData('e-today', '21.35');
    w.saj.setData('p-ac', '5480');
    w.clock.advance(MINUTE);
    await w.app.cycle();
    w.saj.night = true;
    w.clock.advance(5 * HOUR);
    await w.app.cycle();
    w.clock.advance(OFF_CONFIRM_MS);
    await w.app.cycle();
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(ended().length, 1);
    assert.deepEqual(ended()[0].data, {
      device: w.device.external_id,
      energy_today: 21.35,
      peak_power: 5480,
    });
    assert.equal(w.logs.at('info').filter((l) => /found/.test(l.text)).length, 1);
  } finally {
    await w.app.stop();
  }
});

test('widget: bound to the features once added, cached values before, settings honoured', async () => {
  const w = await createWorld();
  try {
    const ack = await w.gladys.fake.widgetGet('solar_production', { language: 'fr' });
    assert.equal(ack.success, true);
    validateWidgetContent(ack.data.content);
    const types = ack.data.content.components.map((c) => c.type);
    assert.deepEqual(types, ['value', 'value', 'value', 'chart', 'status']);
    const ids = new Set(w.device.features.map((f) => f.external_id));
    for (const component of ack.data.content.components) {
      if (component.device_feature) assert.ok(ids.has(component.device_feature));
      for (const id of component.device_features ?? []) assert.ok(ids.has(id));
    }
    const hidden = await w.gladys.fake.widgetGet('solar_production', {
      settings: { hide_chart: true, hide_details: true },
    });
    assert.deepEqual(
      hidden.data.content.components.map((c) => c.type),
      ['value', 'value', 'value'],
    );
  } finally {
    await w.app.stop();
  }
  const notAdded = await createWorld({ create: false, system: 'wifi_short' });
  try {
    const ack = await notAdded.gladys.fake.widgetGet('solar_production', {});
    validateWidgetContent(ack.data.content);
    assert.equal(ack.data.content.components[0].value, 467);
    assert.ok(!ack.data.content.components.some((c) => c.type === 'chart'));
  } finally {
    await notAdded.app.stop();
  }
  const empty = await createWorld({ config: { host: '' } });
  try {
    const ack = await empty.gladys.fake.widgetGet('solar_production', {});
    validateWidgetContent(ack.data.content);
    assert.equal(ack.data.content.components[0].type, 'text');
  } finally {
    await empty.app.stop();
  }
});

test('a device not added yet is read every 10 minutes at most', async () => {
  const w = await createWorld({ create: false });
  try {
    const requests = w.saj.requests.length;
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(w.saj.requests.length, requests);
    w.clock.advance(IDLE_READ_MS);
    await w.app.cycle();
    assert.equal(w.saj.requests.length, requests + 1);
  } finally {
    await w.app.stop();
  }
});

test('onDeviceCreated publishes every state again, even unchanged', async () => {
  const w = await createWorld();
  try {
    const before = w.gladys.fake.states.length;
    await w.gladys.fake.deviceCreated(w.device);
    assert.equal(w.gladys.fake.states.length - before, w.device.features.length);
  } finally {
    await w.app.stop();
  }
});

test('restarted at night: the widget and the scene action show the last reading, off', async () => {
  const store = createMemoryStore();
  const day = await createWorld({ store });
  day.saj.night = true;
  day.clock.advance(MINUTE);
  await day.app.cycle();
  await day.app.stop();
  const night = await createWorld({ store, night: true });
  try {
    const widget = await night.gladys.fake.widgetGet('solar_production', {});
    validateWidgetContent(widget.data.content);
    assert.notEqual(widget.data.content.components[0].type, 'text');
    const read = await night.gladys.fake.sceneAction('read_production', {});
    assert.equal(read.success, true);
    assert.equal(read.data.outputs.online, false);
    assert.equal(read.data.outputs.energy_today, 14.7);
  } finally {
    await night.app.stop();
  }
});

test('another address saved at night: the old inverter is not reused, the status is red', async () => {
  const store = createMemoryStore();
  const day = await createWorld({ store });
  await day.app.stop();
  const night = await createWorld({ store, night: true, config: { host: '192.0.2.99' } });
  try {
    assert.equal(night.gladys.fake.discoveredDevices.length, 0);
    assert.equal(night.gladys.fake.connectionStatus.connected, false);
  } finally {
    await night.app.stop();
  }
});

test('a refused login is not the night: no "Off" state, no false 0', async () => {
  const w = await createWorld({ system: 'wifi_short' });
  try {
    w.saj.expectedAuth = 'Basic other';
    w.clock.advance(MINUTE);
    await w.app.cycle();
    assert.equal(w.state('power'), 467);
    assert.equal(w.state('state'), 'En production');
    assert.equal(w.gladys.fake.connectionStatus.message.fr, MESSAGES.authFailed.fr);
  } finally {
    await w.app.stop();
  }
});

test('a device refused by Gladys is published again at the next cycle', async () => {
  const w = await createWorld({ create: false });
  try {
    let calls = 0;
    // Simulate a refusal: the next publication fails once.
    const original = w.gladys.publishDiscoveredDevices.bind(w.gladys);
    let fail = true;
    w.gladys.publishDiscoveredDevices = async (devices) => {
      calls += 1;
      if (fail) {
        fail = false;
        throw new Error('Request failed with status code 500');
      }
      return original(devices);
    };
    await w.gladys.fake.scanRequest();
    assert.equal(w.gladys.fake.connectionStatus.connected, false);
    w.clock.advance(IDLE_READ_MS);
    await w.app.cycle();
    assert.equal(calls, 2);
    assert.deepEqual(w.gladys.fake.connectionStatus, { connected: true });
  } finally {
    await w.app.stop();
  }
});
