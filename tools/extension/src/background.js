// Service worker: holds the one keyword index the browser needs (rather than one per tab) and
// answers the content scripts' classify requests. Lists are files inside the extension package,
// read with fetch(chrome.runtime.getURL(...)); the extension makes no network requests. With the
// "Cast names" setting on (the default) the source's cast add-on (lists/addons/<source>/cast.json)
// is matched too; a package without that file simply matches the list alone.
import "./settings.js";
import { Engine, STRENGTHS } from "./engine.js";

const S = globalThis.SpoilerShieldSettings;
const EXTRA_SCRIPT_ID = "dss-extra-hosts";
const CONTENT_FILES = ["settings.js", "adapters.js", "shield.js", "content.js"];

let cached = null;   // {key, promise}: one engine at a time keeps memory flat

function engineKey(s) {
  return JSON.stringify([s.source, s.strength, s.size, s.cast, s.extra, s.allow]);
}

async function loadList(source, preset) {
  const r = await fetch(chrome.runtime.getURL(`lists/${source}/${preset}.json`));
  if (!r.ok) throw new Error(`list ${source}/${preset} missing from the package`);
  return r.json();
}

// The add-on file ({n, keywords}), or null when it is not in the package (fail soft).
async function loadAddon(source, name) {
  try {
    const r = await fetch(chrome.runtime.getURL(`lists/addons/${source}/${name}.json`));
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

function engineFor(s) {
  const key = engineKey(s);
  if (!cached || cached.key !== key) {
    const promise = (async () => {
      const [data, cast] = await Promise.all([loadList(s.source, STRENGTHS[s.strength]), s.cast ? loadAddon(s.source, "cast") : null]);
      const addons = cast ? [{ name: "cast", keywords: cast.keywords }] : [];
      return new Engine(data, { size: s.size, extra: s.extra, allow: s.allow, addons });
    })();
    cached = { key, promise };
    promise.catch(() => { if (cached && cached.key === key) cached = null; });
  }
  return cached.promise;
}

async function classify(texts, reveal) {
  const s = await S.load();
  const engine = await engineFor(s);
  const t0 = performance.now();
  const results = engine.classifyAll(texts.map(String), { reveal: !!(reveal && s.showWord) });
  return { results, ms: performance.now() - t0, buildMs: engine.buildMs, size: engine.n };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || typeof msg !== "object") return false;
  if (msg.type === "classify" && Array.isArray(msg.texts)) {
    classify(msg.texts.slice(0, 500), msg.reveal).then(reply, (e) => reply({ error: String(e && e.message || e) }));
    return true;
  }
  if (msg.type === "count" && sender.tab && sender.tab.id != null) {
    const n = Number(msg.n) || 0;
    chrome.action.setBadgeText({ tabId: sender.tab.id, text: n ? String(n > 999 ? "999+" : n) : "" });
    chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: "#8c1414" });
    reply({ ok: true });
    return false;
  }
  if (msg.type === "warm") {
    S.load().then(engineFor).then((e) => reply({ ok: true, buildMs: e.buildMs, size: e.n }), (e) => reply({ error: String(e) }));
    return true;
  }
  return false;
});

// Extra hosts (more Mastodon instances, generic sites) get the same content script, registered
// at run time and only for origins the user granted in the options page.
async function syncExtraHosts() {
  const s = await S.load();
  const hosts = [...s.mastodonHosts, ...(s.genericEnabled ? s.genericHosts : [])].map(S.normHost).filter(Boolean);
  const origins = [...new Set(hosts)].flatMap((h) => [`https://${h}/*`, `https://*.${h}/*`]);
  const granted = [];
  for (const o of origins) {
    if (await chrome.permissions.contains({ origins: [o] })) granted.push(o);
  }
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [EXTRA_SCRIPT_ID] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [EXTRA_SCRIPT_ID] });
  if (granted.length) {
    await chrome.scripting.registerContentScripts([{
      id: EXTRA_SCRIPT_ID, matches: granted, js: CONTENT_FILES, runAt: "document_idle", persistAcrossSessions: true,
    }]);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.settings) return;
  const a = S.merge(changes.settings.oldValue), b = S.merge(changes.settings.newValue);
  if (JSON.stringify([a.mastodonHosts, a.genericHosts, a.genericEnabled]) !== JSON.stringify([b.mastodonHosts, b.genericHosts, b.genericEnabled])) {
    syncExtraHosts().catch(() => {});
  }
});
chrome.permissions.onAdded.addListener(() => syncExtraHosts().catch(() => {}));
chrome.permissions.onRemoved.addListener(() => syncExtraHosts().catch(() => {}));

chrome.runtime.onInstalled.addListener(async () => {
  const got = await chrome.storage.local.get("settings");
  if (!got.settings) await chrome.storage.local.set({ settings: S.merge({}) });
  syncExtraHosts().catch(() => {});
});
