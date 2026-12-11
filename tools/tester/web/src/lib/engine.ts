// Where matching happens: the local server's POST /check when it answers, otherwise the bundled
// matcher.js over the compact lists that build_static.py writes next to the page.

/** A ranked-list hit has a rank; an add-on hit has kind "add-on", rank null and the add-on's name. */
export type Hit = { rank: number | null; kind: string; tier?: string | null; keyword?: string; addon?: AddonName }
export type PostResult = { muted: boolean; n_hits: number; hits: Hit[]; ranked?: boolean; addon?: AddonName | null }
export type CheckResult = { size: number; release: string; results: PostResult[]; n_muted: number }
export type Mode = "server" | "static"
export type Profiles = Record<string, string[]>
/** Optional add-on lists: cast surnames, the same plus names that are everyday words, generic spoiler vocabulary. */
export type AddonName = "cast" | "cast_aggressive" | "generic"
/** Per list source, the add-ons that exist and their entry counts. */
export type Addons = Record<string, Partial<Record<AddonName, number>>>
export type Query = { profile: string; preset: string; size: number; reveal: boolean; posts: string[]; addons?: AddonName[] }

export const ADDON_ORDER: AddonName[] = ["cast", "cast_aggressive", "generic"]
export const ADDON_LABEL: Record<AddonName, string> = { cast: "Cast names", cast_aggressive: "Cast names", generic: "Spoiler vocabulary" }

/** The add-ons to match, in order (mirrors addons.resolve in Python): cast_aggressive replaces cast. */
export function resolveAddons(requested: AddonName[] | undefined, available: Partial<Record<AddonName, number>> | undefined): AddonName[] {
  const av = available || {}
  let req = (requested || []).filter((a) => ADDON_ORDER.includes(a))
  if (req.includes("cast_aggressive") && av.cast_aggressive) req = req.filter((a) => a !== "cast")
  else if (req.includes("cast_aggressive")) req = req.map((a) => (a === "cast_aggressive" ? "cast" : a))
  return ADDON_ORDER.filter((a) => req.includes(a) && av[a])
}

type CompactList = {
  n: number
  release?: string
  kinds: string[]
  keywords: string[]
  kind: number[]
  rank?: number[]
}
type Matcher = { match(text: string): number[] }

let staticAddons: Addons = {}

export async function detectMode(): Promise<{ mode: Mode | null; profiles: Profiles; addons: Addons }> {
  try {
    const r = await fetch("options", { cache: "no-store" })
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) {
      const o = await r.json()
      // { profiles, addons }; an older server answered with the profiles alone
      const profiles = o && o.profiles && typeof o.profiles === "object" ? o.profiles : o
      if (profiles && typeof profiles === "object" && Object.keys(profiles).length)
        return { mode: "server", profiles, addons: (o && o.profiles && o.addons) || {} }
    }
  } catch {
    /* no server: try the static lists */
  }
  try {
    const r = await fetch("lists/index.json", { cache: "no-store" })
    if (r.ok) {
      const o = await r.json()
      if (o && o.profiles) {
        staticAddons = o.addons || {}
        return { mode: "static", profiles: o.profiles, addons: staticAddons }
      }
    }
  } catch {
    /* neither */
  }
  return { mode: null, profiles: {}, addons: {} }
}

const lists = new Map<string, Promise<{ data: CompactList; index: Matcher }>>()

export function isListLoaded(profile: string, preset: string) {
  return lists.has(`${profile}/${preset}`)
}

function staticList(profile: string, preset: string) {
  const key = `${profile}/${preset}`
  let p = lists.get(key)
  if (!p) {
    p = (async () => {
      const { KeywordIndex } = await import("../../../matcher.js")
      const r = await fetch(`lists/${profile}/${preset}.json`)
      if (!r.ok) throw new Error(`This build has no list for that choice (HTTP ${r.status}).`)
      const data = (await r.json()) as CompactList
      return { data, index: new KeywordIndex(data.keywords) }
    })()
    lists.set(key, p)
    p.catch(() => lists.delete(key))
  }
  return p
}

// add-on lists in the static build: lists/addons/<profile>/<name>.json, terms only
const addonLists = new Map<string, Promise<{ terms: string[]; index: Matcher }>>()

function staticAddon(profile: string, name: AddonName) {
  const key = `${profile}/${name}`
  let p = addonLists.get(key)
  if (!p) {
    p = (async () => {
      const { KeywordIndex } = await import("../../../matcher.js")
      const r = await fetch(`lists/addons/${profile}/${name}.json`)
      if (!r.ok) throw new Error(`This build has no add-on list for that choice (HTTP ${r.status}).`)
      const data = (await r.json()) as { keywords: string[] }
      return { terms: data.keywords, index: new KeywordIndex(data.keywords) }
    })()
    addonLists.set(key, p)
    p.catch(() => addonLists.delete(key))
  }
  return p
}

