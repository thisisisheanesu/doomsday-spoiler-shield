import { useCallback, useEffect, useRef, useState } from "react"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Controls, type Settings } from "@/components/Controls"
import { Composer, Feed, type FeedError, type FeedPost, type Mark, type RowResult } from "@/components/Feed"
import { Header } from "@/components/Header"
import { Credit, MaskPanel } from "@/components/MaskPanel"
import { check, detectMode, isListLoaded, SAMPLES, ServerGoneError, type AddonName, type Addons, type Mode, type Profiles } from "@/lib/engine"
import { cachedScore, isReady, load, onLoadState, score, threshold, wasLoaded, type FilterMode, type LoadState, type Sensitivity, type SmartKey } from "@/lib/clf/client"
import { maskBus, maskEvent } from "@/lib/maskBus"

const params = new URLSearchParams(location.search)

function useDesktop() {
  const q = "(min-width: 1024px)"
  const [d, setD] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const on = () => setD(m.matches)
    m.addEventListener("change", on)
    return () => m.removeEventListener("change", on)
  }, [])
  return d
}

const NO_LISTS: FeedError = {
  title: "No lists found",
  message: "Start the local server (python tools/tester/server.py), or open the static build that includes its lists folder.",
}

let nextId = 1

// The filter choice is remembered between visits. A first visit starts with the word list, so the
// smart model (5 to 23 MB plus a 15 MB runtime) downloads only when someone picks it; a browser that
// has loaded the Standard model before starts in Both. URL flags win and are not stored.
const STORE = "dss.choice"
type Choice = { filter?: FilterMode; model?: SmartKey; sensitivity?: Sensitivity; cast?: boolean; castEveryday?: boolean; vocab?: boolean }
function stored(): Choice {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "{}") as Choice
  } catch {
    return {}
  }
}
function initialChoice() {
  const st = stored()
  const qf = params.get("filter")
  const qm = params.get("model") ?? params.get("smart")
  const model: SmartKey = qm === "lite" || qm === "standard" ? qm : st.model === "lite" ? "lite" : "standard"
  const filter: FilterMode = ["list", "smart", "both"].includes(qf ?? "")
    ? (qf as FilterMode)
    : st.filter && ["list", "smart", "both"].includes(st.filter)
      ? st.filter
      : wasLoaded(model)
        ? "both"
        : "list"
  const qs = params.get("sensitivity")
  const sensitivity: Sensitivity = qs === "balanced" || qs === "careful" ? qs : st.sensitivity === "balanced" ? "balanced" : "careful"
  // ?extras=cast,everyday,vocab (any of them, or "none"). Cast names is on by default: a first visit,
  // and a choice saved before the field existed, start with it on; only a saved `cast: false` turns it off.
  // The other add-ons are off by default.
  const qe = params.get("extras")
  const ex = qe === null ? null : qe.split(",")
  const cast = ex ? ex.includes("cast") : st.cast !== false
  const castEveryday = ex ? ex.includes("everyday") : st.castEveryday === true
  const vocab = ex ? ex.includes("vocab") : st.vocab === true
  return { filter, model, sensitivity, cast, castEveryday, vocab }
}
const FROM_URL = ["filter", "model", "smart", "sensitivity", "extras"].some((k) => params.has(k))

/** The add-ons a setting asks for; the engine keeps only those the list source has. */
function addonsOf(s: Settings): AddonName[] {
  const out: AddonName[] = []
  if (s.cast) out.push(s.castEveryday ? "cast_aggressive" : "cast")
  if (s.vocab) out.push("generic")
  return out
}

