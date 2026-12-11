import { useEffect, useRef, useState } from "react"
import { AlertCircle, Eye, EyeOff, Plus, RotateCw, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ADDON_LABEL, fmt, KIND, splitPosts, type PostResult } from "@/lib/engine"
import { sigmoid } from "@/lib/clf/client"
import { maskEvent, maskGlance, maskGlanceEnd, maskGlanceStatus, maskTyping } from "@/lib/maskBus"
import { cn } from "@/lib/utils"

export type FeedPost = { id: number; text: string }
/** muted = hidden by the word list or the smart filter; list and smart say which caught it. */
export type RowResult = PostResult & { list: boolean; smart: boolean; score: number | null; model: string }
export type Mark = { kind: "new" | "changed"; gen: number }
export type FeedError = { title: string; message: string; retry?: () => void }

// ------------------------------------------------------------------ composer

// phones get the short placeholder (no Enter hint, and it fits one line)
const WIDE = matchMedia("(min-width: 640px)").matches

export function Composer({ onAdd }: { onAdd: (texts: string[]) => void }) {
  const [draft, setDraft] = useState("")
  const [offer, setOffer] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const parts = splitPosts(draft)
  const many = offer && parts.length > 1

  const add = (separate = true) => {
    const texts = separate && many ? parts : draft.trim() ? [draft.trim()] : []
    if (!texts.length) {
      area.current?.focus()
      return
    }
    onAdd(texts)
    setDraft("")
    setOffer(false)
    area.current?.focus()
  }

  return (
    <div className="flex flex-wrap items-end rounded-[12px] border border-input bg-background/50 transition-colors focus-within:border-gold/50">
      <label htmlFor="composer" className="sr-only">
        Write or paste a post
      </label>
      <Textarea
        id="composer"
        ref={area}
        value={draft}
        rows={1}
        placeholder={WIDE ? "Write or paste a post, then press Enter" : "Write or paste a post"}
        spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value)
          if (splitPosts(e.target.value).length <= 1) setOffer(false)
          maskTyping(area.current)
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text")
          if (splitPosts(text).length > 1) setOffer(true)
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            add(true)
          } else if (e.key === "Escape" && many) setOffer(false)
        }}
        className="field-sizing-content max-h-40 min-h-[48px] min-w-0 flex-1 resize-none border-0 bg-transparent px-3.5 py-3 text-[14px] leading-[1.5] shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      {!many && (
        <Button
          id="add"
          className="m-2 h-8 shrink-0 gap-1.5 px-3.5 text-[13px]"
          onClick={() => {
            // every click of the button fires the lightning, even with nothing new to check
            maskEvent("surge")
            add(true)
          }}
        >
          <Plus />
          Add post
        </Button>
      )}
      {many && (
      <div className="flex w-full flex-wrap items-center gap-2 px-2.5 pb-2.5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How to add the pasted text">
            <span className="pl-1 text-[12px] text-muted-foreground">Pasted {parts.length} lines.</span>
            <Button id="add-separate" size="sm" className="h-7 px-2.5 text-[12px]" onClick={() => (maskEvent("surge"), add(true))}>
              Add as {parts.length} separate posts
            </Button>
            <Button id="add-one" variant="ghost" size="sm" className="h-7 px-2.5 text-[12px] text-muted-foreground" onClick={() => (maskEvent("surge"), add(false))}>
              Add as one post
            </Button>
          </div>
      </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ rows

// The smart filter's score as a small meter: fill = sigmoid(logit), tick = the hiding threshold.
function Meter({ score, threshold }: { score: number | null; threshold: number }) {
  const p = score === null ? null : sigmoid(score)
  const t = sigmoid(threshold)
  const over = score !== null && score >= threshold
  return (
    <span
      className="inline-flex items-center gap-1.5 align-middle"
      title={p === null ? "Smart model score pending" : `Smart model score ${p.toFixed(2)}; hides from ${t.toFixed(2)}`}
      data-testid="score"
      data-state={p === null ? "pending" : "scored"}
    >
      <span className={cn("relative h-[5px] w-12 rounded-full bg-foreground/[0.08]", p === null && "animate-pulse")} aria-hidden="true">
        {p !== null && <span className={cn("absolute inset-y-0 left-0 rounded-full", over ? "bg-hidden" : "bg-shown/55")} style={{ width: `${Math.max(6, 100 * p)}%` }} />}
        <span className="absolute -inset-y-[2px] w-px rounded-full bg-gold" style={{ left: `${100 * t}%` }} />
      </span>
      <span className={cn("tnum w-[26px] text-right text-[11.5px] font-medium", over ? "text-hidden-foreground" : "text-muted-foreground")}>
        {p === null ? "" : p.toFixed(2)}
      </span>
      <span className="sr-only">smart model score</span>
    </span>
  )
}

function Row({
  post,
  res,
  reveal,
  smartThreshold,
  smartModel,
  mark,
  peeked,
  onPeek,
  onRemove,
}: {
  post: FeedPost
  res: RowResult | undefined
  reveal: boolean
  smartThreshold: number | null
  smartModel: string
  mark: Mark | undefined
  peeked: boolean
  onPeek: () => void
  onRemove: () => void
}) {
  const ref = useRef<HTMLLIElement>(null)
  const hidden = !!res?.muted
  // a row removed while hovered gets no mouseleave: end its glance here
  useEffect(() => {
    const el = ref.current
    return () => maskGlanceEnd(el)
  }, [])
  // a hovered row whose status flips (mode switch, re-scan) keeps the hover; the eye colour follows
  useEffect(() => maskGlanceStatus(ref.current, !hidden), [hidden])
  const first = res?.hits[0]
  // caught only by an add-on: the reason names the add-on ("Cast names"), never the word
  const addonOnly = !!first && first.kind === "add-on"
  const listName = addonOnly && first.addon ? ADDON_LABEL[first.addon] : "Word list"
  const anim = mark ? (mark.kind === "changed" ? "row-snap" : hidden ? "row-in row-zap" : "row-in") : ""
  // The row element itself stays mounted (stable key, hover state intact); only the inner layer is
  // re-keyed by the check generation that marked it, which restarts its CSS animation.
  const lastGen = useRef(0)
  if (mark) lastGen.current = mark.gen
  return (
    <li
      ref={ref}
      data-status={res ? (hidden ? "hidden" : "shown") : "checking"}
      // every row, hidden or shown, darkens the mask while the pointer is on it
      onMouseEnter={() => maskGlance(ref.current, !hidden)}
      onMouseLeave={() => maskGlanceEnd(ref.current)}
      // and every click in a row fires the lightning
      onClick={() => maskEvent("surge")}
      // keyboard users get the same glance when focus moves into a row's actions
      onFocus={(e) => e.target.matches(":focus-visible") && maskGlance(ref.current, !hidden)}
      onBlur={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node | null) && !ref.current?.matches(":hover")) maskGlanceEnd(ref.current)
      }}
      className="row group relative"
    >
      <div key={lastGen.current} className={cn("grid grid-cols-[60px_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3.5 sm:grid-cols-[68px_minmax(0,1fr)_auto] sm:px-5", anim)}>
      <div className="pt-px">
        {res ? (
          <span
            key={`${hidden}-${lastGen.current}`}
            className={cn(
              "inline-flex h-[22px] items-center gap-1.5 text-[12px] font-medium",
              mark && "pill-pop",
              hidden ? "text-hidden-foreground" : "text-shown/90",
            )}
          >
            <span className={cn("size-1.5 shrink-0 rounded-full", hidden ? "bg-hidden" : "bg-shown")} aria-hidden="true" />
            {hidden ? "Hidden" : "Shown"}
          </span>
        ) : (
          <Skeleton className="mt-1 h-3.5 w-14 rounded-md" />
        )}
      </div>
      <div className="min-w-0">
        <p
          className={cn(
            "text-[14px] leading-[1.45] [overflow-wrap:anywhere] text-foreground",
            hidden && !peeked && "pointer-events-none select-none",
          )}
          aria-hidden={hidden && !peeked ? true : undefined}
        >
          {hidden && !peeked ? <span className="redact">{post.text}</span> : post.text}
        </p>
        {res && !hidden && smartThreshold !== null && (
          <p className="mt-1.5 sm:hidden">
            <Meter score={res.model === smartModel ? res.score : null} threshold={smartThreshold} />
          </p>
        )}
        {hidden && !peeked && <span className="sr-only">Post text hidden. Use Peek to show it.</span>}
        {res && hidden && (
          <p className="mt-1 flex flex-wrap items-center gap-x-1 text-[12px] leading-4 text-muted-foreground" data-testid="why">
            {hidden && smartThreshold !== null && (
              <span className="text-foreground/85">
                {res.list && res.smart ? `${listName} and smart model` : res.list ? listName : "Smart model"}
              </span>
            )}
            {res.list && addonOnly && (
              <span data-testid="why-addon">
                {smartThreshold === null && <span className="text-foreground/85">{listName}</span>}
                {res.n_hits > 1 && <> · {fmt(res.n_hits - 1)} more</>}
              </span>
            )}
            {res.list && first && first.rank !== null && (
              <span>
                {smartThreshold !== null ? " · word " : "Word "}
                <span className="tnum text-foreground/85">#{fmt(first.rank)}</span> · {KIND[first.kind] ?? "general term"}
                {res.n_hits > 1 && <> · {fmt(res.n_hits - 1)} more</>}
              </span>
            )}
          </p>
        )}
        {res && hidden && smartThreshold !== null && (
          <p className="mt-1.5 sm:hidden">
            <Meter score={res.model === smartModel ? res.score : null} threshold={smartThreshold} />
          </p>
        )}
        {hidden && reveal && res!.hits.some((h) => h.keyword) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {res!.hits.map((h, j) =>
              h.keyword ? (
                <code key={j} className="rounded-md border border-hidden/30 bg-hidden/10 px-1.5 py-0.5 font-mono text-[11px] text-hidden-foreground">
                  {h.keyword}
                </code>
              ) : null,
            )}
          </div>
        )}
      </div>
      <div className="-my-1 flex items-center gap-0.5 text-muted-foreground">
        {/* one meter column for every row: hidden and shown rows line up */}
        {res && smartThreshold !== null && (
          <span className="mr-2 max-sm:hidden">
            <Meter score={res.model === smartModel ? res.score : null} threshold={smartThreshold} />
          </span>
        )}
        {!hidden && smartThreshold !== null && <span className="size-7 max-sm:hidden" aria-hidden="true" />}
        {hidden && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-pressed={peeked}
            aria-label={peeked ? "Hide this post again" : "Peek at this post"}
            title={peeked ? "Hide again" : "Peek"}
            onClick={() => {
              if (!peeked) maskEvent("peek")
              onPeek()
            }}
            className="peek transition-colors"
          >
            {peeked ? <EyeOff /> : <Eye />}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove this post"
          title="Remove"
          onClick={onRemove}
          className="opacity-60 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
        >
          <X />
        </Button>
      </div>
      </div>
    </li>
  )
}

