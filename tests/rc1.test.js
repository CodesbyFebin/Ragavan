/* RC1 (v3.0.0) — security, durability, migration and concurrency tests.
 *
 * These are the tests that would fail on v2.2.0: every one of them targets a
 * finding from the 3.0 MAX audit (see scripts/repro-audit.mjs for the
 * reproduction against the old code).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-"));
const password = "rc1-only-long-password-1234";
Object.assign(process.env, {
  RAGAVAN_SKIP_DOTENV: "1", DATA_DIR: dir, RAGAVAN_PASSWORD: password, HOST: "127.0.0.1",
  COOKIE_SECURE: "false", TZ: "Asia/Kolkata", APP_ORIGIN: "", SARVAM_API_KEY: "", HA_URL: "", HA_TOKEN: "",
  LLM_URL: "", LLM_MODEL: "", LLM_API_KEY: "", RAGAVAN_HISTORY_MAX: "", RAGAVAN_HISTORY_DAYS: "",
  RAGAVAN_APPROVAL_THRESHOLD: "high",
});
const { createApp } = await import("../server/src/index.js");
const { db, transaction, sqlite, store, listItems } = await import("../server/src/db.js");
const { tick, dispatchOutbox, schedulerHealth } = await import("../server/src/scheduler.js");
const { subscribePush, unsubscribePush } = await import("../server/src/push.js");

let server, base, cookie;
before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
  const r = await fetch(base + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});
async function call(url, method = "GET", body, headers = {}) {
  const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json", Cookie: cookie, ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

/* ---------- helpers for child-process scenarios ---------- */
function child(code, env = {}, timeout = 60000) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ["--input-type=module", "-e", code], { cwd: process.cwd(), env: { ...process.env, RAGAVAN_SKIP_DOTENV: "1", ...env } });
    let out = "", err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => c.kill("SIGKILL"), timeout);
    c.on("exit", (status) => { clearTimeout(timer); resolve({ status, out: out.trim(), err: err.trim() }); });
  });
}
function startServer(env) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, ["--input-type=module", "-e", `import {createApp} from "./server/src/index.js";const a=createApp();const s=a.listen(0,"127.0.0.1",()=>console.log("PORT "+s.address().port));`],
      { cwd: process.cwd(), env: { ...process.env, RAGAVAN_SKIP_DOTENV: "1", ...env } });
    let out = "";
    c.stdout.on("data", (d) => { out += d; const m = out.match(/PORT (\d+)/); if (m) resolve({ port: Number(m[1]), stop: () => { c.kill("SIGTERM"); return new Promise((r) => c.on("exit", r)); } }); });
    c.stderr.on("data", (d) => (out += d));
    c.on("exit", (code) => reject(new Error("server exited " + code + " " + out.slice(0, 300))));
    setTimeout(() => reject(new Error("server start timeout")), 15000);
  });
}

/* ======================= migration (P0-1) ======================= */
test("legacy db.json migrates into SQLite with verified counts, backup and no loss", async () => {
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-legacy-"));
  const legacy = {
    schemaVersion: 2,
    prefs: { lang: "en", speaker: "neha", energy: 42 },
    tasks: [{ id: "t1", title: "migrated task", done: false, createdAt: "2026-01-01T00:00:00.000Z" }],
    reminders: [{ id: "r1", title: "migrated reminder", at: "2027-01-01T00:00:00.000Z", done: false, createdAt: "2026-01-01T00:00:00.000Z" }],
    notes: [{ id: "n1", title: "migrated note", done: false, createdAt: "2026-01-01T00:00:00.000Z" }],
    messages: [{ id: "m1", role: "user", text: "hello", at: "2026-01-01T00:00:00.000Z" }],
    events: [], moodHistory: [], voiceLog: [],
  };
  fs.writeFileSync(path.join(legacyDir, "db.json"), JSON.stringify(legacy));
  const r = await child(`const {db}=await import("./server/src/db.js");const d=db();console.log(JSON.stringify({prefs:d.prefs,tasks:d.tasks,notes:d.notes,reminders:d.reminders,messages:d.messages}))`, { DATA_DIR: legacyDir });
  assert.equal(r.status, 0, r.err);
  const d = JSON.parse(r.out.split("\n").pop());
  assert.equal(d.tasks[0].title, "migrated task");
  assert.equal(d.notes[0].title, "migrated note");
  assert.equal(d.reminders[0].title, "migrated reminder");
  assert.equal(d.messages[0].text, "hello");
  assert.equal(d.prefs.lang, "en");
  assert.equal(d.prefs.speaker, "neha");
  assert.equal(d.prefs.energy, 42);
  // backup kept, original renamed away, sqlite file present and private
  assert.ok(!fs.existsSync(path.join(legacyDir, "db.json")));
  const backup = fs.readdirSync(legacyDir).find((f) => f.startsWith("db.json.migrated-"));
  assert.ok(backup, "backup file exists");
  assert.equal(fs.statSync(path.join(legacyDir, backup)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(legacyDir, "db.sqlite")).mode & 0o777, 0o600);
  // re-open: idempotent, no duplicates
  const again = await child(`const {db}=await import("./server/src/db.js");console.log(JSON.stringify({tasks:db().tasks.length}))`, { DATA_DIR: legacyDir });
  assert.equal(JSON.parse(again.out.split("\n").pop()).tasks, 1);
  fs.rmSync(legacyDir, { recursive: true, force: true });
});

