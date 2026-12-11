# Third-party assets in the tester

Everything below is bundled and served locally; the page makes no requests to other sites.
Licence texts are in `licenses/`. Dates are when the files were obtained (10 Dec 2026).

## 3D mask model (CC BY 4.0, attribution required)

| | |
| --- | --- |
| Title | Doctor Doom's Mask |
| Author | Nicolas_Laube (https://sketchfab.com/Nicolas_Laube) |
| Source | https://sketchfab.com/3d-models/doctor-dooms-mask-8db5464072f341a994ad1c729d9080f7 |
| Licence | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/), commercial use allowed |
| Obtained | 10 Dec 2026, downloaded by the project owner (Sketchfab requires an account to download; no credentials were used by the build) |
| Licence record | `licenses/CC-BY-4.0-mask-model.txt` (the `license.txt` shipped in the download) |
| Files | originals untouched in `assets-src/owner/`; web asset `web/public/models/mask.glb` |
| Changes | textures re-encoded as WebP, geometry quantised and Meshopt-compressed (`assets-src/process_owner_model.py`); the cloak recoloured darker green at run time; emissive eye glow, lighting and animation added in code |

Credit as the licence asks: This work is based on "Doctor Doom's Mask"
(https://sketchfab.com/3d-models/doctor-dooms-mask-8db5464072f341a994ad1c729d9080f7) by
Nicolas_Laube (https://sketchfab.com/Nicolas_Laube), licensed under CC-BY-4.0
(http://creativecommons.org/licenses/by/4.0/). The page shows this credit at the foot of the mask
panel.

It is a fan-made sculpt published by its author under CC BY 4.0. It is not an official Marvel
asset, and this project claims no rights in the character design it depicts.

The download also contained `doctor-dooms-mask.zip` (the author's Collada source with the same
1024 px textures as separate maps). It holds no higher-resolution geometry or textures, so it is
not used.

## HDRI environment (CC0)

| | |
| --- | --- |
| Asset | Ferndale Studio 07, 1K .hdr |
| Authors | Dimitrios Savva (photography), Greg Zaal (processing) |
| Source | https://polyhaven.com/a/ferndale_studio_07 (file https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/ferndale_studio_07_1k.hdr) |
| Licence | CC0, per https://polyhaven.com/license (read 10 Dec 2026) |
| File | `web/public/env/studio.hdr` |

## Fonts (SIL Open Font License 1.1)

| Font | Source | Licence text |
| --- | --- | --- |
| Geist Variable | https://github.com/vercel/geist-font, via the npm package @fontsource-variable/geist | `licenses/OFL-Geist.txt` |
| Barlow Condensed (500, 600; wordmark, headings and numerals) | https://github.com/jpt/barlow by Jeremy Tribby (The Barlow Project Authors), via the npm package @fontsource/barlow-condensed; added 10 Dec 2026 | `licenses/OFL-Barlow-Condensed.txt` |

## Fallback asset sources (CC0, used only by the Blender fallback scripts)

`assets-src/fetch_sources.sh` downloads these from Poly Haven (no login), into
`assets-src/downloads/` (not committed). They are not part of the page unless the fallback mask
is rebuilt.

| Asset | Authors | Source | Licence |
| --- | --- | --- | --- |
| Metal Plate 02 (2K) | Rob Tuytel | https://polyhaven.com/a/metal_plate_02 | CC0 |
| Poly Wool Herringbone (2K) | colormass (photography), Rico Cilliers (processing) | https://polyhaven.com/a/poly_wool_herringbone | CC0 |

## Code libraries

Bundled from npm under their own licences (MIT unless noted): React, Radix UI, shadcn/ui
components (generated into `web/src/components/ui`), lucide-react (ISC), sonner, three.js
(`licenses/MIT-three.txt`), @react-three/fiber, @react-three/drei, @react-three/postprocessing,
postprocessing (Zlib), tw-animate-css, Tailwind CSS.

## Candidates considered and rejected

- Poly Haven models (CC0, no login): searched every model for helmets, masks, armour and busts
  on 10 Dec 2026. None is a face mask or helm; the closest (an old gas mask, a marble bust) do not
  read as an iron mask.
- Other Sketchfab models listed as CC BY ("Avengers: Doomsday | Dr Doom Mask", "Dr.Doom Mask",
  "Doctor doom mask"): not downloaded by the build, because Sketchfab downloads need an account;
  the last is about 2.7k triangles, too coarse.
