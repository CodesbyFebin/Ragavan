import {test,after,before} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import http from "node:http";
import {spawnSync} from "node:child_process";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ragavan-test-"));
process.env.RAGAVAN_SKIP_DOTENV="1";process.env.DATA_DIR=dir;process.env.RAGAVAN_PASSWORD="test-only-password-very-long";
process.env.COOKIE_SECURE="false";process.env.HOST="127.0.0.1";process.env.TZ="Asia/Kolkata";
delete process.env.SARVAM_API_KEY;delete process.env.HA_URL;delete process.env.HA_TOKEN;
delete process.env.LLM_URL;delete process.env.LLM_MODEL;delete process.env.LLM_API_KEY;delete process.env.APP_ORIGIN;delete process.env.HA_FAN_ENTITY;delete process.env.HA_MEDIA_ENTITY;delete process.env.HA_LIGHT_ENTITY;
const {createApp}=await import("../server/src/index.js");
const {db,transaction}=await import("../server/src/db.js");
const {tick}=await import("../server/src/scheduler.js");
const {computeMood}=await import("../server/src/mood.js");
const {runCommand}=await import("../server/src/parser.js");
const {timeStr}=await import("../server/src/report.js");
const {haCallService}=await import("../server/src/ha.js");
const {chatCompletion}=await import("../server/src/llm.js");
let server,base,cookie;
before(async()=>{server=createApp().listen(0,"127.0.0.1");await once(server,"listening");base="http://127.0.0.1:"+server.address().port});
after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true})});
async function req(url,method="GET",body,headers={},auth=true){
 const res=await fetch(base+url,{method,headers:{"Content-Type":"application/json",...(auth&&cookie?{Cookie:cookie}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const data=await res.json();return {res,data};
}
test("public health is minimal, sensitive API requires authentication",async()=>{
 const {res,data}=await req("/api/health");assert.equal(res.status,200);assert.equal(res.headers.get("x-content-type-options"),"nosniff");assert.match(res.headers.get("content-security-policy"),/frame-ancestors/);assert.equal(data.version,"2.0.0");assert.equal(data.sarvamConfigured,undefined);
 assert.equal((await req("/api/prefs")).res.status,401);
 assert.equal((await req("/api/events/stream")).res.status,401);
});
test("bad password rejected; valid login produces secure cookie flags",async()=>{
 assert.equal((await req("/api/login","POST",{password:"wrong"})).res.status,401);
 const {res}=await req("/api/login","POST",{password:process.env.RAGAVAN_PASSWORD});
 assert.equal(res.status,200);const c=res.headers.get("set-cookie");assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);cookie=c.split(";")[0];assert.equal((await req("/api/session")).data.authenticated,true);
});
test("cross-origin writes and unknown fields rejected",async()=>{
 assert.equal((await req("/api/prefs","PUT",{joy:10},{Origin:"https://evil.example"})).res.status,403);
 assert.equal((await req("/api/prefs","PUT",{bogus:true})).res.status,400);
 assert.equal((await req("/api/prefs","PUT",{haLights:true})).res.status,400);
 assert.equal((await req("/api/prefs","PUT",{energy:101})).res.status,400);
 assert.equal((await req("/api/prefs","PUT",{lang:"invalid"})).res.status,400);
});
test("valid preferences persist; database file permissions restricted",async()=>{
 const r=await req("/api/prefs","PUT",{lang:"en",speaker:"neha",voiceLogEnabled:true});
 assert.equal(r.res.status,200);assert.equal(r.data.lang,"en");
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,"db.json"))).prefs.lang,"en");assert.equal(fs.statSync(path.join(dir,"db.json")).mode&0o777,0o600);
});
test("task command creates real task and chat; list intent recognizes plural",async()=>{
 const r=await req("/api/command","POST",{text:"add task test project",lang:"en"});
 assert.equal(r.data.intent,"TASK");assert.equal(r.data.messages.length,2);
 assert.equal((await req("/api/tasks")).data[0].title,"test project");
 const list=await req("/api/command","POST",{text:"tasks",lang:"en"});assert.equal(list.data.intent,"TASKS");assert.match(list.data.reply,/test project/);
});
test("task patch, unknown id, delete and immutable ID",async()=>{
 const {data:item}=await req("/api/tasks","POST",{title:"Write docs"});
 assert.equal((await req("/api/tasks/"+item.id,"PATCH",{id:"overwrite"})).res.status,400);
 assert.equal((await req("/api/tasks/"+item.id,"PATCH",{done:true})).data.done,true);
 assert.equal((await req("/api/tasks/unknown","PATCH",{done:true})).res.status,404);
 assert.equal((await req("/api/tasks/"+item.id,"DELETE",{})).res.status,200);
});
test("notes memory command stores content even when containing a keyword",async()=>{
 const save=await req("/api/command","POST",{text:"remember time for lunch is noon",lang:"en"});assert.equal(save.data.intent,"MEMORY");
 const recall=await req("/api/command","POST",{text:"my notes",lang:"en"});assert.equal(recall.data.intent,"RECALL");assert.match(recall.data.reply,/time for lunch/);
});
test("Malayalam and Manglish commands supported",async()=>{
 const r=await req("/api/command","POST",{text:"സമയം എത്രയാ",lang:"ml"});assert.equal(r.data.intent,"TIME");assert.match(r.data.reply,/സമയം/);
 const m=await req("/api/command","POST",{text:"samayam",lang:"manglish"});assert.equal(m.data.intent,"TIME");
});
test("empty and oversize commands rejected; unknown API is JSON 404",async()=>{
 assert.equal((await req("/api/command","POST",{text:""})).res.status,400);
 assert.equal((await req("/api/command","POST",{text:"x".repeat(2001)})).res.status,400);
 assert.equal((await req("/api/not-real")).res.status,404);
});
test("mood rules and persisted history",async()=>{
 assert.equal(computeMood({...db().prefs,energy:20}).mood,"sleepy");
 assert.equal(computeMood({...db().prefs,energy:90,joy:90,social:80}).mood,"excited");
 const result=await req("/api/mood/apply","POST",{energy:10,light:12});
 assert.equal(result.data.entry.mood,"sleepy");assert.equal(result.data.prefs.expression,"sleep");
 assert.ok((await req("/api/moodHistory")).data.some(x=>x.id===result.data.entry.id));
});
test("reminders require valid dates; due reminders persist exactly once",async()=>{
 assert.equal((await req("/api/reminders","POST",{title:"Invalid",at:"nonsense"})).res.status,400);
 const {data:r}=await req("/api/reminders","POST",{title:"Due test",at:new Date(Date.now()-1000).toISOString()});
 tick();tick();assert.equal(db().reminders.find(x=>x.id===r.id).fired,true);
 assert.equal(db().messages.filter(x=>x.intent==="REMINDER"&&x.text.includes("Due test")).length,1);
});
test("SSE sends persisted reports to authorized client",async()=>{
 const controller=new AbortController();const stream=await fetch(base+"/api/events/stream",{headers:{Cookie:cookie},signal:controller.signal});
 assert.equal(stream.status,200);assert.match(stream.headers.get("content-type"),/text\/event-stream/);
 const reader=stream.body.getReader(),decode=new TextDecoder();let text=decode.decode((await reader.read()).value);
 try{assert.match(text,/event: hello/);const result=await req("/api/report/now","POST",{});assert.equal(result.data.intent,"REPORT");
 const next=await Promise.race([reader.read(),new Promise((_,rej)=>setTimeout(()=>rej(Error("SSE timeout")),2000).unref())]);text+=decode.decode(next.value);assert.match(text,/event: report/);assert.ok(text.includes(result.data.id));assert.ok(db().messages.some(m=>m.id===result.data.id))}finally{controller.abort()}
});
test("time uses configured India timezone",()=>assert.match(timeStr("en",new Date("2026-12-20T12:00:00Z")),/5:30/));
test("unknown words do not trigger substring greetings",()=>assert.equal(runCommand("this is unusual",structuredClone(db()),"en").intent,"UNKNOWN"));
test("unconfigured TTS and home automation are explicit failures",async()=>{
 assert.equal((await req("/api/tts/sarvam","POST",{text:"hello"})).res.status,501);
 assert.equal((await req("/api/ha/call-service","POST",{domain:"lock",service:"unlock"})).res.status,400);
 const {data}=await req("/api/command","POST",{text:"lights on",lang:"en"});assert.equal(data.intent,"DEVICE_ERROR");assert.equal(db().prefs.haLights,false);
});
test("LLM opt-in without endpoint does not fabricate inference",async()=>{
 await req("/api/prefs","PUT",{llmEnabled:true});const {data}=await req("/api/command","POST",{text:"explain quantum mechanics",lang:"en"});
 assert.equal(data.intent,"LLM_ERROR");assert.match(data.reply,/unavailable/);await req("/api/prefs","PUT",{llmEnabled:false});
});
test("HA and LLM production clients send real HTTP requests to test-only contract server",async()=>{
 const requests=[];const stub=http.createServer(async(req,res)=>{let body="";for await(const part of req)body+=part;requests.push({url:req.url,auth:req.headers.authorization,body:JSON.parse(body)});res.setHeader("Content-Type","application/json");res.end(req.url==="/v1/chat/completions"?JSON.stringify({choices:[{message:{content:"Contract reply"}}]}):"[]")});
 stub.listen(0,"127.0.0.1");await once(stub,"listening");const endpoint="http://127.0.0.1:"+stub.address().port;
 try{Object.assign(process.env,{HA_URL:endpoint,HA_TOKEN:"contract-only",HA_LIGHT_ENTITY:"light.office",LLM_URL:endpoint+"/v1/chat/completions",LLM_MODEL:"contract-model"});
 const ack=await haCallService("light","turn_on");assert.equal(ack.accepted,true);
 assert.equal(requests[0].url,"/api/services/light/turn_on");assert.equal(requests[0].body.entity_id,"light.office");assert.equal(requests[0].auth,"Bearer contract-only");
 assert.equal(await chatCompletion("question","en","calm"),"Contract reply");assert.equal(requests[1].body.model,"contract-model");assert.equal(requests[1].body.messages.length,2);assert.equal(requests[1].body.stream,false);
 }finally{delete process.env.HA_URL;delete process.env.HA_TOKEN;delete process.env.HA_LIGHT_ENTITY;delete process.env.LLM_URL;delete process.env.LLM_MODEL;stub.closeAllConnections();await new Promise(r=>stub.close(r))}
});
test("failed transaction does not publish partial mutations",()=>{const count=db().tasks.length;assert.throws(()=>transaction(d=>{d.tasks.push({title:"bad"});throw new Error("abort")}));assert.equal(db().tasks.length,count)});
test("network or production startup fails without password",()=>{
 const child=spawnSync(process.execPath,["--input-type=module","-e","import {assertConfig} from './server/src/config.js';assertConfig()"],{cwd:process.cwd(),env:{...process.env,RAGAVAN_PASSWORD:"",HOST:"0.0.0.0",NODE_ENV:"production"},encoding:"utf8"});
 assert.notEqual(child.status,0);assert.match(child.stderr,/PASSWORD is required/);
});
test("database can reopen in independent process and retains notes/tasks",()=>{
 const child=spawnSync(process.execPath,["--input-type=module","-e","import {db} from './server/src/db.js'; console.log(JSON.stringify({notes:db().notes,tasks:db().tasks}))"],{cwd:process.cwd(),env:{...process.env,DATA_DIR:dir},encoding:"utf8"});
 assert.equal(child.status,0,child.stderr);const data=JSON.parse(child.stdout);assert.ok(data.notes.some(n=>n.title.includes("time for lunch")));assert.ok(data.tasks.some(t=>t.title==="test project"));
});
test("export and clear personal records; logout invalidates session",async()=>{
 const r=await req("/api/export");assert.equal(r.data.schemaVersion,2);assert.ok(r.data.messages.length>0);assert.equal(r.data.password,undefined);
 assert.equal((await req("/api/voiceLog","DELETE",{})).res.status,200);assert.equal((await req("/api/voiceLog")).data.length,0);
 assert.equal((await req("/api/logout","POST",{})).res.status,200);assert.equal((await req("/api/export")).res.status,401);
});
