// Visual check of the "dark hover": measures what the mask canvas actually shows, not an event count.
//   node scripts/hover_visual.mjs [baseUrl]        (MODES=list,smart,both  OUT=path.json)
// For each filter mode it loads the page with ?probe (exposes the scene's pose, light levels and the
// eyes' canvas positions, and mean colours of small boxes over the face and the eyes read back right
// after each frame is drawn), waits for the
// intro and the arrival reactions to finish, then for three hovers of hidden rows (A, B, then C or A
// again) samples the canvas before, during (held) and after:
//   face   mean luminance (0..255) of a box over the face, between and below the eyes
//   eyeR   mean red of the eye boxes, eyeG mean green, redness = eyeR / (eyeG + 1)
//   yaw, pitch, keyK (key light factor), narrow (eye narrowing) from the probe
// It asserts a clear difference during the hover and a return afterwards. Invented posts only.
// Software WebGL: allow several minutes.
import puppeteer from "puppeteer-core"
import { writeFileSync } from "node:fs"

const base = process.argv[2] || "http://127.0.0.1:8765/"
const MODES = (process.env.MODES || "list,smart,both").split(",")
const POSTS = [
  "Avengers: Endgame came out in 2019 and the final battle still gives me chills.",
  "Iron Man from 2008 still has the best garage workshop scenes.",
  "Black Panther (2018) still has my favourite score of the whole run.",
  "Spider-Man: No Way Home in 2021 had the loudest cinema I have ever sat in.",
  "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
  // spoiler-shaped posts about a 2019 film, so the smart model has something to hide
  "Cannot believe Tony snaps his fingers and dies at the end of Endgame, I cried through the funeral scene.",
  "Endgame spoiler: Cap hands the shield to Sam in the final scene and then the credits roll.",
  "The post-credits scene reveals who survives the final battle, do not read the leaks before you go.",
]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const T0 = Date.now()
const step = (m) => console.error(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${m}`)
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium",
  headless: "new",
  protocolTimeout: 600000,
  timeout: 180000,
  userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
const fails = []
const results = {}
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`)
  if (!ok) fails.push(name)
}

// runs in the page: the scene reads small pixel boxes back right after rendering (?probe)
function measure() {
  const p = window.__maskBus.probe
  if (!p || !p.pixels) return null
  const { face, eye } = p.pixels
  return {
    face: +(0.2126 * face[0] + 0.7152 * face[1] + 0.0722 * face[2]).toFixed(2),
    eyeR: +eye[0].toFixed(1),
    eyeG: +eye[1].toFixed(1),
    redness: +(eye[0] / (eye[1] + 1)).toFixed(3),
    yaw: +p.yaw.toFixed(3),
    pitch: +p.pitch.toFixed(3),
    keyK: +p.keyK.toFixed(3),
    narrow: +p.narrow.toFixed(3),
    hover: +p.hover.toFixed(3),
  }
}

