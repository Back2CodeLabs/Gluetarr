// VPN_CONTROLS=false: Start/Stop are hidden and their routes never reach Gluetun.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

let ctx;
before(async () => { ctx = await start({ VPN_CONTROLS: 'false', ALLOWED_COUNTRIES: '' }); });
after(() => ctx.close());

test('instances tell the UI that VPN controls are off', async () => {
  const [inst] = await (await fetch(`${ctx.base}/api/instances`)).json();
  assert.equal(inst.vpnControls, false);
  assert.deepEqual(inst.countries, []);
});

test('start/stop routes answer 404 without calling Gluetun', async () => {
  for (const path of ['/api/1/vpn/stop', '/api/vpn/stop', '/api/1/vpn/start']) {
    const res = await fetch(ctx.base + path, { method: 'PUT' });
    assert.equal(res.status, 404, path);
  }
  assert.ok(!ctx.received.some(c => c.method === 'PUT'), 'a PUT reached Gluetun');
});

test('country switching is off when ALLOWED_COUNTRIES is empty', async () => {
  const res = await fetch(`${ctx.base}/api/1/vpn/country`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"country":"France"}',
  });
  assert.equal(res.status, 404);
});