// ------------------------------------------------------------------ feed

export function Feed({
  posts,
  results,
  marks,
  reveal,
  smartThreshold,
  smartModel,
  filterMode,
  error,
  modelFailed,
  onRetryModel,
  checking,
  desktop,
  onRemove,
  onClear,
  onSamples,
}: {
  posts: FeedPost[]
  results: Map<number, RowResult>
  marks: Map<number, Mark>
  reveal: boolean
  smartThreshold: number | null
  smartModel: string
  filterMode: string
  error: FeedError | null
  modelFailed: boolean
  onRetryModel: () => void
  checking: string | null
  desktop: boolean
  onRemove: (id: number) => void
  onClear: () => void
  onSamples: () => void
}) {
  const [filter, setFilter] = useState("all")
  const [peeked, setPeeked] = useState<Set<number>>(new Set())
  const total = posts.length
  const nHidden = posts.filter((p) => results.get(p.id)?.muted).length
  const nShown = posts.filter((p) => results.get(p.id) && !results.get(p.id)!.muted).length
  const pct = total ? Math.round((100 * nHidden) / total) : 0
  const nList = posts.filter((p) => results.get(p.id)?.list).length
  const nSmart = posts.filter((p) => results.get(p.id)?.smart).length
  const visible = posts.filter((p) => {
    const r = results.get(p.id)
    return filter === "all" || (filter === "hidden" ? r?.muted : r && !r.muted)
  })

  const summary = (
    <div className="@container flex flex-col gap-2.5 px-4 pt-3.5 pb-3">
      <div className="flex items-end gap-2.5">
        <span className="font-display tnum text-[46px] font-semibold leading-[0.8] tracking-[0.01em] text-gold" data-testid="hidden-count">
          {fmt(nHidden)}
        </span>
        <span className="pb-px text-[14px] text-foreground">
          of {fmt(total)} hidden
          {checking && <span className="ml-2 text-[12px] text-muted-foreground">{checking}</span>}
        </span>
        {filterMode === "both" && smartThreshold !== null && !checking && (
          <span className="pb-px text-[12px] text-muted-foreground" data-testid="caught">
            <span className="@max-sm:hidden">Word list </span>
            <span className="@sm:hidden">List </span>
            <span className="tnum text-foreground/85">{fmt(nList)}</span>
            {" · "}
            <span className="@max-sm:hidden">Smart model </span>
            <span className="@sm:hidden">Smart </span>
            <span className="tnum text-foreground/85">{fmt(nSmart)}</span>
          </span>
        )}
        <span className="font-display tnum ml-auto pb-px text-[15px] font-medium tracking-[0.04em] text-muted-foreground">{pct}%</span>
      </div>
      <div className="flex h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div key={`e${nHidden}-${total}`} className={cn("h-full bg-hidden transition-[width] duration-200 ease-out", nHidden > 0 && "energy")} style={{ width: `${total ? (100 * nHidden) / total : 0}%` }} />
        <div className="h-full bg-shown/45 transition-[width] duration-200 ease-out" style={{ width: `${total ? (100 * nShown) / total : 0}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 @sm:gap-x-2">
        <ToggleGroup type="single" size="sm" value={filter} onValueChange={(v) => v && setFilter(v)} aria-label="Filter posts" className="gap-0.5">
          {(
            [
              ["all", "All", total],
              ["hidden", "Hidden", nHidden],
              ["shown", "Shown", nShown],
            ] as const
          ).map(([v, label, n]) => (
            <ToggleGroupItem
              key={v}
              value={v}
              className="h-7 gap-1 rounded-md px-1.5 text-[12px] text-muted-foreground hover:text-foreground data-[state=on]:bg-muted data-[state=on]:text-foreground @sm:gap-1.5 @sm:px-2 @md:px-2.5"
            >
              {label}
              <span className="tnum opacity-70">{fmt(n)}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button id="samples" variant="ghost" size="sm" className="ml-auto h-7 px-1.5 text-[12px] text-muted-foreground hover:text-foreground @sm:px-2" onClick={onSamples}>
          <span className="@md:hidden">Samples</span>
          <span className="@max-md:hidden">Add samples</span>
        </Button>
        <Button id="clear" variant="ghost" size="sm" className="-mr-1 h-7 px-1.5 text-[12px] text-muted-foreground hover:text-foreground @sm:px-2" onClick={onClear}>
          Clear
        </Button>
      </div>
    </div>
  )

  const list = (
    <ul className="flex flex-col" aria-label="Posts">
      {visible.map((p) => {
        const m = marks.get(p.id)
        return (
          <Row
            key={p.id}
            post={p}
            res={results.get(p.id)}
            reveal={reveal}
            smartThreshold={smartThreshold}
            smartModel={smartModel}
            mark={m}
            peeked={peeked.has(p.id)}
            onPeek={() =>
              setPeeked((s) => {
                const n = new Set(s)
                if (n.has(p.id)) n.delete(p.id)
                else n.add(p.id)
                return n
              })
            }
            onRemove={() => onRemove(p.id)}
          />
        )
      })}
      {!visible.length && total > 0 && (
        <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
          {filter === "hidden" ? "No post is hidden." : "No post is shown."}
        </li>
      )}
    </ul>
  )

  if (!total) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10">
        {error ? (
          <ErrorBox error={error} />
        ) : (
          <div className="flex max-w-[360px] flex-col gap-5" data-testid="empty">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-[22px] font-semibold uppercase tracking-[0.1em]">Would it be hidden?</h2>
              <p className="text-[13px] leading-5 text-muted-foreground">Write a post above and press Enter. Posts the filter would hide are blacked out, and Doom notices.</p>
            </div>
            <Button id="samples" variant="outline" className="h-8 w-fit px-3 text-[13px]" onClick={onSamples}>
              Try sample posts
            </Button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border">{summary}</div>
      {modelFailed && (
        <div className="flex items-center gap-2 border-b border-border bg-hidden/[0.06] px-4 py-2 text-[12.5px] text-hidden-foreground" role="status" data-testid="model-failed">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">The smart model could not load, so the word list is filtering.</span>
          <Button variant="ghost" size="sm" className="-my-1 h-7 px-2 text-[12px] text-foreground hover:bg-foreground/[0.06]" onClick={onRetryModel}>
            Try again
          </Button>
        </div>
      )}
      {error && (
        <div className="px-4 pt-3">
          <ErrorBox error={error} />
        </div>
      )}
      {desktop ? <ScrollArea className="min-h-0 flex-1">{list}</ScrollArea> : list}
    </div>
  )
}

function ErrorBox({ error }: { error: FeedError }) {
  return (
    <Alert variant="destructive" className="border-hidden/40 bg-hidden/10" role="alert">
      <AlertCircle />
      <AlertTitle>{error.title}</AlertTitle>
      <AlertDescription className="text-[13px]">
        <p>{error.message}</p>
        {error.retry && (
          <Button variant="outline" size="sm" className="mt-3 gap-1.5" onClick={error.retry}>
            <RotateCw />
            Try again
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
