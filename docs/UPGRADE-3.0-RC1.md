# Ragavan 3.0 MAX — RC1 (production foundation)

Branch: `feat/ragavan-ultimate-3.0-max` · base: `main` (2.2.0, `496e730`)

RC1 is the reliability and security foundation from the 3.0 MAX plan. It changes the
storage engine, the scheduler, the delivery path, authentication and device actions.
It adds no new product features and no new hosting dependency.

## 1. The 14 audit findings, reproduced before the fix

`scripts/repro-audit.mjs` reproduces each finding against the real modules and a
throwaway `DATA_DIR` (it is evidence, not a re-implementation). On `main` it reports
**14/14 reproduced**; on this branch **0/14**.

```sh
node scripts/repro-audit.mjs          # prints REPRODUCED / NOT REPRODUCED per finding
```

| # | Finding | On main | RC1 |
|---|---|---|---|
| P0-1 | JSON database has no cross-process transaction isolation | two processes each committed 30 tasks → 30 survived | **fixed** — SQLite, one IMMEDIATE transaction per write |
| P0-2 | Reminder persistence and delivery are not one atomic operation | crash right after `tick()`: `fired=true`, 0 pending deliveries | **fixed** — durable outbox written in the same transaction |
| P1-3 | Every mutation clones and rewrites the entire database | one task insert rewrote the whole 173 KB `db.json` | **fixed** — row-level upsert/delete, only touched collections loaded |
| P1-4 | Histories silently keep only the latest 1,000 records | 1200 messages → 1000 kept, `RAGAVAN_HISTORY_MAX` ignored | **fixed** — configurable retention + archive table |
| P1-5 | Hourly scheduler checkpoint exists only in process memory | restart in the same hour writes a second report | **fixed** — checkpoint in `meta` |
| P1-6 | Sessions and rate limits reset on server restart | same cookie → 200 before restart, 401 after | **fixed** — `sessions` and `rate_limits` tables |
| P1-7 | Authentication uses one shared access password | `/api/users` 404, `/api/devices` 404, login takes only a password | **fixed** — users (scrypt), devices, revocable sessions |
| P1-8 | Organizer collections have a fixed 1,000-record limit | task #1001 → 409, list returns the whole array | **fixed** — no cap, `?limit=&cursor=` pagination |
| P1-9 | Authenticated API requests also trigger scheduler work | a due reminder fired on a plain `GET /api/prefs` | **fixed** — tick only from timer, cron and the reminder write hook |
| P1-10 | Device commands execute without a separate approval stage | "lights off" reached HA immediately; `/api/approvals` 404 | **fixed** — risk-based approvals |
| P2-11 | Browser inference requires WebGPU | `llm.ts` refuses without a WebGPU adapter | **fixed** — CPU/WebAssembly fallback (transformers.js, 4-bit ONNX) |
| P2-12 | Service worker does not cache the app for offline use | `sw.js` has no fetch handler | **fixed** — versioned app-shell cache, `/api/` never cached |
| P2-13 | Browser CI covers Chromium only | `ci.yml` installs chromium only | **fixed** — full browser suite on chromium and firefox; WebKit not covered (see 3a) |
| P2-14 | Scheduling depends on process availability and cron | in-process `setInterval` + external cron, no health signal | **fixed** — persisted checkpoints, boot recovery, `stale` health + cron reporting |

## 2. What changed

### Storage — `server/src/db.js`
- SQLite via `node:sqlite` (Node 22.12+, the existing engine requirement). WAL,
  `synchronous=FULL`, `busy_timeout=5000`, `foreign_keys=ON`; database file mode `0600`.
- One indexed table `items(collection, id, created_at, updated_at, at, done, data)` plus
  `prefs`, `meta`, `archive`, `users`, `devices`, `sessions`, `rate_limits`, `outbox`,
  `approvals`.
- `transaction(fn)` keeps the old draft API (`d.tasks.push(...)`, `d.prefs.lang = ...`)
  but loads only the collections the callback touches and commits the row-level diff in
  one `BEGIN IMMEDIATE` transaction. A throwing callback rolls back.
