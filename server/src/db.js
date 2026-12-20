import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(here, "..", "data");
const dbFile = path.join(dataDir, "db.json");

const seed = () => ({
  prefs: {
    lang: "ml", expression: "happy", accessory: "none", background: "white",
    bubble: true, engine: "auto", speaker: "shubh", hourly: true,
    mood: "happy", energy: 70, joy: 80, calm: 60, focus: 55,
    wakePhrase: "rakavooo", haLights: false, haFan: false, haMusic: false
  },
  messages: [], tasks: [], reminders: [], events: [], notes: [],
  moodHistory: [], voiceLog: []
});

let cache = null;
export function db() {
  if (cache) return cache;
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(dbFile)) {
    try { cache = { ...seed(), ...JSON.parse(fs.readFileSync(dbFile, "utf8")) }; }
    catch { cache = seed(); }
  } else { cache = seed(); save(); }
  return cache;
}
export function save() {
  if (!cache) cache = seed();
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = dbFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
  fs.renameSync(tmp, dbFile);
}
export const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const COLLECTIONS = ["messages", "tasks", "reminders", "events", "notes", "moodHistory", "voiceLog"];
