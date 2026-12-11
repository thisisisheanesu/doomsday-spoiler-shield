// Cold start, per-request latency and memory of the spoiler-check handler on the real lists.
// Prints numbers only (times, sizes, counts), never list words.
//
//   node tools/edge/build.mjs --max-size 100000 --out tools/edge/.bench/spoiler-check
//   tools/edge/.bin/deno run --allow-read --allow-env --v8-flags=--expose-gc tools/edge/bench.ts \
//     tools/edge/.bench/spoiler-check 100000
//
// One size per process, so each run is a true cold start.
const [dir, sizeArg, sourceArg = "official", strengthArg = "standard"] = Deno.args;
const size = Number(sizeArg);
// deno-lint-ignore no-explicit-any
const gc = (globalThis as any).gc as (() => void) | undefined;
const mb = (n: number) => Math.round(n / 1e5) / 10;

function posts(n: number, seed: number): string[] {
  const words = ("the train was late again so i read the whole paper on the platform my sister made soup tonight " +
    "and it was perfect anyone else watching the rain from a cafe window garden tomatoes finally ripe meeting moved " +
    "to thursday new running shoes feel great the dog stole a sock again bread from scratch weekend plans hiking " +
    "football match lost my keys found them in the fridge library card renewed coffee too strong jurassic park still " +
    "holds up the matrix rewatch titanic soundtrack back to the future toy story casablanca jaws").split(" ");
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  return Array.from({ length: n }, () => {
    const len = 8 + Math.floor(rnd() * 40);
    const w = Array.from({ length: len }, () => words[Math.floor(rnd() * words.length)]);
    if (rnd() < 0.2) w.push("#weekend", "@friend", "https://example.com/a");
    return w.join(" ");
  });
}

gc?.();
const base = Deno.memoryUsage();
const t0 = performance.now();
const { createHandler } = await import(`${Deno.realPathSync(dir)}/handler.ts`);
const tImport = performance.now() - t0;
const env = { get: (k: string) => ({ SPOILER_CHECK_MAX_SIZE: String(size) } as Record<string, string>)[k] };
const handle = createHandler(env);

function req(body: unknown) {
  return new Request("http://localhost/spoiler-check", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

const batch = posts(100, 1);
const t1 = performance.now();
const first = await handle(req({ posts: batch, size, source: sourceArg, strength: strengthArg }));
const firstBody = await first.json();
const cold = performance.now() - t1;
if (first.status !== 200) throw new Error(`status ${first.status}: ${firstBody.error}`);

const times: number[] = [];
let blocked = 0;
for (let i = 0; i < 60; i++) {
  const b = posts(100, 1000 + i);
  const a = performance.now();
  const r = await handle(req({ posts: b, size, source: sourceArg, strength: strengthArg }));
  const body = await r.json();
  times.push(performance.now() - a);
  if (i >= 10) blocked += body.results.filter((x: { blocked: boolean }) => x.blocked).length;
}
const warm = times.slice(10).sort((a, b) => a - b);
gc?.();
const after = Deno.memoryUsage();
console.log(JSON.stringify({
  size, list: `${sourceArg}/${strengthArg}`,
  module_import_ms: Math.round(tImport),
  cold_first_request_ms: Math.round(cold),
  warm_request_100_posts_median_ms: Math.round(warm[warm.length >> 1] * 100) / 100,
  warm_request_100_posts_p95_ms: Math.round(warm[Math.floor(warm.length * 0.95)] * 100) / 100,
  per_post_median_us: Math.round(warm[warm.length >> 1] * 10),
  rss_mb_before: mb(base.rss), rss_mb_after: mb(after.rss),
  heap_mb_before: mb(base.heapUsed), heap_mb_after: mb(after.heapUsed),
  synthetic_posts_blocked_of_5000: blocked,
}));