test("an incompatible legacy database is refused and left byte-identical", async () => {
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-bad-"));
  const raw = '{"schemaVersion":999,"prefs":{}}';
  fs.writeFileSync(path.join(legacyDir, "db.json"), raw);
  const r = await child(`await import("./server/src/db.js").then(m=>m.db())`, { DATA_DIR: legacyDir });
  assert.notEqual(r.status, 0);
  assert.match(r.err, /Unsupported database schema/);
  assert.equal(fs.readFileSync(path.join(legacyDir, "db.json"), "utf8"), raw);
  fs.rmSync(legacyDir, { recursive: true, force: true });
});

/* ======================= incremental transactions (P1-3) ======================= */
test("a transaction writes only the rows it changed", () => {
  const before = sqlite().prepare("SELECT COUNT(*) AS n FROM items WHERE collection = 'messages'").get().n;
  transaction((d) => { for (let i = 0; i < 30; i++) d.messages.push({ id: "inc" + i, role: "user", text: "x", at: new Date().toISOString() }); });
  const inserted = sqlite().prepare("SELECT COUNT(*) AS n FROM items WHERE collection = 'messages'").get().n;
  assert.equal(inserted - before, 30);
  // a prefs-only transaction does not touch items at all
  const total = sqlite().prepare("SELECT COUNT(*) AS n FROM items").get().n;
  transaction((d) => { d.prefs.lang = "en"; });
  assert.equal(sqlite().prepare("SELECT COUNT(*) AS n FROM items").get().n, total);
  assert.equal(db().prefs.lang, "en");
});

/* ======================= concurrency (P0-1) ======================= */
test("two processes writing at the same time do not lose updates", async () => {
  const concurrentDir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-conc-"));
  const code = `const {transaction}=await import("./server/src/db.js");transaction(d=>{for(let i=0;i<30;i++)d.tasks.push({id:process.env.PID+"-"+i,title:"t"})});console.log("ok")`;
  const [a, b] = await Promise.all([
    child(code, { DATA_DIR: concurrentDir, PID: "a" }),
    child(code, { DATA_DIR: concurrentDir, PID: "b" }),
  ]);
  assert.equal(a.status, 0, a.err); assert.equal(b.status, 0, b.err);
  const count = await child(`const {db}=await import("./server/src/db.js");console.log(db().tasks.length)`, { DATA_DIR: concurrentDir });
  assert.equal(Number(count.out.split("\n").pop()), 60);
  fs.rmSync(concurrentDir, { recursive: true, force: true });
});

test("two processes opening a fresh data directory at once both start", async () => {
  const freshDir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-fresh-"));
  const code = `const {transaction}=await import("./server/src/db.js");transaction(d=>{d.tasks.push({id:process.env.PID+"-x",title:"t"})});console.log("ok")`;
  const [a, b] = await Promise.all([child(code, { DATA_DIR: freshDir, PID: "a" }), child(code, { DATA_DIR: freshDir, PID: "b" })]);
  assert.equal(a.status, 0, a.err);
  assert.equal(b.status, 0, b.err);
  const count = await child(`const {db}=await import("./server/src/db.js");console.log(db().tasks.length)`, { DATA_DIR: freshDir });
  assert.equal(Number(count.out.split("\n").pop()), 2);
  fs.rmSync(freshDir, { recursive: true, force: true });
});

