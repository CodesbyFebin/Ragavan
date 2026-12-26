// In-browser language model.
//
// Two backends, chosen at load time:
//   webgpu  WebLLM (@mlc-ai/web-llm) — fastest, needs a WebGPU adapter.
//   wasm    transformers.js (@huggingface/transformers) on the CPU through
//           WebAssembly with 4-bit ONNX weights — works without a GPU, slower.
//
// Both run locally: the prompt leaves the tab only as a model download from
// huggingface.co, never as a request to a provider.

export type LlmProgress = { text: string; progress: number };
export type LlmStatus = "idle" | "loading" | "ready" | "error";
export type LlmBackend = "webgpu" | "wasm";

export const LLM_MODELS = [
  { id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 0.5B · about 0.4 GB", note: "smallest" },
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", label: "Llama 3.2 1B · about 0.7 GB", note: "fastest" },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 1.5B · about 1.0 GB", note: "balanced" },
  { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", label: "Llama 3.2 3B · about 1.9 GB", note: "best quality" },
] as const;

export const DEFAULT_LLM_MODEL = LLM_MODELS[0].id;

/** The ONNX (transformers.js) twin of each WebLLM model, used on the CPU path. */
export const WASM_MODELS: Record<string, string> = {
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC": "onnx-community/Qwen2.5-0.5B-Instruct",
  "Llama-3.2-1B-Instruct-q4f16_1-MLC": "onnx-community/Llama-3.2-1B-Instruct",
  "Qwen2.5-1.5B-Instruct-q4f16_1-MLC": "onnx-community/Qwen2.5-1.5B-Instruct",
  "Llama-3.2-3B-Instruct-q4f16_1-MLC": "onnx-community/Llama-3.2-3B-Instruct",
};

let engine: any = null;
let wasmEngine: any = null;
let engineModel = "";
let engineBackend: LlmBackend | null = null;
let pending: Promise<any> | null = null;
let lifecycle = 0;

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

/**
 * Which backend this browser can use: WebGPU when an adapter exists, otherwise
 * CPU/WebAssembly (transformers.js), or null when neither is available.
 */
export async function availableBackend(): Promise<LlmBackend | null> {
  if (await hasWebGPU()) return "webgpu";
  if (typeof WebAssembly === "object" && typeof fetch === "function" && typeof navigator !== "undefined") return "wasm";
  return null;
}

export const loadedModel = () => engineModel;
export const loadedBackend = () => engineBackend;
export const isLoaded = () => Boolean(engine || wasmEngine);

/** Loads (and caches) a model in this tab. Re-loading the same model is a no-op. */
export async function loadLlm(model: string, onProgress?: (p: LlmProgress) => void): Promise<void> {
  if (!LLM_MODELS.some((m) => m.id === model)) throw new Error("Unknown model");
  if ((engine || wasmEngine) && engineModel === model) return;
  if (pending) throw new Error("A model load is already in progress");
  unloadLlm();
  const epoch = lifecycle;
  // Reserve the load before the first await: concurrent clicks cannot
  // allocate two engines or publish an engine after logout.
  const load = (async () => {
    const chosen = await availableBackend();
    if (!chosen) throw new Error("This browser offers neither WebGPU nor WebAssembly, so the local model cannot run.");

    if (chosen === "webgpu") {
      const webllm = await import("@mlc-ai/web-llm");
      if (epoch !== lifecycle) throw new Error("Model load cancelled");
      const created = await webllm.CreateMLCEngine(model, {
        initProgressCallback: (r) => {
          if (epoch === lifecycle) onProgress?.({ text: r.text || "Loading model…", progress: r.progress || 0 });
        },
      });
      if (epoch !== lifecycle) { await created.unload(); throw new Error("Model load cancelled"); }
      engine = created; engineModel = model; engineBackend = "webgpu";
      return;
    }

    // CPU / WebAssembly fallback: transformers.js with 4-bit ONNX weights.
    const { pipeline, env } = await import("@huggingface/transformers");
    if (epoch !== lifecycle) throw new Error("Model load cancelled");
    env.allowLocalModels = false;
    const generator = await pipeline("text-generation", WASM_MODELS[model], {
      dtype: "q4",
      device: "wasm",
      progress_callback: (p: any) => {
        if (epoch !== lifecycle || !p) return;
        if (typeof p.progress === "number") {
          const text = p.status === "progress" ? `Downloading ${p.file || "model"}…` : p.status || "Loading model…";
          onProgress?.({ text, progress: Math.max(0, Math.min(1, p.progress / 100)) });
        }
      },
    });
    if (epoch !== lifecycle) { try { await generator.dispose?.(); } catch { /* already gone */ } throw new Error("Model load cancelled"); }
    wasmEngine = generator; engineModel = model; engineBackend = "wasm";
  })();
  pending = load;
  try { await load; } finally { if (pending === load) pending = null; }
}

export function unloadLlm(): void {
  lifecycle++;
  const old = engine, oldWasm = wasmEngine;
  engine = null; wasmEngine = null; engineModel = ""; engineBackend = null;
  try { void Promise.resolve(old?.unload?.()).catch(() => {}); } catch { /* already gone */ }
  try { void Promise.resolve(oldWasm?.dispose?.()).catch(() => {}); } catch { /* already gone */ }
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
  const current = engine, local = wasmEngine;
  if (!current && !local) throw new Error("The local model is not loaded yet — open Settings → engine and press Load model.");
  if (signal?.aborted) throw new Error("Cancelled");
  const messages = [
    { role: "system", content: SYSTEM(lang, mood) },
    { role: "user", content: text },
  ];

  if (!current) {
    // CPU/WebAssembly path: transformers.js applies the model's chat template.
    const out = await local(messages, { max_new_tokens: 220, temperature: 0.7, do_sample: true, return_full_text: false });
    if (signal?.aborted) throw new Error("Cancelled");
    const generated = out?.[0]?.generated_text;
    const reply = Array.isArray(generated) ? generated[generated.length - 1]?.content : generated;
    if (typeof reply !== "string" || !reply.trim()) throw new Error("The local model returned no text");
    return reply.trim().slice(0, 2000);
  }

  const interrupt = () => {
    try { current?.interruptGenerate?.(); } catch { /* engine already idle */ }
  };
  signal?.addEventListener("abort", interrupt, { once: true });
  try {
    const res = await current.chat.completions.create({
      messages,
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
