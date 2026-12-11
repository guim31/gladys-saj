// -----------------------------------------------------------------------------
// Scene triggers: things that HAPPEN, worth more than a condition on a state.
//
// - `inverter_fault`: the inverter enters its fault state. Fires on the
//   change only, at most once every 10 minutes (a fault that comes and goes
//   does not flood the scenes), never on the first reading after a start.
// - `production_ended`: the inverter went off for the night after producing.
//   Fires once per day, when it has not answered for 15 minutes in a row (a
//   network hiccup at noon does not count), with the day's production and
//   peak power: the daily summary a notification needs.
//
// "Production above X W" is not a trigger: the core's device-state trigger on
// the power feature already has the threshold and the duration.
// -----------------------------------------------------------------------------

import { inverterIds } from './devices/inverter.js';
import { pick, stateText } from './i18n.js';

export const SCENE_TRIGGERS = {
  inverterFault: 'inverter_fault',
  productionEnded: 'production_ended',
};
export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

export const FAULT_EVENT_GAP_MS = 10 * 60 * 1000;
export const OFF_CONFIRM_MS = 15 * 60 * 1000;

/** The local day of a time ("2026-06-21"), in the time zone of Gladys. */
export function dayOf(ms, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

/**
 * @param {object} options
 * @param {object} options.gladys
 * @param {object} options.logger
 * @param {() => number} options.now
 * @param {string} [options.timeZone]
 */
export function createTriggerWatcher({ gladys, logger, now, timeZone }) {
  let lastState; // undefined before the first reading
  let lastFaultAt = -Infinity;
  // The production of the current day, as seen by this run.
  let day = null;
  let produced = false;
  let energyToday = null;
  let peak = 0;
  let endedDay = null;

  async function fire(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused by Gladys (${err.message})`);
    }
  }

  function followDay(today) {
    if (today !== day) {
      day = today;
      produced = false;
      energyToday = null;
      peak = 0;
    }
  }

  return {
    /**
     * Compare the new situation with the previous one and fire what happened.
     * @param {object} input
     * @param {object} input.inventory
     * @param {object|null} input.reading the reading of this cycle, null when offline
     * @param {number|null} input.offlineSince when the inverter stopped answering
     * @param {object} input.config
     */
    async evaluate({ inventory, reading, offlineSince, config }) {
      if (!inventory) {
        return;
      }
      const device = inverterIds(gladys, inventory).device;
      const today = dayOf(now(), timeZone);
      followDay(today);

      if (reading) {
        if ((reading.power ?? 0) > 0 || (reading.energyToday ?? 0) > 0) {
          produced = true;
        }
        energyToday = reading.energyToday ?? energyToday;
        peak = Math.max(peak, reading.power ?? 0, reading.maxPowerToday ?? 0);

        const previous = lastState;
        lastState = reading.state;
        if (
          reading.state === 'error' &&
          previous !== undefined &&
          previous !== 'error' &&
          now() - lastFaultAt >= FAULT_EVENT_GAP_MS
        ) {
          lastFaultAt = now();
          logger.warn('The SAJ inverter reports a fault');
          await fire(SCENE_TRIGGERS.inverterFault, {
            device,
            state: pick(stateText(reading.state, reading.stateText), config.language),
          });
        }
        return;
      }

      // Offline: forget the state (the morning's first reading is not a change).
      lastState = undefined;
      if (
        produced &&
        endedDay !== today &&
        offlineSince !== null &&
        now() - offlineSince >= OFF_CONFIRM_MS
      ) {
        endedDay = today;
        logger.debug('Production of the day ended');
        await fire(SCENE_TRIGGERS.productionEnded, {
          device,
          energy_today: Math.round((energyToday ?? 0) * 100) / 100,
          peak_power: Math.round(peak),
        });
      }
    },
  };
}
