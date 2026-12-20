import { api } from "./api";

// Rank browser voices: Malayalam first, natural/neural preferred, then en-IN.
export function rankVoices(): SpeechSynthesisVoice[] {
  const vs = window.speechSynthesis?.getVoices() || [];
  const score = (v: SpeechSynthesisVoice) => {
    let s = 0; const n = v.name.toLowerCase(); const l = v.lang.toLowerCase();
    if (l.startsWith("ml")) s += 100;
    if (n.includes("malayalam") || n.includes("swara")) s += 60;
    if (n.includes("natural") || n.includes("neural")) s += 30;
    if (l === "en-in") s += 10;
    return s;
  };
  return [...vs].sort((a, b) => score(b) - score(a));
}
export const hasMalayalamVoice = () =>
  rankVoices().some(v => v.lang.toLowerCase().startsWith("ml") || /malayalam|swara/i.test(v.name));

// Chrome/Edge fill getVoices() asynchronously, so the UI must re-check on this event.
export function onVoicesChanged(cb: () => void): () => void {
  const s = window.speechSynthesis;
  if (!s) return () => {};
  s.addEventListener?.("voiceschanged", cb);
  return () => s.removeEventListener?.("voiceschanged", cb);
}

const cache = new Map<string, string>(); // text|speaker|mood|lang -> object URL
let currentAudio: HTMLAudioElement | null = null;
let runId = 0;                            // bumped by speak()/stopSpeaking() to kill stale runs
let releasePlayback: (() => void) | null = null;

export function stopSpeaking() {
  runId++;
  window.speechSynthesis?.cancel();
  if (currentAudio) { try { currentAudio.pause(); } catch { /* already gone */ } currentAudio = null; }
  releasePlayback?.(); releasePlayback = null;
}

function playUrl(url: string) {
  return new Promise<void>((resolve, reject) => {
    const audio = new Audio(url);
    currentAudio = audio;
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true; releasePlayback = null;
      err ? reject(err) : resolve();
    };
    releasePlayback = () => finish();          // Stop resolves the wait instead of hanging it
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error("audio playback failed"));
    audio.play().catch(err => finish(err));
  });
}

export async function speak(text: string, opts: {
  engine: string; speaker: string; mood: string; lang: string; sarvamConfigured: boolean;
  onStart?: () => void; onEnd?: () => void; onError?: (msg: string) => void;
}) {
  stopSpeaking();
  const run = runId;                                  // this run's token; Stop/next speak invalidates it
  const sentences = text.match(/[^.!?।]+[.!?।]?/g)?.map(s => s.trim()).filter(Boolean) || [text];
  const useSarvam = opts.engine === "sarvam" || (opts.engine === "auto" && opts.sarvamConfigured && opts.lang === "ml");
  opts.onStart?.();
  try {
    if (useSarvam) {
      const lang = opts.lang === "ml" ? "ml-IN" : "en-IN";   // English/Manglish must not be read as Malayalam
      for (const s of sentences) {
        if (run !== runId) return;
        const key = `${s}|${opts.speaker}|${opts.mood}|${lang}`;
        if (!cache.has(key)) cache.set(key, URL.createObjectURL(await api.sarvamAudio(s, opts.speaker, opts.mood, lang)));
        if (run !== runId) return;
        await playUrl(cache.get(key)!);
      }
    } else {
      await speakBrowser(sentences.join(" "), opts.lang);
    }
  } catch (e: any) {
    if (run !== runId) return;                        // a Stop caused this — stay quiet
    opts.onError?.(e.message || String(e));           // real status, e.g. Sarvam 403
    try { await speakBrowser(sentences.join(" "), opts.lang); } catch { /* never silent-crash */ }
  } finally { if (run === runId) opts.onEnd?.(); }
}

function speakBrowser(text: string, lang: string) {
  return new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const voices = rankVoices();
    const v = lang === "ml" ? voices[0] : voices.find(x => x.lang.toLowerCase().startsWith("en")) || voices[0];
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang === "ml" ? "ml-IN" : "en-IN";
    u.rate = 0.98; u.onend = () => resolve(); u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

export function getRecognition(lang: string): any | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return null;
  const r = new SR();
  r.lang = lang === "ml" ? "ml-IN" : "en-IN";
  r.interimResults = false; r.maxAlternatives = 3;
  return r;
}
