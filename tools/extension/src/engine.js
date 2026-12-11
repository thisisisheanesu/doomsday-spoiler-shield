// The classify step shared by the extension's service worker and the Supabase edge function.
// It adds nothing to the matching itself: every decision comes from matcher.js (the tester's
// whole-word matcher, copied unchanged next to this file at build time).
//
// A list of size n is the top n entries of the ranked list. The tester builds one index over the
// whole list and keeps hits with position < n; here the index is built over the first n entries
// only, which gives the same positions and costs far less for short lists. tools/edge/test/
// parity.test.mjs checks the two give identical results.
//
// Add-ons (only "cast", the tester's "Cast names" list, ships today) are matched after the list
// with their own index, the way the tester's server.py and static page do: an add-on term with the
// same tokens as a list hit (or an earlier add-on hit) is not counted twice. A post caught only by
// an add-on gets kind "add-on"; any post an add-on counted for gets addon: <its name>.
import { KeywordIndex, tokenise } from "./matcher.js";

export const STRENGTHS = {
  gentle: "cautious",
  standard: "balanced",
  relentless: "maximum_protection",
  minimal: "minimal_collateral",
};
export const PRESETS = Object.values(STRENGTHS);
export const SOURCES = ["official", "blind"];
export const ADDON_LABEL = { cast: "Cast names" };

// Exact token-sequence lookup in a KeywordIndex trie: the positions of list entries whose tokens
// equal the tokens of `phrase`. Used for "always allow", so allowing "iron" does not also allow
// "iron man", and allowing "iron man" does not allow "iron".
function exactPositions(index, phrase) {
  const tokens = tokenise(phrase);
  if (!tokens.length) return [];
  let node = index.root;
  for (const t of tokens) {
    node = node.next ? node.next.get(t) : undefined;
    if (!node) return [];
  }
  return node.hits || [];
}

function cleanWords(words) {
  if (!Array.isArray(words)) return [];
  return [...new Set(words.map((w) => String(w).trim()).filter(Boolean))].slice(0, 5000);
}

export class Engine {
  // data: a compact list ({n, keywords, kind, kinds, rank?}); size: how many top entries to use;
  // extra: the user's own words (always hide); allow: words never to hide on (list and add-on
  // entries); addons: [{name, keywords}] in matching order (the add-on files' format), or [].
  constructor(data, { size = 1000, extra = [], allow = [], addons = [] } = {}) {
    this.data = data;
    this.n = Math.max(0, Math.min(Number(size) || 0, data.n));
    const t0 = now();
    this.index = new KeywordIndex(data.keywords.slice(0, this.n));
    const extraWords = cleanWords(extra);
    this.extraWords = extraWords;
    this.extra = extraWords.length ? new KeywordIndex(extraWords) : null;
    this.allowed = new Set();
    const allowWords = cleanWords(allow);
    for (const a of allowWords) for (const i of exactPositions(this.index, a)) this.allowed.add(i);
    this.addons = [];
    for (const a of Array.isArray(addons) ? addons : []) {
      if (!a || typeof a.name !== "string" || !Array.isArray(a.keywords) || !a.keywords.length) continue;
      const index = new KeywordIndex(a.keywords);
      const allowed = new Set();
      for (const w of allowWords) for (const i of exactPositions(index, w)) allowed.add(i);
      const keys = a.keywords.map((k) => JSON.stringify(tokenise(String(k))));
      this.addons.push({ name: a.name, keywords: a.keywords, index, allowed, keys });
    }
    this.buildMs = now() - t0;
  }

  rankOf(i) {
    return this.data.rank ? this.data.rank[i] : i + 1;
  }

  kindOf(i) {
    const k = this.data.kind[i];
    return k >= 0 ? this.data.kinds[k] : "other";
  }

  // One result per text: {blocked, hits, rank?, kind?, words?}. rank and kind describe the
  // highest-ranked list entry that matched; they are absent when nothing on the list matched.
  // words (the matched entries themselves) is only filled when reveal is true.
  classify(text, { reveal = false } = {}) {
    const tokens = tokenise(String(text ?? ""));
    let list = this.index.matchTokens(tokens);
    if (this.allowed.size) list = list.filter((i) => !this.allowed.has(i));
    // add-on terms the list hits already cover (same tokens) are not counted twice
    const added = [];
    let addon = null;
    if (this.addons.length) {
      const seen = new Set(list.map((i) => JSON.stringify(tokenise(this.data.keywords[i]))));
      for (const a of this.addons) {
        for (const j of a.index.matchTokens(tokens)) {
          if (a.allowed.has(j)) continue;
          const key = a.keys[j];
          if (seen.has(key)) continue;
          seen.add(key);
          added.push(a.keywords[j]);
          addon = addon || a.name;
        }
      }
    }
    const mine = this.extra ? this.extra.matchTokens(tokens) : [];
    const hits = list.length + added.length + mine.length;
    const out = { blocked: hits > 0, hits };
    if (list.length) {
      out.rank = this.rankOf(list[0]);
      out.kind = this.kindOf(list[0]);
    } else if (added.length) {
      out.kind = "add-on";
    } else if (mine.length) {
      out.kind = "yours";
    }
    if (addon) out.addon = addon;
    if (reveal && hits) {
      out.words = [...list.map((i) => this.data.keywords[i]), ...added, ...mine.map((i) => this.extraWords[i])];
    }
    return out;
  }

  classifyAll(texts, opts) {
    return texts.map((t) => this.classify(t, opts));
  }
}

function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
