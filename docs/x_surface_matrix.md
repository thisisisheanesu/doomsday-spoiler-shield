# Where account-level muted words apply on X

> Release note: this guide comes from the project's research pipeline. Files it cites under
> `research/`, `configs/` and `docs/reproducibility.md`, and `dss` commands, belong to that
> pipeline and are not in this repository. The lists it describes are in `lists/`.

Generated from `configs/x_matching.yaml` by `scripts/render_x_docs.py`; edit the YAML, not this
file. Last reviewed: 2026-12-10. Tested against the live service: no.

Muting a keyword does not hide every matching post everywhere. This page lists, for each place
a post can reach a person, whether the muted-word setting is known to apply, how good the
evidence is, and what to assume if the best estimate is wrong. Sources and quotations are in
`research/x_muted_words.md`; manual tests that settle the uncertain rows are in
`research/x_semantics_probe_protocol.md`.

## Evidence levels

* **documented**: Stated in official X documentation fetched during the research session (Help Centre or developer documentation).
* **reported**: Shown by source code or unit tests that X itself published, or by dated third-party reports or third-party tool source code. Published code is not guaranteed to match production, and the production tokeniser itself is not public.
* **inferred**: Deduced from documented or reported behaviour, or from an older open-source library that the 2023 matching code builds on. No direct statement or test was found.
* **unknown**: No usable evidence. The assumed value is a working guess for simulation only.

## Surfaces

| Item | What it covers | Assumed | Evidence | If the assumption fails |
|---|---|---|---|---|
| `home_timeline_for_you` | Posts in the For You tab of the Home timeline. | covered | documented | covered |
| `home_timeline_following` | Posts in the Following tab of the Home timeline. | covered | documented | covered |
| `notifications_mentions_and_replies` | Notifications tab entries, push, SMS and email notifications for mentions and replies. | covered | documented | covered |
| `notifications_quotes_and_media_tags` | Notifications that someone quoted the viewer's post or tagged the viewer in media. | not_covered | reported | not_covered |
| `push_from_accounts_with_notifications_on` | Mobile notifications for accounts whose post notifications the viewer has turned on. | not_covered | documented | not_covered |
| `replies_in_conversation_view` | Replies shown under a post. | interstitial | documented | not_covered |
| `quoted_post_on_detail_page` | A quoted post shown inside another post on the post detail page. | interstitial | reported | not_covered |
| `search_results` | Search results. | not_covered | documented | not_covered |
| `recommendations` | Recommendations delivered by email or inside X. | covered | documented | not_covered |
| `explore_and_trends` | The Explore tab, trend names and trend pages. | not_covered | inferred | not_covered |
| `profile_list_bookmark_timelines` | Profile timelines, List timelines, bookmarks, likes and media timelines. | not_covered | inferred | not_covered |
| `direct_messages` | Direct messages and group chats. | not_covered | inferred | not_covered |
| `spaces` | Audio Spaces (titles and notifications). | not_covered | inferred | not_covered |
| `promoted_posts` | Advertisements in the timeline. | not_covered | reported | not_covered |

## What part of a post is matched

| Item | What it covers | Assumed | Evidence | If the assumption fails |
|---|---|---|---|---|
| `matched_text_fields` | Which parts of a post are compared with entries. Assumed: the post text only. Not the author's display name or handle, link preview cards, image descriptions, text inside images or video, or poll options. | post_text | reported | post_text |
| `quoted_post_text` | Whether the text of a quoted post is checked. In the 2026 code the Following feed checks the post, its quoted post and its conversation ancestors; the For You feed checks only the post's own text; the 2023 code shows a notice over a quoted post on the post detail page. | following_feed: matched; for_you_feed: not_matched; post_detail_page: interstitial | reported | following_feed: not_matched; for_you_feed: not_matched; post_detail_page: not_matched |
| `repost_text` | A repost is matched on the text of the original post. | matched_on_original_text | reported | matched_on_original_text |
| `long_post_text` | Whether text beyond the first 280 characters of a long post is compared with entries. | first_280_characters_only | unknown | first_280_characters_only |
| `url_text` | Whether words inside a link address or its preview card are compared with entries. Assumed not: post text holds a shortened link, and cards are not post text. | not_matched | inferred | not_matched |
| `author_exemption` | Entries are not applied to the viewer's own posts. | True | reported | True |
| `follow_scope` | The option 'From people you don't follow' narrows notification muting only. On the Home timeline an entry applies to posts from everyone, including accounts the viewer follows. | notifications_respect_follow_option: True; home_timeline_respects_follow_option: False | reported | notifications_respect_follow_option: True; home_timeline_respects_follow_option: False |

## Limits

The platform documents neither limit. Both values are user reports and are treated as such
everywhere in this project.

| Item | What it covers | Assumed | Evidence | If the assumption fails |
|---|---|---|---|---|
| `max_muted_words` | Maximum number of entries per account. Not documented by X. User reports: 100 in 2017, 200 from about 2018 to 2025. Treat as a planning budget, not a fact. | 200 | reported | 100 |
| `max_keyword_length_chars` | Maximum length of one entry. X documents only 'up to the max character count' without a number. The value comes from a third-party copy of the web client's message strings. | 140 | reported | 70 |

## Entry handling

| Item | What it covers | Assumed | Evidence | If the assumption fails |
|---|---|---|---|---|
| `mute_duration_options` | Durations offered when an entry is added. The default is Forever. | forever, 24_hours, 7_days, 30_days | documented | forever, 24_hours, 7_days, 30_days |
| `entries_added_one_at_a_time` | The official clients accept one entry per save. There is no bulk entry or import. | True | documented | True |
| `cross_client_sync` | The muted-word list belongs to the account and applies on the website and in the Android and iOS apps. | True | inferred | True |
| `applies_to_earlier_posts` | A new entry also hides posts that were published before the entry was added, because feeds are filtered when they are requested. | True | inferred | False |
| `duplicate_entry_rejected` | Adding an entry that already exists is refused with a message. | True | reported | True |
| `common_word_notice` | The web client shows a notice when a very common word is added; the word can still be muted. | True | reported | True |
| `add_rate_limit` | Saving entries too quickly can be rate limited (HTTP 429). No threshold is published. | True | reported | True |

## What this means for spoiler protection

* Only the text of a post is matched. Images, video, link previews and display names are
  outside the feature, so a muted-word list cannot stop a spoiler that is shown and not written.
* Search results and trends are not filtered. Avoid searching during the spoiler period.
* Every published coverage figure in this project is a statement about matching text, on the
  corpus it names. None of it was measured on X itself.
