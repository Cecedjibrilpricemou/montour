import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendHeartbeat } from './heartbeat.ts';

const cfg = { serverUrl: 'http://srv:3004', deviceToken: 'jeton' };

test("signe de vie : jeton d'équipement, état de l'imprimante, version", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{}', { status: 201 });
  }) as typeof fetch;
  const ok = await sendHeartbeat(cfg, { online: true, paper: 'LOW', coverOpen: false, jam: false }, '0.1.0', fetchFn);
  assert.equal(ok, true);
  assert.equal(calls[0].url, 'http://srv:3004/api/devices/heartbeat');
  assert.equal((calls[0].init.headers as Record<string, string>)['x-device-token'], 'jeton');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    state: { printer: { online: true, paper: 'LOW', coverOpen: false, jam: false }, appVersion: '0.1.0' },
  });
});

test("sans imprimante lisible : l'état d'impression n'est pas envoyé", async () => {
  let body = '';
  const fetchFn = (async (_u: string, init: RequestInit) => {
    body = String(init.body);
    return new Response('{}', { status: 201 });
  }) as typeof fetch;
  await sendHeartbeat(cfg, null, '0.1.0', fetchFn);
  assert.deepEqual(JSON.parse(body), { state: { appVersion: '0.1.0' } });
});

test('serveur injoignable ou jeton refusé : renvoie false, ne lève pas', async () => {
  const down = (async () => {
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  assert.equal(await sendHeartbeat(cfg, null, '0.1.0', down), false);
  const refused = (async () => new Response('{}', { status: 401 })) as typeof fetch;
  assert.equal(await sendHeartbeat(cfg, null, '0.1.0', refused), false);
});
