import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, isConfigured, normalizeConfig, parseHost } from '../src/config.js';

test('addresses: IP, port, scheme, credentials and path dropped, HTTPS refused', () => {
  assert.equal(parseHost('192.0.2.10').baseUrl, 'http://192.0.2.10');
  assert.equal(parseHost(' 192.0.2.10:8080 ').baseUrl, 'http://192.0.2.10:8080');
  assert.equal(parseHost('http://user:pw@saj.local/status/').baseUrl, 'http://saj.local');
  assert.equal(parseHost('https://192.0.2.10').valid, false);
  assert.equal(parseHost('http://').valid, false);
  assert.deepEqual(parseHost(''), { baseUrl: '', host: '', valid: true });
});

test('defaults: Ethernet, 30 s, French names, factory Wi-Fi login', () => {
  const config = normalizeConfig(DEFAULT_CONFIG);
  assert.equal(isConfigured(config), false);
  assert.equal(config.connection, 'ethernet');
  assert.equal(config.pollIntervalMs, 30000);
  assert.equal(config.language, 'fr');
  assert.equal(config.username, 'admin');
  assert.equal(config.password, 'admin');
});

test('form values are checked', () => {
  const config = normalizeConfig({
    host: '192.0.2.10',
    connection: 'wifi',
    username: '  user ',
    password: ' pass ',
    poll_interval: '300',
    language: 'es',
  });
  assert.equal(config.connection, 'wifi');
  assert.equal(config.username, 'user');
  assert.equal(config.password, ' pass ');
  assert.equal(config.pollIntervalMs, 300000);
  const odd = normalizeConfig({
    host: '192.0.2.10',
    connection: 'bluetooth',
    poll_interval: '7',
    language: 'it',
  });
  assert.equal(odd.connection, 'ethernet');
  assert.equal(odd.pollIntervalMs, 30000);
  assert.equal(odd.language, 'fr');
  assert.equal(normalizeConfig(null).baseUrl, '');
});
