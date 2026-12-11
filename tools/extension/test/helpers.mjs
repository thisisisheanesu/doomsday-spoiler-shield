// Test helpers: the invented word list, an Engine over it, and the page scripts loaded into
// node's global scope (they are plain scripts that attach to globalThis).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHTML } from "./minidom.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const EXT = join(HERE, "..");
export const DIST = join(EXT, "dist");

await import("../src/settings.js");
await import("../src/adapters.js");
await import("../src/shield.js");

// The engine is tested from dist/, where build.mjs puts it next to the tester's matcher.js.
export const { Engine, STRENGTHS } = await import("../dist/engine.js");

// A tiny invented list in the compact list format. No film words: these are the test vocabulary.
export const TINY = JSON.parse(readFileSync(join(HERE, "fixtures", "tiny-list.json"), "utf8"));

export function tinyEngine(opts = {}) {
  return new Engine(TINY, { size: 100, ...opts });
}

// An invented "Cast names" add-on in the add-on file format (invented names, plus two entries
// that repeat list entries and one repeated name, for the count-once rule). Never the real add-on.
export const TINY_CAST = JSON.parse(readFileSync(join(HERE, "fixtures", "tiny-cast.json"), "utf8"));

export function castEngine(opts = {}) {
  return tinyEngine({ addons: [{ name: "cast", keywords: TINY_CAST.keywords }], ...opts });
}

export function fixture(name) {
  return parseHTML(readFileSync(join(HERE, "fixtures", `${name}.html`), "utf8"));
}

// A classify function over an engine that also records how many texts it was asked about.
export function recorder(engine, opts = {}) {
  const calls = [];
  const fn = async (texts) => { calls.push(texts.length); return engine.classifyAll(texts, opts); };
  fn.calls = calls;
  return fn;
}

export const G = globalThis;
