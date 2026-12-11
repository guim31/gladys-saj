// -----------------------------------------------------------------------------
// HTTP client of the SAJ communication module, the pages the module's own web
// interface reads. Same paths as pysaj (MIT), the library of the Home
// Assistant integration:
//
// - Ethernet module: `/equipment_data.xml` (serial number, model) and
//   `/real_time_data.xml` (measurements), no login.
// - Wi-Fi module: `/info.php` (serial number, product code) and
//   `/status/status.php` (measurements), both CSV, HTTP basic auth (the
//   module's web login, admin/admin out of the box).
//
// Error messages carry the path and the status, never the credentials.
// -----------------------------------------------------------------------------

import http from 'node:http';

export const REQUEST_TIMEOUT_MS = 5000;

export const PATHS = {
  ethernet: { info: '/equipment_data.xml', data: '/real_time_data.xml' },
  wifi: { info: '/info.php', data: '/status/status.php' },
};

/** An error of the module or of the network, with a kind the app can act on. */
export class SajError extends Error {
  /**
   * @param {string} kind network | auth | http | protocol
   * @param {string} message
   * @param {number} [status]
   */
  constructor(kind, message, status) {
    super(message);
    this.name = 'SajError';
    this.kind = kind;
    this.status = status;
  }
}

/**
 * The default transport: one GET with node:http.
 * @param {{ url: string, headers: object, timeoutMs: number }} request
 * @returns {Promise<{ status: number, text: string }>}
 */
export function httpGet({ url, headers, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'GET', headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        // The pages are a few hundred bytes: refuse anything absurd.
        if (size > 512 * 1024) {
          req.destroy(new Error('answer too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () =>
        resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('latin1') }),
      );
      res.on('error', reject);
    });
    // A total deadline, as pysaj's: the socket timeout alone lets a module
    // that answers byte by byte hold a cycle.
    const deadline = setTimeout(
      () => req.destroy(new Error(`no answer within ${timeoutMs} ms`)),
      timeoutMs,
    );
    req.on('timeout', () => req.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    req.on('error', (err) => {
      clearTimeout(deadline);
      reject(err);
    });
    req.on('close', () => clearTimeout(deadline));
    req.end();
  });
}

/**
 * @param {object} options
 * @param {string} options.baseUrl e.g. http://192.0.2.10 (no credentials, no path)
 * @param {'ethernet'|'wifi'} options.connection
 * @param {string} [options.username] Wi-Fi only
 * @param {string} [options.password] Wi-Fi only
 * @param {Function} [options.transport] see httpGet
 * @param {number} [options.timeoutMs]
 */
export function createClient({
  baseUrl,
  connection,
  username = '',
  password = '',
  transport = httpGet,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const paths = PATHS[connection];
  const headers = { accept: '*/*', connection: 'close' };
  if (connection === 'wifi') {
    headers.authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }

  async function get(path) {
    let response;
    try {
      response = await transport({ url: `${baseUrl}${path}`, headers, timeoutMs });
    } catch (err) {
      throw new SajError('network', `${path}: ${err.code ?? err.message ?? err}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new SajError('auth', `${path}: HTTP ${response.status}`, response.status);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new SajError('http', `${path}: HTTP ${response.status}`, response.status);
    }
    return response.text;
  }

  return {
    connection,
    /** The identity page (serial number, model). */
    readInfo: () => get(paths.info),
    /** The measurements page. */
    readData: () => get(paths.data),
  };
}
