import {api} from "./api";
export const hasMalayalamVoice=()=>window.speechSynthesis?.getVoices().some(v=>v.lang.toLowerCase().startsWith("ml"))||false;
let active:AbortController|null=null;
const cache=new Map<string,Blob>();
const pace:Record<string,number>={sleepy:.82,sad:.88,calm:.95,excited:1.12,angry:1.05};
export function clearVoiceCache(){stopSpeaking();cache.clear()}
export function stopSpeaking(){active?.abort();active=null;window.speechSynthesis?.cancel()}
function browserSpeech(text:string,lang:string,mood:string,signal:AbortSignal){
 return new Promise<void>((resolve,reject)=>{
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance)return reject(new Error("Browser speech synthesis unavailable"));
  const wanted=lang==="ml"?"ml":"en";
  const voices=window.speechSynthesis.getVoices().filter(v=>v.lang.toLowerCase().startsWith(wanted)).sort((a,b)=>Number(/natural|neural|swara/i.test(b.name))-Number(/natural|neural|swara/i.test(a.name)));
  if(lang==="ml"&&!voices.length)return reject(new Error("No Malayalam voice installed"));
  const u=new SpeechSynthesisUtterance(text);u.lang=lang==="ml"?"ml-IN":"en-IN";if(voices[0])u.voice=voices[0];u.rate=pace[mood]||1;
  const timer=setTimeout(()=>{window.speechSynthesis.cancel();cleanup();reject(new Error("Browser speech timed out"))},120000);
  const cleanup=()=>{clearTimeout(timer);signal.removeEventListener("abort",abort)};
  const finish=()=>{cleanup();resolve()};
  const abort=()=>{window.speechSynthesis.cancel();finish()};
  u.onend=finish;u.onerror=e=>{cleanup();reject(new Error("Browser voice: "+e.error))};
  signal.addEventListener("abort",abort,{once:true});if(signal.aborted)return abort();window.speechSynthesis.speak(u);
 });
}
function play(blob:Blob,signal:AbortSignal){
 return new Promise<void>((resolve,reject)=>{
  const url=URL.createObjectURL(blob),audio=new Audio(url);
  const timer=setTimeout(()=>{audio.pause();cleanup();reject(new Error("Audio playback timed out"))},120000);
  const cleanup=()=>{clearTimeout(timer);signal.removeEventListener("abort",abort);URL.revokeObjectURL(url)};
  const abort=()=>{audio.pause();cleanup();resolve()};
  audio.onended=()=>{cleanup();resolve()};audio.onerror=()=>{cleanup();reject(new Error("Audio playback failed"))};
  signal.addEventListener("abort",abort,{once:true});if(signal.aborted)return abort();audio.play().catch(e=>{cleanup();reject(e)});
 })
}
export async function speak(text:string,opts:{engine:string;speaker:string;mood:string;lang:string;sarvamConfigured:boolean;onStart?:()=>void;onEnd?:()=>void;onVerified?:(engine:"sarvam"|"browser",cached:boolean)=>void;onError?:(msg:string)=>void}){
 stopSpeaking();const controller=new AbortController();active=controller;const {signal}=controller;
 opts.onStart?.();
 const sarvam=opts.engine==="sarvam"||(opts.engine==="auto"&&opts.sarvamConfigured&&opts.lang!=="en");
 try{
  if(sarvam){
   if(!opts.sarvamConfigured)throw new Error("Sarvam is not configured");
   let cached=true;
   for(const part of text.match(/[\s\S]{1,1200}/gu)||[]){
    if(signal.aborted)return;
    const key=JSON.stringify([api.endpoint(),part,opts.speaker,opts.mood,opts.lang]);let blob=cache.get(key);
    if(!blob){cached=false;blob=await api.sarvamAudio(part,opts.speaker,opts.mood,opts.lang,signal);if(signal.aborted)return;if(cache.size>=12)cache.delete(cache.keys().next().value);cache.set(key,blob)}
    await play(blob,signal);
   }
   if(!signal.aborted)opts.onVerified?.("sarvam",cached);
  }else{await browserSpeech(text,opts.lang,opts.mood,signal);if(!signal.aborted)opts.onVerified?.("browser",false)}
 }catch(e:any){
  if(!signal.aborted){
   opts.onError?.(e.message);
   if(sarvam&&opts.engine==="auto"){try{await browserSpeech(text,opts.lang,opts.mood,signal);if(!signal.aborted)opts.onVerified?.("browser",false)}catch(f:any){if(!signal.aborted)opts.onError?.(f.message)}}
  }
 }finally{if(active===controller){active=null;opts.onEnd?.()}}
}
export function getRecognition(lang:string):any|null{
 const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;if(!SR)return null;
 const r=new SR();r.lang=lang==="ml"?"ml-IN":"en-IN";r.interimResults=false;r.maxAlternatives=1;return r;
}
