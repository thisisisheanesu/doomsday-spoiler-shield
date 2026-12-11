# Spoiler Shield: Chrome extension

A Manifest V3 extension that hides posts matching the project's ranked muted-word list for
*Avengers: Doomsday* (out 18 December 2026), plus the tester's "Cast names" add-on (on by
default). It uses the tester's whole-word matcher (`tools/tester/matcher.js`, copied unchanged)
and the same compact lists and add-on files the tester serves.

**Unofficial fan tool, not affiliated with Marvel or Disney.**

## Build

```sh
python tools/tester/build_static.py     # once: writes the compact lists to tools/tester/site/lists
node tools/extension/build.mjs          # writes tools/extension/dist/ and spoiler-shield-0.1.0.zip
```

The build also copies the default "Cast names" add-on for each source from
`tools/tester/site/lists/addons/<source>/cast.json` to `dist/lists/addons/<source>/cast.json`
(`copyAddons` in `tools/shield_build.mjs`; about 2 kB each) and records the entry counts in
`dist/lists/index.json`. The tester's other add-ons (the aggressive cast list with names that are
everyday words, and the generic spoiler vocabulary) are not shipped.

`dist/` and the zip hold the lists, so they are release artefacts: rebuilt, never committed
(see `.gitignore`). The build prints file names, counts and sizes, never words.

## Install (unpacked)

The extension is not published. To use it, load `dist/` (or the unzipped zip):

| Browser | Steps |
|---|---|
| Chrome | Open `chrome://extensions`, switch on **Developer mode** (top right), click **Load unpacked**, choose `tools/extension/dist`. |
| Edge | Open `edge://extensions`, switch on **Developer mode** (left panel), click **Load unpacked**, choose the folder. |
| Brave | Open `brave://extensions`, switch on **Developer mode**, click **Load unpacked**, choose the folder. |

Then pin it from the toolbar's puzzle-piece menu. After rebuilding, press the reload arrow on the
extension's card. Chrome needs version 116 or later (the matcher uses the regular expression `v`
flag).

## Using it

- **Popup**: on/off, shield strength (Gentle, Standard, Relentless map to the lists `cautious`,
  `balanced`, `maximum_protection`), list length (200, 1,000 or everything: 100,000), the number
  of posts confiscated on this page (also on the toolbar badge) and **Pause on this site**.
  After the "suggest turning off" date it offers to turn itself off; it never does so on its own.
- **Options**: knowledge source (official marketing included, the default; or franchise knowledge
  only), Minimal strength and a 10,000-word length, **Cast names** (on by default), per-site switches, extra Mastodon servers,
  generic sites (off by default), hiding mode, **show the word** (off by default, labelled as
  revealing film-specific terms), your own words to always hide, words to always allow, the date
  after which to suggest turning off (default 2027-01-31), and the privacy statement.
- **Collapse** replaces a post with a thin "Confiscated" placard with a **Show anyway** button that
  reveals just that post (until its text changes). **Remove** hides it with `display: none`.
- **Cast names** also hides posts that mention the main cast's surnames or short character names,
  even when the chosen list and length do not include them. It is matched after the list with the
  same matcher, the way the tester does it: a name that is also a list hit is counted once. A post
  hidden only because of it gets a placard reading "A post was hidden by the Spoiler Shield: Cast
  names." (no word unless **show the word** is on). Settings saved before the option existed start
  with it on; switching it off is remembered.
- **Your own words** use the same whole-word matcher. **Always allow** removes the list or Cast
  names entry with exactly the same tokens ("iron" does not allow "iron man", and the reverse), and
  does not affect your own words.

## Privacy and permissions

The extension makes **no network requests**. The lists are files inside the package, read by the
service worker with `fetch(chrome.runtime.getURL(...))`; the extension pages' CSP sets
`connect-src 'self'`, so even that code cannot reach the network. Nothing is collected or sent.
It never acts on your accounts (no likes, mutes, blocks, posts or setting changes); it only hides
DOM elements in your own browser, and turning it off or pausing restores them.