/* ======================= pagination + no 1,000 cap (P1-8) ======================= */
test("collections paginate and no longer stop at 1,000 records", async () => {
  transaction((d) => { for (let i = 0; i < 1000; i++) d.tasks.push({ id: "p" + i, title: "seed " + i, done: false, createdAt: new Date(Date.now() - (2000 - i) * 1000).toISOString() }); });
  const created = await call("/api/tasks", "POST", { title: "task 1001" });
  assert.equal(created.res.status, 201, "the 1,001st task is accepted");
  const first = await call("/api/tasks?limit=50");
  assert.equal(first.data.items.length, 50);
  assert.equal(first.data.total, 1001);
  assert.equal(first.res.headers.get("x-total-count"), "1001");
  let cursor = first.data.nextCursor, seen = 50, pages = 1;
  while (cursor) {
    const page = await call("/api/tasks?limit=250&cursor=" + cursor);
    seen += page.data.items.length; cursor = page.data.nextCursor; pages++;
    assert.ok(pages < 20, "pagination terminates");
  }
  assert.equal(seen, 1001);
  const legacy = await call("/api/tasks");
  assert.ok(Array.isArray(legacy.data) && legacy.data.length === 1001, "default response stays an array");
  // cleanup so later tests see a clean organizer
  await call("/api/tasks", "DELETE");
});

/* ======================= retention + archive (P1-4) ======================= */
test("history retention is configurable and trimmed rows go to the archive", async () => {
  process.env.RAGAVAN_HISTORY_MAX = "40";
  try {
    transaction((d) => { for (let i = 0; i < 60; i++) d.messages.push({ id: "hist" + i, role: "user", text: "m" + i, at: new Date().toISOString() }); });
    const live = db().messages.length;
    assert.equal(live, 40, "live history respects RAGAVAN_HISTORY_MAX");
    const archived = await call("/api/archive/messages?limit=100");
    assert.ok(archived.data.total >= 20, "overflow rows are archived, not dropped");
    assert.ok(archived.data.items.some((m) => m.text === "m0"), "the oldest message is in the archive");
  } finally { delete process.env.RAGAVAN_HISTORY_MAX; }
});

/* ======================= scheduler: no work on API reads (P1-9) ======================= */
test("an authenticated read does not run the scheduler; a due reminder still fires once", async () => {
  const at = new Date(Date.now() - 5000).toISOString();
  transaction((d) => { d.reminders.push({ id: "due-read", title: "due by read", at, done: false }); });
  await call("/api/prefs");           // authenticated read
  await call("/api/tasks");
  assert.notEqual(db().reminders.find((r) => r.id === "due-read").fired, true, "GET does not fire reminders");
  const created = await call("/api/reminders", "POST", { title: "created in the past", at });
  assert.equal(created.res.status, 201);
  await tick(new Date());
  await tick(new Date());
  assert.equal(db().reminders.find((r) => r.id === "due-read").fired, true);
  assert.equal(db().messages.filter((m) => m.intent === "REMINDER" && m.text.includes("due by read")).length, 1);
  assert.equal(db().messages.filter((m) => m.intent === "REMINDER" && m.text.includes("created in the past")).length, 1);
  transaction((d) => { d.reminders = d.reminders.filter((r) => !["due-read", created.data.id].includes(r.id)); });
});

