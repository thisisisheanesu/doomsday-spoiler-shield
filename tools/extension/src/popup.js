// Popup: the everyday controls. Settings are saved straight to chrome.storage.local; the content
// scripts and the service worker pick the change up from there.
(async function () {
  "use strict";
  const S = globalThis.SpoilerShieldSettings;
  const $ = (id) => document.getElementById(id);
  let settings = await S.load();
  let tab = null;
  let status = null;

  function render() {
    $("enabled").checked = settings.enabled;
    document.body.classList.toggle("off", !settings.enabled);
    for (const r of document.querySelectorAll('input[name="strength"]')) r.checked = r.value === settings.strength;
    $("strength-note").hidden = settings.strength !== "minimal";
    const size = S.SIZES.includes(Number(settings.size)) ? Number(settings.size) : null;
    for (const r of document.querySelectorAll('input[name="size"]')) r.checked = Number(r.value) === size;
    $("offer-off").hidden = !(settings.enabled && S.pastOffDate(settings));
    const tally = $("tally");
    if (status && status.site) {
      $("site-label").textContent = `Pause on ${status.host}`;
      $("pause").checked = settings.paused.includes(status.host);
      $("pause").disabled = false;
      if (status.active) {
        tally.classList.remove("idle");
        $("count").textContent = String(status.count);
        $("count-label").textContent = status.count === 1 ? "post confiscated on this page" : "posts confiscated on this page";
      } else {
        tally.classList.add("idle");
        $("count").textContent = "0";
        $("count-label").textContent = !settings.enabled ? "The shield is off" : settings.paused.includes(status.host) ? "Paused on this site" : "Not watching this page";
      }
    } else {
      $("site-label").textContent = "Pause on this site";
      $("pause").checked = false;
      $("pause").disabled = true;
      tally.classList.add("idle");
      $("count").textContent = "0";
      $("count-label").textContent = "Not a supported site";
    }
  }

  async function refreshStatus() {
    try {
      // ?tab=<id> shows the popup for a given tab when popup.html is opened as a page (tests).
      const forced = Number(new URLSearchParams(location.search).get("tab"));
      [tab] = forced ? [{ id: forced }] : await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id == null) return;
      status = await chrome.tabs.sendMessage(tab.id, { type: "status" });
    } catch (e) {
      status = null;   // no content script on this page
    }
    render();
  }

  async function save(patch) {
    settings = await S.save(patch);
    render();
    setTimeout(refreshStatus, 400);
  }

  $("enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
  for (const r of document.querySelectorAll('input[name="strength"]')) r.addEventListener("change", () => save({ strength: r.value }));
  for (const r of document.querySelectorAll('input[name="size"]')) r.addEventListener("change", () => save({ size: Number(r.value) }));
  $("pause").addEventListener("change", (e) => {
    if (!status || !status.host) return;
    const paused = new Set(settings.paused);
    if (e.target.checked) paused.add(status.host); else paused.delete(status.host);
    save({ paused: [...paused] });
  });
  $("turn-off").addEventListener("click", (e) => { e.preventDefault(); save({ enabled: false }); });
  $("options").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

  render();
  refreshStatus();
  setInterval(refreshStatus, 1500);
})();
