// spoiler-check: classify posts against the ranked muted-word lists.
//
// POST {posts: string[], strength?, size?, source?, cast?, reveal?}
//   -> {size, addons, results: [{blocked, hits, rank?, kind?, addon?}]}
//
// cast (boolean, default true) also matches the source's "Cast names" add-on (cast surnames and
// short character names) after the list, as the tester does: an add-on term with the same tokens
// as a list hit is not counted twice. A post caught only by the add-on has kind "add-on"; a post
// the add-on counted a hit for has addon: "cast". `addons` lists the add-ons used (["cast"] or []).
// Older callers see the same fields as before; with cast on, more posts can be blocked.
//
// Matching is the tester's matcher.js (whole words) through the shared engine.js. The lists are
// files bundled with the function and loaded lazily, one per source and strength, then cached in
// module scope. Post text is never logged or stored. `reveal` (the matched words) is ignored
// unless SPOILER_CHECK_ALLOW_REVEAL=true, so a public deployment cannot leak list words.
//
// This file only uses web APIs (Request, Response, TextDecoder), so the same handler runs under
// Deno, the Supabase edge runtime, and node for the parity tests.
import { Engine, STRENGTHS } from "./engine.js";
import { LOADERS, MAX_SIZE as BUILT_MAX } from "./lists/loaders.js";

export const LIMITS = {
  maxPosts: 500,
  maxPostChars: 5000,
  maxBodyBytes: 4 * 1024 * 1024,
  maxEngines: 2,
};

type Env = { get(key: string): string | undefined };
type ListData = { n: number; keywords: string[]; kind: number[]; kinds: string[]; rank?: number[] };
type AddonData = { n: number; keywords: string[] };
type Loaders = Record<string, () => Promise<{ default: ListData | AddonData }>>;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Config {
  origins: string[];
  anyOrigin: boolean;
  allowReveal: boolean;
  maxSize: number;
  defaultSize: number;
}

export function readConfig(env: Env, builtMax = BUILT_MAX): Config {
  const origins = (env.get("SPOILER_CHECK_ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const envMax = Number(env.get("SPOILER_CHECK_MAX_SIZE") || builtMax);
  const maxSize = Math.max(1, Math.min(Number.isFinite(envMax) ? Math.floor(envMax) : builtMax, builtMax));
  const envDefault = Number(env.get("SPOILER_CHECK_DEFAULT_SIZE") || 1000);
  return {
    origins: origins.filter((o) => o !== "*"),
    anyOrigin: origins.includes("*"),
    allowReveal: (env.get("SPOILER_CHECK_ALLOW_REVEAL") || "").toLowerCase() === "true",
    maxSize,
    defaultSize: Math.max(1, Math.min(Number.isFinite(envDefault) ? Math.floor(envDefault) : 1000, maxSize)),
  };
}

function corsHeaders(cfg: Config, origin: string | null): Record<string, string> {
  if (!origin) return {};
  if (cfg.anyOrigin) return { "Access-Control-Allow-Origin": "*" };
  if (cfg.origins.includes(origin)) return { "Access-Control-Allow-Origin": origin, "Vary": "Origin" };
  return {};
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

async function readBody(req: Request, max: number): Promise<string> {
  const declared = Number(req.headers.get("content-length") || "0");
  if (declared > max) throw new HttpError(413, `Request body over ${max} bytes.`);
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, `Request body over ${max} bytes.`);
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(buf);
}

interface Parsed { posts: string[]; preset: string; source: string; size: number; cast: boolean; reveal: boolean }

export function validate(body: unknown, cfg: Config): Parsed {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Body must be a JSON object.");
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.posts)) throw new HttpError(400, "posts must be an array of strings.");
  if (b.posts.length > LIMITS.maxPosts) throw new HttpError(413, `At most ${LIMITS.maxPosts} posts per request.`);
  b.posts.forEach((p, i) => {
    if (typeof p !== "string") throw new HttpError(400, `posts[${i}] must be a string.`);
    if (p.length > LIMITS.maxPostChars) throw new HttpError(413, `posts[${i}] is over ${LIMITS.maxPostChars} characters.`);
  });
  const strength = b.strength === undefined ? "standard" : b.strength;
  if (typeof strength !== "string" || !(strength in STRENGTHS)) {
    throw new HttpError(400, `strength must be one of ${Object.keys(STRENGTHS).join(", ")}.`);
  }
  const source = b.source === undefined ? "official" : b.source;
  if (source !== "official" && source !== "blind") throw new HttpError(400, "source must be official or blind.");
  let size = cfg.defaultSize;
  if (b.size !== undefined) {
    if (typeof b.size !== "number" || !Number.isInteger(b.size) || b.size < 1) throw new HttpError(400, "size must be a positive integer.");
    if (b.size > cfg.maxSize) throw new HttpError(400, `size must be at most ${cfg.maxSize} on this endpoint.`);
    size = b.size;
  }
  if (b.reveal !== undefined && typeof b.reveal !== "boolean") throw new HttpError(400, "reveal must be a boolean.");
  if (b.cast !== undefined && typeof b.cast !== "boolean") throw new HttpError(400, "cast must be a boolean.");
  return {
    posts: b.posts as string[],
    preset: (STRENGTHS as Record<string, string>)[strength],
    source,
    size,
    cast: b.cast !== false,
    reveal: b.reveal === true && cfg.allowReveal,
  };
}

