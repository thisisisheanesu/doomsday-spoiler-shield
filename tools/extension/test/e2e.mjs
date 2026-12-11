// End-to-end run in Chromium: loads dist-test/ (built with --test: the invented test list in place
// of the real lists), opens every fixture page from a local server, and checks that the expected
// posts are hidden, the count updates, new and edited posts are caught, and "show anyway" works.
// Also times the real lists inside the service worker (times and sizes only, never words),
// watches for network requests, and takes two screenshots.
//
//   node tools/extension/build.mjs --test && node tools/extension/test/e2e.mjs
//
// One headless Chromium, closed at the end. Snap Chromium can only write under
// ~/snap/chromium/common, so the profile and the screenshots' scratch copies live there.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { EXT, HERE } from "./paths.mjs";

const CHROME = process.env.CHROME || "/snap/bin/chromium";
const DIST = join(EXT, "dist-test");
const PROFILE = join(homedir(), "snap", "chromium", "common", "dss-e2e-profile");
const SHOTS = join(EXT, "test", "screenshots");
const PORT_DEBUG = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FIXTURES = {
  x: "x", bluesky: "bluesky", threads: "threads", reddit: "reddit", "old-reddit": "reddit",
  youtube: "youtube", mastodon: "mastodon", tiktok: "tiktok", instagram: "instagram", generic: "generic",
};

// ------------------------------------------------------------------ fixture server
function serve() {
  const root = join(HERE, "fixtures");
  const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".json": "application/json" };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
    const file = join(root, path || "index.html");
    if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// ------------------------------------------------------------------ minimal CDP client
class CDP {
  static async connect(url) {
    const c = new CDP();
    c.ws = new WebSocket(url);
    c.id = 0; c.pending = new Map(); c.handlers = [];
    c.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && c.pending.has(m.id)) {
        const { resolve, reject } = c.pending.get(m.id);
        c.pending.delete(m.id);
        if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
      } else if (m.method) for (const h of c.handlers) h(m);
    };
    await new Promise((r, j) => { c.ws.onopen = r; c.ws.onerror = j; });
    return c;
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(fn) { this.handlers.push(fn); }
}

async function evaluate(cdp, sessionId, expression) {
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

async function waitFor(fn, ms = 5000, step = 100) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    last = await fn();
    if (last) return last;
    await sleep(step);
  }
  return last;
}

// ------------------------------------------------------------------ run
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
}

