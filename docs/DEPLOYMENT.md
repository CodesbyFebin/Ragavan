# Deployment and operational checklist

## Local and hosting

1. Install Node 22.12+ and npm; run `npm ci && npm run check`.
2. Create `.env` using the example. For local-only access leave HOST=127.0.0.1. For hosting set HOST=0.0.0.0, NODE_ENV=production, a unique RAGAVAN_PASSWORD (at least 16 characters) and a durable DATA_DIR.
3. Deploy the full repository to a Node-capable host. Build command: `npm ci && npm run build`; start command: `npm start`. Allow the host-assigned PORT. Do not deploy only client/dist to a static host; it needs the API.
4. Use an HTTPS reverse proxy with same-origin routing to both app and API. Set APP_ORIGIN to the exact public origin and COOKIE_SECURE=true. Ensure proxy forwards streaming responses without buffering and has an SSE read timeout > 30s.
5. Verify /api/health, password login and invalid credentials, /api/session, task persistence after restarting, and SSE. Configure providers in host secrets, test them individually, then enable auto voice/LLM. No secrets in Git, client bundle or URLs.

## Docker

Copy .env.example to .env, set a strong RAGAVAN_PASSWORD. Run `docker compose up --build -d`. The service binds host loopback and uses a named volume; use a TLS proxy on the host for network exposure. The runtime process runs as non-root. The Docker recipe is supplied but must be verified on the target host.

## Backup and restore

Stop the service before backing up DATA_DIR (v3.0 RC1: db.sqlite plus its -wal/-shm files; a legacy db.json is imported once and kept as db.json.migrated-<timestamp>) and, if established, DATA_DIR/push-private.json (includes private VAPID keys and device subscriptions); store backups encrypted with restricted access because they contain user messages and notes. Never share them publicly. Restore only a trusted backup while the server is stopped and keep the directory accessible to its runtime user. Malformed or unreadable JSON causes startup failure rather than silent loss. The app merges older v1 preferences with v2 defaults; backup first. Test restoration.

## Limits

- Single user; one server process. No multi-user identity, replicas, shared-store locks or horizontal scale. Use PostgreSQL/SQLite plus migration and multi-user auth before those needs.
- Sessions and rate limiter are memory-only and reset at restart; sessions and live connection counts are bounded, logout actively revokes streams, and sessions are rechecked during heartbeats. Reverse proxy should provide ingress rate limiting and TLS.
- Reports are persisted; SSE does not deliver voice with the browser closed. Opt-in Web Push for reminders persists device subscriptions and acceptance ledger separately. The managed Node process must stay awake for timely notifications. Missed due reminders are picked up at the next scheduler tick or authenticated API request; hourly reports do not backfill downtime.
- Browser wake-word is not offline hotword DSP and can stop due to browser permissions/lifecycle. Voice support varies by device. No voice biometrics or automatic human emotion recognition.
- LLM use is opt-in, no background training, no fabricated answers about provider presence. Home Assistant service replies acknowledge the request, not observed state.
- The previous 2.1 deployment on Hostinger was verified for HTTPS, authentication, Pages CORS, persistence and UI-level Malayalam Sarvam playback. A new release requires deployment-specific re-verification; no live hardware test is claimed.

Provider documentation: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api ; https://developers.home-assistant.io/docs/api/rest/ ; configured OpenAI-compatible LLM must implement /v1/chat/completions response contract.

## GitHub repository

The source is prepared for the existing CodesbyFebin/Ragavan repository. Commit only project source, lockfile, docs, test code and workflows (not .env, user records, node_modules or build output). The release ZIP includes the built frontend for local convenience, while Git ignores dist. A new deployment should use its own CI build.

Suggested remote setup after approval (empty repository only):

```sh
git init -b main
git add .
git commit -m "Ragavan 2.0 unified platform"
git remote add origin https://github.com/CodesbyFebin/Ragavan.git
git push -u origin main
```

Do not force-push over existing history. Use a branch and pull request if the repository has content.
