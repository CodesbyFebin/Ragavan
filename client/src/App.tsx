import React, { useEffect, useMemo, useRef, useState } from "react";
import { Settings, Mic, Send, Zap, X, Clock, Newspaper, CheckSquare, Laugh, Lightbulb, Music, HelpCircle, Trash2, Plus, Volume2, Download, Copy } from "lucide-react";
import RagavanBlob from "./components/RagavanBlob";
import { api } from "./lib/api";
import { speak, stopSpeaking, getRecognition, hasMalayalamVoice, onVoicesChanged } from "./lib/voice";
import { Prefs, Msg, Item, EXPRESSIONS, ACCESSORIES, SPEAKERS, SPEAKER_LABELS, WAKE_VARIANTS } from "./types";

const DEFAULT_PREFS: Prefs = {
  lang: "ml", expression: "happy", accessory: "none", background: "white", bubble: true,
  engine: "auto", speaker: "shubh", hourly: true, mood: "happy",
  energy: 70, joy: 80, calm: 60, focus: 55, wakePhrase: "rakavooo",
  haLights: false, haFan: false, haMusic: false
};
const WELCOME = { ml: "ഹായ്! ഞാൻ രാഘവൻ. എന്താ വേണ്ടത്?", manglish: "Hai! Njaan Ragavan. Entha vendathu?", en: "Hi! I am Ragavan. What do you need?" };
const MOOD_ML: Record<string, string> = { happy: "സന്തോഷം", excited: "ഉത്സാഹം", calm: "ശാന്തം", sleepy: "ഉറക്കം", thinking: "ചിന്ത", sad: "സങ്കടം", angry: "ദേഷ്യം" };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export default function App() {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [tasks, setTasks] = useState<Item[]>([]);
  const [reminders, setReminders] = useState<Item[]>([]);
  const [events, setEvents] = useState<Item[]>([]);
  const [notes, setNotes] = useState<Item[]>([]);
  const [voiceLog, setVoiceLog] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<"Idle" | "Listening" | "Thinking" | "Speaking">("Idle");
  const [drawer, setDrawer] = useState(false);
  const [tab, setTab] = useState("voice");
  const [bubbleText, setBubbleText] = useState(WELCOME.ml);
  const [health, setHealth] = useState<any>(null);
  const [mlVoice, setMlVoice] = useState(() => hasMalayalamVoice());
  const [wakeOn, setWakeOn] = useState(false);
  const [toast, setToast] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const chatRef = useRef<HTMLDivElement>(null);
  const wakeRef = useRef<any>(null);
  const prefsRef = useRef(prefs); prefsRef.current = prefs;
  const healthRef = useRef(health); healthRef.current = health;

  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(""), 4500); };
  const updatePrefs = (patch: Partial<Prefs>) => {
    setPrefs(p => ({ ...p, ...patch }));
    api.savePrefs(patch).catch(() => {});
  };

  useEffect(() => {
    (async () => {
      try {
        const [h, p, msgs, t, r, e, n, log] = await Promise.all([
          api.health(), api.prefs(), api.list("messages"), api.list("tasks"),
          api.list("reminders"), api.list("events"), api.list("notes"), api.list("voiceLog")
        ]);
        setHealth(h); setPrefs({ ...DEFAULT_PREFS, ...p, background: "white" });
        setMessages(msgs.length ? msgs : [{ id: uid(), role: "ragavan", text: WELCOME[p.lang || "ml"], intent: "HELLO", at: new Date().toISOString() }]);
        setBubbleText(WELCOME[p.lang || "ml"]);
        setTasks(t); setReminders(r); setEvents(e); setNotes(n); setVoiceLog(log.slice(-30).reverse());
      } catch {
        setMessages([{ id: uid(), role: "ragavan", text: WELCOME.ml, intent: "HELLO", at: new Date().toISOString() }]);
        showToast("Server offline — start with npm run dev. Chat UI still works locally.");
      }
    })();
    const off = api.subscribe((event, data) => {
      const text = event === "reminder" ? `ഓർമ്മിപ്പിക്കൽ: ${data.title}` : data.text;
      pushRagavan(text, event.toUpperCase(), event === "reminder" ? "shock" : "happy");
      say(text);
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" }); }, [messages]);
  useEffect(() => onVoicesChanged(() => setMlVoice(hasMalayalamVoice())), []);

  const pushRagavan = (text: string, intent = "CHAT", expression?: string) => {
    setMessages(m => [...m, { id: uid(), role: "ragavan", text, intent, at: new Date().toISOString() }]);
    setBubbleText(text.length > 90 ? text.slice(0, 90).trim() + "…" : text);
    if (expression) setPrefs(p => ({ ...p, expression }));
  };

  const say = (text: string, mood = prefsRef.current.mood) => {
    const p = prefsRef.current;
    speak(text, {
      engine: p.engine, speaker: p.speaker, mood, lang: p.lang,
      sarvamConfigured: Boolean(healthRef.current?.sarvamConfigured),
      onStart: () => setStatus("Speaking"), onEnd: () => setStatus("Idle"),
      onError: (m) => showToast(m + " — browser voice fallback")
    });
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text) return;
    setInput("");
    setMessages(m => [...m, { id: uid(), role: "user", text, at: new Date().toISOString() }]);
    setStatus("Thinking"); setBubbleText("…");
    try {
      const out = await api.command(text, prefs.lang);
      updatePrefs({ expression: out.expression, mood: out.mood });
      pushRagavan(out.reply, out.intent, out.expression);
      if (out.task) setTasks(t => [...t, out.task]);
      if (out.reminder) setReminders(r => [...r, out.reminder]);
      say(out.reply, out.mood);
    } catch {
      const reply = prefs.lang === "en" ? "Server is offline. Run npm run dev." : "സെർവർ ഓഫ്‌ലൈൻ ആണ്. npm run dev ഓടിക്കൂ.";
      pushRagavan(reply, "ERROR", "q"); say(reply);
    } finally { setStatus(s => (s === "Thinking" ? "Idle" : s)); }
  };

  const powerUp = () => { updatePrefs({ expression: "monster", mood: "excited" }); send("power up"); };

  const listenOnce = () => {
    const r = getRecognition(prefs.lang);
    if (!r) return showToast("Speech recognition needs Chrome/Edge.");
    setStatus("Listening"); setBubbleText(prefs.lang === "ml" ? "കേൾക്കുന്നു…" : "Listening…");
    r.onresult = (e: any) => send(e.results[0][0].transcript);
    r.onend = () => setStatus("Idle");
    r.onerror = () => setStatus("Idle");
    r.start();
  };

  const toggleWake = () => {
    if (wakeOn) { wakeRef.current?.stop(); setWakeOn(false); setStatus("Idle"); return; }
    const r = getRecognition(prefs.lang);
    if (!r) return showToast("Wake word needs Chrome/Edge speech recognition.");
    r.continuous = true;
    r.onresult = (e: any) => {
      const heard = e.results[e.results.length - 1][0].transcript.trim();
      const low = heard.toLowerCase();
      const wake = [prefsRef.current.wakePhrase.toLowerCase(), ...WAKE_VARIANTS].find(w => low.includes(w));
      if (wake) {
        const rest = heard.slice(low.indexOf(wake) + wake.length).trim();
        if (rest.length > 2) send(rest);
        else { pushRagavan("എന്താ? പറയൂ!", "WAKE", "happy"); say("എന്താ? പറയൂ!"); }
      }
    };
    r.onend = () => { if (wakeRef.current === r) { try { r.start(); } catch { /* restart guard */ } } };
    wakeRef.current = r; r.start(); setWakeOn(true); setStatus("Listening");
    showToast(`Wake listening ON — say “${prefs.wakePhrase}”`);
  };

  const addItem = async (name: string, setter: any, extra: any = {}) => {
    if (!newTitle.trim()) return;
    const item = await api.create(name, { title: newTitle.trim(), done: false, ...extra }).catch(() => ({ id: uid(), title: newTitle.trim(), done: false, ...extra }));
    setter((x: Item[]) => [...x, item]); setNewTitle("");
  };
  const toggleItem = async (name: string, item: Item, setter: any) => {
    setter((x: Item[]) => x.map(i => i.id === item.id ? { ...i, done: !i.done } : i));
    api.patch(name, item.id, { done: !item.done }).catch(() => {});
  };
  const deleteItem = async (name: string, item: Item, setter: any) => {
    setter((x: Item[]) => x.filter(i => i.id !== item.id));
    api.remove(name, item.id).catch(() => {});
  };

  const exportSVG = () => {
    const svg = document.getElementById("ragavan-svg")?.cloneNode(true) as SVGSVGElement;
    if (!svg) return;
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    if (prefs.background === "white") {
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("width", "400"); rect.setAttribute("height", "400"); rect.setAttribute("fill", "#FFFFFF");
      svg.insertBefore(rect, svg.firstChild);
    }
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `ragavan-${prefs.expression}.svg`; a.click();
  };

  const haYAML = useMemo(() => `automation:
  - alias: "Ragavan hourly report"
    trigger: { platform: time_pattern, minutes: "0" }
    action:
      - service: rest_command.ragavan_report
rest_command:
  ragavan_report:
    url: "http://YOUR-PC-IP:8787/api/report/now"
    method: POST`, []);

  const chips = [
    { label: "Time", icon: <Clock size={15} />, cmd: "time" },
    { label: "Report", icon: <Newspaper size={15} />, cmd: "report" },
    { label: "Tasks", icon: <CheckSquare size={15} />, cmd: "tasks" },
    { label: "Joke", icon: <Laugh size={15} />, cmd: "joke" },
    { label: "Lights", icon: <Lightbulb size={15} />, cmd: "lights" },
    { label: "Music", icon: <Music size={15} />, cmd: "music" },
    { label: "Power Up", icon: <Zap size={15} />, cmd: "power up" },
    { label: "Who?", icon: <HelpCircle size={15} />, cmd: "who are you" }
  ];

  const listBlock = (title: string, name: string, items: Item[], setter: any, extra: any = {}) => (
    <section className="block">
      <h4>{title}</h4>
      {items.map(i => (
        <div key={i.id} className="row">
          <label><input type="checkbox" checked={Boolean(i.done)} onChange={() => toggleItem(name, i, setter)} />
            <span className={i.done ? "done" : ""}>{i.title}{i.at ? ` · ${new Date(i.at).toLocaleString()}` : ""}</span></label>
          <button className="iconBtn" onClick={() => deleteItem(name, i, setter)}><Trash2 size={15} /></button>
        </div>
      ))}
      {!items.length && <p className="muted">Empty</p>}
      <div className="row">
        <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder={`Add ${title.toLowerCase()}…`}
          onKeyDown={e => e.key === "Enter" && addItem(name, setter, extra)} />
        <button className="btn" onClick={() => addItem(name, setter, extra)}><Plus size={15} /> Add</button>
      </div>
    </section>
  );

  return (
    <div className="app">
      <header>
        <div className="logo">Ragavan<span className="dot">.</span> <span className="ml">രാഘവൻ</span></div>
        <div className="headRight">
          <span className={`status ${status.toLowerCase()}`}>✦ {status}</span>
          <button className="gear" onClick={() => setDrawer(true)} aria-label="Settings"><Settings size={20} /></button>
        </div>
      </header>

      <main>
        <section className="stage" onClick={() => { setPrefs(p => ({ ...p, expression: "happy" })); }}>
          {prefs.bubble && <div className="bubble" key={bubbleText}>{bubbleText}</div>}
          <RagavanBlob expression={prefs.expression} accessory={prefs.accessory} speaking={status === "Speaking"} />
          <div className="moodLabel"><strong>{prefs.mood[0].toUpperCase() + prefs.mood.slice(1)}</strong>
            <span>{MOOD_ML[prefs.mood] || ""} · {prefs.mood}</span></div>
          <button className="power" onClick={e => { e.stopPropagation(); powerUp(); }}><Zap size={16} /> Power Up</button>
        </section>

        <section className="chat" ref={chatRef}>
          {messages.map(m => (
            <div key={m.id} className={`msg ${m.role}`}>
              {m.role === "ragavan" && <div className="avatar">രാ</div>}
              <div className="msgBody">
                <p>{m.text}</p>
                <small>{new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  {m.intent && <span className="intent">{m.intent}</span>}</small>
              </div>
            </div>
          ))}
        </section>

        <div className="chips">
          {chips.map(c => <button key={c.label} className="chip" onClick={() => send(c.cmd)}>{c.icon} {c.label}</button>)}
        </div>

        <form className="composer" onSubmit={e => { e.preventDefault(); send(); }}>
          <button type="button" className={`mic ${status === "Listening" ? "live" : ""}`} onClick={listenOnce} aria-label="Speak"><Mic size={20} /></button>
          <input value={input} onChange={e => setInput(e.target.value)} placeholder="Type a message… / സമയം എത്രയാ" />
          <button className="send" aria-label="Send"><Send size={19} /></button>
        </form>
      </main>

      {toast && <div className="toast">{toast}</div>}

      {drawer && (
        <div className="overlay" onClick={() => setDrawer(false)}>
          <aside className="drawer" onClick={e => e.stopPropagation()}>
            <div className="drawerHead"><strong>Settings</strong>
              <button className="iconBtn" onClick={() => setDrawer(false)}><X size={20} /></button></div>
            <nav className="tabs">
              {["voice", "look", "manager", "engine", "home", "export"].map(t =>
                <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>)}
            </nav>

            {tab === "voice" && <>
              <section className="block">
                <h4>മലയാളം ശബ്ദം · Malayalam voice</h4>
                <label>Engine
                  <select value={prefs.engine} onChange={e => updatePrefs({ engine: e.target.value as Prefs["engine"] })}>
                    <option value="auto">Auto (Sarvam if key on server)</option>
                    <option value="sarvam">Sarvam Bulbul</option>
                    <option value="browser">Browser voice</option>
                  </select></label>
                <label>Speaker
                  <select value={prefs.speaker} onChange={e => updatePrefs({ speaker: e.target.value })}>
                    {SPEAKERS.map(s => <option key={s} value={s}>{SPEAKER_LABELS[s] || s}</option>)}
                  </select></label>
                <p className="muted">{health?.sarvamConfigured
                  ? "Sarvam key found on server ✓ (SARVAM_API_KEY in .env)"
                  : "No Sarvam key on server. Add SARVAM_API_KEY to .env (dashboard.sarvam.ai), restart server."}</p>
                {!mlVoice && <p className="warn">No Malayalam browser voice on this device. Use Sarvam, or open in Edge (Swara voice).</p>}
                <div className="row">
                  <button className="btn" onClick={() => { updatePrefs({ lang: "ml" }); say("ഹായ്, ഞാൻ രാഘവൻ. മലയാളം ശബ്ദം ടെസ്റ്റ് ചെയ്യുന്നു."); }}>
                    <Volume2 size={15} /> Test Malayalam voice</button>
                  <button className="btn ghost" onClick={() => { stopSpeaking(); setStatus("Idle"); }}>Stop</button>
                </div>
              </section>
              <section className="block">
                <h4>Wake word · Rakavooo</h4>
                <label>Wake phrase<input value={prefs.wakePhrase} onChange={e => updatePrefs({ wakePhrase: e.target.value })} /></label>
                <button className="btn" onClick={toggleWake}>{wakeOn ? "Stop listening" : "Start Rakavooo listening"}</button>
                <label className="check"><input type="checkbox" checked={prefs.hourly}
                  onChange={e => updatePrefs({ hourly: e.target.checked })} /> Hourly spoken report (server scheduler)</label>
                <button className="btn ghost" onClick={() => api.reportNow().catch(() => send("report"))}>Report now</button>
              </section>
              <section className="block">
                <h4>Voice log</h4>
                {voiceLog.map((v: any) => <p key={v.id} className="muted">{v.heard} → {v.intent}</p>)}
                <button className="btn ghost" onClick={() => { api.clear("voiceLog"); setVoiceLog([]); }}>Clear log</button>
              </section>
            </>}

            {tab === "look" && <>
              <section className="block"><h4>Expressions</h4>
                <div className="grid">{EXPRESSIONS.map(x =>
                  <button key={x} className={prefs.expression === x ? "sel" : ""} onClick={() => updatePrefs({ expression: x })}>{x}</button>)}</div>
              </section>
              <section className="block"><h4>Accessories</h4>
                <div className="grid">{ACCESSORIES.map(x =>
                  <button key={x} className={prefs.accessory === x ? "sel" : ""} onClick={() => updatePrefs({ accessory: x })}>{x}</button>)}</div>
              </section>
              <section className="block"><h4>Language · Background</h4>
                <div className="grid">{(["ml", "manglish", "en"] as const).map(l =>
                  <button key={l} className={prefs.lang === l ? "sel" : ""} onClick={() => { updatePrefs({ lang: l }); setBubbleText(WELCOME[l]); }}>
                    {l === "ml" ? "മലയാളം" : l}</button>)}</div>
                <div className="grid">{["white", "transparent", "black", "green"].map(b =>
                  <button key={b} className={prefs.background === b ? "sel" : ""} onClick={() => updatePrefs({ background: b })}>{b}</button>)}</div>
                <label className="check"><input type="checkbox" checked={prefs.bubble}
                  onChange={e => updatePrefs({ bubble: e.target.checked })} /> Speech bubble on top of head</label>
              </section>
            </>}

            {tab === "manager" && <>
              {listBlock("Tasks", "tasks", tasks, setTasks)}
              {listBlock("Reminders", "reminders", reminders, setReminders, { at: new Date(Date.now() + 3600e3).toISOString() })}
              {listBlock("Events", "events", events, setEvents, { at: new Date().toISOString() })}
              {listBlock("Notes", "notes", notes, setNotes)}
            </>}

            {tab === "engine" && <section className="block"><h4>Mood engine</h4>
              {(["energy", "joy", "calm", "focus"] as const).map(k => (
                <label key={k}>{k}: {prefs[k]}
                  <input type="range" min={0} max={100} value={prefs[k]}
                    onChange={e => updatePrefs({ [k]: Number(e.target.value) } as Partial<Prefs>)} /></label>
              ))}
              <button className="btn" onClick={() => {
                const mood = prefs.energy > 75 && prefs.joy > 70 ? "excited" : prefs.energy < 35 ? "sleepy" : prefs.calm > 75 ? "calm" : prefs.joy < 35 ? "sad" : "happy";
                const expr = mood === "excited" ? "star" : mood === "sleepy" ? "sleep" : mood === "sad" ? "sad" : "happy";
                updatePrefs({ mood, expression: expr });
                api.create("moodHistory", { mood, at: new Date().toISOString() }).catch(() => {});
                pushRagavan(WELCOME[prefs.lang], "MOOD", expr);
              }}>Apply mood</button>
            </section>}

            {tab === "home" && <section className="block"><h4>Home Assistant</h4>
              <p className="muted">{health?.haConfigured ? "HA configured on server ✓" : "Set HA_URL + HA_TOKEN in .env to control real devices. Simulator below still works."}</p>
              {(["haLights", "haFan", "haMusic"] as const).map(k => (
                <label key={k} className="check"><input type="checkbox" checked={prefs[k]}
                  onChange={e => {
                    updatePrefs({ [k]: e.target.checked } as Partial<Prefs>);
                    const domain = k === "haLights" ? "light" : k === "haFan" ? "fan" : "media_player";
                    api.ha(domain, e.target.checked ? "turn_on" : "turn_off").catch(() => {});
                  }} /> {k.replace("ha", "")}</label>
              ))}
              <pre>{haYAML}</pre>
              <button className="btn ghost" onClick={() => navigator.clipboard.writeText(haYAML)}><Copy size={15} /> Copy YAML</button>
            </section>}

            {tab === "export" && <section className="block"><h4>Export character</h4>
              <p className="muted">Character-only SVG. White background by default; choose Transparent in Look tab for alpha.</p>
              <button className="btn" onClick={exportSVG}><Download size={15} /> Download SVG ({prefs.expression})</button>
            </section>}
          </aside>
        </div>
      )}
    </div>
  );
}
