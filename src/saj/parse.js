// -----------------------------------------------------------------------------
// Parsers of the pages of the SAJ communication module.
//
// Ethernet module (`real_time_data.xml`): one element per value, already in
// its unit ("467", "2.73", "235.7"), "-" for an input the model does not
// have. Tag names come from pysaj and from pages posted by owners on the
// Home Assistant forum: `p-ac`, `e-today`, `e-total`, `t-today`, `t-total`,
// `temp`, `state` (a word: "Normal", "Wait"...), `maxPower`, `v-pv1`..3, and
// for the current either `i-pv1`..3 (Sununo) or one per string `i-pv11`..34
// (Suntrio). The grid is `v-grid` (single phase) or `Vac_l1` (three phases).
//
// Wi-Fi module (`status/status.php`): one CSV line of raw integers, scaled
// by a fixed factor. Two layouts, told apart by their length (pysaj): the
// long one (35 values, three-phase models) has 12 string currents more,
// inserted after index 10. Indexes and factors of pysaj (power, energies,
// hours, temperature, CO2, state) and of the PRTG script published by
// Paessler (PV and grid values, the long layout); the grid voltage of the
// short layout follows from the same offset of 12.
// -----------------------------------------------------------------------------

/** States as the code knows them; the text shown comes from src/i18n.js. */
export const STATES = ['not_connected', 'waiting', 'normal', 'error', 'upgrading'];

// Wi-Fi module: the state is a number (pysaj MAPPER_STATES).
const WIFI_STATES = { 0: 'not_connected', 1: 'waiting', 2: 'normal', 3: 'error', 4: 'upgrading' };

// PV inputs read (the third one is rare on home inverters but costs nothing).
export const PV_INPUTS = [1, 2, 3];

/** A number from a page value, null for "-", empty or garbage. */
export function toNumber(raw) {
  if (raw === undefined || raw === null) {
    return null;
  }
  const text = String(raw).trim();
  if (!/^-?\d+(\.\d+)?/.test(text)) {
    return null;
  }
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : null;
}

/** The text of every element of a flat XML page, by tag name. */
export function xmlValues(xml) {
  const values = {};
  for (const match of String(xml).matchAll(/<([A-Za-z][\w.-]*)>([^<]*)<\/\1>/g)) {
    values[match[1]] = match[2].trim();
  }
  return values;
}

/** The state word of the Ethernet page, as one of STATES (null when unknown). */
export function ethernetState(word) {
  const text = String(word ?? '').toLowerCase();
  if (text === '') return null;
  // Fault words first: "Abnormal" contains "normal".
  if (/fault|error|abnormal/.test(text)) return 'error';
  if (/\bnormal\b/.test(text)) return 'normal';
  if (text.includes('wait')) return 'waiting';
  if (/upgrad|update/.test(text)) return 'upgrading';
  if (/not connect|disconnect|offline/.test(text)) return 'not_connected';
  return null;
}

const emptyReading = () => ({
  power: null,
  energyToday: null,
  energyTotal: null,
  hoursToday: null,
  hoursTotal: null,
  temperature: null,
  gridVoltage: null,
  maxPowerToday: null,
  state: null,
  stateText: null,
  pv: {},
});

/** True when the page gave at least one measurement (pysaj's test). */
function hasMeasurement(reading) {
  return (
    [reading.power, reading.energyToday, reading.energyTotal, reading.temperature].some(
      (value) => value !== null,
    ) || reading.state !== null
  );
}

/**
 * `equipment_data.xml`: the identity of an Ethernet inverter.
 * @returns {{ serial: string|null, model: string|null, firmware: string|null }}
 */
export function parseEthernetInfo(xml) {
  const values = xmlValues(xml);
  const text = (key) => (values[key] && values[key] !== '-' ? values[key] : null);
  return {
    serial: text('SN'),
    model: text('Model') ?? text('Product_Code'),
    firmware: text('eth_ver'),
  };
}

