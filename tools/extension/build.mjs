// Builds the extension into tools/extension/dist/ and zips it.
//
//   node tools/extension/build.mjs          # dist/ + spoiler-shield-<version>.zip
//   node tools/extension/build.mjs --test   # dist-test/: also runs on http://127.0.0.1 fixture pages
//
// Copies src/, the tester's matcher.js (unchanged), the compact lists from tools/tester/site/
// (run python tools/tester/build_static.py first) and the default "Cast names" add-on
// (lists/addons/<source>/cast.json). Prints file names, counts and sizes only: the
// lists are a release artefact and are never printed.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyAddons, copyLists, copyMatcher, copyTree, listIndex, summarise, summariseAddons, TESTER } from "../shield_build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "src");
const test = process.argv.includes("--test");
const OUT = join(HERE, test ? "dist-test" : "dist");

const FILES = ["manifest.json", "background.js", "engine.js", "settings.js", "adapters.js", "shield.js", "content.js",
  "popup.html", "popup.js", "options.html", "options.js", "ui.css"];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const f of FILES) copyFileSync(join(SRC, f), join(OUT, f));
copyTree(join(SRC, "icons"), join(OUT, "icons"));
copyMatcher(OUT);
const fonts = join(OUT, "vendor", "fonts");
mkdirSync(fonts, { recursive: true });
for (const f of ["cinzel-latin-wght-normal.woff2", "eb-garamond-latin-wght-normal.woff2", "eb-garamond-latin-wght-italic.woff2",
  "LICENSE-Cinzel.txt", "LICENSE-EB-Garamond.txt", "README.txt"]) {
  copyFileSync(join(TESTER, "legacy", "vendor", "fonts", f), join(fonts, f));
}
let written, addonsWritten;
if (test) {
  // Test builds hold the invented test list in place of every real list, so the end-to-end run
  // is deterministic and never touches film words. The real lists go to lists-real/ for the
  // in-browser timing run only (it reports times and sizes, never words).
  // The invented cast add-on (test/fixtures/tiny-cast.json) likewise replaces the real one.
  written = copyLists(join(OUT, "lists-real"));
  addonsWritten = copyAddons(join(OUT, "lists-real"));
  const tiny = readFileSync(join(HERE, "test", "fixtures", "tiny-list.json"), "utf8");
  const tinyCast = readFileSync(join(HERE, "test", "fixtures", "tiny-cast.json"), "utf8");
  for (const [profile, presets] of Object.entries(listIndex().profiles)) {
    mkdirSync(join(OUT, "lists", profile), { recursive: true });
    for (const preset of presets) writeFileSync(join(OUT, "lists", profile, `${preset}.json`), tiny);
    mkdirSync(join(OUT, "lists", "addons", profile), { recursive: true });
    writeFileSync(join(OUT, "lists", "addons", profile, "cast.json"), tinyCast);
  }
} else {
  written = copyLists(join(OUT, "lists"));
  addonsWritten = copyAddons(join(OUT, "lists"));
}

const manifest = JSON.parse(readFileSync(join(SRC, "manifest.json"), "utf8"));
if (test) {
  // Test builds only: run on local fixture pages, with ?site=<adapter> choosing the adapter.
  writeFileSync(join(OUT, "testmode.js"), "globalThis.__DSS_TEST__ = true;\n");
  manifest.name += " (test build)";
  manifest.content_scripts.push({
    matches: ["http://127.0.0.1/*"],
    js: ["testmode.js", ...manifest.content_scripts[0].js],
    run_at: "document_idle",
  });
}
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));

const bytes = (dir) => Number(execFileSync("du", ["-sb", dir]).toString().split("\t")[0]);
console.log(`wrote ${OUT}: ${summarise(written)}; ${summariseAddons(addonsWritten)}; package ${(bytes(OUT) / 1e6).toFixed(1)} MB`);

if (!test) {
  const zip = join(HERE, `spoiler-shield-${manifest.version}.zip`);
  if (existsSync(zip)) rmSync(zip);
  execFileSync("zip", ["-q", "-r", "-9", zip, "."], { cwd: OUT });
  console.log(`zipped ${zip}: ${(statSync(zip).size / 1e6).toFixed(1)} MB`);
}
