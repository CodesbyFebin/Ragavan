import "dotenv/config";
import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { db, save, id, COLLECTIONS } from "./db.js";
import { runCommand } from "./parser.js";
import { buildReport } from "./report.js";
import { sarvamTTS, SPEAKERS } from "./sarvam.js";
import { sseHandler, startScheduler, broadcast } from "./scheduler.js";
import { haConfigured, haCallService } from "./ha.js";

dotenv.config({ path: path.join(process.cwd(), "..", ".env") });
const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (req, res) => res.json({
  ok: true, app: "ragavan", version: "1.0.0",
  sarvamConfigured: Boolean(process.env.SARVAM_API_KEY),
  haConfigured: haConfigured(), speakers: SPEAKERS, time: new Date().toISOString()
}));

app.get("/api/prefs", (req, res) => res.json(db().prefs));
app.put("/api/prefs", (req, res) => { Object.assign(db().prefs, req.body || {}); save(); res.json(db().prefs); });

// Generic CRUD for every collection: messages, tasks, reminders, events, notes, moodHistory, voiceLog
for (const name of COLLECTIONS) {
  app.get(`/api/${name}`, (req, res) => res.json(db()[name]));
  app.post(`/api/${name}`, (req, res) => {
    const item = { id: id(), createdAt: new Date().toISOString(), ...(req.body || {}) };
    db()[name].push(item); save(); res.status(201).json(item);
  });
  app.patch(`/api/${name}/:id`, (req, res) => {
    const item = db()[name].find(x => x.id === req.params.id);
    if (!item) return res.status(404).json({ error: "not found" });
    Object.assign(item, req.body || {}); save(); res.json(item);
  });
  app.delete(`/api/${name}/:id`, (req, res) => {
    db()[name] = db()[name].filter(x => x.id !== req.params.id); save(); res.json({ ok: true });
  });
  app.delete(`/api/${name}`, (req, res) => { db()[name] = []; save(); res.json({ ok: true }); });
}

// Command engine: typed, chip, or voice text in -> reply + intent + expression out
app.post("/api/command", (req, res) => {
  const { text, lang } = req.body || {};
  const data = db();
  const out = runCommand(text, data, lang || data.prefs.lang);
  data.messages.push(
    { id: id(), role: "user", text: String(text || ""), at: new Date().toISOString() },
    { id: id(), role: "ragavan", text: out.reply, intent: out.intent, at: new Date().toISOString() }
  );
  data.voiceLog.push({ id: id(), heard: String(text || ""), intent: out.intent, at: new Date().toISOString() });
  save();
  if (out.ha && haConfigured()) haCallService(out.ha.domain, out.ha.service).catch(() => {});
  res.json(out);
});

app.get("/api/report", (req, res) => res.json({ text: buildReport(db(), req.query.lang || db().prefs.lang) }));
app.post("/api/report/now", (req, res) => {
  const text = buildReport(db(), db().prefs.lang);
  broadcast("report", { id: id(), text, at: new Date().toISOString() });
  res.json({ text });
});

// Sarvam Bulbul Malayalam TTS (key server-side only)
app.post("/api/tts/sarvam", async (req, res) => {
  try {
    const audio = await sarvamTTS(req.body || {});
    res.setHeader("Content-Type", "audio/mpeg");
    res.send(audio);
  } catch (e) { res.status(e.status || 502).json({ error: e.message }); }
});

// Home Assistant
app.post("/api/ha/call-service", async (req, res) => {
  try { res.json(await haCallService(req.body.domain, req.body.service, req.body.data || {})); }
  catch (e) { res.status(e.status || 502).json({ error: e.message }); }
});

// Live push: hourly reports + due reminders
app.get("/api/events/stream", sseHandler);

// Production: serve built client
const dist = path.join(here, "..", "..", "client", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  startScheduler();
  console.log(`Ragavan server http://localhost:${PORT}  sarvam=${Boolean(process.env.SARVAM_API_KEY)} ha=${haConfigured()}`);
});