/** `real_time_data.xml`: the measurements of an Ethernet inverter. */
export function parseEthernetData(xml) {
  if (!/<real_time_data[\s>]/.test(String(xml))) {
    throw new Error('not a real_time_data page');
  }
  const values = xmlValues(xml);
  const n = (key) => toNumber(values[key]);
  const reading = emptyReading();
  reading.power = n('p-ac');
  reading.energyToday = n('e-today');
  reading.energyTotal = n('e-total');
  reading.hoursToday = n('t-today');
  reading.hoursTotal = n('t-total');
  reading.temperature = n('temp');
  reading.gridVoltage = n('v-grid') ?? n('Vac_l1');
  reading.maxPowerToday = n('maxPower');
  reading.state = ethernetState(values.state);
  reading.stateText = values.state ? values.state.slice(0, 40) : null;
  for (const input of PV_INPUTS) {
    const voltage = n(`v-pv${input}`);
    // One current per input, or one per string of the input (summed).
    let current = n(`i-pv${input}`);
    if (current === null) {
      const strings = [1, 2, 3, 4].map((s) => n(`i-pv${input}${s}`)).filter((v) => v !== null);
      current = strings.length > 0 ? strings.reduce((a, b) => a + b, 0) : null;
    }
    if (voltage !== null || current !== null) {
      reading.pv[input] = { voltage, current };
    }
  }
  if (!hasMeasurement(reading)) {
    throw new Error('no measurement in real_time_data');
  }
  return reading;
}

/** The values of a CSV page, as one flat list (pysaj reads every line). */
function csvValues(text) {
  return String(text)
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .flatMap((line) => line.split(','))
    .map((value) => value.trim());
}

/**
 * `info.php`: the identity of a Wi-Fi inverter. The first value is the serial
 * number, the second the product code (SU04KMTL2EN6SD0000...), the tenth
 * the firmware of the module.
 */
export function parseWifiInfo(text) {
  const values = csvValues(text);
  const field = (index) =>
    values[index] && /^[\w.-]+$/.test(values[index]) ? values[index] : null;
  return { serial: field(0), model: field(1), firmware: field(9) };
}

// Index and factor of each value, per layout (see the header).
const WIFI_LAYOUTS = {
  short: { power: 11, gridVoltage: 13, temperature: 20, state: 22 },
  long: { power: 23, gridVoltage: 25, temperature: 32, state: 34 },
};

/** `status/status.php`: the measurements of a Wi-Fi inverter. */
export function parseWifiData(text) {
  const values = csvValues(text);
  if (values.length < 23 || !values.slice(1, 5).every((v) => /^\d+$/.test(v))) {
    throw new Error('not a status.php line');
  }
  const layout = values.length >= 35 ? WIFI_LAYOUTS.long : WIFI_LAYOUTS.short;
  const scaled = (index, divisor) => {
    const value = toNumber(values[index]);
    return value === null ? null : value / divisor;
  };
  const reading = emptyReading();
  reading.energyTotal = scaled(1, 100);
  reading.hoursTotal = scaled(2, 10);
  reading.energyToday = scaled(3, 100);
  reading.hoursToday = scaled(4, 10);
  reading.power = scaled(layout.power, 1);
  reading.gridVoltage = scaled(layout.gridVoltage, 10);
  reading.temperature = scaled(layout.temperature, 10);
  const code = values[layout.state];
  reading.state = WIFI_STATES[code] ?? null;
  reading.stateText = code ?? null;
  // An input the model does not have reads 0 V: kept out (see inventory).
  for (const [input, vIndex] of [
    [1, 5],
    [2, 7],
  ]) {
    const voltage = scaled(vIndex, 10);
    const current = scaled(vIndex + 1, 100);
    if (voltage !== null && current !== null) {
      reading.pv[input] = { voltage, current };
    }
  }
  if (!hasMeasurement(reading)) {
    throw new Error('no measurement in status.php');
  }
  return reading;
}
