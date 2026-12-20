# Ragavan · രാഘവൻ — Full-Stack Source

Malayalam-first voice-assisted personal manager. Blue blob character, chat-first
full-white UI, speech bubble on top of his head, wake word **“Rakavooo”**,
hourly spoken reports, Sarvam Bulbul Malayalam TTS with browser fallback.

## Stack

| Layer | Tech |
|---|---|
| Client | React 18 + Vite + TypeScript (`client/`) |
| Server | Node 18+ + Express (`server/`) |
| Database | JSON file `server/data/db.json` (zero native deps, atomic writes) |
| Malayalam TTS | Sarvam Bulbul `bulbul:v3`, proxied server-side (key never reaches browser) |
| Browser TTS | `speechSynthesis`, Malayalam voices ranked first, natural/neural preferred |
| Speech in | Web Speech API (`ml-IN`), push-to-talk + continuous Rakavooo wake listening |
| Live push | Server-Sent Events `/api/events/stream` (hourly reports, due reminders) |
| Home Assistant | Optional REST proxy (`HA_URL` + `HA_TOKEN`) |

## Quick start

```bash
npm install
cp .env.example .env        # add SARVAM_API_KEY (dashboard.sarvam.ai)
npm run dev                 # server :8787 + client :5173 (proxies /api)
```

Open http://localhost:5173 — say **Rakavooo** after enabling wake listening in
Settings → Voice, or tap chips: Time, Report, Tasks, Joke, Lights, Music,
Power Up, Who?

Production (single port, server serves built client):

```bash
npm run prod                # build client, serve everything on :8787
# or Docker:
docker compose up --build   # http://localhost:8787, data in named volume
```

## Wiring

```
Browser (React) ──REST──▶ Express API ──▶ db.json (prefs/tasks/chat/…)
      │                      │
      │                      ├──▶ Sarvam Bulbul TTS (ml-IN mp3, mood pace)
      │                      ├──▶ Home Assistant REST (optional)
      ◀──SSE push────────────┤    hourly report + due reminders
      └── Web Speech API ────┘    wake word + browser-voice fallback
```

### API

| Endpoint | What |
|---|---|
| `GET /api/health` | status, `sarvamConfigured`, `haConfigured`, speakers |
| `GET/PUT /api/prefs` | language, expression, accessory, engine, speaker, hourly… |
| `GET/POST/PATCH/DELETE /api/:collection` | `messages tasks reminders events notes moodHistory voiceLog` |
| `POST /api/command` `{text, lang}` | parser → `{reply, intent, expression, mood}`; also writes chat + voice log; `add task …` / `remind me …` mutate data |
| `GET /api/report` · `POST /api/report/now` | hourly report text / broadcast now |
| `POST /api/tts/sarvam` `{text, speaker, mood}` | returns `audio/mpeg`; 501 if no key, real Sarvam status on failure |
| `POST /api/ha/call-service` | Home Assistant proxy |
| `GET /api/events/stream` | SSE: `report`, `reminder` events |

## Voice behaviour

- Engine **Auto** = Sarvam when `SARVAM_API_KEY` is set on the server and
  language is Malayalam, else browser voice. Explicit Sarvam/Browser selectable.
- Speakers: Neha, Pooja, Ishita, Kavya, Shubh, Rahul, Mani.
- Replies split into sentences, fetched per sentence, cached in memory —
  repeats cost 0 API calls. Mood sets pace (excited faster, sleepy slower).
- Sarvam failure surfaces the real status (e.g. `403`) and falls back to the
  browser voice instead of going silent.
- No Malayalam browser voice? The panel warns you. Edge ships the Malayalam
  “Swara” natural voice; Chrome/Windows usually need Sarvam.

## Commands

`time · സമയം എത്രയാ` · `report` · `tasks` · `add task buy milk` ·
`remind me call amma` · `joke` · `lights` · `music` · `power up` ·
`who are you` · `sleep` — in Malayalam, Manglish, or English.

## Project tree

```
ragavan-fullstack/
├── client/src/
│   ├── App.tsx                  chat-first UI + Settings drawer
│   ├── components/RagavanBlob.tsx  blue blob, 16 expressions, 8 accessories
│   ├── lib/api.ts               REST + SSE client
│   ├── lib/voice.ts             Sarvam/browser TTS, voice ranking, recognition
│   └── types.ts
├── server/src/
│   ├── index.js                 Express app, CRUD, command, TTS, HA, static
│   ├── parser.js                Malayalam/Manglish/English command engine
│   ├── report.js                hourly report builder
│   ├── sarvam.js                Bulbul proxy (server-side key)
│   ├── scheduler.js             SSE hub + hourly/reminder scheduler
│   ├── ha.js                    Home Assistant proxy
│   └── db.js                    JSON database
├── Dockerfile · docker-compose.yml · .env.example
└── package.json                 npm workspaces: dev / build / prod
```

## Notes

- Full white background everywhere; SVG export defaults to white, transparent
  selectable in Settings → Look.
- No blueprint. Character only, no scenery.
- Wake listening needs Chrome/Edge and a secure context (localhost counts).
- For a 24/7 speaker setup, run the server on any always-on box (Pi, mini-PC)
  on your LAN and open the client on a tablet/phone pointed at it; a bare USB
  stick in a Bluetooth speaker has no compute and cannot wake or run an LLM.
