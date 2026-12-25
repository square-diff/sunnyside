import type { Place, Sun } from './types.ts'

const R = Math.PI / 180
const DAY = 86_400_000
const mod = (v: number, n: number) => ((v % n) + n) % n

/** Where the sun is, by the NOAA form of Meeus' formulas, with refraction. */
export function sunAt(place: { lat: number; lon: number }, facing: number, ms: number): Sun {
  const T = (ms / DAY + 2440587.5 - 2451545) / 36525
  const L = 280.46646 + T * (36000.76983 + T * 0.0003032)
  const M = (357.52911 + T * (35999.05029 - T * 0.0001537)) * R
  const C = Math.sin(M) * (1.914602 - T * (0.004817 + T * 0.000014)) + Math.sin(2 * M) * (0.019993 - T * 0.000101) + Math.sin(3 * M) * 0.000289
  const omega = (125.04 - 1934.136 * T) * R
  const lambda = (L + C - 0.00569 - 0.00478 * Math.sin(omega)) * R
  const eps = (23.439291 - T * 0.0130042 + 0.00256 * Math.cos(omega)) * R
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda))
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda))
  const gmst = 280.46061837 + 360.98564736629 * T * 36525 + T * T * 0.000387933
  const H = (gmst + place.lon) * R - ra
  const lat = place.lat * R
  const geo = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H)) / R
  const az = mod(Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) / R + 180, 360)
  // Below about -1° the formula runs away, and the sun is down anyway.
  const alt = geo > -1 ? geo + 1.02 / Math.tan((geo + 10.3 / (geo + 5.11)) * R) / 60 : geo
  return { az, alt, dir: toward(az - facing, alt) }
}

/** Unit vector for a bearing measured clockwise from straight out of the front. */
export function toward(bearing: number, alt: number) {
  const c = Math.cos(alt * R)
  return { x: c * Math.sin(bearing * R), y: Math.sin(alt * R), z: -c * Math.cos(bearing * R) }
}

const thisYear = new Date().getUTCFullYear()
const offsets = new Map<string, number>()

/** Clock offset at noon UTC on a day. Good for the whole day: clocks only change at night. */
function offset(tz: string, noon: number) {
  const key = tz + noon
  let v = offsets.get(key)
  if (v === undefined) {
    const name = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(noon).find((p) => p.type === 'timeZoneName')!.value
    const m = /([+-])(\d\d):(\d\d)/.exec(name)
    v = m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) * 60_000 : 0
    if (offsets.size > 4000) offsets.clear()
    offsets.set(key, v)
  }
  return v
}

const dayOf = (week: number) => Math.min(364, Math.max(0, Math.floor(week * 7 + 1e-6)))

/** Local clock time to UTC. */
export function instant(tz: string, week: number, slot: number, year = thisYear) {
  const midnight = Date.UTC(year, 0, 1 + dayOf(week))
  return midnight + slot * 600_000 - offset(tz, midnight + DAY / 2)
}

export function wallClock(tz: string, ms: number) {
  // Ask twice: the first offset only finds the local date, the second is that date's own.
  const noon = (t: number) => Math.floor(t / DAY) * DAY + DAY / 2
  const local = new Date(ms + offset(tz, noon(ms + offset(tz, noon(ms)))))
  const start = Date.UTC(local.getUTCFullYear(), 0, 1)
  return { week: Math.min(364, Math.floor((local.getTime() - start) / DAY)) / 7, slot: (local.getUTCHours() * 60 + local.getUTCMinutes()) / 10 }
}

export const weekDate = (week: number) => new Date(Date.UTC(thisYear, 0, 1 + dayOf(week)))

/** Sunrise and sunset in slots of local time. Null when the sun does not cross the horizon that day. */
export function daylight(place: Place, week: number) {
  const alt = (slot: number) => sunAt(place, 0, instant(place.tz, week, slot)).alt
  let rise: number | null = null, set: number | null = null
  let before = alt(0)
  const starts = before > 0
  for (let s = 1; s <= 144; s++) {
    const after = alt(s)
    if (before > 0 !== after > 0) {
      let lo = s - 1, hi = s
      for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (alt(m) > 0 === after > 0) hi = m; else lo = m }
      if (after > 0) rise = hi
      else set = hi
    }
    before = after
  }
  return { rise, set, up: rise === null && set === null && starts }
}
