// -----------------------------------------------------------------------------
// A fake SAJ communication module: serves the fixture pages of
// test/fixtures/saj on the paths pysaj reads, behind HTTP basic auth for the
// Wi-Fi module, and can be switched off (night), made to refuse the login or
// to answer garbage. It records every request.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { PATHS } from '../../src/saj/client.js';

export const TEST_USER = 'admin';
export const TEST_PASSWORD = 'admin';

// Each system: its connection type and its two pages.
export const SYSTEMS = {
  ethernet_sununo: { connection: 'ethernet', ext: 'xml' },
  ethernet_suntrio: { connection: 'ethernet', ext: 'xml' },
  wifi_short: { connection: 'wifi', ext: 'csv' },
  wifi_long: { connection: 'wifi', ext: 'csv' },
};

export const fixture = (name) =>
  readFileSync(new URL(`../fixtures/saj/${name}`, import.meta.url), 'latin1');

/**
 * @param {string} system a key of SYSTEMS
 * @param {object} [options]
 * @param {boolean} [options.night] the inverter is off: connection refused
 */
export function createFakeSaj(system, { night = false } = {}) {
  const { connection, ext } = SYSTEMS[system];
  const fake = {
    connection,
    night,
    requests: [],
    // What the pages say (a test may edit them).
    pages: {
      [PATHS[connection].info]: fixture(`${system}_info.${ext}`),
      [PATHS[connection].data]: fixture(`${system}_data.${ext}`),
    },
    /** 'garbage' | 'notFound' | null */
    answer: null,
    expectedAuth: `Basic ${Buffer.from(`${TEST_USER}:${TEST_PASSWORD}`).toString('base64')}`,

    /** Replace one value of the data page (XML tag or CSV index). */
    setData(keyOrIndex, value) {
      const path = PATHS[connection].data;
      if (connection === 'ethernet') {
        const re = new RegExp(`<${keyOrIndex}>[^<]*</${keyOrIndex}>`);
        fake.pages[path] = fake.pages[path].replace(re, `<${keyOrIndex}>${value}</${keyOrIndex}>`);
      } else {
        const values = fake.pages[path].trim().split(',');
        values[keyOrIndex] = String(value);
        fake.pages[path] = `${values.join(',')}\n`;
      }
    },

    async transport({ url, headers }) {
      const { pathname } = new URL(url);
      fake.requests.push({ path: pathname, headers });
      if (fake.night) {
        const err = new Error('connect ECONNREFUSED');
        err.code = 'ECONNREFUSED';
        throw err;
      }
      if (connection === 'wifi' && headers.authorization !== fake.expectedAuth) {
        return { status: 401, text: 'Unauthorized' };
      }
      if (fake.answer === 'notFound' || !(pathname in fake.pages)) {
        return { status: 404, text: 'Not Found' };
      }
      if (fake.answer === 'garbage') {
        return { status: 200, text: '<html><body>Login</body></html>' };
      }
      return { status: 200, text: fake.pages[pathname] };
    },
  };
  fake.transport = fake.transport.bind(fake);
  return fake;
}