- Retention: `RAGAVAN_HISTORY_MAX` (default 1000) and `RAGAVAN_HISTORY_DAYS` (default 0);
  trimmed rows go to `archive` and are readable at `GET /api/archive/:collection`.

### Migration from `db.json`
- On first boot with a legacy `db.json`: validate (same fail-closed checks as v2 — an
  unsupported schema is refused and the file is left byte-identical), import everything in
  one transaction, verify the per-collection counts, then rename the file to
  `db.json.migrated-<timestamp>` (mode `0600`) and record the backup path in `meta`.
- Idempotent: `meta.legacy_imported` stops a second import; a failed import rolls back and
  leaves `db.json` untouched.

### Scheduler and delivery — `server/src/scheduler.js`, `server/src/push.js`
- Firing is one transaction: reminder `fired`/`firedAt`, the chat message and one `outbox`
  row per subscribed device commit together. A crash after commit leaves pending rows that
  the next tick (or the next boot) delivers.
- `dispatchOutbox(now, deliver)` is bounded (20 rows per pass), single-flight, retries with
  backoff (`30s·2^n`, capped at 1h), gives up after 5 attempts, and stores no reminder
  title in the payload — only the stable `ragavan-<hash>` tag.
- Checkpoints in `meta`: `scheduler.lastHour`, `scheduler.lastTickAt`, `scheduler.lastError`,
  `scheduler.consecutiveFailures`. `startScheduler()` runs a recovery tick on boot.
- `tick()` is no longer called from the authenticated-request middleware. It runs from the
  interval, from `POST /api/cron/tick`, and once after a reminder is created/rescheduled
  into the past.
- `GET /api/scheduler/health` reports last tick, last hour, last error, pending/dead outbox
  rows.

### Identity — `server/src/auth.js`, `server/src/index.js`
- `users` (scrypt hashes), `devices`, `sessions` (sha256 of the token only, cookie/bearer
  mode bound to the row, expiry) and `rate_limits` in SQLite.
- `RAGAVAN_PASSWORD` becomes the owner account on first boot (`RAGAVAN_USERNAME`,
  default `owner`); `/api/login` accepts `{username?, password, device?}` and still works
  with just `{password}` for existing clients. `POST /api/users`, `PATCH /api/users/:id`,
  `GET /api/devices`, `DELETE /api/devices/:id`, `GET /api/me`.
- Revoking a device deletes its sessions and closes its SSE streams.

### Approvals — `server/src/approvals.js`
- Risk per service: `turn_on`/`media_play` = low, `turn_off`/`media_pause` = high.
  `RAGAVAN_APPROVAL_THRESHOLD` (default `high`, `off` to disable) decides which actions wait.
- A high-risk command returns `intent: DEVICE_APPROVAL_REQUIRED` and does **not** call Home
  Assistant; `POST /api/approvals/:id/approve` executes it once (409 on replay), `/deny`
  discards it, and pending approvals expire after `RAGAVAN_APPROVAL_TTL_MINUTES`.

### Pagination
- `GET /api/<collection>` keeps returning the full array (existing client unchanged) and
  sets `X-Total-Count`; `?limit=&cursor=` returns `{items, nextCursor, total}`.

## 3. Verification (all run on this branch, Node 22.15.1)

| Check | Result |
|---|---|
| `npm test` (`node --test tests/*.test.js`) | 67 passed, 0 failed (53 existing + 14 new in `tests/rc1.test.js`, including scheduler staleness) |
| `scripts/repro-audit.mjs` | 0/14 reproduced |
| `npm run build` + `npm run check:bundle` | bundle built; 73,626 gzip bytes (budget 102,400) |
| `python tests/browser_smoke.py` | PASS — login, SSE, command, manager, mood, memory, reload, export, logout, zero page errors |
| `python tests/browser_accessibility.py` | PASS — no axe WCAG A/AA violations, service-worker push handler |
| `python tests/browser_online.py` | PASS — cross-site Pages session, no cookies, live SSE |
| `python tests/browser_offline.py` | PASS on chromium — shell cached, no `/api/` cached, page opens with the network off |
| Engine tab in headless Chromium (no WebGPU adapter) | shows the CPU/WebAssembly fallback and “Load model” is enabled |
| Concurrency test | two processes × 30 transactions → 60 rows, no `database is locked` |
| Crash-recovery test | process exits mid-delivery → outbox row still `pending` → next process delivers it |
| Restart test | same session cookie → 200 after restart; hourly checkpoint survives restart |

