// Node half of the smart filter parity check (run by tools/tester/clf_parity.py).
//   node parity_node.mjs <in.json> <out.json> <onnxruntime-web dist dir>
// in.json: { sentences, mask (path to the mask document), models: { key: { model, tokeniser: { kind, path } } } }
// Writes merged mask spans, token ids and first logits per model, using the same core.mjs the
// browser worker uses and onnxruntime-web's WASM backend (one thread), as in the browser.
import { readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { mergeHits } from "./preprocess.mjs"
import { feeds, makeEncoder, makeMasker } from "./core.mjs"

const [inPath, outPath, dist] = process.argv.slice(2)
const job = JSON.parse(readFileSync(inPath, "utf8"))
const ort = await import(pathToFileURL(`${dist}/ort.wasm.min.mjs`).href)
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = pathToFileURL(`${dist}/`).href

const mask = makeMasker(JSON.parse(readFileSync(job.mask, "utf8")).keywords)
const spans = job.sentences.map((t) => mask(t))
const out = { spans: spans.map((s, i) => mergeHits(s, Array.from(job.sentences[i]).length)), models: {} }
for (const [key, m] of Object.entries(job.models)) {
  const vocab = JSON.parse(readFileSync(m.tokeniser.path, "utf8"))
  const encode = makeEncoder({ kind: m.tokeniser.kind, vocab })
  const sess = await ort.InferenceSession.create(readFileSync(m.model), { executionProviders: ["wasm"] })
  const ids = []
  const scores = []
  for (let i = 0; i < job.sentences.length; i++) {
    const x = encode(job.sentences[i], spans[i])
    const r = await sess.run(feeds(ort, x))
    ids.push(x)
    scores.push(r.logits.data[0])
  }
  out.models[key] = { ids, scores }
}
writeFileSync(outPath, JSON.stringify(out))