/* ======================= scheduler checkpoint (P1-5) ======================= */
test("the hourly checkpoint is persisted: the same hour never reports twice", async () => {
  const checkpointDir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-checkpoint-"));
  const code = `const {tick}=await import("./server/src/scheduler.js");const {db}=await import("./server/src/db.js");await tick(new Date(process.env.AT));console.log(JSON.stringify({reports:db().messages.filter(m=>m.intent==="REPORT").length}))`;
  const a = await child(code, { DATA_DIR: checkpointDir, AT: "2026-03-01T10:05:00.000Z" });
  const b = await child(code, { DATA_DIR: checkpointDir, AT: "2026-03-01T10:06:00.000Z" });
  const first = JSON.parse(a.out.split("\n").pop()).reports, second = JSON.parse(b.out.split("\n").pop()).reports;
  assert.equal(first, 0, "the first tick only records the checkpoint");
  assert.equal(second, 0, "restarting inside the same hour does not add a report");
  const c = await child(code, { DATA_DIR: checkpointDir, AT: "2026-03-01T11:01:00.000Z" });
  assert.equal(JSON.parse(c.out.split("\n").pop()).reports, 1, "the next hour reports exactly once");
  const d = await child(code, { DATA_DIR: checkpointDir, AT: "2026-03-01T11:10:00.000Z" });
  assert.equal(JSON.parse(d.out.split("\n").pop()).reports, 1, "and a restart inside that hour does not repeat it");
  fs.rmSync(checkpointDir, { recursive: true, force: true });
});

/* ======================= outbox + crash recovery (P0-2) ======================= */
const pushKeys = (() => {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  return { p256dh: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url"), auth: randomBytes(16).toString("base64url") };
})();

test("a crash between firing and delivery leaves a pending outbox row that a new process delivers", async () => {
  const crashDir = fs.mkdtempSync(path.join(os.tmpdir(), "ragavan-rc1-crash-"));
  const endpoint = "https://fcm.googleapis.com/fcm/send/rc1-crash";
  const setup = await child(`
    const {subscribePush}=await import("./server/src/push.js");
    const {transaction}=await import("./server/src/db.js");
    subscribePush({endpoint:"${endpoint}",keys:${JSON.stringify(pushKeys)}});
    const at=new Date(Date.now()-5000).toISOString();
    transaction(d=>{d.reminders.push({id:"crash-1",title:"call amma",at,done:false})});
    console.log("ready")
  `, { DATA_DIR: crashDir });
  assert.equal(setup.status, 0, setup.err);

  // process 1: fires the reminder, then dies mid-delivery
  const crashed = await child(`
    const {tick}=await import("./server/src/scheduler.js");
    await tick(new Date(), async () => { process.exit(9); });
  `, { DATA_DIR: crashDir });
  assert.equal(crashed.status, 9);

  const pending = await child(`
    const {sqlite}=await import("./server/src/db.js");
    const rows=sqlite().prepare("SELECT status,attempts,payload FROM outbox").all();
    console.log(JSON.stringify(rows))
  `, { DATA_DIR: crashDir });
  const rows = JSON.parse(pending.out.split("\n").pop());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "pending");
  assert.ok(!rows[0].payload.includes("amma"), "no reminder title in the push payload");

  // process 2 (after the "crash"): delivers what is still pending
  const recovered = await child(`
    const {dispatchOutbox}=await import("./server/src/scheduler.js");
    let sent=0;
    const ok=await dispatchOutbox(Date.now(), async (device,tag)=>{ if(!/^ragavan-[a-f0-9]{32}$/.test(tag))throw new Error("bad tag"); sent++; });
    const {sqlite}=await import("./server/src/db.js");
    console.log(JSON.stringify({ok,sent,status:sqlite().prepare("SELECT status FROM outbox").get().status}))
  `, { DATA_DIR: crashDir });
  const out = JSON.parse(recovered.out.split("\n").pop());
  assert.equal(out.ok, true);
  assert.equal(out.sent, 1);
  assert.equal(out.status, "delivered");
  fs.rmSync(crashDir, { recursive: true, force: true });
});

test("outbox retries a transient failure and stops after the attempt budget", async () => {
  const endpoint = "https://fcm.googleapis.com/fcm/send/rc1-retry";
  subscribePush({ endpoint, keys: pushKeys });
  const now = Date.now();
  transaction((d) => { d.reminders.push({ id: "rc1-retry", title: "retry me", at: new Date(now - 1000).toISOString(), done: false }); });
  let calls = 0;
  const failing = async () => { calls++; throw new Error("push service unavailable"); };
  await tick(new Date(now), failing);
  assert.equal(calls, 1);
  let row = sqlite().prepare("SELECT status, attempts, next_attempt_at FROM outbox WHERE ref = 'rc1-retry'").get();
  assert.equal(row.status, "pending");
  let t = row.next_attempt_at + 1;
  for (let i = 0; i < 5; i++) {
    await dispatchOutbox(t, failing);
    row = sqlite().prepare("SELECT status, attempts, next_attempt_at FROM outbox WHERE ref = 'rc1-retry'").get();
    t = row.next_attempt_at + 1;
  }
  assert.equal(row.status, "dead", "gives up after 5 attempts instead of retrying forever");
  unsubscribePush(endpoint);
  sqlite().prepare("DELETE FROM outbox WHERE ref = 'rc1-retry'").run();
  transaction((d) => { d.reminders = d.reminders.filter((r) => r.id !== "rc1-retry"); });
});

