// In-browser language model (WebLLM).
//
// The runtime is WebAssembly, but the model maths runs as WebGPU kernels, so a
// WebGPU-capable browser is required (Chrome/Edge 113+, Safari 26+, Firefox with
// WebGPU enabled). There is no CPU-only fallback inside WebLLM: without a GPU
// adapter it cannot start at all, and this module reports that plainly instead of
// pretending the feature works.

export type LlmProgress = { text: string; progress: number };
export type LlmStatus = "idle" | "loading" | "ready" | "error";

export const LLM_MODELS = [
  { id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 0.5B · about 0.4 GB", note: "smallest" },
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", label: "Llama 3.2 1B · about 0.7 GB", note: "fastest" },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 1.5B · about 1.0 GB", note: "balanced" },
  { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", label: "Llama 3.2 3B · about 1.9 GB", note: "best quality" },
] as const;

export const DEFAULT_LLM_MODEL = LLM_MODELS[0].id;

let engine: any = null;
let engineModel = "";
let pending: Promise<any> | null = null;
let lifecycle=0;
/** True only when the browser exposes a usable WebGPU adapter. */
export async function hasWebGPU(): Promise<boolean> {
  const gpu = (navigator as any).gpu;
  if (!gpu) return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

export const loadedModel = () => engineModel;
export const isLoaded = () => Boolean(engine);

/** Loads (and caches) a model in this tab. Re-loading the same model is a no-op. */
export async function loadLlm(model: string, onProgress?: (p: LlmProgress) => void): Promise<void> {
  if (!LLM_MODELS.some(m=>m.id===model)) throw new Error("Unknown model");
  if (engine && engineModel === model) return;
  if (pending) throw new Error("A model load is already in progress");
  unloadLlm();
  const epoch=lifecycle;
  // Reserve the load before the first await: concurrent clicks cannot
  // allocate multiple WebGPU engines or publish an engine after logout.
  const load=(async()=>{
    if (!(await hasWebGPU())) throw new Error("This browser has no WebGPU, so WebLLM cannot run.");
    const webllm=await import("@mlc-ai/web-llm");
    if(epoch!==lifecycle)throw new Error("Model load cancelled");
    const created=await webllm.CreateMLCEngine(model,{
      initProgressCallback:r=>{if(epoch===lifecycle)onProgress?.({text:r.text||"Loading model…",progress:r.progress||0})}
    });
    if(epoch!==lifecycle){await created.unload();throw new Error("Model load cancelled")}
    engine=created;engineModel=model;
  })();
  pending=load;
  try{await load}finally{if(pending===load)pending=null}
}

export function unloadLlm(): void {
  lifecycle++;
  const old=engine;engine=null;engineModel="";
  try{void Promise.resolve(old?.unload?.()).catch(()=>{})}catch{/* already gone */}
}

const SYSTEM = (lang: string, mood: string) =>
  "You are Ragavan, a warm Malayalam-first personal assistant. Reply in " +
  (lang === "ml" ? "Malayalam." : lang === "manglish" ? "Romanized Malayalam (Latin letters)." : "English.") +
  " Current mood: " + mood + ". Keep it to 1-3 short sentences. You cannot control devices, set timers or save data: " +
  "say so if asked and name the command that does it (time, report, add task, light on, joke).";

/** One non-streaming reply from the loaded model. */
export async function browserChat(
  text: string,
  lang: string,
  mood: string,
  signal?: AbortSignal
): Promise<string> {
  const current=engine;if (!current) throw new Error("The local model is not loaded yet — open Settings → engine and press Load model.");
  if (signal?.aborted) throw new Error("Cancelled");
  const interrupt = () => {
    try {
      current?.interruptGenerate?.();
    } catch {
      /* engine already idle */
    }
  };
  signal?.addEventListener("abort", interrupt, { once: true });
  try {
    const res = await current.chat.completions.create({
      messages: [
        { role: "system", content: SYSTEM(lang, mood) },
        { role: "user", content: text },
      ],
      temperature: 0.7,
      max_tokens: 220,
      stream: false,
    });
    if (signal?.aborted) throw new Error("Cancelled");
    const out = res?.choices?.[0]?.message?.content;
    if (typeof out !== "string" || !out.trim()) throw new Error("The local model returned no text");
    return out.trim().slice(0, 2000);
  } finally {
    signal?.removeEventListener("abort", interrupt);
  }
}
