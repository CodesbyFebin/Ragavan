# API contract

JSON mutations use `Content-Type: application/json`; STT accepts bounded raw audio. Same-origin or exact allowlisted cross-origin requests only; no permissive CORS. Network/production requires a password. Sessions are 12-hour opaque server-side tokens in HttpOnly SameSite=Strict cookies for first-party use, or memory-only bearer tokens for an explicitly configured APP_ORIGIN. Remote GET/mutations/SSE require Authorization: Bearer <token>; remote login returns that token, and remote cookies never authenticate.

| Method | Endpoint | Behavior |
|---|---|---|
| GET | /api/health | Minimal liveness (public) |
| GET | /api/session | Authentication status (public) |
| POST | /api/login | `{password}`; issues session cookie |
| POST | /api/logout | Revokes current session |
| GET | /api/capabilities | Configured provider flags; timezone; speakers |
| GET/PUT | /api/prefs | Read/validated partial update |
| POST | /api/mood/apply | Partial slider values; persist computed mood/reason |
| GET/POST | /api/tasks, /api/reminders, /api/events, /api/notes | List/create organizer records |
| PATCH/DELETE | /api/{managerCollection}/{id} | Modify/delete validated item; IDs immutable |
| GET/DELETE | /api/messages, /api/moodHistory, /api/voiceLog | List or clear records |
| DELETE | /api/{collection}/{id} or /api/{collection} | Delete single/across approved records |
| POST | /api/browser-reply | Replace a recent matching UNKNOWN response in explicitly enabled browser-model mode |
| POST | /api/command | `{text,lang}`; persisted user and assistant messages, intent, expression, mood, optional record |
| GET | /api/report | Generate summary, optional lang query |
| POST | /api/report/now | Persist and push report |
| GET | /api/events/stream | SSE hello, report, reminder, mood; heartbeat |
| POST | /api/tts/sarvam | `{text,speaker,mood,lang}` returns MP3 |
| POST | /api/stt/sarvam?lang=ml | Raw audio body under 4 MiB, supported audio MIME, returns transcript/model/elapsedMs; ml, manglish or en |
| POST | /api/stt/test | Fixed TTS → STT Malayalam reference roundtrip; returns transcript, expected, match |
| POST | /api/ai/test | Fixed non-private Malayalam prompt, provider, model, reply, elapsedMs |
| GET | /api/push/key | Public VAPID key only |
| POST | /api/push/subscribe | Browser PushSubscription JSON, known HTTPS push service only |
| POST | /api/push/status | `{endpoint}`; subscription status |
| POST | /api/push/unsubscribe | `{endpoint}`; revoke server subscription |
| POST | /api/push/test | `{endpoint}`; send private generic test, acceptance not delivery |
| POST | /api/cron/tick | Protected service-only authorization; catches up due reminders; no records returned |
| POST | /api/ha/call-service | `{domain,service}`; approved entity scoped server-side |
| GET | /api/export | JSON export of all personal records |

Organizers accept title (1–500 characters), done boolean; reminders and events also require ISO timestamp on creation. Preferences are allowlisted, mood sliders 0–100 except temperature 0–50°C. Commands 1–2,000 characters. Chat, mood and voice history retain the newest 1,000 entries each; manager collections cap at 1,000 records. Logs are opt-in; chat is persisted by default. The app never stores provider keys in export or database.

Error responses: `{error: "message"}`. HTTP 400 invalid input, 401 auth, 403 cross-origin, 404 missing, 405 read-only creation, 409 storage quota, 415 missing JSON, 429 rate limit, 501/503 unavailable provider, 502 upstream failure. Unexpected failures return generic 500.
