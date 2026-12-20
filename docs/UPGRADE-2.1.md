# Ragavan 2.1.0 — repository audit and upgrade

Baseline: published main `afaecfe09e09f96aacf9d51739b99e03e2cd7f00`
(verified Hostinger entry point and GitHub Pages bearer-session fix).
Scope: source, client, API, storage, providers, deployment workflows, tests,
privacy documentation. No production data or credentials were accessed.

## Findings and changes

| Area | Finding | Remediation |
|---|---|---|
| Authentication | Trimmed passwords could not match exact configured bytes; login sessions unbounded | Exact password comparison, 64 active sessions, expiry pruning, immediate stream revocation |
| API safety | Malformed JSON can expose parser diagnostics; rate errors lacked retry guidance | Generic sanitized syntax/body-size errors, Retry-After, bounded limiter, per-provider limit and concurrency cap |
| Streaming | Unbounded client sockets; stalled streams; rapid reconnect loops | 32 stream cap, backpressure guard, revoke on logout, stream close on shutdown, 45s watchdog and bounded jittered retry |
| Providers | Upstream 401 could invalidate the app session; unbounded bodies/error content | Bounded response readers, safe status mapping, explicit timeout and provider errors, MP3 signature/base64 validation |
| Persistence | Unknown schema accepted, writes not synchronized | Refuse unknown or malformed schema/prefs; fsync temporary file before atomic replacement |
| Scheduling | Managed service may sleep; relative delay text scheduled for one hour | Catch up on authenticated requests; parse minute/hour/day delays with limits; strict ISO date validation |
| Reports | Completed/previously notified entries counted as outstanding | Filter completed and fired entries, bound task/title previews |
| NLP | Common English AI questions were routed into unrelated intents | Narrow time/date/tasks/device identity and greeting commands; support explicit task/note prefixes, bound summaries |
| Voice | Engine selection did not prove playback; explicit Sarvam silently switched providers | Show playback outcome, distinguish live and cached audio, only Auto falls back, timeout, clear private cache on logout |
| Client | Asynchronous requests could outlive a logged-out session | Session abort controller/epoch checks, clear private state, cancel model generation; serialize preference writes |
| Local LLM | Model download could publish stale engine after logout; privacy copy overstated local processing | Load lifecycle guard/cancellation, real data-flow disclosure |
| Organizer | No edit or search/filter | Search across groups, edit titles/dates, open/completed filtering, organizer overview and conversation search |
| Accessibility | Modal lacked keyboard trapping and focus restoration | Tab wrapping, Escape, focus restoration, readable contrast, responsive controls |
| Release | Pages could deploy before tests; no initial bundle budget | Test and audit before Pages build, CI audit includes development packages, 100 KiB compressed initial entry budget |

## Compatibility and rollout

- Schema stays at 2. Existing v2 JSON records and preferences continue to work.
- Keep the existing Hostinger entry `server/src/hostinger.js`, DATA_DIR,
  APP_ORIGIN, COOKIE_SECURE, password and Sarvam key. Do not re-enter secrets in
  GitHub or build environment.
- Back up private DATA_DIR/db.json before deployment. Do not run two independent
  Node processes against the same JSON file. Confirm new health version, Pages
  session, create/edit/complete/delete with temporary records and fresh Sarvam
  playback. Roll back to the previous commit if health or auth regress.
- New browser code can work with the previous API for ordinary operations;
  relative reminder syntax and provider hardening require the 2.1 backend.

## Honest release boundary

Local Node tests use isolated temp databases and test-only HTTP contracts.
Synthetic audio headers test server validation, not end-to-end speech quality.
WebLLM model inference needs a real supported WebGPU device; smart-home requires
configured hardware/services. Always-on background notifications are not assured
on managed hosting. Single-user JSON storage remains unsuitable for concurrent
replicas; session/rate state is process-local. The optional WebLLM chunk is large
and model weights require a separate user-initiated download. A build warning
about this lazy chunk is expected; the initial asset budget is enforced separately.

A numeric 100/100 security/quality rating would be misleading without external
penetration, accessibility, load, restore, device and production verification.

## Local verification record

- Node v24.24.0: 44/44 tests passed (31 existing plus 13 upgrade regressions).
- TypeScript and Vite production builds: passed for root and project Pages base.
- Real local Chromium: same-origin browser smoke and cross-origin Pages-style
  smoke passed with no uncaught page errors, including organizer search and
  edit, persistence, keyboard dismissal and actual cross-site bearer login
  with third-party cookies blocked.
- npm audit (full dependency graph): 0 reported vulnerabilities at validation;
  this is not a comprehensive vulnerability assessment.
- Initial JS + CSS compressed assets: 70,965 bytes in the checked build,
  below the 102,400-byte gate; lazy WebLLM runtime ~2.17 MB gzip.
- Live 2.1 Hostinger/Pages and real provider re-verification are separate
  deployment gates; production 2.0 was not modified during this upgrade.
