# spoiler-check: Supabase edge function

A Deno edge function that classifies posts against the ranked muted-word lists for
*Avengers: Doomsday*, using the tester's whole-word matcher (`tools/tester/matcher.js`, copied
unchanged) through the extension's shared `engine.js`.

**Unofficial fan tool, not affiliated with Marvel or Disney.**

The lists bundled with the function are the release artefact: the built function folder holds
list content and is never committed (see `.gitignore`).

## Build

```sh
python tools/tester/build_static.py       # once: compact lists in tools/tester/site/lists
node tools/edge/build.mjs                 # writes supabase/functions/spoiler-check/
```

The build copies `src/handler.ts` and `src/index.ts`, `matcher.js`, `engine.js`, the eight
lists truncated to **10,000 entries** (1.5 MB in total), and the default "Cast names" add-on for
each source (`lists/addons/<source>/cast.json`, from the tester's `site/lists/addons/`, a few kB,
never truncated), and generates `lists/loaders.js` with one lazy
`import(..., { with: { type: "json" } })` per list and add-on (add-on keys are
`addons/<source>/cast`), so the bundler includes every file and an instance parses only the ones
it is asked for. Only the default cast add-on ships: not the tester's aggressive cast list
(names that are everyday words) or its generic spoiler vocabulary.

## API

`POST /functions/v1/spoiler-check`, `Content-Type: application/json`

```json
{ "posts": ["Made lentil soup tonight.", "Train cancelled again."],
  "strength": "standard", "size": 1000, "source": "official" }
```

| Field | Values | Default |
|---|---|---|
| `posts` | array of strings, at most 500, each at most 5,000 characters (UTF-16 units) | required |
| `strength` | `gentle`, `standard`, `relentless`, `minimal` (lists `cautious`, `balanced`, `maximum_protection`, `minimal_collateral`) | `standard` |
| `size` | integer, 1 to the endpoint's maximum (10,000 by default) | `SPOILER_CHECK_DEFAULT_SIZE` or 1,000 |
| `source` | `official` (marketing included), `blind` (franchise knowledge only) | `official` |
| `cast` | boolean: also match the source's "Cast names" add-on (cast surnames and short character names) | `true` |
| `reveal` | boolean; **ignored** unless `SPOILER_CHECK_ALLOW_REVEAL=true` | `false` |

Response:

```json
{ "size": 1000, "addons": ["cast"],
  "results": [ { "blocked": true, "hits": 1, "rank": 37, "kind": "character" },
               { "blocked": true, "hits": 1, "kind": "add-on", "addon": "cast" },
               { "blocked": false, "hits": 0 } ] }
```

`rank` and `kind` describe the highest-ranked list entry that matched and are absent when nothing
matched. With reveal unlocked and requested, each blocked result also carries `words` (list
entries first, then add-on terms).

Cast names (new, backward compatible): the add-on is matched after the list with the same matcher,
as the tester does (`tools/tester/server.py`): an add-on term with the same tokens as a list hit is
not counted twice, so `hits` counts distinct entries. A post caught only by the add-on has
`kind: "add-on"` and no `rank`; any result the add-on added a hit to carries `addon: "cast"` (the
field is absent otherwise). The top-level `addons` lists the add-ons used for the request (`[]`
with `"cast": false`, or when the build has no add-on for the source, which is skipped rather than
an error). Existing fields keep their meaning; the one visible change for older callers is that,
with the default `cast: true`, posts naming the cast can now be blocked. Send `"cast": false` for
the previous behaviour.

Errors are JSON `{"error": "..."}`: 400 (bad JSON or fields, size above the maximum), 403 (origin
not allowed), 405 (not POST or OPTIONS), 413 (more than 500 posts, a post over 5,000 characters,
or a body over 4 MiB), 415 (not JSON). Responses carry `Cache-Control: no-store`. Post text is
never logged; internal errors log only the error type.

## Environment (function secrets)

| Variable | Meaning | Default |
|---|---|---|
| `SPOILER_CHECK_ALLOWED_ORIGINS` | Comma-separated browser origins allowed by CORS, or `*`. Empty: browsers are refused (403), server-to-server calls (no `Origin`) still work. | empty |
| `SPOILER_CHECK_MAX_SIZE` | Lower the size cap below the built cap (it cannot raise it). | built cap (10,000) |
| `SPOILER_CHECK_DEFAULT_SIZE` | Size when a request gives none. | 1,000 |
| `SPOILER_CHECK_ALLOW_REVEAL` | Exactly `true` lets `reveal` return the matched words. Leave unset on any public endpoint. | unset |

## Deploy later (not done)

Nothing has been deployed or linked. When the owner chooses a project:

```sh
cd tools/edge
node build.mjs
supabase login
supabase functions deploy spoiler-check --project-ref <project-ref>
# public endpoint without the anon key:
# supabase functions deploy spoiler-check --project-ref <project-ref> --no-verify-jwt
supabase secrets set --project-ref <project-ref> SPOILER_CHECK_ALLOWED_ORIGINS=https://your.app
```

