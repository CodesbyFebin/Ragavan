import { buildReport, timeStr } from "./report.js";
import { id } from "./db.js";

const JOKES = {
  ml: ["കമ്പ്യൂട്ടർ എന്തിനാ തണുത്തത്? വിൻഡോസ് തുറന്നിട്ടിരുന്നു!", "മീൻ എന്തിനാ സ്കൂളിൽ പോയത്? കടലാസ് പഠിക്കാൻ!"],
  manglish: ["Computer enthina thanuthathu? Windows thurannittirunnu!", "Meen enthina schoolil poyathu? Kadalaas padikkaan!"],
  en: ["Why was the computer cold? It left its Windows open!", "Why did the fish go to school? To learn the current-sea!"]
};
const has = (t, words) => words.some(w => /^[a-z ]+$/.test(w) ? new RegExp("\\b"+w+"\\b","i").test(t) : t.includes(w));
const summary = items=>items.slice(0,5).map(x=>x.title.slice(0,100)).join(", ")+(items.length>5?" …":"");

export function runCommand(rawText, data, lang = "ml") {
  const text = String(rawText || "").trim();
  const t = text.toLowerCase().replace(/[?!.,]+$/g,"").trim();
  const L = ["ml", "manglish", "en"].includes(lang) ? lang : "ml";
  const reply = (ml, manglish, en, intent, expression, mood = "happy") => ({
    reply: L === "ml" ? ml : L === "manglish" ? manglish : en, intent, expression, mood
  });

  // add task: "add task buy milk" / "task: buy milk" / "ടാസ്ക് ചേർക്കൂ പാൽ വാങ്ങുക"
  const taskMatch = text.match(/^(?:(?:add task|task add|ടാസ്ക് ചേർക്കൂ|task cherkku)\s+|task:\s*)([\s\S]+)$/i);
  if (taskMatch) {
    const task = { id: id(), title: taskMatch[1].trim().slice(0,500), done: false, createdAt: new Date().toISOString() };
    data.tasks.push(task);
    return { ...reply(`ടാസ്ക് ചേർത്തു: ${task.title}`, `Task cherthu: ${task.title}`, `Task added: ${task.title}`, "TASK", "happy"), task };
  }
  const remMatch = text.match(/^(?:remind me|reminder|ഓർമ്മിപ്പിക്കൂ|ormippikku)\s+([\s\S]+)$/i);
  if (remMatch) {
    // A bare reminder still defaults to one hour. Explicit relative timing is
    // parsed before the title, so the app never silently schedules "in 10 min"
    // for an hour later. Absolute dates can be entered in the manager.
    const request=remMatch[1].trim();
    const relative=request.match(/^in\s+(\d+)\s*(minutes?|mins?|hours?|hrs?|days?)\s+(?:to\s+)?(.+)$/i);
    if(/^in\s/i.test(request)&&!relative)return reply("സമയം വ്യക്തമാക്കൂ. ഉദാഹരണം: remind me in 10 minutes to call Amma.","Samayam vyakthamaakku: remind me in 10 minutes to call Amma.","Use: remind me in 10 minutes to call Amma. For a calendar date, use Manager.","REMINDER_HELP","q","thinking");
    const n=relative?Number(relative[1]):1,unit=relative?relative[2].toLowerCase():"hour";
    const minutes=n*(unit.startsWith("day")?1440:unit.startsWith("h")?60:1);
    if(!Number.isSafeInteger(minutes)||minutes<1||minutes>525600)return reply("1 മിനിറ്റ് മുതൽ 365 ദിവസം വരെ നൽകൂ.","1 minute muthal 365 days vare.","Choose a delay from 1 minute to 365 days.","REMINDER_HELP","q","thinking");
    const at = new Date(Date.now() + minutes*60000).toISOString();
    const reminder = { id: id(), title: (relative?relative[3]:request).trim().slice(0,500), at, done: false, createdAt: new Date().toISOString() };
    data.reminders.push(reminder);
    const when=new Date(at).toLocaleString("en-IN",{timeZone:process.env.TZ||"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
    return { ...reply(`ഓർമ്മിപ്പിക്കാം (${when}): ${reminder.title}`, `Ormippikkaam (${when}): ${reminder.title}`, `Reminder set for ${when}: ${reminder.title}`, "REMINDER", "wink"), reminder };
  }
  const memory = text.match(/^(?:(?:remember|ഓർമ്മയിൽ വെക്കൂ)\s+|note:\s*)([\s\S]+)$/i);
  if(memory){
    const note={id:id(),title:memory[1].slice(0,500),done:false,createdAt:new Date().toISOString()};
    data.notes.push(note);
    return {...reply("കുറിപ്പ് സൂക്ഷിച്ചു: "+note.title,"Note save cheythu: "+note.title,"Saved note: "+note.title,"MEMORY","happy"),note};
  }
  if(/^(?:recall|my notes|memory|കുറിപ്പുകൾ)$/i.test(t)){
    const titles=summary(data.notes.slice(-5))||"—";
    return reply("കുറിപ്പുകൾ: "+titles,"Notes: "+titles,"Recent notes: "+titles,"RECALL","front");
  }
  if (has(t, ["power up", "powerup", "പവർ", "monster"])) return reply("പവർ അപ്പ്! രാഘവൻ ഫുൾ ചാർജ്!", "Power up! Ragavan full charge!", "Power up! Ragavan fully charged!", "POWER", "monster", "excited");
  if (has(t, ["report", "റിപ്പോർട്ട്"])) return { reply: buildReport(data, L), intent: "REPORT", expression: "happy", mood: "happy" };
  if (/^(?:time|clock|samayam|what(?: is|'s) the time|what time is it|current time|tell me the time)$/.test(t)||has(t, ["സമയം", "മണി"])) return reply(`സമയം ഇപ്പോൾ ${timeStr(L)}.`, `Samayam ippol ${timeStr(L)}.`, `The time is ${timeStr(L)}.`, "TIME", "front");
  if (/^(?:date|today|innu|what(?: is|'s) (?:the date|today's date)|what day is it)$/.test(t)||has(t, ["ഇന്ന്", "തീയതി"])) {
    const d = new Date().toLocaleDateString(L === "en" ? "en-IN" : "ml-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: process.env.TZ || "Asia/Kolkata" });
    return reply(`ഇന്ന് ${d}.`, `Innu ${d}.`, `Today is ${d}.`, "DATE", "front");
  }
  if (/^(?:(?:my|list|show|pending) )?(?:task|tasks|todo|to do)$/.test(t)||has(t, ["ടാസ്ക്", "ചെയ്യാനുള്ള"])) {
    const p = data.tasks.filter(x => !x.done);
    if (!p.length) return reply("ടാസ്ക് ഒന്നും ബാക്കിയില്ല. ഫ്രീ ആണ്!", "Task onnum baakkiyilla. Free aanu!", "No pending tasks. You are free!", "TASKS", "star");
    return reply(`${p.length} ടാസ്ക് ബാക്കി: ${summary(p)}.`, `${p.length} task baakki: ${summary(p)}.`, `${p.length} pending: ${summary(p)}.`, "TASKS", "happy");
  }
  if (has(t, ["joke", "തമാശ", "thamasha", "funny"])) {
    const j = JOKES[L][Math.floor(Math.random() * JOKES[L].length)];
    return { reply: j, intent: "JOKE", expression: "star", mood: "excited" };
  }
  const device = t.match(/^(?:turn\s+)?(on|off)\s+(lights?|fan|music)$|^(lights?|fan|music)\s+(on|off)$/i);
  if (device) {
    const target=device[2]||device[3], on=(device[1]||device[4])==="on";
    const domain=target==="music"?"media_player":target==="fan"?"fan":"light";
    const service=domain==="media_player"?(on?"media_play":"media_pause"):(on?"turn_on":"turn_off");
    return {...reply("ഉപകരണ സേവനം അഭ്യർത്ഥിക്കുന്നു.", "Device service request.", "Requesting device service.", "DEVICE", "front"),ha:{domain,service}};
  }
  if (/^(?:light|lights|fan|music|ലൈറ്റ്|പാട്ട്)$/.test(t)) return reply("ഉപകരണവും on/off ഉം പറയൂ.", "Device and on/off parayoo.", "Use an explicit command: lights on, lights off, fan on, music off.", "DEVICE_HELP", "front");
  if (/^(?:who|who are you|what is your name|your name|aara)$/.test(t)||has(t, ["ആരാ", "പേര്"])) return reply("ഞാൻ രാഘവൻ, നിന്റെ മലയാളം വോയ്സ് മാനേജർ. രാകവൂ എന്ന് വിളിച്ചാൽ മതി!", "Njaan Ragavan, ninte Malayalam voice manager. Rakavooo ennu vilichaal mathi!", "I am Ragavan, your Malayalam voice manager. Just call Rakavooo!", "WHO", "wink");
  if (has(t, ["sleep", "ഉറക്കം", "urakkam", "good night", "ശുഭരാത്രി"])) return reply("ശുഭരാത്രി... ഞാൻ ഉറങ്ങട്ടെ.", "Shubharaathri... njaan urangatte.", "Good night... let me sleep.", "SLEEP", "sleep", "sleepy");
  if (/^(?:hello|hi|ഹായ്|hai|namaskaram|നമസ്കാരം|rakavooo|രാകവൂ)$/.test(t)) return reply("ഹായ്! ഞാൻ രാഘവൻ. എന്താ വേണ്ടത്?", "Hai! Njaan Ragavan. Entha vendathu?", "Hi! I am Ragavan. What do you need?", "HELLO", "happy");
  if (has(t, ["thank", "നന്ദി", "nandi"])) return reply("സന്തോഷം! വേറെ എന്തെങ്കിലും?", "Santhosham! Vere enthenkilum?", "My pleasure! Anything else?", "THANKS", "heart");
  return reply("അത് മനസ്സിലായില്ല. ടൈം, റിപ്പോർട്ട്, ടാസ്ക്, തമാശ എന്നൊക്കെ ചോദിക്കൂ.", "Athu manassilaayilla. Time, report, task, joke ennu chodikkku.", "I did not get that. Try time, report, tasks, or joke.", "UNKNOWN", "q", "thinking");
}
