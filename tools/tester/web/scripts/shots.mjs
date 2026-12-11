// Review screenshots of the tester in each state (one headless browser, scenarios in sequence).
//   node scripts/shots.mjs [baseUrl] [outDir] [sizes] [states]
// sizes: comma list like 1440x900,1280x720,390x844
// states: empty,populated,allhidden,nonehidden,advanced,paste,peek,long,many,list,smart,both,loading,
//         modelfail,focus,hover,reduced,nogl,fxhidden,fxsurge,fxall,fxpeek,fxglance,error
// Each shot gets a fresh browser context, so the remembered filter choice never leaks between shots
// (a first visit starts in Word list mode).
// Uses invented posts only and never turns on "Show matched words". FAST=1 shows the poster
// instead of 3D in every state (FAST=mask keeps 3D for the mask states; software WebGL is slow).
import puppeteer from "puppeteer-core"
import { mkdirSync } from "node:fs"

const base = process.argv[2] || "http://127.0.0.1:8765/"
const out = process.argv[3] || `${process.env.HOME}/snap/chromium/common/shots`
const sizes = (process.argv[4] || "1440x900,1280x720,390x844").split(",").map((s) => s.split("x").map(Number))
const states = (process.argv[5] || "empty,populated,allhidden,nonehidden,advanced,paste,peek").split(",")
const tag = process.env.TAG || "s"
mkdirSync(out, { recursive: true })

const FILMS = [
  "Avengers: Endgame came out in 2019 and the final battle still gives me chills.",
  "Iron Man from 2008 still has the best garage workshop scenes.",
  "Spider-Man: No Way Home in 2021 had the loudest cinema I have ever sat in.",
  "Black Panther (2018) still has my favourite score of the whole run.",
]
const ORDINARY = [
  "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
  "Train cancelled again. Finished the crossword, started a novel, still on the platform.",
  "Garden tomatoes finally ripe. Salad for a week.",
  "Lost my keys, found them in the fridge. Tuesday is going well.",
]
const enc = (a) => encodeURIComponent(a.join("|"))
const LONG = [
  "Spent the whole of Saturday repainting the hallway, which meant moving every coat, every shoe and the bicycle nobody rides, then discovering the paint I bought two years ago had turned into something closer to yoghurt, so it was back to the shop, back up the ladder, and now the hallway is a colour the tin calls Quiet Morning and my neighbour calls hospital green.",
  "Supercalifragilisticexpialidocious-and-also-pneumonoultramicroscopicsilicovolcanoconiosis-just-to-be-sure-it-wraps",
  ...FILMS.slice(0, 2),
]
const THINGS = ["soup", "bread", "the garden", "my bike", "the train", "the crossword", "a novel", "the cat", "rain", "coffee"]
const MIXED = [ORDINARY[0], FILMS[0], ORDINARY[1], FILMS[1], ORDINARY[2], FILMS[3], ORDINARY[3]]
const MANY = Array.from({ length: 56 }, (_, i) => `Day ${i + 1}: thinking about ${THINGS[i % 10]} and ${THINGS[(i * 3 + 1) % 10]} again.`).concat(FILMS)
const Q = {
  empty: "",
  populated: "&sample",
  allhidden: `&strength=maximum_protection&posts=${enc(FILMS)}`,
  nonehidden: `&posts=${enc(ORDINARY)}`,
  advanced: "&sample",
  paste: "",
  peek: "&sample",
  fxhidden: `&fx=hidden&freeze&posts=${enc([FILMS[0]])}`,
  fxsurge: "&fx=surge",
  fxall: `&fx=allhidden&strength=maximum_protection&posts=${enc(FILMS)}`,
  fxpeek: "&fx=peek&sample",
  fxglance: "&fx=glance&sample",
  error: "&demo=error",
  long: `&posts=${enc(LONG)}`,
  many: `&posts=${enc(MANY)}`,
  list: `&filter=list&posts=${enc(MIXED)}`,
  smart: `&filter=smart&sensitivity=balanced&posts=${enc(MIXED)}`,
  both: `&filter=both&sensitivity=balanced&posts=${enc(MIXED)}`,
  loading: `&filter=both&posts=${enc(MIXED)}`,
  modelfail: `&filter=smart&posts=${enc(MIXED)}`,
  focus: `&strength=maximum_protection&posts=${enc(MIXED)}`,
  hover: `&strength=maximum_protection&posts=${enc(MIXED)}`,
  reduced: `&posts=${enc(MIXED)}`,
  nogl: `&nogl&posts=${enc(MIXED)}`,
}
const MASK_STATES = new Set(["empty", "populated", "hover", "fxhidden", "fxsurge", "fxall", "fxpeek", "fxglance"])
const SMART = new Set(["smart", "both"])

