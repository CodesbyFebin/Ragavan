const BASE = import.meta.env.VITE_API_URL || "";
async function req(path: string, opts: RequestInit = {}) {
  const res = await fetch(BASE + path, { headers: { "Content-Type": "application/json" }, ...opts });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  return res.json();
}
export const api = {
  health: () => req("/api/health"),
  prefs: () => req("/api/prefs"),
  savePrefs: (p: any) => req("/api/prefs", { method: "PUT", body: JSON.stringify(p) }),
  list: (name: string) => req(`/api/${name}`),
  create: (name: string, body: any) => req(`/api/${name}`, { method: "POST", body: JSON.stringify(body) }),
  patch: (name: string, id: string, body: any) => req(`/api/${name}/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (name: string, id: string) => req(`/api/${name}/${id}`, { method: "DELETE" }),
  clear: (name: string) => req(`/api/${name}`, { method: "DELETE" }),
  command: (text: string, lang: string) => req("/api/command", { method: "POST", body: JSON.stringify({ text, lang }) }),
  reportNow: () => req("/api/report/now", { method: "POST", body: "{}" }),
  ha: (domain: string, service: string, data = {}) =>
    req("/api/ha/call-service", { method: "POST", body: JSON.stringify({ domain, service, data }) }),
  async sarvamAudio(text: string, speaker: string, mood: string, lang = "ml-IN"): Promise<Blob> {
    const res = await fetch(BASE + "/api/tts/sarvam", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, speaker, mood, lang })
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Sarvam ${res.status}`);
    return res.blob();
  },
  subscribe(onEvent: (event: string, data: any) => void) {
    const es = new EventSource(BASE + "/api/events/stream");
    for (const ev of ["report", "reminder"]) es.addEventListener(ev, (e: any) => onEvent(ev, JSON.parse(e.data)));
    return () => es.close();
  }
};
