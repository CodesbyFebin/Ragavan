/* Identity, devices, sessions and throttling — all durable (SQLite).
 *
 * v2 had one shared password and two in-memory Maps: every restart logged
 * everyone out and reset every rate-limit counter. v3 keeps the single
 * bootstrap password as the owner's credential, hashes it with scrypt, and
 * stores users, devices, sessions (token hashes only) and throttle windows in
 * the database, so a restart changes nothing for a signed-in device.
 */
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { config } from "./config.js";
import { sqlite, rawTransaction, nowIso } from "./db.js";
import { error } from "./validation.js";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, salt, hash] = String(stored).split("$");
    if (scheme !== "scrypt") return false;
    const expected = Buffer.from(hash, "base64");
    const actual = scryptSync(password, Buffer.from(salt, "base64"), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/;
export function assertUsername(username) {
  if (typeof username !== "string" || !USERNAME_RE.test(username)) throw error("Username must be 2-32 lowercase letters, digits, dot, dash or underscore");
  return username;
}
export function assertPassword(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 1024 || !password.trim()) throw error("Password must be 12-1024 characters");
  return password;
}

/* The configured RAGAVAN_PASSWORD becomes the owner account on first boot. */
export function ensureBootstrapUser() {
  const db = sqlite();
  const count = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  if (count > 0) return null;
  if (!config.password) return null;
  const username = USERNAME_RE.test(config.username) ? config.username : "owner";
  db.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, 'owner', ?)")
    .run(randomUUID(), username, hashPassword(config.password), nowIso());
  return username;
}

export function userCount() {
  return sqlite().prepare("SELECT COUNT(*) AS n FROM users").get().n;
}

export function findUser(username) {
  return sqlite().prepare("SELECT * FROM users WHERE username = ? AND disabled = 0").get(String(username).toLowerCase()) || null;
}

export function authenticate(username, password) {
  const user = findUser(String(username || config.username).toLowerCase());
  // Always run the KDF so a missing user and a wrong password take the same time.
  const stored = user ? user.password_hash : hashPassword("placeholder-not-a-real-password");
  const ok = verifyPassword(String(password || ""), stored);
  return ok && user ? user : null;
}

export function createUser({ username, password, role = "member" }) {
  assertUsername(username);
  assertPassword(password);
  if (!["owner", "member"].includes(role)) throw error("Invalid role");
  const db = sqlite();
  if (db.prepare("SELECT 1 AS x FROM users WHERE username = ?").get(username)) throw error("Username already exists", 409);
  const id = randomUUID();
  db.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, username, hashPassword(password), role, nowIso());
  return { id, username, role, createdAt: nowIso() };
}

export function listUsers() {
  return sqlite().prepare("SELECT id, username, role, created_at AS createdAt, disabled FROM users ORDER BY created_at").all();
}

export function setUserDisabled(userId, disabled) {
  const db = sqlite();
  const user = db.prepare("SELECT id, role FROM users WHERE id = ?").get(userId);
  if (!user) throw error("User not found", 404);
  if (user.role === "owner" && disabled) throw error("The owner account cannot be disabled");
  db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(disabled ? 1 : 0, userId);
  if (disabled) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  return { ok: true };
}

/* ---------- devices ---------- */
export function registerDevice(userId, label) {
  const clean = String(label || "Browser").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80) || "Browser";
  const db = sqlite();
  const existing = db.prepare("SELECT id FROM devices WHERE user_id = ? AND label = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1").get(userId, clean);
  if (existing) {
    db.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").run(nowIso(), existing.id);
    return existing.id;
  }
  const id = randomUUID();
  db.prepare("INSERT INTO devices (id, user_id, label, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)").run(id, userId, clean, nowIso(), nowIso());
  return id;
}

export function listDevices(userId) {
  return sqlite().prepare(`SELECT d.id, d.label, d.created_at AS createdAt, d.last_seen_at AS lastSeenAt, d.revoked_at AS revokedAt,
    (SELECT COUNT(*) FROM sessions s WHERE s.device_id = d.id AND s.expires_at > ?) AS activeSessions
    FROM devices d WHERE d.user_id = ? ORDER BY d.created_at DESC`).all(Date.now(), userId);
}

export function revokeDevice(userId, deviceId) {
  const db = sqlite();
  const device = db.prepare("SELECT id, user_id FROM devices WHERE id = ?").get(deviceId);
  if (!device || device.user_id !== userId) throw error("Device not found", 404);
  return rawTransaction(() => {
    db.prepare("UPDATE devices SET revoked_at = ? WHERE id = ?").run(nowIso(), deviceId);
    db.prepare("DELETE FROM sessions WHERE device_id = ?").run(deviceId);
    return { revoked: true };
  });
}

/* ---------- sessions (only the token hash is stored) ---------- */
export function createSession({ userId, deviceId, mode }) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = Date.now() + config.sessionHours * 3600000;
  const db = sqlite();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token_hash, user_id, device_id, mode, created_at, expires_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(sha256(token), userId, deviceId || null, mode, nowIso(), expiresAt, nowIso());
  if (deviceId) db.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").run(nowIso(), deviceId);
  return { token, expiresAt };
}

export function findSession(token, mode) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const db = sqlite();
  const row = db.prepare(`SELECT s.token_hash, s.user_id, s.device_id, s.mode, s.expires_at, u.username, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha256(token));
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(row.token_hash);
    return null;
  }
  if (mode && row.mode !== mode) return null;
  const device = row.device_id ? db.prepare("SELECT revoked_at FROM devices WHERE id = ?").get(row.device_id) : null;
  if (device && device.revoked_at) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(row.token_hash);
    return null;
  }
  db.prepare("UPDATE sessions SET last_used_at = ? WHERE token_hash = ?").run(nowIso(), row.token_hash);
  return { tokenHash: row.token_hash, userId: row.user_id, deviceId: row.device_id, mode: row.mode, username: row.username, role: row.role, expiresAt: row.expires_at };
}

export function deleteSession(token) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return false;
  return sqlite().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token)).changes > 0;
}

export function deleteExpiredSessions() {
  return sqlite().prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now()).changes;
}

/* ---------- durable rate limiting ---------- */
const WINDOW_MS = 60000;
export function throttle(key, limit, now = Date.now()) {
  const db = sqlite();
  const row = db.prepare("SELECT window_start, count FROM rate_limits WHERE key = ?").get(key);
  if (!row || row.window_start + WINDOW_MS <= now) {
    db.prepare("INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1").run(key, now);
    return;
  }
  if (row.count >= limit) throw error("Too many requests; retry in a minute", 429);
  db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").run(key);
}
export function pruneRateLimits(now = Date.now()) {
  return sqlite().prepare("DELETE FROM rate_limits WHERE window_start + ? <= ?").run(WINDOW_MS, now).changes;
}
