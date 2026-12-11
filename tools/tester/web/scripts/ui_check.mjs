// Behaviour checks for the page without the 3D view (?nogl keeps it fast):
//   node scripts/ui_check.mjs [baseUrl]
// - a first visit (fresh profile) starts in Word list mode and requests nothing from clf/
// - the choice is remembered: pick Smart model, reload, it is still Smart model
// - a real paste (Ctrl+V through the browser's paste command) of three lines offers
//   "Add as 3 separate posts / Add as one post"; both paths add the right number of posts
// - a model download failure (clf/*.onnx aborted) is shown in the controls and the feed, and the
//   feed falls back to the word list in Smart model mode
// - first visit has Cast names on; a saved choice from before the field existed keeps it on; a saved
//   "off" stays off
// - the glance carries the row's status (shown or hidden, for the eye colour) and follows a flip under the pointer
// - hovering any row (hidden or shown) and keyboard-focusing a row changes its background and starts the glance
// - every click of Add post (also with an empty composer, also rapid repeats) and every click on a row
//   sends a surge to the mask
// - the poster dims while a hidden row is hovered (no-WebGL fallback)
// - Both mode with the model still downloading: one reaction to new posts, the late model verdicts
//   as one recheck (the download is held by request interception, then released)
// - Extras: Cast names is on by default, the row's reason names the add-on and never the word, the
//   summary counts it, the chip re-checks the feed at once both ways, Doom reacts (a recheck), and
//   turning it off survives a reload
// Invented posts only; "Show matched words" stays off. The Extras check needs one post that only
// the cast add-on catches: it takes a term from the add-on file in memory, confirms through
// POST /check that the ranked list alone does not hide it, and never prints it.
// PROFILE= sets the Chromium profile folder (snap Chromium may write only below ~/snap/chromium/common/).
import { readFileSync } from "node:fs"
import puppeteer from "puppeteer-core"

