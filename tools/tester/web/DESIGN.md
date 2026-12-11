# Spoiler Shield tester: design spec

A restrained product UI with a Latverian accent. shadcn/ui (radix-nova style) on Tailwind v4,
dark only, re-tokened. No costume: no parchment, drapes, seals or plaques.

## Tokens (src/index.css, `.dark`)

| Token | Value | Use |
| --- | --- | --- |
| background | oklch(0.150 0.010 165) | page, near-black with a green cast |
| card | oklch(0.180 0.011 165) | panels |
| muted / secondary | oklch(0.225 0.012 165) | wells, segmented control track |
| border | oklch(0.92 0.02 160 / 9%) | hairlines |
| input | oklch(0.92 0.02 160 / 12%) | field borders |
| foreground | oklch(0.955 0.006 150) | text |
| muted-foreground | oklch(0.720 0.014 155) | secondary text (AA on card: 7.2:1) |
| primary | oklch(0.470 0.105 158) | Latverian green: Add post button, active segment |
| primary-foreground | oklch(0.985 0.004 150) | text on primary (AA: 5.6:1) |
| gold (accent) | oklch(0.800 0.105 84) | focus ring, key numbers, thin rules; sparingly |
| hidden | oklch(0.600 0.165 22) / text oklch(0.800 0.090 20) | "Hidden" status only |
| shown | oklch(0.800 0.080 158) | "Shown" status text |
| radius | 0.75rem (12 px); controls 10 px; badges full | |

Shadows: one soft elevation for panels, `0 1px 0 inset white/4%, 0 12px 32px -16px black/60%`.

## Type

- UI: Geist Variable (OFL, bundled via @fontsource-variable/geist).
- Display: Barlow Condensed 500/600 (OFL, bundled), uppercase with wide tracking for the wordmark
  and headings, plain for numerals (summary count, countdown).
- Scale (px): 11 label caps (tracking 0.08em), 12 helper, 13 body-sm, 14 body, 15 post text,
  21 wordmark, 46 summary numeral. Tabular numerals for counts and ranks.

## Layout

- Desktop (>= 1024 px): `h-dvh` grid, no page scroll. Header 56 px. Body grid columns
  `minmax(272px, 296px) | minmax(0, 1fr) | clamp(300px, 31vw, 520px)`, 20 px gutters.
  Left: settings as a plain column (no card), one footer line pinned to its foot.
  Middle: one panel holding the composer, the pinned summary and the scrolling feed.
  Right: the mask panel, unframed.
- Mobile (< 1024 px): single column, page scrolls; a 220 px mask banner under the header, the
  feed panel first, then settings.
- Spacing on a 4 px grid: 4, 8, 12, 16, 20, 24.

## Components