export class ServerGoneError extends Error {}

export async function check(mode: Mode, q: Query): Promise<CheckResult> {
  if (mode === "server") {
    let r: Response
    try {
      r = await fetch("check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(q),
      })
    } catch {
      throw new ServerGoneError("The local server stopped answering.")
    }
    if (!r.ok) throw new Error(`The local server answered HTTP ${r.status}.`)
    const d = await r.json()
    if (d.error) throw new Error(String(d.error))
    return d as CheckResult
  }
  const { data, index } = await staticList(q.profile, q.preset)
  const n = Math.min(q.size, data.n)
  // ranked list first, then the add-ons, as server.py does
  const use = resolveAddons(q.addons, staticAddons[q.profile])
  const adds = await Promise.all(use.map(async (name) => ({ name, ...(await staticAddon(q.profile, name)) })))
  const { tokenise } = await import("../../../matcher.js") // already loaded by staticList
  const results = q.posts.map((post): PostResult => {
    const hits = index.match(post).filter((i) => i < n)
    const rows = hits.slice(0, 8).map((i) => {
      const k = data.kind[i]
      const row: Hit = { rank: data.rank ? data.rank[i] : i + 1, kind: k >= 0 ? data.kinds[k] : "other" }
      if (q.reveal) row.keyword = data.keywords[i]
      return row
    })
    // add-on terms the ranked hits already cover (same tokens) are not counted twice
    const seen = new Set(adds.length ? hits.map((i) => JSON.stringify(tokenise(data.keywords[i]))) : [])
    let nAdd = 0
    let firstAddon: AddonName | null = null
    for (const a of adds) {
      for (const j of [...new Set(a.index.match(post))].sort((x, y) => x - y)) {
        const key = JSON.stringify(tokenise(a.terms[j]))
        if (seen.has(key)) continue
        seen.add(key)
        nAdd++
        firstAddon = firstAddon ?? a.name
        if (rows.length < 8) {
          const row: Hit = { rank: null, tier: null, kind: "add-on", addon: a.name }
          if (q.reveal) row.keyword = a.terms[j]
          rows.push(row)
        }
      }
    }
    return { muted: hits.length > 0 || nAdd > 0, n_hits: hits.length + nAdd, hits: rows, ranked: hits.length > 0, addon: firstAddon }
  })
  return { size: n, release: data.release || "", results, n_muted: results.filter((r) => r.muted).length }
}

export function splitPosts(text: string): string[] {
  const blocks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split("\n")
  return blocks.map((s) => s.trim()).filter(Boolean)
}

export const fmt = (n: number) => n.toLocaleString("en-GB")

export const STRENGTHS = [
  { value: "cautious", label: "Gentle", help: "Leaves everyday words alone. Catches less." },
  { value: "balanced", label: "Standard", help: "Good coverage with little collateral. Right for most people." },
  { value: "maximum_protection", label: "Relentless", help: "Blocks the most. Expect some unrelated posts to be hidden." },
] as const
export const MINIMAL = { value: "minimal_collateral", label: "Minimal", help: "Only very specific words. Hides almost nothing else." }

export const SIZES = [
  { value: 50, label: "50" },
  { value: 200, label: "200" },
  { value: 1000, label: "1,000" },
  { value: 100000, label: "All" },
] as const
export const EXACT_SIZES = [25, 100, 10000] as const

export const SOURCES: Record<string, { label: string; help: string }> = {
  official: { label: "Official marketing included", help: "Knows the franchise and what trailers and announcements have shown." },
  blind: { label: "Franchise knowledge only", help: "Ignores this film's marketing. Better at names nobody has announced." },
  official_plus_reported: { label: "Marketing and press reports", help: "Also uses trade reporting. Only on this machine, never published." },
}

export const KIND: Record<string, string> = {
  character: "character name",
  person: "cast or crew name",
  team_org: "team or organisation",
  location: "place",
  storyline: "story arc",
  artefact: "object",
  work: "title",
  franchise: "franchise name",
  species: "species",
  concept: "spoiler term",
  other: "general term",
}

// Invented posts: speculative jokes about the upcoming film (none is a leak), harmless film chatter
// and everyday posts. With the defaults (Word list, Balanced, 200 words, Cast names on) the first
// three are hidden and the rest are shown.
export const SAMPLES = [
  "Joke theory: Tobey dies in the third act so Andrew and Tom can argue about it at the funeral.",
  "Calling it now (pure fan theory): Thor dies again in the third act, because of course he does.",
  "Total speculation: Wolverine sacrifices himself in the final battle. Not a leak, just vibes.",
  "Got tickets for Friday with my cousins, we are going in costume.",
  "Rewatching the old films before the new one comes out next week.",
  "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
  "Train cancelled again. Finished the crossword, still on the platform.",
]
