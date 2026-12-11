# Entering the lists into X: a practical guide for Android and iOS

> Release note: this guide comes from the project's research pipeline. Files it cites under
> `research/`, `configs/` and `docs/reproducibility.md`, and `dss` commands, belong to that
> pipeline and are not in this repository. The lists it describes are in `lists/`.

This guide explains how to put a Doomsday Spoiler Shield list into your X account's muted words
by hand, which file to use, what is known and what is only reported about how muting works, and
how to remove the entries after the release. It is spoiler-free.

The project does not automate a live account. It does not log in to X, does not drive X's website
or apps, does not call X's internal endpoints and never asks for a password, cookie or token.
Everything below is something you do yourself in the official X website or app.

Sources: `research/x_muted_words.md` (evidence, with source keys such as [H1]),
`research/x_import_options.md` (ways to enter a long list and their policy risk) and
`docs/x_surface_matrix.md` (where muting applies). Nothing in those notes or in this guide was
tested against the live service; no account was used to prepare them.

## Evidence levels used here

* **Documented**: stated in X's own Help Centre or developer documentation.
* **Reported**: shown by source code X published (2023 and 2026 releases), or by dated
  third-party reports or third-party tool code. Published code is not guaranteed to match
  production.
* **Inferred**: deduced from documented or reported behaviour; no direct statement or test.
* **Unknown**: no usable evidence.

## 1. Where muted words live

The Help Centre gives these paths (documented, [H1]):

* **Android**: Notifications tab, gear icon, Muted words, plus icon.
* **iOS**: Notifications tab, gear icon, Muted, Muted words, Add.
* **Website**: More, Settings and privacy, Privacy and safety, Mute and block, Muted words, plus
  icon. The list page is `x.com/settings/muted_keywords`.

Menus change; if a path has moved, look for "Muted words" under privacy or notification settings.

Muted words belong to the account. X's 2026 code stores them on the user record and applies them
on the server, so an entry added on the website should also protect the Android and iOS apps.
This is inferred, not stated outright by X (`research/x_muted_words.md` section 2.4); probes S1
to S3 of the probe protocol confirm it for your own account.

## 2. What is documented and what is only reported

### Limits

| Question | What is known | Evidence |
|---|---|---|
| How many entries an account may hold | X documents no maximum. Users report 100 in 2017 and 200 from about 2018 to 2025. Some 2025 and 2026 guides say there is no limit. | Reported (user reports), [R1] to [R11] |
| How long one entry may be | X says "up to the max character count" without a number. A third-party copy of the web client's strings suggests 140 characters. | Reported, [H1], [R13] |
| How entries are added | "Entries can only be added one a time." No import, no export, no API for muted words. | Documented, [H1], [D1], [D2] |
| Saving many entries quickly | One tool author reports HTTP 429 (too many requests) when muted-word saves come too fast. No threshold is published. | Reported, [T3] |
| Duplicates | Adding an entry that already exists is refused with a message. | Reported, [T1] |
| Very common words | The web client shows a notice for a very common word; it can still be muted. | Reported, [R13] |

The project plans for 200 entries and makes every list useful when cut to 100. Treat 200 as a
planning budget, not a fact. Entries you already have presumably count against the cap
(inference).

### Matching

| Behaviour | What is known | Evidence |
|---|---|---|
| Letter case | Ignored. | Documented, [H1] |
| Hashtags | A plain word also matches its hashtag. An entry typed with `#` matches only the hashtag. | Documented, [H1]; reported in code tests, [C2] |
| Whole words | A word matches only as a whole token, not inside a longer word. | Reported, [C2], [R1] |
| Phrases | All words, adjacent and in the same order. One word of a phrase alone does not match. | Reported, [C2] |
| Plurals and possessives | Not covered by the base word; they need their own entries. | Reported (2017 observation), [R1] |
| Punctuation at the ends of a word | Ignored. | Documented, [H1] |
| Punctuation inside a word, hyphens, apostrophes, underscores | Allowed in an entry; how it matches is not documented. | Unknown in production |
| Accents | Folded in both directions in the 2026 code tests. | Reported, [C2] |
| Lookalike characters and emoji variants | No source. | Unknown |
| Which text is matched | The post's own text; for a repost, the original's text. Not images, video, link cards or display names. | Reported, [C1], [C2] |

