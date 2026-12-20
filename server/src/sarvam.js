// Sarvam Bulbul TTS proxy. Key stays on the server (.env), browser never sees it.
import { error, str, SPEAKERS, MOODS } from "./validation.js";
export { SPEAKERS };
import {providerFetch,readProviderJSON} from "./upstream.js";
const MOOD_PACE = { excited: 1.12, happy: 1.04, love: 0.96, calm: 0.95, thinking: 0.95, sad: 0.88, sleepy: 0.82, angry: 1.05, surprised: 1.08, listening: 1.0, speaking: 1.02 };


export async function sarvamTTS({ text, speaker = "shubh", mood = "happy", lang = "ml-IN" }) {
  const key = process.env.SARVAM_API_KEY;
  if (!key) { const e = new Error("SARVAM_API_KEY not set on server"); e.status = 501; throw e; }
  text=str(text, 1500);
  if (!SPEAKERS.includes(speaker) || !["ml-IN","en-IN"].includes(lang) || !MOODS.includes(mood)) throw error("Invalid voice or language");
  const res = await providerFetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST", signal: AbortSignal.timeout(20000), redirect: "error",
    headers: { "Content-Type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({
      text: String(text).slice(0, 1500),
      language_code: lang,
      speaker: SPEAKERS.includes(speaker) ? speaker : "shubh",
      model: "bulbul:v3",
      pace: Object.hasOwn(MOOD_PACE,mood) ? MOOD_PACE[mood] : 1.0,
      output_audio_codec: "mp3"
    })
  }, "Sarvam voice");
  const json = await readProviderJSON(res, 8*1024*1024);
  return decodeMp3(json?.audios?.[0]);
}

// The API contract is base64 MP3. Reject error documents or corrupt content
// before advertising an audio response; this is not a full codec validator.
export function decodeMp3(b64){
 if(typeof b64!=="string"||!b64||b64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))throw error("Sarvam returned invalid audio",502);
 const audio=Buffer.from(b64,"base64");
 if(audio.length<16||audio.toString("base64")!==b64||
    !(audio.subarray(0,3).toString()==="ID3"||(audio[0]===0xff&&(audio[1]&0xe0)===0xe0)))
  throw error("Sarvam returned invalid MP3 audio",502);
 return audio;
}