// Module-scope caches, per set of loaders: parsed lists (by list) and built indexes (by list and
// size), the latter limited to LIMITS.maxEngines so memory stays bounded whatever sizes callers
// ask for. A warm instance answers from these; a cold one pays one list parse and index build.
type Caches = { lists: Map<string, Promise<ListData>>; addons: Map<string, Promise<AddonData | null>>; engines: Map<string, Promise<Engine>> };
const caches = new WeakMap<Loaders, Caches>();

function cachesFor(loaders: Loaders): Caches {
  let c = caches.get(loaders);
  if (!c) { c = { lists: new Map(), addons: new Map(), engines: new Map() }; caches.set(loaders, c); }
  return c;
}

function listData(loaders: Loaders, key: string): Promise<ListData> {
  const { lists } = cachesFor(loaders);
  let p = lists.get(key);
  if (!p) {
    const load = loaders[key];
    if (!load) throw new HttpError(404, "That list is not in this build.");
    p = load().then((m) => m.default as ListData);
    lists.set(key, p);
    p.catch(() => lists.delete(key));
  }
  return p;
}

// An add-on file (addons/<source>/<name>), or null when this build has none (fail soft, as the
// tester's addons.py: the add-on is then simply not used).
function addonData(loaders: Loaders, source: string, name: string): Promise<AddonData | null> {
  const { addons } = cachesFor(loaders);
  const key = `addons/${source}/${name}`;
  let p = addons.get(key);
  if (!p) {
    const load = loaders[key];
    if (!load) return Promise.resolve(null);
    // a broken add-on file drops the add-on for this instance rather than failing the request
    p = load().then((m) => m.default as AddonData, () => null);
    addons.set(key, p);
  }
  return p;
}

export function engineFor(loaders: Loaders, source: string, preset: string, size: number, cast = true): Promise<Engine> {
  const { engines } = cachesFor(loaders);
  const key = `${source}/${preset}#${size}${cast ? "+cast" : ""}`;
  let e = engines.get(key);
  if (e) {
    engines.delete(key);
    engines.set(key, e);   // most recently used last
    return e;
  }
  e = Promise.all([listData(loaders, `${source}/${preset}`), cast ? addonData(loaders, source, "cast") : null])
    .then(([data, castData]) => new Engine(data, {
      size,
      addons: castData && castData.keywords && castData.keywords.length ? [{ name: "cast", keywords: castData.keywords }] : [],
    }));
  engines.set(key, e);
  e.catch(() => engines.delete(key));
  while (engines.size > LIMITS.maxEngines) engines.delete(engines.keys().next().value as string);
  return e;
}

export function cachedEngineCount(loaders: Loaders): number {
  return cachesFor(loaders).engines.size;
}

export function createHandler(env: Env, loaders: Loaders = LOADERS as unknown as Loaders) {
  const cfg = readConfig(env);
  return async function handle(req: Request): Promise<Response> {
    const origin = req.headers.get("origin");
    const cors = corsHeaders(cfg, origin);
    const originRefused = !!origin && !cors["Access-Control-Allow-Origin"];
    try {
      if (req.method === "OPTIONS") {
        if (originRefused || !origin) return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
        return new Response(null, {
          status: 204,
          headers: {
            ...cors,
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
            "Access-Control-Max-Age": "86400",
          },
        });
      }
      if (req.method !== "POST") return json(405, { error: "Use POST." }, { ...cors, Allow: "POST, OPTIONS" });
      if (originRefused) return json(403, { error: "Origin not allowed." });
      const ctype = req.headers.get("content-type") || "";
      if (!/^application\/json\b/i.test(ctype)) return json(415, { error: "Content-Type must be application/json." }, cors);
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req, LIMITS.maxBodyBytes));
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, "Body is not valid UTF-8 JSON.");
      }
      const q = validate(body, cfg);
      const engine = await engineFor(loaders, q.source, q.preset, q.size, q.cast);
      const results = engine.classifyAll(q.posts, { reveal: q.reveal });
      return json(200, { size: engine.n, addons: engine.addons.map((a: { name: string }) => a.name), results }, cors);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message }, cors);
      // Never log the request: it holds the caller's posts.
      console.error("spoiler-check: internal error", e instanceof Error ? e.name : typeof e);
      return json(500, { error: "Internal error." }, cors);
    }
  };
}
