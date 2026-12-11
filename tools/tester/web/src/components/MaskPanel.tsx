import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { maskBus, maskEvent } from "@/lib/maskBus"

const MaskScene = lazy(() => import("./MaskScene"))
const params = new URLSearchParams(location.search)

function webglOK() {
  try {
    const c = document.createElement("canvas")
    return !!(c.getContext("webgl2") || c.getContext("webgl"))
  } catch {
    return false
  }
}

class Fallback extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onError()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

export const CREDIT = {
  title: "Doctor Doom's Mask",
  author: "Nicolas_Laube",
  url: "https://sketchfab.com/3d-models/doctor-dooms-mask-8db5464072f341a994ad1c729d9080f7",
  authorUrl: "https://sketchfab.com/Nicolas_Laube",
  licence: "CC BY 4.0",
  licenceUrl: "http://creativecommons.org/licenses/by/4.0/",
}

const link = "underline decoration-border underline-offset-2 hover:text-foreground"

export function Credit() {
  return (
    <span>
      Mask model:{" "}
      <a className={link} href={CREDIT.url} target="_blank" rel="noreferrer">
        {CREDIT.title}
      </a>{" "}
      by{" "}
      <a className={link} href={CREDIT.authorUrl} target="_blank" rel="noreferrer">
        {CREDIT.author}
      </a>
      ,{" "}
      <a className={link} href={CREDIT.licenceUrl} target="_blank" rel="noreferrer">
        {CREDIT.licence}
      </a>
      , recoloured and compressed.
    </span>
  )
}

export function MaskPanel({ className, compact = false }: { className?: string; compact?: boolean }) {
  // every click provokes him; a click during a surge restarts it
  const surge = () => maskEvent("surge")
  const box = useRef<HTMLDivElement>(null)
  const [use3d] = useState(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    return !reduced && !params.has("nogl") && webglOK()
  })
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(true)
  const [pageShown, setPageShown] = useState(!document.hidden)
  const onReady = useCallback(() => {
    // give the first lit frames a moment before revealing the canvas over the poster
    setTimeout(() => setReady(true), 120)
  }, [])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.01 })
    io.observe(el)
    const vis = () => setPageShown(!document.hidden)
    document.addEventListener("visibilitychange", vis)
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height * 0.35
      maskBus.pointer.x = Math.max(-1.6, Math.min(1.6, (e.clientX - cx) / (window.innerWidth / 2)))
      maskBus.pointer.y = Math.max(-1, Math.min(1, (e.clientY - cy) / (window.innerHeight / 2)))
      maskBus.pointer.at = performance.now()
    }
    window.addEventListener("pointermove", move, { passive: true })
    return () => {
      io.disconnect()
      document.removeEventListener("visibilitychange", vis)
      window.removeEventListener("pointermove", move)
    }
  }, [])

  const show3d = use3d && !failed
  return (
    <div
      ref={box}
      className={cn("relative isolate overflow-hidden bg-[oklch(0.12_0.01_165)]", className)}
      data-mask-state={show3d ? (ready ? "live" : "loading") : "poster"}
    >
      <div className="mask-backdrop engraved absolute inset-0 -z-10" aria-hidden="true" />
      <div
        className="mask-backdrop absolute inset-0 -z-10 bg-[radial-gradient(ellipse_70%_55%_at_50%_38%,oklch(0.30_0.05_158/0.45),transparent_70%)]"
        aria-hidden="true"
      />
      <img
        src="poster.jpg"
        alt="An iron mask under a deep green hood, lit from the side."
        className={cn(
          "absolute inset-0 size-full object-cover transition-opacity duration-700",
          compact ? "object-[50%_42%]" : "object-[50%_30%]",
          show3d ? (ready ? "opacity-0" : "opacity-40") : "opacity-100",
        )}
        draggable={false}
      />
      {show3d && (
        <Fallback onError={() => setFailed(true)}>
          <Suspense fallback={null}>
            <div className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")}>
              <MaskScene active={visible && pageShown} onReady={onReady} />
            </div>
          </Suspense>
        </Fallback>
      )}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[oklch(0.12_0.01_165)] to-transparent"
        aria-hidden="true"
      />
      {show3d && (
        <button
          type="button"
          onClick={surge}
          className="absolute inset-x-[18%] top-[22%] bottom-[30%] cursor-pointer rounded-[40%] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Provoke the mask"
          title="Provoke"
        />
      )}
      {!compact && (
        <p className="absolute inset-x-0 bottom-0 px-6 pb-3.5 text-center text-[10.5px] leading-4 text-muted-foreground/80">
          <Credit />
        </p>
      )}
    </div>
  )
}
