// -----------------------------------------------------------------------------
// What the integration knows of the inverter: its inventory (identity and
// the measurements it reports) and its last reading.
//
// The inventory is kept in /data with the time the inverter last answered:
// a SAJ inverter is powered by its panels and goes off every night, so after
// a restart at night its device must still be published, from this file.
//
// A measurement joins the inventory the first time the inverter reports it,
// and never leaves it: a PV input reads 0 V at dawn, and a feature that comes
// and goes would make Gladys propose "Update" every morning.
// -----------------------------------------------------------------------------

import { SajError } from './client.js';
import {
  PV_INPUTS,
  parseEthernetData,
  parseEthernetInfo,
  parseWifiData,
  parseWifiInfo,
} from './parse.js';

export const INVENTORY_FILE = 'inventory';

const PARSERS = {
  ethernet: { info: parseEthernetInfo, data: parseEthernetData },
  wifi: { info: parseWifiInfo, data: parseWifiData },
};

/** The serial number, or a stable stand-in when the module gives none. */
export function identity(info, host) {
  if (info.serial) {
    return info.serial;
  }
  // Some Ethernet modules may not list SN: the address is the only handle.
  return `host-${String(host).replace(/[^A-Za-z0-9]+/g, '-')}`;
}

/** The measurements of a reading worth a feature, as inventory flags. */
function reported(reading, connection) {
  const pvInputs = PV_INPUTS.filter((input) => {
    const pv = reading.pv[input];
    if (!pv || pv.voltage === null) return false;
    // A Wi-Fi module reads 0 V on an input the model does not have.
    return connection === 'ethernet' || pv.voltage > 0;
  });
  return {
    pvInputs,
    hasCurrent: pvInputs.some((input) => reading.pv[input].current !== null),
    hasEnergyToday: reading.energyToday !== null,
    hasEnergyTotal: reading.energyTotal !== null,
    hasTemperature: reading.temperature !== null,
    hasGridVoltage: reading.gridVoltage !== null && reading.gridVoltage > 0,
    hasMaxPower: reading.maxPowerToday !== null,
  };
}

/** Union of two inventories' flags (a measurement never leaves). */
function merge(previous, next) {
  if (!previous) return next;
  const flags = { ...previous };
  for (const [key, value] of Object.entries(next)) {
    if (key === 'pvInputs') {
      flags.pvInputs = [...new Set([...previous.pvInputs, ...value])].sort();
    } else if (typeof value === 'boolean') {
      flags[key] = previous[key] || value;
    } else if (value !== null && value !== undefined) {
      flags[key] = value;
    }
  }
  return flags;
}

/**
 * @param {object} options
 * @param {ReturnType<import('./client.js').createClient>} options.client
 * @param {string} options.host the address typed (for the identity stand-in)
 * @param {{ read: Function, write: Function }} options.store
 * @param {() => number} options.now
 */
export function createSajService({ client, host, store, now }) {
  const parsers = PARSERS[client.connection];
  let inventory = null;
  let snapshot = null;
  let lastSeenAt = null;
  let savedAt = -Infinity;

  // Kept with the last reading, for the widget and the scene action after a
  // restart at night, and with the address, so another address starts afresh.
  async function save() {
    savedAt = now();
    await store.write(INVENTORY_FILE, { host, inventory, lastSeenAt, snapshot }).catch(() => {});
  }

  async function readData() {
    const text = await client.readData();
    try {
      return { ...parsers.data(text), fetchedAt: now() };
    } catch (err) {
      throw new SajError('protocol', err.message);
    }
  }

  /**
   * Fold a reading into the inventory.
   * @returns {boolean} true when the inventory changed (new device structure)
   */
  function absorb(reading, info) {
    const before = JSON.stringify(inventory);
    const base = info
      ? {
          serial: identity(info, host),
          model: info.model,
          firmware: info.firmware,
          connection: client.connection,
        }
      : {};
    inventory = merge(inventory, { ...base, ...reported(reading, client.connection) });
    return JSON.stringify(inventory) !== before;
  }

  return {
    get inventory() {
      return inventory;
    },
    get snapshot() {
      return snapshot;
    },
    /** When the inverter last answered (ms), null if never. */
    get lastSeenAt() {
      return lastSeenAt;
    },

    /** The inventory of a previous run, for this address and connection type. */
    async load() {
      const saved = await store.read(INVENTORY_FILE);
      if (
        saved?.inventory?.serial &&
        saved.host === host &&
        saved.inventory.connection === client.connection
      ) {
        inventory = saved.inventory;
        lastSeenAt = Number.isFinite(saved.lastSeenAt) ? saved.lastSeenAt : null;
        snapshot = saved.snapshot && typeof saved.snapshot === 'object' ? saved.snapshot : null;
        return true;
      }
      return false;
    },

    /** The inverter stopped answering: keep its last reading for the night. */
    async wentOffline() {
      if (inventory && snapshot) {
        await save();
      }
    },

    /**
     * Read the identity page and the measurements.
     * @returns {Promise<{ changed: boolean }>}
     */
    async discover() {
      const text = await client.readInfo();
      let info;
      try {
        info = parsers.info(text);
      } catch (err) {
        throw new SajError('protocol', err.message);
      }
      const reading = await readData();
      if (inventory && inventory.serial !== identity(info, host)) {
        // Another inverter at this address: start from scratch.
        inventory = null;
      }
      const changed = absorb(reading, info);
      snapshot = reading;
      lastSeenAt = reading.fetchedAt;
      await save();
      return { changed };
    },

    /**
     * Read the measurements.
     * @returns {Promise<{ changed: boolean }>} changed: new measurement in the inventory
     */
    async refresh() {
      const reading = await readData();
      const changed = absorb(reading, null);
      snapshot = reading;
      lastSeenAt = reading.fetchedAt;
      // Written when something changed, and once an hour otherwise.
      if (changed || now() - savedAt >= 60 * 60 * 1000) {
        await save();
      }
      return { changed };
    },
  };
}
