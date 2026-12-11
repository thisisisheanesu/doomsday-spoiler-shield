// Options page: read the settings into the form, save them back, and ask for host permission
// for any extra Mastodon servers or generic sites (only those origins, only on Save).
(async function () {
  "use strict";
  const S = globalThis.SpoilerShieldSettings;
  const $ = (id) => document.getElementById(id);
  let settings = await S.load();

  const sitesBox = $("sites");
  for (const site of S.SITES) {
    const label = document.createElement("label");
    label.className = "opt";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.site = site.id;
    const b = document.createElement("b");
    b.textContent = site.label;
    label.append(input, b);
    sitesBox.append(label);
  }

  function fill(s) {
    for (const r of document.querySelectorAll('input[name="source"]')) r.checked = r.value === s.source;
    for (const r of document.querySelectorAll('input[name="mode"]')) r.checked = r.value === s.mode;
    $("strength").value = s.strength;
    $("size").value = String(s.size);
    if ($("size").value !== String(s.size)) $("size").value = "1000";
    for (const c of sitesBox.querySelectorAll("input[data-site]")) c.checked = s.sites[c.dataset.site] !== false;
    $("mastodon-hosts").value = s.mastodonHosts.join("\n");
    $("generic-enabled").checked = s.genericEnabled;
    $("generic-hosts").value = s.genericHosts.join("\n");
    $("show-word").checked = s.showWord;
    $("cast").checked = s.cast;
    $("extra").value = s.extra.join("\n");
    $("allow").value = s.allow.join("\n");
    $("off-after").value = s.offAfter || "";
  }

  function read() {
    const sites = {};
    for (const c of sitesBox.querySelectorAll("input[data-site]")) sites[c.dataset.site] = c.checked;
    const hosts = (id) => [...new Set(S.splitLines($(id).value).map(S.normHost).filter(Boolean))];
    return {
      source: document.querySelector('input[name="source"]:checked')?.value || "official",
      mode: document.querySelector('input[name="mode"]:checked')?.value || "collapse",
      strength: $("strength").value,
      size: Number($("size").value),
      sites,
      mastodonHosts: hosts("mastodon-hosts"),
      genericEnabled: $("generic-enabled").checked,
      genericHosts: hosts("generic-hosts"),
      showWord: $("show-word").checked,
      cast: $("cast").checked,
      extra: S.splitLines($("extra").value),
      allow: S.splitLines($("allow").value),
      offAfter: $("off-after").value || "",
    };
  }

  $("save").addEventListener("click", async () => {
    const next = read();
    const hosts = [...next.mastodonHosts, ...(next.genericEnabled ? next.genericHosts : [])];
    let note = "Saved.";
    if (hosts.length) {
      const origins = hosts.flatMap((h) => [`https://${h}/*`, `https://*.${h}/*`]);
      try {
        // Must run in the click handler: Chrome only shows the prompt for a user gesture.
        const ok = await chrome.permissions.request({ origins });
        if (!ok) note = "Saved, but Chrome did not grant access to the extra sites, so the shield will not run there.";
      } catch (e) {
        note = "Saved, but one of the extra sites is not a valid host name.";
      }
    }
    settings = await S.save(next);
    fill(settings);
    $("saved").textContent = note;
  });

  fill(settings);
})();
