import { buildReport, timeStr } from "./report.js";
import { id, save } from "./db.js";

const JOKES = {
  ml: ["കമ്പ്യൂട്ടർ എന്തിനാ തണുത്തത്? വിൻഡോസ് തുറന്നിട്ടിരുന്നു!", "മീൻ എന്തിനാ സ്കൂളിൽ പോയത്? കടലാസ് പഠിക്കാൻ!"],
  manglish: ["Computer enthina thanuthathu? Windows thurannittirunnu!", "Meen enthina schoolil poyathu? Kadalaas padikkaan!"],
  en: ["Why was the computer cold? It left its Windows open!", "Why did the fish go to school? To learn the current-sea!"]
};
const has = (t, words) => words.some(w => t.includes(w));

export function runCommand(rawText, data, lang = "ml") {
  const text = String(rawText || "").trim();
  const t = text.toLowerCase();
  const L = ["ml", "manglish", "en"].includes(lang) ? lang : "ml";
  const reply = (ml, manglish, en, intent, expression, mood = "happy") => ({
    reply: L === "ml" ? ml : L === "manglish" ? manglish : en, intent, expression, mood
  });

  // add task: "add task buy milk" / "task: buy milk" / "ടാസ്ക് ചേർക്കൂ പാൽ വാങ്ങുക"
  const taskMatch = text.match(/^(?:add task|task add|task:|ടാസ്ക് ചേർക്കൂ|task cherkku)\s+(.+)$/i);
  if (taskMatch) {
    const task = { id: id(), title: taskMatch[1].trim(), done: false, createdAt: new Date().toISOString() };
    data.tasks.push(task); save();
    return { ...reply(`ടാസ്ക് ചേർത്തു: ${task.title}`, `Task cherthu: ${task.title}`, `Task added: ${task.title}`, "TASK", "happy"), task };
  }
  const remMatch = text.match(/^(?:remind me|reminder|ഓർമ്മിപ്പിക്കൂ|ormippikku)\s+(.+)$/i);
  if (remMatch) {
    const at = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const reminder = { id: id(), title: remMatch[1].trim(), at, done: false, createdAt: new Date().toISOString() };
    data.reminders.push(reminder); save();
    return { ...reply(`ഒരു മണിക്കൂറിൽ ഓർമ്മിപ്പിക്കാം: ${reminder.title}`, `Oru manikkooril ormippikkaam: ${reminder.title}`, `I will remind you in one hour: ${reminder.title}`, "REMINDER", "wink"), reminder };
  }
  if (has(t, ["power up", "powerup", "പവർ", "monster"])) return reply("പവർ അപ്പ്! രാഘവൻ ഫുൾ ചാർജ്!", "Power up! Ragavan full charge!", "Power up! Ragavan fully charged!", "POWER", "monster", "excited");
  if (has(t, ["report", "റിപ്പോർട്ട്", "news", "വാർത്ത"])) return { reply: buildReport(data, L), intent: "REPORT", expression: "happy", mood: "happy" };
  if (has(t, ["time", "samayam", "സമയം", "clock", "മണി"])) return reply(`സമയം ഇപ്പോൾ ${timeStr(L)}.`, `Samayam ippol ${timeStr(L)}.`, `The time is ${timeStr(L)}.`, "TIME", "front");
  if (has(t, ["date", "today", "ഇന്ന്", "തീയതി", "innu"])) {
    const d = new Date().toLocaleDateString(L === "en" ? "en-IN" : "ml-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return reply(`ഇന്ന് ${d}.`, `Innu ${d}.`, `Today is ${d}.`, "DATE", "front");
  }
  if (has(t, ["task", "ടാസ്ക്", "todo", "ചെയ്യാനുള്ള"])) {
    const p = data.tasks.filter(x => !x.done);
    if (!p.length) return reply("ടാസ്ക് ഒന്നും ബാക്കിയില്ല. ഫ്രീ ആണ്!", "Task onnum baakkiyilla. Free aanu!", "No pending tasks. You are free!", "TASKS", "star");
    return reply(`${p.length} ടാസ്ക് ബാക്കി: ${p.map(x => x.title).join(", ")}.`, `${p.length} task baakki: ${p.map(x => x.title).join(", ")}.`, `${p.length} pending: ${p.map(x => x.title).join(", ")}.`, "TASKS", "happy");
  }
  if (has(t, ["joke", "തമാശ", "thamasha", "funny"])) {
    const j = JOKES[L][Math.floor(Math.random() * JOKES[L].length)];
    return { reply: j, intent: "JOKE", expression: "star", mood: "excited" };
  }
  if (has(t, ["light", "ലൈറ്റ്", "bulb"])) {
    data.prefs.haLights = !data.prefs.haLights; save();
    return { ...reply(data.prefs.haLights ? "ലൈറ്റ് ഓൺ ആക്കി." : "ലൈറ്റ് ഓഫ് ആക്കി.", data.prefs.haLights ? "Light on aakki." : "Light off aakki.", data.prefs.haLights ? "Lights on." : "Lights off.", "LIGHTS", "front"), ha: { domain: "light", service: data.prefs.haLights ? "turn_on" : "turn_off" } };
  }
  if (has(t, ["music", "പാട്ട്", "paattu", "song"])) {
    data.prefs.haMusic = !data.prefs.haMusic; save();
    return { ...reply(data.prefs.haMusic ? "പാട്ട് തുടങ്ങി!" : "പാട്ട് നിർത്തി.", data.prefs.haMusic ? "Paattu thudangi!" : "Paattu nirthi.", data.prefs.haMusic ? "Music started!" : "Music stopped.", "MUSIC", "star", "excited"), ha: { domain: "media_player", service: data.prefs.haMusic ? "media_play" : "media_pause" } };
  }
  if (has(t, ["who", "ആരാ", "aara", "your name", "പേര്"])) return reply("ഞാൻ രാഘവൻ, നിന്റെ മലയാളം വോയ്സ് മാനേജർ. രാകവൂ എന്ന് വിളിച്ചാൽ മതി!", "Njaan Ragavan, ninte Malayalam voice manager. Rakavooo ennu vilichaal mathi!", "I am Ragavan, your Malayalam voice manager. Just call Rakavooo!", "WHO", "wink");
  if (has(t, ["sleep", "ഉറക്കം", "urakkam", "good night", "ശുഭരാത്രി"])) return reply("ശുഭരാത്രി... ഞാൻ ഉറങ്ങട്ടെ.", "Shubharaathri... njaan urangatte.", "Good night... let me sleep.", "SLEEP", "sleep", "sleepy");
  if (has(t, ["hello", "hi", "ഹായ്", "hai", "namaskaram", "നമസ്കാരം", "rakavooo", "രാകവൂ"])) return reply("ഹായ്! ഞാൻ രാഘവൻ. എന്താ വേണ്ടത്?", "Hai! Njaan Ragavan. Entha vendathu?", "Hi! I am Ragavan. What do you need?", "HELLO", "happy");
  if (has(t, ["thank", "നന്ദി", "nandi"])) return reply("സന്തോഷം! വേറെ എന്തെങ്കിലും?", "Santhosham! Vere enthenkilum?", "My pleasure! Anything else?", "THANKS", "heart");
  return reply("അത് മനസ്സിലായില്ല. ടൈം, റിപ്പോർട്ട്, ടാസ്ക്, തമാശ എന്നൊക്കെ ചോദിക്കൂ.", "Athu manassilaayilla. Time, report, task, joke ennu chodikkku.", "I did not get that. Try time, report, tasks, or joke.", "UNKNOWN", "q", "thinking");
}
