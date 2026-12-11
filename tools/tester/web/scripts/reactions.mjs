// Automated check of the mask's interactive reactions, measured on the canvas (pixel brightness of
// the mask region, read back after every frame with ?probe), not only as event counts.
//   node scripts/reactions.mjs [baseUrl]        (SIZE=1024x640, PROFILE=..., OUT=path.json, PARTS=hover,click,peek)
//
// Hover (the dark hover): every result row, hidden or shown, in every filter mode, darkens the mask
// while the pointer is on it and lets it come back when the pointer leaves. Measured as the median
// face luminance of the frames drawn before, during and after each hover:
//   - 6 consecutive hovers in Word list mode: different rows (hidden and shown) and the same row twice
//   - 5 hovers after a re-scan (a post added with the Add post button)
//   - 5 hovers after switching Filter with to Both, and 5 after switching to Smart model
//   - the glance from a removed row ends
// Click (the lightning surge): every click on the Add post button fires it, and so does a click on a
// result row: 3 spaced clicks (a new post, an empty composer, a row) and 3 rapid ones 120 ms apart
// (each must restart the surge: the scene's surge start time moves past the click; under software
// WebGL the three land in one frame, so each is judged on the frames after it and the restart). Measured as the
// brightest eye-region frame within 700 ms after the click against the frames just before it.
// Eye colour: while held, red for a hidden row and the Shown green for a shown one (median eye-region RGB);
// a hovered row whose status flips keeps the hover and its eyes follow; a click on a hovered row fires the
// lightning and the dark hover with the right colour returns afterwards (GL=gpu runs on the real GPU).
// Peek: peek, hide, peek again counts 2 peeks. Clicking the mask itself still provokes him.
// Invented posts only. Exits non-zero on any failure. Software WebGL: allow several minutes.
import puppeteer from "puppeteer-core"
import { readFileSync, writeFileSync } from "node:fs"

const base = process.argv[2] || "http://127.0.0.1:8765/"
const PARTS = (process.env.PARTS || "hover,flip,hoverclick,click,peek").split(",")
// GL=gpu uses the machine's GPU through ANGLE (closer to a real browser, high frame rate); default: SwiftShader
const GPU = process.env.GL === "gpu"
const GL_ARGS = GPU ? ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
// invented posts: speculative jokes about the upcoming film, harmless film chatter, and everyday posts
const POSTS = [
  "Joke theory: Tobey dies in the third act so Andrew and Tom can argue about it at the funeral.",
  "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
  "Calling it now (pure fan theory): Thor dies again in the third act, because of course he does.",
  "Got tickets for Friday with my cousins, we are going in costume.",
  "Total speculation: Wolverine sacrifices himself in the final battle. Not a leak, just vibes.",
  "Train cancelled again. Finished the crossword, still on the platform.",
]
const url = `${base}?probe&filter=list&posts=${encodeURIComponent(POSTS.join("|"))}`
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium",
  headless: "new",
  protocolTimeout: 900000,
  timeout: 180000,
  userDataDir: process.env.PROFILE || `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox", ...GL_ARGS],
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fails = []
const out = { hover: [], click: [], flip: [], hoverclick: [] }
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`)
  if (!ok) fails.push(name)
}
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN)
const r1 = (x) => Math.round(x * 10) / 10

