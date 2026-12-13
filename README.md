# Gluetarr

A lightweight web UI for monitoring and controlling [Gluetun](https://github.com/qdm12/gluetun),
the VPN client container for Docker, with an **allowlisted country switch**.

![Node 26](https://img.shields.io/badge/node-26--alpine-blue)
![Docker](https://img.shields.io/badge/docker-compose-blue)

> **Gluetarr is a fork of [Sir-Scuzza/gluetun-webui](https://github.com/Sir-Scuzza/gluetun-webui)**
> (based on upstream commit `268a3f3`). Changes in this fork:
>
> - **country switching** through Gluetun's control server, limited to an allowlist,
>   with the selected country and flags displayed;
> - **Gluetun secrets are never forwarded to the browser** (Gluetun's `/v1/vpn/settings`
>   includes the WireGuard private key; upstream passed it through);
> - `VPN_CONTROLS=false` to hide Start/Stop, a `/api/livez` liveness route, tests and CI;
> - deployment examples in [`deploy/`](deploy/).
>
> The Docker Hub image `scuzza/gluetun-webui` is upstream's and has none of these changes:
> **build this repository** (see below). Upstream code is MIT-licensed (`LICENSE-UPSTREAM-MIT`),
> third-party notices are in `NOTICE.md`.

---

## Features

- Monitor & control up to 20 Gluetun instances simultaneously
- Live VPN status banner (connected / paused / disconnected)
- Public exit IP, country, region, city, and organisation
- VPN provider, protocol (WireGuard / OpenVPN), server details
- Port forwarding and DNS status
- **Country switch** (optional, allowlisted) without recreating the containers that share
  Gluetun's network
- Start / Stop VPN controls (optional)
- Auto-refresh with configurable interval (5s – 60s)
- Last 30 poll ticks colour-coded in history bar
- Responsive design (mobile, tablet, desktop)

![Screenshot](image-1.png)

---

## Requirements

- Docker + Docker Compose
- Gluetun running with its HTTP control server enabled (default port `8000`)
- Gluetun and the web UI on the same Docker network
- Gluetun ≥ 3.39.1 denies every control-server route that is not granted to a role: see
  [`deploy/gluetun-auth.config.toml.example`](deploy/gluetun-auth.config.toml.example)

---

## Quick Start

Build the image from this repository:

```bash
git clone https://github.com/Back2CodeLabs/Gluetarr.git
cd Gluetarr
docker build -t gluetun-webui-local:country .
```

Then add it to the compose file that runs Gluetun. A complete example, Gluetun included, is in
[`deploy/compose.example.yml`](deploy/compose.example.yml):

```yaml
gluetun-webui:
  image: gluetun-webui-local:country
  container_name: gluetun-webui
  restart: unless-stopped
  depends_on:
    gluetun:
      condition: service_healthy
  environment:
    GLUETUN_CONTROL_URL: http://gluetun:8000
    GLUETUN_API_KEY: ${GLUETUN_API_KEY}     # same key as in Gluetun's auth config.toml
    ALLOWED_COUNTRIES: all                  # or France,Romania,Panama; empty = no switch
    VPN_CONTROLS: "false"                   # if the role has no "PUT /v1/vpn/status"
  ports:
    - "127.0.0.1:3000:3000"                 # or a LAN address: the UI has no authentication
  read_only: true
  tmpfs:
    - /tmp
  security_opt:
    - no-new-privileges:true
  cap_drop:
    - ALL
```

The image has a healthcheck on `/api/livez`, which does not depend on Gluetun.
The UI is available at **http://localhost:3000**.

---

## Country switching

- `ALLOWED_COUNTRIES` lists the only names that can be sent to Gluetun (exact match), or `all`
  for every Surfshark WireGuard country in [`src/countries.json`](src/countries.json). Empty
  disables the feature.
- Names are Gluetun's spelling (e.g. `Marocco`); `countries.json` holds an optional display label
  and the ISO code used for the flag. Refresh the catalogue with
  `node scripts/update-countries.js`.
- The switch calls Gluetun's `PUT /v1/vpn/settings`: the tunnel restarts inside the same
  container, so containers using `network_mode: service:gluetun` keep their network. The change
  is **runtime only**: when Gluetun is recreated it goes back to `SERVER_COUNTRIES`.
- The route only accepts same-origin JSON requests, is rate limited (5/min) and allows one
  switch at a time per instance.

---

## Network Setup

Both Gluetun and the web UI must be on the same Docker network so `http://gluetun:8000` resolves.

**Same compose file**: put both services on the same network (most common):

```yaml
services:
  gluetun:
    networks:
      - arr-stack
  gluetun-webui:
    networks:
      - arr-stack

networks:
  arr-stack:
    driver: bridge
```

**Separate compose files**: reference Gluetun's existing network as external. Find its name
with `docker network ls`:

```yaml
networks:
  ext-network:
    external: true
    name: your_gluetun_network_name
```

---

## Multiple Instances

Each instance displays as a separate dashboard in a responsive grid. Use numbered environment
variables, up to 20 (`GLUETUN_1_URL` through `GLUETUN_20_URL`):

```yaml
environment:
  - GLUETUN_1_NAME=VPN 1
  - GLUETUN_1_URL=http://gluetun-1:8000
  - GLUETUN_1_API_KEY=token1        # optional

  - GLUETUN_2_NAME=VPN 2
  - GLUETUN_2_URL=http://gluetun-2:8000
  - GLUETUN_2_USER=admin            # optional (HTTP Basic auth)
  - GLUETUN_2_PASSWORD=secret
```

If no numbered variable is set, the single-instance variables are used (`GLUETUN_CONTROL_URL`,
`GLUETUN_API_KEY`…). Every value can also be read from a Docker secret
`/run/secrets/<lowercase variable name>` (e.g. `gluetun_api_key`): see
[`docker-compose.example.yml`](docker-compose.example.yml).

---

## Configuration

| Variable | Default | Description |
|---|---|---|
| `GLUETUN_{N}_URL` | – | Gluetun HTTP control server URL for instance N (1 to 20) |
| `GLUETUN_{N}_NAME` | `Instance {N}` | Display name for instance N |
| `GLUETUN_{N}_API_KEY` | _(empty)_ | API key for instance N, sent as `X-API-Key` |
| `GLUETUN_{N}_USER` / `GLUETUN_{N}_PASSWORD` | _(empty)_ | HTTP Basic auth for instance N |
| `GLUETUN_CONTROL_URL` | `http://gluetun:8000` | Single instance (used if no `GLUETUN_1_*` variable) |
| `GLUETUN_API_KEY`, `GLUETUN_USER`, `GLUETUN_PASSWORD` | _(empty)_ | Single-instance authentication |
| `ALLOWED_COUNTRIES` | _(empty)_ | Countries the switch may select (comma-separated, exact Gluetun names) or `all`; empty disables the switch |
| `VPN_CONTROLS` | `true` | `false` hides Start/Stop and disables their routes |
| `PORT` | `3000` | Port the web UI listens on |
| `TRUST_PROXY` | `false` | `true` only when running behind a reverse proxy |

---

## Security

- **The UI has no authentication.** Bind it to `127.0.0.1` or a LAN address, or put it behind an
  authenticating reverse proxy. Never expose it to the Internet as is.
- Only the VPN settings the UI displays are forwarded to the browser: Gluetun's
  `/v1/vpn/settings` response contains the WireGuard private key and other credentials.
  **If you ran upstream gluetun-webui (or Gluetarr before this fix) where others could reach it,
  rotate your WireGuard key.**
- Grant Gluetun's role only the routes you use; the example grants the 5 read routes plus
  `PUT /v1/vpn/settings`.
- Write routes refuse cross-origin requests and are rate limited, as are all API routes.
- Upstream error details are logged server-side only; the browser gets a generic message.
- The container runs as non-root with a read-only filesystem and all capabilities dropped.

### Reverse-proxy authentication

If you expose the UI beyond localhost, put it behind a reverse proxy with authentication, and
set `TRUST_PROXY=true` so that rate limiting sees the real client address.

**Caddy** (`Caddyfile`):
```
your.domain.com {
  basicauth {
    user $2a$14$<bcrypt-hash>
  }
  reverse_proxy localhost:3000
}
```
Generate a hash with: `caddy hash-password`

**Nginx** (`nginx.conf`):
```nginx
location / {
  auth_basic "Restricted";
  auth_basic_user_file /etc/nginx/.htpasswd;
  proxy_pass http://localhost:3000;
}
```
Generate a password file with: `htpasswd -c /etc/nginx/.htpasswd user`

**Traefik** (Docker labels):
```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.gluetun-webui.rule=Host(`your.domain.com`)"
  - "traefik.http.routers.gluetun-webui.middlewares=auth"
  - "traefik.http.middlewares.auth.basicauth.users=user:$$apr1$$<hash>"
```
Generate a hash with: `htpasswd -nb user password`

---

## Development

```bash
npm ci
npm test                                   # node:test against a fake Gluetun
GLUETUN_CONTROL_URL=http://127.0.0.1:9 ALLOWED_COUNTRIES=all PORT=3999 npm start
```

CI runs the tests on Node 22 and 26 and checks that the image builds and becomes healthy.

---

## Acknowledgments

- **[Sir-Scuzza/gluetun-webui](https://github.com/Sir-Scuzza/gluetun-webui)**: the upstream project
- **[Gluetun](https://github.com/qdm12/gluetun)**: the VPN client container this UI is built for
- **[gluetun-monitor](https://github.com/csmarshall/gluetun-monitor)**: a monitoring tool to pair
  with it

---

## License

Gluetarr is licensed under the **GNU Affero General Public License v3.0** (`LICENSE`). Code from
upstream gluetun-webui remains under its MIT license (`LICENSE-UPSTREAM-MIT`); third-party assets
are listed in `NOTICE.md`.