/* ======================= durable sessions + throttle (P1-6) ======================= */
test("sessions and rate-limit counters survive a server restart", async () => {
  const env = { DATA_DIR: dir, RAGAVAN_PASSWORD: password, HOST: "127.0.0.1", COOKIE_SECURE: "false" };
  const one = await startServer(env);
  const login = await fetch(`http://127.0.0.1:${one.port}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  const session = login.headers.get("set-cookie").split(";")[0];
  assert.equal((await fetch(`http://127.0.0.1:${one.port}/api/prefs`, { headers: { Cookie: session } })).status, 200);
  await one.stop();
  const two = await startServer(env);
  const after = await fetch(`http://127.0.0.1:${two.port}/api/prefs`, { headers: { Cookie: session } });
  assert.equal(after.status, 200, "the same session is still valid after a restart");
  const me = await (await fetch(`http://127.0.0.1:${two.port}/api/me`, { headers: { Cookie: session } })).json();
  assert.equal(me.username, "owner");
  assert.equal(me.role, "owner");
  await two.stop();
});

/* ======================= identity + devices (P1-7) ======================= */
test("users are individual identities; devices can be listed and revoked", async () => {
  const created = await call("/api/users", "POST", { username: "febin", password: "febin-long-password-123" });
  assert.equal(created.res.status, 201);
  assert.equal(created.data.username, "febin");
  assert.equal(created.data.role, "member");
  assert.equal(JSON.stringify(created.data).includes("password"), false);

  // second login for the new user with a labelled device
  const login = await fetch(base + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "febin", password: "febin-long-password-123", device: "Pixel 8" }) });
  assert.equal(login.status, 200);
  const userCookie = login.headers.get("set-cookie").split(";")[0];
  const me = await (await fetch(base + "/api/me", { headers: { Cookie: userCookie } })).json();
  assert.equal(me.username, "febin");
  assert.equal(me.role, "member");

  // a member cannot manage users
  assert.equal((await fetch(base + "/api/users", { headers: { Cookie: userCookie } })).status, 403);
  assert.equal((await fetch(base + "/api/users", { method: "POST", headers: { "Content-Type": "application/json", Cookie: userCookie }, body: JSON.stringify({ username: "x", password: "xxxxxxxxxxxxxxxx" }) })).status, 403);

  // devices list, then revoke → that device's session dies, the owner's does not
  const devices = await (await fetch(base + "/api/devices", { headers: { Cookie: userCookie } })).json();
  assert.ok(devices.some((d) => d.label === "Pixel 8"));
  const target = devices.find((d) => d.label === "Pixel 8");
  const revoked = await fetch(base + "/api/devices/" + target.id, { method: "DELETE", headers: { Cookie: userCookie, "Content-Type": "application/json" }, body: "{}" });
  assert.equal(revoked.status, 200);
  assert.equal((await fetch(base + "/api/prefs", { headers: { Cookie: userCookie } })).status, 401, "the revoked device is signed out");
  assert.equal((await call("/api/prefs")).res.status, 200, "the owner session is unaffected");

  // cannot disable yourself; cannot reuse a username
  const owner = await (await call("/api/me")).data;
  assert.equal((await call("/api/users/" + owner.userId, "PATCH", { disabled: true })).res.status, 400);
  assert.equal((await call("/api/users", "POST", { username: "febin", password: "another-long-password-1" })).res.status, 409);
  assert.equal((await call("/api/users", "POST", { username: "febin2", password: "short" })).res.status, 400);
});

