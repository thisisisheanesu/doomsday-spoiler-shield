// Smart filter worker: loads onnxruntime-web (WASM, one thread), one student model, its tokeniser
// and the entity mask set, then scores posts. Everything is fetched from this site; nothing else.
import type * as Ort from "onnxruntime-web"
import { feeds, makeEncoder, makeMasker, type Span, type Tokeniser } from "../../../../clf/core.mjs"

export type LoadMsg = { type: "load"; key: string; runtimeJs: string; runtimeWasm: string; model: string; tokeniser: { kind: "pieces" | "wordpiece"; url: string }; mask: string }
export type ScoreMsg = { type: "score"; req: number; key: string; texts: string[] }
export type OutMsg =
  | { type: "progress"; key: string; loaded: number }
  | { type: "ready"; key: string; ms: number }
  | { type: "error"; key: string; req?: number; message: string }
  | { type: "scores"; req: number; key: string; scores: number[]; ms: number[]; tokens: number[] }

const post = (m: OutMsg) => (self as unknown as Worker).postMessage(m)

let loaded = 0
async function fetchBytes(url: string, key: string): Promise<ArrayBuffer> {
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status} for ${url.split("/").pop()}`)
  const reader = r.body.getReader()
  const parts: Uint8Array[] = []
  let n = 0
  let last = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    n += value.length
    loaded += value.length
    if (loaded - last > 256 * 1024) {
      last = loaded
      post({ type: "progress", key, loaded })
    }
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out.buffer
}

const json = async (url: string, key: string) => JSON.parse(new TextDecoder().decode(await fetchBytes(url, key)))

// onnxruntime-web is a static file in clf/ (see clf_assets.py), imported at run time
let ort: typeof Ort
let runtime: Promise<void> | null = null
let mask: Promise<(text: string) => Span[]> | null = null
let current: { key: string; session: Ort.InferenceSession; encode: (text: string, spans: Span[]) => number[] } | null = null
// Loads and scoring requests run one at a time, in the order they arrive.
let chain: Promise<void> = Promise.resolve()

async function load(m: LoadMsg) {
  const t0 = performance.now()
  loaded = 0
  if (!runtime) {
    runtime = (async () => {
      ort = (await import(/* @vite-ignore */ m.runtimeJs)) as typeof Ort
      ort.env.wasm.numThreads = 1
      ort.env.wasm.proxy = false
      ort.env.wasm.wasmBinary = new Uint8Array(await fetchBytes(m.runtimeWasm, m.key))
    })()
    runtime.catch(() => (runtime = null))
  }
  if (!mask) {
    mask = json(m.mask, m.key).then((doc) => makeMasker(doc.keywords))
    mask.catch(() => (mask = null))
  }
  const [, , tokVocab, modelBytes] = await Promise.all([runtime, mask, json(m.tokeniser.url, m.key), fetchBytes(m.model, m.key)])
  const session = await ort.InferenceSession.create(new Uint8Array(modelBytes), { executionProviders: ["wasm"], graphOptimizationLevel: "all" })
  const prev = current
  current = { key: m.key, session, encode: makeEncoder({ kind: m.tokeniser.kind, vocab: tokVocab } as Tokeniser) }
  if (prev) await prev.session.release()
  post({ type: "progress", key: m.key, loaded })
  post({ type: "ready", key: m.key, ms: performance.now() - t0 })
}

async function score(m: ScoreMsg) {
  if (!current || current.key !== m.key || !mask) throw new Error("The model is not loaded.")
  const masker = await mask
  const scores: number[] = []
  const ms: number[] = []
  const tokens: number[] = []
  for (const text of m.texts) {
    const t = performance.now()
    const ids = current.encode(text, masker(text))
    const out = await current.session.run(feeds(ort, ids) as Record<string, Ort.Tensor>)
    scores.push(Number((out.logits.data as Float32Array)[0]))
    ms.push(performance.now() - t)
    tokens.push(ids.length)
  }
  post({ type: "scores", req: m.req, key: m.key, scores, ms, tokens })
}

self.onmessage = (e: MessageEvent<LoadMsg | ScoreMsg>) => {
  const m = e.data
  const req = m.type === "score" ? m.req : undefined
  chain = chain
    .then(() => (m.type === "load" ? load(m) : score(m)))
    .catch((err) => post({ type: "error", key: m.key, req, message: String(err?.message || err) }))
}