New tests live in `tests/rc1.test.js`: migration (counts, backup, idempotence), refused
incompatible schema, incremental writes, concurrent processes, pagination past 1,000,
retention + archive, no scheduler work on reads, persisted hourly checkpoint, outbox
crash recovery, retry/backoff/dead-letter, durable sessions, users/devices/revocation,
approval approve/deny/replay/expire, scheduler health.

## 3a. P2 follow-up in the same branch

- **P2-11 — CPU/WebAssembly fallback** (`client/src/lib/llm.ts`, `client/src/App.tsx`):
  `availableBackend()` returns `webgpu` when an adapter exists and otherwise `wasm`;
  the wasm path loads `@huggingface/transformers` lazily (4-bit ONNX twin of the selected
  model, `device: "wasm"`, `dtype: "q4"`) and the same `browserChat()` API serves both.
  The engine tab no longer disables “Load model” without a GPU — it says the model will
  run on the CPU and enables the button. The 579 kB gzip fallback chunk is a dynamic
  import; the initial bundle stays 70 kB gzip (budget 102 kB).
- **P2-12 — offline app shell** (`client/public/sw.js`, `client/src/lib/offline.ts`):
  the worker is registered on load, caches `index.html` plus the hashed JS/CSS/icons it
  references (versioned `ragavan-shell-v1`, old versions deleted on activate), serves
  navigation network-first with a cached fallback, assets cache-first, and **never**
  caches anything under `/api/` or another origin. Push handlers are unchanged.
  `tests/browser_offline.py` proves it: service worker active, shell cached, no API
  response cached, page reloads with the network switched off.
- **P2-13 — browser matrix** (`tests/browser_launch.py`, `ci.yml`): the browser tests take
  `RAGAVAN_BROWSER` (`chromium` default, `firefox`, `webkit`) and CI runs the full suite
  (smoke, accessibility, online, offline) on **chromium and firefox**. The accessibility
  test attaches to the app's own worker (`navigator.serviceWorker.ready`) and skips
  worker-side evaluation outside Chromium, where Playwright does not expose it. The
  client also gained an `AbortSignal.any` fallback for older WebKit.
  **WebKit is not covered:** Playwright's WebKit build on Linux cannot stream the SSE
  connection the app relies on (the app stays on “Reconnecting” after sign-in, so the
  smoke and accessibility tests fail there) and cannot reload from a service-worker
  cache while offline (“WebKit encountered an internal error”), so the offline test
  fails there too. The matrix therefore covers chromium and firefox; WebKit remains
  unverified.
- **P2-14 — scheduler health** (`server/src/scheduler.js`, `scripts/cron.mjs`):
  `schedulerHealth()` adds `intervalMs`, `staleAfterMs` and `stale` (no tick for three
  intervals ⇒ stale), the cron response carries the health snapshot and `cron.mjs`
  prints pending/dead outbox rows, consecutive failures and the last error.

## 4. Not in RC1 (planned, not claimed)

- No multi-tenant isolation: accounts are per user on one deployment, not separate data
  silos. Every user sees the same organizer — that is unchanged from v2.
- The Malayalam benchmark, private RAG, daily briefing, MCP tools, sync and the rest of the
  3.0 module list are RC2–RC5 work and are not implemented here.
- The CPU/WebAssembly model path is wired and the tab reports it, but no model was
  downloaded in this sandbox (huggingface.co is not reachable from it): the first real
  generation on CPU, and its speed, are unverified here. Locally this branch was checked
  on chromium only; CI covers chromium and firefox, and WebKit only for the offline shell.
- WebKit is not covered by CI: Playwright's WebKit build fails after sign-in (SSE streaming) and offline reload (service-worker navigation), see P2-13 above.
- Hostinger storage durability and real Sarvam/HA production calls were not re-verified
  here; CI runs the suite, the contract tests use local stub servers.
