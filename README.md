# Doomsday Spoiler Shield

Ranked muted-word lists, and a few small tools built on them, for avoiding spoilers for
*Avengers: Doomsday* (release 18 December 2026) on X and on other sites that let you mute or
filter words.

Unofficial fan tool, not affiliated with Marvel or Disney.

**Try it in your browser:** <https://thisisisheanesu.github.io/doomsday-spoiler-shield/>. Paste a post and see whether it would be hidden. It runs entirely on your device and the matched words stay masked.

> **Spoiler warning.** The files under `lists/` are spoiler-bearing by design: they contain names
> and terms connected with the film, ranked by how likely they are to appear in spoilers, and the
> `official` lists also reflect what the official marketing showed. Do not open them if you are
> avoiding spoilers. The import helper pages start in a masked mode that does not show the entries
> (see [Use the lists on X](#use-the-lists-on-x)). This README, the code, the documentation and the
> model cards are written to be spoiler-free.

<!-- tester-demo:start -->
## Demo

[![The tester checking invented posts as they are typed in: everyday posts are shown, a made-up joke theory about the upcoming film is blacked out as Hidden, every click of Add post sends lightning across the mask, hovering a hidden row makes the mask go dark, and a peek reveals the post while the words that caused it stay hidden](tools/tester/demo/demo.gif)](tools/tester/demo/demo.mp4)

Filmed by a script with kaviri: [kaviri.dev](https://kaviri.dev)

The GIF is re-filmed automatically by the [`demo` workflow](.github/workflows/demo.yml) whenever the
tester changes, using the [kaviri GitHub action](https://github.com/kaviridev/kaviri). Click the GIF, or
open [`demo.mp4`](tools/tester/demo/demo.mp4), for the full-quality video.

Every post in the demo is invented (the film posts are obvious jokes and guesses, not leaks), and
the words that caused a block stay hidden. The script is `tools/tester/demo/demo.jsonl`, and
`tools/tester/demo/record.sh` films it on a laptop the same way the workflow does.
<!-- tester-demo:end -->

## What is in this repository

| Path | What it is |
| --- | --- |
| `lists/` | The exported word lists (release v0.4): account-sized lists for X, import helpers, tiers, cumulative budget lists, add-ons, and compact lists for the tools. CC0 1.0. See `lists/README.md`. |
| `tools/tester/` | A web page that shows which posts a list, a small in-browser model, or both would hide. Static, runs fully in the browser. |
| `tools/extension/` | A Chrome (Manifest V3) extension that hides matching posts on X, Bluesky, Threads, Reddit, YouTube, Mastodon and TikTok. No network requests. |
| `tools/edge/` | A Supabase (Deno) edge function that classifies posts against the lists over HTTP. |
| `tools/shield_build.mjs` | Shared build helpers for the extension and the edge function. |
| `models/` | The two small in-browser models (int8 ONNX) and their tokenisers, plus `models/models.json`, which names their Hugging Face repositories. |
| `docs/` | How to enter the lists into X by hand, and where X's muting applies. |
| `scripts/check_release.py` | The safety check run before anything here is pushed. |

The research pipeline that builds the lists (knowledge graph, evidence extraction, ranking,
back-testing, model training) is not part of this repository.

## Use the lists on X

X has no import and no API for muted words: entries are added one at a time in the website or the
app (Settings and privacy, Privacy and safety, Mute and block, Muted words). Muted words belong to
the account, so entries added once also apply in the Android and iOS apps. Read
`docs/x_import_guide.md` for the details. The essentials:

* Use the account-sized lists in `lists/x_fit/avengers_doomsday/<profile>/list_<N>.txt`, N = 25,
  50, 100, 150 or 200. X documents no maximum; users report a cap of 200 entries. If X refuses
  entries, use the `conservative/` versions (100 entries, 70 characters).
* Pick a profile. `blind` uses no promotional material at all (title forms, generic spoiler
  vocabulary, franchise knowledge and long-run popularity). `official` adds what official marketing
  showed; it should protect better, but reading it tells you what the marketing contained. If you
  have avoided the trailers, enter `blind` yourself, or ask someone who does not mind to enter
  `official` on your own signed-in phone.
* To enter a list without reading it, open `lists/import/avengers_doomsday/<profile>/list_<N>.html`
  in a browser: a static page that copies the next entry to the clipboard on a tap, remembers your
  position and starts in a masked mode. `list_<N>_chunks/` holds the same list in sessions of 25.
* For every entry choose Home timeline and Notifications, From anyone. Lists are cut into blocks of
  25 in rank order, so stopping at the end of any block leaves you with an exact top 25, top 50,
  and so on.
* Work at an ordinary human pace and stop if X shows an error or a rate-limit message. Do not use
  tools that fill in X's form automatically: X's rules prohibit scripting its website.
* Muting only matches post text. Search, Explore, trends, images, video and link cards are not
  covered (`docs/x_surface_matrix.md`).

Elsewhere: Bluesky, Mastodon, Threads and several other apps have muted-word or filter settings
that also take one entry at a time; the same files work there, but matching rules differ by
platform and were not tested. The Chrome extension applies the lists on several sites at once.

## Run the tester

Requirements: node 24 and npm, Python 3.10 or newer (standard library only).

```sh
cd tools/tester/web && npm ci && cd -
python tools/tester/clf_setup.py           # model files from models/ (or Hugging Face) into the app
cd tools/tester/web && npm run build && cd -
python tools/tester/build_static.py        # writes tools/tester/site/ from lists/
python -m http.server -d tools/tester/site 8777
```

Open http://127.0.0.1:8777/. The page runs entirely in the browser and makes no requests to other
sites. It never shows a matched word unless you turn on "Show matched words" under Advanced. Details
and query flags: `tools/tester/README.md`.

## Chrome extension

```sh
python tools/tester/build_static.py        # once (needs the web build above)
node tools/extension/build.mjs             # writes tools/extension/dist/
```

Load `tools/extension/dist` with Developer mode, Load unpacked (Chrome 116 or later). The extension
is not in any store. It makes no network requests, never acts on your accounts and only hides page
elements in your own browser. Tests: `node --test tools/extension/test/*.test.mjs`. Details, site
coverage and limits: `tools/extension/README.md`.

## Edge function

```sh
python tools/tester/build_static.py        # once
node tools/edge/build.mjs                  # writes tools/edge/supabase/functions/spoiler-check/
deno test --allow-read tools/edge/test/
```

`POST {"posts": [...], "strength": "standard", "size": 1000}` returns, per post, whether it is
blocked and the rank and kind of the best matching entry (never the word, unless the operator
unlocks it). Nothing is deployed; see `tools/edge/README.md` for deployment, limits and CORS.

## Smart models

Two small classifiers judge whether a post reveals something about a film's content, as opposed to
hype, speculation or ordinary chat. They run in the browser with onnxruntime-web. A larger one is
published for server use.

| Model | Size | Runs in | Hugging Face |
| --- | --- | --- | --- |
| Lite (distilled, 5.1M parameters) | 5.2 MB int8 | browser, edge | [thisisisheanesu/doomsday-spoiler-shield-lite](https://huggingface.co/thisisisheanesu/doomsday-spoiler-shield-lite) |
| Standard (all-MiniLM-L6-v2 fine-tune, 22.7M) | 22.9 MB int8 | browser | [thisisisheanesu/doomsday-spoiler-shield-standard](https://huggingface.co/thisisisheanesu/doomsday-spoiler-shield-standard) |
| SmolLM2-360M fine-tune (362M) | 1.45 GB fp32 | server or GPU | [thisisisheanesu/doomsday-spoiler-shield-smollm2-360m](https://huggingface.co/thisisisheanesu/doomsday-spoiler-shield-smollm2-360m) |

Names that the lists know are replaced by a placeholder before the model reads a post, so the model
judges what a post says rather than which names it contains. The model cards describe inputs,
thresholds and usage in Python and onnxruntime-web.

## How the lists are made

In plain words, without the film-specific details:

1. **A map of the universe.** Characters, actors, teams, places, storylines and objects come from
   Wikidata (CC0), with typed links such as "portrayed by", "alias of" and "member of". Names that
   text cannot tell apart are merged. Every fact is dated, so a past film can be scored using only
   what was known before it came out.
2. **Baseline relevance.** Each entry gets a baseline from its place on that map, measured from the
   film's series and earlier films with a ranking that penalises very connected hubs (so "being in
   the franchise" alone does not make something relevant), blended with long-run popularity.
3. **Official evidence.** Official trailers, teasers, spots and cast announcements, read locally,
   raise the relevance of what they show or name, with diminishing returns for repeats, and spread
   a bounded share of that to linked entries. Absence from marketing never lowers anything:
   surprise appearances are what the shield is for. The `blind` profile skips this step.
4. **Ways of writing each name.** Full names, first names, surnames, aliases, civilian names,
   initials, hashtags, run-together and hyphenated forms, plus realistic misspellings: keyboard
   slips (scored by key distance on desktop and phone layouts), common spelling errors, and
   deliberate filter dodging such as masked letters or number substitutions. Each form gets its own
   probability.
5. **How X matches.** Every candidate goes through one simulator of X's documented and published
   matching rules (case ignored, whole words, phrases as adjacent words, a word also matching its
   hashtag). Only entries that behave the same under every uncertain rule go into account lists.
6. **Ambiguity, per word.** A common word used as a hero name collides with unrelated posts far
   more often than that hero's distinctive civilian name. The pipeline estimates each entry's rate
   of matching unrelated text from background corpora, with an uncertainty-aware prior so a rare
   word with no observed unrelated use still gets a small, non-zero rate.
7. **Coverage, not scores.** The list is chosen greedily for the largest gain in modelled spoiler
   coverage minus a penalty for blocking unrelated posts, counting overlap exactly: a surname
   already on the list makes the full name nearly worthless, while a misspelling is not assumed to
   be covered by the correct spelling. Every prefix of the ranked list is meant to be a good list
   of its length, which is why the lists are cumulative.
8. **Presets and tiers.** Presets (`maximum_protection`, `balanced`, `cautious`,
   `minimal_collateral`) set how much unrelated blocking one unit of protection is worth. Tiers 1
   to 5 are segments of the order, cut where the gain per entry drops by a factor of ten.
9. **Back-testing without leakage.** The same pipeline is run for past Marvel films using only
   pre-release information, and the resulting lists are scored by direct matching against held-out
   discussion from after each release. Nothing fitted on a film is used to score that film.

## Measured results

All numbers are from back-tests on past films, not on this film, and should be read with the
caveats below.

**Word list (release v0.4).** At 100 words, averaged over 22 past Marvel films: coverage 0.2385 of
the held-out spoiler discussion, while blocking 13.8 of about 2,600 unrelated background
discussion units per film.

**Smart models.** On 5 held-out past films, against teacher-LLM labels (area under the ROC curve
for "reveals something" against everything else, macro over films): Standard 0.901, Lite 0.866,
SmolLM2-360M 0.922.

**What each option hides** (percent of comments hidden on the 5 held-out films, macro over films):

| Option | Spoilers | Harmless film talk | Unrelated posts |
| --- | --- | --- | --- |
| Word list, 200 words | 35.8 | 29.1 | 0.6 |
| Standard model, Careful | 29.2 | 1.4 | 0.9 |
| Standard model, Balanced | 66.5 | 10.9 | 4.6 |
| Word list 200 or Standard Balanced | 76.7 | 36.2 | 5.1 |

The list hides by topic: it hides about as much harmless talk about the film as it hides spoilers.
The model hides by content and leaves most harmless film talk alone, but at Balanced it also hides
about 1 in 20 unrelated posts. Used together they catch the most.

**Caveats.**

* "Spoiler" means what an AI labeller said. The model labels come from open-weight teacher LLMs
  (Qwen3.6-35B-A3B for the labels, microsoft/phi-4 as a second opinion), and no person checked
  them. Agreement was moderate: Cohen's kappa 0.712 between two differently worded prompts to the
  same teacher, and 0.551 between the two teachers.
* The test text is Reddit comments about past films, not X posts about this film.
* Five held-out films make the model figures indicative only.
* The models miss short posts that pair a name with slang and say nothing else; only a word list
  (or the cast names add-on) hides those. They read English only.
* Nothing was tested against a live X account. X's entry limit (200) and length limit (140
  characters) are user reports, not documented facts.

## Licences

* **Code** (`tools/`, `scripts/`, `.github/`): Apache License 2.0 (`LICENSE`).
* **Word lists** (`lists/`): CC0 1.0 (`lists/LICENSE`). Built from Wikidata (CC0) and the project's
  own measurements. The `zipf` fields in the cast add-on JSON files are word frequencies from the
  wordfreq data, which is licensed CC BY-SA 4.0; see `THIRD_PARTY_NOTICES.md`.
* **Models**: Standard and SmolLM2-360M under Apache License 2.0 (as their base models); Lite under
  CC0 1.0. See each model card.
* **Third-party assets** in the tester (fonts under the SIL Open Font License, the 3D mask under
  CC BY 4.0 by Nicolas_Laube, the studio HDRI under CC0, onnxruntime-web and other npm packages
  under MIT and similar licences): `THIRD_PARTY_NOTICES.md` and `tools/tester/ASSETS.md`.

No footage, images, scripts, captions, transcripts or other story content is included, and no
discussion text from the corpora used for measurement. Film titles, character names and other marks
belong to their owners and are used only to identify what the lists refer to. "X" and "Twitter"
are trademarks of X Corp.

Unofficial fan tool, not affiliated with Marvel or Disney.
