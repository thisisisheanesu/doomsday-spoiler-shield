# Ranked keyword datasets

Each dataset is the complete ranked keyword list for one release event, one evidence profile
and one caution preset, stored three times with the same rows and columns:

* `<event>/<profile>/<preset>.parquet`: the reference table.
* `<event>/<profile>/<preset>.csv`: comma separated, UTF-8, one header row, rows in rank order.
* `<event>/<profile>/<preset>.jsonl`: one JSON object per line, same order.

Conventions of the text formats:

* A missing value is an empty field in CSV and `null` in JSON Lines. CSV cannot tell an empty
  string from a missing value; the other two formats can.
* Booleans are `true` and `false`. Numbers are written with the shortest text that reads back to
  the same value. Values that are not finite are written as `nan`, `inf` and `-inf` (as strings
  in JSON Lines).
* A list is a JSON array: inside one CSV field, or as an array in JSON Lines.
* Cells are data, not formulas. Some keywords begin with `@` or `#`, so import the CSV as text
  and do not let a spreadsheet interpret it.

Scores described as modelled or estimated come from the project's models, not from
measurements on the platform. The file `MANIFEST.json` one level up records the release label,
the evidence date and a checksum for every file.

## Columns

| Column | Type | Meaning |
|---|---|---|
| `event_id` | string | Identifier of the release event the list was built for. |
| `profile` | string | Evidence profile of the list (blind, official, official_plus_reported): which classes of pre-release evidence it may use. |
| `preset` | string | Name of the caution preset (a value of kappa) the ranking was built for. |
| `kappa` | number | Exchange rate of the preset: a keyword is admitted while its marginal likelihood ratio is at least this value. |
| `rank` | integer | Position in the canonical order for this event, profile and preset, starting at 1. Every prefix of the order is a valid list. |
| `keyword` | string | The text to enter as a muted word, exactly as exported. |
| `keyword_norm` | string | Normalised token sequence of the keyword under the primary matching hypothesis. Keywords sharing it are one entry for the platform. |
| `entity_id` | string | Identifier of the keyword's primary entity: a Wikidata QID, or a local identifier beginning with dss:. |
| `entity_label` | string | Canonical English label of the primary entity. |
| `entity_category` | string | Type of the primary entity (character, person, team_org, location, storyline, artefact, work, franchise, species, concept, other). |
| `other_entity_ids` | list of strings | Identifiers of further entities that the same keyword also refers to. |
| `n_entities` | integer | Number of entities the keyword refers to. |
| `universe_proximity` | number | Proximity score of the primary entity from the knowledge graph alone, with no promotional evidence. |
| `promo_relevance` | number | Evidence component of the relevance score, from the pre-release material the profile allows. |
| `entity_relevance_score` | number | Unitless relevance score of the primary entity, combining graph proximity and evidence. |
| `expected_mention_share` | number | Expected share of spoiler-context text units that mention the primary entity. Always above zero. |
| `share_basis` | string | How the expected mention share was obtained: calibrated (fitted on historical events) or prior_shape (a stated prior). |
| `form_type` | string | Kind of written form the keyword is (canonical, alias, hero_name, civilian_name, first_name, surname, nickname, abbreviation, initialism, actor_name, title, hashtag, concatenated, hyphen_variant, localised, generic_term, emoji, account_handle): the type of its own exact form, or, when the keyword is only part of longer forms, the type of the strongest form it matches. |
| `variant_channel` | string | How the spelling arises (base, conventional, orthographic, accidental, deliberate). |
| `variant_type` | string | Specific spelling operation within the channel, for example plural or transposition; base when the dictionary form is unchanged. |
| `spelling_probability` | number | Probability that the base form is written with this spelling. |
| `usage_probability` | number | Share of the primary entity's mentions, in plain writing style, whose written form the keyword matches (its own form and every longer form containing it). |
| `form_usage_probability` | number | Share of the primary entity's mentions, in plain writing style, written exactly as the keyword's own form. Empty when the keyword is only part of longer forms. |
| `covered_form_type` | string | Kind of the strongest written form the keyword matches (canonical, alias, hero_name, civilian_name, first_name, surname, nickname, abbreviation, initialism, actor_name, title, hashtag, concatenated, hyphen_variant, localised, generic_term, emoji, account_handle); differs from form_type when a longer form carries most of the matched usage. |
| `p_spoiler` | number | Modelled probability that a spoiler-context text unit matches the keyword on its own. |
| `background_rate` | number | Estimated probability that an unrelated text unit matches the keyword (posterior mean). |
| `likelihood_ratio` | number | p_spoiler divided by background_rate. Independent of any assumed base rate. |
| `ambiguity` | number | Probability that a matching post is unrelated, in the reference scenario where 1% of a timeline is spoiler-related (an assumption, not a measurement). |
| `ambiguity_lo` | number | Lower bound of the credible interval of ambiguity. |
| `ambiguity_hi` | number | Upper bound of the credible interval of ambiguity. |
| `final_score` | number | Standalone net value of the keyword: p_spoiler minus kappa times background_rate. |
| `marginal_coverage` | number | Modelled spoiler coverage gained when the keyword is added to all better-ranked keywords. |
| `marginal_net_gain` | number | Gain in the selection objective when the keyword is added to all better-ranked keywords. |
| `breakeven_kappa` | number | Marginal coverage divided by background rate at selection time: the largest kappa at which the keyword is still admitted at its position. |
| `cumulative_coverage` | number | Modelled spoiler coverage of the list made of this keyword and all better-ranked ones. |
| `cumulative_collateral_model` | number | Sum of the background rates of this keyword and all better-ranked ones: an upper bound from the model, not a measured share of hidden posts. |
| `net_gain_positive` | boolean | True while the marginal net gain is positive at the preset's kappa. |
| `tier` | string | Tier of the keyword (1_essential, 2_strong, 3_extended, 4_nuclear, 5_multiversal). Tiers are consecutive segments of the canonical order, so tier lists are cumulative. |
| `ordering_basis` | string | empirical when the position could be resolved on held-out data, prior when it rests on the model's prior. |
| `robust` | boolean | True when the keyword is made of plain letters and digits and behaves the same under every tokeniser hypothesis. Only such keywords enter account lists. |
| `p_matchable` | number | Prior-weighted share of tokeniser hypotheses under which the keyword works as intended. |
| `provenance` | string | JSON text recording how the row was produced: form identifier, spelling operations, model and data versions. |