const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium",
  headless: "new",
  protocolTimeout: 600000,
  timeout: 180000,
  userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const report = []
try {
  for (const [w, h] of sizes) {
    const errors = []
    for (const st of states) {
    const ctx = await browser.createBrowserContext()
    const page = await ctx.newPage()
    if (st === "loading" || st === "modelfail") {
      // hold the model download (loading) or fail it (modelfail)
      await page.setRequestInterception(true)
      page.on("request", (r) => (r.url().endsWith(".onnx") ? (st === "modelfail" ? r.abort("failed") : undefined) : r.continue()))
    }
    if (st === "reduced") await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }])
    page.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && errors.push(m.text()))
    page.on("pageerror", (e) => errors.push(String(e)))
    page.on("request", (r) => {
      const u = r.url()
      if (!u.startsWith(base) && !u.startsWith("data:") && !u.startsWith("blob:")) errors.push(`external request ${u}`)
    })
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
    try {
      let q = "?still" + (Q[st] ?? "")
      if (process.env.FAST && !(MASK_STATES.has(st) && process.env.FAST === "mask")) q += "&nogl"
      await page.goto(base + q, { waitUntil: "load", timeout: 240000 })
      await page.waitForSelector('[data-mask-state="live"], [data-mask-state="poster"]', { timeout: 90000 }).catch(() => {})
      await page.waitForFunction(() => !document.querySelector('[data-status="checking"]'), { timeout: 60000 }).catch(() => {})
      if (SMART.has(st))
        await page.waitForFunction(() => {
          const s = [...document.querySelectorAll('[data-testid="score"]')]
          return s.length > 0 && s.every((e) => /\d/.test(e.textContent))
        }, { timeout: 240000 }).catch(() => {})
      if (st === "modelfail") await page.waitForSelector('[data-testid="model-failed"]', { timeout: 60000 }).catch(() => {})
      if (st === "loading") await page.waitForFunction(() => /Loading|Starting/.test(document.querySelector('[data-testid="smart-help"]')?.textContent || ""), { timeout: 60000 }).catch(() => {})
      await sleep(st.startsWith("fx") ? 900 : 500)
      if (st === "advanced") {
        await page.click('[data-testid="advanced-trigger"]')
        await sleep(500)
      }
      if (st === "focus") {
        await page.click("#composer")
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press("Tab")
          if (await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Peek at this post")) break
        }
        await sleep(400)
      }
      if (st === "hover") {
        const row = await page.$('[data-status="hidden"]')
        if (row) {
          const b = await row.boundingBox()
          await page.mouse.move(b.x + b.width * 0.4, b.y + b.height / 2)
        }
        await sleep(1500)
      }
      if (st === "paste") {
        const text = ORDINARY.slice(0, 3).join("\n")
        await page.click("#composer")
        await page.evaluate((t) => {
          const ta = document.querySelector("#composer")
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set
          set.call(ta, t)
          ta.dispatchEvent(new Event("input", { bubbles: true }))
          const dt = new DataTransfer()
          dt.setData("text", t)
          ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))
        }, text)
        await sleep(400)
      }
      if (st === "fxglance") {
        const row = await page.$('[data-status="hidden"]')
        if (row) await row.hover()
        await sleep(1500)
      }
      if (st === "peek") {
        const row = await page.$('[data-status="hidden"]')
        if (row) {
          await row.hover()
          const btn = await row.$('button[aria-label="Peek at this post"]')
          if (btn) await btn.click()
          await page.keyboard.press("Tab")
        }
        await sleep(400)
      }
      const info = await page.evaluate(() => ({
        scrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
        mask: document.querySelector("[data-mask-state]")?.getAttribute("data-mask-state") ?? "none",
        hidden: document.querySelectorAll('[data-status="hidden"]').length,
        rows: document.querySelectorAll("[data-status]").length,
      }))
      const file = `${out}/${tag}_${st}_${w}x${h}.png`
      await page.screenshot({ path: file })
      report.push({ size: `${w}x${h}`, state: st, ...info, file })
      console.error(`shot ${file}`)
    } catch (e) {
      report.push({ size: `${w}x${h}`, state: st, failed: String(e).slice(0, 200) })
    }
    await ctx.close().catch(() => {})
    }
    if (errors.length) report.push({ size: `${w}x${h}`, errors: [...new Set(errors)].slice(0, 10) })
  }
} finally {
  await browser.close()
}
console.log(JSON.stringify(report, null, 1))
