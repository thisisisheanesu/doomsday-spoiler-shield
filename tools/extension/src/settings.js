// Settings shared by the content script, service worker, popup and options page. A plain script
// (content scripts cannot be ES modules): it defines globalThis.SpoilerShieldSettings.
(function (g) {
  "use strict";

  // Sites with a built-in adapter. `on` is the default; Instagram is off by default because its
  // markup has no stable post attributes (see README, selector table).
  const SITES = [
    { id: "x", label: "X (Twitter)", on: true },
    { id: "bluesky", label: "Bluesky", on: true },
    { id: "threads", label: "Threads", on: true },
    { id: "reddit", label: "Reddit", on: true },
    { id: "youtube", label: "YouTube (titles and comments)", on: true },
    { id: "mastodon", label: "Mastodon", on: true },
    { id: "tiktok", label: "TikTok", on: true },
    { id: "instagram", label: "Instagram (experimental)", on: false },
  ];

  const STRENGTH_LABELS = {
    gentle: "Gentle", standard: "Standard", relentless: "Relentless", minimal: "Minimal",
  };
  const SIZES = [200, 1000, 100000];

  const DEFAULTS = {
    enabled: true,
    strength: "standard",        // gentle | standard | relentless | minimal
    size: 1000,                  // 200 | 1000 | 100000 (everything)
    source: "official",          // official (marketing included) | blind (franchise knowledge only)
    mode: "collapse",            // collapse (placard) | remove (display: none)
    showWord: false,             // reveals film-specific terms on placards
    cast: true,                  // the "Cast names" add-on: cast surnames and short character names
    sites: Object.fromEntries(SITES.map((s) => [s.id, s.on])),
    paused: [],                  // host names paused from the popup
    mastodonHosts: [],           // extra Mastodon instances, e.g. "fosstodon.org"
    genericEnabled: false,       // generic adapter for the hosts below
    genericHosts: [],
    extra: [],                   // the user's own words: always hide
    allow: [],                   // never hide because of these list entries
    offAfter: "2027-01-31",      // the popup suggests turning the shield off after this date
  };

  function merge(stored) {
    const s = Object.assign({}, DEFAULTS, stored || {});
    s.sites = Object.assign({}, DEFAULTS.sites, (stored && stored.sites) || {});
    for (const k of ["paused", "mastodonHosts", "genericHosts", "extra", "allow"]) {
      if (!Array.isArray(s[k])) s[k] = [];
    }
    if (!STRENGTH_LABELS[s.strength]) s.strength = DEFAULTS.strength;
    if (!(Number(s.size) > 0)) s.size = DEFAULTS.size;
    if (s.source !== "official" && s.source !== "blind") s.source = DEFAULTS.source;
    if (s.mode !== "collapse" && s.mode !== "remove") s.mode = DEFAULTS.mode;
    // settings saved before the field existed start with it on; a saved false stays off
    if (typeof s.cast !== "boolean") s.cast = DEFAULTS.cast;
    return s;
  }

  // The keys that change what is matched (a change means every post is checked again).
  const MATCH_KEYS = ["enabled", "strength", "size", "source", "cast", "extra", "allow", "showWord"];

  function normHost(h) {
    return String(h || "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/:].*$/, "").replace(/^www\./, "");
  }

  function splitLines(text) {
    return String(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }

  function pastOffDate(s, today) {
    if (!s.offAfter) return false;
    const d = today || new Date().toISOString().slice(0, 10);
    return d > s.offAfter;
  }

  async function load() {
    const got = await g.chrome.storage.local.get("settings");
    return merge(got.settings);
  }

  async function save(patch) {
    const cur = await load();
    const next = merge(Object.assign({}, cur, patch));
    await g.chrome.storage.local.set({ settings: next });
    return next;
  }

  g.SpoilerShieldSettings = {
    SITES, SIZES, STRENGTH_LABELS, DEFAULTS, MATCH_KEYS, merge, normHost, splitLines, pastOffDate, load, save,
  };
})(globalThis);