async function main() {
  if (!existsSync(join(DIST, "testmode.js"))) throw new Error("build the test build first: node tools/extension/build.mjs --test");
  mkdirSync(SHOTS, { recursive: true });
  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;

  const chrome = spawn(CHROME, [
    "--headless=new", `--remote-debugging-port=${PORT_DEBUG}`, `--user-data-dir=${PROFILE}`,
    `--load-extension=${DIST}`, `--disable-extensions-except=${DIST}`,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1200,900",
    "--disable-background-networking", "--disable-component-update", "--disable-sync", "--metrics-recording-only",
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  chrome.stderr.on("data", (d) => { stderr += d; });

  try {
    const ver = await waitFor(async () => {
      try { return await (await fetch(`http://127.0.0.1:${PORT_DEBUG}/json/version`)).json(); } catch { return null; }
    }, 20000, 250);
    if (!ver) throw new Error("Chromium did not start: " + stderr.slice(-500));
    console.log(`browser: ${ver.Browser}`);
    const cdp = await CDP.connect(ver.webSocketDebuggerUrl);
    await cdp.send("Target.setDiscoverTargets", { discover: true });

    // the extension's service worker. Match it by extension id, not just "any chrome-extension://
    // worker": Chromium 158 also runs built-in component extensions with their own service
    // workers (one is thunk.js, another is also called background.js), and either can be listed
    // first. An unpacked extension's id is derived from its absolute path (SHA-256, first 32 hex
    // digits written with the letters a to p).
    const extIdWanted = [...createHash("sha256").update(realpathSync(DIST)).digest("hex").slice(0, 32)]
      .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
    const sw = await waitFor(async () => {
      const { targetInfos } = await cdp.send("Target.getTargets");
      return targetInfos.find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${extIdWanted}/`));
    }, 10000, 200);
    {
      const { targetInfos } = await cdp.send("Target.getTargets");
      const others = targetInfos.filter((t) => t.type === "service_worker" && t.url.startsWith("chrome-extension://") && !t.url.startsWith(`chrome-extension://${extIdWanted}/`));
      if (others.length) console.log(`(ignored ${others.length} built-in extension service worker(s): ${others.map((t) => new URL(t.url).pathname).join(", ")})`);
    }
    check("extension loads (service worker running)", !!sw, sw ? sw.url.replace(/^chrome-extension:\/\/[a-p]+/, "chrome-extension://<id>") : "no service worker");
    if (!sw) throw new Error("extension did not load; see README: fall back to fixture injection");
    const extId = new URL(sw.url).host;
    const { sessionId: swS } = await cdp.send("Target.attachToTarget", { targetId: sw.targetId, flatten: true });
    await cdp.send("Runtime.enable", {}, swS);
    await cdp.send("Runtime.runIfWaitingForDebugger", {}, swS).catch(() => {});
    const ready = await waitFor(() => evaluate(cdp, swS, `typeof chrome !== "undefined" && !!chrome.storage && typeof SpoilerShieldSettings`).catch((e) => String(e.message).slice(0, 80)), 5000, 200);
    if (ready !== "object") console.log("service worker context:", ready);

    // network watch on the service worker: only chrome-extension:// requests are allowed
    const swRequests = [];
    await cdp.send("Network.enable", {}, swS).catch(() => {});
    cdp.on((m) => { if (m.sessionId === swS && m.method === "Network.requestWillBeSent") swRequests.push(m.params.request.url); });

    await evaluate(cdp, swS, `chrome.storage.local.set({ settings: SpoilerShieldSettings.merge({ size: 1000 }) }).then(() => true)`);

    // one page target, reused for every fixture
    const { targetId: pageId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId: pg } = await cdp.send("Target.attachToTarget", { targetId: pageId, flatten: true });
    await cdp.send("Page.enable", {}, pg);
    await cdp.send("Runtime.enable", {}, pg);
    await cdp.send("Network.enable", {}, pg);
    const pageRequests = [];
    cdp.on((m) => { if (m.sessionId === pg && m.method === "Network.requestWillBeSent") pageRequests.push(m.params.request.url); });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 1100, deviceScaleFactor: 1, mobile: false }, pg);


    const STATE = `(() => {
      const exp = [...document.querySelectorAll("[data-expect]")];
      const hidden = (el) => !!el.closest("[data-dss-hidden]");
      return {
        wrong: exp.filter((el) => (el.dataset.expect === "hide") !== hidden(el)).map((el) => el.dataset.expect + ": " + el.textContent.trim().slice(0, 50)),
        hide: exp.filter((el) => el.dataset.expect === "hide").length,
        hidden: document.querySelectorAll("[data-dss-hidden]").length,
        placards: document.querySelectorAll("[data-dss-placard]").length,
      };
    })()`;

    for (const [name, site] of Object.entries(FIXTURES)) {
      await cdp.send("Page.navigate", { url: `${base}/${name}.html?site=${site}` }, pg);
      const st = await waitFor(async () => {
        const s = await evaluate(cdp, pg, STATE).catch(() => null);
        return s && s.hidden === s.hide && s.wrong.length === 0 ? s : null;
      }, 6000, 100) || await evaluate(cdp, pg, STATE);
      check(`fixture ${name}: expected posts hidden in Chromium`, st.wrong.length === 0 && st.hidden === st.hide,
        `${st.hidden}/${st.hide} hidden, ${st.placards} placards${st.wrong.length ? "; wrong: " + st.wrong.join(" | ") : ""}`);
    }

    // X: count, dynamic posts, edited posts, show anyway
    await cdp.send("Page.navigate", { url: `${base}/x.html?site=x` }, pg);
    await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 4);
    // tab.url needs the tabs permission, which the extension does not ask for: find the tab by asking
    // each content script for its status instead.
    const tabId = await evaluate(cdp, swS, `chrome.tabs.query({}).then(async (tabs) => {
      for (const t of tabs) { try { const s = await chrome.tabs.sendMessage(t.id, { type: "status" }); if (s && s.site === "x") return t.id; } catch (e) {} }
      return null; })`);
    const status1 = await evaluate(cdp, swS, `chrome.tabs.sendMessage(${tabId}, { type: "status" })`);
    check("count reported to the popup", status1 && status1.count === 4 && status1.active, JSON.stringify(status1));
    const badge1 = await waitFor(() => evaluate(cdp, swS, `chrome.action.getBadgeText({ tabId: ${tabId} })`).then((b) => b === "4" && b));
    check("badge shows the count", badge1 === "4", `badge "${badge1}"`);

    await evaluate(cdp, pg, `(() => {
      const list = document.querySelector('[aria-label="Timeline: Your Home Timeline"]');
      const cell = document.createElement("div");
      cell.setAttribute("data-testid", "cellInnerDiv");
      cell.innerHTML = '<article data-testid="tweet" data-expect="hide"><div data-testid="User-Name">New</div><div data-testid="tweetText"><span>Fresh sourdough out of the oven.</span></div></article>';
      list.append(cell);
      const cell2 = document.createElement("div");
      cell2.setAttribute("data-testid", "cellInnerDiv");
      cell2.innerHTML = '<article data-testid="tweet" data-expect="show"><div data-testid="tweetText"><span>Just a walk in the park.</span></div></article>';
      list.append(cell2);
      return true;
    })()`);
    const t0 = Date.now();
    const dyn = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 5, 3000, 20);
    check("new post added after load is caught (MutationObserver)", !!dyn, `${Date.now() - t0} ms`);

    // edit a shown post's text in place: it must be re-checked
    await evaluate(cdp, pg, `(() => { const s = document.querySelectorAll('article[data-testid="tweet"]')[1].querySelector('[data-testid="tweetText"] span'); s.textContent = "Lunch was a crossword puzzle of leftovers."; return true; })()`);
    const edited = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 6, 3000, 20);
    check("edited post text is re-checked and hidden", !!edited);
    // and edit a hidden post to something innocent: it comes back
    await evaluate(cdp, pg, `(() => { const s = document.querySelectorAll('article[data-testid="tweet"]')[1].querySelector('[data-testid="tweetText"] span'); s.textContent = "Lunch was leftovers."; return true; })()`);
    const back = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 5, 3000, 20);
    check("edited hidden post with innocent text is shown again", !!back);
    const status2 = await evaluate(cdp, swS, `chrome.tabs.sendMessage(${tabId}, { type: "status" })`);
    check("count updates with new confiscations", status2.count === 6, `count ${status2.count} (posts confiscated since load, including one later cleared)`);

    // screenshot of the timeline with placards (invented posts, invented list)
    await sleep(300);
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" }, pg);
    writeFileSync(join(SHOTS, "fixture-timeline.png"), Buffer.from(shot.data, "base64"));

    // show anyway: the placard's shadow root is closed, so click its button by position
    const rect = await evaluate(cdp, pg, `(() => { const p = document.querySelector("[data-dss-placard]"); p.scrollIntoView(); const r = p.getBoundingClientRect(); return { x: r.right, y: r.top + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await cdp.send("Input.dispatchMouseEvent", { type, x: rect.x - 40, y: rect.y, button: "left", clickCount: 1 }, pg);
    }
    const shown = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 4, 2000, 20);
    check("show anyway reveals just that post", !!shown);

    // remove mode, then pause on this site, then off
    await evaluate(cdp, swS, `SpoilerShieldSettings.save({ mode: "remove" }).then(() => true)`);
    const removed = await waitFor(async () => { const s = await evaluate(cdp, pg, STATE); return s.placards === 0 && s.hidden === 5 && s; }, 3000);
    check("remove mode: hidden without placards", !!removed);
    await evaluate(cdp, swS, `SpoilerShieldSettings.save({ mode: "collapse", paused: ["127.0.0.1"] }).then(() => true)`);
    const paused = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 0, 3000);
    check("pause on this site restores every post", !!paused);
    await evaluate(cdp, swS, `SpoilerShieldSettings.save({ paused: [] }).then(() => true)`);
    const resumed = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 5, 3000);
    check("resuming hides them again", !!resumed);

    // Cast names (on by default): a post naming an invented cast member from the test build's
    // invented add-on (test/fixtures/tiny-cast.json) is hidden, and its placard gives the reason
    // without the word. The placard's shadow root is closed, so read it through CDP's DOM domain.
    const castDefault = await evaluate(cdp, swS, `chrome.storage.local.get("settings").then((g) => SpoilerShieldSettings.merge(g.settings).cast)`);
    check("Cast names is on by default", castDefault === true);
    await evaluate(cdp, pg, `(() => {
      const list = document.querySelector('[aria-label="Timeline: Your Home Timeline"]');
      const cell = document.createElement("div");
      cell.id = "dss-cast-cell";
      cell.setAttribute("data-testid", "cellInnerDiv");
      cell.innerHTML = '<article data-testid="tweet" data-expect="hide"><div data-testid="tweetText"><span>Spotted Quillfeather outside the cinema.</span></div></article>';
      list.append(cell);
      return true;
    })()`);
    const castHidden = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 6, 3000, 20);
    check("Cast names: a post naming the (invented) cast is hidden", !!castHidden);
    const placardText = await (async () => {
      const { root } = await cdp.send("DOM.getDocument", { depth: 0 }, pg);
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#dss-cast-cell [data-dss-placard]" }, pg);
      if (!nodeId) return "";
      const { node } = await cdp.send("DOM.describeNode", { nodeId, depth: -1, pierce: true }, pg);
      const texts = [];
      const walk = (n) => {
        if (n.nodeType === 3 && n.parentNodeName !== "STYLE") texts.push(n.nodeValue);
        for (const c of [...(n.shadowRoots || []), ...(n.children || [])]) { c.parentNodeName = n.nodeName; walk(c); }
      };
      walk(node);
      return texts.join(" ");
    })();
    check("Cast names: the placard names the reason, not the word",
      /hidden by the Spoiler Shield: Cast names\./.test(placardText) && !/Quillfeather/.test(placardText),
      /Cast names/.test(placardText) ? "reason shown" : "no reason on the placard");
    await evaluate(cdp, swS, `SpoilerShieldSettings.save({ cast: false }).then(() => true)`);
    const castOff = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 5, 3000);
    check("Cast names off: that post is shown again, list matches stay hidden", !!castOff);
    await evaluate(cdp, swS, `SpoilerShieldSettings.save({ cast: true }).then(() => true)`);
    const castOn = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 6, 3000);
    check("Cast names back on: hidden again", !!castOn);

    // popup screenshot, pointed at the fixture tab
    const { targetId: popId } = await cdp.send("Target.createTarget", { url: `chrome-extension://${extId}/popup.html?tab=${tabId}` });
    const { sessionId: pop } = await cdp.send("Target.attachToTarget", { targetId: popId, flatten: true });
    await cdp.send("Page.enable", {}, pop);
    await cdp.send("Runtime.enable", {}, pop);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 340, height: 600, deviceScaleFactor: 2, mobile: false }, pop);
    await waitFor(() => evaluate(cdp, pop, `document.fonts.ready.then(() => document.getElementById("count").textContent !== "0")`), 4000);
    const h = await evaluate(cdp, pop, `Math.ceil(document.body.getBoundingClientRect().height)`);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 340, height: h, deviceScaleFactor: 2, mobile: false }, pop);
    await sleep(200);
    const popText = await evaluate(cdp, pop, `document.getElementById("count").textContent + " " + document.getElementById("count-label").textContent`);
    check("popup shows this page's count", /^\d+ posts? confiscated on this page$/.test(popText) && !popText.startsWith("0"), popText);
    const pshot = await cdp.send("Page.captureScreenshot", { format: "png" }, pop);
    writeFileSync(join(SHOTS, "popup.png"), Buffer.from(pshot.data, "base64"));

    // popup controls write the settings
    await evaluate(cdp, pop, `document.querySelector('input[name="strength"][value="relentless"]').click(), true`);
    const saved = await waitFor(() => evaluate(cdp, swS, `chrome.storage.local.get("settings").then((g) => g.settings.strength === "relentless")`), 2000);
    check("popup strength control saves the setting", !!saved);

    // options page renders and saves
    const { targetId: optId } = await cdp.send("Target.createTarget", { url: `chrome-extension://${extId}/options.html` });
    const { sessionId: opt } = await cdp.send("Target.attachToTarget", { targetId: optId, flatten: true });
    await cdp.send("Runtime.enable", {}, opt);
    await sleep(500);
    const castBox = await evaluate(cdp, opt, `(() => { const c = document.getElementById("cast"); return c ? { checked: c.checked, label: c.closest("label").querySelector("b").textContent } : null; })()`);
    check("options page has the Cast names checkbox, ticked by default", castBox && castBox.checked === true && castBox.label === "Cast names", JSON.stringify(castBox));
    await evaluate(cdp, opt, `(() => { document.getElementById("extra").value = "garden gnome"; document.getElementById("cast").checked = false; document.getElementById("save").click(); return true; })()`);
    const optSaved = await waitFor(() => evaluate(cdp, swS, `chrome.storage.local.get("settings").then((g) => g.settings.extra.includes("garden gnome") && g.settings.cast === false)`), 2000);
    check("options page saves extra words and the Cast names switch", !!optSaved);
    const castOffPage = await waitFor(async () => (await evaluate(cdp, pg, STATE)).hidden === 5, 3000);
    check("unticking Cast names in the options shows the cast post again", !!castOffPage);
    await evaluate(cdp, opt, `(() => { document.getElementById("cast").checked = true; document.getElementById("save").click(); return true; })()`);
    const castBack = await waitFor(() => evaluate(cdp, swS, `chrome.storage.local.get("settings").then((g) => g.settings.cast === true)`), 2000);
    check("ticking it again saves cast on", !!castBack);
    await cdp.send("Target.closeTarget", { targetId: optId });
    await cdp.send("Target.closeTarget", { targetId: popId });

    // in-browser timing of the real lists (numbers only). Service workers forbid import(), so this
    // runs in an extension page of the same browser, which loads engine.js the same way.
    const { targetId: perfId } = await cdp.send("Target.createTarget", { url: `chrome-extension://${extId}/options.html` });
    const { sessionId: perfS } = await cdp.send("Target.attachToTarget", { targetId: perfId, flatten: true });
    await cdp.send("Runtime.enable", {}, perfS);
    await sleep(500);
    await cdp.send("HeapProfiler.collectGarbage", {}, perfS);
    const heap0 = await cdp.send("Runtime.getHeapUsage", {}, perfS);
    const perf = await evaluate(cdp, perfS, `(async () => {
      const { Engine } = await import("./engine.js");
      const words = "the train was late again so i read the whole paper on the platform my sister made soup tonight and it was perfect anyone else watching the rain from a cafe window garden tomatoes finally ripe meeting moved to thursday new running shoes feel great the dog stole a sock again".split(" ");
      let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const posts = Array.from({ length: 2000 }, () => Array.from({ length: 8 + Math.floor(rnd() * 30) }, () => words[Math.floor(rnd() * words.length)]).join(" ") + (rnd() < .2 ? " #weekend https://example.com/x" : ""));
      const out = {};
      const t0 = performance.now();
      const data = await (await fetch(chrome.runtime.getURL("lists-real/official/balanced.json"))).json();
      out.loadMs = performance.now() - t0;
      for (const size of [200, 1000, 100000]) {
        const e = new Engine(data, { size });
        for (const p of posts.slice(0, 200)) e.classify(p);
        // the page clock is coarse (100 us), so time batches of 20 posts and divide
        const times = [];
        for (let r = 0; r < 3; r++) for (let i = 0; i < posts.length; i += 20) {
          const a = performance.now(); for (let j = i; j < i + 20; j++) e.classify(posts[j]); times.push((performance.now() - a) / 20);
        }
        times.sort((a, b) => a - b);
        out[size] = { buildMs: e.buildMs, medianMs: times[times.length >> 1], p95Ms: times[Math.floor(times.length * .95)], blocked: posts.filter((p) => e.classify(p).blocked).length };
        globalThis.__keep = e;
      }
      return out;
    })()`);
    await cdp.send("HeapProfiler.collectGarbage", {}, perfS);
    const heap = await cdp.send("Runtime.getHeapUsage", {}, perfS);
    await cdp.send("Target.closeTarget", { targetId: perfId });
    console.log("in-browser timing (official/balanced, 2,000 synthetic posts):");
    console.log(`  list fetch+parse ${perf.loadMs.toFixed(0)} ms`);
    for (const size of [200, 1000, 100000]) {
      const p = perf[size];
      console.log(`  size ${size}: build ${p.buildMs.toFixed(1)} ms, median ${(p.medianMs * 1000).toFixed(1)} us/post, p95 ${(p.p95Ms * 1000).toFixed(1)} us/post (batches of 20)`);
    }
    perf.heapBaseMB = heap0.usedSize / 1e6;
    perf.heapWithIndexMB = heap.usedSize / 1e6;
    console.log(`  JS heap: ${(heap0.usedSize / 1e6).toFixed(1)} MB before, ${(heap.usedSize / 1e6).toFixed(1)} MB with the parsed list and the 100,000-word index held`);
    check("median under 5 ms per post at 100,000 words", perf[100000].medianMs < 5, `${(perf[100000].medianMs * 1000).toFixed(1)} us`);

    // end-to-end latency: content script -> service worker -> verdict, 100 posts, real list size 1000
    const external = [...swRequests, ...pageRequests].filter((u) => !u.startsWith("chrome-extension://") && !u.startsWith(base) && !u.startsWith("data:"));
    check("no network requests other than the extension's own files and the local fixtures", external.length === 0, external.slice(0, 3).join(", "));
    writeFileSync(join(SHOTS, "e2e-perf.json"), JSON.stringify(perf, null, 1));
  } finally {
    chrome.kill("SIGTERM");
    await sleep(800);
    if (chrome.exitCode === null) chrome.kill("SIGKILL");
    server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\ne2e: ${results.length - failed.length}/${results.length} checks passed; screenshots in ${SHOTS}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
