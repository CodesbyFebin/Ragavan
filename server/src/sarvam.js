// Sarvam Bulbul TTS proxy. Key stays on the server (.env), browser never sees it.
import { error, str, SPEAKERS } from "./validation.js";
export { SPEAKERS };
const MOOD_PACE = { excited: 1.12, happy: 1.04, love: 0.96, calm: 0.95, thinking: 0.95, sad: 0.88, sleepy: 0.82, angry: 1.05, surprised: 1.08, listening: 1.0, speaking: 1.02 };


export async function sarvamTTS({ text, speaker = "shubh", mood = "happy", lang = "ml-IN" }) {
  const key = process.env.SARVAM_API_KEY;
  if (!key) { const e = new Error("SARVAM_API_KEY not set on server"); e.status = 501; throw e; }
  str(text, 1500);
  if (!SPEAKERS.includes(speaker) || !["ml-IN","en-IN"].includes(lang)) throw error("Invalid voice or language");
  const res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST", signal: AbortSignal.timeout(20000), redirect: "error",
    headers: { "Content-Type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({
      text: String(text).slice(0, 1500),
      language_code: lang,
      speaker: SPEAKERS.includes(speaker) ? speaker : "shubh",
      model: "bulbul:v3",
      pace: MOOD_PACE[mood] ?? 1.0,
      output_audio_codec: "mp3"
    })
  });
  if (!res.ok) {
    const e = new Error(`Sarvam voice failed: ${res.status}`);
    e.status = res.status; throw e;
  }
  const json = await res.json();
  const b64 = json.audios?.[0];
  if (!b64) { const e = new Error("Sarvam returned no audio"); e.status = 502; throw e; }
  return Buffer.from(b64, "base64");
}
