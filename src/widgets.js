// -----------------------------------------------------------------------------
// The "SAJ inverter" dashboard widget: power, today's and total production,
// a 24-hour chart of the power, and a status list (inverter state, today's
// peak, PV inputs, grid voltage, temperature, time of the last answer).
//
// A widget never costs a request to the inverter: the content is built from
// the last cycle. Tiles and chart are bound to the published features when
// the device exists in Gladys (the core then follows the states live);
// otherwise the tiles carry the cached values.
//
// Budget of the core: 8 components at most. This content uses at most
// 3 tiles + 1 chart + 1 status = 5. The chart and the status list can each be
// hidden in the widget settings.
// -----------------------------------------------------------------------------

import {
  WIDGET_CHART_INTERVALS,
  WIDGET_CHART_TYPES,
  WIDGET_COLORS,
} from '@gladysassistant/integration-sdk';
import { WIDGET_MESSAGES, WIDGET_TEXT, formatNumber, localize, stateText } from './i18n.js';
import { FEATURES, inverterIds } from './devices/inverter.js';

export const WIDGET_KEY = 'solar_production';
export const WIDGET_TTL_SECONDS = 60;
export const WIDGET_SETTINGS = { hideChart: 'hide_chart', hideDetails: 'hide_details' };

const STATE_COLORS = {
  normal: WIDGET_COLORS.SUCCESS,
  error: WIDGET_COLORS.DANGER,
  not_connected: WIDGET_COLORS.WARNING,
};

/** A sentence instead of data (not configured, nothing read yet). */
export function messageContent(message) {
  return {
    ttl_seconds: WIDGET_TTL_SECONDS,
    components: [{ type: 'text', variant: 'body', text: message }],
  };
}

export const notConfiguredContent = () => messageContent(WIDGET_MESSAGES.notConfigured);
export const noDataContent = () => messageContent(WIDGET_MESSAGES.noData);

const isOn = (value) => value === true || value === 'true';

function clockText(ms, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
}

/** kWh as a short text: one decimal under 1000 kWh, none above (tiles are narrow). */
const energyText = (kwh) =>
  localize((language) => formatNumber(kwh, kwh >= 1000 ? 0 : 1, language));

/** A tile bound to a feature when Gladys has it, the cached value otherwise. */
function tile(created, { label, icon, externalId, value, unit }) {
  if (created.has(externalId)) {
    return { type: 'value', label, icon, device_feature: externalId };
  }
  if (value === null || value === undefined) {
    return null;
  }
  return { type: 'value', label, icon, value, unit };
}

/**
 * @param {object} input
 * @param {object} input.gladys only for the external ids
 * @param {object} input.inventory
 * @param {object} input.snapshot the last reading
 * @param {boolean} input.online
 * @param {boolean} input.newDay the last reading is from a previous day
 * @param {Set<string>} input.created feature external ids of the device in Gladys
 * @param {object} [input.settings] the widget settings
 * @param {string} [input.timeZone]
 */
export function buildWidgetContent({
  gladys,
  inventory,
  snapshot,
  online,
  newDay,
  created,
  settings = {},
  timeZone,
}) {
  const ids = inverterIds(gladys, inventory);
  const id = (key) => ids.feature(key);
  const F = FEATURES;
  const today = !online && newDay ? 0 : snapshot.energyToday;

  const components = [
    tile(created, {
      label: WIDGET_TEXT.power,
      icon: 'sun',
      externalId: id(F.power),
      value: online ? Math.max(Math.round(snapshot.power ?? 0), 0) : 0,
      unit: 'W',
    }),
    inventory.hasEnergyToday &&
      tile(created, {
        label: WIDGET_TEXT.today,
        icon: 'sunrise',
        externalId: id(F.energyToday),
        value: today === null ? null : energyText(today),
        unit: 'kWh',
      }),
    inventory.hasEnergyTotal &&
      tile(created, {
        label: WIDGET_TEXT.total,
        icon: 'zap',
        externalId: id(F.energyTotal),
        value: snapshot.energyTotal === null ? null : energyText(snapshot.energyTotal),
        unit: 'kWh',
      }),
  ].filter(Boolean);

  // The chart needs the history Gladys keeps: only for a created feature.
  if (!isOn(settings[WIDGET_SETTINGS.hideChart]) && created.has(id(F.power))) {
    components.push({
      type: 'chart',
      title: WIDGET_TEXT.chartTitle,
      device_features: [id(F.power)],
      interval: WIDGET_CHART_INTERVALS.LAST_DAY,
      chart_type: WIDGET_CHART_TYPES.LINE,
    });
  }

  if (!isOn(settings[WIDGET_SETTINGS.hideDetails])) {
    components.push({
      type: 'status',
      items: statusItems({ inventory, snapshot, online, timeZone }),
    });
  }
  return { ttl_seconds: WIDGET_TTL_SECONDS, components };
}

function statusItems({ inventory, snapshot, online, timeZone }) {
  const state = online ? snapshot.state : 'offline';
  const items = [
    {
      label: WIDGET_TEXT.inverter,
      value: stateText(state, snapshot.stateText),
      icon: state === 'error' ? 'alert-triangle' : online ? 'cpu' : 'moon',
      color: STATE_COLORS[state] ?? WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (online) {
    if (snapshot.maxPowerToday !== null) {
      items.push({
        label: WIDGET_TEXT.peak,
        value: `${Math.round(snapshot.maxPowerToday)} W`,
        icon: 'trending-up',
      });
    }
    for (const n of inventory.pvInputs) {
      const pv = snapshot.pv[n];
      if (pv && pv.voltage !== null) {
        items.push({
          label: WIDGET_TEXT.pv(n),
          value: localize((language) =>
            pv.current === null
              ? `${formatNumber(pv.voltage, 0, language)} V`
              : `${formatNumber(pv.voltage, 0, language)} V · ${formatNumber(pv.current, 1, language)} A`,
          ),
          icon: 'sun',
        });
      }
    }
    if (snapshot.gridVoltage !== null && inventory.hasGridVoltage) {
      items.push({
        label: WIDGET_TEXT.grid,
        value: localize((language) => `${formatNumber(snapshot.gridVoltage, 0, language)} V`),
        icon: 'zap',
      });
    }
    if (snapshot.temperature !== null) {
      items.push({
        label: WIDGET_TEXT.temperature,
        value: localize((language) => `${formatNumber(snapshot.temperature, 1, language)} °C`),
        icon: 'thermometer',
      });
    }
  }
  items.push({
    label: WIDGET_TEXT.updated,
    value: clockText(snapshot.fetchedAt, timeZone),
    icon: 'clock',
  });
  return items;
}
