// Screenshots with the smart filter on (invented posts about everyday life and pre-2026 films;
// "Show matched words" stays off).
//   TAG=after node scripts/smart_shots.mjs [baseUrl] [model]
// Writes <tag>-smart-<w>x<h>.png and <tag>-smart-advanced-1440x900.png to
// ~/snap/chromium/common/shots/ (the only place snap Chromium may write).
import puppeteer from "puppeteer-core"

const base = process.argv[2] || "http://127.0.0.1:8765/"
const model = process.argv[3] || "standard"
const tag = process.env.TAG || "s"
const out = `${process.env.HOME}/snap/chromium/common/shots`
const POSTS = [
  "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
  "Train cancelled again. Finished the crossword, started a novel, still on the platform.",
  "Rewatched Jurassic Park with my nephew and he hid behind the sofa for the kitchen scene.",
  "Avengers: Endgame came out in 2019 and the final battle still gives me chills.",
  "Iron Man from 2008 still has the best garage workshop scenes.",
  "Our book club picked a mystery novel and nobody guessed the twist.",
  "Toy Story 3's incinerator scene still wrecks me every time.",
]
const filter = process.env.FILTER || "both"
const extra = process.env.SENS ? `&sensitivity=${process.env.SENS}` : ""
const url = `${base}?nogl&still&filter=${filter}&model=${model}${extra}&posts=${encodeURIComponent(POSTS.join("|"))}`
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium",
  headless: "new",
  protocolTimeout: 600000,
  userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox"],
})
const ready = (p) =>
  p.waitForFunction(
    (f) => {
      const s = [...document.querySelectorAll('[data-testid="score"]')]
      const help = document.querySelector('[data-testid="smart-help"]')?.textContent || ""
      if (f === "list") return document.querySelectorAll('[data-status="shown"],[data-status="hidden"]').length > 0
      return !/Loading/.test(help) && s.length > 0 && s.every((e) => /\d/.test(e.textContent))
    },
    { timeout: 180000 },
    filter,
  )
try {
  for (const [w, h] of [[1440, 900], [1280, 720], [390, 844]]) {
    const page = await browser.newPage()
    await page.setViewport({ width: w, height: h })
    await page.goto(url, { waitUntil: "load" })
    await ready(page)
    await new Promise((r) => setTimeout(r, 1500))
    const fits = await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)
    await page.screenshot({ path: `${out}/${tag}-${filter}${extra ? "-" + process.env.SENS : ""}-${w}x${h}.png`, fullPage: w < 1024 })
    console.log(`${tag}-${filter}-${w}x${h}.png  fits one screen: ${fits}`)
    if (w === 1440) {
      await page.click('[data-testid="advanced-trigger"]').catch(() => page.click('button:has(svg.lucide-sliders-horizontal)'))
      await page.waitForSelector('[data-testid="advanced"]')
      await new Promise((r) => setTimeout(r, 400))
      await page.screenshot({ path: `${out}/${tag}-${filter}-advanced-1440x900.png` })
      console.log(`${tag}-${filter}-advanced-1440x900.png`)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
