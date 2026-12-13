// Default configuration: Start/Stop work (same origin only) and the liveness
// route answers without calling Gluetun.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

let ctx;
before(async () => { ctx = await start({}); });
after(() => ctx.close());

test('VPN controls are on by default', async () => {
  const [inst] = await (await fetch(`${ctx.base}/api/instances`)).json();
  assert.equal(inst.vpnControls, true);
});

test('stop is forwarded to Gluetun', async () => {
  const res = await fetch(`${ctx.base}/api/1/vpn/stop`, { method: 'PUT' });
  assert.equal(res.status, 200);
  const call = ctx.received.at(-1);
  assert.equal(`${call.method} ${call.url}`, 'PUT /v1/vpn/status');
  assert.deepEqual(JSON.parse(call.body), { status: 'stopped' });
});

test('a cross-origin stop is refused before reaching Gluetun', async () => {
  const count = ctx.received.length;
  for (const path of ['/api/1/vpn/stop', '/api/vpn/stop']) {
    const res = await fetch(ctx.base + path, { method: 'PUT', headers: { Origin: 'http://evil.example' } });
    assert.equal(res.status, 403, path);
  }
  assert.equal(ctx.received.length, count);
});

test('an unknown action is refused', async () => {
  const res = await fetch(`${ctx.base}/api/1/vpn/restart`, { method: 'PUT' });
  assert.equal(res.status, 400);
});

test('liveness does not depend on Gluetun', async () => {
  const count = ctx.received.length;
  const res = await fetch(`${ctx.base}/api/livez`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(ctx.received.length, count);
});
