// No Gluetun secret may ever reach the browser, and the country switch only
// forwards allowlisted names.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, SECRETS } = require('./helpers');

let ctx;
before(async () => { ctx = await start({ ALLOWED_COUNTRIES: 'France,Romania' }); });
after(() => ctx.close());

const get = path => fetch(ctx.base + path);
const putCountry = (country, headers = {}) => fetch(`${ctx.base}/api/1/vpn/country`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ country }),
});

function assertNoSecret(text) {
  for (const secret of SECRETS) assert.ok(!text.includes(secret), `response leaks ${secret}`);
  assert.ok(!text.includes('private_key'), 'response contains a private_key field');
}

test('health forwards only the displayed VPN settings', async () => {
  const res = await get('/api/1/health');
  assert.equal(res.status, 200);
  const text = await res.text();
  assertNoSecret(text);
  const { vpnSettings } = JSON.parse(text);
  assert.deepEqual(vpnSettings.data, {
    type: 'wireguard',
    provider: {
      name: 'surfshark',
      server_selection: { countries: ['France'], cities: [], hostnames: ['fr-par.prod.surfshark.com'], names: [] },
    },
  });
});

test('legacy health and settings routes do not leak secrets either', async () => {
  for (const path of ['/api/health', '/api/settings']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assertNoSecret(await res.text());
  }
});

test('instances expose the allowlist with ISO codes', async () => {
  const [inst] = await (await get('/api/instances')).json();
  assert.deepEqual(inst.countries.map(c => [c.name, c.code]), [['France', 'FR'], ['Romania', 'RO']]);
});

test('a country outside the allowlist is refused without calling Gluetun', async () => {
  const before = ctx.received.length;
  const res = await putCountry('Narnia');
  assert.equal(res.status, 400);
  assert.equal(ctx.received.length, before);
});

test('a cross-origin country switch is refused', async () => {
  const res = await putCountry('France', { Origin: 'http://evil.example' });
  assert.equal(res.status, 403);
});

test('an allowlisted country is sent to Gluetun with the API key', async () => {
  const res = await putCountry('Romania');
  assert.equal(res.status, 200);
  const call = ctx.received.at(-1);
  assert.equal(`${call.method} ${call.url}`, 'PUT /v1/vpn/settings');
  assert.equal(call.apiKey, 'test-api-key');
  assert.deepEqual(JSON.parse(call.body), { provider: { server_selection: { countries: ['Romania'] } } });
});
