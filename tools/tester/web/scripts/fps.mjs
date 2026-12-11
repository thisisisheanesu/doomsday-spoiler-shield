// Frame-time probe: loads a URL, waits for the 3D view, and reports rAF frame intervals.
//   node scripts/fps.mjs url [seconds]
import puppeteer from "puppeteer-core"
const [url, secs = "6"] = process.argv.slice(2)
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium", headless: "new", protocolTimeout: 600000,
  userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
const page = await browser.newPage()
page.on("console", (m) => m.type() === "error" && console.error("console:", m.text()))
page.on("pageerror", (e) => console.error("pageerror:", String(e)))
await page.setViewport({ width: 1440, height: 900 })
const t0 = Date.now()
await page.goto(url, { waitUntil: "load" })
await page.waitForSelector(process.env.NOGL ? '[data-mask-state]' : '[data-mask-state="live"]', { timeout: 300000 })
console.log("live after", (Date.now() - t0) / 1000, "s")
if (process.env.STILLCSS) await page.evaluate(() => document.documentElement.classList.add("still"))
if (process.env.CSS) await page.addStyleTag({ content: process.env.CSS })
const r = await page.evaluate((s) => new Promise((res) => {
  const d = []; let last = performance.now(); const end = last + s * 1000
  const f = (t) => { d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else res(d) }
  requestAnimationFrame(f)
}), Number(secs))
if (process.env.SEQ) console.log(r.map(Math.round).filter((x) => x > 60).join(" "))
r.sort((a, b) => a - b)
console.log(JSON.stringify({ frames: r.length, median_ms: Math.round(r[r.length >> 1]), p90_ms: Math.round(r[Math.floor(r.length * 0.9)]) }))
await browser.close()
