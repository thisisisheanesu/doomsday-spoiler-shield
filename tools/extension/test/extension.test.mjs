// Unit tests for the extension: adapters' text extraction and the hide logic on the fixture
// pages, host selection, settings, and the engine's extra/allow/reveal handling.
// Run: node tools/extension/build.mjs && node --test tools/extension/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { castEngine, DIST, fixture, G, recorder, tinyEngine, TINY, TINY_CAST, Engine } from "./helpers.mjs";

const A = G.SpoilerShieldAdapters;
const S = G.SpoilerShieldSettings;
const { Shield, PLACARD_ATTR, HIDDEN_ATTR } = G.SpoilerShieldCore;

const SITES = {
  x: "x", bluesky: "bluesky", threads: "threads", reddit: "reddit", "old-reddit": "reddit",
  youtube: "youtube", mastodon: "mastodon", tiktok: "tiktok", instagram: "instagram", generic: "generic",
};

function isHidden(adapter, el) {
  const t = A.targetOf(adapter, el);
  return t.getAttribute(HIDDEN_ATTR) !== null && t.style.getPropertyValue("display") === "none";
}

async function runShield(name, settings = { mode: "collapse" }, engine = tinyEngine()) {
  const doc = fixture(name);
  const adapter = A.BY_ID[SITES[name]];
  const classify = recorder(engine, { reveal: !!settings.showWord });
  const counts = [];
  const shield = new Shield({ adapter, classify, settings, doc, onCount: (n) => counts.push(n) });
  shield.start();
  await shield.flush();
  return { doc, adapter, shield, classify, counts };
}

for (const name of Object.keys(SITES)) {
  test(`fixture ${name}: hides exactly the posts marked data-expect="hide"`, async () => {
    const { doc, adapter, shield, counts } = await runShield(name);
    const expectHide = doc.querySelectorAll('[data-expect="hide"]');
    const expectShow = doc.querySelectorAll('[data-expect="show"]');
    assert.ok(expectHide.length >= 1 && expectShow.length >= 1, "fixture has both kinds");
    for (const el of expectHide) {
      assert.ok(isHidden(adapter, el), `${name}: should hide: ${adapter.text(el).slice(0, 60)}`);
      const t = A.targetOf(adapter, el);
      const prev = t.parentNode.childNodes[t.parentNode.childNodes.indexOf(t) - 1];
      assert.ok(prev && prev.hasAttribute && prev.hasAttribute(PLACARD_ATTR), `${name}: placard sits before the hidden post`);
    }
    for (const el of expectShow) assert.ok(!isHidden(adapter, el), `${name}: should show: ${adapter.text(el).slice(0, 60)}`);
    assert.equal(shield.count, expectHide.length);
    assert.equal(counts.at(-1), expectHide.length);
  });
}

