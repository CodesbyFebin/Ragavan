import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import {generateKeyPairSync,randomBytes} from "node:crypto";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ragavan-production-"));
const password="local-test-only-password";
Object.assign(process.env,{RAGAVAN_SKIP_DOTENV:"1",DATA_DIR:dir,RAGAVAN_PASSWORD:password,HOST:"127.0.0.1",COOKIE_SECURE:"false",TZ:"Asia/Kolkata",APP_ORIGIN:"https://codesbyfebin.github.io",SARVAM_API_KEY:"",LLM_URL:"",LLM_MODEL:"",LLM_API_KEY:""});
const {createApp}=await import("../server/src/index.js");
const {audioFormat,sarvamSTT,STT_SAMPLE,speechRoundTrip}=await import("../server/src/sarvam.js");
const {llmInfo,chatCompletion}=await import("../server/src/llm.js");
const {validateSubscription,pushPublicKey}=await import("../server/src/push.js");
let server,base,token;
const origin="https://codesbyfebin.github.io",wav=Buffer.concat([Buffer.from("RIFF"),Buffer.alloc(4),Buffer.from("WAVE"),Buffer.alloc(40)]);
before(async()=>{
 server=createApp().listen(0,"127.0.0.1");await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
 const r=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:JSON.stringify({password})});
 token=(await r.json()).token;assert.ok(token);
});
after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true})});
const post=(route,body,auth=true,type="application/json",requestOrigin=origin)=>fetch(base+route,{method:"POST",headers:{"Content-Type":type,Origin:requestOrigin,...(auth?{Authorization:"Bearer "+token}:{})},body:type==="application/json"?JSON.stringify(body):body});
const get=route=>fetch(base+route,{headers:{Origin:origin,Authorization:"Bearer "+token}});
test("voice upload is protected by bearer, exact origin and 4 MiB body limit",async()=>{
 assert.equal((await post("/api/stt/sarvam?lang=ml",wav,false,"audio/wav")).status,401);
 assert.equal((await post("/api/stt/sarvam?lang=ml",wav,true,"audio/wav","https://evil.example")).status,403);
 assert.equal((await post("/api/stt/sarvam?lang=ml",Buffer.alloc(4*1024*1024+1),true,"audio/wav")).status,413);
 assert.equal((await post("/api/stt/sarvam?lang=ml",wav,true,"video/webm")).status,415);
 assert.equal((await post("/api/stt/sarvam?lang=ml",wav,true,"audio/wav")).status,503);
 assert.equal((await post("/api/stt/test",{},false)).status,401);
 assert.equal((await post("/api/ai/test",{},false)).status,401);
 assert.equal((await post("/api/stt/test",{})).status,501);
 assert.equal((await post("/api/ai/test",{})).status,503);
});
test("audio envelope validation rejects disguised content and oversized uploads",()=>{
 assert.equal(audioFormat(wav,"audio/wav").extension,"wav");
 assert.equal(audioFormat(Buffer.concat([Buffer.from([26,69,223,163]),Buffer.alloc(22)]),"audio/webm;codecs=opus").extension,"webm");
 for(const [data,type] of [[wav,"audio/mpeg"],[Buffer.alloc(8),"audio/wav"],[Buffer.alloc(4*1024*1024+1),"audio/wav"],[Buffer.from("<html>not audio</html>"),"audio/webm"]])assert.throws(()=>audioFormat(data,type));
});
test("Sarvam speech contract sends multipart Malayalam audio and does not expose credentials",async()=>{
 // Explicit in-process transport contract test; not a real provider response.
 const old=globalThis.fetch;process.env.SARVAM_API_KEY="contract-test-not-a-real-key";
 let calls=0;
 globalThis.fetch=async(url,opts)=>{
  calls++;assert.equal(url,"https://api.sarvam.ai/speech-to-text");assert.equal(opts.headers["api-subscription-key"],process.env.SARVAM_API_KEY);
  assert.equal(opts.redirect,"error");assert.equal(opts.body.get("model"),"saaras:v4");
  assert.equal(opts.body.get("language_code"),"ml-IN");assert.equal(opts.body.get("mode"),calls===1?"transcribe":"translit");
  assert.deepEqual(Buffer.from(await opts.body.get("file").arrayBuffer()),wav);return new Response(JSON.stringify({transcript:calls===1?"നമസ്കാരം":"namaskaram"}));
 };
 try{
  assert.equal((await sarvamSTT(wav,"audio/wav","ml")).transcript,"നമസ്കാരം");
  assert.equal((await sarvamSTT(wav,"audio/wav","manglish")).transcript,"namaskaram");
  await assert.rejects(sarvamSTT(wav,"audio/wav","xx"),/Invalid language/);
  assert.equal(calls,2);
 }finally{globalThis.fetch=old;delete process.env.SARVAM_API_KEY}
});
test("Sarvam roundtrip verifies normalized reference rather than accepting any transcript",async()=>{
 const old=globalThis.fetch;process.env.SARVAM_API_KEY="contract-test";
 let transcript=STT_SAMPLE;
 globalThis.fetch=async(url)=>{
  if(url.endsWith("/text-to-speech"))return new Response(JSON.stringify({audios:[Buffer.concat([Buffer.from("ID3"),Buffer.alloc(30)]).toString("base64")]}));
  assert.ok(url.endsWith("/speech-to-text"));return new Response(JSON.stringify({transcript}));
 };
 try{assert.equal((await speechRoundTrip()).match,true);transcript="മറ്റൊരു വാചകം";assert.equal((await speechRoundTrip()).match,false)}
 finally{globalThis.fetch=old;delete process.env.SARVAM_API_KEY}
});
test("Sarvam AI provider is opt-in, uses fixed v2 endpoint and scope-limited request",async()=>{
 assert.equal(llmInfo(),null);
 process.env.SARVAM_API_KEY="contract-test";
 const old=globalThis.fetch;const info=llmInfo();assert.equal(info.model,"sarvam-105b-conversations");
 globalThis.fetch=async(url,opts)=>{
  assert.equal(String(url),"https://api.sarvam.ai/v2/chat/completions");assert.equal(opts.headers["api-subscription-key"],"contract-test");
  const body=JSON.parse(opts.body);assert.equal(body.model,info.model);assert.equal(body.messages.length,2);assert.equal(body.messages[1].content,"explain rain");assert.equal(body.max_tokens,300);assert.match(body.messages[0].content,/no tools/);
  return new Response(JSON.stringify({choices:[{message:{content:"മഴ വെള്ളത്തുള്ളികളാണ്."}}]}));
 };
 try{assert.equal(await chatCompletion("explain rain","ml","calm"),"മഴ വെള്ളത്തുള്ളികളാണ്.");process.env.LLM_URL="https://example.test";assert.equal(llmInfo(),null)}
 finally{globalThis.fetch=old;delete process.env.SARVAM_API_KEY;delete process.env.LLM_URL}
 const prefs=await (await get("/api/prefs")).json();assert.equal(prefs.llmEnabled,false);
});
const keys=(()=>{const {publicKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});const jwk=publicKey.export({format:"jwk"});return {p256dh:Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,"base64url"),Buffer.from(jwk.y,"base64url")]).toString("base64url"),auth:randomBytes(16).toString("base64url")}})();
test("push endpoint SSRF allowlist and encryption validation",()=>{
 for(const endpoint of ["http://fcm.googleapis.com/send/x","https://127.0.0.1/send/x","https://fcm.googleapis.com.evil.test/send/x","https://evil.test@fcm.googleapis.com/send/x","https://fcm.googleapis.com:444/send/x","https://fcm.googleapis.com/#x","https://169.254.169.254/latest/meta-data"])assert.throws(()=>validateSubscription({endpoint,keys}));
 assert.throws(()=>validateSubscription({endpoint:"https://fcm.googleapis.com/fcm/send/test",keys:{...keys,auth:"abc"}}));
 assert.equal(validateSubscription({endpoint:"https://fcm.googleapis.com/fcm/send/test",keys}).endpoint,"https://fcm.googleapis.com/fcm/send/test");
});
test("push opt-in is authenticated, VAPID survives re-open, and secrets are not exported",async()=>{
 const key=await (await get("/api/push/key")).json();assert.equal(Buffer.from(key.publicKey,"base64url").length,65);assert.equal(pushPublicKey(),key.publicKey);
 const endpoint="https://fcm.googleapis.com/fcm/send/contract-only";
 assert.equal((await post("/api/push/subscribe",{endpoint,keys},false)).status,401);
 assert.equal((await post("/api/push/subscribe",{endpoint,keys})).status,200);
 assert.equal((await (await post("/api/push/status",{endpoint})).json()).subscribed,true);
 const raw=fs.readFileSync(path.join(dir,"push-private.json"),"utf8"),data=JSON.parse(raw);
 assert.equal(data.keys.publicKey,key.publicKey);assert.equal(fs.statSync(path.join(dir,"push-private.json")).mode&0o777,0o600);
 const exported=await (await get("/api/export")).text();assert.ok(!exported.includes(endpoint)&&!exported.includes(data.keys.privateKey)&&!exported.includes(keys.auth));
 assert.equal((await post("/api/push/unsubscribe",{endpoint})).status,200);
 assert.equal((await (await post("/api/push/status",{endpoint})).json()).subscribed,false);
});
test("durable reminder outbox: fire+enqueue is one transaction, retries with backoff, excludes private title",async()=>{
 const {subscribePush,unsubscribePush}=await import("../server/src/push.js");
 const {dispatchOutbox,tick}=await import("../server/src/scheduler.js");
 const {sqlite,transaction}=await import("../server/src/db.js");
 const endpoint="https://fcm.googleapis.com/fcm/send/contract-retry";
 subscribePush({endpoint,keys});
 const now=Date.now()+1000,at=new Date(now).toISOString();
 transaction(d=>{d.reminders.push({id:"contract-retry",title:"private title sentinel",at,done:false})});
 let calls=0;
 const deliver=async(device,tag)=>{calls++;assert.equal(device.subscription.endpoint,endpoint);assert.match(tag,/^ragavan-[a-f0-9]{32}$/);assert.ok(!tag.includes("private"));if(calls===1)throw new Error("contract transient failure")};
 try{
  // one pass: the reminder is marked fired, the message and the outbox row commit together, first delivery attempt fails
  await tick(new Date(now),deliver);assert.equal(calls,1);
  let row=sqlite().prepare("SELECT status,attempts,payload FROM outbox WHERE ref='contract-retry'").get();
  assert.equal(row.status,"pending");assert.equal(row.attempts,1);assert.ok(!row.payload.includes("private"));
  // backoff: not retried early
  await dispatchOutbox(now+1000,deliver);assert.equal(calls,1);
  await dispatchOutbox(now+120000,deliver);assert.equal(calls,2);
  await dispatchOutbox(now+180000,deliver);assert.equal(calls,2);
  row=sqlite().prepare("SELECT status,attempts,delivered_at FROM outbox WHERE ref='contract-retry'").get();
  assert.equal(row.status,"delivered");assert.equal(row.attempts,2);assert.ok(row.delivered_at>0);
  // a second tick never re-fires or re-enqueues the same reminder
  await tick(new Date(now+1000),deliver);assert.equal(calls,2);
  assert.equal(sqlite().prepare("SELECT COUNT(*) AS n FROM outbox WHERE ref='contract-retry'").get().n,1);
 }finally{unsubscribePush(endpoint);transaction(d=>{d.reminders=d.reminders.filter(r=>r.id!=="contract-retry")});sqlite().prepare("DELETE FROM outbox WHERE ref='contract-retry'").run()}
});
test("cron is a narrow service credential, not a user session or query-string secret",async()=>{
 const {cronToken}=await import("../server/src/cron-auth.js");
 const key=cronToken();assert.match(key,/^[a-f0-9]{64}$/);assert.notEqual(key,password);
 const call=(headers={},suffix="")=>fetch(base+"/api/cron/tick"+suffix,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:"{}"});
 assert.equal((await call()).status,401);
 assert.equal((await call({Authorization:"Bearer "+token})).status,401);
 assert.equal((await call({Authorization:"Bearer "+key,Origin:origin})).status,401);
 assert.equal((await call({},"?key="+key)).status,401);
 const cronBody=await (await call({Authorization:"Bearer "+key})).json();assert.equal(cronBody.ok,true);assert.equal(typeof cronBody.scheduler.outboxPending,"number");
 assert.equal((await fetch(base+"/api/export",{headers:{Authorization:"Bearer "+key}})).status,401);
});
