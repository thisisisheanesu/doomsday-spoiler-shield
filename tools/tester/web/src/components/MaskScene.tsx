// The 3D mask: a CC BY model (see ASSETS.md) lit by a CC0 studio HDRI, a warm key and a cool
// green rim. He reacts to the page through maskBus: posts being hidden or shown, peeks, hovers,
// typing, the strength setting and clicks. Loaded lazily; the poster covers it until it is ready.
//
// Debug: ?fx=hidden|surge|allhidden|nonehidden|peek|arc|glance fires that reaction once the intro is
// over; with ?still it is frozen near its peak (?fxage=seconds) so it can be captured.

import { Suspense, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { ContactShadows, Environment, useGLTF } from "@react-three/drei"
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing"
import { ToneMappingMode } from "postprocessing"
import * as THREE from "three"
import { maskBus, maskEvent, type MaskEventType } from "@/lib/maskBus"

const MODEL = "models/mask.glb"
const HDRI = "env/studio.hdr"

const params = new URLSearchParams(location.search)
const STILL = params.has("still")
const FX = params.get("fx")
const FX_AGE = Number(params.get("fxage") || 0.22)
const FREEZE = STILL && !!FX
const PROBE = params.has("probe")

const EYE_REST = new THREE.Color(0.3, 1.0, 0.5)
const EYE_RED = new THREE.Color(1.0, 0.1, 0.08)
// the UI's "Shown" green: same hue and lightness as the token (oklch 0.800 0.080 158) at chroma 0.17, so it
// stays green through bloom and tone mapping (the token's own pale mint washes out to grey-white), in linear
// RGB scaled to full brightness so it blooms like the red
const EYE_SHOWN = new THREE.Color(0.07, 1.0, 0.4)
const tmpA = new THREE.Color()
const tmpB = new THREE.Color()
const ARC_COLOR = new THREE.Color(0.55, 1.0, 0.7)
// Eye openings in model space (metres, model faces +Z), measured against the mask mesh.
const EYES: [number, number, number][] = [
  [-0.041, -0.104, 0.12],
  [0.041, -0.104, 0.12],
]
// Points just in front of the mask surface that face arcs jump between.
const ANCHORS: [number, number, number][] = [
  [-0.098, -0.07, 0.1], [0.098, -0.07, 0.1],
  [-0.055, -0.06, 0.155], [0.055, -0.06, 0.155],
  [-0.085, -0.16, 0.13], [0.085, -0.16, 0.13],
  [-0.04, -0.225, 0.15], [0.04, -0.225, 0.15],
  [0, -0.035, 0.16], [0, -0.265, 0.13],
]

const DEMEANOUR: Record<string, { eye: number; rim: number; arcs: boolean }> = {
  minimal_collateral: { eye: 0.55, rim: 0.7, arcs: false },
  cautious: { eye: 0.7, rim: 0.8, arcs: false },
  balanced: { eye: 1, rim: 1, arcs: false },
  maximum_protection: { eye: 1.5, rim: 1.4, arcs: true },
}

const damp = THREE.MathUtils.damp
const clamp = THREE.MathUtils.clamp
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** 0 before, a quick rise, then an exponential fall over `fall` seconds */
const envelope = (age: number, rise: number, fall: number) =>
  age < 0 ? 0 : age < rise ? age / rise : Math.exp(-(age - rise) / fall)
let seed = 7
const rand = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

function glowTexture() {
  const c = document.createElement("canvas")
  c.width = c.height = 64
  const g = c.getContext("2d")!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, "rgba(255,255,255,1)")
  grad.addColorStop(0.25, "rgba(255,255,255,0.45)")
  grad.addColorStop(1, "rgba(255,255,255,0)")
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ------------------------------------------------------------------ arcs of green energy

type Arc = { line: THREE.Line; born: number; life: number; a: THREE.Vector3; b: THREE.Vector3; lift: number; next: number }
const ARC_POINTS = 22

function makeArc() {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3))
  const mat = new THREE.LineBasicMaterial({
    color: ARC_COLOR.clone(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  })
  const line = new THREE.Line(geo, mat)
  line.visible = false
  line.frustumCulled = false
  return { line, born: -1e9, life: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), lift: 0.03, next: 0 } as Arc
}