try {
  const page = await browser.newPage()
  page.on("pageerror", (e) => console.error("pageerror:", String(e)))
  // SIZE=1024x640 renders a smaller canvas (software WebGL on a loaded machine can drop to 0.1 fps)
  const [VW, VH] = (process.env.SIZE || "1440x900").split("x").map(Number)
  await page.setViewport({ width: VW, height: VH, deviceScaleFactor: Number(process.env.DPR || 1) })
  await page.goto(url, { waitUntil: "load", timeout: 240000 })
  await page.waitForSelector('[data-mask-state="live"]', { timeout: 300000 })
  await page.waitForFunction(() => document.querySelectorAll('[data-status="hidden"]').length >= 2 && !document.querySelector('[data-status="checking"]'), { timeout: 600000 })
  // a frame trace kept in the page: one entry per drawn frame with the mask region's luminance
  await page.evaluate(() => {
    const L = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    window.__trace = []
    let last = -1
    const tick = () => {
      const p = window.__maskBus.probe
      if (p && p.pixels && p.t !== last) {
        last = p.t
        window.__trace.push({ t: p.t, face: L(p.pixels.face), eye: L(p.pixels.eye), rgb: p.pixels.eye, hover: p.hover, tint: p.tint, surgeAt: p.surgeAt ?? null })
        if (window.__trace.length > 4000) window.__trace.splice(0, 1000)
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const now = () => page.evaluate(() => performance.now())
  const frames = (a, b) => page.evaluate((a, b) => window.__trace.filter((f) => f.t >= a && f.t <= b), a, b)
  const played = () => page.evaluate(() => ({ ...window.__maskBus.played }))
  const fps = await page.evaluate(() => new Promise((res) => { const t0 = performance.now(); let n = 0; const f = () => (++n < 10 ? requestAnimationFrame(f) : res(10000 / (performance.now() - t0))); requestAnimationFrame(f) }))
  const renderer = await page.evaluate(() => { const c = document.createElement("canvas").getContext("webgl2"); const e = c && c.getExtension("WEBGL_debug_renderer_info"); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : "?" })
  console.log(`frame rate ${fps.toFixed(1)} fps at ${VW}x${VH}, ${renderer}`)
  out.fps = +fps.toFixed(1)
  out.renderer = renderer
  // the eye region's colour over some frames: median R, G, B and the hue in degrees
  const eyeColour = (fs) => {
    const c = [0, 1, 2].map((k) => r1(med(fs.map((f) => f.rgb[k]))))
    const [r, g, b] = c.map((x) => x / 255)
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    let h = 0
    if (mx > mn) h = mx === r ? 60 * (((g - b) / (mx - mn)) % 6) : mx === g ? 60 * ((b - r) / (mx - mn) + 2) : 60 * ((r - g) / (mx - mn) + 4)
    return { rgb: c, hue: Math.round((h + 360) % 360) }
  }
  // red for a hidden row, green for a shown one: the dominant channel decides
  const colourOk = (status, c) => (status === "hidden" ? c.rgb[0] > c.rgb[1] * 1.3 : c.rgb[1] > c.rgb[0] * 1.3)
  await sleep(4500) // intro and arrival reactions settle

  // a neutral spot in the feed panel that is not a row (the summary line)
  const away = async () => {
    const r = await page.$eval('[data-testid="hidden-count"]', (e) => e.getBoundingClientRect().toJSON())
    await page.mouse.move(r.x + 220, r.y + 10, { steps: 2 })
  }
  // hold long enough for a few frames even at 3 fps; the ramp is 300 ms in and 400 ms out
  const HOLD = fps < 4 ? 1800 : 1100
  const BACK = fps < 4 ? 2000 : 1300
  const hoverOnce = async (label, idx) => {
    const rows = await page.$$("[data-status]")
    const row = rows[idx % rows.length]
    // the feed scrolls: bring the row fully into view first, or the pointer lands on whatever is below it
    const status = await row.evaluate((e) => (e.scrollIntoView({ block: "nearest" }), e.dataset.status))
    await sleep(250)
    const box = await row.boundingBox()
    const t0 = await now()
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2, { steps: 2 })
    const t1 = await now()
    await sleep(HOLD)
    const t2 = await now()
    await away()
    const t3 = await now()
    await sleep(BACK)
    const t4 = await now()
    const before = (await frames(t0 - 900, t0)).map((f) => f.face)
    const duringF = await frames(t1 + 450, t2)
    const during = duringF.map((f) => f.face)
    const after = (await frames(t3 + BACK - 700, t4)).map((f) => f.face)
    const eye = duringF.length ? eyeColour(duringF) : { rgb: [], hue: null }
    const rec = { label, row: idx, status, before: r1(med(before)), during: r1(med(during)), after: r1(med(after)), eyeDuring: eye, frames: [before.length, during.length, after.length] }
    out.hover.push(rec)
    const drop = (rec.before - rec.during) / Math.max(1, rec.before)
    const back = Math.abs(rec.after - rec.before) / Math.max(1, rec.before)
    check(`${label}: row ${idx} (${status}) darkens the mask`, during.length > 0 && drop > 0.25, `face ${rec.before} -> ${rec.during} (${Math.round(100 * drop)}% darker), frames ${rec.frames.join("/")}`)
    check(`${label}: row ${idx} returns after leaving`, after.length > 0 && back < 0.12, `after ${rec.after}`)
    check(`${label}: row ${idx} eyes ${status === "hidden" ? "red" : "green"} while held`, duringF.length > 0 && colourOk(status, eye), `eye rgb ${eye.rgb.join(",")}, hue ${eye.hue}`)
    return rec
  }

  if (PARTS.includes("hover")) {
    await away()
    await sleep(1500)
    // different rows (hidden and shown) and the same row twice in a row
    for (const [k, i] of [0, 1, 2, 3, 3, 0].entries()) await hoverOnce(`list hover ${k + 1}`, i)

    // re-scan: add a post with the button, then hover again
    await page.click("#composer")
    await page.keyboard.type("Pure guess: Doom wins and the credits are just him laughing.")
    await page.click("#add")
    await page.waitForFunction((n) => document.querySelectorAll("[data-status]").length === n && !document.querySelector('[data-status="checking"]'), { timeout: 60000 }, POSTS.length + 1)
    await sleep(3000)
    for (const [k, i] of [6, 1, 2, 2, 5].entries()) await hoverOnce(`after re-scan hover ${k + 1}`, i)

    // switch filter mode: Both, then Smart model (the model downloads from the same server)
    for (const mode of ["Both", "Smart model"]) {
      for (const b of await page.$$('[aria-label="Filter with"] button')) if ((await b.evaluate((e) => e.textContent)) === mode) await b.click()
      await page.waitForFunction(() => {
        if (document.querySelector('[data-status="checking"]')) return false
        const s = [...document.querySelectorAll('[data-testid="score"]')]
        return s.length >= 7 && s.every((e) => /\d/.test(e.textContent))
      }, { timeout: 600000 })
      await sleep(3000)
      for (const [k, i] of [0, 1, 3, 3, 4].entries()) await hoverOnce(`${mode} hover ${k + 1}`, i)
    }
    for (const b of await page.$$('[aria-label="Filter with"] button')) if ((await b.evaluate((e) => e.textContent)) === "Word list") await b.click()
    await sleep(2000)

    // remove the hovered row: it gets no mouseleave, so its own glance must end
    const row = (await page.$$("[data-status]"))[0]
    await row.hover()
    await sleep(400)
    const since0 = await page.evaluate(() => window.__maskBus.glance.since)
    await row.$eval('button[aria-label="Remove this post"]', (b) => b.click())
    await sleep(400)
    const g = await page.evaluate(() => ({ ...window.__maskBus.glance }))
    check("glance from the removed row ends", !g.active || g.since > since0, g.active ? "a new glance started from the row now under the pointer" : "ended")
    await away()
    await sleep(1500)
  }

  // a hovered row whose status flips (here: Cast names turned off and on again with a DOM click, so the
  // pointer stays on the row): the hover goes on, the eyes change colour. The post that only the cast
  // add-on catches is built in memory from the add-on file and never printed.
  if (PARTS.includes("flip")) {
    let post = null
    try {
      const terms = JSON.parse(readFileSync(new URL("../../../../exports/addons/avengers_doomsday/official/cast_surnames.json", import.meta.url), "utf8")).terms.map((t) => t.term)
      const origin = new URL(base).origin
      for (const t of terms) {
        const cand = `Saw ${t} at the bakery this morning.`
        const ask = async (addons) => (await (await fetch(origin + "/check", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile: "official", preset: "balanced", size: 200, posts: [cand], addons }) })).json()).results[0]
        if (!(await ask([])).muted && (await ask(["cast"])).muted) { post = cand; break }
      }
    } catch { post = null }
    check("flip: found a post only Cast names hides (not printed)", !!post)
    if (post) {
      const n0 = (await page.$$("[data-status]")).length
      await page.click("#composer")
      await page.keyboard.type(post)
      await page.keyboard.press("Enter")
      await page.waitForFunction((n) => document.querySelectorAll("[data-status]").length === n + 1 && !document.querySelector('[data-status="checking"]'), { timeout: 60000 }, n0)
      await sleep(2500)
      const row = await page.$("ul[aria-label=Posts] > li:last-of-type")
      await row.evaluate((e) => e.scrollIntoView({ block: "nearest" }))
      await sleep(300)
      const box = await row.boundingBox()
      const tb = await now()
      const base0 = r1(med((await frames(tb - 900, tb)).map((f) => f.face)))
      await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2, { steps: 2 })
      await sleep(HOLD)
      const since0 = await page.evaluate(() => window.__maskBus.glance.since)
      const chip = await page.$('[data-testid="chip-cast"]')
      for (const step of ["hidden", "shown", "hidden"]) {
        if (step !== "hidden" || (await row.evaluate((e) => e.dataset.status)) !== "hidden") {
          await chip.evaluate((e) => e.click())
          await sleep(Math.max(HOLD, 1800)) // past the recheck's light sweep
        }
        const t = await now()
        const fs = await frames(t - 600, t)
        const status = await row.evaluate((e) => e.dataset.status)
        const g = await page.evaluate(() => ({ ...window.__maskBus.glance }))
        const c = eyeColour(fs)
        const face = r1(med(fs.map((f) => f.face)))
        out.flip.push({ status, eye: c, face, active: g.active, sameHover: g.since === since0 })
        check(`flip: row ${status}, hover kept and eyes ${status === "hidden" ? "red" : "green"}`, status === step && g.active && g.since === since0 && fs.length > 0 && colourOk(status, c) && face < base0 * 0.75,
          `eye rgb ${c.rgb.join(",")}, hue ${c.hue}, face ${base0} -> ${face}, hover ${g.active ? "on" : "off"}${g.since === since0 ? "" : " (restarted)"}`)
      }
      await away()
      await sleep(BACK)
    }
  }

  // a click on a row while it is hovered: the lightning fires, then the dark hover with the right eye
  // colour comes back while the pointer is still on the row
  if (PARTS.includes("hoverclick")) {
    for (const status of ["hidden", "shown", "hidden", "shown"]) {
      const row = (await page.$$(`[data-status="${status}"]`))[0]
      await row.evaluate((e) => e.scrollIntoView({ block: "nearest" }))
      await sleep(300)
      const box = await row.boundingBox()
      const t0 = await now()
      await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2, { steps: 2 })
      await sleep(HOLD)
      const tc = await now()
      await page.mouse.down()
      await page.mouse.up()
      await sleep(2600)
      const t2 = await now()
      const pre = await frames(t0 - 900, t0)
      const held = await frames(tc - 500, tc)
      const flash = await frames(tc, tc + 700)
      const back = await frames(t2 - 700, t2)
      const c = eyeColour(back)
      const rec = {
        status, faceBefore: r1(med(pre.map((f) => f.face))), faceHeld: r1(med(held.map((f) => f.face))), eyeHeld: r1(med(held.map((f) => f.eye))),
        eyePeak: r1(Math.max(...flash.map((f) => f.eye))), restarted: flash.some((f) => f.surgeAt !== null && f.surgeAt >= tc - 1),
        faceAfter: r1(med(back.map((f) => f.face))), eyeAfter: c, active: await page.evaluate(() => window.__maskBus.glance.active),
      }
      out.hoverclick.push(rec)
      check(`click on a hovered ${status} row: lightning fires`, flash.length > 0 && rec.restarted && rec.eyePeak > rec.eyeHeld * 1.4 + 8, `eye ${rec.eyeHeld} -> peak ${rec.eyePeak}`)
      check(`click on a hovered ${status} row: dark hover with ${status === "hidden" ? "red" : "green"} eyes comes back`, rec.active && back.length > 0 && rec.faceAfter < rec.faceBefore * 0.75 && colourOk(status, c),
        `face ${rec.faceBefore} -> held ${rec.faceHeld} -> after the flash ${rec.faceAfter}, eye rgb ${c.rgb.join(",")}, hue ${c.hue}`)
      await away()
      await sleep(BACK)
    }
  }

  if (PARTS.includes("click")) {
    await away()
    await sleep(2500)
    const s0 = (await played()).surge
    // measure: brightest eye-region frame in the 700 ms after the click against the frames before it
    // rapid clicks share the baseline from before the burst: a frame between two of them is already lit
    const judge = async (label, tClick, tPrev, baseFrom = null) => {
      await sleep(900)
      const pre = (baseFrom ? await frames(baseFrom - 900, baseFrom) : await frames(Math.max(tPrev, tClick - 900), tClick)).map((f) => f.eye)
      const post = await frames(tClick, tClick + 700)
      const peak = Math.max(...post.map((f) => f.eye))
      const restarted = post.some((f) => f.surgeAt !== null && f.surgeAt >= tClick - 1)
      const rec = { label, before: r1(med(pre)), peak: r1(peak), frames: post.length, restarted }
      out.click.push(rec)
      return rec
    }
    const spaced = []
    // 1: Add post with a new post
    await page.click("#composer")
    await page.keyboard.type("Wild guess: Thor's hammer breaks again. No leaks, just a hunch.")
    let t = await page.$eval("#add", (b) => { const t = performance.now(); b.click(); return t })
    spaced.push(await judge("Add post (new text)", t, t - 900))
    await sleep(2200)
    // 2: Add post with an empty composer (nothing changed, nothing to add)
    t = await page.$eval("#add", (b) => { const t = performance.now(); b.click(); return t })
    spaced.push(await judge("Add post (empty composer)", t, t - 900))
    await sleep(2200)
    // 3: a click on a shown result row (not on its buttons)
    t = await page.$eval('[data-status="shown"] p', (p) => { const t = performance.now(); p.click(); return t })
    spaced.push(await judge("click on a shown row", t, t - 900))
    await sleep(2200)
    // 4-6: three rapid clicks on Add post, 120 ms apart in page time
    // spaced by a busy wait in one task: under software WebGL a frame takes ~500 ms and starves timers,
    // so setTimeout would spread them a second apart; the events still carry their own 120 ms timestamps
    const ts = await page.$eval("#add", (b) => {
      const ts = []
      for (let k = 0; k < 3; k++) {
        if (k) { const t = performance.now(); while (performance.now() - t < 120); }
        ts.push(performance.now())
        b.click()
      }
      return ts
    })
    const rapid = []
    console.log(`rapid clicks at +0, +${Math.round(ts[1] - ts[0])}, +${Math.round(ts[2] - ts[0])} ms (page time)`)
    for (const [k, tc] of ts.entries()) rapid.push(await judge(`rapid click ${k + 1}`, tc, tc - 900, ts[0]))
    let hits = 0
    for (const r of [...spaced, ...rapid]) {
      // the surge multiplies the eye glow about tenfold; a bright frame is well above the frames before it
      const bright = r.frames > 0 && r.peak > r.before * 1.4 + 8
      const ok = bright && r.restarted
      if (ok) hits++
      check(`${r.label}: lightning fires`, ok, `eye ${r.before} -> peak ${r.peak}, ${r.frames} frames, surge ${r.restarted ? "restarted" : "NOT restarted"}`)
    }
    out.clickHits = `${hits}/${spaced.length + rapid.length}`
    console.log(`lightning: ${out.clickHits} clicks`)
    const s1 = (await played()).surge
    check("every click counted as a surge (none dropped)", s1 - s0 === 6, `${s1 - s0} surges for 6 clicks`)
    // the mask itself still provokes him, twice in a row
    const mask = await page.$('button[aria-label="Provoke the mask"]')
    await mask.evaluate((b) => b.click())
    await sleep(300)
    await mask.evaluate((b) => b.click())
    await sleep(1200)
    check("two quick clicks on the mask both surge", (await played()).surge - s1 === 2)
    await sleep(1500)
  }

  if (PARTS.includes("peek")) {
    const H = '[data-status="hidden"]'
    const p0 = (await played()).peek
    await page.$eval(`${H} button[aria-label="Peek at this post"]`, (b) => b.click())
    await sleep(600)
    await page.$eval(`${H} button[aria-label="Hide this post again"]`, (b) => b.click())
    await sleep(300)
    await page.$eval(`${H} button[aria-label="Peek at this post"]`, (b) => b.click())
    await sleep(800)
    check("peek twice counts 2 peeks", (await played()).peek - p0 === 2)
  }
  const byStatus = (st) => out.hover.filter((h) => h.status === st)
  for (const st of ["hidden", "shown"]) {
    const h = byStatus(st)
    if (h.length) console.log(`${st}: ${h.length} hovers, face before ${r1(med(h.map((x) => x.before)))} during ${r1(med(h.map((x) => x.during)))} after ${r1(med(h.map((x) => x.after)))} (medians), eye rgb during ${[0, 1, 2].map((k) => r1(med(h.map((x) => x.eyeDuring.rgb[k])))).join(",")}`)
  }
  console.log(JSON.stringify(await played()))
} finally {
  await browser.close()
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 1))
if (fails.length) {
  console.log(`${fails.length} failed`)
  process.exit(1)
}
console.log("all reaction checks passed")
