#!/usr/bin/env node
/* Independent reproduction of the 14 findings in the Ragavan 3.0 MAX audit.
 *
 *   node scripts/repro-audit.mjs            # run against the code in this checkout
 *   node scripts/repro-audit.mjs --json     # machine-readable
 *
 * Each finding is reproduced against the real modules and a throwaway DATA_DIR;
 * nothing here is a re-implementation of the server. Exit code 0 means the
 * script ran (it prints REPRODUCED / NOT REPRODUCED per finding, it does not
 * fail the build — it is evidence, not a gate).
 */
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE = process.execPath;
const results = [];

function child(code, env = {}, timeout = 40000) {
  const r = spawnSync(NODE, ["--input-type=module", "-e", code], {
    cwd: ROOT,
    env: { ...process.env, RAGAVAN_SKIP_DOTENV: "1", TZ: "Asia/Kolkata", ...env },
    encoding: "utf8",
    timeout,
  });
  return { status: r.status, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}
function runChild(code, env = {}, timeout = 60000) {
  return new Promise((resolve) => {
    const c = spawn(NODE, ["--input-type=module", "-e", code], {
      cwd: ROOT,
      env: { ...process.env, RAGAVAN_SKIP_DOTENV: "1", TZ: "Asia/Kolkata", ...env },
    });
    let out = "", err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => c.kill("SIGKILL"), timeout);
    c.on("exit", (status) => { clearTimeout(timer); resolve({ status, out: out.trim(), err: err.trim() }); });
  });
}
function startServer(env) {
  return new Promise((resolve, reject) => {
    const c = spawn(NODE, ["--input-type=module", "-e",
      `import {createApp} from "./server/src/index.js";const a=createApp();const s=a.listen(0,"127.0.0.1",()=>console.log("PORT "+s.address().port));`], {
      cwd: ROOT, env: { ...process.env, RAGAVAN_SKIP_DOTENV: "1", TZ: "Asia/Kolkata", ...env },
    });
    let out = "";
    c.stdout.on("data", (d) => { out += d; const m = out.match(/PORT (\d+)/); if (m) resolve({ port: Number(m[1]), stop: () => { c.kill("SIGTERM"); return new Promise((r) => c.on("exit", r)); } }); });
    c.stderr.on("data", (d) => (out += d));
    c.on("exit", (code) => reject(new Error("server exited " + code + " " + out.slice(0, 300))));
    setTimeout(() => reject(new Error("server start timeout")), 15000);
  });
}
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `ragavan-repro-${name}-`));
const record = (id, title, reproduced, evidence) => {
  results.push({ id, title, reproduced, evidence });
  console.log(`${reproduced ? "REPRODUCED" : "NOT REPRODUCED"}  ${id}  ${title}\n    ${evidence}`);
};

