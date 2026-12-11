import { Cpu, Server } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Mode } from "@/lib/engine"

export function Mark({ className }: { className?: string }) {
  // A small heraldic shield with a visor slit: an original mark, not a franchise emblem.
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none">
      <path
        d="M16 2.5 27 6.2v8.6c0 7-4.6 12.3-11 14.7C9.6 27.1 5 21.8 5 14.8V6.2L16 2.5Z"
        stroke="var(--gold)"
        strokeWidth="1.4"
        fill="oklch(0.47 0.105 158 / 0.35)"
      />
      <path d="M9.5 13.2h13" stroke="var(--gold)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M16 7v18.5" stroke="var(--gold)" strokeOpacity=".45" strokeWidth="1" />
      <path d="M11.5 18.5h9" stroke="var(--gold)" strokeOpacity=".45" strokeWidth="1" strokeLinecap="round" />
    </svg>
  )
}

const RELEASE = new Date(2026, 11, 18)

function Countdown() {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((RELEASE.getTime() - today.getTime()) / 86400000)
  return (
    <span
      className="inline-flex h-7 items-center gap-2 rounded-md border border-border px-2.5 text-[12px] text-muted-foreground"
      title="Avengers: Doomsday, in cinemas 18 December 2026"
    >
      <span className="text-foreground max-sm:hidden">Avengers: Doomsday</span>
      <span className="h-3 w-px bg-border max-sm:hidden" aria-hidden="true" />
      {days > 0 ? (
        <span>
          <span className="font-display tnum text-[15px] font-semibold text-gold">{days}</span> {days === 1 ? "day" : "days"} to go
        </span>
      ) : days === 0 ? (
        <span className="text-gold">Out today</span>
      ) : (
        <span>Out now</span>
      )}
    </span>
  )
}

export function Header({ mode }: { mode: Mode | null | undefined }) {
  return (
    <header className="relative flex h-14 shrink-0 items-center gap-3 px-4 lg:px-5">
      <Mark className="size-7 shrink-0" />
      <div className="flex min-w-0 items-baseline gap-4">
        <h1 className="font-display text-[21px] font-semibold uppercase leading-none tracking-[0.14em] text-foreground">
          Spoiler Shield
        </h1>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <Countdown />
        {mode && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                tabIndex={0}
                className="h-7 cursor-default gap-1.5 rounded-md px-2.5 font-normal text-muted-foreground"
              >
                {mode === "server" ? <Server /> : <Cpu />}
                <span className="max-sm:sr-only">{mode === "server" ? "Local server" : "In browser"}</span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-64">
              {mode === "server"
                ? "Matching runs in the tester's server on this machine."
                : "Matching runs in this browser tab. The lists are files next to this page."}{" "}
              Nothing you paste leaves this device.
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="gilt-rule absolute inset-x-0 bottom-0 opacity-60" aria-hidden="true" />
    </header>
  )
}
