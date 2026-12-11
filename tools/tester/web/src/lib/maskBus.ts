// A tiny shared state the page writes and the 3D scene reads every frame (no React re-renders).

export type MaskEventType =
  | "hidden" // a newly added post was hidden
  | "shown" // a newly added post was shown
  | "recheck" // a control changed and statuses moved; data = change in hidden count
  | "peek" // the user peeked at a hidden post
  | "allHidden" // every post in the feed is hidden
  | "noneHidden" // no post in the feed is hidden
  | "surge" // the user clicked the mask

export type MaskEvent = { type: MaskEventType; at: number; data: number }

export const maskBus = {
  /** preset value: cautious | balanced | maximum_protection | minimal_collateral */
  strength: "balanced",
  /** share of posts hidden in the current feed, 0..1 */
  share: 0,
  /** performance.now() until which the user counts as typing */
  typingUntil: 0,
  /** where the composer sits relative to the mask panel, in -1.5..1.5 panel units */
  lookAt: { x: -1, y: 0.2 },
  /** pointer position relative to the mask panel centre */
  pointer: { x: 0, y: 0, at: 0 },
  /** a glance at something on the page (a hovered post): held while active, restarted on each enter;
   * shown = the hovered post is shown (green eyes) rather than hidden (red eyes), and follows the row's status */
  glance: { x: 0, y: 0, since: 0, active: false, shown: false },
  events: [] as MaskEvent[],
  /** reactions the scene actually played, counted for the automated reaction check */
  played: { glance: 0, peek: 0, surge: 0, hidden: 0 } as Record<string, number>,
  /** ?probe only: the scene's pose and light levels, written every frame */
  probe: null as null | Record<string, unknown>,
}

if (new URLSearchParams(location.search).has("probe")) (window as unknown as { __maskBus: typeof maskBus }).__maskBus = maskBus

export function maskEvent(type: MaskEventType, data = 0) {
  maskBus.events.push({ type, at: performance.now(), data })
  if (maskBus.events.length > 16) maskBus.events.shift()
}

function relToPanel(r: DOMRect) {
  const panel = document.querySelector("[data-mask-state]")?.getBoundingClientRect()
  if (!panel) return null
  // aim at the start of the element (where its text begins), not its centre
  const x = (r.left + Math.min(r.width / 2, 160) - (panel.left + panel.width / 2)) / Math.max(200, panel.width / 2)
  const y = (r.top + r.height / 2 - (panel.top + panel.height * 0.35)) / Math.max(200, panel.height / 2)
  return { x: Math.max(-1.5, Math.min(1.5, x)), y: Math.max(-1, Math.min(1, y)) }
}

export function maskTyping(el?: Element | null) {
  maskBus.typingUntil = performance.now() + 1400
  const p = el ? relToPanel(el.getBoundingClientRect()) : null
  if (p) maskBus.lookAt = p
}

let glanceOwner: Element | null = null

export function maskGlance(el: Element | null, shown = false) {
  const p = el ? relToPanel(el.getBoundingClientRect()) : null
  if (!p) return
  glanceOwner = el
  maskBus.glance = { ...p, since: performance.now(), active: true, shown }
  // the panel mirrors it as an attribute, so the static poster (no WebGL, reduced motion) dims too
  document.querySelector("[data-mask-state]")?.setAttribute("data-glance", "")
}

/** The hovered row's status changed (a mode switch, a re-scan): the eyes follow, the hover goes on. */
export function maskGlanceStatus(el: Element | null, shown: boolean) {
  if (el && el === glanceOwner) maskBus.glance.shown = shown
}

/** End the glance; with an element, only if that element started it (a row unmounting, flipping or being removed). */
export function maskGlanceEnd(el?: Element | null) {
  if (el && el !== glanceOwner) return
  glanceOwner = null
  maskBus.glance.active = false
  document.querySelector("[data-mask-state]")?.removeAttribute("data-glance")
}