const base = process.argv[2] || "http://127.0.0.1:8765/"
const origin = new URL(base).origin
// invented posts: obvious jokes and guesses about the upcoming film, never leaks
const FILMS = [
  "Joke theory: Tobey dies in the third act so Andrew and Tom can argue about it at the funeral.",
  "Got tickets for Friday with my cousins, we are going in costume.",
]
const LINES = [
  "Made my grandmother's lentil soup tonight.",
  "Train cancelled again, finished the crossword.",
  "Garden tomatoes finally ripe.",
]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fails = []
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== undefined ? `  (${detail})` : ""}`)
  if (!ok) fails.push(name)
}
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium",
  headless: "new",
  protocolTimeout: 300000,
  userDataDir: process.env.PROFILE || `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox"],
})
try {
  // ---- first visit in a fresh context: Word list, nothing from clf/
  {
    const ctx = await browser.createBrowserContext()
    const page = await ctx.newPage()
    const clf = []
    page.on("request", (r) => r.url().includes("/clf/") && clf.push(r.url().split("/").pop()))
    await page.setViewport({ width: 1440, height: 900 })
    await page.goto(base + "?nogl", { waitUntil: "networkidle0" })
    const on = await page.$eval('[aria-label="Filter with"] [data-state="on"]', (e) => e.textContent)
    check("first visit starts in Word list", on === "Word list", on)
    const chip0 = await page.$eval('[data-testid="chip-cast"]', (e) => e.getAttribute("aria-pressed")).catch(() => null)
    check("first visit has Cast names on", chip0 === "true", chip0)
    await page.click("#samples")
    await sleep(800)
    check("first visit downloads nothing from clf/", clf.length === 0, clf.join(", ") || "none")
    // remember the choice
    for (const b of await page.$$('[aria-label="Filter with"] button')) if ((await b.evaluate((e) => e.textContent)) === "Smart model") await b.click()
    await sleep(500)
    check("choosing Smart model starts the download", clf.some((u) => u.endsWith(".onnx")), clf.join(", "))
    await page.goto(base + "?nogl", { waitUntil: "load" })
    await sleep(500)
    const on2 = await page.$eval('[aria-label="Filter with"] [data-state="on"]', (e) => e.textContent)
    check("the choice is remembered after a reload", on2 === "Smart model", on2)
    // a choice saved before the cast field existed: Cast names on; a saved "off": off
    await page.evaluate(() => localStorage.setItem("dss.choice", JSON.stringify({ filter: "list", model: "standard", sensitivity: "careful" })))
    await page.goto(base + "?nogl", { waitUntil: "load" })
    await page.waitForSelector('[data-testid="chip-cast"]', { timeout: 10000 }).catch(() => {})
    check("an older saved choice without the field starts with Cast names on", (await page.$eval('[data-testid="chip-cast"]', (e) => e.getAttribute("aria-pressed")).catch(() => null)) === "true")
    await page.evaluate(() => localStorage.setItem("dss.choice", JSON.stringify({ filter: "list", cast: false })))
    await page.goto(base + "?nogl", { waitUntil: "load" })
    await page.waitForSelector('[data-testid="chip-cast"]', { timeout: 10000 }).catch(() => {})
    check("a saved choice with Cast names off stays off", (await page.$eval('[data-testid="chip-cast"]', (e) => e.getAttribute("aria-pressed")).catch(() => null)) === "false")

    // ---- real paste of three lines
    await page.goto(base + "?nogl&filter=list", { waitUntil: "load" })
    await ctx.overridePermissions(origin, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"])
    await page.click("#composer")
    await page.evaluate((t) => navigator.clipboard.writeText(t), LINES.join("\n"))
    await page.keyboard.down("Control")
    await page.keyboard.down("v", { commands: ["Paste"] })
    await page.keyboard.up("v")
    await page.keyboard.up("Control")
    await sleep(300)
    const offer = await page.$eval("#add-separate", (e) => e.textContent).catch(() => null)
    check("a three-line paste offers separate posts", offer === "Add as 3 separate posts", offer)
    check("the offer also has Add as one post", !!(await page.$("#add-one")))
    await page.keyboard.press("Enter")
    await sleep(500)
    check("Enter adds the three lines as three posts", (await page.$$("[data-status]")).length === 3, (await page.$$("[data-status]")).length)
    await page.click("#composer")
    await page.evaluate((t) => navigator.clipboard.writeText(t), LINES.slice(0, 2).join("\n"))
    await page.keyboard.down("Control")
    await page.keyboard.down("v", { commands: ["Paste"] })
    await page.keyboard.up("v")
    await page.keyboard.up("Control")
    await sleep(300)
    await page.click("#add-one")
    await sleep(500)
    check("Add as one post adds one post", (await page.$$("[data-status]")).length === 4, (await page.$$("[data-status]")).length)
    await ctx.close()
  }

  // ---- model download failure in Smart model mode: shown, and the word list takes over
  {
    const ctx = await browser.createBrowserContext()
    const page = await ctx.newPage()
    await page.setRequestInterception(true)
    page.on("request", (r) => (r.url().endsWith(".onnx") ? r.abort("failed") : r.continue()))
    await page.setViewport({ width: 1440, height: 900 })
    await page.goto(`${base}?nogl&filter=smart&strength=maximum_protection&posts=${encodeURIComponent(FILMS.join("|"))}`, { waitUntil: "load" })
    await page.waitForSelector('[data-testid="model-failed"]', { timeout: 60000 }).catch(() => {})
    const help = await page.$eval('[data-testid="smart-help"]', (e) => e.textContent)
    check("controls say the model could not load", /Could not load/.test(help), help)
    check("the feed says the word list is filtering", !!(await page.$('[data-testid="model-failed"]')))
    const hidden = (await page.$$('[data-status="hidden"]')).length
    check("Smart model mode falls back to the word list", hidden >= 1, `${hidden} hidden`)
    check("no score meters while the model is down", (await page.$$('[data-testid="score"]')).length === 0)

    // ---- row hover and keyboard focus
    const row = await page.$('[data-status="hidden"]')
    const bg0 = await row.evaluate((e) => getComputedStyle(e).backgroundColor)
    await row.hover()
    await sleep(300)
    const bg1 = await row.evaluate((e) => getComputedStyle(e).backgroundColor)
    const peekColour = await row.$eval('button[aria-label="Peek at this post"]', (e) => getComputedStyle(e).color)
    const glance = await page.$eval("[data-mask-state]", (e) => e.hasAttribute("data-glance"))
    const filter = await page.$eval("[data-mask-state] > img", (e) => getComputedStyle(e).filter)
    check("hovering a hidden row changes its background", bg0 !== bg1, `${bg0} -> ${bg1}`)
    check("hovering a hidden row starts the glance", glance)
    check("the poster dims during the hover", filter.includes("brightness"), filter)
    await page.mouse.move(700, 40)
    await sleep(500)
    check("leaving ends the glance", !(await page.$eval("[data-mask-state]", (e) => e.hasAttribute("data-glance"))))
    const shownRow = await page.$('[data-status="shown"]')
    check("the feed has a shown row to hover", !!shownRow)
    if (shownRow) {
      await shownRow.hover()
      await sleep(300)
      check("hovering a shown row starts the glance too", await page.$eval("[data-mask-state]", (e) => e.hasAttribute("data-glance")))
      await page.mouse.move(700, 40)
      await sleep(400)
      check("leaving the shown row ends the glance", !(await page.$eval("[data-mask-state]", (e) => e.hasAttribute("data-glance"))))
    }
    void peekColour
    // keyboard: tab until the peek button of a hidden row has focus
    await page.click("#composer")
    let found = false
    for (let i = 0; i < 40 && !found; i++) {
      await page.keyboard.press("Tab")
      found = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Peek at this post")
    }
    check("the peek button is reachable by keyboard", found)
    await sleep(300) // let the focus ring's transition finish
    const kb = await page.$eval("[data-mask-state]", (e) => e.hasAttribute("data-glance"))
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).boxShadow)
    check("keyboard focus in a hidden row starts the glance", kb)
    check("the focused button shows a ring", /oklab\([^)]*\) 0px 0px 0px [1-9]px|rgba?\((?!0, 0, 0, 0)[^)]*\) 0px 0px 0px [1-9]px/.test(ring), ring.match(/[^,]*0px 0px 0px [1-9]px/)?.[0] ?? ring.slice(0, 80))
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab")
      if (await page.evaluate(() => !document.activeElement?.closest("[data-status]"))) break
    }
    await sleep(200)
    check("focus leaving the rows ends the glance", !(await page.$eval("[data-mask-state]", (e) => e.hasAttribute("data-glance"))))
    await ctx.close()
  }

  // ---- Both mode while the model is still downloading: the word list answers and Doom reacts at
  // once; the model's verdicts arrive later as one recheck, never a second "hidden", and the
  // feed-wide reactions (all hidden / none hidden) fire only on the final answer
  {
    const ctx = await browser.createBrowserContext()
    const page = await ctx.newPage()
    await page.setRequestInterception(true)
    const held = []
    page.on("request", (r) => (r.url().endsWith(".onnx") ? held.push(r) : r.continue()))
    await page.setViewport({ width: 1440, height: 900 })
    await page.goto(`${base}?nogl&probe&filter=both&sensitivity=balanced`, { waitUntil: "load" })
    await page.evaluate(() => {
      const B = window.__maskBus
      window.__ev = []
      const op = B.events.push.bind(B.events)
      B.events.push = (...a) => (a.forEach((e) => window.__ev.push(e.type)), op(...a))
    })
    const POSTS = [
      "Made my grandmother's lentil soup tonight.",
      FILMS[1],
      FILMS[0],
      "Total speculation: Wolverine sacrifices himself in the final battle. Not a leak, just vibes.",
    ]
    await page.click("#composer")
    await page.evaluate((t) => {
      const ta = document.querySelector("#composer")
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, t)
      ta.dispatchEvent(new Event("input", { bubbles: true }))
      const dt = new DataTransfer()
      dt.setData("text", t)
      ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }))
    }, POSTS.join("\n"))
    await sleep(200)
    await page.click("#add-separate")
    await page.waitForFunction(() => document.querySelectorAll('[data-status="hidden"]').length > 0, { timeout: 30000 }).catch(() => {})
    await sleep(500)
    const early = await page.evaluate(() => ({ ev: [...window.__ev], hidden: document.querySelectorAll('[data-status="hidden"]').length }))
    check("Both mode while loading: the word list answers at once", early.hidden >= 1, `${early.hidden} hidden, events ${early.ev.join(",")}`)
    check("Both mode while loading: one reaction to the new posts", early.ev.filter((e) => e === "hidden" || e === "shown").length === 1, early.ev.join(","))
    for (const r of held.splice(0)) r.continue()
    page.on("request", () => {})
    await page.waitForFunction(() => {
      const s = [...document.querySelectorAll('[data-testid="score"]')]
      return s.length >= 4 && s.every((e) => /\d/.test(e.textContent))
    }, { timeout: 180000 }).catch(() => {})
    await sleep(500)
    const late = await page.evaluate(() => ({ ev: [...window.__ev], hidden: document.querySelectorAll('[data-status="hidden"]').length }))
    const after = late.ev.slice(early.ev.length)
    check("the model's late verdicts add no second hidden/shown reaction", !after.some((e) => e === "hidden" || e === "shown"), after.join(",") || "none")
    check("late verdicts that change rows arrive as one recheck", late.hidden === early.hidden ? after.filter((e) => e === "recheck").length === 0 : after.filter((e) => e === "recheck").length === 1, `${early.hidden} -> ${late.hidden} hidden, later events ${after.join(",") || "none"}`)
    check("all-hidden / none-hidden fire at most once", late.ev.filter((e) => e === "allHidden").length <= 1 && late.ev.filter((e) => e === "noneHidden").length <= 1, late.ev.join(","))
    await ctx.close()
  }
  // ---- Extras: Cast names chip (server mode, Word list)
  {
    const addonFile = new URL("../../../../exports/addons/avengers_doomsday/official/cast_surnames.json", import.meta.url)
    let post = null
    try {
      const terms = JSON.parse(readFileSync(addonFile, "utf8")).terms.map((t) => t.term)
      for (const t of terms) {
        const cand = `Saw ${t} at the bakery this morning.`
        const ask = async (addons) => (await (await fetch(origin + "/check", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile: "official", preset: "balanced", size: 200, posts: [cand], addons }) })).json()).results[0]
        const off = await ask([])
        const on = await ask(["cast"])
        if (!off.muted && on.muted && on.addon === "cast" && !on.hits.some((h) => "keyword" in h)) {
          post = cand
          break
        }
      }
    } catch {
      post = null
    }
    check("found a post only the cast add-on catches (term not printed)", !!post)
    if (post) {
      const ctx = await browser.createBrowserContext()
      const page = await ctx.newPage()
      const bodies = []
      page.on("request", (r) => r.url().endsWith("/check") && bodies.push(r.postData() || ""))
      await page.setViewport({ width: 1440, height: 900 })
      await page.goto(`${base}?nogl&probe&posts=${encodeURIComponent([LINES[0], post].join("|"))}`, { waitUntil: "networkidle0" })
      await page.waitForSelector("[data-status]")
      const chip = await page.$('[data-testid="chip-cast"]')
      check("Extras shows the Cast names chip", !!chip)
      check("Cast names is on by default", (await chip.evaluate((e) => e.getAttribute("aria-pressed"))) === "true")
      check("the request asks for the cast add-on by default", bodies.some((b) => JSON.parse(b).addons?.includes("cast")))
      check("the add-on post is hidden on a first visit", (await page.$$('[data-status="hidden"]')).length === 1)
      // hover status: red for the hidden row, green for the shown one, and a flip under the pointer keeps the hover
      const G = () => page.evaluate(() => ({ ...window.__maskBus.glance }))
      await (await page.$('[data-status="shown"]')).hover()
      await sleep(200)
      const gs = await G()
      check("hovering a shown row tells the mask it is shown", gs.active && gs.shown === true)
      const hrow = await page.$('[data-status="hidden"]')
      await hrow.hover()
      await sleep(200)
      const gh = await G()
      check("hovering a hidden row tells the mask it is hidden", gh.active && gh.shown === false)
      await page.$eval('[data-testid="chip-cast"]', (e) => e.click()) // no pointer movement
      await page.waitForFunction(() => !document.querySelector('[data-status="hidden"]'), { timeout: 3000 }).catch(() => {})
      await sleep(200)
      const gf = await G()
      check("a hovered row that flips to shown keeps the hover and turns the eyes green", gf.active && gf.shown === true && gf.since === gh.since)
      await page.$eval('[data-testid="chip-cast"]', (e) => e.click())
      await page.waitForFunction(() => !!document.querySelector('[data-status="hidden"]'), { timeout: 3000 }).catch(() => {})
      await sleep(200)
      const gb = await G()
      check("and flipping back to hidden turns them red, same hover", gb.active && gb.shown === false && gb.since === gh.since)
      await page.mouse.move(700, 40)
      await sleep(200)
      const why = await page.$eval('[data-status="hidden"] [data-testid="why"]', (e) => e.textContent.trim()).catch(() => "")
      check("the row's reason is Cast names", why === "Cast names", why === "Cast names" ? why : "other text (not printed)")
      check("the summary counts the add-on catch", (await page.$eval('[data-testid="hidden-count"]', (e) => e.textContent)) === "1")
      await chip.hover()
      await page.waitForSelector('[data-slot="tooltip-content"]', { timeout: 3000 }).catch(() => {})
      const tip = await page.$eval('[data-slot="tooltip-content"]', (e) => e.textContent).catch(() => "")
      check("the chip's tooltip says how many extra words", /Also hides the surnames of the main cast\. [\d,]+ extra words\./.test(tip), tip.trim().replace(/[^\d ]/g, "").trim())
      let t0 = Date.now()
      await chip.click()
      await page.waitForFunction(() => document.querySelectorAll('[data-status="hidden"]').length === 0, { timeout: 3000 }).catch(() => {})
      check("turning Cast names off re-checks the feed at once", (await page.$$('[data-status="hidden"]')).length === 0, `${Date.now() - t0} ms`)
      await page.goto(`${base}?nogl&probe&posts=${encodeURIComponent([LINES[0], post].join("|"))}`, { waitUntil: "networkidle0" })
      await page.waitForSelector("[data-status]")
      check("Cast names off is remembered after a reload", (await page.$eval('[data-testid="chip-cast"]', (e) => e.getAttribute("aria-pressed"))) === "false")
      check("and the post is shown", (await page.$$('[data-status="hidden"]')).length === 0)
      await page.evaluate(() => {
        window.__ev = []
        const B = window.__maskBus
        const op = B.events.push.bind(B.events)
        B.events.push = (...a) => (a.forEach((e) => window.__ev.push(e.type)), op(...a))
      })
      t0 = Date.now()
      await page.click('[data-testid="chip-cast"]')
      await page.waitForFunction(() => document.querySelectorAll('[data-status="hidden"]').length === 1, { timeout: 3000 }).catch(() => {})
      check("turning it on again hides the post at once", (await page.$$('[data-status="hidden"]')).length === 1, `${Date.now() - t0} ms`)
      const ev = await page.evaluate(() => window.__ev)
      check("Doom reacts to the add-on hide like any hide", ev.includes("recheck"), ev.join(","))

      // clicks: every Add post click and every row click sends a surge (no cooldown on the page side)
      await page.evaluate(() => (window.__ev = []))
      await page.click("#add") // empty composer
      await page.click("#composer")
      await page.keyboard.type("Lentils again.")
      await page.click("#add")
      await page.$eval("#add", (b) => { b.click(); b.click(); b.click() }) // rapid repeats
      await sleep(300)
      await page.click('[data-status="shown"] p')
      await page.click('[data-status="hidden"] [data-testid="why"]')
      await sleep(300)
      const surges = (await page.evaluate(() => window.__ev)).filter((e) => e === "surge").length
      check("every Add post click and row click sends a surge", surges === 7, `${surges} surges for 7 clicks`)
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
if (fails.length) {
  console.log(`${fails.length} failed`)
  process.exit(1)
}
console.log("all UI checks passed")
