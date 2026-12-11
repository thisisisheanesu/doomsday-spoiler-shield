// The page side of the shield: finds posts with a site adapter, asks for a verdict on their text,
// and hides the ones that match. It never changes what the site stores or sends: it only sets
// inline styles on elements in this page and adds a placard element next to hidden posts.
// A plain script that defines globalThis.SpoilerShieldCore.
(function (g) {
  "use strict";

  const PLACARD_ATTR = "data-dss-placard";
  const HIDDEN_ATTR = "data-dss-hidden";
  const CHUNK = 100;
  // Placard reason for posts caught only by an add-on (engine.js ADDON_LABEL; this is a plain
  // script, so it keeps its own copy).
  const ADDON_LABEL = { cast: "Cast names" };

  const SEAL = '<svg viewBox="0 0 80 80" aria-hidden="true" width="26" height="26">'
    + '<defs><radialGradient id="w" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#d23a30"/>'
    + '<stop offset=".6" stop-color="#8c1414"/><stop offset="1" stop-color="#4d0808"/></radialGradient></defs>'
    + '<path d="M40 3c6 3 10 0 15 4s4 9 9 12 8 7 7 13 3 10 0 15-1 10-6 13-6 8-12 9-9 6-14 4-10 1-15-3-4-9-9-12-8-7-7-13-3-10 0-15 1-10 6-13 6-8 12-9 8-6 14-4z" fill="url(#w)"/>'
    + '<circle cx="40" cy="40" r="22" fill="none" stroke="#3a0505" stroke-opacity=".55" stroke-width="2"/>'
    + '<path d="M28 26h24l3 10v8c0 6-4 11-9 14h-12c-5-3-9-8-9-14v-8z" fill="#5a0909" stroke="#2e0303" stroke-width="1.5"/>'
    + '<path d="M31 36h7v2.5h-7zM42 36h7v2.5h-7z" fill="#ffb09a" fill-opacity=".8"/></svg>';

  const PLACARD_CSS = `
:host{all:initial;display:block;margin:6px 0;contain:content}
.p{display:flex;align-items:center;gap:12px;padding:9px 14px;min-height:30px;
 background:linear-gradient(180deg,#132019,#0b130f);border:1px solid rgba(201,162,74,.45);
 box-shadow:inset 0 0 0 3px rgba(7,11,9,.85),inset 0 0 0 4px rgba(201,162,74,.16);
 color:#ede5d0;font:400 14px/1.3 "EB Garamond","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif}
.t{font:700 11.5px/1 "Cinzel","Trajan Pro","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:.28em;text-transform:uppercase;color:#f0d78e}
.s{font-style:italic;color:#9d957f;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.w{font:600 12px ui-monospace,Menlo,Consolas,monospace;color:#ff9a8c;background:rgba(140,20,20,.25);padding:1px 5px}
button{all:unset;cursor:pointer;font:600 10.5px/1 "Cinzel","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:.16em;text-transform:uppercase;
 color:#f0d78e;border:1px solid rgba(201,162,74,.55);padding:7px 10px}
button:hover{background:rgba(201,162,74,.12)}
button:focus-visible{outline:2px solid #f0d78e;outline-offset:2px}
svg{flex:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}`;

  function idle(fn) {
    if (typeof g.requestIdleCallback === "function") return g.requestIdleCallback(fn, { timeout: 200 });
    return setTimeout(fn, 100);
  }

  class Shield {
    // adapter: from adapters.js; classify(texts) -> Promise<[{blocked, hits, words?}]>;
    // settings: {mode, showWord}; onCount(n): called when the number of hidden posts changes.
    constructor({ adapter, classify, settings, doc, onCount }) {
      this.adapter = adapter;
      this.classify = classify;
      this.settings = settings || {};
      this.doc = doc || g.document;
      this.onCount = onCount || (() => {});
      this.reset();
      this.observer = null;
      this.scheduled = false;
      this.running = false;
    }

    reset() {
      this.seen = new WeakSet();          // every post container ever queued
      this.lastText = new WeakMap();      // post -> text last judged, to re-check on change
      this.revealedText = new WeakMap();  // post -> text the user chose to see anyway
      this.hidden = new Set();            // posts currently hidden (to restore them on stop)
      this.everHidden = new WeakSet();
      this.count = 0;                     // posts hidden on this page since load or reset
      this.queue = new Set();
      this.generation = (this.generation || 0) + 1;
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.enqueueWithin(this.doc.body || this.doc.documentElement);
      const MO = g.MutationObserver;
      if (MO) {
        this.observer = new MO((records) => this.onMutations(records));
        this.observer.observe(this.doc.body || this.doc.documentElement, { childList: true, subtree: true, characterData: true });
      }
      this.schedule();
    }

    stop() {
      this.running = false;
      if (this.observer) this.observer.disconnect();
      this.observer = null;
      for (const el of [...this.hidden]) this.unhide(el);
      this.reset();
      this.onCount(0);
    }

    // New settings: restore everything and judge every post again.
    update(settings) {
      this.settings = settings || this.settings;
      const wasRunning = this.running;
      this.stop();
      if (wasRunning) this.start();
    }

    isOurs(node) {
      const el = node && node.nodeType === 1 ? node : node && node.parentElement;
      return !!(el && el.closest && el.closest(`[${PLACARD_ATTR}]`));
    }

    // The post container a node belongs to (the outermost one unless the adapter nests posts).
    postOf(node) {
      const el = node && node.nodeType === 1 ? node : node && node.parentElement;
      if (!el || !el.closest) return null;
      let post = el.closest(this.adapter.posts);
      if (post && !this.adapter.nested) {
        let up = post.parentElement && post.parentElement.closest(this.adapter.posts);
        while (up) { post = up; up = post.parentElement && post.parentElement.closest(this.adapter.posts); }
      }
      return post;
    }

    enqueue(el) {
      if (!el || this.isOurs(el)) return;
      if (!this.adapter.nested) el = this.postOf(el) || el;
      this.seen.add(el);
      this.queue.add(el);
    }

    enqueueWithin(root) {
      if (!root || root.nodeType !== 1) return;
      if (root.matches && root.matches(this.adapter.posts)) this.enqueue(root);
      for (const el of root.querySelectorAll(this.adapter.posts)) this.enqueue(el);
    }

    onMutations(records) {
      for (const r of records) {
        if (this.isOurs(r.target)) continue;
        if (r.type === "characterData") {
          const p = this.postOf(r.target);
          if (p) this.enqueue(p);
          continue;
        }
        let ownOnly = r.addedNodes.length > 0 || r.removedNodes.length > 0;
        for (const n of r.addedNodes) {
          if (n.nodeType === 1 && n.hasAttribute && n.hasAttribute(PLACARD_ATTR)) continue;
          ownOnly = false;
          if (n.nodeType === 1) this.enqueueWithin(n);
        }
        for (const n of r.removedNodes) if (!(n.nodeType === 1 && n.hasAttribute && n.hasAttribute(PLACARD_ATTR))) ownOnly = false;
        if (ownOnly) continue;
        // Text added inside an existing post (lazy loading, "show more", recycled cells).
        const p = this.postOf(r.target);
        if (p) this.enqueue(p);
      }
      this.schedule();
    }

    schedule() {
      if (this.scheduled || !this.running) return;
      this.scheduled = true;
      idle(() => { this.scheduled = false; this.flush(); });
    }

    // Judges every queued post whose text changed since it was last judged. Returns a promise
    // that resolves when the verdicts are applied (tests await it).
    async flush() {
      const gen = this.generation;
      const batch = [];
      for (const el of this.queue) {
        if (!el.isConnected) continue;
        const text = this.adapter.text(el);
        if (this.lastText.get(el) === text) continue;
        this.lastText.set(el, text);
        if (!text.trim()) { if (this.hidden.has(el)) this.unhide(el); continue; }
        batch.push([el, text]);
      }
      this.queue.clear();
      for (let i = 0; i < batch.length; i += CHUNK) {
        const part = batch.slice(i, i + CHUNK);
        let results;
        try {
          results = await this.classify(part.map((p) => p[1]));
        } catch (e) {
          // No verdict (for example the service worker restarted): forget the text so the
          // next mutation or flush retries it.
          for (const [el] of part) this.lastText.delete(el);
          continue;
        }
        if (gen !== this.generation || !results) return;
        part.forEach(([el, text], j) => this.apply(el, text, results[j]));
      }
      this.onCount(this.count);
    }

    apply(el, text, res) {
      if (!res) return;
      if (res.blocked) {
        if (this.revealedText.get(el) === text) return;
        this.hide(el, res);
      } else if (this.hidden.has(el)) {
        this.unhide(el);
      }
    }

    hide(el, res) {
      const target = g.SpoilerShieldAdapters ? g.SpoilerShieldAdapters.targetOf(this.adapter, el) : el;
      if (this.hidden.has(el)) this.unhide(el, { keepCount: true });
      if (!this.everHidden.has(el)) { this.everHidden.add(el); this.count += 1; }
      this.hidden.add(el);
      el.__dssTarget = target;
      target.setAttribute(HIDDEN_ATTR, this.settings.mode === "remove" ? "remove" : "collapse");
      target.__dssPrevDisplay = target.style.getPropertyValue("display");
      target.__dssPrevPriority = target.style.getPropertyPriority("display");
      target.style.setProperty("display", "none", "important");
      if (this.settings.mode !== "remove" && target.parentNode) {
        const placard = this.placard(el, res);
        target.parentNode.insertBefore(placard, target);
        el.__dssPlacard = placard;
      }
    }

    unhide(el) {
      const target = el.__dssTarget || el;
      if (target.hasAttribute && target.hasAttribute(HIDDEN_ATTR)) {
        target.removeAttribute(HIDDEN_ATTR);
        if (target.__dssPrevDisplay) target.style.setProperty("display", target.__dssPrevDisplay, target.__dssPrevPriority || "");
        else target.style.removeProperty("display");
      }
      if (el.__dssPlacard) { el.__dssPlacard.remove(); el.__dssPlacard = null; }
      this.hidden.delete(el);
    }

    showAnyway(el) {
      this.revealedText.set(el, this.lastText.get(el));
      this.unhide(el);
    }

    placard(el, res) {
      const doc = this.doc;
      const host = doc.createElement("div");
      host.setAttribute(PLACARD_ATTR, "");
      host.setAttribute("role", "note");
      host.setAttribute("aria-label", "A post hidden by Spoiler Shield");
      const root = host.attachShadow ? host.attachShadow({ mode: "closed" }) : host;
      const style = doc.createElement("style");
      style.textContent = PLACARD_CSS;
      const box = doc.createElement("div");
      box.className = "p";
      box.innerHTML = SEAL;
      const t = doc.createElement("span");
      t.className = "t";
      t.textContent = "Confiscated";
      const s = doc.createElement("span");
      s.className = "s";
      if (this.settings.showWord && res.words && res.words.length) {
        s.append("matched ");
        const w = doc.createElement("span");
        w.className = "w";
        w.textContent = res.words[0];
        s.append(w);
        if (res.words.length > 1) s.append(` and ${res.words.length - 1} more`);
      } else if (res.kind === "add-on" && ADDON_LABEL[res.addon]) {
        // caught only by an add-on: name the add-on (never the word)
        s.textContent = `A post was hidden by the Spoiler Shield: ${ADDON_LABEL[res.addon]}.`;
      } else {
        s.textContent = "A post was hidden by the Spoiler Shield.";
      }
      const b = doc.createElement("button");
      b.type = "button";
      b.textContent = "Show anyway";
      b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); this.showAnyway(el); this.onCount(this.count); });
      box.append(t, s, b);
      root.append(style, box);
      host.__dssButton = b;
      return host;
    }
  }

  g.SpoilerShieldCore = { Shield, PLACARD_ATTR, HIDDEN_ATTR };
})(globalThis);
