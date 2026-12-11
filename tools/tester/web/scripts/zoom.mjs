// Close-up of the mask panel at 2x for checking the 3D look.  node scripts/zoom.mjs url out.png
import puppeteer from "puppeteer-core"
const [url, out] = process.argv.slice(2)
const browser = await puppeteer.launch({
  executablePath: "/snap/bin/chromium", headless: "new",
  userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: Number(process.env.DSF || 2) })
await page.goto(url, { waitUntil: "load" })
await page.waitForSelector('[data-mask-state="live"]', { timeout: 90000 })
await new Promise((r) => setTimeout(r, Number(process.env.WAIT || 1500)))
const el = await page.$("[data-mask-state]")
const b = await el.boundingBox()
await page.screenshot({ path: out, clip: { x: b.x + b.width * 0.2, y: b.y + b.height * 0.25, width: b.width * 0.6, height: b.height * 0.42 } })
await browser.close()
