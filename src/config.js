// -----------------------------------------------------------------------------
// Configuration of the integration, as filled in by the user from the
// manifest `config_schema`. DEFAULT_CONFIG mirrors the manifest defaults
// (test/manifest.test.js keeps them equal); normalizeConfig() turns whatever
// the form sends into checked values, so the rest of the code never deals
// with an empty or malformed field.
// -----------------------------------------------------------------------------

export const LANGUAGE_OPTIONS = ['fr', 'en', 'de', 'es'];
export const CONNECTION_OPTIONS = ['ethernet', 'wifi'];
// Refresh intervals offered in the form, in seconds: one or two small
// requests each, on the local network.
export const POLL_INTERVALS_S = [15, 30, 60, 120, 300];

// The factory login of the Wi-Fi module (pysaj and Home Assistant default).
export const DEFAULT_WIFI_LOGIN = 'admin';

export const DEFAULT_CONFIG = {
  host: '',
  connection: 'ethernet',
  username: 'admin',
  password: '',
  poll_interval: '30',
  language: 'fr',
};

/**
 * Turn what the user typed into the base URL of the inverter.
 * "192.0.2.10", "192.0.2.10:8080", "http://saj.local/" are accepted; a path
 * is dropped, and so are credentials typed in the address (they must not end
 * up in a log line). The module speaks plain HTTP only.
 * @returns {{ baseUrl: string, host: string, valid: boolean }} '' when empty or invalid
 */
export function parseHost(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') {
    return { baseUrl: '', host: '', valid: true };
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { baseUrl: '', host: '', valid: false };
  }
  if (url.protocol !== 'http:' || url.hostname === '') {
    return { baseUrl: '', host: '', valid: false };
  }
  return { baseUrl: `http://${url.host}`, host: url.host, valid: true };
}

/**
 * @param {Record<string, unknown>} [raw] the config from the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { baseUrl, host, valid } = parseHost(source.host);
  const interval = Number(source.poll_interval ?? DEFAULT_CONFIG.poll_interval);
  const connection = CONNECTION_OPTIONS.includes(source.connection)
    ? source.connection
    : DEFAULT_CONFIG.connection;
  const text = (value) => (typeof value === 'string' ? value : '');
  return {
    baseUrl,
    host,
    invalidHost: !valid,
    connection,
    // Empty fields fall back to the factory login, as in Home Assistant.
    username: text(source.username).trim() || DEFAULT_WIFI_LOGIN,
    // Not trimmed: a password may start or end with a space.
    password: text(source.password) || DEFAULT_WIFI_LOGIN,
    pollIntervalMs:
      (POLL_INTERVALS_S.includes(interval) ? interval : Number(DEFAULT_CONFIG.poll_interval)) *
      1000,
    language: LANGUAGE_OPTIONS.includes(source.language)
      ? source.language
      : DEFAULT_CONFIG.language,
  };
}

/** An address that parses is set. */
export function isConfigured(config) {
  return config.baseUrl !== '';
}
