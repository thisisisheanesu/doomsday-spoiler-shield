// Tests for the spoiler-check handler with the invented test list and the invented cast add-on
// (no film words).
//   tools/edge/.bin/deno test --allow-read tools/edge/test/     (Deno)
//   node --test tools/edge/test/handler_test.ts                  (node, same file)
// Run node tools/edge/build.mjs first: the tests import the built function.
import assert from "node:assert/strict";
import { cachedEngineCount, createHandler, LIMITS } from "../supabase/functions/spoiler-check/handler.ts";
import TINY from "../../extension/test/fixtures/tiny-list.json" with { type: "json" };
import TINY_CAST from "../../extension/test/fixtures/tiny-cast.json" with { type: "json" };

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
const test: (name: string, fn: () => Promise<void> | void) => void = D ? D.test : (await import("node:test")).test;

// withCast adds the invented add-on as addons/<source>/cast, the way build.mjs writes the real one.
function makeLoaders(withCast = false) {
  const loaders: Record<string, () => Promise<{ default: typeof TINY | typeof TINY_CAST }>> = {};
  for (const src of ["official", "blind"]) {
    for (const preset of ["cautious", "balanced", "maximum_protection", "minimal_collateral"]) {
      loaders[`${src}/${preset}`] = async () => ({ default: TINY });
    }
    if (withCast) loaders[`addons/${src}/cast`] = async () => ({ default: TINY_CAST });
  }
  return loaders;
}

function envOf(vars: Record<string, string> = {}) {
  return { get: (k: string) => vars[k] };
}

function handler(vars: Record<string, string> = {}, loaders = makeLoaders()) {
  // The built list cap is 10,000; the test list has 5 entries.
  return createHandler(envOf(vars), loaders);
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/spoiler-check", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const CASES: [string, boolean][] = [
  ["Made my grandmother's lentil soup tonight.", true],
  ["Lentils are on offer at the market.", false],
  ["Our bookclub picked a long novel.", false],
  ["Who else is in a #BookClub this winter?", true],
  ["Rewatched Iron Man (2008) last night.", true],
  ["The iron is hot, man.", false],
  ["Fresh SOURDOUGH!", true],
  ["Train cancelled again, still on the platform.", false],
  ["https://example.com/lentil is a link, not a word", false],
  ["Café trip, then a crossword puzzle.", true],
];

