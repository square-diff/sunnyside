// The scene travels in the URL fragment, which browsers do not send to servers.
import type { Block, Opening, Scene, Wall } from './engine/types.ts'

const WALLS: Wall[] = ['front', 'right', 'back', 'left']
const KINDS: Block['kind'][] = ['building', 'tree', 'wall', 'slab']
const SPACES: Scene['space'][] = ['room', 'open']
const MAX = 16 * 1024

const bad = (): never => { throw new Error('bad scene') }
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : bad())
const turn = (v: unknown) => ((num(v, -1e6, 1e6) % 360) + 360) % 360
const pick = <T>(v: unknown, list: T[]) => (list.includes(v as T) ? (v as T) : bad())
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : bad())
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : bad())
// Control, format (includes bidi) and lone surrogate characters are removed.
const text = (v: unknown) => (typeof v === 'string' ? [...v.slice(0, 1000).replace(/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu, '')].slice(0, 60).join('') : bad())
const id = (p: string, i: number) => `${p}${i}-${Math.random().toString(36).slice(2, 7)}`

function zone(v: unknown) {
  const tz = text(v)
  new Intl.DateTimeFormat('en', { timeZone: tz || bad() }) // throws on an unknown zone
  return tz
}

/** The only way outside data becomes a Scene: known keys only, every value checked. */
export function clean(value: unknown): Scene | null {
  try {
    const s = obj(value), p = obj(s.place), desk = obj(s.desk)
    const w = num(s.w, 1.5, 30), d = num(s.d, 1.5, 30), h = num(s.h, 2, 8)
    const openings = list(s.openings, 12).map((v, i): Opening => {
      const o = obj(v), wall = pick(o.wall, WALLS)
      const span = wall === 'front' || wall === 'back' ? w : d
      const ow = num(o.w, 0.1, span), oh = num(o.h, 0.1, h)
      return { id: id('o', i), wall, x: num(o.x, -(span - ow) / 2, (span - ow) / 2), w: ow, sill: num(o.sill, 0, h - oh), h: oh, shade: num(o.shade, 0, 3) }
    })
    const blocks = list(s.blocks, 40).map((v, i): Block => {
      const b = obj(v)
      return { id: id('b', i), kind: pick(b.kind, KINDS), x: num(b.x, -500, 500), z: num(b.z, -500, 500), w: num(b.w, 0.1, 500), d: num(b.d, 0.1, 500), y0: num(b.y0, -500, 500), h: num(b.h, 0.1, 500) }
    })
    let skyline: number[] | null = null
    if (s.skyline !== null) {
      if (!Array.isArray(s.skyline) || s.skyline.length !== 72) return null
      skyline = Array.from(s.skyline, (v) => num(v, 0, 90))
    }
    return {
      name: text(s.name),
      place: { name: text(p.name), lat: num(p.lat, -90, 90), lon: num(p.lon, -180, 180), tz: zone(p.tz) },
      facing: turn(s.facing),
      space: pick(s.space, SPACES),
      w, d, h,
      up: num(s.up, 0, 500),
      openings, blocks, skyline,
      desk: { x: num(desk.x, -w / 2, w / 2), z: num(desk.z, -d / 2, d / 2), turn: turn(desk.turn) },
    }
  } catch {
    return null
  }
}

const r = (v: number) => Math.round(v * 1000) / 1000
const r2 = (v: number) => Math.round(v * 100) / 100

/** "#1.…": version, then base64url of a positional JSON array. */
export function toLink(s: Scene): string {
  const packed = [
    s.name, [s.place.name, r2(s.place.lat), r2(s.place.lon), s.place.tz], r(s.facing), SPACES.indexOf(s.space), r(s.w), r(s.d), r(s.h), r(s.up),
    s.openings.map((o) => [WALLS.indexOf(o.wall), r(o.x), r(o.w), r(o.sill), r(o.h), r(o.shade)]),
    s.blocks.map((b) => [KINDS.indexOf(b.kind), r(b.x), r(b.z), r(b.w), r(b.d), r(b.y0), r(b.h)]),
    s.skyline ? s.skyline.map((v) => Math.round(v * 10) / 10) : 0,
    [r(s.desk.x), r(s.desk.z), r(s.desk.turn)],
  ]
  const bytes = new TextEncoder().encode(JSON.stringify(packed))
  return '#1.' + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromLink(hash: string): Scene | null {
  try {
    if (typeof hash !== 'string' || hash.length > MAX) return null
    const m = /^#?1\.([A-Za-z0-9_-]+)$/.exec(hash)
    if (!m) return null
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))
    const json = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
    const a = list(JSON.parse(json), 12)
    const [pn, lat, lon, tz] = list(a[1], 4)
    const [x, z, t] = list(a[11], 3)
    return clean({
      name: a[0], place: { name: pn, lat, lon, tz }, facing: a[2], space: SPACES[a[3] as number], w: a[4], d: a[5], h: a[6], up: a[7],
      openings: list(a[8], 12).map((v) => { const [wall, x, w, sill, h, shade] = list(v, 6); return { wall: WALLS[wall as number], x, w, sill, h, shade } }),
      blocks: list(a[9], 40).map((v) => { const [kind, x, z, w, d, y0, h] = list(v, 7); return { kind: KINDS[kind as number], x, z, w, d, y0, h } }),
      skyline: a[10] === 0 ? null : a[10],
      desk: { x, z, turn: t },
    })
  } catch {
    return null
  }
}