`supabase/config.toml` sets `verify_jwt = true`, so by default callers must send the project's
anon key. Example call:

```sh
curl -sS https://<project-ref>.supabase.co/functions/v1/spoiler-check \
  -H "Authorization: Bearer <anon key>" -H "Content-Type: application/json" \
  -d '{"posts":["Made lentil soup tonight.","Train cancelled again."],"strength":"standard","size":1000}'
```

If the deploy bundler ever fails to include the JSON lists through the dynamic imports, the
fallback is Supabase's `static_files` setting in `config.toml` for `lists/**/*.json`, read with
`Deno.readTextFile`; this was not needed locally.

### Rate limiting

The function has no rate limiter of its own (edge instances share no state). Advice:

- Keep `verify_jwt = true` unless the endpoint must be public, so callers need the anon key.
- Put a per-IP or per-key limit in front: Supabase's API gateway limits, a Cloudflare rule, or a
  small counter table (for example an `rate_limits` row per key per minute) checked before
  matching. 60 requests per minute per client is generous for a feed filter, since one request
  carries up to 500 posts.
- Keep the 500-post and 4 MiB limits; they bound the CPU per request (about 3 ms per 100 posts
  warm).

## Local testing

```sh
tools/edge/.bin/deno test --allow-read tools/edge/test/        # 9 handler tests (Deno)
node --test tools/edge/test/handler_test.ts                    # the same file under node
node --test tools/edge/test/parity.test.mjs                    # tester = extension = edge, and Cast names vs the tester's Python
tools/edge/.bin/deno run --allow-read --allow-env --allow-net=127.0.0.1:8787 tools/edge/serve_local.ts
```

`.bin/deno` is a local download of Deno 2.9.9 (not installed system-wide). Handler tests use the
invented test list (`tools/extension/test/fixtures/tiny-list.json`) and the invented cast add-on
(`tools/extension/test/fixtures/tiny-cast.json`): correctness, the `cast` switch and its count-once
rule, limits, CORS, reveal locked, bounded caches, and no post text in logs.

The parity test has two parts. The first runs 5,000 synthetic posts through the tester's
`matcher.js`, the extension engine and this handler over the real lists (list only, `cast: false`).
The second runs invented posts through the tester's own Python `check` (`tools/tester/server.py`
with `addons.py`, the project's `KeywordIndex`, fed the invented list and invented add-on in
memory; needs `.venv`, and is skipped without it), the extension engine and this handler, with the
add-on on and off and at several sizes, and requires identical `blocked`, `hits`, `rank` and
`addon` for every post.

## Performance and the 10,000 cap

`bench.ts`, Deno 2.9.9 on this machine, one fresh process per size, official/balanced unless
noted, requests of 100 synthetic posts:

| Size | Cold first request (list import + index build + 100 posts) | Warm request, median (p95) | JS heap after | RSS after |
|---|---|---|---|---|
| 200 | 77 ms | 1.9 ms (4.9) | 13 MB | 113 MB |
| 1,000 | 72 ms | 2.4 ms (3.6) | 13 MB | 110 MB |
| 10,000 | 138 ms | 2.9 ms (3.6) | 16 MB | 112 MB |
| 100,000 | 477 ms | 3.2 ms (5.6) | 39 MB | 189 MB |
| 10,000, blind/relentless | 113 ms | 1.7 ms (2.3) | 15 MB | 109 MB |
| 100,000, blind/relentless | 427 ms | 2.4 ms (3.9) | 37 MB | 185 MB |

(The module import itself is 33 to 69 ms; RSS includes about 37 MB for the Deno runtime before
anything loads.)

Why the default build caps lists at 10,000 entries:

- **Bundle size.** The eight lists are 16.9 MB at 100,000 entries, close to the 20 MB
  function bundle limit before any code; at 10,000 they are 1.5 MB.
- **Memory.** A 100,000-entry index adds about 23 MB of heap and 75 MB of RSS over 10,000, and
  the function caches up to two indexes (LRU), so a busy instance at 100,000 could approach the
  edge runtime's per-instance memory limit (256 MB in Supabase's published limits as last known; not re-checked for this build).
- **Cold start.** 477 ms versus 138 ms of CPU on the first request, counted against the edge
  runtime's CPU-time budget per request (2 s in the published limits as last known; not re-checked), on a faster machine than an
  edge worker may be.
- **Little gain.** Warm latency is the same at every size, and 10,000 already covers the lengths
  people paste into apps; whole lists are what the extension is for.

To build with whole lists anyway: `node build.mjs --max-size 100000` (then check the bundle size
on deploy).

## Decisions for the owner

- Which Supabase project to deploy to (nothing is linked).
- Public endpoint (`--no-verify-jwt`, CORS allowlist, a rate limit in front) or anon-key protected
  (the default in `config.toml`).
- Whether the 10,000 cap suits the intended callers.
