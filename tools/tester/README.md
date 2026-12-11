# Spoiler Shield tester

Paste social-media posts and see which ones the ranked muted-word list, a small in-browser model,
or both would hide, at a chosen strength and list size. Everything runs in the browser: the page
is a static site with no server code, and it makes no requests to other sites.

Unofficial fan tool, not affiliated with Marvel or Disney.

**Spoiler warning.** The site this folder builds contains the word lists, which are
spoiler-bearing by design. The page never shows a matched word unless you turn on "Show matched
words" under Advanced.

## Build and run

Requirements: node 24 and npm, Python 3.10 or newer (standard library only).

```sh
cd tools/tester/web && npm ci && cd -
python tools/tester/clf_setup.py          # smart model files into web/public/clf/, writes models.json
cd tools/tester/web && npm run build && cd -
python tools/tester/build_static.py       # writes tools/tester/site/
python -m http.server -d tools/tester/site 8777
```

Then open http://127.0.0.1:8777/. Any static file server works, and `tools/tester/site/` can be
hosted as it is (it needs a Content-Security-Policy that allows `wasm-unsafe-eval` for the 3D
mask's Meshopt decoder and the model runtime, and `blob:` images for the embedded glTF textures,
if you set one at all).

`clf_setup.py` takes the int8 ONNX files from `models/` when they are in the checkout and
otherwise downloads them from the Hugging Face repositories named in `models/models.json`
(`hf_namespace` is the one value to change). Skip it and the word list still works; the smart model
then reports that it cannot be downloaded.

Development: `npm run dev` in `web/` serves the app with hot reload; build the static site once so
that `/lists` and `/clf/mask.json` exist, and serve `site/` next to it (the dev server proxies those
paths to port 8765, so `python -m http.server -d tools/tester/site 8765`).

## Layout

| Path | What it is |
| --- | --- |
| `web/` | the app: Vite, React, TypeScript, Tailwind CSS v4, shadcn/ui, three.js via @react-three/fiber |
| `web/DESIGN.md` | design spec: tokens, type, layout, components |
| `web/public/models/mask.glb` | the 3D mask (see `ASSETS.md`) |
| `web/public/env/studio.hdr`, `web/public/poster.jpg` | lighting environment and the poster still |
| `web/scripts/` | review scripts (headless Chromium through puppeteer-core; set the browser path inside each script) |
| `matcher.js` (+ `matcher.d.ts`) | the whole-word matcher that the app, the extension and the edge function share |
| `clf/` | smart model pre-processing shared by the browser worker and node (`core.mjs`, `wordpiece.mjs`, `preprocess.mjs`), invented parity sentences, the int8 thresholds |
| `clf_setup.py` | copies (or downloads) the model files and the onnxruntime-web runtime, writes `web/src/lib/clf/models.json` |
| `build_static.py` | writes `site/`: the built app plus the compact lists, add-ons and the mask set from `lists/` |
| `assets-src/` | scripts that built the 3D asset and poster (the original download is not in this repository) |
| `ASSETS.md`, `licenses/` | provenance and licence texts for every third-party asset |
| `demo/` | the kaviri-filmed README demo |
| `legacy/vendor/fonts/` | fonts the Chrome extension's placard uses |

## Using it

Write or paste a post and press Enter (Shift+Enter for a line break). Each post is checked as soon
as it is added; pasting several lines offers to add them as separate posts or as one. Changing any
control re-checks the whole feed. The feed lives in memory only.

"Filter with" offers Word list (the default on a first visit, no download), Smart model, or Both
(hide a post when either catches it; each row says which). Word list shows Strength and List size
plus the optional Extras (cast names, on by default; names that are everyday words and common
spoiler vocabulary under More settings). Smart model shows Model (Lite, 5.2 MB, or Standard,
22.9 MB, both int8 ONNX) and Sensitivity: Careful hides about 1% and Balanced about 5% of ordinary
posts that have nothing to do with the film. The choice is remembered in the browser
(localStorage).

The model reads entity-masked text: names from the top 2,000 entries of the blind, balanced list
plus the film title become the word `ENTITY` (Standard) or one placeholder token (Lite). That
mask set is list content, so it is written into `site/clf/mask.json` at build time, never into
`web/`.

Query flags (for screenshots and testing): `?still` (no motion), `?nogl` (poster instead of 3D),
`?sample`, `?posts=a|b|c`, `?strength=cautious|balanced|maximum_protection`,
`?filter=list|smart|both`, `?model=lite|standard`, `?sensitivity=careful|balanced`,
`?extras=cast,everyday,vocab` (or `none`), `?advanced`, `?demo=error`, `?probe`, `?clfprobe`,
`?fx=hidden|shown|surge|allhidden|nonehidden|peek|glance`.

## Smart model parity

`clf/parity_node.mjs` scores the invented sentences of `clf/sentences.py` with the same code the
browser worker uses (onnxruntime-web, WASM, one thread). The model cards on Hugging Face give the
expected scores and the Python pre-processing.

## 3D asset

The mask is "Doctor Doom's Mask" by Nicolas_Laube (CC BY 4.0; see `ASSETS.md`): a fan-made sculpt,
not an official asset. `assets-src/process_owner_model.py` re-encodes the original download
(textures to WebP, Meshopt geometry) and `assets-src/render_poster.py` renders the poster in
Blender; the original download is not redistributed here.