Because of the unknown rows, account-level lists contain only entries the project marks
`robust`: plain letters and digits that tokenise the same way under every hypothesis in
`configs/x_matching.yaml`. Entries that depend on an unverified rule stay in the research dataset.

## 3. Which file to use

Export layout (written by `dss export all`; see `docs/reproducibility.md`):

| Path | What it is | Use it for |
|---|---|---|
| `lists/x_fit/<event>/<profile>/list_<N>.txt` | Lists that fit one account under the assumed limits (200 entries, 140 characters), N = 25, 50, 100, 150, 200, for the default preset | **Hand entry.** One entry per line, UTF-8. |
| `lists/x_fit/<event>/<profile>/conservative/list_<N>.txt` | The same under the conservative fallbacks (100 entries, 70 characters) | If X refuses entries at the assumed limits |
| `lists/import/<event>/<profile>/list_<N>_chunks/chunk_<i>_of_<n>.txt` | The same list cut into sessions of 25 | Entering in several sittings |
| `lists/import/<event>/<profile>/list_<N>.html` | A single static page that copies the next entry to the clipboard on a tap, remembers your position, and starts in a masked mode that does not show the entry | Hand entry without reading the list |
| `lists/import/<event>/<profile>/list_<N>.json` | The list as a JSON array | Tools of your own that do not touch X |
| `lists/research/...`, `lists/tiers/...` | Long cumulative lists (100 to 100,000) | Research. Far beyond what one account is reported to hold |

`<event>` is `avengers_doomsday`. `<profile>` is `blind` or `official`:

* **blind** uses no promotional evidence at all: title forms, generic spoiler vocabulary, graph
  proximity and long-run popularity. It reflects nothing from the film's marketing. It still names
  franchise characters and actors from earlier films.
* **official** adds what official marketing showed. It should protect better, but reading it
  tells you what the marketing contained.

If you have avoided the trailers, enter `blind` yourself, or ask someone who does not mind to
enter `official` on your own signed-in phone so that no password is shared.

Plain lists are in a **blocked shuffle**: they are cut into blocks of 25 in rank order and
shuffled inside each block. Stopping at the end of any block leaves you with an exact top-25,
top-50, and so on. The order inside a block says nothing about rank.

## 4. Suggested order of entry

1. Decide how many entries you can spend: the reported cap of 200 minus the entries you already
   have. Pick the largest `list_<N>.txt` that fits.
2. Enter from the top of the file. The first block of 25 carries the most protection per entry.
3. Work in sessions of 25 (one chunk file, or one block of the list). Stop only at the end of a
   block, so what you have entered is always an exact prefix.
4. Work at an ordinary human pace. An estimate, not a measurement: at 10 to 20 seconds per entry,
   100 entries take roughly 17 to 33 minutes and 200 entries roughly 33 to 67 minutes
   (`research/x_import_options.md` section 2.1). If X shows an error, a warning or a rate-limit
   message, stop and continue later.
5. Enter the list before the spoiler period, then fully close and reopen each app.

If a newer release of the list appears, `dss export diff <old list> <new list>` writes exactly the
entries to add and to remove, so you do not have to start again.

## 5. Options for each entry

For each entry X asks (documented, [H1]):

* **Where**: Home timeline, Notifications, or both. Choose both.
* **From**: "From anyone" or "From people you don't follow". Choose **From anyone**. The second
  option is documented "for enabled notifications only", and X's published code applies Home
  timeline muting to everyone regardless of it (reported, [C1]), so it only narrows notification
  muting.
* **Duration**: Forever, 24 hours, 7 days or 30 days; the default is Forever.