| Permission | Why |
|---|---|
| `storage` | Your settings, in `chrome.storage.local`. |
| `scripting` | Registers the content script on the extra Mastodon servers or generic sites you add. Does nothing without host access. |
| Content script matches for x.com, twitter.com, bsky.app, threads.net/.com, reddit.com, youtube.com, mastodon.social, tiktok.com, instagram.com | The sites where it hides posts. Install-time access to these sites only. |
| `optional_host_permissions: https://*/*` | Requested per origin, only when you save an extra host in the options, and only for that host. Nothing is granted at install. |

Not requested: `tabs`, `activeTab`, `webRequest`, `<all_urls>`, cookies, history. No
web-accessible resources (the placard uses system fonts so pages cannot probe for the extension's
files).

## How it works

- `content.js` picks a site adapter (`adapters.js`) and starts the shield (`shield.js`): an initial
  scan, then a `MutationObserver` (child lists and text changes) feeding a queue flushed with
  `requestIdleCallback` (200 ms timeout, or a 100 ms timer). A `WeakSet` records every post queued
  and a `WeakMap` remembers the text last judged, so each post is sent once and only re-checked
  when its text changes (lazy loading, edits, recycled timeline cells).
- Verdicts come from the service worker (`background.js`), which holds **one** index for the whole
  browser, built lazily for the chosen list and length (`engine.js` over `matcher.js`), plus a small
  second index over the source's Cast names add-on when that setting is on (a missing add-on file
  is skipped, not an error). Results carry `kind: "add-on"` and `addon: "cast"` when the add-on
  decided them. Content scripts send batches of up to 100 texts per message.
- The placard lives in a closed shadow root, so site CSS cannot restyle it and site scripts cannot
  read it.

### Why the index is in the service worker

Measured in Chromium 156 (`test/e2e.mjs`, official/balanced list, 2,000 synthetic posts):

| List length | Index build | Median per post | p95 per post |
|---|---|---|---|
| 200 | 0.6 to 1.2 ms | 10 to 15 µs | 15 to 30 µs |
| 1,000 | 1.4 to 3.1 ms | 10 µs | 10 to 20 µs |
| 100,000 | 187 to 325 ms | 10 to 15 µs | 15 to 30 µs |

List fetch and parse: 41 to 71 ms. JS heap with the parsed 100,000-entry list and its index held:
about 18 MB (0.6 MB before). Ranges are over two runs on a busy machine; the page clock is coarse,
so per-post times come from batches of 20.

Building 100,000 words per tab would cost every tab about 0.2 to 0.3 s and roughly 18 MB, so the
index is built once in the service worker instead. Chrome stops idle service workers after about
30 s; the next batch then pays one list parse and index build again (under 0.4 s at 100,000, a
few ms at 1,000). Matching is far under the 5 ms per post target at every length. End to end in
the fixture run, a post added to the page was hidden 24 ms later.

## Site adapters

Last verified **2026-12-10, against the fixture pages in `test/fixtures/` only**. No live site was
tested: these selectors come from the sites' known markup and can break whenever a site changes
its front end. If a site stops working, its posts simply stay visible.

