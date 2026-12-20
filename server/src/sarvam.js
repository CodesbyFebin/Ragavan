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

// Short, explicitly submitted recordings only. Validate container signatures;
// the upstream decoder validates duration and codec. No recordings are saved.
export const STT_MAX_BYTES=4*1024*1024;
export const STT_MODEL="saaras:v4";
export function audioFormat(audio,type){
 if(!Buffer.isBuffer(audio)||audio.length<16||audio.length>STT_MAX_BYTES)throw error("Audio must be between 16 bytes and 4 MiB",400);
 const mime=String(type||"").split(";")[0].toLowerCase(),head=audio.subarray(0,16);
 const formats={
  "audio/mpeg":["mp3",head.subarray(0,3).toString()==="ID3"||(head[0]===255&&(head[1]&224)===224)],
  "audio/wav":["wav",head.subarray(0,4).toString()==="RIFF"&&head.subarray(8,12).toString()==="WAVE"],
  "audio/x-wav":["wav",head.subarray(0,4).toString()==="RIFF"&&head.subarray(8,12).toString()==="WAVE"],
  "audio/webm":["webm",head.subarray(0,4).equals(Buffer.from([26,69,223,163]))],
  "audio/ogg":["ogg",head.subarray(0,4).toString()==="OggS"],
  "audio/mp4":["mp4",head.subarray(4,8).toString()==="ftyp"],
  "audio/x-m4a":["m4a",head.subarray(4,8).toString()==="ftyp"]
 };
 if(!Object.hasOwn(formats,mime)||!formats[mime][1])throw error("Unsupported or invalid recording; use MP3, WAV, WebM, Ogg or M4A",415);
 return {mime,extension:formats[mime][0]};
}
export async function sarvamSTT(audio,type,lang="ml"){
 const key=process.env.SARVAM_API_KEY;
 if(!key)throw error("Sarvam speech recognition not configured",503);
 if(!["ml","manglish","en"].includes(lang))throw error("Invalid language");
 const {mime,extension}=audioFormat(audio,type);
 const form=new FormData();
 form.append("file",new Blob([audio],{type:mime}),"recording."+extension);
 form.append("model",STT_MODEL);
 form.append("language_code",lang==="en"?"en-IN":"ml-IN");
 form.append("mode",lang==="manglish"?"translit":"transcribe");
 const start=Date.now();
 const response=await providerFetch("https://api.sarvam.ai/speech-to-text",{method:"POST",headers:{"api-subscription-key":key},body:form,signal:AbortSignal.timeout(25000),redirect:"error"},"Sarvam recognition");
 const body=await readProviderJSON(response,256*1024);
 if(typeof body?.transcript!=="string"||!body.transcript.trim())throw error("No speech recognized; try a clear short recording",422);
 return {transcript:body.transcript.trim().slice(0,2000),language:lang==="en"?"en-IN":"ml-IN",model:STT_MODEL,elapsedMs:Date.now()-start};
}
export const STT_SAMPLE="നമസ്കാരം. ഇന്ന് നല്ലൊരു ദിവസമാണ്.";
export async function speechRoundTrip(){
 const audio=await sarvamTTS({text:STT_SAMPLE,speaker:"mani",mood:"calm",lang:"ml-IN"});
 const result=await sarvamSTT(audio,"audio/mpeg","ml");
 const normalize=s=>s.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]/gu,"");
 return {...result,expected:STT_SAMPLE,match:normalize(result.transcript)===normalize(STT_SAMPLE),source:"synthesized Malayalam reference"};
}
