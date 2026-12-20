import { db, save, id } from "./db.js";
import { buildReport } from "./report.js";

// Server-Sent Events hub: hourly reports + due reminders pushed to every open client.
const clients = new Set();
export function sseHandler(req, res) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  clients.add(res);
  req.on("close", () => clients.delete(res));
}
export function broadcast(event, data) {
  for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
let lastHour = new Date().getHours();
export function startScheduler() {
  setInterval(() => {
    const data = db(); const now = new Date();
    for (const r of data.reminders) {
      if (!r.done && !r.fired && new Date(r.at) <= now) {
        r.fired = true; save();
        broadcast("reminder", { id: id(), title: r.title, at: r.at });
      }
    }
    if (data.prefs.hourly && now.getMinutes() === 0 && now.getHours() !== lastHour) {
      lastHour = now.getHours();
      broadcast("report", { id: id(), text: buildReport(data, data.prefs.lang), at: now.toISOString() });
    }
  }, 20000);
}
