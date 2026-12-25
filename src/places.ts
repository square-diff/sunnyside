import type { Place } from './engine/types.ts'

/** `area` is the region and country, enough to tell two towns of one name apart. */
export type Found = Place & { area: string }

// Letters that have no accent to strip.
const PLAIN: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', ð: 'd', þ: 'th' }
/** Accents, case and punctuation removed, so "Xi'an" is "xian", "D.C." is "dc" and "St. Louis" is "saint louis". */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[łøđßæœıðþ]/g, (c) => PLAIN[c])
  .replace(/['’‘ʼʻ`]|(?<=\b\p{L})\./gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\bst (?=\S)/g, 'saint ')
const german = (s: string) => s.replace(/[äöü]/gi, '$&e').replace(/ß/g, 'ss')

// What people call a country besides its listed name.
const NICK: Record<string, string> = {
  'United States': 'USA US America', 'United Kingdom': 'UK GB Britain England Scotland Wales', 'United Arab Emirates': 'UAE', Netherlands: 'Holland', Czechia: 'Czech Republic', Türkiye: 'Turkey', 'Côte d’Ivoire': 'Ivory Coast', 'Congo - Kinshasa': 'DRC',
}

let loading: ReturnType<typeof read> | undefined
async function read() {
  const { default: db } = await import('./data/cities.ts')
  const a = db.a as Record<string, string>
  const keys = db.n.map((name, i) => [...new Set([name, a[i] ?? name].flatMap((s) => [fold(s), fold(german(s))]))])
  return { db, keys }
}
const data = () => (loading ??= read().catch((e) => { loading = undefined; throw e }))

type Db = Awaited<ReturnType<typeof read>>['db']
function at(db: Db, i: number): Found {
  const region = db.re[db.r[i]][0], country = db.co[db.c[i]]
  return { name: db.n[i], lat: db.lat[i], lon: db.lon[i], tz: db.tz[db.t[i]], area: region ? `${region}, ${country}` : country }
}

function closest(db: Db, lat: number, lon: number, suits = (_: number) => true) {
  const squeeze = Math.cos((lat * Math.PI) / 180)
  let best = -1, bestD = Infinity
  for (let i = 0; i < db.n.length; i++) {
    const dx = ((((db.lon[i] - lon) % 360) + 540) % 360 - 180) * squeeze
    const d = dx * dx + (db.lat[i] - lat) ** 2
    if (d < bestD && suits(i)) { bestD = d; best = i }
  }
  return best < 0 ? null : { ...at(db, best), km: Math.round(Math.sqrt(bestD) * 111.2) }
}

/** Reads "38.72, -9.14", "38,72 -9,14", "38.72N 9.14W" and "38°43′20″N 9°8′W". */
function coordinates(q: string): [lat: number, lon: number] | null {
  const one = String.raw`([-+−]?\d{1,3}(?:[.,]\d+)?)\s*[°º]?\s*(?:([0-5]?\d(?:\.\d+)?)\s*['’′]\s*)?(?:([0-5]?\d(?:\.\d+)?)\s*(?:["”″]|'')\s*)?([NSEW])?`
  const m = new RegExp(String.raw`^${one}[,;\s]+${one}$`, 'i').exec(q.trim().replace(/\s+/g, ' '))
  if (!m) return null
  const value = (i: number) => {
    const size = Number(m[i].replace(',', '.').replace(/[-+−]/, '')) + Number(m[i + 1] ?? 0) / 60 + Number(m[i + 2] ?? 0) / 3600
    return /[-−]/.test(m[i]) || /[SW]/i.test(m[i + 3] ?? '') ? -size : size
  }
  const upright = (side = '') => (side ? /[NS]/i.test(side) : null)
  const first = upright(m[4]), second = upright(m[8])
  if (first !== null && first === second) return null
  const [lat, lon] = first === false || second === true ? [value(5), value(1)] : [value(1), value(5)]
  return Math.abs(lat) > 90 || Math.abs(lon) > 180 ? null : [Math.round(lat * 100) / 100, Math.round(lon * 100) / 100]
}

const zone = async (lat: number, lon: number) => (await import('@photostructure/tz-lookup')).default(lat, lon)

export async function findPlaces(query: string, limit = 6): Promise<Found[]> {
  const q = query.slice(0, 60)
  const spot = coordinates(q)
  if (spot) {
    const [lat, lon] = spot, { db } = await data()
    return [{ name: `${lat}, ${lon}`, lat, lon, tz: await zone(lat, lon), area: `near ${closest(db, lat, lon)!.name}` }]
  }
  const want = fold(q)
  if (!want) return []
  const { db, keys } = await data()
  // Every way to read the words as a place and then where it is: "san jose | costa rica".
  const words = want.split(' '), cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1)] as const).filter(([head]) => head.length > 1)
  const inside = (i: number, tail: string[]) => {
    const country = db.co[db.c[i]], area = fold(`${db.re[db.r[i]].join(' ')} ${country} ${NICK[country] ?? ''} city`).split(' ')
    return tail.every((w) => area.some((x) => x.startsWith(w)))
  }
  // Whole names, then names that start so, then a name with its area, then a later word of a name.
  const ranks: number[][] = [[], [], [], [], []]
  for (let i = 0; i < keys.length; i++) {
    let rank = 5
    for (const k of keys[i]) {
      if (k === want) rank = 0
      else if (k.startsWith(want)) rank = Math.min(rank, 1)
      else if (k.includes(` ${want}`)) rank = Math.min(rank, 3)
      else for (const [head, tail] of cuts) if ((k.startsWith(head) || k.includes(` ${head}`)) && inside(i, tail)) rank = Math.min(rank, k === head ? 2 : 4)
    }
    // Rows are already sorted by population.
    if (rank < 5 && ranks[rank].length < limit) ranks[rank].push(i)
  }
  const rows = ranks.flat().slice(0, limit), places = rows.map((i) => at(db, i))
  // A smaller town can share its name with one that is not listed, and some would look the same here. Their distance from a big city tells which it is.
  return places.map((p, k) => {
    const row = rows[k], mine = db.c[row], largest = db.c.indexOf(mine)
    if ((row < 5000 || db.r[row]) && !places.some((o, j) => j !== k && o.name === p.name && o.area === p.area)) return p
    const by = closest(db, p.lat, p.lon, (i) => i < 1000 && i < row && db.c[i] === mine) ?? closest(db, p.lat, p.lon, (i) => i === largest && i !== row)
    return by ? { ...p, area: `${by.km} km from ${by.name}, ${p.area}` } : p
  })
}

export async function nearest(lat: number, lon: number): Promise<Place> {
  const { db } = await data()
  const { area: _, km: __, ...place } = closest(db, lat, lon)!
  return place
}

/** Where the device is, to about a kilometre. Only call from something the user pressed. */
export async function here(): Promise<Place> {
  if (!globalThis.navigator?.geolocation) throw new Error('This browser cannot tell where you are. Type a place instead.')
  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, (e) => reject(new Error(e.code === 1
      ? 'Location is switched off for this page. Type a place instead.'
      : 'Your location could not be found. Type a place instead.')), { enableHighAccuracy: false, timeout: 10000 })
  })
  const lat = Math.round(pos.coords.latitude * 100) / 100
  const lon = Math.round(pos.coords.longitude * 100) / 100
  const near = await nearest(lat, lon)
  return { name: `near ${near.name}`, lat, lon, tz: await zone(lat, lon) }
}
