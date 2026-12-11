// -----------------------------------------------------------------------------
// The page parsers, on the fixtures of real (anonymized) modules.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ethernetState,
  parseEthernetData,
  parseEthernetInfo,
  parseWifiData,
  parseWifiInfo,
  toNumber,
} from '../src/saj/parse.js';
import { fixture } from './helpers/fakeSaj.js';

test('Ethernet, single phase: every value, one current per input', () => {
  const r = parseEthernetData(fixture('ethernet_sununo_data.xml'));
  assert.equal(r.power, 4986);
  assert.equal(r.energyToday, 14.7);
  assert.equal(r.energyTotal, 2340.2);
  assert.equal(r.hoursTotal, 2267.4);
  assert.equal(r.temperature, 46.8);
  assert.equal(r.gridVoltage, 243);
  assert.equal(r.maxPowerToday, 5012);
  assert.equal(r.state, 'normal');
  assert.equal(r.stateText, 'Normal');
  assert.deepEqual(r.pv, {
    1: { voltage: 316.4, current: 9.43 },
    2: { voltage: 343.2, current: 7.76 },
  });
});

test('Ethernet, three phases: currents per string summed, "-" inputs left out', () => {
  const r = parseEthernetData(fixture('ethernet_suntrio_data.xml'));
  assert.equal(r.power, 4963);
  assert.equal(r.gridVoltage, 244);
  assert.deepEqual(Object.keys(r.pv), ['1', '2']);
  assert.equal(r.pv[1].current, 6.55);
  assert.equal(r.pv[2].voltage, 389.3);
});

test('Ethernet identity: serial number, model, firmware', () => {
  assert.deepEqual(parseEthernetInfo(fixture('ethernet_sununo_info.xml')), {
    serial: 'H1S2502J2001E00001',
    model: 'Sununo Plus 5K-M',
    firmware: 'V1.002',
  });
  assert.deepEqual(
    parseEthernetInfo('<equipment_data><Product_Code>X1</Product_Code></equipment_data>'),
    {
      serial: null,
      model: 'X1',
      firmware: null,
    },
  );
});

test('Wi-Fi, short layout (23 values): pysaj indexes and factors', () => {
  const r = parseWifiData(fixture('wifi_short_data.csv'));
  assert.equal(r.energyTotal, 3897.68);
  assert.equal(r.hoursTotal, 6143);
  assert.equal(r.energyToday, 2.73);
  assert.equal(r.power, 467);
  assert.equal(r.gridVoltage, 235.7);
  assert.equal(r.temperature, 39);
  assert.equal(r.state, 'normal');
  assert.deepEqual(r.pv[1], { voltage: 291.3, current: 1.57 });
  assert.deepEqual(r.pv[2], { voltage: 0, current: 0 });
});

test('Wi-Fi, long layout (35 values): the 12 string currents shift the rest', () => {
  const r = parseWifiData(fixture('wifi_long_data.csv'));
  assert.equal(r.power, 4963);
  assert.equal(r.gridVoltage, 244);
  assert.equal(r.temperature, 39.3);
  assert.equal(r.energyToday, 6.7);
  assert.equal(r.state, 'normal');
  assert.deepEqual(r.pv[2], { voltage: 389.3, current: 6.74 });
});

test('Wi-Fi identity: serial number and product code', () => {
  assert.deepEqual(parseWifiInfo(fixture('wifi_short_info.csv')), {
    serial: '11020G1748EN00003',
    model: 'SU01KSTL2EN6SD0000',
    firmware: '1.0.1',
  });
});

test('Wi-Fi states 0 to 4, an unknown code kept as said', () => {
  const line = fixture('wifi_short_data.csv').trim().split(',');
  const expected = ['not_connected', 'waiting', 'normal', 'error', 'upgrading'];
  for (const [code, state] of expected.entries()) {
    line[22] = String(code);
    assert.equal(parseWifiData(line.join(',')).state, state);
  }
  line[22] = '9';
  const r = parseWifiData(line.join(','));
  assert.equal(r.state, null);
  assert.equal(r.stateText, '9');
});

test('Ethernet state words', () => {
  assert.equal(ethernetState('Normal'), 'normal');
  assert.equal(ethernetState('Wait'), 'waiting');
  assert.equal(ethernetState('Fault'), 'error');
  assert.equal(ethernetState('Error'), 'error');
  assert.equal(ethernetState('Upgrading'), 'upgrading');
  assert.equal(ethernetState('Not connected'), 'not_connected');
  assert.equal(ethernetState('Abnormal'), 'error');
  assert.equal(ethernetState('Check'), null);
  assert.equal(ethernetState(''), null);
});

test('values: "-", empty and garbage are unknown, a unit after the number is ignored', () => {
  assert.equal(toNumber('-'), null);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber('abc'), null);
  assert.equal(toNumber('343.2 V'), 343.2);
  assert.equal(toNumber('-3.5'), -3.5);
});

test('a page that is not the expected one is refused', () => {
  assert.throws(() => parseEthernetData('<html><body>Login</body></html>'));
  assert.throws(() => parseEthernetData('<real_time_data><foo>1</foo></real_time_data>'));
  assert.throws(() => parseWifiData('<html></html>'));
  assert.throws(() => parseWifiData('1,2,3'));
  // An Ethernet page read as Wi-Fi, and the reverse.
  assert.throws(() => parseWifiData(fixture('ethernet_sununo_data.xml')));
  assert.throws(() => parseEthernetData(fixture('wifi_long_data.csv')));
});
