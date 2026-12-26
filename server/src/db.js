import "./config.js";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

/* Ragavan storage — SQLite (node:sqlite, built into Node 22.12+).
 *
 * Layout (data dir, mode 0700; database file 0600):
 *   db.sqlite          the live database (WAL, synchronous=FULL)
 *   db.json            legacy v1/v2 JSON database, imported once and then
 *                      renamed to db.json.migrated-<timestamp> (kept as backup)
 *
 * Every collection lives in one indexed table (`items`) keyed by
 * (collection, id); each row carries the item JSON plus the columns the query
 * paths need (created_at, updated_at, at, done). Writes are incremental: a
 * transaction loads only the collections it touches and commits the row-level
 * difference inside one IMMEDIATE transaction, so a single task insert is a
 * single INSERT, not a rewrite of the database.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
export const dataDir = path.resolve(process.env.DATA_DIR || path.join(here, "..", "data"));
export const dbFile = path.join(dataDir, "db.sqlite");
export const legacyFile = path.join(dataDir, "db.json");

export const COLLECTIONS = ["messages", "tasks", "reminders", "events", "notes", "moodHistory", "voiceLog"];
export const HISTORIES = ["messages", "moodHistory", "voiceLog"];
const SCHEMA_VERSION = 3;

const seedPrefs = () => ({
  lang: "ml", expression: "happy", accessory: "none", background: "white", bubble: true,
  engine: "auto", speaker: "shubh", hourly: true, autoVoice: false, llmEnabled: false, llmWhere: "server", voiceLogEnabled: false,
  mood: "happy", energy: 70, joy: 80, calm: 60, focus: 55, comfort: 70, social: 55, light: 65, temp: 26,
  wakePhrase: "rakavooo", haLights: false, haFan: false, haMusic: false,
});

/* Retention is explicit and configurable. Rows trimmed from a history are moved
 * to the `archive` table, never dropped, so nothing is lost silently. */
export function retention() {
  const rawMax = Number(process.env.RAGAVAN_HISTORY_MAX ?? 1000);
  const max = Number.isFinite(rawMax) && rawMax >= 10 ? Math.min(Math.floor(rawMax), 1_000_000) : 1000;
  const rawDays = Number(process.env.RAGAVAN_HISTORY_DAYS ?? 0);
  const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.min(rawDays, 36500) : 0;
  return { max, days };
}