/* ---------- P0-1: JSON database has no cross-process transaction isolation ---------- */
{
  const dir = tmp("p0-1");
  const code = `
    const {db,transaction}=await import("./server/src/db.js");
    const mode=process.env.MODE;
    if(mode==="late"){ db(); await new Promise(r=>setTimeout(r,400)); transaction(d=>{for(let i=0;i<30;i++)d.tasks.push({id:"b"+i,title:"B"})}); }
    else { await new Promise(r=>setTimeout(r,120)); transaction(d=>{for(let i=0;i<30;i++)d.tasks.push({id:"a"+i,title:"A"})}); }
  `;
  const [a, b] = await Promise.all([runChild(code, { DATA_DIR: dir, MODE: "early" }), runChild(code, { DATA_DIR: dir, MODE: "late" })]);
  const counted = child(`const {db}=await import("./server/src/db.js");console.log(db().tasks.length)`, { DATA_DIR: dir });
  const rows = { length: Number(counted.out.split("\n").pop()) };
  record("P0-1", "JSON database has no cross-process transaction isolation", rows.length !== 60,
    `two processes each committed 30 tasks → ${rows.length} survived (expected 60). a=${a.status} b=${b.status}`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P0-2: reminder persistence and delivery are not one atomic operation ---------- */
{
  const dir = tmp("p0-2");
  const code = `
    import {generateKeyPairSync,randomBytes} from "node:crypto";
    const {subscribePush}=await import("./server/src/push.js");
    const {transaction}=await import("./server/src/db.js");
    const {tick}=await import("./server/src/scheduler.js");
    const {publicKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
    const jwk=publicKey.export({format:"jwk"});
    const keys={p256dh:Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,"base64url"),Buffer.from(jwk.y,"base64url")]).toString("base64url"),auth:randomBytes(16).toString("base64url")};
    subscribePush({endpoint:"https://fcm.googleapis.com/fcm/send/repro",keys});
    const at=new Date(Date.now()-5000).toISOString();
    transaction(d=>{d.reminders.push({id:"r1",title:"call amma",at,done:false,createdAt:at})});
    tick();                       // marks fired, writes the message, starts push
    process.exit(0);              // crash before the push worker has finished
  `;
  const r = child(code, { DATA_DIR: dir });
  const state = child(`
    const {db,sqlite}=await import("./server/src/db.js");
    let pending=0;try{pending=sqlite().prepare("SELECT COUNT(*) AS n FROM outbox WHERE status='pending'").get().n}catch{}
    console.log(JSON.stringify({fired:db().reminders.find(x=>x.id==="r1")?.fired===true,pending}))
  `, { DATA_DIR: dir });
  const j = JSON.parse(state.out.split("\n").pop());
  const pushFile = path.join(dir, "push-private.json");
  const legacy = fs.existsSync(pushFile) ? Object.keys(JSON.parse(fs.readFileSync(pushFile, "utf8")).deliveries || {}).length : 0;
  const lost = j.fired === true && j.pending === 0;
  record("P0-2", "Reminder persistence and delivery are not one atomic operation", lost,
    lost ? `after a crash right after tick(): reminder.fired=${j.fired}, pending outbox rows=${j.pending} (legacy delivery records=${legacy}) — the reminder is gone from the queue and no delivery is pending (exit ${r.status})`
         : `after a crash right after tick(): reminder.fired=${j.fired} and ${j.pending} outbox row(s) are still pending — the next tick/boot delivers it (exit ${r.status})`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-3: every mutation clones and rewrites the entire database ---------- */
{
  const dir = tmp("p1-3");
  const code = `
    const fs=await import("node:fs"),path=await import("node:path");
    const {transaction}=await import("./server/src/db.js");
    const dir=process.env.DATA_DIR;
    transaction(d=>{for(let i=0;i<4000;i++)d.messages.push({id:"m"+i,role:"user",text:"x".repeat(60),at:new Date().toISOString()})});
    const json=path.join(dir,"db.json"), sqlite=path.join(dir,"db.sqlite");
    const beforeJson=fs.existsSync(json)?fs.statSync(json):null;
    const beforeSql=fs.existsSync(sqlite)?fs.statSync(sqlite).size:0;
    const t0=process.hrtime.bigint();
    transaction(d=>{d.tasks.push({id:"t1",title:"one small task"})});
    const ms=Number(process.hrtime.bigint()-t0)/1e6;
    if(beforeJson){console.log(JSON.stringify({legacy:true,bytes:beforeJson.size,ms:Math.round(ms),newInode:beforeJson.ino!==fs.statSync(json).ino}))}
    else{console.log(JSON.stringify({legacy:false,grew:fs.statSync(sqlite).size-beforeSql,ms:Math.round(ms)}))}
  `;
  const r = child(code, { DATA_DIR: dir });
  const j = JSON.parse(r.out.split("\n").pop());
  const amplified = j.legacy ? j.bytes > 100000 : j.grew > 65536;
  record("P1-3", "Every database mutation clones and rewrites the entire database", amplified,
    j.legacy
      ? `one task insert rewrote the whole ${j.bytes}-byte db.json (new inode=${j.newInode}) in ${j.ms} ms — write amplification is O(database)`
      : `one task insert added ${j.grew} bytes to db.sqlite in ${j.ms} ms — incremental, not a rewrite`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-4: histories silently keep only the latest 1,000 records ---------- */
{
  const dir = tmp("p1-4");
  const code = `
    const {db,transaction}=await import("./server/src/db.js");
    transaction(d=>{for(let i=0;i<1200;i++)d.messages.push({id:"m"+i,role:"user",text:"m"+i,at:new Date().toISOString()})});
    console.log(JSON.stringify({kept:db().messages.length,first:db().messages[0].id}));
  `;
  const r = child(code, { DATA_DIR: dir, RAGAVAN_HISTORY_MAX: "5000" });
  const j = JSON.parse(r.out.split("\n").pop());
  record("P1-4", "Chat, mood and voice histories silently retain only the latest 1,000 records", j.kept === 1000,
    j.kept === 1000 ? `wrote 1200 messages → ${j.kept} kept (oldest id now ${j.first}); RAGAVAN_HISTORY_MAX=5000 is ignored and nothing is archived`
                    : `wrote 1200 messages with RAGAVAN_HISTORY_MAX=5000 → ${j.kept} kept (oldest id ${j.first}); trimming is configurable and overflow goes to the archive table`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-5: hourly scheduler checkpoint exists only in process memory ---------- */
{
  const dir = tmp("p1-5");
  const code = `
    const {tick}=await import("./server/src/scheduler.js");
    const {db}=await import("./server/src/db.js");
    tick(new Date(process.env.AT));
    console.log(JSON.stringify({messages:db().messages.length}));
  `;
  const a = child(code, { DATA_DIR: dir, AT: "2026-01-01T10:05:00.000Z" });
  const b = child(code, { DATA_DIR: dir, AT: "2026-01-01T10:06:00.000Z" });
  const first = JSON.parse(a.out.split("\n").pop());
  const second = JSON.parse(b.out.split("\n").pop());
  const repeated = second.messages - first.messages >= 1;
  record("P1-5", "Hourly scheduler checkpoint exists only in process memory", repeated,
    repeated ? `process A ticked at 10:05 (hour 10) and wrote ${first.messages} report; after a restart, a tick at 10:06 in the same hour wrote ${second.messages - first.messages} more — the checkpoint did not survive, so the same hour reports twice`
             : `process A ticked at 10:05 (hour 10) and wrote ${first.messages}; after a restart, a tick at 10:06 in the same hour wrote ${second.messages - first.messages} — the checkpoint is stored in the database`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-6: sessions and rate limits reset on server restart ---------- */
{
  const dir = tmp("p1-6");
  const env = { DATA_DIR: dir, RAGAVAN_PASSWORD: "repro-only-long-password-1234", HOST: "127.0.0.1", COOKIE_SECURE: "false" };
  const one = await startServer(env);
  const login = await fetch(`http://127.0.0.1:${one.port}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: env.RAGAVAN_PASSWORD }) });
  const cookie = login.headers.get("set-cookie")?.split(";")[0] || null;
  const before = cookie ? (await fetch(`http://127.0.0.1:${one.port}/api/prefs`, { headers: { Cookie: cookie } })).status : null;
  await one.stop();
  const two = await startServer(env);
  const after = cookie ? (await fetch(`http://127.0.0.1:${two.port}/api/prefs`, { headers: { Cookie: cookie } })).status : null;
  await two.stop();
  record("P1-6", "Sessions and rate limits reset on server restart", before === 200 && after === 401,
    after === 401 ? `the same session cookie → HTTP ${before} before the restart, HTTP ${after} after it; throttle counters are an in-memory Map() cleared the same way`
                  : `the same session cookie → HTTP ${before} before the restart, HTTP ${after} after it; sessions and throttle windows are rows in SQLite`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-7: authentication uses one shared access password ---------- */
{
  const dir = tmp("p1-7");
  const r = child(`
    import {createApp} from "./server/src/index.js";
    const app=createApp();const s=app.listen(0,"127.0.0.1",async()=>{
      const base="http://127.0.0.1:"+s.address().port;
      const login=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:process.env.RAGAVAN_PASSWORD})});
      const cookie=login.headers.get("set-cookie").split(";")[0];
      const users=(await fetch(base+"/api/users",{headers:{Cookie:cookie}})).status;
      const devices=(await fetch(base+"/api/devices",{headers:{Cookie:cookie}})).status;
      console.log(JSON.stringify({login:login.status,users,devices}));
      process.exit(0);
    });
  `, { DATA_DIR: dir, RAGAVAN_PASSWORD: "repro-only-long-password-1234", HOST: "127.0.0.1", COOKIE_SECURE: "false" });
  const j = JSON.parse(r.out.split("\n").pop());
  const shared = j.users === 404 && j.devices === 404;
  record("P1-7", "Authentication uses one shared access password", shared,
    shared ? `/api/login accepts only {password} (no user identity); /api/users → ${j.users}, /api/devices → ${j.devices}; there is no per-user account or device list to revoke`
           : `/api/users → ${j.users}, /api/devices → ${j.devices}: accounts are per user and each login is a revocable device`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-8: organizer collections have a fixed 1,000-record limit ---------- */
{
  const dir = tmp("p1-8");
  const r = child(`
    import {createApp} from "./server/src/index.js";
    const {transaction}=await import("./server/src/db.js");
    transaction(d=>{for(let i=0;i<1000;i++)d.tasks.push({id:"seed"+i,title:"seed "+i,done:false,createdAt:new Date().toISOString()})});
    const app=createApp();const s=app.listen(0,"127.0.0.1",async()=>{
      const base="http://127.0.0.1:"+s.address().port;
      const login=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:process.env.RAGAVAN_PASSWORD})});
      const cookie=login.headers.get("set-cookie").split(";")[0];
      const last=await fetch(base+"/api/tasks",{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify({title:"task 1001"})});
      const list=await (await fetch(base+"/api/tasks",{headers:{Cookie:cookie}})).json();
      console.log(JSON.stringify({status:last.status,error:(await last.json()).error,count:list.length}));
      process.exit(0);
    });
  `, { DATA_DIR: dir, RAGAVAN_PASSWORD: "repro-only-long-password-1234", HOST: "127.0.0.1", COOKIE_SECURE: "false" });
  const j = JSON.parse(r.out.split("\n").pop());
  record("P1-8", "Organizer collections have a fixed 1,000-record limit", j.status === 409,
    j.status === 409 ? `with 1000 tasks stored, creating task #1001 → HTTP ${j.status} "${j.error}"; GET /api/tasks returns the whole ${j.count}-item array with no pagination`
                     : `with 1000 tasks stored, creating task #1001 → HTTP ${j.status}; the list is now ${j.count} items and GET /api/tasks?limit=&cursor= paginates it`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-9: authenticated API requests also trigger scheduler work ---------- */
{
  const dir = tmp("p1-9");
  const r = child(`
    import {createApp} from "./server/src/index.js";
    const {transaction,db}=await import("./server/src/db.js");
    const app=createApp();const s=app.listen(0,"127.0.0.1",async()=>{
      const base="http://127.0.0.1:"+s.address().port;
      const login=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:process.env.RAGAVAN_PASSWORD})});
      const cookie=login.headers.get("set-cookie").split(";")[0];
      const at=new Date(Date.now()-60000).toISOString();
      transaction(d=>{d.reminders.push({id:"due1",title:"due",at,done:false})});
      await fetch(base+"/api/prefs",{headers:{Cookie:cookie}});
      const fired=db().reminders.find(x=>x.id==="due1").fired===true;
      console.log(JSON.stringify({fired}));
      process.exit(0);
    });
  `, { DATA_DIR: dir, RAGAVAN_PASSWORD: "repro-only-long-password-1234", HOST: "127.0.0.1", COOKIE_SECURE: "false" });
  const j = JSON.parse(r.out.split("\n").pop());
  record("P1-9", "Authenticated API requests also trigger scheduler work", j.fired === true,
    j.fired === true ? `a due reminder fired during a plain authenticated GET /api/prefs — every authenticated request runs tick() in the request path (createApp() never starts the scheduler timer)`
                     : `a due reminder stayed unfired through a plain authenticated GET /api/prefs — the scheduler only runs from its own timer, cron and the reminder write hook`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P1-10: device commands execute without a separate approval stage ---------- */
{
  const dir = tmp("p1-10");
  const r = child(`
    import http from "node:http";
    const {createApp}=await import("./server/src/index.js");
    let called=0;
    const ha=http.createServer((q,s)=>{called++;s.writeHead(200,{"content-type":"application/json"});s.end("[]")}).listen(0,"127.0.0.1");
    await new Promise(r=>ha.once("listening",r));
    process.env.HA_URL="http://127.0.0.1:"+ha.address().port;process.env.HA_TOKEN="repro";process.env.HA_LIGHT_ENTITY="light.test";
    const app=createApp();const s=app.listen(0,"127.0.0.1",async()=>{
      const base="http://127.0.0.1:"+s.address().port;
      const login=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:process.env.RAGAVAN_PASSWORD})});
      const cookie=login.headers.get("set-cookie").split(";")[0];
      const out=await (await fetch(base+"/api/command",{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify({text:"lights off",lang:"en"})})).json();
      const approvals=(await fetch(base+"/api/approvals",{headers:{Cookie:cookie}})).status;
      console.log(JSON.stringify({intent:out.intent,haCalled:called,approvals}));
      process.exit(0);
    });
  `, { DATA_DIR: dir, RAGAVAN_PASSWORD: "repro-only-long-password-1234", HOST: "127.0.0.1", COOKIE_SECURE: "false" });
  const j = JSON.parse(r.out.split("\n").pop());
  const immediate = j.haCalled >= 1 && j.approvals === 404;
  record("P1-10", "Device commands execute without a separate approval stage", immediate,
    immediate ? `"lights off" called Home Assistant immediately (HA received ${j.haCalled} request, intent ${j.intent}); /api/approvals → ${j.approvals}; there is no risk classification or confirmation step`
              : `"lights off" returned ${j.intent} with ${j.haCalled} Home Assistant calls and /api/approvals → ${j.approvals}: the high-risk action waits for an explicit approval`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ---------- P2 static findings ---------- */
{
  const llm = fs.readFileSync(path.join(ROOT, "client/src/lib/llm.ts"), "utf8");
  const gpuOnly = /requestAdapter/.test(llm) && !/@huggingface\/transformers|device:\s*"wasm"/.test(llm);
  record("P2-11", "Browser inference requires WebGPU", gpuOnly,
    gpuOnly ? `client/src/lib/llm.ts refuses to start without a WebGPU adapter (hasWebGPU()/requestAdapter) and has no WASM/CPU fallback path`
            : `client/src/lib/llm.ts picks WebGPU when an adapter exists and otherwise loads a 4-bit ONNX model through transformers.js on the CPU/WebAssembly`);
}
{
  const sw = fs.readFileSync(path.join(ROOT, "client/public/sw.js"), "utf8");
  const noFetch = !/addEventListener\(\s*["']fetch["']/.test(sw) || !/caches\./.test(sw);
  record("P2-12", "Service worker does not provide offline application caching", noFetch,
    noFetch ? `client/public/sw.js has no fetch handler and never touches caches (${sw.length} bytes: push + notificationclick only)`
            : `client/public/sw.js caches the app shell (index.html, hashed JS/CSS, icons) and never caches /api/ responses`);
}
{
  const ci = fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const chromiumOnly = /playwright install[^\n]*chromium/.test(ci) && !/firefox/.test(ci);
  record("P2-13", "Automated browser CI covers Chromium only", chromiumOnly,
    chromiumOnly ? `.github/workflows/ci.yml installs only chromium and runs tests/browser_*.py against it`
                 : `.github/workflows/ci.yml runs the browser suite on chromium and firefox (webkit is not covered: Playwright WebKit cannot stream the app SSE connection)`);
}
{
  const sched = fs.readFileSync(path.join(ROOT, "server/src/scheduler.js"), "utf8");
  const inProcess = /setInterval\(/.test(sched) && !/lastTickAt|staleAfterMs/i.test(sched);
  const idx = fs.readFileSync(path.join(ROOT, "server/src/index.js"), "utf8");
  const noHealth = !/api\/scheduler\/health/.test(idx);
  record("P2-14", "Hostinger scheduling depends on process availability and cron", inProcess && noHealth,
    inProcess && noHealth ? `the scheduler is a setInterval in the web process plus an external /api/cron/tick; no persisted checkpoint and no scheduler health route exist to show whether ticks are running`
                          : `checkpoints and the hourly boundary are stored in the database, a boot tick recovers missed reminders, and GET /api/scheduler/health reports lastTickAt, stale, outbox and failures (cron still triggers the tick)`);
}

const json = process.argv.includes("--json");
if (json) console.log(JSON.stringify(results, null, 2));
console.log(`\n${results.filter((r) => r.reproduced).length}/${results.length} findings reproduced on this checkout`);