test("classifies the invented cases", async () => {
  const h = handler();
  const r = await h(post({ posts: CASES.map((c) => c[0]) }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const body = await r.json();
  assert.equal(body.size, 5);
  assert.deepEqual(body.results.map((x: { blocked: boolean }) => x.blocked), CASES.map((c) => c[1]));
  assert.deepEqual(body.results[0], { blocked: true, hits: 1, rank: 1, kind: "concept" });
  assert.deepEqual(body.results[1], { blocked: false, hits: 0 });
  assert.deepEqual(body.results[4], { blocked: true, hits: 1, rank: 3, kind: "work" });
  assert.deepEqual(body.results[9], { blocked: true, hits: 1, rank: 5, kind: "other" });
});

test("strength, source and size are honoured and validated", async () => {
  const h = handler();
  for (const strength of ["gentle", "standard", "relentless", "minimal"]) {
    for (const source of ["official", "blind"]) {
      const r = await h(post({ posts: ["lentil"], strength, source }));
      assert.equal(r.status, 200, `${strength}/${source}`);
    }
  }
  const cut = await (await h(post({ posts: ["iron man", "lentil"], size: 2 }))).json();
  assert.equal(cut.size, 2);
  assert.deepEqual(cut.results.map((x: { blocked: boolean }) => x.blocked), [false, true]);
  for (const bad of [{ strength: "max" }, { source: "press" }, { size: 0 }, { size: 1.5 }, { size: "10" }, { size: 10001 }, { reveal: "yes" }]) {
    const r = await h(post({ posts: ["x"], ...bad }));
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok((await r.json()).error);
  }
});

test("request limits give clear 4xx errors", async () => {
  const h = handler();
  const many = await h(post({ posts: Array(LIMITS.maxPosts + 1).fill("a") }));
  assert.equal(many.status, 413);
  assert.match((await many.json()).error, /500 posts/);
  assert.equal((await h(post({ posts: Array(LIMITS.maxPosts).fill("a") }))).status, 200);
  const long = await h(post({ posts: ["a".repeat(LIMITS.maxPostChars + 1)] }));
  assert.equal(long.status, 413);
  assert.equal((await h(post({ posts: ["a".repeat(LIMITS.maxPostChars)] }))).status, 200);
  assert.equal((await h(post("x".repeat(LIMITS.maxBodyBytes + 10)))).status, 413);
  assert.equal((await h(post("{not json"))).status, 400);
  assert.equal((await h(post("[1,2]"))).status, 400);
  assert.equal((await h(post({ posts: "lentil" }))).status, 400);
  assert.equal((await h(post({ posts: [1] }))).status, 400);
  assert.equal((await h(post({ posts: ["a"] }, { "content-type": "text/plain" }))).status, 415);
  const get = await h(new Request("http://localhost/spoiler-check"));
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST, OPTIONS");
  const empty = await (await h(post({ posts: [] }))).json();
  assert.deepEqual(empty.results, []);
});

test("CORS: allowlisted origins only; server-to-server calls need no origin", async () => {
  const h = handler({ SPOILER_CHECK_ALLOWED_ORIGINS: "https://app.example, https://other.example" });
  const ok = await h(post({ posts: ["lentil"] }, { origin: "https://app.example" }));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://app.example");
  assert.equal(ok.headers.get("vary"), "Origin");
  const bad = await h(post({ posts: ["lentil"] }, { origin: "https://evil.example" }));
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
  const pre = await h(new Request("http://localhost/x", { method: "OPTIONS", headers: { origin: "https://other.example" } }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-methods"), "POST, OPTIONS");
  assert.match(pre.headers.get("access-control-allow-headers") || "", /authorization/);
  const preBad = await h(new Request("http://localhost/x", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
  assert.equal(preBad.status, 403);
  const server = await h(post({ posts: ["lentil"] }));
  assert.equal(server.status, 200);
  assert.equal(server.headers.get("access-control-allow-origin"), null);
  const none = handler();
  assert.equal((await none(post({ posts: ["a"] }, { origin: "https://app.example" }))).status, 403, "no allowlist: browsers refused");
  const star = handler({ SPOILER_CHECK_ALLOWED_ORIGINS: "*" });
  const s = await star(post({ posts: ["a"] }, { origin: "https://anything.example" }));
  assert.equal(s.headers.get("access-control-allow-origin"), "*");
});

test("reveal is locked unless the environment enables it", async () => {
  const locked = handler();
  const a = await (await locked(post({ posts: ["lentil and sourdough"], reveal: true }))).json();
  assert.equal(a.results[0].blocked, true);
  assert.equal(a.results[0].words, undefined);
  assert.ok(!JSON.stringify(a).includes("lentil"), "no list words anywhere in the response");
  const alsoLocked = handler({ SPOILER_CHECK_ALLOW_REVEAL: "1" });
  assert.equal((await (await alsoLocked(post({ posts: ["lentil"], reveal: true }))).json()).results[0].words, undefined, "only the exact value true unlocks");
  const open = handler({ SPOILER_CHECK_ALLOW_REVEAL: "true" });
  const b = await (await open(post({ posts: ["lentil and sourdough"], reveal: true }))).json();
  assert.deepEqual(b.results[0].words, ["lentil", "sourdough"]);
  const c = await (await open(post({ posts: ["lentil"] }))).json();
  assert.equal(c.results[0].words, undefined, "reveal defaults to off");
});

test("size limits from the environment, and the engine cache stays bounded", async () => {
  const h = handler({ SPOILER_CHECK_MAX_SIZE: "3", SPOILER_CHECK_DEFAULT_SIZE: "2" });
  const d = await (await h(post({ posts: ["iron man"] }))).json();
  assert.equal(d.size, 2);
  assert.equal(d.results[0].blocked, false);
  assert.equal((await h(post({ posts: ["a"], size: 4 }))).status, 400);
  const env = handler({ SPOILER_CHECK_MAX_SIZE: "999999" });
  assert.equal((await env(post({ posts: ["a"], size: 10001 }))).status, 400, "env cannot raise the built cap");
  const loaders = makeLoaders();
  const g = handler({}, loaders);
  for (const size of [1, 2, 3, 4, 5]) await g(post({ posts: ["a"], size }));
  assert.equal(cachedEngineCount(loaders), LIMITS.maxEngines);
});

test("no post text is logged, even on internal errors", async () => {
  const logged: unknown[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => { logged.push(a); };
  try {
    const broken = { "official/balanced": async () => { throw new Error("disk"); } };
    const h = createHandler(envOf(), broken as never);
    const r = await h(post({ posts: ["secret lentil diary"] }));
    assert.equal(r.status, 500);
    assert.ok(!JSON.stringify(logged).includes("secret"), "the post is not in the log");
  } finally {
    console.error = orig;
  }
});

test("Cast names: on by default, off with cast: false, counted once, response shape kept", async () => {
  const h = handler({}, makeLoaders(true));
  const posts = ["Did you see Quillfeather at the premiere?", "Fresh sourdough", "sourdough with Marrowby",
    "Fenwick alone", "Made lentil soup"];
  const on = await (await h(post({ posts }))).json();
  assert.deepEqual(on.addons, ["cast"]);
  assert.deepEqual(on.results, [
    { blocked: true, hits: 1, kind: "add-on", addon: "cast" },
    { blocked: true, hits: 1, rank: 4, kind: "concept" },
    { blocked: true, hits: 2, rank: 4, kind: "concept", addon: "cast" },
    { blocked: false, hits: 0 },
    { blocked: true, hits: 1, rank: 1, kind: "concept" },
  ]);
  const off = await (await h(post({ posts, cast: false }))).json();
  assert.deepEqual(off.addons, []);
  assert.deepEqual(off.results.map((r: { blocked: boolean }) => r.blocked), [false, true, true, false, true]);
  assert.ok(off.results.every((r: { addon?: string }) => r.addon === undefined));
  // past the size the list no longer covers "iron man", so the add-on counts it
  const cut = await (await h(post({ posts: ["iron man"], size: 2 }))).json();
  assert.deepEqual(cut.results[0], { blocked: true, hits: 1, kind: "add-on", addon: "cast" });
  for (const source of ["official", "blind"]) {
    assert.equal((await (await h(post({ posts: ["Marrowby"], source }))).json()).results[0].blocked, true, source);
  }
  assert.equal((await h(post({ posts: ["x"], cast: "yes" }))).status, 400);
});

test("Cast names: a build without the add-on, or a broken add-on file, still answers from the list", async () => {
  const none = await (await handler()(post({ posts: ["Quillfeather", "lentil"] }))).json();
  assert.deepEqual(none.addons, []);
  assert.deepEqual(none.results.map((r: { blocked: boolean }) => r.blocked), [false, true]);
  const loaders = makeLoaders(true);
  (loaders as Record<string, unknown>)["addons/official/cast"] = async () => { throw new Error("disk"); };
  const broken = await handler({}, loaders)(post({ posts: ["Quillfeather", "lentil"] }));
  assert.equal(broken.status, 200);
  assert.deepEqual((await broken.json()).results.map((r: { blocked: boolean }) => r.blocked), [false, true]);
  const locked = await (await handler({}, makeLoaders(true))(post({ posts: ["Quillfeather"], reveal: true }))).json();
  assert.equal(locked.results[0].words, undefined, "reveal stays locked for add-on terms");
  const open = await (await handler({ SPOILER_CHECK_ALLOW_REVEAL: "true" }, makeLoaders(true))(post({ posts: ["lentil and Quillfeather"], reveal: true }))).json();
  assert.deepEqual(open.results[0].words, ["lentil", "Quillfeather"]);
});