test("X: text is the post body, quoted post and alt text, not the author line", () => {
  const doc = fixture("x");
  const posts = doc.querySelectorAll(A.BY_ID.x.posts);
  assert.equal(posts.length, 7);
  const texts = posts.map((p) => A.BY_ID.x.text(p));
  assert.ok(!texts[1].includes("Lentil Lover"), "author name excluded");
  assert.match(texts[2], /Rewatched Iron Man \(2008\)/);
  assert.match(texts[4], /#BookClub/);
  assert.match(texts[5], /lentil stew/);
});

test("Reddit: a comment's text excludes its replies; old Reddit likewise", () => {
  const doc = fixture("reddit");
  const [parent, child] = doc.querySelectorAll("shreddit-comment");
  const t = A.BY_ID.reddit.text(parent);
  assert.match(t, /barley/);
  assert.ok(!t.includes("dal"));
  assert.match(A.BY_ID.reddit.text(child), /red lentil dal/);
  const old = fixture("old-reddit");
  const [c1] = old.querySelectorAll('.thing[data-type="comment"]');
  assert.ok(!A.BY_ID.reddit.text(c1).includes("lentil"));
  assert.match(A.BY_ID.reddit.text(old.querySelector('.thing[data-type="link"]')), /#bookclub/);
});

test("YouTube: a lockup nested inside a grid item is judged as part of the outer item", async () => {
  const { doc, shield, classify } = await runShield("youtube");
  const items = doc.querySelectorAll("ytd-rich-item-renderer");
  assert.equal(shield.postOf(doc.querySelector("yt-lockup-view-model")), items[2]);
  // 3 grid items + 2 comments: the nested lockup is not sent separately
  assert.deepEqual(classify.calls, [5]);
});

test("each post is checked once; a second pass with unchanged text sends nothing", async () => {
  const { shield, classify } = await runShield("x");
  assert.deepEqual(classify.calls, [7]);
  shield.enqueueWithin(shield.doc.body);
  await shield.flush();
  assert.deepEqual(classify.calls, [7]);
});

test("text changes are re-checked: hidden post becomes innocent, shown post becomes a match", async () => {
  const { doc, adapter, shield } = await runShield("bluesky");
  const posts = doc.querySelectorAll(adapter.posts);
  const [hiddenOne, shownOne] = posts;
  assert.ok(isHidden(adapter, hiddenOne) && !isHidden(adapter, shownOne));
  hiddenOne.querySelector('[data-testid="postText"]').textContent = "Just a quiet evening with a book.";
  shownOne.querySelector('[data-testid="postText"]').textContent = "Baking sourdough again.";
  shield.enqueue(hiddenOne); shield.enqueue(shownOne);
  await shield.flush();
  assert.ok(!isHidden(adapter, hiddenOne), "innocent text is shown again");
  assert.ok(!hiddenOne.parentNode.childNodes.some((n) => n.hasAttribute && n.hasAttribute(PLACARD_ATTR) && n.nextSibling === hiddenOne));
  assert.ok(isHidden(adapter, shownOne), "new match is hidden");
  assert.equal(shield.count, 3);
});

test("show anyway reveals just that post and keeps it revealed until its text changes", async () => {
  const { doc, adapter, shield } = await runShield("threads");
  const [first, , third] = doc.querySelectorAll(adapter.posts);
  const placard = first.parentNode.childNodes[first.parentNode.childNodes.indexOf(first) - 1];
  placard.__dssButton.click();
  assert.ok(!isHidden(adapter, first));
  assert.ok(isHidden(adapter, third), "other posts stay hidden");
  assert.equal(shield.count, 2, "count is posts confiscated, including ones shown anyway");
  shield.lastText.delete(first); shield.enqueue(first);
  await shield.flush();
  assert.ok(!isHidden(adapter, first), "same text stays revealed");
  first.querySelectorAll('span[dir="auto"]')[1].textContent = "Now it says sourdough.";
  shield.enqueue(first);
  await shield.flush();
  assert.ok(isHidden(adapter, first), "different matching text is hidden again");
});

test("remove mode hides with display none and adds no placard", async () => {
  const { doc, adapter } = await runShield("mastodon", { mode: "remove" });
  assert.equal(doc.querySelectorAll(`[${PLACARD_ATTR}]`).length, 0);
  for (const el of doc.querySelectorAll('[data-expect="hide"]')) {
    const t = A.targetOf(adapter, el);
    assert.equal(t.localName, "article");
    assert.equal(t.getAttribute(HIDDEN_ATTR), "remove");
    assert.equal(t.style.getPropertyValue("display"), "none");
    assert.equal(t.style.getPropertyPriority("display"), "important");
  }
});

test("the placard never shows the matched word unless show the word is on", async () => {
  const off = await runShield("x");
  const placards = off.doc.querySelectorAll(`[${PLACARD_ATTR}]`);
  assert.ok(placards.length > 0);
  for (const p of placards) {
    assert.match(p.textContent, /Confiscated/);
    assert.ok(!/lentil|bookclub|iron man/i.test(p.textContent), "no word on the placard by default");
  }
  const on = await runShield("x", { mode: "collapse", showWord: true });
  const texts = on.doc.querySelectorAll(`[${PLACARD_ATTR}]`).map((p) => p.textContent);
  assert.ok(texts.some((t) => /matched lentil/.test(t)));
});

test("stop restores every post and removes every placard", async () => {
  const { doc, adapter, shield, counts } = await runShield("tiktok");
  shield.stop();
  assert.equal(doc.querySelectorAll(`[${PLACARD_ATTR}]`).length, 0);
  assert.equal(doc.querySelectorAll(`[${HIDDEN_ATTR}]`).length, 0);
  for (const el of doc.querySelectorAll("[data-expect]")) assert.ok(!isHidden(adapter, el));
  assert.equal(counts.at(-1), 0);
});

test("TikTok comment targets are the comment row", async () => {
  const { doc, adapter } = await runShield("tiktok");
  const row = doc.querySelector('[data-expect-target="hide"]');
  assert.equal(row.style.getPropertyValue("display"), "none");
  assert.notEqual(doc.querySelector('[data-expect-target="show"]').style.getPropertyValue("display"), "none");
  assert.equal(A.targetOf(adapter, row.querySelector("[data-e2e]")), row);
});

test("a failed classify forgets the text so a later pass retries it", async () => {
  const doc = fixture("generic");
  let fail = true;
  const engine = tinyEngine();
  const shield = new Shield({ adapter: A.GENERIC, settings: { mode: "collapse" }, doc,
    classify: async (texts) => { if (fail) throw new Error("worker asleep"); return engine.classifyAll(texts); } });
  shield.start();
  await shield.flush();
  assert.equal(shield.count, 0);
  fail = false;
  shield.enqueueWithin(doc.body);
  await shield.flush();
  assert.equal(shield.count, 1);
});

test("forHost picks the adapter by host name and honours the settings", () => {
  const d = S.merge({});
  const id = (h, s = d) => A.forHost(h, s)?.id ?? null;
  assert.equal(id("x.com"), "x");
  assert.equal(id("twitter.com"), "x");
  assert.equal(id("mobile.twitter.com"), "x");
  assert.equal(id("bsky.app"), "bluesky");
  assert.equal(id("www.threads.com"), "threads");
  assert.equal(id("www.threads.net"), "threads");
  assert.equal(id("old.reddit.com"), "reddit");
  assert.equal(id("www.youtube.com"), "youtube");
  assert.equal(id("mastodon.social"), "mastodon");
  assert.equal(id("www.tiktok.com"), "tiktok");
  assert.equal(id("www.instagram.com"), null, "Instagram is off by default");
  assert.equal(id("example.org"), null);
  assert.equal(id("notx.com"), null, "suffix match needs a dot");
  assert.equal(id("fosstodon.org", S.merge({ mastodonHosts: ["fosstodon.org"] })), "mastodon");
  assert.equal(id("forum.example.org", S.merge({ genericHosts: ["forum.example.org"] })), null, "generic is off by default");
  assert.equal(id("forum.example.org", S.merge({ genericEnabled: true, genericHosts: ["forum.example.org"] })), "generic");
  assert.equal(id("x.com", S.merge({ sites: { x: false } })), null);
  assert.equal(A.forHost("127.0.0.1", d, "reddit").id, "reddit", "test builds can force an adapter");
});

test("settings: defaults, validation and the off date", () => {
  const d = S.merge(undefined);
  assert.equal(d.strength, "standard");
  assert.equal(d.size, 1000);
  assert.equal(d.source, "official");
  assert.equal(d.mode, "collapse");
  assert.equal(d.showWord, false);
  assert.equal(d.offAfter, "2027-01-31");
  assert.equal(d.genericEnabled, false);
  assert.equal(S.merge({ strength: "bogus", mode: "x", source: "y", size: -1 }).strength, "standard");
  assert.equal(S.merge({ sites: { x: false } }).sites.bluesky, true);
  assert.equal(S.pastOffDate(d, "2027-01-31"), false);
  assert.equal(S.pastOffDate(d, "2027-02-01"), true);
  assert.equal(S.normHost("https://www.Fosstodon.org/@me"), "fosstodon.org");
  assert.deepEqual(S.splitLines(" a \n\n b\r\n"), ["a", "b"]);
});

test("engine: rank, kind, size cut, hashtag rule and whole words", () => {
  const e = tinyEngine();
  assert.deepEqual(e.classify("Made lentil soup"), { blocked: true, hits: 1, rank: 1, kind: "concept" });
  assert.deepEqual(e.classify("lentils for dinner"), { blocked: false, hits: 0 });
  assert.equal(e.classify("our bookclub").blocked, false, "hashtag entries match only hashtags");
  assert.equal(e.classify("our #BookClub").blocked, true);
  assert.equal(e.classify("I love #lentil").blocked, true, "plain entries match hashtags too");
  assert.deepEqual(e.classify("iron man and sourdough"), { blocked: true, hits: 2, rank: 3, kind: "work" });
  assert.equal(e.classify("crossword puzzle").kind, "other");
  const cut = new Engine(TINY, { size: 2 });
  assert.equal(cut.classify("iron man").blocked, false, "entries past the size are not used");
  assert.equal(cut.n, 2);
});

test("engine: extra words, exact always-allow, and reveal", () => {
  const e = tinyEngine({ extra: ["Book Fair", "#potluck"], allow: ["iron"] });
  assert.equal(e.classify("iron man").blocked, true, "allowing 'iron' does not allow 'iron man'");
  assert.deepEqual(e.classify("off to the book fair"), { blocked: true, hits: 1, kind: "yours" });
  assert.equal(e.classify("a potluck").blocked, false);
  assert.equal(e.classify("a #potluck").blocked, true);
  const a = tinyEngine({ allow: ["Iron Man", "#BOOKCLUB"] });
  assert.equal(a.classify("iron man").blocked, false);
  assert.equal(a.classify("#bookclub").blocked, false);
  assert.equal(a.classify("lentil").blocked, true);
  assert.equal(e.classify("lentil").words, undefined, "no words unless reveal");
  assert.deepEqual(e.classify("lentil at the book fair", { reveal: true }).words, ["lentil", "Book Fair"]);
});

test("engine: the Cast names add-on hides posts the list misses, with its own reason", () => {
  const e = castEngine();
  assert.deepEqual(e.classify("Did you see Quillfeather at the premiere?"), { blocked: true, hits: 1, kind: "add-on", addon: "cast" });
  assert.deepEqual(e.classify("fenwick ashdale and #Marrowby"), { blocked: true, hits: 2, kind: "add-on", addon: "cast" });
  assert.deepEqual(e.classify("Fenwick alone is not a whole entry"), { blocked: false, hits: 0 });
  assert.deepEqual(e.classify("Quillfeathers"), { blocked: false, hits: 0 }, "whole words, as for the list");
  assert.deepEqual(tinyEngine().classify("Quillfeather"), { blocked: false, hits: 0 }, "no add-on, no match");
  assert.deepEqual(e.classify("Made lentil soup"), { blocked: true, hits: 1, rank: 1, kind: "concept" }, "list-only posts are unchanged");
  assert.equal(e.classify("Quillfeather").words, undefined, "no words unless reveal");
  assert.deepEqual(e.classify("lentil with Quillfeather at the book fair", { reveal: true }).words, ["lentil", "Quillfeather"]);
});

test("engine: an add-on term already caught by the list is not counted twice", () => {
  const e = castEngine();
  // "sourdough" and "iron man" are both list entries and add-on entries
  assert.deepEqual(e.classify("Fresh sourdough"), { blocked: true, hits: 1, rank: 4, kind: "concept" });
  assert.deepEqual(e.classify("iron man and sourdough"), { blocked: true, hits: 2, rank: 3, kind: "work" });
  assert.deepEqual(e.classify("sourdough with Marrowby"), { blocked: true, hits: 2, rank: 4, kind: "concept", addon: "cast" });
  // "Marrowby" is in the add-on twice: one hit
  assert.equal(e.classify("Marrowby").hits, 1);
  // past the list size the list no longer covers "iron man", so the add-on counts it
  const cut = new Engine(TINY, { size: 2, addons: [{ name: "cast", keywords: TINY_CAST.keywords }] });
  assert.deepEqual(cut.classify("iron man"), { blocked: true, hits: 1, kind: "add-on", addon: "cast" });
});

test("engine: always allow also covers add-on entries; own words still count", () => {
  const e = castEngine({ allow: ["quillfeather", "Fenwick"], extra: ["Quillfeather"] });
  assert.deepEqual(e.classify("Quillfeather"), { blocked: true, hits: 1, kind: "yours" }, "allowed in the add-on, still one of your words");
  assert.equal(e.classify("Fenwick Ashdale").blocked, true, "allowing 'Fenwick' does not allow 'Fenwick Ashdale'");
  const a = castEngine({ allow: ["Marrowby"] });
  assert.equal(a.classify("Marrowby").blocked, false);
  assert.equal(new Engine(TINY, { addons: [{ name: "cast", keywords: [] }, null, { name: "x" }] }).addons.length, 0, "empty or malformed add-ons are skipped");
});

test("settings: Cast names is on by default; a saved off stays off", () => {
  assert.equal(S.DEFAULTS.cast, true);
  assert.equal(S.merge(undefined).cast, true);
  assert.equal(S.merge({ strength: "gentle" }).cast, true, "settings saved before the field existed start with it on");
  assert.equal(S.merge({ cast: false }).cast, false);
  assert.equal(S.merge({ cast: "no" }).cast, true);
  assert.ok(S.MATCH_KEYS.includes("cast"), "changing it re-checks every post");
});

test("placard: a post caught only by Cast names says so, without the word", async () => {
  const doc = fixture("generic");
  const engine = castEngine();
  const posts = doc.querySelectorAll(A.GENERIC.posts);
  const show = posts.find((p) => !/lentil|bookclub|iron man|sourdough|crossword/i.test(A.GENERIC.text(p)));
  assert.ok(show, "fixture has a post the list misses");
  const p = show.querySelector("p") || show;
  p.textContent = "Spotted Quillfeather outside the cinema.";
  const shield = new Shield({ adapter: A.GENERIC, settings: { mode: "collapse" }, doc, classify: recorder(engine) });
  shield.start();
  await shield.flush();
  assert.ok(isHidden(A.GENERIC, show));
  const t = A.targetOf(A.GENERIC, show);
  const placard = t.parentNode.childNodes[t.parentNode.childNodes.indexOf(t) - 1];
  assert.match(placard.textContent, /Cast names/);
  assert.ok(!/Quillfeather/.test(placard.textContent), "no word on the placard");
});

test("build: dist carries the cast add-on for each source, counts only in the index", () => {
  const index = JSON.parse(readFileSync(join(DIST, "lists", "index.json"), "utf8"));
  assert.deepEqual(Object.keys(index.addons).sort(), Object.keys(index.profiles).sort());
  for (const [source, got] of Object.entries(index.addons)) {
    assert.deepEqual(Object.keys(got), ["cast"], "only the default cast add-on ships");
    assert.ok(Number.isInteger(got.cast) && got.cast > 0);
    const doc = JSON.parse(readFileSync(join(DIST, "lists", "addons", source, "cast.json"), "utf8"));
    assert.equal(doc.keywords.length, got.cast);
    assert.ok(!existsSync(join(DIST, "lists", "addons", source, "cast_aggressive.json")));
    assert.ok(!existsSync(join(DIST, "lists", "addons", source, "generic.json")));
  }
});
