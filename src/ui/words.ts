import { DAYS, SLOTS, weekDate, type Report } from '../engine/index.ts'

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
// Not crypto.randomUUID: that is missing on plain http hosts.
export const uid = () => Math.random().toString(36).slice(2, 10)

export function hm(hours: number) {
  const m = Math.round(hours * 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}
export function clock(slot: number) {
  const m = Math.round(slot * 10)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
const fmt = (week: number, o: Intl.DateTimeFormatOptions) => weekDate(week).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })
export const day = (week: number) => fmt(week, { day: 'numeric', month: 'long' })
export function part(week: number) {
  const n = weekDate(week).getUTCDate()
  return `${n <= 10 ? 'early' : n <= 20 ? 'mid' : 'late'} ${fmt(week, { month: 'long' })}`
}
export const compass = (deg: number) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((deg % 360) + 360) % 360) / 45) % 8]

/** Average hours a day with sun on the floor, in the place's own summer and winter. */
export function seasons(r: Report, lat: number) {
  const mean = (from: number) => { let s = 0; for (let i = 0; i < 13; i++) s += r.daily[(from + i) % DAYS]; return s / 13 }
  const june = mean(21), december = mean(47)
  return lat >= 0 ? { summer: june, winter: december } : { summer: december, winter: june }
}

/** First and last slot shown on the carpet: 4:00 to 22:00, wider where the sun is up outside those hours. */
export function span(carpet?: Float32Array) {
  let a = 24, b = 132
  if (carpet) for (let i = 0; i < carpet.length; i++) if (carpet[i] >= 0) { const s = i % SLOTS; a = Math.min(a, s - 2); b = Math.max(b, s + 3) }
  return { a: Math.max(0, a), b: Math.min(SLOTS, b) }
}

/** One pixel per week and 10 minutes; the browser's scaling does the smoothing. */
export function weave(carpet: Float32Array, { a: EARLY, b: LATE } = span(carpet)) {
  const n = LATE - EARLY, off = document.createElement('canvas')
  off.width = DAYS; off.height = n
  const g = off.getContext('2d')!, img = g.createImageData(DAYS, n)
  for (let y = 0; y < n; y++) for (let x = 0; x < DAYS; x++) {
    const v = carpet[x * SLOTS + EARLY + y], i = (y * DAYS + x) * 4, t = Math.sqrt(Math.max(0, v))
    const c = v < 0 ? [15, 19, 42] : v === 0 ? [70, 84, 122] : [222 + 33 * t, 138 + 90 * t, 52 + 100 * t]
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return off
}

/** Percent of the floor that gets at least half an hour of sun a day. Winter sun is low and reaches deep; the hours alone hide that. */
export const reach = (hours: Float32Array) => Math.round((hours.reduce((n, v) => n + +(v >= 0.5), 0) / hours.length) * 100)
