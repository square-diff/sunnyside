import { preset, sunAt, instant, wallClock, type DeskAdvice, type Report, type Scene, type Season, type ShadeAdvice } from '../engine/index.ts'

export type View = 'sun' | 'plants' | 'desk' | 'heat' | 'setup'

export const app = $state({
  scene: preset('studio', { name: 'Lisbon', lat: 38.72, lon: -9.14, tz: 'Europe/Lisbon' }) as Scene,
  week: 24, slot: 60, playing: false,
  view: 'sun' as View,
  season: 'year' as Season,
  report: null as Report | null,
  deskAdvice: null as DeskAdvice | null,
  shadeAdvice: null as ShadeAdvice | null,
  busy: false,
  pick: null as { x: number; z: number } | null,
  selected: null as string | null,
})

const now = $derived(sunAt(app.scene.place, app.scene.facing, instant(app.scene.place.tz, app.week, app.slot)))
export const sun = () => now

export function setNow() {
  const t = wallClock(app.scene.place.tz, Date.now())
  app.week = t.week
  app.slot = t.slot
}

/** Index of the report cell under a point on the floor. */
export function cell(r: Report, s: Scene, x: number, z: number) {
  const at = (v: number, size: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v / size + 0.5) * n)))
  return at(z, s.d, r.nz) * r.nx + at(x, s.w, r.nx)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(hi, lo), Math.max(lo, v))

/** Keeps windows inside their walls and the desk inside the room, whatever slider or drag moved. Writes only real changes, so it settles at once. */
export function fit(s: Scene) {
  for (const o of s.openings) {
    const span = o.wall === 'front' || o.wall === 'back' ? s.w : s.d
    const w = Math.min(o.w, span - 0.2), side = (span - 0.1 - w) / 2
    const sill = clamp(o.sill, 0, s.h - 0.5), h = Math.min(o.h, s.h - 0.1 - sill), x = clamp(o.x, -side, side)
    if (w !== o.w) o.w = w
    if (x !== o.x) o.x = x
    if (sill !== o.sill) o.sill = sill
    if (h !== o.h) o.h = h
  }
  const x = clamp(s.desk.x, 0.3 - s.w / 2, s.w / 2 - 0.3), z = clamp(s.desk.z, 0.3 - s.d / 2, s.d / 2 - 0.3)
  if (x !== s.desk.x) s.desk.x = x
  if (z !== s.desk.z) s.desk.z = z
}
$effect.root(() => { $effect(() => fit(app.scene)) })
