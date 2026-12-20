import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import {spawnSync} from "node:child_process";
import http from "node:http";

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ragavan-upgrade-"));
const password="  test-only-long-password  ";
Object.assign(process.env,{RAGAVAN_SKIP_DOTENV:"1",DATA_DIR:dir,RAGAVAN_PASSWORD:password,HOST:"127.0.0.1",COOKIE_SECURE:"false",TZ:"Asia/Kolkata",APP_ORIGIN:"",SARVAM_API_KEY:"",HA_URL:"",HA_TOKEN:"",LLM_URL:"",LLM_MODEL:"",LLM_API_KEY:""});
const {createApp}=await import("../server/src/index.js");
const {db,transaction}=await import("../server/src/db.js");
const {runCommand}=await import("../server/src/parser.js");
const {date}=await import("../server/src/validation.js");
const {decodeMp3}=await import("../server/src/sarvam.js");
const {readBounded,readProviderJSON,providerFetch}=await import("../server/src/upstream.js");
const {chatCompletion}=await import("../server/src/llm.js");
const {buildReport}=await import("../server/src/report.js");
let server,base,cookie;
before(async()=>{server=createApp().listen(0,"127.0.0.1");await once(server,"listening");base="http://127.0.0.1:"+server.address().port});
after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true})});
const call=(endpoint,method="GET",body,auth=true)=>fetch(base+endpoint,{method,headers:{"Content-Type":"application/json",...(auth&&cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});

test("password bytes are compared exactly, including intentional whitespace",async()=>{
 assert.equal((await call("/api/login","POST",{password:password.trim()},false)).status,401);
 const res=await call("/api/login","POST",{password},false);assert.equal(res.status,200);
 cookie=res.headers.get("set-cookie").split(";")[0];
 assert.equal((await call("/api/prefs")).status,200);
});
test("malformed JSON is not echoed; oversized body is safe",async()=>{
 for(const [body,status,error] of [['{"password":"secret sentinel",',400,"Malformed JSON"],['"'+("x".repeat(40000))+'"',413,"Request body too large"]]){
  const response=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body});
  assert.equal(response.status,status);assert.equal((await response.json()).error,error);
 }
});
test("relative reminders support real minute/hour/day offsets and reject bad delays",()=>{
 for(const [input,minutes] of [["remind me in 10 minutes to call Amma",10],["remind me in 2 hours call Amma",120],["remind me in 1 day call Amma",1440],["remind me call Amma",60]]){
  const before=Date.now(),out=runCommand(input,structuredClone(db()),"en");
  assert.equal(out.intent,"REMINDER");assert.equal(out.reminder.title,"call Amma");
  assert.ok(Math.abs(Date.parse(out.reminder.at)-before-minutes*60000)<200);assert.match(out.reply,/Reminder set for/);
 }
 for(const input of ["remind me in 0 minutes go","remind me in 366 days go","remind me in ten minutes go"]){
  const out=runCommand(input,structuredClone(db()),"en");assert.equal(out.intent,"REMINDER_HELP");assert.equal(out.reminder,undefined);
 }
});
test("ordinary AI questions are not misclassified as time, date, who or device commands",()=>{
 for(const input of ["What is time dilation?","Explain today's news","Who discovered penicillin?","How does a fan work?","Write a song about music","Hi explain relativity"]){
  assert.equal(runCommand(input,structuredClone(db()),"en").intent,"UNKNOWN",input);
 }
 for(const [input,intent] of [["What time is it?","TIME"],["who are you?","WHO"],["fan on","DEVICE"],["tasks","TASKS"]])assert.equal(runCommand(input,structuredClone(db()),"en").intent,intent);
});
test("compact task list cannot grow to hundreds of kilobytes",()=>{
 const d=structuredClone(db());d.tasks=Array.from({length:1000},(_,i)=>({title:i+"x".repeat(499),done:false}));
 const reply=runCommand("tasks",d,"en").reply;
 assert.ok(reply.length<600);assert.match(reply,/1000 pending/);
});
test("strict ISO timestamps reject timezone-less and impossible calendar dates",()=>{
 for(const value of ["2026-02-30T09:30:00Z","2026-12-21T09:30:00","2026-12-21T99:30:00Z","2026-13-01T09:30:00Z"])assert.throws(()=>date(value));
 assert.equal(date("2026-12-21T09:30:00+05:30"),"2026-12-21T04:00:00.000Z");
});
test("persisted reminder edit resets fired when rescheduled",async()=>{
 const r=await call("/api/reminders","POST",{title:"Due fixture",at:new Date(Date.now()-1000).toISOString()});
 const item=await r.json();assert.equal(r.status,201);
 const reminders=await (await call("/api/reminders")).json();
 assert.equal(reminders.find(x=>x.id===item.id).fired,true);
 const next=await (await call("/api/reminders/"+item.id,"PATCH",{title:"Updated fixture",at:new Date(Date.now()+3600000).toISOString()})).json();
 assert.equal(next.fired,false);assert.equal(next.title,"Updated fixture");
 assert.equal((await call("/api/reminders/"+item.id,"DELETE",{})).status,200);
});
test("report ignores completed events and notified reminders",()=>{
 const d=structuredClone(db());const at=new Date().toISOString();d.tasks=[];d.reminders=[{at,fired:true},{at,done:true}];d.events=[{at,done:true}];
 assert.match(buildReport(d,"en"),/0 reminders and 0 events today/);
});
test("provider body limits apply to streams and invalid JSON is sanitized",async()=>{
 await assert.rejects(readBounded(new Response("abcdef"),3),/size limit/);
 await assert.rejects(readProviderJSON(new Response("secret sentinel invalid"),100),e=>e.status===502&&!e.message.includes("sentinel"));
 assert.deepEqual(await readProviderJSON(new Response('{"ok":true}'),50),{ok:true});
});
test("Sarvam audio accepts MP3 signature only and rejects malformed base64 or HTML",()=>{
 // Header-only contract fixture, not proof of a playable synthesized waveform.
 const bytes=Buffer.concat([Buffer.from("ID3"),Buffer.alloc(32)]);
 assert.deepEqual(decodeMp3(bytes.toString("base64")),bytes);
 for(const data of ["!!!!",Buffer.from("<html>bad upstream response</html>").toString("base64"),Buffer.from("ID3").toString("base64"),null])assert.throws(()=>decodeMp3(data),e=>e.status===502);
});
test("upstream provider 401 never becomes Ragavan authentication 401",async()=>{
 const upstream=http.createServer((_,res)=>{res.writeHead(401);res.end("private provider diagnostic")});
 upstream.listen(0,"127.0.0.1");await once(upstream,"listening");
 const url="http://127.0.0.1:"+upstream.address().port;
 try{
  await assert.rejects(providerFetch(url,{},"Test provider"),e=>e.status===502&&!e.message.includes("diagnostic"));
  process.env.LLM_URL=url;process.env.LLM_MODEL="test-only";
  await assert.rejects(chatCompletion("hello","en","calm"),e=>e.status===502);
 }finally{process.env.LLM_URL="";process.env.LLM_MODEL="";upstream.closeAllConnections();await new Promise(r=>upstream.close(r))}
});
test("database rejects unknown future schema, never rewrites it",()=>{
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"ragavan-schema-"));
 try{const raw='{"schemaVersion":999,"prefs":{}}';fs.writeFileSync(path.join(scratch,"db.json"),raw);
 const child=spawnSync(process.execPath,["--input-type=module","-e","import {db} from './server/src/db.js';db()"],{env:{...process.env,DATA_DIR:scratch},encoding:"utf8"});
 assert.notEqual(child.status,0);assert.match(child.stderr,/Unsupported database schema/);assert.equal(fs.readFileSync(path.join(scratch,"db.json"),"utf8"),raw);
 }finally{fs.rmSync(scratch,{recursive:true,force:true})}
});
test("server sends retry-after after repeated login failures",async()=>{
 let response;for(let i=0;i<6;i++)response=await call("/api/login","POST",{password:"incorrect"},false);
 assert.equal(response.status,429);assert.equal(response.headers.get("retry-after"),"60");
});
