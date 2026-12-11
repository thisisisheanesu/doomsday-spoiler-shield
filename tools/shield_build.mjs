// Shared build helpers for the delivery wrappers (tools/extension and tools/edge), so both copy
// the tester's matcher, compact lists and the default add-on the same way instead of each keeping
// its own copy.
//
// The lists hold film-specific words. Nothing here prints, logs or returns keyword text: callers
// get file names, counts and byte sizes only.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TOOLS = dirname(fileURLToPath(import.meta.url));
export const TESTER = join(TOOLS, "tester");
export const TESTER_SITE_LISTS = join(TESTER, "site", "lists");
export const MATCHER = join(TESTER, "matcher.js");
export const ENGINE = join(TOOLS, "extension", "src", "engine.js");

// Copies matcher.js unchanged. It is already an ES module, so no wrapping is needed.
export function copyMatcher(destDir) {
  mkdirSync(destDir, { recursive: true });
  copyFileSync(MATCHER, join(destDir, "matcher.js"));
}

// Copies engine.js (the shared classify step on top of matcher.js).
export function copyEngine(destDir) {
  mkdirSync(destDir, { recursive: true });
  copyFileSync(ENGINE, join(destDir, "engine.js"));
}

// Reads lists/index.json (profile and preset names only, no words).
export function listIndex(src = TESTER_SITE_LISTS) {
  const p = join(src, "index.json");
  if (!existsSync(p)) {
    throw new Error(`no compact lists at ${p}: run python tools/tester/build_static.py first`);
  }
  return JSON.parse(readFileSync(p, "utf8"));
}

// Keeps the top `maxSize` entries of a compact list. Pure: the order and the rank and kind columns
// are sliced together, so a truncated list gives the same result as the full list cut at size.
export function truncateList(data, maxSize) {
  if (!maxSize || data.n <= maxSize) return data;
  const out = { ...data, n: maxSize, keywords: data.keywords.slice(0, maxSize), kind: data.kind.slice(0, maxSize) };
  if (data.rank) out.rank = data.rank.slice(0, maxSize);
  out.truncated_from = data.n;
  return out;
}

// Copies every compact list into destDir/<profile>/<preset>.json, optionally truncated.
// Returns [{file, n, bytes}] and writes destDir/index.json. Never prints list content.
export function copyLists(destDir, { maxSize = 0, src = TESTER_SITE_LISTS } = {}) {
  const idx = listIndex(src);
  const written = [];
  const profiles = {};
  for (const [profile, presets] of Object.entries(idx.profiles)) {
    for (const preset of presets) {
      const from = join(src, profile, `${preset}.json`);
      const to = join(destDir, profile, `${preset}.json`);
      mkdirSync(dirname(to), { recursive: true });
      if (maxSize) {
        const data = truncateList(JSON.parse(readFileSync(from, "utf8")), maxSize);
        writeFileSync(to, JSON.stringify(data));
        written.push({ file: `${profile}/${preset}.json`, n: data.n, bytes: statSync(to).size });
      } else {
        copyFileSync(from, to);
        const n = JSON.parse(readFileSync(from, "utf8")).n;
        written.push({ file: `${profile}/${preset}.json`, n, bytes: statSync(to).size });
      }
      (profiles[profile] ||= []).push(preset);
    }
  }
  const max = maxSize ? Math.min(maxSize, idx.max_size) : idx.max_size;
  writeFileSync(join(destDir, "index.json"), JSON.stringify({ v: 1, event: idx.event, max_size: max, profiles }, null, 1));
  return written;
}

// The add-ons the wrappers ship: only the default "Cast names" list (addons.py "cast"), not the
// aggressive cast list or the generic vocabulary.
export const SHIPPED_ADDONS = ["cast"];

// Copies the shipped add-ons (build_static.py's lists/addons/<profile>/<name>.json, terms only)
// into destDir/addons/<profile>/<name>.json for every profile of lists/index.json that has them,
// and records {profile: {name: n}} as "addons" in destDir/index.json when that file exists (run
// copyLists first). A missing add-on is skipped (fail soft, as in addons.py). Returns
// [{file, n, bytes}]; never prints or returns terms.
export function copyAddons(destDir, { src = TESTER_SITE_LISTS, names = SHIPPED_ADDONS } = {}) {
  const idx = listIndex(src);
  const written = [];
  const addons = {};
  for (const profile of Object.keys(idx.profiles)) {
    for (const name of names) {
      const from = join(src, "addons", profile, `${name}.json`);
      if (!existsSync(from)) continue;
      const to = join(destDir, "addons", profile, `${name}.json`);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
      const n = JSON.parse(readFileSync(from, "utf8")).n;
      written.push({ file: `addons/${profile}/${name}.json`, n, bytes: statSync(to).size });
      (addons[profile] ||= {})[name] = n;
    }
  }
  const indexPath = join(destDir, "index.json");
  if (existsSync(indexPath)) {
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    writeFileSync(indexPath, JSON.stringify({ ...index, addons }, null, 1));
  }
  return written;
}

export function summariseAddons(written) {
  const bytes = written.reduce((s, w) => s + w.bytes, 0);
  return `${written.length} add-on lists, ${(bytes / 1e3).toFixed(1)} kB, ${written.map((w) => w.n.toLocaleString("en-GB")).join("/")} entries`;
}

export function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const a = join(from, name), b = join(to, name);
    if (statSync(a).isDirectory()) copyTree(a, b);
    else copyFileSync(a, b);
  }
}

export function summarise(written) {
  const bytes = written.reduce((s, w) => s + w.bytes, 0);
  return `${written.length} lists, ${(bytes / 1e6).toFixed(1)} MB, ${written.map((w) => w.n.toLocaleString("en-GB")).join("/")} entries`;
}

export { resolve };
