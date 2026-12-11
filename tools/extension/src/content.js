// Content script entry: picks the adapter for this site, reads the settings and starts the
// shield. Verdicts come from the extension's own service worker over runtime messaging; nothing
// leaves the browser.
(function (g) {
  "use strict";
  const chrome = g.chrome;
  const S = g.SpoilerShieldSettings;
  const A = g.SpoilerShieldAdapters;
  const { Shield } = g.SpoilerShieldCore;

  if (g.__dssStarted) return;   // registered twice (static and extra-host scripts): run once
  g.__dssStarted = true;

  const testSite = g.__DSS_TEST__ ? new URLSearchParams(location.search).get("site") : null;
  const host = S.normHost(location.hostname);
  let shield = null;
  let settings = null;
  let lastKey = "";

  function classify(texts) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "classify", texts, reveal: !!settings.showWord }, (res) => {
        const err = chrome.runtime.lastError;
        if (err || !res || res.error) return reject(new Error((err && err.message) || (res && res.error) || "no answer"));
        resolve(res.results);
      });
    });
  }

  function report(n) {
    try { chrome.runtime.sendMessage({ type: "count", n }, () => void chrome.runtime.lastError); } catch (e) { /* reloaded */ }
  }

  function active(s) {
    return s.enabled && !s.paused.includes(host) && !!A.forHost(host, s, testSite);
  }

  function matchKey(s) {
    return JSON.stringify([active(s), A.forHost(host, s, testSite)?.id, s.mode, ...S.MATCH_KEYS.map((k) => s[k])]);
  }

  function apply(s) {
    settings = s;
    const key = matchKey(s);
    if (key === lastKey) return;
    lastKey = key;
    if (shield) { shield.stop(); shield = null; }
    if (!active(s)) { report(0); return; }
    shield = new Shield({ adapter: A.forHost(host, s, testSite), classify, settings: s, onCount: report });
    shield.start();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === "status") {
      const adapter = settings ? A.forHost(host, settings, testSite) : null;
      reply({
        host, site: adapter ? adapter.id : null, active: !!shield,
        paused: settings ? settings.paused.includes(host) : false, count: shield ? shield.count : 0,
      });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) apply(S.merge(changes.settings.newValue));
  });

  S.load().then(apply);
})(globalThis);
