import "./config.js";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
const here=path.dirname(fileURLToPath(import.meta.url));
const dir=path.resolve(process.env.DATA_DIR||path.join(here,"..","data"));
const dbFile=path.join(dir,"db.json");
export const COLLECTIONS=["messages","tasks","reminders","events","notes","moodHistory","voiceLog"];
const seed=()=>({
  schemaVersion:2,
  prefs:{lang:"ml",expression:"happy",accessory:"none",background:"white",bubble:true,
    engine:"auto",speaker:"shubh",hourly:true,autoVoice:false,llmEnabled:false,llmWhere:"server",voiceLogEnabled:false,
    mood:"happy",energy:70,joy:80,calm:60,focus:55,comfort:70,social:55,light:65,temp:26,
    wakePhrase:"rakavooo",haLights:false,haFan:false,haMusic:false},
  ...Object.fromEntries(COLLECTIONS.map(n=>[n,[]]))
});
let cache;
function persist(data){
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const tmp=dbFile+"."+randomUUID()+".tmp";
  try{const fd=fs.openSync(tmp,"wx",0o600);try{fs.writeFileSync(fd,JSON.stringify(data,null,2));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(tmp,dbFile)}
  finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
export function db(){
  if(cache)return cache;
  const initial=seed();
  if(fs.existsSync(dbFile)){
    const existing=JSON.parse(fs.readFileSync(dbFile,"utf8"));
    if(!existing||typeof existing!=="object"||Array.isArray(existing)||COLLECTIONS.some(n=>existing[n]!==undefined&&!Array.isArray(existing[n])))throw new Error("Invalid database; restore a known-good backup before starting.");
    if(existing.schemaVersion!==undefined&&![1,2].includes(existing.schemaVersion))throw new Error("Unsupported database schema; restore a compatible backup.");
    if(existing.prefs!==undefined&&(!existing.prefs||typeof existing.prefs!=="object"||Array.isArray(existing.prefs)))throw new Error("Invalid preferences in database");
    // No silent migration of future schemas or incompatible data.
    cache={...initial,...existing,schemaVersion:2,prefs:{...initial.prefs,...existing.prefs}};
  }else{persist(initial);cache=initial}
  return cache;
}
export function transaction(fn){
  const next=structuredClone(db());
  const result=fn(next);
  for(const n of ["messages","moodHistory","voiceLog"]) next[n]=next[n].slice(-1000);
  persist(next); cache=next;
  return result;
}
export const id=()=>randomUUID();
