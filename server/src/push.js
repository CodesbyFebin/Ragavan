// VAPID credentials and browser push endpoints stay outside the organizer
// database and exports. This single-process worker is intentionally bounded.
import fs from "node:fs";
import path from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import * as webpush from "web-push";
import {error} from "./validation.js";
import {db} from "./db.js";
const file=path.join(path.resolve(process.env.DATA_DIR||fileURLToPath(new URL("../data",import.meta.url))),"push-private.json");
const DAY=86400000;
let state,running=null;
function save(next){
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 const temp=file+"."+randomUUID()+".tmp";
 try{const fd=fs.openSync(temp,"wx",0o600);try{fs.writeFileSync(fd,JSON.stringify(next));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(temp,file);state=next}
 finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
function load(){
 if(state)return state;
 if(fs.existsSync(file)){state=JSON.parse(fs.readFileSync(file,"utf8"));if(!state.keys?.publicKey||!state.keys?.privateKey||!Array.isArray(state.subscriptions))throw error("Push storage unavailable",503)}
 else save({keys:webpush.generateVAPIDKeys(),subscriptions:[],deliveries:{}});
 return state;
}
const hash=s=>createHash("sha256").update(s).digest("hex");
export function validateSubscription(body){
 if(!body||typeof body!=="object"||typeof body.endpoint!=="string"||body.endpoint.length>2048)throw error("Invalid push subscription");
 let u;try{u=new URL(body.endpoint)}catch{throw error("Invalid push endpoint")}
 const allowed=u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com"||u.hostname.endsWith(".push.apple.com")||u.hostname.endsWith(".notify.windows.com");
 if(!allowed||u.protocol!=="https:"||u.username||u.password||u.port||u.hash||u.pathname==="/")throw error("Unsupported browser push service");
 const {p256dh,auth}=body.keys||{};
 const key=(s,n)=>typeof s==="string"&&/^[A-Za-z0-9_-]+={0,2}$/.test(s)&&Buffer.from(s,"base64url").length===n;
 if(!key(p256dh,65)||Buffer.from(p256dh,"base64url")[0]!==4||!key(auth,16))throw error("Invalid push encryption keys");
 return {endpoint:u.href,keys:{p256dh,auth}};
}
export function pushPublicKey(){return load().keys.publicKey}
export function subscribePush(body){
 const subscription=validateSubscription(body),next=structuredClone(load()),key=hash(subscription.endpoint);
 const old=next.subscriptions.find(s=>s.id===key);
 if(!old&&next.subscriptions.length>=10)throw error("Too many notification devices; disable one first",409);
 next.subscriptions=next.subscriptions.filter(s=>s.id!==key);
 next.subscriptions.push({id:key,subscription,since:old?.since||Date.now()});save(next);
 return {subscribed:true};
}
export function unsubscribePush(endpoint){
 if(typeof endpoint!=="string"||endpoint.length>2048)throw error("Invalid push endpoint");
 const next=structuredClone(load());next.subscriptions=next.subscriptions.filter(s=>s.id!==hash(endpoint));save(next);return {subscribed:false};
}
export function pushStatus(endpoint){return {subscribed:typeof endpoint==="string"&&endpoint.length<=2048&&load().subscriptions.some(s=>s.id===hash(endpoint))}}
async function send(sub,tag,keys){
 // No reminder titles, user content, or session data reach push providers.
 return webpush.sendNotification(sub.subscription,JSON.stringify({tag}),{TTL:3600,urgency:"normal",timeout:10000,vapidDetails:{subject:"https://codesbyfebin.github.io/Ragavan/",publicKey:keys.publicKey,privateKey:keys.privateKey}});
}
export async function testPush(endpoint){
 const data=load(),sub=data.subscriptions.find(s=>s.id===hash(String(endpoint)));
 if(!sub)throw error("Enable notifications on this browser first",409);
 try{await send(sub,"ragavan-test",data.keys);return {accepted:true}}
 catch(e){if([404,410].includes(e.statusCode))unsubscribePush(sub.subscription.endpoint);throw error("Push service did not accept notification",502)}
}
// Enumerate due persisted reminders. Each device records acceptance separately.
// Retry transient errors; after restart, pending deliveries are rediscovered.
// A crash between provider acceptance and fsync can duplicate a delivery;
// the service worker replaces notifications with the same stable tag.
export function dispatchPush(now=Date.now(),deliver=send){
 if(running)return running;
 if(!state&&!fs.existsSync(file))return Promise.resolve();
 const work=async()=>{
  const current=load();if(!current.subscriptions.length)return;
  const due=db().reminders.filter(r=>r.fired&&!r.done&&r.firedAt&&Date.parse(r.at)>=now-DAY&&Date.parse(r.firedAt)<=now);
  const expired=Object.keys(current.deliveries).filter(k=>current.deliveries[k].at<now-DAY);
  if(expired.length){const next=structuredClone(load());for(const k of expired)delete next.deliveries[k];save(next)}
  let count=0;
  for(const reminder of due)for(const device of current.subscriptions){
   if(count>=5)return;
   if(device.since>Date.parse(reminder.firedAt)||!load().subscriptions.some(s=>s.id===device.id))continue;
   // Recheck after any awaited send: a reminder may have been cancelled or edited.
   if(!db().reminders.some(r=>r.id===reminder.id&&!r.done&&r.fired&&r.firedAt===reminder.firedAt))continue;
   const tag="ragavan-"+hash(reminder.id+reminder.firedAt).slice(0,32),key=hash(tag+device.id);
   const record=load().deliveries[key];if(record&&(record.accepted||record.next>now||record.attempts>=5))continue;
   if(!record&&Object.keys(load().deliveries).length>=20000)return;
   count++;let accepted=false,remove=false;
   try{await deliver(device,tag,load().keys);accepted=true}catch(e){remove=[404,410].includes(e.statusCode)}
   const next=structuredClone(load());
   if(remove)next.subscriptions=next.subscriptions.filter(s=>s.id!==device.id);
   const attempts=(record?.attempts||0)+1;
   next.deliveries[key]={at:now,accepted,attempts,next:now+Math.min(3600000,30000*2**attempts)};
   save(next);
  }
 };
 running=work().finally(()=>{running=null});
 return running;
}
