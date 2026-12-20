# Ragavan online

## Backend options

GitHub Pages is the static frontend. The real persistent API and Sarvam proxy
need an always-running Node 22.12+ server, public HTTPS, and private storage.
Use a permanent Node host for availability. Do not deploy only client/dist
as the backend.

### Mac + temporary Cloudflare Tunnel

1. In the local clone, stop the old server and run git pull / npm ci.
2. Edit the existing .env. Keep SARVAM_API_KEY server-side. Set a unique
   password of at least 16 characters, APP_ORIGIN=https://codesbyfebin.github.io,
   and COOKIE_SECURE=true. Do not paste secrets into public pages or Git.
3. Run npm run prod; leave the terminal open.
4. In a second terminal: cloudflared tunnel --url http://127.0.0.1:8787
5. Open https://codesbyfebin.github.io/Ragavan/ and enter the fresh HTTPS
   tunnel origin in Backend HTTPS URL. Choose Connect backend. Confirm the
   displayed backend hostname before typing the password. No workflow rebuild
   or API_URL repository variable is needed for this connection.
6. Sign in, create a test task, verify it survives re-login, use Report now
   to verify live events, and test the Shubh Malayalam voice if configured.
   If the tunnel stops, reopen it and enter its new origin after signing out.

### Permanent Node host

Connect the repository to a Node-capable host. Build: npm ci && npm run build.
Start: npm start. Use the host-assigned PORT, HOST=0.0.0.0 if required, and a
persistent DATA_DIR. In the hosting secret settings:
- NODE_ENV=production
- APP_ORIGIN=https://codesbyfebin.github.io
- COOKIE_SECURE=true
- RAGAVAN_PASSWORD=(unique strong password)
- SARVAM_API_KEY=(your key, optional)
- DATA_DIR=(persistent private storage path)

For Hostinger Managed Node.js, use the Express preset, Node 22.x or 24.x,
repository root, and entry file `server/src/hostinger.js`. The API-only
deployment does not require a client build; GitHub Pages serves the frontend.
The hosting launcher imports its entry file, so the dedicated entry explicitly
calls the shared start function. Let the provider assign PORT. Put DATA_DIR
outside the provider-managed build and public web directories. Do not add
credentials to the repository. The managed platform can stop background timers
and limits individual request duration; reminders require an active server or
separately configured scheduled processing.

Use HTTPS only for remote clients and set its origin in the Pages connection
screen. Optionally set repository variable API_URL for a permanent preconfigured
endpoint and deploy Pages again; do not place credentials in Actions variables.

## Authentication and security

- A configured APP_ORIGIN requires a password even when server binds loopback.
- Preflight and actual requests from that exact origin are allowed. Other
  origins and unauthenticated cross-site requests are denied.
- First-party (local/server-hosted UI) uses a SameSite=Strict HttpOnly cookie.
- Remote login returns a 12-hour opaque bearer session to the approved origin.
  It is kept only in JavaScript memory; all requests, audio and fetch-based
  SSE authenticate with that token. Cross-origin cookies are omitted. Logout
  revokes the token; SSE also stops forwarding when its session is invalid.
- The manually selected backend origin is remembered in sessionStorage, not
  password or token. Reloading the remote page requires signing in again.
- HTTPS protects secrets in transit; never enter the password on a backend
  hostname you do not control. A quick tunnel is not an availability guarantee.
- This is a single-user, single-process app. An HTTPS ingress, backups and
  host rate limits are still needed. External voice and device calls require
  real user configuration.

## Regression verification

Run npm run check (includes tests/online.test.js).
Run the first-party browser smoke after a normal build. For the actual
Pages-style cross-site test (Chromium, distinct loopback origins):

```bash
VITE_BASE=/Ragavan/ VITE_API_URL="" npm run build
python tests/browser_online.py
```

Tests use isolated local databases and no production credentials. Real Sarvam
and Home Assistant verification is separate from these checks.
