import type { Block, Opening, Scene, Sun, Vec, Wall } from './types.ts'

/** Outside walls have depth, so slanting sun is cut off by the sides of the opening. */
export const WALL = 0.2
/** A shade is a little wider than its window. */
const LIP = 0.2

const OUT: Record<Wall, [number, number]> = { front: [0, -1], right: [1, 0], back: [0, 1], left: [-1, 0] }

/** An opening as a plane: out = outward normal, right = to the right seen from inside, near = distance from the middle of the room. */
export interface Hole { ox: number; oz: number; rx: number; rz: number; near: number; mid: number; half: number; lo: number; hi: number; shade: number }

export function hole(s: Scene, o: Opening): Hole {
  const [ox, oz] = OUT[o.wall]
  return { ox, oz, rx: -oz, rz: ox, near: (ox ? s.w : s.d) / 2, mid: o.x, half: o.w / 2, lo: o.sill, hi: o.sill + o.h, shade: o.shade }
}

export function windowRect(s: Scene, o: Opening) {
  const k = hole(s, o)
  const at = (u: number, y: number): Vec => ({ x: k.ox * k.near + k.rx * u, y, z: k.oz * k.near + k.rz * u })
  return { a: at(k.mid - k.half, k.lo), b: at(k.mid + k.half, k.lo), c: at(k.mid + k.half, k.hi), d: at(k.mid - k.half, k.hi), out: { x: k.ox, y: 0, z: k.oz } }
}

/** Does a ray from inside get out through this opening, past its sides and shade? */
export function through(k: Hole, px: number, py: number, pz: number, d: Vec) {
  const speed = d.x * k.ox + d.z * k.oz
  if (speed <= 1e-6) return false
  const along = px * k.rx + pz * k.rz, side = d.x * k.rx + d.z * k.rz
  const depth = px * k.ox + pz * k.oz
  for (const plane of [k.near, k.near + WALL]) {
    const t = (plane - depth) / speed
    if (t < 0) continue
    const u = along + side * t - k.mid, y = py + d.y * t
    if (u < -k.half || u > k.half || y < k.lo || y > k.hi) return false
  }
  return !shaded(k, px, py, pz, d)
}

function shaded(k: Hole, px: number, py: number, pz: number, d: Vec) {
  if (k.shade <= 0 || d.y <= 0) return false
  const t = (k.hi - py) / d.y
  if (t < 0) return false
  const past = (px + d.x * t) * k.ox + (pz + d.z * t) * k.oz - k.near - WALL
  const u = (px + d.x * t) * k.rx + (pz + d.z * t) * k.rz - k.mid
  return past >= 0 && past <= k.shade && Math.abs(u) <= k.half + LIP
}

/** Written flat because it runs tens of millions of times. A zero in d gives ±Infinity, which compares correctly. */
export function hits(b: Block, px: number, py: number, pz: number, d: Vec) {
  const x1 = (b.x - b.w / 2 - px) / d.x, x2 = (b.x + b.w / 2 - px) / d.x
  const z1 = (b.z - b.d / 2 - pz) / d.z, z2 = (b.z + b.d / 2 - pz) / d.z
  const y1 = (b.y0 - py) / d.y, y2 = (b.y0 + b.h - py) / d.y
  const near = Math.max(1e-6, Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2))
  return near <= Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2))
}

export function underSkyline(s: Scene, d: Vec) {
  if (!s.skyline) return false
  const at = ((Math.atan2(d.x, -d.z) / (2 * Math.PI) + s.facing / 360 + 2) % 1) * 72
  const i = Math.floor(at) % 72
  const edge = s.skyline[i] + (s.skyline[(i + 1) % 72] - s.skyline[i]) * (at - Math.floor(at))
  return Math.asin(Math.min(1, d.y)) * 180 / Math.PI < edge
}

/** Which opening lets this direction reach the point: its index, 0 when there are no walls, -1 when it is blocked. */
export function reach(s: Scene, holes: Hole[], px: number, py: number, pz: number, d: Vec) {
  let via = 0
  if (s.space === 'room') {
    via = -1
    for (let i = 0; i < holes.length && via < 0; i++) if (through(holes[i], px, py, pz, d)) via = i
    if (via < 0) return -1
  }
  for (const b of s.blocks) if (hits(b, px, py, pz, d)) return -1
  return via
}

export function isLit(s: Scene, p: Vec, d: Vec) {
  return d.y > 0 && !underSkyline(s, d) && reach(s, s.openings.map((o) => hole(s, o)), p.x, p.y, p.z, d) >= 0
}

/** Keeps the part of a polygon where f >= 0. */
function clip(poly: Vec[], f: (v: Vec) => number) {
  const out: Vec[] = []
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], a = f(p), b = f(q)
    if (a >= 0) out.push(p)
    if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push({ x: p.x + (q.x - p.x) * t, y: p.y, z: p.z + (q.z - p.z) * t }) }
  })
  return out
}

/** The bright shapes on the floor (or any level y), as if nothing stood outside. */
export function patches(s: Scene, sun: Sun, y = 0) {
  const d = sun.dir
  if (d.y <= 0.001 || s.space === 'open') return []
  return s.openings.flatMap((opening) => {
    const k = hole(s, opening)
    const speed = d.x * k.ox + d.z * k.oz
    if (speed <= 1e-6) return []
    // A shade cuts the light like a lower window head (its ends are ignored here).
    const top = k.hi - k.shade * d.y / speed
    if (top <= Math.max(k.lo, y)) return []
    const drop = (u: number, h: number, plane: number): Vec => {
      const t = (h - y) / d.y
      return { x: k.ox * plane + k.rx * u - d.x * t, y, z: k.oz * plane + k.rz * u - d.z * t }
    }
    const lo = Math.max(k.lo, y), l = k.mid - k.half, r = k.mid + k.half
    let poly = [drop(l, lo, k.near), drop(r, lo, k.near), drop(r, k.hi, k.near), drop(l, k.hi, k.near)]
    // The same opening again at the outer face of the wall, as four straight cuts through the first shape.
    const side = d.x * k.rx + d.z * k.rz, out = k.near + WALL
    const outer = (v: Vec) => { const t = (out - v.x * k.ox - v.z * k.oz) / speed; return { u: v.x * k.rx + v.z * k.rz + side * t, h: y + d.y * t } }
    for (const f of [(v: Vec) => outer(v).u - l, (v: Vec) => r - outer(v).u, (v: Vec) => outer(v).h - k.lo, (v: Vec) => top - outer(v).h,
      (v: Vec) => s.w / 2 - v.x, (v: Vec) => s.w / 2 + v.x, (v: Vec) => s.d / 2 - v.z, (v: Vec) => s.d / 2 + v.z]) poly = clip(poly, f)
    return poly.length > 2 ? [{ opening, poly }] : []
  })
}
