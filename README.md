# Ragavan · രാഘവൻ
<img width="2240" height="1120" alt="readme-banner" src="https://github.com/user-attachments/assets/f92d797d-c1da-4e9c-8231-6a0a5dc51cc6" />

**Ragavan 3.0 RC1 · Malayalam-first mood-aware personal voice companion.** Ragavan combines a hand-authored animated character with a persistent personal organizer and a deterministic multilingual command engine. Real optional server-side voice, LLM and home automation adapters have clear configuration and failure states.
<img width="576" height="1024" alt="ragavan-app" src="https://github.com/user-attachments/assets/68c40f1e-dc58-4728-bd87-ccdb531821b7" />

## Run locally

Requires Node.js 22.12+ (22 or 24 LTS) and npm.

```sh
npm ci
cp .env.example .env
npm run dev
```

Open http://localhost:5173. The API runs at http://127.0.0.1:8787; Vite proxies same-origin API calls. No API key is required for the character, text commands, memory, manager, mood studio or reports. To run the built application locally:

```sh
npm run check
npm start
```

Open http://localhost:8787. Set a strong unique `RAGAVAN_PASSWORD` before exposing it to a network. The server rejects passwordless network/production startup. See [deployment](docs/DEPLOYMENT.md).

## Working capabilities

- **Character:** 16 expressions, eight optional accessories plus none, eye blinking, animated expressions and speech movement, a configurable stage and character-only SVG export. The retained character geometry originates from the supplied mood-aware prototype.
- **Mood studio:** eight manual inputs (energy, comfort, social, light, temperature, joy, focus, calm); deterministic ordered rules, explanatory history and 11 manual moods. Character state is not a mental health assessment or camera-based emotion detector.
- **Chat and command engine:** Malayalam, Manglish and English. Try `സമയം എത്രയാ`, `samayam`, `time`, `tasks`, `add task finish notes`, `remember my appointment is Friday`, `my notes`, `remind me call Amma` (one hour), `remind me in 10 minutes to call Amma`, `report`, `joke`, `power up`. The engine is rule-based; an optional LLM handles unrecognized messages only.
- **Manager:** search, create, edit, complete and delete tasks, reminders, dated events and notes; reminders/events accept local date and time, stored as UTC. Reports use configured timezone (default Asia/Kolkata).
- **Realtime:** authenticated SSE pushes persisted reminders and hourly reports; reconnect reloads records. Opt-in Web Push can deliver generic background reminder notifications when the backend and browser push service are available. The service worker also caches the app shell for offline opening (API responses are never cached).
- **Local model:** unmatched messages can be answered in the browser — WebLLM on WebGPU, or a 4-bit ONNX model on the CPU through WebAssembly (transformers.js) when the browser has no WebGPU.
- **Voice:** browser speech synthesis and recognition, opt-in wake phrase, optional Sarvam Bulbul v3 text-to-speech and Saaras v4 speech-to-text with editable transcripts, bounded in-memory audio cache and stop playback. A browser may use network-backed recognition/synthesis, and microphone permission is required.
- **Data control:** SQLite persistence (`db.sqlite`, WAL, incremental transactions; a legacy `db.json` is migrated once with count verification and kept as a backup), user-visible errors for failed mutations, voice transcript log opt-in, authenticated export and selective deletion.
- **Accounts and devices (RC1):** per-user logins (scrypt), device list with revocation, sessions and rate limits stored in SQLite so a restart does not sign you out. `RAGAVAN_PASSWORD` remains the bootstrap owner credential.
- **Reminders (RC1):** a durable outbox — the fired flag, the chat message and one push row per device commit in the same transaction, so a crash cannot drop a due reminder.
- **Approvals (RC1):** high-risk home actions (`lights off`, `music off`) wait for an explicit approve/deny call instead of running the moment they are understood.
- **Scale (RC1):** collections paginate (`GET /api/<collection>?limit=&cursor=`) and no longer stop at 1,000 records; history retention is configurable and trimmed rows are archived rather than dropped.
- **Optional smart home:** explicit commands `lights on`, `lights off`, `fan on`, `music off` or Home settings. Calls only configured entity IDs and allowlisted services. Service acknowledgement is not physical state verification.

## Optional providers (not required)

Configure `.env` **server-side only**; never commit credentials.