Duration trade-off (analysis from `research/x_import_options.md`): removal is also one entry at a
time, so a timed entry that expires by itself saves work later. 30 days is the longest timed
option; choose it if you expect to be past the spoiler period by then, otherwise choose Forever
and remove the entries afterwards. What an expired entry looks like, and whether it still
occupies a slot, is untested (probe S6). X says mute settings can be edited at any time, one entry
at a time.

## 6. What stays unprotected

From `docs/x_surface_matrix.md`:

| Place | Status | Evidence |
|---|---|---|
| Home timeline, For You and Following tabs | Covered | Documented |
| Notifications for mentions and replies (tab, push, SMS, email) | Covered | Documented |
| Replies under a post | Collapsed behind a notice, or removed | Documented (help page sentences disagree) |
| Recommendations by email or in X | Covered | Documented |
| **Search results** | Not covered | Documented |
| **Push notifications from accounts whose post notifications you turned on** | Not covered | Documented |
| Notifications that someone quoted you or tagged you in media | Not covered | Reported |
| Quoted posts in the For You tab | Not checked; only the post's own text is | Reported |
| Explore tab and trends | Not covered | Inferred |
| Profile, List, bookmark, likes and media timelines | Not covered | Inferred |
| Direct messages and Spaces | Not covered | Inferred |
| Promoted posts | Not covered | Reported (conflicting) |
| Text beyond the first 280 characters of a long post | Unknown | Unknown |
| Images, video, link previews, display names, poll options | Not matched | Reported (post text only) |

Practical consequences: avoid search and Explore during the spoiler period, turn off post
notifications for accounts likely to post about the film, and remember that a spoiler shown in an
image or video, rather than written, cannot be stopped by muted words.

## 7. Checking that entries work without seeing a spoiler

Do not test with the real list. Test the mechanism with nonsense words, as the probe protocol
does (`research/x_semantics_probe_protocol.md`, sections 2 to 4 and group S):

1. You need a second account you control to publish a test post (muted words are not applied to
   your own posts). A protected account keeps the test posts out of public view.
2. On your main account, mute a made-up word such as `zqsync1` (Home timeline on, From anyone,
   24 hours).
3. From the second account, post a short text containing that word.
4. Check the Following tab of your main account on the website and in each app, and reload. The
   post should be absent there while still visible on the second account's profile. Do not use
   the For You tab to judge: absence there proves nothing.
5. Optionally repeat with a word added in the app and checked on the website (probe S3), and
   with a post published before the word was muted (probe S4).

This checks sync and the basic mechanism. It does not check any real entry, and it should not:
looking for real entries in action means looking at spoiler posts.

To check that an entry was saved without reading it, compare the number of entries you saved with
the number in the file, or use the masked copy helper, which tracks the count. Avoid reopening the
Muted words list, since it shows every entry.

## 8. Removing the entries after release

* Timed entries expire by themselves. Probe S6 notes that what happens to them afterwards is
  untested.
* Entries set to Forever must be removed one at a time: open Muted words, select an entry and
  choose to unmute or delete it. The help page says "You can view a list of your muted words (and
  unmute them) in your settings" (documented, [H1]).
* Removing entries shows them. Do it once you no longer mind seeing the names.
* X's data archive is not known to contain muted words (a third-party guide says it does not,
  [R12]), so keep your own copy of the list you entered if you want to remove exactly those
  entries later.

## 9. About bulk-muting tools

Browser extensions and console scripts exist that fill X's "Add muted word" form automatically.
The project does not ship, link to or recommend them. X's automation rules say not to "Use
non-API-based forms of automation, such as scripting the X website" and that this "may result in
the permanent suspension of your account" ([H2]). No report was found of an account sanctioned
specifically for bulk-adding muted words, but that is an absence of evidence from a limited
search, and detection was tightened during 2026 ([E4]). Manual entry carries no policy risk. The
full comparison is in `research/x_import_options.md`.
