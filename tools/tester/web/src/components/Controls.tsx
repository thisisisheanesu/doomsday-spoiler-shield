import { Check, SlidersHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { EXACT_SIZES, fmt, MINIMAL, SIZES, SOURCES, STRENGTHS, type Addons, type Profiles } from "@/lib/engine"
import { downloadBytes, FILTERS, isReady, mb, MODELS, SENSITIVITY, type FilterMode, type LoadState, type Sensitivity, type SmartKey } from "@/lib/clf/client"
import { cn } from "@/lib/utils"

export type Settings = {
  source: string
  preset: string
  size: number
  reveal: boolean
  filter: FilterMode
  model: SmartKey
  sensitivity: Sensitivity
  /** add-ons: cast surnames, also the names that are everyday words, generic spoiler vocabulary */
  cast: boolean
  castEveryday: boolean
  vocab: boolean
}

// A few words at most: loading shows progress, a failure says what happens instead.
function smartHelp(model: SmartKey, st: LoadState | null) {
  if (st && st.key === model && st.phase === "loading")
    return { text: st.loaded < st.total ? `Loading, ${mb(st.loaded)} of ${mb(st.total)} MB` : "Starting the model…", tone: "text-gold" }
  if (st && st.key === model && st.phase === "error") return { text: "Could not load. Using the word list.", tone: "text-hidden-foreground", failed: true }
  if (!isReady(model) && !(st && st.key === model)) return { text: `Experimental. Downloads ${mb(downloadBytes(model))} MB once.`, tone: "" }
  return { text: "Experimental. Runs on this device.", tone: "" }
}

const segTrack = "w-full rounded-[10px] bg-muted p-0.5 ring-1 ring-inset ring-border"
const segItem =
  "h-8 flex-1 rounded-[8px] px-2 text-[13px] text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-[inset_0_1px_0_oklch(1_0_0/12%),0_1px_2px_oklch(0_0_0/40%)] focus-visible:ring-2 focus-visible:ring-ring"

function Field({ label, htmlFor, aside, children }: { label: string; htmlFor?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={htmlFor} className="caps text-muted-foreground">
          {label}
        </Label>
        {aside}
      </div>
      {children}
    </div>
  )
}

export function Controls({
  settings,
  set,
  profiles,
  addons,
  advancedOpen,
  setAdvancedOpen,
  smartState,
  onRetryModel,
}: {
  settings: Settings
  set: (s: Partial<Settings>) => void
  profiles: Profiles
  addons: Addons
  advancedOpen: boolean
  setAdvancedOpen: (o: boolean) => void
  smartState: LoadState | null
  onRetryModel: () => void
}) {
  const { preset, size, source, reveal, filter, model, sensitivity, cast, castEveryday, vocab } = settings
  // add-ons offered for this list source (none when their files are missing: no Extras at all)
  const av = addons[source] || {}
  const hasCast = !!(av.cast || av.cast_aggressive)
  const hasEveryday = !!av.cast_aggressive
  const hasVocab = !!av.generic
  const castN = (castEveryday && av.cast_aggressive) || av.cast || av.cast_aggressive || 0
  const help = smartHelp(model, smartState)
  const loadingPct = smartState && smartState.key === model && smartState.phase === "loading" && smartState.total
    ? Math.round((100 * smartState.loaded) / smartState.total)
    : null
  const strength = STRENGTHS.find((s) => s.value === preset)
  const sizeMain = SIZES.find((s) => s.value === size)
  const sources = Object.keys(SOURCES).filter((k) => !Object.keys(profiles).length || profiles[k])
  const custom: string[] = []
  if (source !== "official") custom.push(SOURCES[source]?.label ?? source)
  if (preset === MINIMAL.value) custom.push("Minimal")
  if (!sizeMain) custom.push(`${fmt(size)} words`)
  if (reveal) custom.push("Words shown")
  if (filter !== "smart" && hasEveryday && castEveryday) custom.push("Everyday names")
  if (filter !== "smart" && hasVocab && vocab) custom.push("Spoiler vocabulary")

  return (
    // the popover is anchored to the whole settings column, so it opens beside it, never over it
    <Popover open={advancedOpen} onOpenChange={setAdvancedOpen}>
    <PopoverAnchor asChild>
    <section aria-label="Settings" className="flex flex-col gap-5">
      <Field label="Filter with">
        <ToggleGroup
          type="single"
          spacing={0}
          value={filter}
          onValueChange={(v) => v && set({ filter: v as FilterMode })}
          className={segTrack}
          aria-label="Filter with"
        >
          {FILTERS.map((f) => (
            <ToggleGroupItem key={f.value} value={f.value} className={segItem}>
              {f.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-[12px] leading-4 text-muted-foreground" data-testid="filter-help">
          {FILTERS.find((f) => f.value === filter)?.help}
        </p>
      </Field>

      {filter !== "smart" && (
      <>
      <Field
        label="Strength"
        aside={
          preset === MINIMAL.value ? <span className="text-[12px] text-gold">Minimal, set in Advanced</span> : null
        }
      >
        <ToggleGroup
          type="single"
          spacing={0}
          value={strength ? preset : ""}
          onValueChange={(v) => v && set({ preset: v })}
          className={segTrack}
          aria-label="Strength"
        >
          {STRENGTHS.map((s) => (
            <ToggleGroupItem key={s.value} value={s.value} className={segItem} title={s.help}>
              {s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>

      <Field label="List size" aside={!sizeMain ? <span className="text-[12px] text-gold">{fmt(size)}, set in Advanced</span> : null}>
        <ToggleGroup
          type="single"
          spacing={0}
          value={sizeMain ? String(size) : ""}
          onValueChange={(v) => v && set({ size: Number(v) })}
          className={segTrack}
          aria-label="List size"
        >
          {SIZES.map((s) => (
            <ToggleGroupItem key={s.value} value={String(s.value)} className={cn(segItem, "tnum")} title="Words muted, from the top of the ranked list">
              {s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>

      {(hasCast || (hasVocab && vocab)) && (
        <div className="-mt-1 flex items-center gap-3" data-testid="extras">
          <span className="caps w-[52px] shrink-0 text-muted-foreground" id="extras-label">
            Extras
          </span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" role="group" aria-labelledby="extras-label">
            {hasCast && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Toggle
                    size="sm"
                    variant="outline"
                    pressed={cast}
                    onPressedChange={(on) => set({ cast: on })}
                    data-testid="chip-cast"
                    className="h-7 gap-1 rounded-full border-input px-3 text-[12.5px] font-normal text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:bg-primary/25 aria-pressed:pl-2 aria-pressed:text-foreground aria-pressed:hover:bg-primary/35"
                  >
                    {cast && <Check className="size-3.5 text-shown" aria-hidden="true" />}
                    Cast names
                  </Toggle>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-64">
                  Also hides the surnames of the main cast. <span className="tnum">{fmt(castN)}</span> extra words.
                </TooltipContent>
              </Tooltip>
            )}
            {hasVocab && vocab && <span className="text-[12px] text-gold">+ vocabulary</span>}
          </div>
        </div>
      )}

      </>
      )}

      {filter !== "list" && (
      <>
      <Field label="Model">
        <ToggleGroup
          type="single"
          spacing={0}
          value={model}
          onValueChange={(v) => v && set({ model: v as SmartKey })}
          className={segTrack}
          aria-label="Model"
        >
          {(["lite", "standard"] as const).map((k) => (
            <ToggleGroupItem key={k} value={k} className={segItem} title={k === "lite" ? "Distilled 5M model: fast" : "MiniLM-L6: more accurate"}>
              {MODELS[k].label} <span className="tnum opacity-70">{mb(MODELS[k].model_bytes).replace(/\.\d$/, "")} MB</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {loadingPct !== null && (
          <div className="h-0.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Loading the model" aria-valuenow={loadingPct}>
            <div className="h-full bg-gold/70 transition-[width] duration-200" style={{ width: `${loadingPct}%` }} />
          </div>
        )}
        <p className={cn("text-[12px] leading-4 text-muted-foreground", help.tone)} aria-live="polite" data-testid="smart-help" data-phase={smartState && smartState.key === model ? smartState.phase : "idle"}>
          {help.text}
          {help.failed && (
            <button type="button" onClick={onRetryModel} className="ml-1.5 rounded-sm text-foreground underline decoration-border underline-offset-2 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring">
              Try again
            </button>
          )}
        </p>
      </Field>

      <Field label="Sensitivity">
        <ToggleGroup
          type="single"
          spacing={0}
          value={sensitivity}
          onValueChange={(v) => v && set({ sensitivity: v as Sensitivity })}
          className={segTrack}
          aria-label="Sensitivity"
        >
          {SENSITIVITY.map((x) => (
            <ToggleGroupItem key={x.value} value={x.value} className={segItem} title={x.help}>
              {x.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      </>
      )}

      <div className="flex items-center gap-2">
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              data-testid="advanced-trigger"
              aria-label={custom.length ? `More settings (changed: ${custom.join(", ")})` : "More settings"}
              title={custom.length ? `Changed: ${custom.join(", ")}` : undefined}
              className="-ml-2 h-7 gap-1.5 px-2 text-[12.5px] font-normal text-muted-foreground hover:text-foreground aria-expanded:text-foreground"
            >
              <SlidersHorizontal />
              More settings
              {custom.length > 0 && <span className="size-1.5 rounded-full bg-gold" aria-hidden="true" />}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" side={matchMedia("(min-width: 1024px)").matches ? "right" : "bottom"} sideOffset={matchMedia("(min-width: 1024px)").matches ? 20 : 8} collisionPadding={12} className="max-h-[calc(100dvh-24px)] w-[340px] overflow-y-auto p-0" data-testid="advanced">
            <div className="flex flex-col gap-4 p-4">
              <div className="flex flex-col gap-2.5">
                <p className="caps text-muted-foreground">List source</p>
                <RadioGroup value={source} onValueChange={(v) => set({ source: v })} className="gap-2">
                  {sources.map((k) => (
                    <label
                      key={k}
                      htmlFor={`src-${k}`}
                      className="flex cursor-pointer gap-3 rounded-[10px] border border-border p-2.5 hover:bg-muted/60 has-[[data-state=checked]]:border-primary/60 has-[[data-state=checked]]:bg-primary/10"
                    >
                      <RadioGroupItem id={`src-${k}`} value={k} className="mt-0.5" />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-[13px] font-medium text-foreground">{SOURCES[k].label}</span>
                        <span className="text-[12px] leading-4 text-muted-foreground">{SOURCES[k].help}</span>
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              </div>
              <Separator />
              <div className="flex items-start justify-between gap-4">
                <Label htmlFor="minimal" className="flex flex-col items-start gap-0.5">
                  <span className="text-[13px] font-medium">Minimal strength</span>
                  <span className="text-[12px] font-normal leading-4 text-muted-foreground">{MINIMAL.help}</span>
                </Label>
                <Switch
                  id="minimal"
                  checked={preset === MINIMAL.value}
                  onCheckedChange={(on) => set({ preset: on ? MINIMAL.value : "balanced" })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-[13px] font-medium">Exact list size</p>
                <ToggleGroup
                  type="single"
                  spacing={0}
                  value={EXACT_SIZES.includes(size as never) ? String(size) : ""}
                  onValueChange={(v) => set({ size: v ? Number(v) : 200 })}
                  className={segTrack}
                  aria-label="Exact list size"
                >
                  {EXACT_SIZES.map((n) => (
                    <ToggleGroupItem key={n} value={String(n)} className={cn(segItem, "tnum")}>
                      {fmt(n)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              {filter !== "smart" && (hasEveryday || hasVocab) && (
                <>
                  <Separator />
                  <div className="flex flex-col gap-3">
                    <p className="caps text-muted-foreground">Extras</p>
                    {hasEveryday && (
                      <div className="flex items-start justify-between gap-4">
                        <Label htmlFor="cast-everyday" className="flex flex-col items-start gap-0.5">
                          <span className="text-[13px] font-medium leading-[1.35]">Include names that are everyday words (hides more unrelated posts)</span>
                          <span className="text-[12px] font-normal leading-4 text-muted-foreground">
                            {cast ? <>Adds <span className="tnum">{fmt((av.cast_aggressive || 0) - (av.cast || 0))}</span> words to Cast names.</> : "Turn on Cast names first."}
                          </span>
                        </Label>
                        <Switch id="cast-everyday" checked={castEveryday} disabled={!cast} onCheckedChange={(on) => set({ castEveryday: on })} />
                      </div>
                    )}
                    {hasVocab && (
                      <div className="flex items-start justify-between gap-4">
                        <Label htmlFor="vocab" className="flex flex-col items-start gap-0.5">
                          <span className="text-[13px] font-medium">Common spoiler vocabulary</span>
                          <span className="text-[12px] font-normal leading-4 text-muted-foreground">
                            Words that show up around spoilers for any film. <span className="tnum">{fmt(av.generic || 0)}</span> words.
                          </span>
                        </Label>
                        <Switch id="vocab" checked={vocab} onCheckedChange={(on) => set({ vocab: on })} />
                      </div>
                    )}
                  </div>
                </>
              )}
              <Separator />
              <p className="text-[12px] leading-4 text-muted-foreground">
                Smart model: experimental. It learned from labels written by an AI system that no person has checked. Careful hides about 1 in 100 ordinary posts by mistake, Balanced about 1 in 20.
              </p>
              <Separator />
              <div className="flex items-start justify-between gap-4">
                <Label htmlFor="reveal" className="flex flex-col items-start gap-0.5">
                  <span className="text-[13px] font-medium">Show matched words</span>
                  <span className="text-[12px] font-normal leading-4 text-hidden-foreground">
                    Reveals film-specific terms. Leave off if you are avoiding spoilers.
                  </span>
                </Label>
                <Switch id="reveal" checked={reveal} onCheckedChange={(on) => set({ reveal: on })} />
              </div>
              <p className="text-[11.5px] leading-4 text-muted-foreground/80">
                Works wherever a platform lets you mute words. Matching here is whole-word, as X documents it; other platforms may differ. Runs on this device.
              </p>
            </div>
          </PopoverContent>
      </div>
    </section>
    </PopoverAnchor>
    </Popover>
  )
}