try {
  for (const mode of MODES) {
    const page = await browser.newPage()
    page.on("pageerror", (e) => console.error("pageerror:", String(e)))
    const [VW, VH] = (process.env.SIZE || "1440x900").split("x").map(Number)
    await page.setViewport({ width: VW, height: VH })
    const url = `${base}?probe&filter=${mode}&sensitivity=balanced&strength=${process.env.STRENGTH || "balanced"}&posts=${encodeURIComponent(POSTS.join("|"))}`
    await page.goto(url, { waitUntil: "load", timeout: 240000 })
    await page.waitForSelector('[data-mask-state="live"]', { timeout: 300000 })
    // statuses final: no checking rows, and when the model is in use every score is in
    await page.waitForFunction(
      (m) => {
        if (document.querySelector('[data-status="checking"]')) return false
        if (m === "list") return document.querySelectorAll('[data-status="hidden"]').length > 0
        const s = [...document.querySelectorAll('[data-testid="score"]')]
        return s.length >= 8 && s.every((e) => /\d/.test(e.textContent))
      },
      { timeout: 300000 },
      mode,
    )
    await sleep(4500) // intro and the arrival reactions settle
    const fps = await page.evaluate(() => new Promise((res) => { const t0 = performance.now(); let n = 0; const f = () => (++n < 10 ? requestAnimationFrame(f) : res(10000 / (performance.now() - t0))); requestAnimationFrame(f) }))
    step(`frame rate ${fps.toFixed(1)} fps`)
    const nHidden = await page.$$eval('[data-status="hidden"]', (a) => a.length)
    console.log(`\n== ${mode}: ${nHidden} hidden rows`)
    if (nHidden < 1) {
      check(`${mode}: has hidden rows`, false)
      await page.close()
      continue
    }
    const rest = async () => {
      // a neutral spot inside the feed panel that is not a row (the summary line)
      const r = await page.$eval('[data-testid="hidden-count"]', (e) => e.getBoundingClientRect().toJSON())
      await page.mouse.move(r.x + 220, r.y + 10, { steps: 4 })
    }
    // the median of three readings 200 ms apart, so a stray arc or the idle sway cannot decide a check
    const sample = async () => {
      const r = []
      for (let j = 0; j < 3; j++) {
        r.push(await page.evaluate(measure))
        if (j < 2) await sleep(200)
      }
      const med = (k) => r.map((x) => x[k]).sort((a, b) => a - b)[1]
      return Object.fromEntries(Object.keys(r[0]).map((k) => [k, med(k)]))
    }
    const order = nHidden >= 3 ? [0, 1, 2] : nHidden === 2 ? [0, 1, 0] : [0, 0, 0]
    results[mode] = []
    step("rest")
    await rest()
    await sleep(1800)
    for (const [n, i] of order.entries()) {
      step(`hover ${n + 1}: before`)
      const before = await sample()
      step("move onto the row")
      const rows = await page.$$('[data-status="hidden"]')
      const box = await rows[i].boundingBox()
      await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 4 })
      await sleep(900)
      step("during")
      const during = await sample()
      await sleep(1100)
      const held = await sample()
      const rowBg = await rows[i].evaluate((e) => getComputedStyle(e).backgroundColor)
      await rest()
      await sleep(1600)
      step("after")
      const after = await sample()
      const rec = { hover: n + 1, row: i, before, during, held, after, rowBg }
      results[mode].push(rec)
      console.log(JSON.stringify(rec))
      const dFace = (before.face - held.face) / Math.max(1, before.face)
      const dRed = held.redness - before.redness
      const dYaw = Math.abs(held.yaw - before.yaw) + Math.abs(held.pitch - before.pitch)
      check(`${mode} hover ${n + 1}: face darkens while held`, dFace > 0.15 && (before.face - during.face) / Math.max(1, before.face) > 0.1, `face ${before.face} -> ${during.face} / ${held.face} (${(100 * dFace).toFixed(0)}%)`)
      check(`${mode} hover ${n + 1}: eyes redden while held`, dRed > 0.25, `redness ${before.redness} -> ${held.redness}`)
      check(`${mode} hover ${n + 1}: head turns to the row`, dYaw > 0.05, `yaw ${before.yaw} -> ${held.yaw}, pitch ${before.pitch} -> ${held.pitch}`)
      check(`${mode} hover ${n + 1}: returns after leaving`, Math.abs(after.face - before.face) / Math.max(1, before.face) < 0.1 && Math.abs(after.redness - before.redness) < 0.12, `face ${after.face}, redness ${after.redness}`)
      check(`${mode} hover ${n + 1}: row responds`, rowBg !== "rgba(0, 0, 0, 0)", rowBg)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(results, null, 1))
if (fails.length) {
  console.log(`\n${fails.length} failed`)
  process.exit(1)
}
console.log("\nall visual hover checks passed")