export default function App() {
  const desktop = useDesktop()
  const [mode, setMode] = useState<Mode | null | undefined>(undefined)
  const [profiles, setProfiles] = useState<Profiles>({})
  const [addons, setAddons] = useState<Addons>({})
  const [settings, setSettings] = useState<Settings>(() => ({
    source: "official",
    preset: "balanced",
    size: 200,
    reveal: false,
    // ?filter=list|smart|both, ?model=lite|standard, ?sensitivity=careful|balanced
    ...initialChoice(),
  }))
  const [posts, setPosts] = useState<FeedPost[]>([])
  const [results, setResults] = useState<Map<number, RowResult>>(new Map())
  const [marks, setMarks] = useState<Map<number, Mark>>(new Map())
  const [checking, setChecking] = useState<string | null>(null)
  const [smartState, setSmartState] = useState<LoadState | null>(null)
  const [error, setError] = useState<FeedError | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(params.has("advanced"))
  const seq = useRef(0)
  const gen = useRef(0)
  const prev = useRef<{ results: Map<number, RowResult>; settings: Settings | null; all: boolean; none: boolean; provisional?: boolean }>({
    results: new Map(),
    settings: null,
    all: false,
    none: false,
  })

  useEffect(() => onLoadState(setSmartState), [])

  // boot: find where matching happens
  useEffect(() => {
    if (params.get("demo") === "error") {
      setMode("server")
      setError({ title: "The local server did not answer", message: "Start the tester's server again, then try again.", retry: () => {} })
      return
    }
    detectMode().then((found) => {
      setMode(found.mode)
      setProfiles(found.profiles)
      setAddons(found.addons)
      if (!found.mode) setError(NO_LISTS)
    })
  }, [])

  // check the whole feed whenever it or a setting changes; matching is fast, so there is no scan step
  const run = useCallback(async () => {
    if (!mode) return
    const id = ++seq.current
    const s = settings
    const list = posts
    if (!list.length) {
      prev.current = { results: new Map(), settings: s, all: false, none: false }
      setResults(new Map())
      if (params.get("demo") !== "error") setError(null)
      return
    }
    const key: SmartKey | null = s.filter !== "list" ? s.model : null
    const useList = s.filter !== "smart"
    const slow = useList && mode === "static" && !isListLoaded(s.source, s.preset)
    if (slow) setChecking("Loading the list…")
    try {
      const texts = list.map((p) => p.text)
      // Smart model mode never consults the list
      const listCheck = () => check(mode, { profile: s.source, preset: s.preset, size: s.size, reveal: s.reveal, posts: texts, addons: addonsOf(s) })
      let d = useList ? await listCheck() : null
      if (id !== seq.current) return
      const thr = key ? threshold(key, s.sensitivity) : Infinity
      const combine = (scores: number[] | null) => {
        const next = new Map<number, RowResult>()
        list.forEach((p, i) => {
          const r = d ? d.results[i] : { muted: false, n_hits: 0, hits: [] }
          const sc = scores ? scores[i] : null
          const smart = sc !== null && sc >= thr
          next.set(p.id, { ...r, list: r.muted, smart, score: sc, model: key ?? "", muted: r.muted || smart })
        })
        return next
      }
      // provisional: the word list's answer in Both mode while the model is still loading. It reacts to
      // new posts at once; the model's verdicts follow as one recheck, and the feed-wide reactions
      // (all hidden, none hidden) wait for that final answer so Doom does not contradict himself.
      const apply = (next: Map<number, RowResult>, provisional = false) => {
        const before = prev.current
        const g = ++gen.current
        const newMarks = new Map<number, Mark>()
        let added = 0
        let addedHidden = 0
        let changed = 0
        for (const p of list) {
          const was = before.results.get(p.id)
          const now = next.get(p.id)!
          if (!was) {
            added++
            if (now.muted) addedHidden++
            newMarks.set(p.id, { kind: "new", gen: g })
          } else if (was.muted !== now.muted) {
            changed++
            newMarks.set(p.id, { kind: "changed", gen: g })
          }
        }
        const nHidden = list.filter((p) => next.get(p.id)!.muted).length
        const oldHidden = list.filter((p) => before.results.get(p.id)?.muted).length
        maskBus.share = nHidden / list.length
        if (added) maskEvent(addedHidden ? "hidden" : "shown", addedHidden)
        else if (changed) maskEvent("recheck", nHidden - oldHidden)
        const all = list.length >= 2 && nHidden === list.length
        const none = list.length >= 2 && nHidden === 0
        if (!provisional) {
          if (all && !before.all) maskEvent("allHidden")
          if (none && !before.none && (added || changed || before.provisional)) maskEvent("noneHidden")
        }
        prev.current = { results: next, settings: s, all: provisional ? before.all : all, none: provisional ? before.none : none, provisional }
        setResults(next)
        setMarks(newMarks)
      }
      if (!key) {
        apply(combine(null))
      } else {
        // scores come from the worker (cached per model and text); a failure leaves the word list working.
        // In Both mode the list answers at once and the model's verdicts follow when it is ready.
        const uncached = texts.filter((t) => cachedScore(key, t) === undefined).length
        if (!isReady(key)) {
          if (useList) apply(combine(null), true)
          setChecking("Loading the smart model…")
        } else if (uncached > 3) setChecking("Reading posts…")
        let scores: number[] | null = null
        try {
          scores = await score(key, texts)
        } catch {
          // the model failed to load or run: fall back to the word list (the feed says so)
          scores = null
          if (!d) d = await listCheck()
        }
        if (id !== seq.current) return
        apply(combine(scores))
      }
      setError(null)
    } catch (e) {
      if (id !== seq.current) return
      const gone = e instanceof ServerGoneError
      setError({
        title: gone ? "The local server did not answer" : "Checking failed",
        message: gone ? "Start the tester's server again, then try again." : String((e as Error).message || e),
        retry: () => run(),
      })
    } finally {
      if (id === seq.current) setChecking(null)
    }
  }, [mode, posts, settings])

  useEffect(() => {
    run()
  }, [run])

  useEffect(() => {
    maskBus.strength = settings.preset
  }, [settings.preset])

  // remember the choice; start the download as soon as the model is chosen, even with an empty feed
  useEffect(() => {
    if (!FROM_URL) {
      // the add-on choice is stored with the filter choice
      try {
        const { filter, model, sensitivity, cast, castEveryday, vocab } = settings
        localStorage.setItem(STORE, JSON.stringify({ filter, model, sensitivity, cast, castEveryday, vocab } satisfies Choice))
      } catch {
        /* storage off */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.filter, settings.model, settings.sensitivity, settings.cast, settings.castEveryday, settings.vocab])
  useEffect(() => {
    if (settings.filter !== "list") load(settings.model).catch(() => {})
  }, [settings.filter, settings.model])

  const retryModel = () => {
    load(settings.model).catch(() => {})
    run()
  }
  const modelFailed = settings.filter !== "list" && smartState?.phase === "error" && smartState.key === settings.model

  useEffect(() => {
    if (params.has("still")) document.documentElement.classList.add("still")
    if (params.has("freeze")) document.documentElement.classList.add("freeze")
  }, [])

  const add = (texts: string[]) => setPosts((p) => [...p, ...texts.map((text) => ({ id: nextId++, text }))])
  const samples = () => add(SAMPLES)

  // ?sample fills the feed once the mode is known; ?posts=a|b|c adds given posts (for review shots)
  const booted = useRef(false)
  useEffect(() => {
    if (!mode || booted.current) return
    booted.current = true
    if (params.has("sample")) samples()
    const given = params.get("posts")
    if (given) add(given.split("|").filter(Boolean))
    const strength = params.get("strength")
    if (strength) setSettings((s) => ({ ...s, preset: strength }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])


  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
        <Header mode={mode} />
        {!desktop && (
          <MaskPanel compact className="h-[220px] shrink-0 border-b border-border" />
        )}
        <main className="grid flex-1 gap-5 p-4 lg:min-h-0 lg:grid-cols-[minmax(272px,296px)_minmax(0,1fr)_clamp(300px,31vw,520px)] lg:gap-5 lg:px-6 lg:pb-6 lg:pt-5">
          <aside className="flex min-h-0 flex-col gap-6 lg:pt-1">
            <Controls
              settings={settings}
              set={(s) => setSettings((p) => ({ ...p, ...s }))}
              profiles={profiles}
              addons={addons}
              advancedOpen={advancedOpen}
              setAdvancedOpen={setAdvancedOpen}
              smartState={smartState}
              onRetryModel={retryModel}
            />
            <footer className="mt-auto flex flex-col gap-2 text-[11.5px] leading-[1.45] text-muted-foreground/80">
              <p>Unofficial fan tool, not affiliated with Marvel or Disney.</p>
              {!desktop && <Credit />}
            </footer>
          </aside>
          <section aria-label="Feed" className="panel flex min-h-0 flex-col overflow-clip max-lg:-order-1">
            <div className="border-b border-border p-3">
              <Composer onAdd={add} />
            </div>
            <Feed
              posts={posts}
              results={results}
              marks={marks}
              reveal={settings.reveal}
              smartThreshold={settings.filter !== "list" && !modelFailed ? threshold(settings.model, settings.sensitivity) : null}
              smartModel={settings.model}
              filterMode={settings.filter}
              error={error}
              modelFailed={modelFailed}
              onRetryModel={retryModel}
              checking={checking}
              desktop={desktop}
              onRemove={(id) => setPosts((p) => p.filter((x) => x.id !== id))}
              onClear={() => setPosts([])}
              onSamples={samples}
            />
          </section>
          {desktop && <MaskPanel className="panel min-h-0" />}
        </main>
      </div>
      <Toaster position="bottom-center" theme="dark" />
    </TooltipProvider>
  )
}
