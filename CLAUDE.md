# CLAUDE.md

Gluetarr is a small web UI that monitors and controls [Gluetun](https://github.com/qdm12/gluetun)
through its HTTP control server. It is a **fork of `Sir-Scuzza/gluetun-webui`** (merged at upstream
commit `268a3f3`, merge `3048b28`). The fork adds an **allowlisted country switch**, the
selected-country display, country flags, and deployment examples.

It is deployed in the companion repository `Back2CodeLabs/MediaCapacitarr` (`stacks/arr/compose.yaml`,
`docs/08-…` and `docs/09-…`), as the locally built image `gluetun-webui-local:country`, which is
published on the LAN only. Nothing is published to Docker Hub.

Everything in this repository (code, comments, docs, commit messages) is in **English**.

## Layout

| Path | Role |
|---|---|
| `src/server.js` | Express server: config parsing, rate limiters, security headers, proxy to Gluetun, country switch |
| `src/public/` | Vanilla JS front-end (`index.html`, `app.js`, `style.css`), **no build step, no framework** |
| `src/public/fonts/TwemojiCountryFlags.woff2` | Flag glyph font (Windows has none), third-party, do not modify |
| `src/countries.json` | Surfshark WireGuard country catalogue (100 entries) used by `ALLOWED_COUNTRIES=all` |
| `scripts/update-countries.js` | Regenerates `countries.json` from `qdm12/gluetun-servers` |
| `deploy/` | Fork's deployment notes, compose example and Gluetun role example |
| `docker-compose.example.yml`, `FINDINGS.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/` | Inherited from upstream (they still mention `scuzza/gluetun-webui`) |
| `tests/` | `node:test` suites against a fake Gluetun (`tests/helpers.js`); one file per env configuration |
| `.github/workflows/ci.yml` | Tests on Node 22 and 26, image build + healthcheck. `publish-docker.yml` (Docker Hub) is `workflow_dispatch` only |
| `.github/dependabot.yml` | npm, Docker base image and Actions updates |

## How it works

- The browser never talks to Gluetun. `server.js` forwards to `${instance.url}/v1/...` with
  `X-API-Key` (or Basic auth) via `gluetunFetch()` (5 s timeout, `redirect: 'error'`).
- Instances: `GLUETUN_{1..20}_URL/NAME/API_KEY/USER/PASSWORD`, else the legacy single instance
  `GLUETUN_CONTROL_URL` + `GLUETUN_API_KEY`, which is what MediaCapacitarr uses. Every value can
  also come from `/run/secrets/<lowercase name>`.
- `GET /api/:id/health` runs 5 upstream calls in parallel (`vpn/status`, `publicip/ip`,
  `portforward`, `dns/status`, `vpn/settings`) and returns 503 if all fail. The legacy routes
  (`/api/health`, `/api/status`, `/api/vpn/:action`…) target instance 1 and are kept for
  compatibility. The Docker healthcheck uses `GET /api/livez`, which never calls Gluetun.
- `VPN_CONTROLS=false` hides Start/Stop (`/api/instances` returns `vpnControls`) and their
  routes answer 404.
- Country switch: `PUT /api/:id/vpn/country {country}` → Gluetun
  `PUT /v1/vpn/settings {provider:{server_selection:{countries:[country]}}}` (45 s timeout). The
  tunnel restarts inside the container, so containers using `network_mode: service:gluetun` keep
  their network. It is **runtime only**: when Gluetun is recreated, it goes back to `SERVER_COUNTRIES`.
- `countries.json`: `name` is **Gluetun's spelling and is the value sent to Gluetun** (e.g.
  `Marocco`). The optional `label` is only for display (`Morocco`), and `code` is the ISO 3166-1
  alpha-2 code used for the flag emoji. Never "fix" a `name`. Add or adjust a `label` instead.

## Security invariants (do not weaken)

The UI has **no authentication** and is meant for the LAN only (or behind an authenticating
reverse proxy). That is why the server-side checks matter:

- **Never forward Gluetun's raw `/v1/vpn/settings`**: it contains the WireGuard private key,
  the pre-shared key and the OpenVPN credentials. Always go through `fetchVpnSettings()` /
  `publicVpnSettings()`, which keep only the displayed fields. A UI field that needs another
  setting must be added there explicitly. `tests/settings.test.js` checks that no secret leaks.
