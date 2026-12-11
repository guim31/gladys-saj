// -----------------------------------------------------------------------------
// The Gladys device of the SAJ inverter, built from its inventory, and its
// states, built from the latest reading (or from its absence, at night).
//
// Every feature is a read-only measurement. A feature exists only when the
// inverter reports the value behind it. Its external id is built from the
// serial number of the inverter and a stable key: never rename a key.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { DEVICE_NAMES, FEATURE_NAMES, pick, stateText } from '../i18n.js';

export const INVERTER_TYPE = 'inverter';

// The container refreshes the device itself (src/app.js). The device still
// asks the core to poll it once a minute: onPoll is the fallback if the
// container's timer ever stalls (GladysAssistant/Gladys#3198).
export const CORE_POLL_FREQUENCY = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES;

export const FEATURES = {
  power: 'power',
  energyToday: 'energy_today',
  energyTotal: 'energy_total',
  maxPower: 'max_power_today',
  temperature: 'temperature',
  gridVoltage: 'grid_voltage',
  pvVoltage: (n) => `pv${n}_voltage`,
  pvCurrent: (n) => `pv${n}_current`,
  state: 'state',
};

// Display bounds (the core never applies them to the values).
const KIND = {
  power: { unit: U.WATT, min: 0, max: 100000 },
  dayEnergy: { unit: U.KILOWATT_HOUR, min: 0, max: 1000 },
  index: { unit: U.KILOWATT_HOUR, min: 0, max: 100000000 },
  temperature: { unit: U.CELSIUS, min: -40, max: 100 },
  gridVoltage: { unit: U.VOLT, min: 0, max: 500 },
  pvVoltage: { unit: U.VOLT, min: 0, max: 1100 },
  pvCurrent: { unit: U.AMPERE, min: 0, max: 50 },
  text: { min: 0, max: 0 },
};

const COUPLES = {
  power: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.POWER],
  energyToday: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.DAILY_PRODUCTION],
  energyTotal: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.INDEX],
  temperature: [C.DEVICE_TEMPERATURE_SENSOR, T.SENSOR.DECIMAL],
  voltage: [C.ENERGY_SENSOR, T.ENERGY_SENSOR.VOLTAGE],
  current: [C.ENERGY_SENSOR, T.ENERGY_SENSOR.CURRENT],
  text: [C.TEXT, T.TEXT.TEXT],
};

export const inverterIds = (gladys, inventory) =>
  gladys.externalIds(INVERTER_TYPE, inventory.serial);

/** The device name: "SAJ" and the model as the module gives it. */
export function deviceName(inventory, language) {
  return inventory.model ? `SAJ ${inventory.model}` : pick(DEVICE_NAMES.inverter, language);
}

function feature(ids, key, name, language, [category, type], kind) {
  return {
    name: pick(name, language),
    external_id: ids.feature(key),
    category,
    type,
    ...(kind.unit ? { unit: kind.unit } : {}),
    min: kind.min,
    max: kind.max,
    read_only: true,
    has_feedback: false,
    keep_history: kind !== KIND.text,
  };
}

export function buildInverter(gladys, inventory, config) {
  const ids = inverterIds(gladys, inventory);
  const { language } = config;
  const F = FEATURES;
  const N = FEATURE_NAMES;
  const features = [];
  const add = (key, name, couple, kind) =>
    features.push(feature(ids, key, name, language, couple, kind));

  add(F.power, N.power, COUPLES.power, KIND.power);
  if (inventory.hasEnergyToday) {
    add(F.energyToday, N.energyToday, COUPLES.energyToday, KIND.dayEnergy);
  }
  if (inventory.hasEnergyTotal) {
    add(F.energyTotal, N.energyTotal, COUPLES.energyTotal, KIND.index);
  }
  if (inventory.hasMaxPower) {
    add(F.maxPower, N.maxPower, COUPLES.power, KIND.power);
  }
  for (const n of inventory.pvInputs) {
    add(F.pvVoltage(n), N.pvVoltage(n), COUPLES.voltage, KIND.pvVoltage);
    if (inventory.hasCurrent) {
      add(F.pvCurrent(n), N.pvCurrent(n), COUPLES.current, KIND.pvCurrent);
    }
  }
  if (inventory.hasGridVoltage) {
    add(F.gridVoltage, N.gridVoltage, COUPLES.voltage, KIND.gridVoltage);
  }
  if (inventory.hasTemperature) {
    add(F.temperature, N.temperature, COUPLES.temperature, KIND.temperature);
  }
  add(F.state, N.state, COUPLES.text, KIND.text);

  return {
    name: deviceName(inventory, language),
    external_id: ids.device,
    should_poll: true,
    poll_frequency: CORE_POLL_FREQUENCY,
    features,
  };
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor + 0;
}

/**
 * The states of the device.
 * @param {object} gladys
 * @param {object} inventory
 * @param {object} ctx
 * @param {object|null} ctx.reading the last reading
 * @param {boolean} ctx.online false while the inverter does not answer (night)
 * @param {boolean} ctx.newDay the last reading is from a previous day
 * @param {object} ctx.config
 */
export function inverterStates(gladys, inventory, { reading, online, newDay, config }) {
  const ids = inverterIds(gladys, inventory);
  const F = FEATURES;
  const states = [];
  const number = (key, value, digits) => {
    if (value !== null && value !== undefined && Number.isFinite(value)) {
      states.push({ device_feature_external_id: ids.feature(key), state: round(value, digits) });
    }
  };
  const text = (key, value) => {
    if (typeof value === 'string' && value.trim() !== '') {
      states.push({ device_feature_external_id: ids.feature(key), text: value });
    }
  };

  if (!online) {
    // Off for the night: no production, the inputs at rest. The day's
    // counters keep their value until midnight, then start again at 0.
    number(F.power, 0, 0);
    for (const n of inventory.pvInputs) {
      number(F.pvVoltage(n), 0, 1);
      number(F.pvCurrent(n), 0, 2);
    }
    if (newDay) {
      number(F.energyToday, 0, 2);
      number(F.maxPower, 0, 0);
    }
    text(F.state, pick(stateText('offline'), config.language));
  } else if (reading) {
    number(F.power, Math.max(reading.power ?? NaN, 0), 0);
    number(F.energyToday, reading.energyToday, 2);
    // A lifetime counter at 0 is a glitch: it would break the energy graphs.
    if (reading.energyTotal > 0) {
      number(F.energyTotal, reading.energyTotal, 2);
    }
    number(F.maxPower, reading.maxPowerToday, 0);
    for (const n of inventory.pvInputs) {
      number(F.pvVoltage(n), reading.pv[n]?.voltage ?? null, 1);
      number(F.pvCurrent(n), reading.pv[n]?.current ?? null, 2);
    }
    number(F.gridVoltage, reading.gridVoltage, 1);
    number(F.temperature, reading.temperature, 1);
    if (reading.state !== null || reading.stateText) {
      text(F.state, pick(stateText(reading.state, reading.stateText), config.language));
    }
  }
  // Only the features the device has.
  const known = new Set(
    buildInverter(gladys, inventory, config).features.map((f) => f.external_id),
  );
  return states.filter((state) => known.has(state.device_feature_external_id));
}
