// Parity: the same posts through (1) the tester's matcher.js directly, the way tools/tester/app.js
// uses it (one index over the whole list, hits cut at the size), (2) the extension's bundled path
// (dist/engine.js over dist/lists, index over the top n entries only), and (3) the edge handler
// (HTTP-shaped requests against its bundled, capped lists). Asserts identical blocked, hits and
// rank for every post, list and size. This part is list only (cast: false on the edge).
//
// Then the "Cast names" add-on: invented posts, an invented list and an invented add-on through
// (1) the tester's Python check() in tools/tester/server.py with addons.py (tester_check.py runs it
// under .venv/bin/python), (2) the extension engine and (3) the edge handler, add-on on and off at
// several sizes. Asserts identical blocked, hits, rank and addon. Skipped without .venv.
//
//   node tools/extension/build.mjs && node tools/edge/build.mjs
//   node --test tools/edge/test/parity.test.mjs
//
// 5,000 synthetic posts: ordinary invented posts, the invented test cases, and posts with list
// entries dropped in programmatically (case changes, hashtag and mention forms, punctuation).
// The list entries are never printed; the report is counts only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = join(HERE, "..", "..");
const TESTER_LISTS = join(TOOLS, "tester", "site", "lists");
const EXT_DIST = join(TOOLS, "extension", "dist");

const tester = await import(join(TOOLS, "tester", "matcher.js"));
const { Engine, STRENGTHS } = await import(join(EXT_DIST, "engine.js"));
const { createHandler, LIMITS } = await import(join(TOOLS, "edge", "supabase", "functions", "spoiler-check", "handler.ts"));
const { MAX_SIZE: EDGE_MAX } = await import(join(TOOLS, "edge", "supabase", "functions", "spoiler-check", "lists", "loaders.js"));

const index = JSON.parse(readFileSync(join(TESTER_LISTS, "index.json"), "utf8"));
const readList = (dir, source, preset) => JSON.parse(readFileSync(join(dir, source, `${preset}.json`), "utf8"));

const WORDS = ("the train was late again so i read the whole paper on the platform my sister made soup tonight and it was "
  + "perfect anyone else watching the rain from a cafe window garden tomatoes finally ripe meeting moved to thursday new "
  + "running shoes feel great the dog stole a sock again bread from scratch weekend plans hiking football match lost my "
  + "keys found them in the fridge library card renewed coffee too strong jurassic park still holds up the matrix rewatch "
  + "titanic soundtrack back to the future toy story casablanca jaws isn't don't can't you're we've they'll").split(" ");
const EXTRAS = ["café", "naïve", "Zoë", "Straße", "İstanbul", "東京タワー", "Привет", "👍🏽", "🇿🇦", "#weekend", "@friend",
  "https://example.com/a?b=1.", "www.example.org!", "1️⃣", "​", "’s", "...", "?!", " - ", "(", ")"];
const CASES = [
  "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
  "Train cancelled again. Finished the crossword, started a novel, still on the platform.",
  "Rewatched Jurassic Park with my nephew and he hid behind the sofa for the kitchen scene.",
  "Avengers: Endgame came out in 2019 and the final battle still gives me chills.",
  "Who else is in a #BookClub this winter?", "Rewatched Iron Man (2008) last night.", "Fresh SOURDOUGH!", "",
];

function rng(seed) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