| Site | Post container | Text matched | Fragility |
|---|---|---|---|
| X / Twitter | `article[data-testid="tweet"]` | `[data-testid="tweetText"]` (includes quoted posts), `[data-testid="card.wrapper"]`, alt text in `[data-testid="tweetPhoto"]` | Low to medium: test ids have been stable for years. The article is hidden, not its absolutely positioned `cellInnerDiv`. |
| Bluesky | `[data-testid^="feedItem-by-"]`, `[data-testid^="postThreadItem-by-"]` | `[data-testid="postText"]`, image alt text; falls back to `[dir="auto"]` blocks | Medium: test ids from the open-source app, but renamed occasionally. |
| Threads | `div[data-pressable-container="true"]` | `span[dir="auto"]`, alt text | High: an internal attribute, no test ids; the text includes user names. |
| Reddit (new) | `shreddit-post`, `shreddit-comment` | `post-title` attribute, `[slot="title"]`, `[slot="text-body"]`; a comment's own `[slot="comment"]` child only (replies are judged separately) | Low to medium: custom element names and slots. |
| Reddit (old) | `.thing[data-type="link"]`, `.thing[data-type="comment"]` | `a.title`, `.usertext-body` (a comment's own `.entry` only) | Low: old Reddit rarely changes. |
| YouTube | `ytd-rich-item-renderer`, `ytd-video-renderer`, `ytd-compact-video-renderer`, `ytd-grid-video-renderer`, `ytd-reel-item-renderer`, `ytd-playlist-renderer`, `yt-lockup-view-model`, `ytm-shorts-lockup-view-model`, `ytd-comment-view-model`, `ytd-comment-renderer`, `ytd-watch-metadata` | `#video-title`, `#content-text`, `h1`, `h3`, `#description-inline-expander`, lockup title; title and aria-label of title links | Medium: custom element names are stable, but YouTube is migrating tiles to view models. |
| Mastodon | `.status`, `.detailed-status` (hides the enclosing `article`) | `.status__content` (content warning and text), media alt text | Low to medium: long-standing class names of the open-source web client; other front ends (Elk, Phanpy) are not covered. |
| TikTok | `[data-e2e="recommend-list-item-container"]`, `user-post-item`, `search_top-item`, `search-card-desc`, `comment-level-1/2` | `[data-e2e="video-desc"]`, `browse-video-desc`, `search-card-video-caption`, comment text | Medium: `data-e2e` test hooks are fairly stable; the comment row is found by a generated class containing `CommentItem`, which is fragile. |
| Instagram (off by default) | `article` | `h1`, `span[dir="auto"]`, alt text | High: generated class names; the text includes user names and counters, so expect collateral. |
| Generic (off by default, only on hosts you add) | `article`, `[role="article"]`, schema.org Comment/SocialMediaPosting items | all text | Crude: may hide more than posts. |

Block elements and line breaks are treated as word boundaries when reading text (the plain
`textContent` would glue `talk</p><p>Iron` into one word, and `innerText` would force a layout per
post).

## Tests

```sh
node tools/extension/build.mjs && node --test tools/extension/test/*.test.mjs   # 31 unit tests
node tools/extension/build.mjs --test && node tools/extension/test/e2e.mjs      # 34 Chromium checks
```

- Unit tests run the adapters and the hide logic on the fixture pages with `test/minidom.mjs`, a
  small dependency-free DOM (no jsdom), plus host selection, settings, the engine, the Cast names
  add-on (count-once rule, always allow, the placard reason, the default) and the built add-on files.
- The end-to-end run loads `dist-test/` (the test build: the invented test list replaces every
  real list, and the content script also runs on `http://127.0.0.1` with `?site=<adapter>`) in one
  headless Chromium, checks every fixture, new and edited posts, the count, the badge, show anyway,
  remove mode, pause, Cast names (on by default; a post naming a cast member from the invented
  add-on is hidden with a placard that gives "Cast names" as the reason and not the word; switching
  it off in storage and from the options checkbox shows the post again), the popup and options pages, the in-browser timings above, and that no
  network request leaves the extension. The run attaches to the extension's own service worker by
  its id (derived from the `dist-test` path): Chromium 158 also runs built-in component extensions
  with service workers of their own (`thunk.js`, and another `background.js`), so "the first
  extension worker" is not ours. Screenshots: `test/screenshots/popup.png` and
  `test/screenshots/fixture-timeline.png`.
- Tests use only invented posts, an invented list (`test/fixtures/tiny-list.json`) and an invented
  cast add-on (`test/fixtures/tiny-cast.json`); the test build puts that add-on in place of the
  real one, so the end-to-end run never loads real names.
- Parity with the tester and the edge function, including the Cast names add-on against the
  tester's Python: `tools/edge/test/parity.test.mjs`.

## Limits

- Live sites were not tested; selectors are fixture-verified only (see the table).
- Whole-word matching only: "lentils" does not match "lentil". Text in images and videos is not
  read, only alt text and captions. Posts are judged on their visible markup, so text a site loads
  later is caught when it appears.
- Text inside iframes (embedded posts on other sites) and inside sites' own shadow DOM is not read.
- The placard's insertion next to a post can occasionally confuse a site's own layout code; use
  Remove mode if a site misbehaves.
- The package is about 17 MB unpacked (6 MB zipped) because it carries all eight lists at 100,000
  entries.

## Decisions for the owner

- Whether and where to publish (Chrome Web Store, Edge Add-ons). Nothing was uploaded. A store
  listing would need the privacy answers above and a decision on the listing's name and imagery
  (no Marvel assets are used; the icon is an original wax seal).
- Whether Instagram and Threads, the fragile adapters, should ship enabled.
