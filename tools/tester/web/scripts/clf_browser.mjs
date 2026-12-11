// Smart filter in headless Chromium: scores and per-post latency for both models.
//   node scripts/clf_browser.mjs [baseUrl]
// Loads the page with ?clfprobe (exposes window.__clf), loads each model through the real worker
// and scores the invented sentences of tools/tester/clf/parity_report.json (written by
// clf_parity.py) twice: the first pass warms up, the second is timed. Writes
// tools/tester/clf/browser_scores.json; compare with `clf_parity.py --browser <that file>`.
import { readFileSync, writeFileSync } from "node:fs"
import puppeteer from "puppeteer-core"

const base = process.argv[2] || "http://127.0.0.1:8765/"
const here = new URL("../../clf/", import.meta.url)
const sentences = JSON.parse(readFileSync(new URL("parity_report.json", here), "utf8")).sentences
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium",
  headless: "new",
  protocolTimeout: 600000,
  timeout: 180000,
  userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox"],
})
const pct = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b)
  return +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(2)
}
const out = { base, user_agent: await browser.userAgent(), sentences, models: {} }
try {
  const page = await browser.newPage()
  const external = []
  page.on("request", (r) => {
    const u = new URL(r.url())
    if (!["127.0.0.1", "localhost"].includes(u.hostname) && u.protocol !== "data:" && u.protocol !== "blob:") external.push(r.url())
  })
  page.on("console", (m) => m.type() === "error" && console.log("console error:", m.text()))
  await page.goto(`${base}?clfprobe&nogl&still`, { waitUntil: "load", timeout: 120000 })
  await page.waitForFunction(() => window.__clf, { timeout: 60000 })
  for (const key of ["lite", "standard"]) {
    const t0 = Date.now()
    await page.evaluate((k) => window.__clf.load(k), key)
    const loadMs = Date.now() - t0
    await page.evaluate((k, s) => window.__clf.score(k, s), key, sentences)
    const r = await page.evaluate((k, s) => window.__clf.score(k, s), key, sentences)
    const short = r.ms.filter((_, i) => r.tokens[i] <= 32)
    out.models[key] = {
      load_ms: loadMs,
      scores: r.scores,
      tokens: r.tokens,
      ms: r.ms,
      median_ms: pct(r.ms, 0.5),
      p95_ms: pct(r.ms, 0.95),
      max_ms: pct(r.ms, 1),
      median_ms_le32_tokens: pct(short, 0.5),
      median_tokens: pct(r.tokens, 0.5),
    }
    console.log(`${key}: load ${loadMs} ms; per post median ${out.models[key].median_ms} ms, p95 ${out.models[key].p95_ms} ms, max ${out.models[key].max_ms} ms (median ${out.models[key].median_tokens} tokens)`)
  }
  out.external_requests = external
  console.log(`requests to other hosts: ${external.length}`)
} finally {
  await browser.close()
}
writeFileSync(new URL("browser_scores.json", here), JSON.stringify(out, null, 1))
console.log("wrote tools/tester/clf/browser_scores.json")
