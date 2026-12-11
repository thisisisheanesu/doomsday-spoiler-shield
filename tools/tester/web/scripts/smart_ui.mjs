import puppeteer from "puppeteer-core"
const posts = ["Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.","Rewatched Jurassic Park with my nephew and he hid behind the sofa for the kitchen scene."]
const b = await puppeteer.launch({ executablePath: "/snap/bin/chromium", headless: "new", userDataDir: `${process.env.HOME}/snap/chromium/common/pp-profile`, args: ["--no-sandbox"] })
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 })
const base = process.argv[2] || "http://127.0.0.1:8765/"
await p.goto(`${base}?nogl&still&filter=smart&model=lite&posts=${encodeURIComponent(posts.join("|"))}`, { waitUntil: "load" })
await p.waitForSelector('[data-status="shown"],[data-status="hidden"]')
for (const label of ["Lite", "Standard"]) {
  const btns = await p.$$('[aria-label="Model"] button')
  for (const bt of btns) if ((await bt.evaluate((e) => e.textContent)).startsWith(label)) await bt.click()
  await p.waitForFunction(() => !/Loading/.test(document.querySelector('[data-testid="smart-help"]')?.textContent || "Loading"), { timeout: 120000 })
  await new Promise((r) => setTimeout(r, 2000))
  await p.waitForFunction(() => { const s = [...document.querySelectorAll('[data-testid="score"]')]; return s.length && s.every((e) => /\d/.test(e.textContent)) }, { timeout: 120000 })
  console.log(label, await p.$$eval('[data-status]', (es) => es.map((e) => e.dataset.status)), await p.$$eval('[data-testid="score"]', (es) => es.map((e) => e.textContent.trim())), await p.$eval('[data-testid="smart-help"]', (e) => e.textContent))
}
await b.close()
