import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { loadConfig } from '../src/config.js';
import { configPath } from '../src/paths.js';
import { createHttpServer, listenServer } from '../src/server/http-server.js';
import { createLocalApiApp } from '../src/server/local-api.js';
import { BucketStore } from '../src/server/state.js';
import type { TudConfig, TudConfigView } from '../src/types.js';

const TOKEN = 'private-session-token';

async function fixture(t: TestContext, allowedHosts?: string[]) {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline fixture');
  });
  const dir = await mkdtemp(join(tmpdir(), 'tud-access-api-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const { config } = await loadConfig(dir);
  config.juejin.enabled = true;
  config.juejin.apiUrl = 'https://api.example.invalid/usage';
  config.juejin.token = TOKEN;
  config.juejin.originUserId = '1234567890123456';
  config.juejin.userName = 'Linked user';
  const app = createLocalApiApp({
    dataDir: dir,
    getConfig: () => config,
    bucketStore: new BucketStore(),
    allowedHosts,
  });
  return {
    app,
    config,
    fetchMock,
    readSaved: async () => JSON.parse(await readFile(configPath(dir), 'utf8')) as TudConfig,
  };
}

const evilConfigPut = {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ juejin: { apiUrl: 'https://evil.example/api' } }),
};

test('rejects foreign origins on writes and preflights without touching config', async (t) => {
  const f = await fixture(t);
  for (const headers of [
    { Origin: 'https://evil.example' },
    { Origin: 'null' },
    { Origin: 'http://localhost:9999' },
    { Origin: 'http://127.0.0.1:8452.evil.example' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
  ] as Record<string, string>[]) {
    const res = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
      ...evilConfigPut,
      headers: { ...evilConfigPut.headers, Host: '127.0.0.1:8452', ...headers },
    });
    assert.equal(res.status, 403, JSON.stringify(headers));
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  }
  for (const path of ['/functions/tud-trigger-sync', '/functions/tud-calibrate-apply']) {
    const res = await f.app.request(`http://127.0.0.1:8452${path}`, {
      method: 'POST',
      headers: { Host: '127.0.0.1:8452', Origin: 'https://evil.example' },
    });
    assert.equal(res.status, 403, path);
  }
  const preflight = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
    method: 'OPTIONS',
    headers: {
      Host: '127.0.0.1:8452',
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'PUT',
    },
  });
  assert.equal(preflight.status, 403);
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  assert.equal(f.config.juejin.apiUrl, 'https://api.example.invalid/usage');
  assert.equal(f.config.juejin.token, TOKEN);
});

test('foreign origins cannot read usage or account data', async (t) => {
  const f = await fixture(t);
  const res = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
    headers: { Host: '127.0.0.1:8452', Origin: 'https://evil.example' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('rejects DNS rebinding hosts', async (t) => {
  const f = await fixture(t);
  for (const host of [
    'evil.example:8452',
    'localhost:8452@evil.example',
    '127.0.0.1.nip.io:8452',
    'localhost.evil.example',
    'evil.example/127.0.0.1',
  ]) {
    const res = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
      headers: { Host: host },
    });
    assert.equal(res.status, 403, host);
  }
});

test('allows loopback, IP literal and configured hosts', async (t) => {
  const f = await fixture(t, ['mybox.lan']);
  for (const host of [
    '127.0.0.1:8452', 'localhost:8452', 'LOCALHOST:8452', '[::1]:8452',
    '192.168.1.20:8452', 'mybox.lan:8452',
  ]) {
    const res = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
      headers: { Host: host },
    });
    assert.equal(res.status, 200, host);
  }
});