let connection = null;
const statements = new Map();
const stmt = (sql) => {
  let s = statements.get(sql);
  if (!s) { s = connection.prepare(sql); statements.set(sql, s); }
  return s;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prefs (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS items (
  collection  TEXT NOT NULL,
  id          TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  at          TEXT,
  done        INTEGER NOT NULL DEFAULT 0,
  data        TEXT NOT NULL,
  PRIMARY KEY (collection, id)
);
CREATE INDEX IF NOT EXISTS idx_items_collection ON items(collection, created_at, id);
CREATE INDEX IF NOT EXISTS idx_items_due ON items(collection, done, at);
CREATE TABLE IF NOT EXISTS archive (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  collection  TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  data        TEXT NOT NULL,
  archived_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_archive_collection ON archive(collection, seq DESC);
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'member',
  created_at    TEXT NOT NULL,
  disabled      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS devices (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    TEXT REFERENCES devices(id) ON DELETE SET NULL,
  mode         TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  kind            TEXT NOT NULL,
  ref             TEXT NOT NULL,
  device_id       TEXT NOT NULL,
  payload         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  delivered_at    INTEGER,
  last_error      TEXT,
  UNIQUE (kind, ref, device_id)
);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS approvals (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  device_id    TEXT,
  action       TEXT NOT NULL,
  args         TEXT NOT NULL,
  risk         TEXT NOT NULL,
  reason       TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending',
  requested_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  decided_at   INTEGER,
  result       TEXT
);
CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status, expires_at);
`;

export const nowIso = () => new Date().toISOString();
export const id = () => randomUUID();

function readMeta(key) {
  const row = stmt("SELECT value FROM meta WHERE key = ?").get(key);
  return row ? row.value : null;
}
export function metaGet(key) { return readMeta(key); }
export function metaSet(key, value) {
  stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
}
export function metaDelete(key) { stmt("DELETE FROM meta WHERE key = ?").run(key); }

function validateLegacy(existing) {
  if (!existing || typeof existing !== "object" || Array.isArray(existing) || COLLECTIONS.some((n) => existing[n] !== undefined && !Array.isArray(existing[n])))
    throw new Error("Invalid database; restore a known-good backup before starting.");
  if (existing.schemaVersion !== undefined && ![1, 2].includes(existing.schemaVersion))
    throw new Error("Unsupported database schema; restore a compatible backup.");
  if (existing.prefs !== undefined && (!existing.prefs || typeof existing.prefs !== "object" || Array.isArray(existing.prefs)))
    throw new Error("Invalid preferences in database");
  return existing;
}

/* One-time, verified import of the v1/v2 JSON database. The whole import is a
 * single SQLite transaction: it either lands completely, with matching counts,
 * or rolls back and leaves db.json exactly as it was. */
function importLegacyJson() {
  const raw = fs.readFileSync(legacyFile, "utf8");
  const existing = validateLegacy(JSON.parse(raw));
  const prefs = { ...seedPrefs(), ...(existing.prefs || {}) };
  const counts = Object.fromEntries(COLLECTIONS.map((n) => [n, (existing[n] || []).length]));

  connection.exec("BEGIN IMMEDIATE");
  try {
    // Another process may have finished the import while this one waited for the write lock.
    if (readMeta("legacy_imported")) {
      connection.exec("ROLLBACK");
      return null;
    }
    stmt("INSERT INTO prefs (id, data, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at")
      .run(JSON.stringify(prefs), nowIso());
    const insert = stmt("INSERT OR IGNORE INTO items (collection, id, created_at, updated_at, at, done, data) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const name of COLLECTIONS) {
      for (const item of existing[name] || []) {
        if (!item || typeof item !== "object") throw new Error(`Invalid ${name} item in legacy database`);
        const itemId = typeof item.id === "string" && item.id ? item.id : id();
        const createdAt = typeof item.createdAt === "string" ? item.createdAt : nowIso();
        insert.run(name, itemId, createdAt, createdAt, typeof item.at === "string" ? item.at : null, item.done ? 1 : 0, JSON.stringify({ ...item, id: itemId }));
      }
    }
    for (const name of COLLECTIONS) {
      const stored = stmt("SELECT COUNT(*) AS n FROM items WHERE collection = ?").get(name).n;
      if (stored !== counts[name]) throw new Error(`Migration verification failed for ${name}: expected ${counts[name]}, stored ${stored}`);
    }
    metaSet("migrated_from_json_at", nowIso());
    metaSet("migrated_counts", JSON.stringify(counts));
    connection.exec("COMMIT");
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch { /* already rolled back */ }
    throw error;
  }
  const backup = `${legacyFile}.migrated-${Date.now()}`;
  fs.renameSync(legacyFile, backup);
  fs.chmodSync(backup, 0o600);
  metaSet("migrated_backup", backup);
  console.log(`Migrated ${Object.values(counts).reduce((a, b) => a + b, 0)} records from db.json to db.sqlite (backup: ${path.basename(backup)})`);
  return counts;
}

function seedIfEmpty() {
  // Two processes can open a fresh database at the same moment: let the
  // database settle the race instead of failing on a UNIQUE constraint.
  stmt("INSERT INTO prefs (id, data, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO NOTHING").run(JSON.stringify(seedPrefs()), nowIso());
  if (!readMeta("schema_version")) metaSet("schema_version", String(SCHEMA_VERSION));
}

function open() {
  if (connection) return connection;
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const existed = fs.existsSync(dbFile);
  connection = new DatabaseSync(dbFile);
  try { fs.chmodSync(dbFile, 0o600); } catch { /* best effort on exotic filesystems */ }
  // busy_timeout first: two processes may open the database at the same moment,
  // and switching to WAL needs the write lock for a moment.
  connection.exec("PRAGMA busy_timeout = 5000;");
  for (let attempt = 0; ; attempt++) {
    try { connection.exec("PRAGMA journal_mode = WAL;"); break; }
    catch (e) { if (attempt >= 20 || !/locked|busy/i.test(String(e.message))) throw e; }
  }
  connection.exec("PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
  connection.exec(SCHEMA);
  const version = Number(readMeta("schema_version") || 0);
  if (version > SCHEMA_VERSION) {
    connection.close(); connection = null;
    throw new Error("Unsupported database schema; restore a compatible backup.");
  }
  if (!readMeta("legacy_imported")) {
    const imported = fs.existsSync(legacyFile) ? importLegacyJson() : null;
    if (imported !== null || !fs.existsSync(legacyFile)) metaSet("legacy_imported", nowIso());
  }
  if (!existed) { /* freshly created */ }
  seedIfEmpty();
  return connection;
}

export function sqlite() { return open(); }

/* ---------- reads ---------- */
export function getPrefs() {
  const row = stmt("SELECT data FROM prefs WHERE id = 1").get();
  return row ? JSON.parse(row.data) : seedPrefs();
}
export function setPrefs(patch) {
  return rawTransaction(() => {
    const next = { ...getPrefs(), ...patch };
    stmt("UPDATE prefs SET data = ?, updated_at = ? WHERE id = 1").run(JSON.stringify(next), nowIso());
    return next;
  });
}

const itemRows = (name, limit, offset) =>
  stmt("SELECT data FROM items WHERE collection = ? ORDER BY rowid LIMIT ? OFFSET ?").all(name, limit, offset).map((r) => JSON.parse(r.data));

/** Full snapshot object — used by the command parser, reports and tests. */
export function db() {
  open();
  const out = { schemaVersion: SCHEMA_VERSION, prefs: getPrefs() };
  for (const name of COLLECTIONS) out[name] = itemRows(name, -1, 0);
  return out;
}

export function listItems(name, { limit = 100, cursor = null } = {}) {
  open();
  const n = Math.max(1, Math.min(1000, Number(limit) || 100));
  const after = cursor === null || cursor === undefined ? 0 : Number(cursor);
  if (!Number.isInteger(after) || after < 0) throw new Error("Invalid cursor");
  const rows = stmt("SELECT rowid AS seq, data FROM items WHERE collection = ? AND rowid > ? ORDER BY rowid LIMIT ?").all(name, after, n + 1);
  const page = rows.slice(0, n).map((r) => ({ seq: r.seq, item: JSON.parse(r.data) }));
  return {
    items: page.map((p) => p.item),
    nextCursor: rows.length > n ? String(page[page.length - 1].seq) : null,
    total: countItems(name),
  };
}
export function countItems(name) {
  open();
  return stmt("SELECT COUNT(*) AS n FROM items WHERE collection = ?").get(name).n;
}
export function insertItem(name, item) {
  open();
  const row = { ...item, id: item.id || id() };
  const createdAt = typeof row.createdAt === "string" ? row.createdAt : nowIso();
  stmt("INSERT INTO items (collection, id, created_at, updated_at, at, done, data) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(name, row.id, createdAt, nowIso(), typeof row.at === "string" ? row.at : null, row.done ? 1 : 0, JSON.stringify(row));
  return row;
}
export function updateItem(name, itemId, patch) {
  open();
  const row = stmt("SELECT data FROM items WHERE collection = ? AND id = ?").get(name, itemId);
  if (!row) return null;
  const next = { ...JSON.parse(row.data), ...patch, id: itemId };
  stmt("UPDATE items SET updated_at = ?, at = ?, done = ?, data = ? WHERE collection = ? AND id = ?")
    .run(nowIso(), typeof next.at === "string" ? next.at : null, next.done ? 1 : 0, JSON.stringify(next), name, itemId);
  return next;
}
export function removeItem(name, itemId) {
  open();
  return stmt("DELETE FROM items WHERE collection = ? AND id = ?").run(name, itemId).changes > 0;
}
export function clearCollection(name) {
  open();
  stmt("DELETE FROM items WHERE collection = ?").run(name);
}

export function archiveItems(name, { limit = 100 } = {}) {
  open();
  const n = Math.max(1, Math.min(1000, Number(limit) || 100));
  return stmt("SELECT seq, item_id, data, archived_at FROM archive WHERE collection = ? ORDER BY seq DESC LIMIT ?")
    .all(name, n).map((r) => ({ ...JSON.parse(r.data), archivedAt: r.archived_at, archiveSeq: r.seq }));
}

/* ---------- transactions ---------- */
let depth = 0;

/** Run fn inside one IMMEDIATE SQLite transaction. Rolls back on throw. */
export function rawTransaction(fn) {
  open();
  if (depth > 0) return fn();
  connection.exec("BEGIN IMMEDIATE");
  depth++;
  try {
    const result = fn();
    connection.exec("COMMIT");
    return result;
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch { /* ignore */ }
    throw error;
  } finally { depth--; }
}

function makeDraft() {
  const state = {
    prefs: getPrefs(),
    prefsJson: JSON.stringify(getPrefs()),
    loaded: new Map(),   // collection -> array (mutable draft)
    original: new Map(), // collection -> Map(id -> JSON string)
  };
  const draft = { prefs: state.prefs };
  const loadOriginal = (name) => {
    if (state.original.has(name)) return state.original.get(name);
    const map = new Map();
    for (const r of stmt("SELECT id, data FROM items WHERE collection = ? ORDER BY rowid").all(name)) map.set(r.id, r.data);
    state.original.set(name, map);
    return map;
  };
  for (const name of COLLECTIONS) {
    Object.defineProperty(draft, name, {
      enumerable: true,
      get() {
        if (!state.loaded.has(name)) {
          const map = loadOriginal(name);
          state.loaded.set(name, [...map.values()].map((json) => JSON.parse(json)));
        }
        return state.loaded.get(name);
      },
      set(value) {
        loadOriginal(name);
        state.loaded.set(name, Array.isArray(value) ? value : []);
      },
    });
  }
  return { draft, state };
}

function flushDraft(state) {
  const prefsJson = JSON.stringify(state.prefs);
  if (prefsJson !== state.prefsJson) {
    stmt("UPDATE prefs SET data = ?, updated_at = ? WHERE id = 1").run(prefsJson, nowIso());
  }
  for (const [name, items] of state.loaded) {
    const before = state.original.get(name) || new Map();
    const seen = new Set();
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (typeof item.id !== "string" || !item.id) item.id = id();
      seen.add(item.id);
      const json = JSON.stringify(item);
      const previous = before.get(item.id);
      if (previous === undefined) {
        stmt("INSERT INTO items (collection, id, created_at, updated_at, at, done, data) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(name, item.id, typeof item.createdAt === "string" ? item.createdAt : nowIso(), nowIso(),
            typeof item.at === "string" ? item.at : null, item.done ? 1 : 0, json);
      } else if (previous !== json) {
        stmt("UPDATE items SET updated_at = ?, at = ?, done = ?, data = ? WHERE collection = ? AND id = ?")
          .run(nowIso(), typeof item.at === "string" ? item.at : null, item.done ? 1 : 0, json, name, item.id);
      }
    }
    for (const oldId of before.keys()) {
      if (!seen.has(oldId)) stmt("DELETE FROM items WHERE collection = ? AND id = ?").run(name, oldId);
    }
  }
}

/* Retention: move overflow (count and age) out of the live history into the
 * archive table, inside the same transaction as the write that triggered it. */
function applyRetention(state) {
  const { max, days } = retention();
  const archivedAt = nowIso();
  const cutoff = days > 0 ? new Date(Date.now() - days * 86400000).toISOString() : null;
  for (const name of HISTORIES) {
    if (!state.loaded.has(name)) continue;
    const overflow = stmt("SELECT id, data FROM items WHERE collection = ? ORDER BY rowid DESC LIMIT -1 OFFSET ?").all(name, max);
    for (const row of overflow) {
      stmt("INSERT INTO archive (collection, item_id, data, archived_at) VALUES (?, ?, ?, ?)").run(name, row.id, row.data, archivedAt);
      stmt("DELETE FROM items WHERE collection = ? AND id = ?").run(name, row.id);
    }
    if (cutoff) {
      const old = stmt("SELECT id, data FROM items WHERE collection = ? AND created_at < ? ORDER BY rowid").all(name, cutoff);
      for (const row of old) {
        stmt("INSERT INTO archive (collection, item_id, data, archived_at) VALUES (?, ?, ?, ?)").run(name, row.id, row.data, archivedAt);
        stmt("DELETE FROM items WHERE collection = ? AND id = ?").run(name, row.id);
      }
    }
  }
}

/**
 * Draft transaction kept for the existing call sites:
 *   transaction(d => { d.tasks.push({...}); d.prefs.lang = "en"; })
 * Only the collections the callback touches are read, and only the rows that
 * actually changed are written. Throwing rolls the whole thing back.
 */
export function transaction(fn) {
  open();
  const nested = depth > 0;
  if (!nested) connection.exec("BEGIN IMMEDIATE");
  depth++;
  try {
    const { draft, state } = makeDraft();
    const result = fn(draft);
    flushDraft(state);
    applyRetention(state);
    if (!nested) connection.exec("COMMIT");
    return result;
  } catch (error) {
    if (!nested) { try { connection.exec("ROLLBACK"); } catch { /* ignore */ } }
    throw error;
  } finally { depth--; }
}

/** Close the connection (tests, graceful shutdown). */
export function closeDb() {
  if (connection) {
    try { connection.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch { /* ignore */ }
    connection.close();
    connection = null;
    statements.clear();
  }
}

export const store = {
  list: listItems, count: countItems, insert: insertItem, update: updateItem, remove: removeItem,
  clear: clearCollection, archive: archiveItems, getPrefs, setPrefs,
};