| Provider | Environment | Status |
|---|---|---|
| Sarvam | `SARVAM_API_KEY` | Real TTS/STT and optional Sarvam Chat V2; verify individually in Settings. |
| LLM | Full `LLM_URL`, `LLM_MODEL`, optionally `LLM_API_KEY` | Custom OpenAI-compatible chat-completions request or Sarvam Chat V2 using the existing Sarvam key; explicitly enable in Engine. Only unmatched text, language and character mood are transmitted. No tools or persistence claims. |
| Home Assistant | `HA_URL`, `HA_TOKEN` and one or more `HA_LIGHT_ENTITY`, `HA_FAN_ENTITY`, `HA_MEDIA_ENTITY` | Real scoped service adapter. No physical device or account was connected in validation. |

Wake recognition requires a compatible browser and HTTPS or localhost. Automatic speech is off by default. Speak a particular response with its speaker button, or switch on automatic speech. Browser speech support and Malayalam voices vary by OS.

## Architecture

```text
React/Vite app ── same-origin REST ── Express API
     │                              ├── atomic JSON database
     │                              ├── deterministic command/mood engines
     │                              ├── opt-in Sarvam/LLM/Home Assistant
     └── authenticated fetch SSE ◄─ reminder/hourly scheduler
```

See the [2.2 production-readiness notes](docs/UPGRADE-2.2.md) and [2.1 audit and release notes](docs/UPGRADE-2.1.md), [API](docs/API.md), [audit](docs/AUDIT.md), [deployment](docs/DEPLOYMENT.md), [verification](docs/VERIFICATION.md).

## Tests

```sh
npm test                 # Node test runner; temporary database
npm run build            # TypeScript + production bundle
npm run audit:prod       # production dependency vulnerability check
```

CI runs the build and tests on Node 22 and 24. The project is a **single-user, single-server** release candidate, not a multi-tenant hosted SaaS. The JSON storage is not suitable for replicas/concurrent server processes. See deployment notes for backup/restore, HTTPS and scaling limitations.

Optional browser smoke test (after building): install Python Playwright and its Chromium browser, then run `python tests/browser_smoke.py` and `python tests/browser_accessibility.py`. Set `RAGAVAN_CHROMIUM_PATH` to an existing Chromium executable if needed. The test starts an isolated local server and does not use production credentials or data.

## GitHub Pages + HTTPS backend

[Open the Ragavan Pages frontend](https://codesbyfebin.github.io/Ragavan/).
Pages hosts the static client, **not** the Node API. Run the current backend on
an HTTPS Node-capable host. The current production backend is hosted on Hostinger.
Set the backend's environment server-side:

```dotenv
APP_ORIGIN=https://codesbyfebin.github.io
COOKIE_SECURE=true
RAGAVAN_PASSWORD=<your unique password, at least 16 characters>
```

Keep your existing SARVAM_API_KEY in the backend environment. Never put it or the
password in repository variables, frontend builds, or URLs.

Open the Pages frontend, enter your backend's HTTPS origin (without a path),
choose **Connect backend**, then sign in. The endpoint is remembered for the
browser tab; the authentication token lives only in memory. Reloading the Pages
client requires signing in again. The backend can accept first-party local
HttpOnly cookie sessions and allowlisted cross-origin bearer sessions; Pages does
not depend on third-party cookies. SSE uses authenticated fetch streaming.

For a permanent backend, optionally set the GitHub repository Actions variable
`API_URL` to its HTTPS origin. The next Pages build preconfigures that URL.
An alternate trusted HTTPS backend can be entered at runtime without a repository redeploy.
See [online deployment](docs/ONLINE.md) for setup, verification and limits.

## Local language model (WebLLM)

Settings → engine → **Answer unmatched messages with → Local model in this browser**
runs an LLM entirely on your machine through [WebLLM](https://github.com/mlc-ai/web-llm).
No inference key or remote model call is required. Messages and model replies are stored on the Ragavan backend; the weights download once
(Qwen2.5 0.5B ≈ 0.4 GB up to Llama 3.2 3B ≈ 1.9 GB) and are cached by the browser.

The runtime is WebAssembly, but the model maths runs as **WebGPU kernels**, so it
needs Chrome/Edge 113+ or Safari 26+ on macOS, plus a few GB of free RAM. Without
a WebGPU adapter the setting stays visible, the Load button is disabled and the
reason is shown — there is no CPU-only mode inside WebLLM.

The server's Content-Security-Policy is opened just enough for this
(`'wasm-unsafe-eval'`, a blob worker, and `huggingface.co` /
`raw.githubusercontent.com` for the weights and the model library). Set
`llmEnabled` and `llmWhere: "browser"` in prefs; `"server"` keeps using the
configured `LLM_URL` endpoint instead.