// Builds the 5,000 posts. Keyword sources are read here and only ever placed inside posts.
function makePosts() {
  const rnd = rng(20261218);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const sources = [];
  for (const [source, presets] of Object.entries(index.profiles)) for (const preset of presets) sources.push(readList(TESTER_LISTS, source, preset).keywords);
  const posts = [...CASES];
  while (posts.length < 5000) {
    const parts = [];
    const n = 3 + Math.floor(rnd() * 25);
    for (let i = 0; i < n; i++) {
      const r = rnd();
      if (r < 0.75) { const w = pick(WORDS); parts.push(rnd() < 0.15 ? w[0].toUpperCase() + w.slice(1) : w); }
      else if (r < 0.88) parts.push(pick(EXTRAS));
      else if (posts.length % 3 === 0) {
        // a list entry, mostly from the top 10,000, in a random form
        const kws = pick(sources);
        const rank = rnd() < 0.7 ? Math.floor(rnd() ** 2 * Math.min(10000, kws.length)) : Math.floor(rnd() * kws.length);
        let k = kws[rank];
        const f = rnd();
        if (f < 0.15) k = k.toUpperCase();
        else if (f < 0.25 && !/\s/.test(k) && !/^[#@]/.test(k)) k = "#" + k;
        else if (f < 0.3 && !/\s/.test(k) && !/^[#@]/.test(k)) k = "@" + k;
        else if (f < 0.4) k = k + pick(["!", ".", "'s", ",", "?"]);
        parts.push(k);
      }
    }
    posts.push(parts.join(" "));
  }
  return posts;
}

const POSTS = makePosts();

function testerResults(data, sizes) {
  const idx = new tester.KeywordIndex(data.keywords);
  const all = POSTS.map((p) => idx.match(p));
  const out = {};
  for (const size of sizes) {
    const n = Math.min(size, data.n);
    out[size] = all.map((hitsAll) => {
      const hits = hitsAll.filter((i) => i < n);
      return { blocked: hits.length > 0, hits: hits.length, rank: hits.length ? (data.rank ? data.rank[hits[0]] : hits[0] + 1) : undefined };
    });
  }
  return out;
}

const pickR = (r) => ({ blocked: r.blocked, hits: r.hits, rank: r.rank });

async function edgeResults(handle, source, strength, size) {
  const out = [];
  for (let i = 0; i < POSTS.length; i += LIMITS.maxPosts) {
    const req = new Request("http://localhost/spoiler-check", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ posts: POSTS.slice(i, i + LIMITS.maxPosts), source, strength, size, cast: false }),
    });
    const res = await handle(req);
    assert.equal(res.status, 200);
    out.push(...(await res.json()).results.map(pickR));
  }
  return out;
}

test("parity: tester matcher.js, extension engine and edge handler agree on every post", async () => {
  const handle = createHandler({ get: () => undefined });
  const strengthOf = Object.fromEntries(Object.entries(STRENGTHS).map(([k, v]) => [v, k]));
  const report = [];
  let comparisons = 0, disagreements = 0;
  for (const [source, presets] of Object.entries(index.profiles)) {
    for (const preset of presets) {
      const sizes = [200, 1000, 10000, 100000];
      const data = readList(TESTER_LISTS, source, preset);
      const ref = testerResults(data, sizes);
      const extData = readList(join(EXT_DIST, "lists"), source, preset);
      for (const size of sizes) {
        const ext = new Engine(extData, { size }).classifyAll(POSTS).map(pickR);
        const paths = { extension: ext };
        if (size <= EDGE_MAX) paths.edge = await edgeResults(handle, source, strengthOf[preset], size);
        for (const [name, got] of Object.entries(paths)) {
          let bad = 0;
          got.forEach((r, i) => {
            comparisons++;
            const want = ref[size][i];
            if (r.blocked !== want.blocked || r.hits !== want.hits || r.rank !== want.rank) bad++;
          });
          disagreements += bad;
          assert.equal(bad, 0, `${name} vs tester, ${source}/${preset} at ${size}: ${bad} posts differ`);
        }
        report.push(`${source}/${preset} size ${size}: ${ref[size].filter((r) => r.blocked).length} of ${POSTS.length} blocked`
          + `${size <= EDGE_MAX ? " (tester = extension = edge)" : " (tester = extension; edge capped)"}`);
      }
    }
  }
  console.log(`parity: ${POSTS.length} posts, ${comparisons.toLocaleString("en-GB")} post comparisons, ${disagreements} disagreements`);
  for (const line of report) console.log("  " + line);
  assert.equal(disagreements, 0);
});

// ---- Cast names add-on: the tester's Python result vs the extension engine and the edge handler

const VENV_PY = join(TOOLS, "..", ".venv", "bin", "python");
const FIXTURES = join(TOOLS, "extension", "test", "fixtures");
const TINY = JSON.parse(readFileSync(join(FIXTURES, "tiny-list.json"), "utf8"));
const TINY_CAST = JSON.parse(readFileSync(join(FIXTURES, "tiny-cast.json"), "utf8"));

// Invented posts only: the invented list entries and invented cast names in varied forms, mixed
// with ordinary words.
function addonPosts() {
  const rnd = rng(20261211);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const entries = [...TINY.keywords, ...TINY_CAST.keywords, "Fenwick", "Ashdale", "iron", "Quill", "Marrow"];
  const posts = [
    "Did you see Quillfeather at the premiere?", "Fresh sourdough", "sourdough with Marrowby", "Fenwick alone",
    "Fenwick Ashdale and #Marrowby", "iron man", "IRON MAN and Quillfeather's coat", "@quillfeather said hi",
    "Quillfeathers", "lentil soup, crossword puzzle and Marrowby", "#bookclub with Fenwick Ashdale!",
    "Train cancelled again, still on the platform.",
  ];
  while (posts.length < LIMITS.maxPosts) {
    const parts = [];
    const n = 2 + Math.floor(rnd() * 14);
    for (let i = 0; i < n; i++) {
      const r = rnd();
      if (r < 0.65) parts.push(pick(WORDS));
      else {
        let k = pick(entries);
        const f = rnd();
        if (f < 0.2) k = k.toUpperCase();
        else if (f < 0.3) k = k.toLowerCase();
        else if (f < 0.4 && !/\s/.test(k) && !/^[#@]/.test(k)) k = "#" + k;
        else if (f < 0.45 && !/\s/.test(k) && !/^[#@]/.test(k)) k = "@" + k;
        else if (f < 0.6) k = k + pick(["!", ".", "'s", ",", "?"]);
        parts.push(k);
      }
    }
    posts.push(parts.join(" "));
  }
  return posts;
}

test("parity: Cast names add-on, tester Python = extension engine = edge handler (invented data)", async (t) => {
  if (!existsSync(VENV_PY) || !existsSync(join(HERE, "tester_check.py"))) { t.skip("no .venv: the tester's Python is not available"); return; }
  const posts = addonPosts();
  const sizes = [1, 2, 3, 5];
  const cases = sizes.flatMap((size) => [{ size, addons: ["cast"] }, { size, addons: [] }]);
  const work = join(TOOLS, "extension", ".tmp-work", "addon-parity");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  let py;
  try {
    const out = execFileSync(VENV_PY, [join(HERE, "tester_check.py"), work], {
      input: JSON.stringify({ list: TINY, addon: { name: "cast", keywords: TINY_CAST.keywords }, posts, cases }),
      maxBuffer: 64 * 1024 * 1024,
    });
    py = JSON.parse(out.toString("utf8"));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const loaders = {};
  for (const src of ["official", "blind"]) {
    for (const preset of Object.values(STRENGTHS)) loaders[`${src}/${preset}`] = async () => ({ default: TINY });
    loaders[`addons/${src}/cast`] = async () => ({ default: TINY_CAST });
  }
  const handle = createHandler({ get: () => undefined }, loaders);
  const norm = (r) => ({ blocked: r.blocked, hits: r.hits, rank: r.rank ?? null, addon: r.addon ?? null });
  let comparisons = 0, caught = 0, addonOnly = 0;
  for (const [c, { size, addons }] of cases.entries()) {
    const cast = addons.length > 0;
    const want = py[c].map((r) => ({ blocked: r.muted, hits: r.n_hits, rank: r.rank, addon: r.addon }));
    const ext = new Engine(TINY, { size, addons: cast ? [{ name: "cast", keywords: TINY_CAST.keywords }] : [] }).classifyAll(posts).map(norm);
    const res = await handle(new Request("http://localhost/spoiler-check", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ posts, size, cast }),
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.addons, cast ? ["cast"] : []);
    const edge = body.results.map(norm);
    for (const [name, got] of Object.entries({ extension: ext, edge })) {
      const bad = got.filter((r, i) => JSON.stringify(r) !== JSON.stringify(want[i])).length;
      comparisons += got.length;
      assert.equal(bad, 0, `${name} vs tester Python, size ${size}, cast ${cast}: ${bad} posts differ`);
    }
    caught += want.filter((r) => r.blocked).length;
    addonOnly += want.filter((r) => r.blocked && r.rank === null && r.addon).length;
  }
  console.log(`add-on parity: ${posts.length} invented posts x ${cases.length} cases, ${comparisons.toLocaleString("en-GB")} comparisons, `
    + `0 disagreements (${caught} blocked verdicts, ${addonOnly} caught by the add-on alone)`);
  assert.ok(addonOnly > 0, "the add-on decides some posts");
});
