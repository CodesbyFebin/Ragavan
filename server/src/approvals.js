/* Risk-based confirmation for home actions.
 *
 * Turning a light on is reversible and harmless; turning something off or
 * pausing music changes the house and used to run the moment a sentence was
 * understood. Actions at or above RAGAVAN_APPROVAL_THRESHOLD (default: high)
 * are stored as a pending approval and executed only after an explicit
 * approve call from the same account; they expire after a short window.
 */
import { randomUUID } from "node:crypto";
import { sqlite, nowIso } from "./db.js";
import { config } from "./config.js";
import { error } from "./validation.js";

const RISK_BY_SERVICE = { turn_on: "low", media_play: "low", turn_off: "high", media_pause: "high" };
const LEVEL = { low: 0, medium: 1, high: 2 };

export function riskFor(domain, service) {
  return RISK_BY_SERVICE[service] || "high";
}
export function approvalRequired(risk) {
  if (config.approvalThreshold === "off") return false;
  return (LEVEL[risk] ?? 2) >= (LEVEL[config.approvalThreshold] ?? 2);
}

const parse = (row) => (row ? {
  id: row.id, userId: row.user_id, deviceId: row.device_id, action: row.action, args: JSON.parse(row.args),
  risk: row.risk, reason: row.reason, status: row.status,
  requestedAt: row.requested_at, expiresAt: row.expires_at, decidedAt: row.decided_at,
  result: row.result ? JSON.parse(row.result) : null,
} : null);

export function createApproval({ userId, deviceId, action, args, risk, reason, ttlMs }) {
  const db = sqlite();
  const approvalId = randomUUID();
  const now = Date.now();
  db.prepare("INSERT INTO approvals (id, user_id, device_id, action, args, risk, reason, status, requested_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
    .run(approvalId, userId, deviceId || null, action, JSON.stringify(args), risk, reason || "", now, now + ttlMs);
  return getApproval(approvalId);
}
export function getApproval(approvalId) {
  return parse(sqlite().prepare("SELECT * FROM approvals WHERE id = ?").get(String(approvalId)));
}
export function listApprovals({ status, limit = 50 } = {}) {
  const db = sqlite();
  const rows = status
    ? db.prepare("SELECT * FROM approvals WHERE status = ? ORDER BY requested_at DESC LIMIT ?").all(status, limit)
    : db.prepare("SELECT * FROM approvals ORDER BY requested_at DESC LIMIT ?").all(limit);
  return rows.map(parse);
}
export function decideApproval(approvalId, status, result) {
  if (!["approved", "denied", "failed", "expired"].includes(status)) throw error("Invalid approval decision");
  sqlite().prepare("UPDATE approvals SET status = ?, decided_at = ?, result = ? WHERE id = ? AND status = 'pending'")
    .run(status, Date.now(), result ? JSON.stringify(result) : null, approvalId);
  return getApproval(approvalId);
}
export function expireApprovals(now = Date.now()) {
  return sqlite().prepare("UPDATE approvals SET status = 'expired', decided_at = ? WHERE status = 'pending' AND expires_at <= ?").run(now, now).changes;
}
