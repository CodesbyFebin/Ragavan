import { sqlite, rawTransaction, id, metaGet, metaSet, getPrefs } from "./db.js";
import { buildReport } from "./report.js";
import { activeSubscriptions, sendToSubscription } from "./push.js";
import { error } from "./validation.js";
import { createHash } from "node:crypto";

const clients = new Map();
export function sseHandler(req, res) {
  if (clients.size >= 32) throw error("Too many live connections; close unused tabs", 429);
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" });
  res.write("event: hello\ndata: {}\n\n");
  clients.set(res, req.isAuthorized);
  const heartbeat = setInterval(() => { if (res.writableEnded) return; if (!req.isAuthorized() || res.writableLength > 65536) { res.end(); return; } res.write(": heartbeat\n\n"); }, 15000);
  res.on("close", () => { clearInterval(heartbeat); clients.delete(res); });
}
export function closeExpiredStreams() { for (const [res, valid] of clients) if (!valid()) res.end(); }
export function closeStreams() { for (const res of clients.keys()) res.end(); }
export function broadcast(event, data) {
  for (const [res, isAuthorized] of clients) if (!res.writableEnded) { if (!isAuthorized()) { res.end(); continue; } if (res.writableLength > 65536) { res.end(); continue; } res.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n"); }
}

export function recordReport(now = new Date()) {
  const msg = rawTransaction(() => {
    const m = { id: id(), role: "ragavan", text: buildReport(snapshotForReport(), getPrefs().lang), intent: "REPORT", at: now.toISOString() };
    const stmt = sqlite().prepare("INSERT INTO items (collection, id, created_at, updated_at, at, done, data) VALUES ('messages', ?, ?, ?, ?, 0, ?)");
    stmt.run(m.id, m.at, m.at, null, JSON.stringify(m));
    return m;
  });
  broadcast("report", msg);
  return msg;
}

/* Report text needs the organizer; read the three collections it uses. */
function snapshotForReport() {
  const rows = (name) => sqlite().prepare("SELECT data FROM items WHERE collection = ? ORDER BY rowid").all(name).map((r) => JSON.parse(r.data));
  return { prefs: getPrefs(), tasks: rows("tasks"), reminders: rows("reminders"), events: rows("events") };
}

const hourKey = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TZ || "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).format(d);
const tagFor = (reminderId, firedAt) => "ragavan-" + createHash("sha256").update(reminderId + firedAt).digest("hex").slice(0, 32);

/* Fire every due reminder in ONE transaction: the fired flag, the chat message
 * and one outbox row per subscribed device commit together or not at all. A
 * crash after this commit still leaves the outbox rows pending, so the next
 * tick (or the next boot) delivers them. */
function fireDue(now) {
  const db = sqlite();
  const at = now.toISOString();
  const candidates = db.prepare("SELECT id, data FROM items WHERE collection = 'reminders' AND done = 0 AND at IS NOT NULL AND at <= ? ORDER BY at LIMIT 200").all(at);
  const due = candidates.map((r) => JSON.parse(r.data)).filter((r) => !r.fired);
  if (!due.length) return 0;

  const prefs = getPrefs();
  const label = { ml: "ഓർമ്മിപ്പിക്കൽ: ", manglish: "Ormippikkal: ", en: "Reminder: " }[prefs.lang] || "Reminder: ";
  const devices = activeSubscriptions();
  const messages = [];

  rawTransaction(() => {
    const updateReminder = db.prepare("UPDATE items SET updated_at = ?, data = ? WHERE collection = 'reminders' AND id = ?");
    const insertMessage = db.prepare("INSERT INTO items (collection, id, created_at, updated_at, at, done, data) VALUES ('messages', ?, ?, ?, ?, 0, ?)");
    const insertOutbox = db.prepare("INSERT OR IGNORE INTO outbox (kind, ref, device_id, payload, status, attempts, next_attempt_at, created_at, updated_at) VALUES ('reminder.push', ?, ?, ?, 'pending', 0, ?, ?, ?)");
    for (const reminder of due) {
      const firedAt = now.toISOString();
      updateReminder.run(firedAt, JSON.stringify({ ...reminder, fired: true, firedAt }), reminder.id);
      const message = { id: id(), role: "ragavan", text: label + reminder.title, intent: "REMINDER", at: firedAt };
      insertMessage.run(message.id, firedAt, firedAt, null, JSON.stringify(message));
      messages.push(message);
      const payload = JSON.stringify({ tag: tagFor(reminder.id, firedAt) });
      for (const device of devices) {
        if (device.since && device.since > Date.parse(firedAt)) continue;
        insertOutbox.run(reminder.id, device.id, payload, now.getTime(), now.getTime(), now.getTime());
      }
    }
  });
  for (const m of messages) broadcast("reminder", m);
  return messages.length;
}

/* ---------- outbox dispatch (bounded, single-flight, durable) ---------- */
let dispatching = null;
export function dispatchOutbox(now = Date.now(), deliver = sendToSubscription) {
  if (dispatching) return dispatching;
  const db = sqlite();
  const run = async () => {
    const rows = db.prepare("SELECT id, kind, ref, device_id, payload, attempts FROM outbox WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY id LIMIT 20").all(now);
    if (!rows.length) return true;
    const devices = new Map(activeSubscriptions().map((d) => [d.id, d]));
    for (const row of rows) {
      const device = devices.get(row.device_id);
      if (!device) {
        db.prepare("UPDATE outbox SET status = 'dead', last_error = 'device unsubscribed', updated_at = ? WHERE id = ?").run(Date.now(), row.id);
        continue;
      }
      const { tag } = JSON.parse(row.payload);
      let status = "delivered", lastError = null, attempts = row.attempts + 1;
      try {
        await deliver(device, tag);
      } catch (e) {
        status = "pending"; lastError = String(e?.message || e).slice(0, 200);
        if ([404, 410].includes(e?.statusCode)) status = "dead";
        else if (attempts >= 5) status = "dead";
      }
      const nextAttempt = status === "pending" ? now + Math.min(3600000, 30000 * 2 ** attempts) : now;
      db.prepare("UPDATE outbox SET status = ?, attempts = ?, next_attempt_at = ?, updated_at = ?, delivered_at = ?, last_error = ? WHERE id = ?")
        .run(status, attempts, nextAttempt, Date.now(), status === "delivered" ? Date.now() : null, lastError, row.id);
    }
    return true;
  };
  dispatching = run().catch((e) => { recordHealth(new Date(), e); return false; }).finally(() => { dispatching = null; });
  return dispatching;
}

/* ---------- checkpoints + health ---------- */
function recordHealth(now, failure) {
  metaSet("scheduler.lastTickAt", now.toISOString());
  if (failure) {
    metaSet("scheduler.lastError", String(failure?.message || failure).slice(0, 200));
    metaSet("scheduler.lastErrorAt", now.toISOString());
    metaSet("scheduler.consecutiveFailures", String(Number(metaGet("scheduler.consecutiveFailures") || 0) + 1));
  } else {
    metaSet("scheduler.consecutiveFailures", "0");
  }
}

export function schedulerHealth(now = Date.now()) {
  const db = sqlite();
  const pending = db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending'").get().n;
  const dead = db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'dead'").get().n;
  const oldest = db.prepare("SELECT MIN(next_attempt_at) AS at FROM outbox WHERE status = 'pending'").get().at;
  const intervalMs = Number(process.env.RAGAVAN_SCHEDULER_INTERVAL_MS || 15000);
  const lastTickAt = metaGet("scheduler.lastTickAt");
  // A scheduler that has not ticked for three intervals is not running: the
  // timer died, the process was suspended, or cron is not calling in.
  const staleAfterMs = Math.max(intervalMs * 3, 45000);
  const stale = !lastTickAt || now - Date.parse(lastTickAt) > staleAfterMs;
  return {
    lastTickAt,
    intervalMs,
    staleAfterMs,
    stale,
    lastHour: metaGet("scheduler.lastHour"),
    lastError: metaGet("scheduler.lastError"),
    lastErrorAt: metaGet("scheduler.lastErrorAt"),
    consecutiveFailures: Number(metaGet("scheduler.consecutiveFailures") || 0),
    outboxPending: pending,
    outboxDead: dead,
    outboxOldestDueAt: oldest ? new Date(oldest).toISOString() : null,
    running: Boolean(dispatching),
  };
}

let ticking = false;
/**
 * One scheduler pass. The database work is synchronous and single-flight, so
 * two concurrent callers (interval + cron + post-create hook) never double-fire
 * a reminder; the push delivery is the returned promise.
 */
export function tick(now = new Date(), deliver = sendToSubscription) {
  if (ticking) return Promise.resolve(true);
  ticking = true;
  try {
    fireDue(now);
    const hour = hourKey(now);
    const last = metaGet("scheduler.lastHour");
    if (last === null) {
      metaSet("scheduler.lastHour", hour);
    } else if (hour !== last) {
      metaSet("scheduler.lastHour", hour);
      if (getPrefs().hourly) recordReport(now);
    }
    recordHealth(now, null);
  } catch (e) {
    recordHealth(now, e);
    ticking = false;
    throw e;
  }
  ticking = false;
  return dispatchOutbox(now.getTime(), deliver).then((ok) => ok !== false);
}

export function startScheduler() {
  // Recovery: a reminder that came due while the process was down is still
  // pending in the database, so the first tick delivers it.
  tick();
  const timer = setInterval(() => { tick().catch((e) => console.error("Scheduler error:", e.message)); }, Number(process.env.RAGAVAN_SCHEDULER_INTERVAL_MS || 15000));
  timer.unref?.();
  return () => clearInterval(timer);
}