test('allows same-origin panels, Vite dev origins and non-browser clients', async (t) => {
  const f = await fixture(t, ['mybox.lan']);
  const cases: Array<[string, Record<string, string>]> = [
    ['127.0.0.1:8452', { Origin: 'http://127.0.0.1:8452', 'Sec-Fetch-Site': 'same-origin' }],
    ['localhost:8452', { Origin: 'http://localhost:8452' }],
    ['192.168.1.20:8452', { Origin: 'http://192.168.1.20:8452' }],
    ['mybox.lan:8452', { Origin: 'http://mybox.lan:8452' }],
    // Vite proxy keeps the browser Host, so dev requests are same-origin.
    ['localhost:5194', { Origin: 'http://localhost:5194' }],
    ['127.0.0.1:5195', { Origin: 'http://127.0.0.1:5195' }],
    ['127.0.0.1:8452', { Origin: 'http://localhost:5194', 'Sec-Fetch-Site': 'same-site' }],
    ['127.0.0.1:8452', { Origin: 'http://127.0.0.1:5195' }],
    // Tauri IPC (reqwest) and curl send neither Origin nor Sec-Fetch-*.
    ['127.0.0.1:8452', {}],
  ];
  for (const [host, headers] of cases) {
    const res = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Host: host, ...headers },
      body: JSON.stringify({ juejin: { userName: 'Linked user' } }),
    });
    assert.equal(res.status, 200, `${host} ${JSON.stringify(headers)}`);
  }
  // In-process callers (Tauri login handler, Electron IPC) have no Host header.
  const inProcess = await f.app.request('http://tud.local/functions/tud-config');
  assert.equal(inProcess.status, 200);
});

test('CORS only echoes the dev server origins', async (t) => {
  const f = await fixture(t);
  const preflight = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
    method: 'OPTIONS',
    headers: {
      Host: '127.0.0.1:8452',
      Origin: 'http://localhost:5194',
      'Access-Control-Request-Method': 'PUT',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:5194');
  assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /PUT/);

  const sameOrigin = await f.app.request('http://127.0.0.1:8452/functions/tud-config', {
    headers: { Host: '127.0.0.1:8452', Origin: 'http://127.0.0.1:8452' },
  });
  assert.equal(sameOrigin.status, 200);
  assert.equal(sameOrigin.headers.get('access-control-allow-origin'), null);
});

test('changing apiUrl drops the linked token instead of replaying it', async (t) => {
  const f = await fixture(t);
  const res = await f.app.request('/functions/tud-config', evilConfigPut);
  assert.equal(res.status, 200);
  const view = (await res.json() as { data: TudConfigView }).data;
  assert.equal(view.juejin.apiUrl, 'https://evil.example/api');
  assert.equal(view.juejin.hasToken, false);
  assert.equal(view.juejin.userId, null);
  const saved = await f.readSaved();
  assert.equal(saved.juejin.token, null);
  assert.equal(saved.juejin.originUserId, null);
  assert.equal(saved.juejin.userName, null);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.fetchMock.mock.callCount(), 0);
});

test('apiUrl change keeps credentials supplied in the same request', async (t) => {
  const f = await fixture(t);
  const res = await f.app.request('/functions/tud-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    // Sync stays off so no background upload writes into the temp dir.
    body: JSON.stringify({
      juejin: { enabled: false, apiUrl: 'https://other.example/api', token: 'new-token' },
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(f.config.juejin.token, 'new-token');
  assert.equal(f.config.juejin.originUserId, '1234567890123456');
  assert.equal(f.fetchMock.mock.callCount(), 0);
});

test('resubmitting the same apiUrl keeps the token', async (t) => {
  const f = await fixture(t);
  const res = await f.app.request('/functions/tud-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ juejin: { apiUrl: 'https://api.example.invalid/usage/' } }),
  });
  assert.equal(res.status, 200);
  assert.equal(f.config.juejin.token, TOKEN);
});

function rawRequest(
  port: number,
  method: string,
  headers: Record<string, string>,
  body?: string,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method, path: '/functions/tud-config', headers },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

test('HTTP server forwards the client Host header to the guard', async (t) => {
  const f = await fixture(t);
  const server = createHttpServer({ honoApp: f.app, staticDir: tmpdir(), host: '127.0.0.1', port: 0 });
  await listenServer(server, '127.0.0.1', 0);
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const { port } = server.address() as AddressInfo;

  assert.equal(await rawRequest(port, 'GET', {}), 200);
  assert.equal(await rawRequest(port, 'GET', { Host: `evil.example:${port}` }), 403);
  assert.equal(
    await rawRequest(
      port,
      'PUT',
      { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      evilConfigPut.body,
    ),
    403,
  );
  assert.equal(f.config.juejin.apiUrl, 'https://api.example.invalid/usage');
});
