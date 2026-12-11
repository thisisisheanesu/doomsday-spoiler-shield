// Main-thread side of the smart filter: starts the worker on first use, loads one model at a time
// and caches scores per model and post text. Nothing is fetched until the filter is switched on.
import manifest from "./models.json"
import type { LoadMsg, OutMsg, ScoreMsg } from "./worker"

export type SmartKey = "lite" | "standard"
export type FilterMode = "list" | "smart" | "both"
export type Sensitivity = "careful" | "balanced"
export type ModelInfo = (typeof manifest.models)[SmartKey]
export type LoadState = { key: SmartKey; phase: "loading" | "ready" | "error"; loaded: number; total: number; message?: string }

export const MODELS = manifest.models as Record<SmartKey, ModelInfo>

export const FILTERS = [
  { value: "list", label: "Word list", help: "Hides posts with a ranked spoiler word. Instant." },
  { value: "smart", label: "Smart model", help: "A small model reads each post, on this device." },
  { value: "both", label: "Both", help: "Hides a post when either one catches it." },
] as const

export const SENSITIVITY = [
  { value: "careful", label: "Careful", help: "Hides about 1 in 100 ordinary posts by mistake" },
  { value: "balanced", label: "Balanced", help: "Catches more; hides about 1 in 20 ordinary posts by mistake" },
] as const

/** What choosing this model downloads now (the runtime only once). */
export const downloadBytes = (key: SmartKey) => MODELS[key].model_bytes + MODELS[key].tokeniser.bytes + (runtimeLoaded ? 0 : manifest.runtime_bytes)

export const threshold = (key: SmartKey, s: Sensitivity) => MODELS[key].thresholds[s]
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
export const mb = (bytes: number) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)

let worker: Worker | null = null
let runtimeLoaded = false
let req = 0
const pending = new Map<number, { resolve: (v: { scores: number[]; ms: number[]; tokens: number[] }) => void; reject: (e: Error) => void }>()
const loads = new Map<SmartKey, { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void }>()
let active: SmartKey | null = null
let listener: ((s: LoadState) => void) | null = null
let state: LoadState | null = null
const cache = new Map<string, number>()

function emit(s: LoadState) {
  state = s
  listener?.(s)
}

export function onLoadState(fn: (s: LoadState) => void) {
  listener = fn
}

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
  worker.onmessage = (e: MessageEvent<OutMsg>) => {
    const m = e.data
    if (m.type === "progress") {
      if (state && state.key === m.key && state.phase === "loading") emit({ ...state, loaded: Math.min(m.loaded, state.total) })
    } else if (m.type === "ready") {
      runtimeLoaded = true
      active = m.key as SmartKey
      if (!loads.has(m.key as SmartKey)) return // superseded by a later choice, which is loading now
      emit({ key: m.key as SmartKey, phase: "ready", loaded: state?.total ?? 0, total: state?.total ?? 0 })
      remember(m.key as SmartKey)
      loads.get(m.key as SmartKey)?.resolve()
    } else if (m.type === "scores") {
      pending.get(m.req)?.resolve(m)
      pending.delete(m.req)
    } else if (m.type === "error") {
      if (m.req !== undefined) {
        pending.get(m.req)?.reject(new Error(m.message))
        pending.delete(m.req)
      } else {
        const key = m.key as SmartKey
        emit({ key, phase: "error", loaded: 0, total: 0, message: m.message })
        loads.get(key)?.reject(new Error(m.message))
        loads.delete(key)
      }
    }
  }
  worker.onerror = (e) => {
    const message = e.message || "The smart filter stopped working."
    for (const [, l] of loads) l.reject(new Error(message))
    loads.clear()
    for (const [, p] of pending) p.reject(new Error(message))
    pending.clear()
    if (state) emit({ ...state, phase: "error", message })
    worker?.terminate()
    worker = null
    active = null
  }
  return worker
}

// The page starts in Word list mode so a first visit downloads nothing; a model that has loaded
// once is in the HTTP cache (hashed, immutable files), so later visits may start with it on.
const READY_KEY = "dss.clf.ready"
function remember(key: SmartKey) {
  try {
    localStorage.setItem(READY_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(READY_KEY) || "{}"), [key]: MODELS[key].model }))
  } catch {
    /* storage off: nothing to remember */
  }
}
/** True when this exact model file has loaded in this browser before (so it is very likely cached). */
export function wasLoaded(key: SmartKey) {
  try {
    return JSON.parse(localStorage.getItem(READY_KEY) || "{}")[key] === MODELS[key].model
  } catch {
    return false
  }
}

const abs = (path: string) => new URL(path, document.baseURI).href

/** Load a model (once; switching back and forth reloads it from the HTTP cache). */
export function load(key: SmartKey): Promise<void> {
  const have = loads.get(key)
  if (have && active === key) return have.promise
  if (have && state?.key === key && state.phase === "loading") return have.promise
  for (const k of [...loads.keys()]) if (k !== key) loads.delete(k) // only one model stays loaded
  const m = MODELS[key]
  const total = m.model_bytes + m.tokeniser.bytes + (runtimeLoaded ? 0 : manifest.runtime_bytes)
  let resolve!: () => void
  let reject!: (e: Error) => void
  const promise = new Promise<void>((a, b) => {
    resolve = a
    reject = b
  })
  promise.catch(() => {})
  loads.set(key, { promise, resolve, reject })
  emit({ key, phase: "loading", loaded: 0, total })
  const msg: LoadMsg = { type: "load", key, runtimeJs: abs(manifest.runtime_js), runtimeWasm: abs(manifest.runtime_wasm), model: abs(m.model), tokeniser: { kind: m.tokeniser.kind as "pieces" | "wordpiece", url: abs(m.tokeniser.url) }, mask: abs(manifest.mask_url) }
  getWorker().postMessage(msg)
  return promise
}

export function isReady(key: SmartKey) {
  return active === key && state?.phase === "ready"
}

export function cachedScore(key: SmartKey, text: string) {
  return cache.get(`${key}\u0000${text}`)
}

async function scoreRaw(key: SmartKey, texts: string[]) {
  await load(key)
  const id = ++req
  const p = new Promise<{ scores: number[]; ms: number[]; tokens: number[] }>((resolve, reject) => pending.set(id, { resolve, reject }))
  const msg: ScoreMsg = { type: "score", req: id, key, texts }
  getWorker().postMessage(msg)
  return p
}

/** First logits for the given posts, from the cache where possible. */
export async function score(key: SmartKey, texts: string[]): Promise<number[]> {
  const todo = [...new Set(texts.filter((t) => cachedScore(key, t) === undefined))]
  if (todo.length) {
    const r = await scoreRaw(key, todo)
    todo.forEach((t, i) => cache.set(`${key}\u0000${t}`, r.scores[i]))
  }
  return texts.map((t) => cachedScore(key, t)!)
}

// ?clfprobe: parity and latency checks drive the worker directly (web/scripts/clf_browser.mjs)
if (new URLSearchParams(location.search).has("clfprobe")) {
  ;(window as unknown as { __clf: unknown }).__clf = { load, score: scoreRaw, MODELS }
}
