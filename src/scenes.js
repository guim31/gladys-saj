// -----------------------------------------------------------------------------
// Scene action `read_production`: the latest figures of the inverter as
// variables of the scene, for a message ("Today: 12.4 kWh") or a condition.
// It never sends a request: the figures are those of the last cycle, and at
// night the inverter is reported off with a power of 0.
// -----------------------------------------------------------------------------

import { ActionFailure } from './errors.js';
import { SCENE_ERRORS, pick, stateText } from './i18n.js';

export const SCENE_ACTIONS = { readProduction: 'read_production' };
export const SCENE_ACTION_KEYS = Object.values(SCENE_ACTIONS);

/**
 * @param {object} options
 * @param {() => object} options.config the normalized configuration
 * @param {() => { inventory: object|null, snapshot: object|null, online: boolean, newDay: boolean }} options.current
 */
export function createSceneActions({ config, current }) {
  return {
    async [SCENE_ACTIONS.readProduction]() {
      const { language } = config();
      const { inventory, snapshot, online, newDay } = current();
      if (!inventory || !snapshot) {
        throw new ActionFailure(SCENE_ERRORS.noData);
      }
      const state = online ? stateText(snapshot.state, snapshot.stateText) : stateText('offline');
      return {
        power: online ? Math.max(Math.round(snapshot.power ?? 0), 0) : 0,
        // Off since a previous day: nothing produced today yet.
        energy_today: !online && newDay ? 0 : (snapshot.energyToday ?? 0),
        energy_total: snapshot.energyTotal ?? 0,
        state: pick(state, language),
        online,
      };
    },
  };
}
