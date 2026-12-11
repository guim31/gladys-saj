// -----------------------------------------------------------------------------
// The HTTP client: paths, basic auth on the Wi-Fi module only, error kinds,
// and no credential in any message. The real node:http transport is tried
// against a local server (loopback only).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createClient, httpGet } from '../src/saj/client.js';

function recorder(answer) {
  const calls = [];
  const transport = async (request) => {
    calls.push(request);
    return answer(request);
  };
  return { calls, transport };
}

test('Ethernet: the two XML pages, no authorization header', async () => {
  const { calls, transport } = recorder(() => ({ status: 200, text: 'ok' }));
  const client = createClient({ baseUrl: 'http://192.0.2.10', connection: 'ethernet', transport });
  await client.readInfo();
  await client.readData();
  assert.deepEqual(
    calls.map((c) => c.url),
    ['http://192.0.2.10/equipment_data.xml', 'http://192.0.2.10/real_time_data.xml'],
  );
  assert.equal(calls[0].headers.authorization, undefined);
});

test('Wi-Fi: the CSV pages with basic auth', async () => {
  const { calls, transport } = recorder(() => ({ status: 200, text: 'ok' }));
  const client = createClient({
    baseUrl: 'http://192.0.2.10',
    connection: 'wifi',
    username: 'admin',
    password: 's3cret',
    transport,
  });
  await client.readInfo();
  await client.readData();
  assert.deepEqual(
    calls.map((c) => c.url),
    ['http://192.0.2.10/info.php', 'http://192.0.2.10/status/status.php'],
  );
  assert.equal(
    calls[1].headers.authorization,
    `Basic ${Buffer.from('admin:s3cret').toString('base64')}`,
  );
});

test('error kinds: 401 is auth, 404 is http, a refused connection is network; no secret', async () => {
  const cases = [
    [() => ({ status: 401, text: '' }), 'auth'],
    [() => ({ status: 404, text: '' }), 'http'],
    [
      () => {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      },
      'network',
    ],
  ];
  for (const [answer, kind] of cases) {
    const { transport } = recorder(answer);
    const client = createClient({
      baseUrl: 'http://192.0.2.10',
      connection: 'wifi',
      username: 'admin',
      password: 's3cret',
      transport,
    });
    await assert.rejects(client.readData(), (err) => {
      assert.equal(err.kind, kind);
      assert.doesNotMatch(err.message, /s3cret|YWRtaW46czNjcmV0/);
      return true;
    });
  }
});

test('the real transport: GET, headers, body, and a timeout', async () => {
  let seen = null;
  const server = http.createServer((req, res) => {
    seen = { url: req.url, auth: req.headers.authorization };
    if (req.url === '/slow') return; // never answers
    res.end('<real_time_data><p-ac>1</p-ac></real_time_data>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const answer = await httpGet({
      url: `http://127.0.0.1:${port}/real_time_data.xml`,
      headers: { authorization: 'Basic x' },
      timeoutMs: 2000,
    });
    assert.equal(answer.status, 200);
    assert.match(answer.text, /p-ac/);
    assert.deepEqual(seen, { url: '/real_time_data.xml', auth: 'Basic x' });
    await assert.rejects(
      httpGet({ url: `http://127.0.0.1:${port}/slow`, headers: {}, timeoutMs: 100 }),
      /no answer within 100 ms/,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