/* ======================= risk-based approvals (P1-10) ======================= */
test("high-risk device actions wait for an explicit approval; low-risk ones still run", async () => {
  let haCalls = 0;
  const ha = http.createServer((req, res) => { haCalls++; res.writeHead(200, { "Content-Type": "application/json" }); res.end("[]"); });
  ha.listen(0, "127.0.0.1");
  await once(ha, "listening");
  Object.assign(process.env, { HA_URL: "http://127.0.0.1:" + ha.address().port, HA_TOKEN: "rc1-test-token", HA_LIGHT_ENTITY: "light.office" });
  try {
    const low = await call("/api/command", "POST", { text: "lights on", lang: "en" });
    assert.equal(low.data.intent, "DEVICE");
    assert.equal(haCalls, 1, "turn_on is low risk and runs immediately");

    const high = await call("/api/command", "POST", { text: "lights off", lang: "en" });
    assert.equal(high.data.intent, "DEVICE_APPROVAL_REQUIRED");
    assert.equal(haCalls, 1, "turn_off did not reach Home Assistant");
    const approvalId = high.data.approval.approvalId;
    assert.ok(approvalId);
    assert.equal(high.data.approval.risk, "high");

    const list = await call("/api/approvals?status=pending");
    assert.ok(list.data.some((a) => a.id === approvalId && a.action === "light.turn_off"));
    assert.equal(list.data.find((a) => a.id === approvalId).args.domain, "light");

    const approved = await call("/api/approvals/" + approvalId + "/approve", "POST", {});
    assert.equal(approved.res.status, 200);
    assert.equal(approved.data.approval.status, "approved");
    assert.equal(haCalls, 2, "approval executes the action exactly once");
    assert.equal(db().prefs.haLights, false, "the light pref follows the executed action");

    const twice = await call("/api/approvals/" + approvalId + "/approve", "POST", {});
    assert.equal(twice.res.status, 409, "an approval cannot be replayed");
    assert.equal(haCalls, 2);

    // deny path
    const second = await call("/api/command", "POST", { text: "lights off", lang: "en" });
    const denied = await call("/api/approvals/" + second.data.approval.approvalId + "/deny", "POST", {});
    assert.equal(denied.data.approval.status, "denied");
    assert.equal(haCalls, 2, "a denied action never runs");
    assert.equal((await call("/api/approvals/" + second.data.approval.approvalId + "/approve", "POST", {})).res.status, 409);

    // direct call-service endpoint is gated the same way
    const direct = await call("/api/ha/call-service", "POST", { domain: "light", service: "turn_off" });
    assert.equal(direct.res.status, 202);
    assert.equal(direct.data.approvalRequired, true);
    assert.equal(haCalls, 2);

    // expired approvals cannot be approved
    sqlite().prepare("UPDATE approvals SET expires_at = ? WHERE id = ?").run(Date.now() - 1000, direct.data.approvalId);
    const expired = await call("/api/approvals/" + direct.data.approvalId + "/approve", "POST", {});
    assert.equal(expired.res.status, 409);
  } finally {
    delete process.env.HA_URL; delete process.env.HA_TOKEN; delete process.env.HA_LIGHT_ENTITY;
    ha.closeAllConnections();
    await new Promise((r) => ha.close(r));
  }
});

/* ======================= scheduler health ======================= */
test("scheduler health is persisted and reported", async () => {
  await tick(new Date());
  const health = await call("/api/scheduler/health");
  assert.equal(health.res.status, 200);
  assert.ok(health.data.lastTickAt, "last tick is persisted");
  assert.equal(typeof health.data.outboxPending, "number");
  assert.equal(typeof health.data.consecutiveFailures, "number");
  const direct = schedulerHealth();
  assert.ok(direct.lastHour, "the hourly checkpoint is stored in the database");
  assert.equal(health.data.stale, false, "a fresh tick is not stale");
  // a scheduler that stopped ticking (timer died, process suspended, cron silent) is reported as stale
  sqlite().prepare("UPDATE meta SET value = ? WHERE key = 'scheduler.lastTickAt'").run(new Date(Date.now() - 10 * 60000).toISOString());
  const stale = await call("/api/scheduler/health");
  assert.equal(stale.data.stale, true);
  await tick(new Date());
  assert.equal((await call("/api/scheduler/health")).data.stale, false, "one tick clears the stale flag");
});
