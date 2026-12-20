# Verification report · 20 December 2026

| Check | Result |
|---|---|
| Clean npm ci from committed lockfile | PASS; 173 packages installed |
| Node 24.24.0 TypeScript + Vite 7.3.8 build | PASS |
| Node 22.24.0 TypeScript + Vite 7.3.8 build | PASS |
| Node 24 automated API/domain suite | 21 passed, 0 failed, 0 skipped |
| Node 22 automated API/domain suite | 21 passed, 0 failed, 0 skipped |
| Headless Chromium browser smoke (Node 24) | PASS; 1440×900 desktop and 390×844 mobile; zero page errors |
| Headless Chromium browser smoke (Node 22) | PASS; zero page errors |
| npm audit (full dependency tree) | 0 reported known vulnerabilities |
| Actual account/hardware checks | NOT RUN; no Sarvam, LLM or Home Assistant credentials supplied |
| Docker and cloud deployment | NOT RUN; Docker engine unavailable locally, hosting not configured |
| Remote GitHub Actions | Prepared, not asserted as executed |

Browser checks: session login/logout, authenticated SSE connection, typed command, task creation and completion, original character expression/accessory, mood calculation, persisted note memory after reload, mobile width, private data export. Desktop and mobile screenshots were visually inspected; no horizontal overflow at the tested mobile size. Browser suite does not claim microphone, TTS audio or real provider calls.

API coverage: public health; auth-required personal routes; invalid/valid passwords; session cookie; cross-origin rejection; preference allowlist and range; durable storage and restricted permissions; task add/list/update/delete; Malayalam/Manglish; note recall; bad commands; deterministic mood; valid reminder date and single persisted notification; SSE report delivery; timezone; word-boundary parser; unavailable TTS/HA; optional LLM fail state; HA and LLM request/response contract with temporary localhost test server (not a deployed integration); transaction rollback; passwordless public startup guard; independent process DB reopen; export/clear/logout.

Production bundle after building: ~191 KB JS (~61 KB gzip), ~12 KB CSS (~3.4 KB gzip), favicon and HTML, excluding server dependencies.

The verification reflects local checks against synthetic test records only. No user records, provider keys or raw uploaded photos/video are included in the deliverable.

Reproduce:
```sh
npm ci
npm run check
npm audit --audit-level=moderate
python -m pip install playwright==1.62.0
python -m playwright install chromium
python tests/browser_smoke.py
```
