# Word lists (release v0.4)

> **Spoiler warning.** Every file in this folder except this README and `LICENSE` contains
> spoiler-bearing words for *Avengers: Doomsday*. Do not open them if you are avoiding spoilers.
> To enter a list without reading it, use the masked import pages in `import/` (see below).

Unofficial fan tool, not affiliated with Marvel or Disney. Licence: CC0 1.0 (`LICENSE`), except
the `zipf` and `common_word_zipf` fields of the cast add-on JSON files, which are wordfreq data
under CC BY-SA 4.0 (see `../THIRD_PARTY_NOTICES.md`).

`<event>` is `avengers_doomsday`. `<profile>` is `blind` (no promotional material used) or
`official` (adds what official marketing showed; reading it tells you what the marketing
contained). Presets: `balanced` (default), `cautious`, `maximum_protection`, `minimal_collateral`.

| Path | What it is | Use it for |
| --- | --- | --- |
| `x_fit/<event>/<profile>/list_<N>.txt` | Lists that fit one X account under the reported limits (200 entries, 140 characters), N = 25, 50, 100, 150, 200, default preset; one entry per line, UTF-8 | Entering by hand on X and similar apps |
| `x_fit/<event>/<profile>/conservative/list_<N>.txt` | The same under conservative limits (100 entries, 70 characters) | If X refuses entries |
| `import/<event>/<profile>/list_<N>.html` | A static page that copies the next entry to the clipboard on a tap, remembers your position, and starts masked | Entering a list without reading it |
| `import/<event>/<profile>/list_<N>_chunks/` | The same list in sessions of 25 | Entering in several sittings |
| `import/<event>/<profile>/list_<N>.json` | The list as a JSON array | Your own tools |
| `tiers/<event>/<profile>/<preset>/tier_<k>_<name>.txt` | Tiers 1 (essential) to 5 (multiversal), each a segment of the ranked order | Long lists for tools that take thousands of words |
| `research/<event>/<profile>/<preset>/top_<N>.txt` | Cumulative top-N lists, N = 100 to 100,000 | The same, at fixed budgets |
| `addons/<event>/<profile>/cast_surnames*.json`, `.txt` | Bare surnames of the central cast and short character names (`_aggressive` adds names that are ordinary words) | The tester's and extension's "Cast names" extra |
| `addons/<event>/generic_vocabulary.json`, `.txt` | Generic spoiler vocabulary common to any film | The tester's "Spoiler vocabulary" extra |
| `compact/<profile>/<preset>.json`, `compact/index.json` | The top 100,000 entries of each ranked list as `{keywords, kind, rank}`, generated for this repository from the ranked tables | Input for `tools/tester/build_static.py`, the extension and the edge function |
| `compact/mask.json` | The smart models' entity mask set (top 2,000 non-vocabulary entries of the blind, balanced list, plus the title) | Input for the tester's smart models |
| `ranked/README.md` | Data dictionary of the full ranked tables | Reference |
| `MANIFEST.json`, `CHECKSUMS.sha256` | The export's own manifest and checksums, unchanged | Verifying the files |
| `RELEASE_SHA256SUMS` | SHA-256 of every file in this folder as published here | `sha256sum -c RELEASE_SHA256SUMS` from this folder |

Plain lists are in a blocked shuffle: cut into blocks of 25 in rank order and shuffled inside
each block, so stopping at the end of any block gives an exact top 25, top 50 and so on, while the
order inside a block says nothing about rank.

`MANIFEST.json` and `CHECKSUMS.sha256` describe the whole export, including the full ranked tables
(`ranked/<event>/<profile>/<preset>.{parquet,csv,jsonl}`, several gigabytes with every scoring
column) and the back-test lists of past films, which are not in this repository. The `research/`
folder name comes from the export layout; it holds plain cumulative lists, not research notes.