Header (shield mark, condensed uppercase wordmark, countdown chip to 18 Dec 2026, mode badge) ·
Settings (a "Filter with" segmented control: Word list / Smart model / Both, with one line under it
saying what the chosen filter does in a few words; Word list shows Strength and List size, Smart
model shows Model and Sensitivity, Both shows all four; in Word list and Both, one compact "Extras" row
under List size (caps label inline, a "Cast names" outline pill chip, 28 px; on: green border and 25%
primary fill with a check; on by default; tooltip with the entry count; a gold "+ vocabulary" note when the vocabulary
add-on is on; absent when the source has no add-ons), its two further switches in More settings; labels only, hints as tooltips; one short
line under Model: the download size before the first load, "Downloading, x of y MB" in gold with a
2 px gold progress rule while it loads, "Experimental. Runs on this device." once loaded, and in
red "Could not load. Using the word list." with a Try again link on failure; a quiet "More settings"
text button with the sliders icon, and a gold dot when something in it differs from the default,
opens a popover anchored to the whole settings column (beside it on desktop, below on phones) with source, Minimal,
exact sizes, the smart model's experimental note, reveal and the platform note) · Composer (one-line autosizing
textarea with the hint as its placeholder, shortened to "Write or paste a post" on phones, the primary "Add post" button inline on the right, Enter adds, Shift+Enter breaks the line, inline
"Add as N separate posts / Add as one post" after a multi-line paste; Enter takes the first,
Escape dismisses it) · Feed (pinned summary:
gold numeral, "of N hidden", %, split bar with an energy sweep on change, All/Hidden/Shown
filter, Add samples, Clear; rows: no divider lines, generous padding,
status as a small coloured dot plus word at a fixed x, post text, a reason line only for hidden
posts, peek and remove actions; hidden text is drawn as redaction bars; every row answers the
pointer and keyboard focus itself: a 2.5% white wash (7% red on hidden rows), the redaction bars
warm slightly and the peek icon brightens to full foreground, 150 ms; when the model is in use
every row has the score meter in one shared column left of the row actions, so hidden and shown
rows line up (48 x 5 px track on an 8% white well, fill red past the threshold and green below, a
1 px gold tick standing 2 px proud of the track at the threshold, the score in 11.5 px medium
tabular numerals in a fixed 26 px slot; a pulsing empty track while the score is pending; on
phones it sits on its own line under the text), and in Both mode the summary adds "Word list N · Smart model N") · Empty state ("Would it be hidden?", one plain line and
"Try sample posts") · Mask panel (lazy three.js canvas over a poster, click to provoke, credit line; no HUD labels or
corner ticks: Doom is the only loud element).

## First run and the smart model

A first visit starts in Word list mode and downloads nothing beyond the page (the model and its
runtime are 20 MB for Lite and 38 MB for Standard). Picking Smart model or Both starts the download
at once, even with an empty feed. The choice (filter, model, sensitivity) is remembered in
localStorage; a browser that has loaded the chosen model before (so it is in the HTTP cache) starts
in Both. URL flags override and are not stored. If the model fails to load, the controls and a
one-line notice under the summary say so, Smart model mode falls back to the word list, meters are
hidden, and Try again restarts the download.

## Doom's dark hover

Hovering any row, hidden or shown, in every filter mode (or moving keyboard focus into one) is the one sustained reaction: he turns
to the row and looks a little down at it, the key light drops to 20%, the room light to 30% and
the fill, mist and embers to 35%, the green rim stays at 65% so the silhouette holds, and the eyes
narrow to half height and burn brighter so they bloom: fully red over a hidden row, the Shown green
(the token's hue and lightness at chroma 0.17, so it survives bloom and tone mapping) over a shown row. The
colour follows the row if its status flips under the pointer (eased, about 250 ms) without ending the hover,
and the lit backdrop behind the transparent canvas (green glow, lattice) fades to 30% with it. It is a linear ramp eased
with smoothstep, 300 ms in and 400 ms out, held for as long as the hover lasts, identical on every
hover, and it outranks pointer following, typing attention, the idle look-around and the arrival
reactions. With no WebGL (or reduced motion) the poster dims to 35% brightness on the same timing.
`web/scripts/reactions.mjs` and `web/scripts/hover_visual.mjs` measure it on the canvas.

## The lightning

Every click of Add post (also with an empty composer, also rapid repeats), every click on a row and
every click on the mask fires the surge: a crown of green arcs from the eyes past the hood, a 9x eye
flare, a brighter rim and a head tilt (120 ms rise, 800 ms fall). There is no cooldown; a click during
a surge restarts it with fresh arcs and a new peak, so no click is dropped.

## Accents

A small shield mark in gold line, a 1 px gilt rule under the header, and a faint engraved
lattice at 3 to 4 percent contrast behind the mask panel.
Motion is decisive: status pills snap with a small overshoot (260 ms), a row that flips nudges
and flashes gold (420 ms), a newly hidden row gets one green sweep (520 ms). Nothing loops on
the page except the small Live dot. `?still` and prefers-reduced-motion switch motion off.
