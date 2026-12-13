// Test harness: a fake Gluetun control server and the web UI wired to it.
// server.js reads its configuration when it is loaded, so each test file
// (run in its own process by `node --test`) calls start() once with its env.
const http = require('node:http');
const { once } = require('node:events');

// What Gluetun really returns on GET /v1/vpn/settings: secrets included.
const SECRETS = ['SECRET_WG_PRIVATE_KEY', 'SECRET_WG_PSK', 'SECRET_OVPN_PASSWORD'];
const SETTINGS = {
  type: 'wireguard',
  provider: {
    name: 'surfshark',
    server_selection: { countries: ['France'], cities: [], hostnames: ['fr-par.prod.surfshark.com'], names: [] },
  },
  wireguard: { private_key: SECRETS[0], pre_shared_key: SECRETS[1], addresses: ['10.14.0.2/16'] },
  openvpn: { user: 'someone', password: SECRETS[2] },
};

async function start(env) {
  const received = [];
  const gluetun = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, apiKey: req.headers['x-api-key'], body });
      const json = data => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); };
      const route = `${req.method} ${req.url}`;
      if (route === 'GET /v1/vpn/settings') return json(SETTINGS);
      if (route === 'PUT /v1/vpn/settings') return res.end('settings updated');
      if (route === 'GET /v1/vpn/status') return json({ status: 'running' });
      if (route === 'PUT /v1/vpn/status') return json({ outcome: 'stopped' });
      if (route === 'GET /v1/publicip/ip') return json({ public_ip: '203.0.113.7', country: 'France' });
      if (route === 'GET /v1/portforward') return json({ port: 0 });
      if (route === 'GET /v1/dns/status') return json({ status: 'running' });
      res.statusCode = 404;
      res.end('not found');
    });
  });
  gluetun.listen(0, '127.0.0.1');
  await once(gluetun, 'listening');

  Object.assign(process.env, {
    GLUETUN_CONTROL_URL: `http://127.0.0.1:${gluetun.address().port}`,
    GLUETUN_API_KEY: 'test-api-key',
  }, env);
  const { app } = require('../src/server.js');
  const ui = app.listen(0, '127.0.0.1');
  await once(ui, 'listening');
  const base = `http://127.0.0.1:${ui.address().port}`;

  const close = () => {
    for (const s of [ui, gluetun]) { s.closeAllConnections(); s.close(); }
  };
  return { base, received, close };
}

module.exports = { start, SECRETS };
