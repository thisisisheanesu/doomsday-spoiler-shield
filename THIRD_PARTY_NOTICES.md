# Third-party notices

This repository's own code is licensed under the Apache License 2.0 (`LICENSE`) and its word lists
under CC0 1.0 (`lists/LICENSE`). The items below are third-party material that is included or
bundled, or that the published data derives from, with the terms they come under.

## Data sources of the word lists

| Source | Terms | How it is used |
| --- | --- | --- |
| Wikidata (https://www.wikidata.org) | CC0 1.0 | Names, aliases and links of characters, people, teams, places, storylines and works. Courtesy credit: "Data from Wikidata (https://www.wikidata.org), CC0 1.0." |
| wordfreq 3.1 data (https://github.com/rspeer/wordfreq), by Robyn Speer and contributors | Data under CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/); code under Apache 2.0 | Word frequencies informed the ambiguity estimates that order the lists. The `zipf` and `common_word_zipf` fields of `lists/addons/*/*/cast_surnames*.json` are wordfreq Zipf frequencies as published by wordfreq; those fields are shared under CC BY-SA 4.0, not CC0. |
| Public discussion archives and corpora (read locally) | No licence to redistribute the text | Only aggregate, text-free statistics (rates and counts) reach the lists. No post text, author name or identifier is included. |
| Official promotional material (read locally) | Copyrighted | Only which names and entities appeared, as evidence weights for the `official` profile. No footage, frames, captions, transcripts or quotes are included. |

## Tester assets (`tools/tester/`)

| Asset | Author | Licence | Licence text |
| --- | --- | --- | --- |
| 3D model "Doctor Doom's Mask" (https://sketchfab.com/3d-models/doctor-dooms-mask-8db5464072f341a994ad1c729d9080f7), re-encoded as `web/public/models/mask.glb` | Nicolas_Laube (https://sketchfab.com/Nicolas_Laube) | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) | `tools/tester/licenses/CC-BY-4.0-mask-model.txt` |
| HDRI "Ferndale Studio 07", 1K (https://polyhaven.com/a/ferndale_studio_07), as `web/public/env/studio.hdr` | Dimitrios Savva (photography), Greg Zaal (processing) | CC0 1.0 | https://polyhaven.com/license |
| Geist Variable font (via @fontsource-variable/geist) | Vercel | SIL Open Font License 1.1 | `tools/tester/licenses/OFL-Geist.txt` |
| Barlow Condensed font (via @fontsource/barlow-condensed) | The Barlow Project Authors | SIL Open Font License 1.1 | `tools/tester/licenses/OFL-Barlow-Condensed.txt` |
| Cinzel and EB Garamond fonts (the extension's placard) | their authors | SIL Open Font License 1.1 | `tools/tester/legacy/vendor/fonts/LICENSE-*.txt` |

Credit for the mask, as its licence asks: This work is based on "Doctor Doom's Mask"
(https://sketchfab.com/3d-models/doctor-dooms-mask-8db5464072f341a994ad1c729d9080f7) by
Nicolas_Laube (https://sketchfab.com/Nicolas_Laube), licensed under CC-BY-4.0
(http://creativecommons.org/licenses/by/4.0/). Changes: textures re-encoded as WebP, geometry
quantised and Meshopt-compressed; colours, glow, lighting and animation added in code. It is a
fan-made sculpt published by its author, not an official asset, and this project claims no rights
in the character design it depicts.

## Software bundled into the built tester

The web app is built from npm packages under their own licences (MIT unless noted): React, Radix
UI, shadcn/ui components (generated into `web/src/components/ui`), lucide-react (ISC), sonner,
three.js (`tools/tester/licenses/MIT-three.txt`), @react-three/fiber, @react-three/drei,
@react-three/postprocessing, postprocessing (Zlib), tw-animate-css, Tailwind CSS.

onnxruntime-web (https://github.com/microsoft/onnxruntime), copied into the built site by
`tools/tester/clf_setup.py`, is licensed under the MIT License:

```
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Models (`models/` and the Hugging Face repositories)

| Model | Base model | Base licence | Model licence |
| --- | --- | --- | --- |
| Standard | sentence-transformers/all-MiniLM-L6-v2 | Apache 2.0 | Apache 2.0 |
| SmolLM2-360M | HuggingFaceTB/SmolLM2-360M | Apache 2.0 | Apache 2.0 |
| Lite | none (trained from scratch; distilled from the SmolLM2-360M fine-tune's scores) | not applicable | CC0 1.0 |

Training labels were produced by Qwen/Qwen3.6-35B-A3B-FP8 (Apache 2.0) and microsoft/phi-4 (MIT),
run privately on open weights. No training text is included anywhere.

## Trademarks

Unofficial fan tool, not affiliated with Marvel or Disney. Film titles, character names and other
marks belong to their owners and are used only to identify what the lists refer to. "X" and
"Twitter" are trademarks of X Corp.