function shapeArc(arc: Arc, amp: number) {
  const pos = arc.line.geometry.getAttribute("position") as THREE.BufferAttribute
  const mid = arc.a.clone().add(arc.b).multiplyScalar(0.5)
  mid.z += arc.lift
  const dir = arc.b.clone().sub(arc.a)
  const len = dir.length()
  const side = new THREE.Vector3(-dir.y, dir.x, 0).normalize()
  const p = new THREE.Vector3()
  for (let i = 0; i < ARC_POINTS; i++) {
    const t = i / (ARC_POINTS - 1)
    // quadratic curve a -> mid -> b, jittered most in the middle
    p.copy(arc.a).multiplyScalar((1 - t) * (1 - t))
      .addScaledVector(mid, 2 * t * (1 - t))
      .addScaledVector(arc.b, t * t)
    const j = Math.sin(Math.PI * t) * amp * len
    p.addScaledVector(side, (rand() - 0.5) * j)
    p.z += (rand() - 0.5) * j * 0.6
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  pos.needsUpdate = true
}

// ------------------------------------------------------------------ mist and a light shaft behind him

const mistShader = {
  uniforms: { uTime: { value: 0 }, uLevel: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    varying vec2 vUv; uniform float uTime; uniform float uLevel;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 uv = vUv;
      // a soft shaft falling from the upper right, slightly swaying
      float x = uv.x - 0.62 - (1.0 - uv.y) * 0.18 + sin(uTime * 0.15) * 0.01;
      float shaft = exp(-x * x * 70.0) * smoothstep(0.1, 0.95, uv.y) * 0.3;
      // low mist drifting sideways
      float m = n(uv * vec2(3.0, 6.0) + vec2(uTime * 0.03, 0.0)) * 0.6 + n(uv * vec2(7.0, 12.0) - vec2(uTime * 0.05, 0.0)) * 0.4;
      float mist = m * smoothstep(0.55, 0.0, uv.y) * 0.5;
      float edge = smoothstep(0.0, 0.15, uv.x) * smoothstep(1.0, 0.85, uv.x);
      vec3 col = vec3(0.30, 0.55, 0.40) * shaft + vec3(0.22, 0.34, 0.28) * mist;
      gl_FragColor = vec4(col * uLevel * edge, 1.0);
    }`,
}

// ------------------------------------------------------------------ the mask and his behaviour

function Mask({ onReady, soft }: { onReady: () => void; soft: boolean }) {
  const { scene } = useGLTF(MODEL, false, true)
  const root = useRef<THREE.Group>(null)
  const turn = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const world = useRef<THREE.Group>(null)
  const eyeRefs = useRef<(THREE.Group | null)[]>([])
  const glow = useMemo(glowTexture, [])
  const eyeMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: glow, color: EYE_REST.clone(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }),
    [glow],
  )
  const haloMat = useMemo(
    () => new THREE.SpriteMaterial({ map: glow, color: EYE_REST.clone(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
    [glow],
  )
  const mistMat = useMemo(
    () => new THREE.ShaderMaterial({ ...mistShader, uniforms: THREE.UniformsUtils.clone(mistShader.uniforms), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    [],
  )

  // embers drifting in the light
  const EMBERS = soft ? 26 : 70
  const embers = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const p = new Float32Array(EMBERS * 3)
    const v = new Float32Array(EMBERS)
    for (let i = 0; i < EMBERS; i++) {
      p[i * 3] = (rand() - 0.5) * 0.8
      p[i * 3 + 1] = -0.6 + rand() * 0.9
      p[i * 3 + 2] = (rand() - 0.5) * 0.6
      v[i] = 0.008 + rand() * 0.02
    }
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3))
    const mat = new THREE.PointsMaterial({
      map: glow, size: 0.007, sizeAttenuation: true, color: new THREE.Color(1.0, 0.82, 0.55),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    })
    return { points: new THREE.Points(geo, mat), speed: v }
  }, [EMBERS, glow])

  // arcs: face arcs ride with the head, feed arcs live in world space
  const MAX_ARCS = soft ? 3 : 6
  const arcs = useMemo(() => {
    const face = Array.from({ length: MAX_ARCS }, makeArc)
    const feed = Array.from({ length: 2 }, makeArc)
    return { face, feed }
  }, [MAX_ARCS])

  const eyeLight = useRef<THREE.PointLight>(null)
  const arcLight = useRef<THREE.PointLight>(null)
  const sweep = useRef<THREE.PointLight>(null)
  const key = useRef<THREE.DirectionalLight>(null)
  const rim = useRef<THREE.SpotLight>(null)
  const fill = useRef<THREE.PointLight>(null)
  const start = useRef(-1)
  const st = useRef({
    yaw: 0, pitch: 0, roll: 0,
    eye: 0, rimK: 1, red: 0,
    look: { x: 0, y: 0, until: 0, next: 4000 },
    hover: 0,
    ramp: 0,
    tint: 0,
    narrow: 0,
    peekN: 0,
    keyK: 1,
    glanceSeen: 0,
    nextArc: 0,
    fired: false,
  })
  const fx = useRef<Record<MaskEventType, number>>({
    hidden: -1e9, shown: -1e9, recheck: -1e9, peek: -1e9, allHidden: -1e9, noneHidden: -1e9, surge: -1e9,
  })
  const recheckDelta = useRef(0)

  useLayoutEffect(() => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mat = m.material as THREE.MeshStandardMaterial
      if (!mat || !mat.isMeshStandardMaterial) return
      if (mat.name === "M_Cloak") {
        // Deepen the cloth from mint to a Latverian bottle green (the clasps share this material).
        mat.color.setRGB(0.5, 0.62, 0.52)
        mat.roughness = 1
      }
      if (mat.name === "M_DoomMask_2") {
        mat.metalness = 1
        mat.roughness = 0.95
      }
    })
    onReady()
  }, [scene, onReady])

  const fireArc = (pool: Arc[], now: number, a: THREE.Vector3, b: THREE.Vector3, life: number, lift: number) => {
    const arc = pool.reduce((o, x) => (x.born + x.life * 1000 < o.born + o.life * 1000 ? x : o), pool[0])
    arc.born = now
    arc.life = life
    arc.a.copy(a)
    arc.b.copy(b)
    arc.lift = lift
    arc.next = 0
    shapeArc(arc, 0.18)
  }
  const faceArc = (now: number, life = 0.42) => {
    const i = Math.floor(rand() * ANCHORS.length)
    let j = Math.floor(rand() * ANCHORS.length)
    if (j === i) j = (j + 3) % ANCHORS.length
    fireArc(arcs.face, now, new THREE.Vector3(...ANCHORS[i]), new THREE.Vector3(...ANCHORS[j]), life, 0.025)
  }
  const feedArc = (now: number) => {
    const e = EYES[0]
    // toward the feed, ending inside the frame at the edge of the hood so it never clips
    fireArc(arcs.feed, now, new THREE.Vector3(e[0] - 0.02, e[1], e[2] + 0.02), new THREE.Vector3(-0.17, -0.06 - rand() * 0.12, 0.12), 0.45, 0.05)
  }

  useFrame((s, dt) => {
    const now = performance.now()
    if (start.current < 0) start.current = now
    const t = (now - start.current) / 1000
    const S = st.current
    const F = fx.current
    const motion = STILL ? 0 : 1
    const dem = DEMEANOUR[maskBus.strength] ?? DEMEANOUR.balanced

    // the debug reaction, once the intro is over
    if (FX && !S.fired && (STILL || t > 3.8)) {
      S.fired = true
      const map: Record<string, MaskEventType> = { hidden: "hidden", surge: "surge", allhidden: "allHidden", nonehidden: "noneHidden", peek: "peek", arc: "hidden", shown: "shown" }
      // ?fx=glance fires nothing: it only freezes the pose so a hovered row's glance can be captured
      if (FX !== "glance") maskEvent(map[FX] ?? "hidden", 1)
    }

    // consume page events
    while (maskBus.events.length) {
      const e = maskBus.events.shift()!
      const at = FREEZE ? now - FX_AGE * 1000 : e.at
      if (e.type === "surge") {
        // no cooldown: every click fires it, and a click during a surge restarts it (fresh arcs, new peak)
        F.surge = at
        maskBus.played.surge++
        // a crown of lightning: arcs from the eyes out past the edge of the hood
        for (let k = 0; k < MAX_ARCS; k++) {
          const e = EYES[k % 2]
          const ang = (k % 2 ? 0 : Math.PI) + (k % 2 ? 1 : -1) * (0.35 + (k >> 1) * 0.55 + rand() * 0.2)
          const r = 0.2 + rand() * 0.06
          fireArc(arcs.face, at - k * 50, new THREE.Vector3(e[0], e[1], e[2] + 0.01), new THREE.Vector3(Math.cos(ang) * r, -0.1 + Math.sin(ang) * r, 0.04), 0.7, 0.05)
        }
        continue
      }
      // posts added in quick succession coalesce: the reaction restarts its peak but no new arcs pile up
      const burst = at - F[e.type] < 350
      F[e.type] = at
      if (e.type === "peek") maskBus.played.peek++
      if (e.type === "hidden") {
        maskBus.played.hidden++
        if (!burst) {
          faceArc(at)
          faceArc(at - 40)
          feedArc(at)
        }
      } else if (e.type === "recheck") {
        recheckDelta.current = e.data
        if (e.data > 0) faceArc(at)
      } else if (e.type === "allHidden") {
        for (let k = 0; k < Math.min(3, MAX_ARCS); k++) faceArc(at - k * 90, 0.55)
      }
    }
    const age = (k: MaskEventType) => (now - F[k]) / 1000

    // intro: darkness, the eyes ignite, then the key light rises over the metal
    const eyesOn = STILL ? 1 : smooth(0.5, 1.2, t) * (t < 1.4 ? 0.55 + 0.45 * Math.sin(t * 47) ** 2 : 1)
    const keyUp = STILL ? 1 : smooth(1.3, 3.4, t)
    const rimUp = STILL ? 1 : smooth(1.9, 3.3, t)
    const envUp = STILL ? 1 : smooth(1.6, 3.8, t)

    // reaction envelopes
    const hid = envelope(age("hidden"), 0.06, 0.5)
    const surge = envelope(age("surge"), 0.12, 0.8)
    const peek = envelope(age("peek"), 0.08, 0.45)
    const all = envelope(age("allHidden"), 0.25, 2.2)
    const none = envelope(age("noneHidden"), 0.3, 1.6)
    const rc = envelope(age("recheck"), 0.05, 0.35)

    // The dark hover: while a hidden post is hovered he turns to it, the key light and the room dim,
    // and his eyes narrow and burn red. A linear ramp (300 ms in, 400 ms out) eased with smoothstep,
    // so it looks the same on every frame rate and every hover, and it outranks every other look.
    const G = maskBus.glance
    if (G.active && G.since !== S.glanceSeen) {
      S.glanceSeen = G.since
      maskBus.played.glance++
    }
    S.ramp = FREEZE ? (G.active ? 1 : 0) : clamp(S.ramp + (G.active ? dt / 0.3 : -dt / 0.4) * (STILL ? 100 : 1), 0, 1)
    const hov = S.ramp * S.ramp * (3 - 2 * S.ramp)
    S.hover = hov
    // hover eye colour: red for a hidden row, the Shown green for a shown one. Eased (time based, about
    // 250 ms) so a status flip under the pointer blends; it holds its last value while the hover fades out.
    if (G.active) S.tint = FREEZE ? (G.shown ? 1 : 0) : damp(S.tint, G.shown ? 1 : 0, 12, dt)

    // where he looks, by priority; the hover glance blends over whatever else he is doing
    const typing = now < maskBus.typingUntil
    let ty = 0
    let tp = 0
    if (age("hidden") < 1.5) {
      ty = -0.22
      tp = 0.05
    } else if (typing) {
      ty = clamp(maskBus.lookAt.x * 0.16, -0.24, 0.24)
      tp = clamp(maskBus.lookAt.y * 0.08, -0.1, 0.12)
    } else if (now - maskBus.pointer.at < 4000) {
      ty = clamp(maskBus.pointer.x * 0.2, -0.17, 0.17)
      tp = clamp(maskBus.pointer.y * 0.1, -0.08, 0.08)
    } else if (!STILL) {
      // idle: an occasional slow look around the room
      if (now > S.look.next) {
        S.look = { x: (rand() - 0.5) * 0.26, y: (rand() - 0.5) * 0.08, until: now + 2600, next: now + 7000 + rand() * 6000 }
      }
      if (now < S.look.until) {
        ty = S.look.x
        tp = S.look.y
      }
    }
    if (hov > 0.001) {
      // toward the row and a little down at it: a deliberate look, not the loose pointer follow
      const gy = clamp(G.x * 0.2, -0.3, 0.3)
      const gp = clamp(G.y * 0.12 + 0.07, -0.06, 0.18)
      ty = ty + (gy - ty) * hov
      tp = tp + (gp - tp) * hov
    }
    // a dismissive flick back to centre when a post gets through
    const shownAge = age("shown")
    const flick = shownAge < 0.9 ? Math.sin(Math.min(1, shownAge / 0.9) * Math.PI) * 0.07 : 0
    // a quick but eased turn for reactions, slower for following and idle looks
    const speed = hov > 0.05 ? 7 : age("hidden") < 1.5 ? 6 : typing ? 3.2 : 2.2
    if (FREEZE) {
      S.yaw = ty
      S.pitch = tp
    } else {
      S.yaw = damp(S.yaw, ty * motion, speed, dt)
      S.pitch = damp(S.pitch, tp * motion, speed, dt)
    }
    const breathe = motion * (typing ? 0.25 : 1) * Math.sin(t * 0.55) * 0.004
    const sway = motion * (typing ? 0.25 : 1) * Math.sin(t * 0.21) * 0.022
    const tilt = surge * 0.09 + all * 0.03 * Math.sin(t * 0.8)
    const lower = all * 0.07 - none * 0.04 + hov * 0.03
    S.roll = FREEZE ? tilt : damp(S.roll, tilt, 3, dt)
    if (root.current) root.current.position.y = breathe - (1 - keyUp) * 0.025
    if (turn.current) turn.current.rotation.set(S.pitch + lower * (FREEZE ? 1 : motion || 1), S.yaw + sway + flick, S.roll)

    // eyes
    const relentless = dem.arcs ? 0.25 + 0.25 * Math.sin(t * 2.1) ** 8 : 0
    // under the dark hover the eyes burn brighter so the red blooms through the dimmed room
    const targetEye = dem.eye * (1.25 + hid * 6 + surge * 9 + peek * 4 + all * 3 + rc * 1.5 + relentless) * (1 - none * 0.35) * (1 + hov * 0.7)
    S.eye = FREEZE ? targetEye : damp(S.eye, targetEye, 10, dt)
    const red = clamp(Math.max(hid * 0.55, peek * 0.75, all * 0.9, surge * 0.25, maskBus.share > 0.99 ? 0.25 : 0), 0, 1)
    S.red = FREEZE ? red : damp(S.red, red, 8, dt)
    const level = eyesOn * S.eye
    // reaction redness first, then the hover colour (red or green by the row's status) over it
    tmpB.copy(EYE_RED).lerp(EYE_SHOWN, S.tint)
    tmpA.copy(EYE_REST).lerp(EYE_RED, S.red).lerp(tmpB, hov)
    eyeMat.color.copy(tmpA).multiplyScalar(level)
    haloMat.color.copy(tmpA).multiplyScalar(0.18 * level * (1 + hov))
    S.peekN = FREEZE ? 0.6 * peek : damp(S.peekN, 0.6 * peek, 10, dt)
    S.narrow = Math.min(0.7, S.peekN + 0.5 * hov)
    eyeRefs.current.forEach((g) => g && g.scale.set(1 + peek * 0.15 + hov * 0.12, 1 - S.narrow, 1))
    if (eyeLight.current) {
      // the red spills onto the cheekbones while he glares
      eyeLight.current.color.copy(tmpA)
      eyeLight.current.intensity = (0.006 + 0.03 * hov) * level
    }

    // relentless: occasional arcing energy on its own
    if (dem.arcs && !STILL && t > 4 && now > S.nextArc) {
      faceArc(now, 0.35)
      S.nextArc = now + 5500 + rand() * 4500
    }

    // arcs: flicker, re-jag every ~45 ms, fade out
    let arcEnergy = 0
    for (const arc of [...arcs.face, ...arcs.feed]) {
      const a = FREEZE ? FX_AGE : (now - arc.born) / 1000
      const k = a < 0 ? 0 : 1 - a / arc.life
      const on = k > 0 && eyesOn > 0.5 && FX !== "glance"
      arc.line.visible = on
      if (!on) continue
      if (!FREEZE && now > arc.next) {
        shapeArc(arc, 0.16)
        arc.next = now + 45
      }
      const flicker = FREEZE ? 1 : 0.78 + 0.22 * rand()
      const m = arc.line.material as THREE.LineBasicMaterial
      m.color.copy(ARC_COLOR).multiplyScalar(9 * k * flicker)
      m.opacity = 1
      arcEnergy += k
    }
    if (arcLight.current) arcLight.current.intensity = Math.min(1, arcEnergy) * 0.12

    // light sweep across the metal when the controls change the result
    if (sweep.current) {
      const sa = age("recheck")
      const on = sa < 1.1 ? Math.sin(Math.min(1, sa / 1.1) * Math.PI) : 0
      sweep.current.position.set(-0.35 + Math.min(1, sa / 1.1) * 0.7, -0.03, 0.42)
      sweep.current.intensity = on * 0.9
    }

    // embers and mist
    const pos = embers.points.geometry.getAttribute("position") as THREE.BufferAttribute
    if (!STILL) {
      for (let i = 0; i < EMBERS; i++) {
        let y = pos.getY(i) + embers.speed[i] * dt * (1 + surge * 4)
        let x = pos.getX(i) + Math.sin(t * 0.7 + i) * 0.0006
        if (y > 0.35) {
          y = -0.6
          x = (rand() - 0.5) * 0.8
        }
        pos.setXY(i, x, y)
      }
      pos.needsUpdate = true
    }
    const dim = 1 - 0.65 * hov
    ;(embers.points.material as THREE.PointsMaterial).opacity = 0.55 * envUp * dim
    mistMat.uniforms.uTime.value = t
    mistMat.uniforms.uLevel.value = envUp * (0.55 + 0.25 * dem.rim + surge * 0.6) * dim

    // the dark hover takes most of the key light, the fill and the room light; the green rim stays
    // (a little lower) so his silhouette still reads
    S.keyK = 1 - 0.8 * hov
    if (key.current) key.current.intensity = 2.4 * keyUp * S.keyK
    S.rimK = damp(S.rimK, dem.rim, 3, dt)
    if (rim.current) rim.current.intensity = 9 * rimUp * S.rimK * (1 + surge * 0.8 + all * 0.4) * (1 - 0.35 * hov)
    if (fill.current) fill.current.intensity = 0.06 * keyUp * dim
    s.scene.environmentIntensity = 0.55 * envUp * (1 - 0.7 * hov)

    // ?probe: the pose and light levels the check script reads, plus where the eyes land on the canvas
    if (PROBE && head.current) {
      const px = EYES.map((e) => {
        const v = new THREE.Vector3(...e).applyMatrix4(head.current!.matrixWorld).project(s.camera)
        return [((v.x + 1) / 2) * s.size.width, ((1 - v.y) / 2) * s.size.height]
      })
      maskBus.probe = {
        t: now, yaw: S.yaw, pitch: S.pitch, hover: S.hover, keyK: S.keyK, narrow: S.narrow, red: S.red, surgeAt: F.surge, tint: S.tint, glanceShown: G.shown,
        eye: [eyeMat.color.r, eyeMat.color.g, eyeMat.color.b], eyes: px, w: s.size.width, h: s.size.height,
      }
    }
  })

  return (
    <>
      <directionalLight ref={key} position={[-0.9, 1.0, 1.4]} color="#ffdcae" intensity={0} />
      <spotLight ref={rim} position={[0.75, 0.5, -0.9]} color="#7dffae" angle={0.6} penumbra={0.8} distance={4} decay={1.6} intensity={0} target-position={[0, -0.1, 0]} />
      <pointLight ref={fill} position={[0.9, -0.1, 1.2]} color="#b8c8ff" intensity={0} distance={4} decay={1} />
      <pointLight ref={sweep} color="#fff1d6" intensity={0} distance={1.1} decay={2} />
      <mesh position={[0, -0.12, -0.45]} renderOrder={-1} material={mistMat}>
        <planeGeometry args={[2.2, 2.2]} />
      </mesh>
      <primitive object={embers.points} />
      <group ref={world}>
        {arcs.feed.map((a, i) => (
          <primitive key={`f${i}`} object={a.line} />
        ))}
      </group>
      <group ref={root}>
        <group ref={turn} position={[0, -0.12, 0]}>
          <group ref={head} position={[0, 0.12, 0]}>
            <primitive object={scene} />
            {EYES.map((p, i) => (
              <group key={i} position={p} ref={(g) => { eyeRefs.current[i] = g }}>
                <mesh material={eyeMat}>
                  <planeGeometry args={[0.05, 0.022]} />
                </mesh>
                <sprite material={haloMat} position={[0, 0, 0.004]} scale={[0.06, 0.03, 1]} />
              </group>
            ))}
            {arcs.face.map((a, i) => (
              <primitive key={`a${i}`} object={a.line} />
            ))}
            <pointLight ref={eyeLight} position={[0, -0.1, 0.13]} intensity={0} distance={0.22} decay={2} />
            <pointLight ref={arcLight} position={[0, -0.12, 0.28]} color="#8dffb8" intensity={0} distance={0.6} decay={2} />
          </group>
        </group>
      </group>
      <ContactShadows position={[0, -0.545, 0]} opacity={0.55} scale={1.6} blur={2.6} far={0.6} resolution={256} frames={1} />
    </>
  )
}

// ?probe: after the composer has drawn the frame, read back small boxes over the face and the eyes
// (same task as the render, so no preserved drawing buffer is needed) for web/scripts/hover_visual.mjs.
function Probe() {
  const buf = useMemo(() => ({ px: new Uint8Array(0) }), [])
  useFrame((s) => {
    const p = maskBus.probe as null | { eyes: number[][]; w: number; h: number; pixels?: unknown }
    if (!p) return
    const gl = s.gl.getContext()
    const k = s.gl.getPixelRatio()
    const H = s.gl.domElement.height
    s.gl.setRenderTarget(null)
    const [[x1, y1], [x2, y2]] = p.eyes
    const d = Math.hypot(x2 - x1, y2 - y1)
    const read = (cx: number, cy: number, w: number, h: number) => {
      const W = Math.max(1, Math.round(w * k))
      const Hh = Math.max(1, Math.round(h * k))
      const x = Math.max(0, Math.round((cx - w / 2) * k))
      const y = Math.max(0, H - Math.round((cy + h / 2) * k))
      if (buf.px.length < W * Hh * 4) buf.px = new Uint8Array(W * Hh * 4)
      gl.readPixels(x, y, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, buf.px)
      let r = 0, g = 0, b = 0
      const n = W * Hh
      for (let i = 0; i < n * 4; i += 4) {
        r += buf.px[i]
        g += buf.px[i + 1]
        b += buf.px[i + 2]
      }
      return [r / n, g / n, b / n]
    }
    const face = read((x1 + x2) / 2, (y1 + y2) / 2 + d * 1.2, d * 3.2, d * 3.6)
    const e1 = read(x1, y1, d * 0.7, d * 0.45)
    const e2 = read(x2, y2, d * 0.7, d * 0.45)
    p.pixels = { face, eye: [(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2, (e1[2] + e2[2]) / 2] }
  }, 2)
  return null
}

function Rig() {
  const { camera, size } = useThree()
  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / Math.max(1, size.height)
    const tall = aspect < 1.1
    const visH = tall ? 0.86 : 0.4
    const cy = tall ? -0.16 : -0.075
    const dist = visH / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))
    cam.position.set(0, cy + 0.02, dist)
    cam.lookAt(0, cy, 0)
  })
  return null
}

function softwareGL(gl: THREE.WebGLRenderer) {
  try {
    const ctx = gl.getContext()
    const ext = ctx.getExtension("WEBGL_debug_renderer_info")
    const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ""
    return /swiftshader|llvmpipe|software/i.test(name)
  } catch {
    return false
  }
}

export default function MaskScene({ active, onReady }: { active: boolean; onReady: () => void }) {
  const [soft, setSoft] = useState<boolean | null>(null)
  return (
    <Canvas
      frameloop={active ? "always" : "never"}
      dpr={soft ? 1 : [1, 2]}
      camera={{ fov: 22, near: 0.05, far: 20, position: [0, -0.14, 2.2] }}
      gl={{ antialias: false, powerPreference: "high-performance", alpha: true }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0)
        setSoft(softwareGL(gl))
      }}
      aria-hidden="true"
    >
      <Rig />
      {PROBE && <Probe />}
      {soft !== null && (
        <Suspense fallback={null}>
          <Environment files={HDRI} environmentIntensity={0} />
          <Mask onReady={onReady} soft={soft} />
          <EffectComposer multisampling={soft ? 0 : 4}>
            <Bloom mipmapBlur luminanceThreshold={1.1} luminanceSmoothing={0.2} intensity={soft ? 0.8 : 1} radius={0.6} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <Vignette offset={0.32} darkness={0.55} />
          </EffectComposer>
        </Suspense>
      )}
    </Canvas>
  )
}
