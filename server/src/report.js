export function timeStr(lang, d = new Date()) {
  return d.toLocaleTimeString(lang === "en" ? "en-IN" : "ml-IN", { hour: "numeric", minute: "2-digit", timeZone: process.env.TZ || "Asia/Kolkata" });
}
export function buildReport(data, lang = "ml") {
  const now = new Date();
  const pending = data.tasks.filter(t => !t.done);
  const day = d => new Intl.DateTimeFormat("en-CA",{timeZone:process.env.TZ||"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
  const today = day(now);
  const rems = data.reminders.filter(r => !r.done && !r.fired && Number.isFinite(Date.parse(r.at)) && day(new Date(r.at)) === today);
  const evs = data.events.filter(e => !e.done && Number.isFinite(Date.parse(e.at)) && day(new Date(e.at)) === today);
  if (lang === "en") {
    return `Report. Time is ${timeStr(lang, now)}. ${pending.length} pending task${pending.length === 1 ? "" : "s"}` +
      (pending.length ? `: ${pending.slice(0, 3).map(t => t.title.slice(0,160)).join(", ")}.` : ".") +
      ` ${rems.length} reminder${rems.length === 1 ? "" : "s"} and ${evs.length} event${evs.length === 1 ? "" : "s"} today.`;
  }
  if (lang === "manglish") {
    return `Report. Samayam ippol ${timeStr(lang, now)}. ${pending.length} task baakki undu` +
      (pending.length ? `: ${pending.slice(0, 3).map(t => t.title.slice(0,160)).join(", ")}.` : ".") +
      ` Innu ${rems.length} reminder-um ${evs.length} event-um undu.`;
  }
  return `റിപ്പോർട്ട്. സമയം ഇപ്പോൾ ${timeStr(lang, now)}. ${pending.length} ടാസ്ക് ബാക്കിയുണ്ട്` +
    (pending.length ? `: ${pending.slice(0, 3).map(t => t.title.slice(0,160)).join(", ")}.` : ".") +
    ` ഇന്ന് ${rems.length} റിമൈൻഡറും ${evs.length} ഇവന്റും ഉണ്ട്.`;
}