- **Country allowlist**: exact match against `ALLOWED_COUNTRIES` (empty = feature off, 404), names
  validated at startup by `^[A-Za-z][A-Za-z .'-]{1,39}$` (the same regex as MediaCapacitarr's
  `scripts/vpn-pays.sh`). Never forward a client-supplied value that is not in the list.
- Write routes: `requireSameOrigin` (Origin host must match Host) on country switch and
  Start/Stop, `requireJson` on the country switch, which also has its own rate limit (5/min) and
  allows one switch at a time per instance (409).
- Rate limiters: reads 120/min, VPN actions 10/min, static 1000/h. `express.json` limit is 2 kB.
- Upstream errors are logged server-side and the browser only gets a generic `Upstream error`.
- Strict CSP (`default-src 'self'`, no inline script or style): **no CDN, no inline `<script>`/
  `style=`**. Assets (fonts included) are served from `src/public`.
- Front-end: write data with `textContent` (`setText`/`setEl`). Anything interpolated into an
  `innerHTML` template goes through `escHtml()`. Session history is validated on restore.
- Container: `node:26-alpine` **pinned by digest**, `npm ci --omit=dev`, non-root user, run with
  `read_only`, `cap_drop: ALL`, `no-new-privileges`.

## Gluetun control-server roles (cross-repo constraint)

Gluetun ≥ 3.39.1 denies every control-server route that is not listed in a role in
`/gluetun/auth/config.toml`, and **refuses to start if a listed route does not exist** in its version.
The deployed role (`deploy/gluetun-auth.config.toml.example`, and
`stacks/arr/gluetun-auth/config.toml.example` in MediaCapacitarr) allows the 5 GET routes above
plus `PUT /v1/vpn/settings` only.

- Start/Stop (`PUT /v1/vpn/status`) is not granted: the deployment sets `VPN_CONTROLS=false`.
- Any new Gluetun endpoint the server calls must be added to both role examples, and the change
  documented in MediaCapacitarr.

## Commands

```bash
npm ci                                   # node_modules is gitignored. Node >= 20 (Dockerfile uses 26)
npm test                                 # node --test: tests/*.test.js, no linter
node --check src/server.js
node --check src/public/app.js

# Run without Gluetun: the UI loads, health returns 503, livez 200, the country select is filled
GLUETUN_CONTROL_URL=http://127.0.0.1:9 ALLOWED_COUNTRIES=all PORT=3999 node src/server.js
curl -s localhost:3999/api/instances

docker build -t gluetun-webui-local:country .     # the tag used by MediaCapacitarr
node scripts/update-countries.js [surfshark.json] # fails if a new country lacks an ISO code (EXTRA_CODES)
```

Changing dependencies means updating `package-lock.json` too (`npm ci` in the Dockerfile fails
otherwise). Each test file runs in its own process because `server.js` reads its env at load
time: a new configuration needs a new test file. Docker Desktop is available on this workstation
(`MSYS_NO_PATHCONV=1` for `docker run --tmpfs /tmp` from Git Bash), but the real Gluetun is only
on the server, so a country switch cannot be tested end-to-end here. Say so when reporting.

## Conventions

- Keep the upstream code structure and style (2-space indent, single quotes, `async`/`await`,
  `{ ok, data | error }` JSON responses) so that future upstream merges stay easy. Prefer small,
  additive changes over rewriting upstream code.
- Licensing: the repo is AGPL-3.0 (`LICENSE`). Upstream MIT notice in `LICENSE-UPSTREAM-MIT`, and
  third-party attributions (Twemoji CC BY 4.0, polyfill font MIT, gluetun-servers MIT) in
  `NOTICE.md`. Any new third-party asset gets an entry there.
- No secrets in the repo. Examples use placeholders (`CHANGE_ME`, `<LAN_IP>`), and real
  `.env`/`config.toml` stay untracked.
- Commits: English conventional commits (`feat:`, `feat(ui):`, `docs:`, `ci:`), with a body of
  bullet points explaining what changed and why. They are GPG-signed automatically (local git
  config), so do not disable signing. Commit or push only when asked. Default branch: `main`.
- Line endings: LF (`core.autocrlf=false`, no `.gitattributes`).
