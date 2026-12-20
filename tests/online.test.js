import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import {spawnSync} from "node:child_process";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ragavan-online-"));
const origin="https://codesbyfebin.github.io";
const password="test-only-long-ragavan-pass";
Object.assign(process.env,{RAGAVAN_SKIP_DOTENV:"1",DATA_DIR:dir,RAGAVAN_PASSWORD:password,
 APP_ORIGIN:origin,HOST:"127.0.0.1",COOKIE_SECURE:"true",SARVAM_API_KEY:"",
 HA_URL:"",HA_TOKEN:"",LLM_URL:"",LLM_MODEL:""});
const {createApp}=await import("../server/src/index.js");
let server,base,bearer;
before(async()=>{server=createApp().listen(0,"127.0.0.1");await once(server,"listening");base="http://127.0.0.1:"+server.address().port});
after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true})});
const cross={Origin:origin,"Sec-Fetch-Site":"cross-site"};
async function call(url,method="GET",body,headers=cross){
 return fetch(base+url,{method,headers:{...headers,...(body!==undefined?{"Content-Type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
}
const withBearer=(token=bearer)=>({...cross,Authorization:"Bearer "+token});
test("real Pages preflight permits JSON and Authorization, without wildcard or cookies",async()=>{
 const r=await call("/api/login","OPTIONS",undefined,{...cross,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,content-type"});
 assert.equal(r.status,204);assert.equal(r.headers.get("access-control-allow-origin"),origin);
 assert.match(r.headers.get("access-control-allow-headers"),/Authorization/i);
 assert.equal(r.headers.get("access-control-allow-credentials"),null);
 assert.match(r.headers.get("vary"),/Origin/i);
});
test("actual Sec-Fetch-Site cross-site Pages session GET is allowed but unauthenticated",async()=>{
 const r=await call("/api/session");assert.equal(r.status,200);assert.deepEqual(await r.json(),{required:true,authenticated:false});
 assert.equal((await call("/api/tasks")).status,401);
});
test("unknown origins and missing-origin cross-site requests are rejected",async()=>{
 for(const h of [{Origin:"https://evil.example","Sec-Fetch-Site":"cross-site"},{Origin:"null","Sec-Fetch-Site":"cross-site"},{"Sec-Fetch-Site":"cross-site"}]){
  const r=await call("/api/session","GET",undefined,h);assert.equal(r.status,403);assert.equal(r.headers.get("access-control-allow-origin"),null);
 }
 assert.equal((await call("/api/login","OPTIONS",undefined,{Origin:"https://evil.example","Sec-Fetch-Site":"cross-site"})).status,403);
});
test("cross-site login uses bearer session with no Set-Cookie and bad password fails",async()=>{
 assert.equal((await call("/api/login","POST",{password:"wrong"})).status,401);
 const r=await call("/api/login","POST",{password});assert.equal(r.status,200);
 const j=await r.json();assert.match(j.token,/^[a-f0-9]{64}$/);bearer=j.token;
 assert.equal(r.headers.get("set-cookie"),null);
 const session=await call("/api/session","GET",undefined,withBearer());assert.deepEqual(await session.json(),{required:true,authenticated:true});
});
test("remote bearer works only for the configured origin and token type",async()=>{
 assert.equal((await call("/api/prefs","GET",undefined,withBearer())).status,200);
 assert.equal((await call("/api/prefs","GET",undefined,withBearer("0".repeat(64)))).status,401);
 assert.equal((await call("/api/prefs","GET",undefined,{Origin:"https://evil.example",Authorization:"Bearer "+bearer})).status,403);
 assert.equal((await call("/api/prefs","GET",undefined,{Authorization:"Bearer "+bearer})).status,401);
 const login=await call("/api/login","POST",{password},{Origin:base,"Sec-Fetch-Site":"same-origin"});
 assert.equal(login.status,200);const firstPartyCookie=login.headers.get("set-cookie").split(";")[0];
 assert.match(login.headers.get("set-cookie"),/HttpOnly; Secure; SameSite=Strict/);
 assert.equal((await login.json()).token,undefined);
 // Cookie can't authenticate cross-origin requests; bearer can't be re-used as cookie.
 assert.equal((await call("/api/prefs","GET",undefined,{...cross,Cookie:firstPartyCookie})).status,401);
 assert.equal((await call("/api/prefs","GET",undefined,{Cookie:"ragavan_session="+bearer})).status,401);
 assert.equal((await call("/api/prefs","GET",undefined,{Origin:base,Cookie:firstPartyCookie})).status,200);
});
test("authenticated cross-origin mutations and persistent state work",async()=>{
 const r=await call("/api/command","POST",{text:"add task online check",lang:"en"},withBearer());assert.equal(r.status,200);
 const list=await call("/api/tasks","GET",undefined,withBearer());assert.ok((await list.json()).some(t=>t.title==="online check"));
 const audio=await call("/api/tts/sarvam","POST",{text:"hello"},withBearer());assert.equal(audio.status,501);assert.equal(audio.headers.get("access-control-allow-origin"),origin);
});
test("cross-origin bearer SSE receives persisted report and invalidates on logout",async()=>{
 const controller=new AbortController();
 try{
  const stream=await fetch(base+"/api/events/stream",{headers:{...withBearer(),Accept:"text/event-stream"},signal:controller.signal});
  assert.equal(stream.status,200);assert.match(stream.headers.get("content-type"),/text\/event-stream/);
  const reader=stream.body.getReader(),decoder=new TextDecoder();
  assert.match(decoder.decode((await reader.read()).value),/event: hello/);
  const report=await call("/api/report/now","POST",{},withBearer());assert.equal(report.status,200);
  const event=await reader.read();assert.match(decoder.decode(event.value),/event: report/);
  assert.equal((await call("/api/logout","POST",{},withBearer())).status,200);
  assert.equal((await call("/api/prefs","GET",undefined,withBearer())).status,401);
  // Log in a fresh session, broadcast, ensure the revoked stream does not see it.
  const newLogin=await call("/api/login","POST",{password});bearer=(await newLogin.json()).token;
  await call("/api/report/now","POST",{},withBearer());
  assert.equal((await reader.read()).done,true);
 }finally{controller.abort()}
});
test("WebLLM reply can replace only a genuine UNKNOWN record in browser mode",async()=>{
 const headers=withBearer();assert.equal((await call("/api/browser-reply","POST",{text:"reply",messageId:"invalid"},headers)).status,409);
 await call("/api/prefs","PUT",{llmEnabled:true,llmWhere:"browser"},headers);
 const result=await call("/api/command","POST",{text:"explain quantum physics",lang:"en"},headers);
 const out=await result.json();assert.equal(out.intent,"UNKNOWN");
 const messageId=out.messages.find(m=>m.role==="ragavan").id;
 const reply=await call("/api/browser-reply","POST",{messageId,text:"Locally generated test reply"},headers);
 assert.equal(reply.status,200);assert.equal((await reply.json()).intent,"BROWSER_LLM");
 assert.equal((await call("/api/browser-reply","POST",{messageId,text:"overwrite"},headers)).status,409);
 const messages=await call("/api/messages","GET",undefined,headers);assert.ok((await messages.json()).some(m=>m.id===messageId&&m.text==="Locally generated test reply"));
});
test("APP_ORIGIN forces password and exact origin validation",()=>{
 for (const env of [{RAGAVAN_PASSWORD:"",APP_ORIGIN:origin},{RAGAVAN_PASSWORD:password,APP_ORIGIN:"*"},{RAGAVAN_PASSWORD:password,APP_ORIGIN:"https://codesbyfebin.github.io/Ragavan/"}]){
  const r=spawnSync(process.execPath,["--input-type=module","-e","import {assertConfig} from './server/src/config.js';assertConfig()"],{cwd:process.cwd(),env:{...process.env,...env},encoding:"utf8"});
  assert.notEqual(r.status,0);
 }
});
