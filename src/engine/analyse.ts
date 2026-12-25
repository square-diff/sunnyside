import { hole, reach, underSkyline, type Hole } from './light.ts'
import { instant, sunAt, toward } from './sun.ts'
import { DAYS, SLOTS, type Desk, type DeskAdvice, type DeskReport, type Report, type Scene, type Season, type ShadeAdvice, type Sun, type Vec } from './types.ts'

/** Share of light and of heat that ordinary double glazing lets in, straight on. */
const GLASS = 0.75
const GAIN = 0.6
/** Plant-usable light in one joule of daylight, µmol. */
const PAR = 2.06
/** Weeks from the longest day to the hottest ones. */
const LAG = 4
const HOUR = 1 / 6
const WORK: [number, number] = [54, 108] // 9:00 to 18:00

/** Glass turns away more light the flatter it comes in. */
const slant = (cos: number) => Math.max(0, 1 - 0.1 * (1 / Math.max(cos, 0.05) - 1))

/** Clear-sky strength in W/m²: straight from the sun (Meinel), and from the sky on level ground (Haurwitz less the direct part). */
export function clearSky(alt: number) {
  if (alt <= 0) return { beam: 0, sky: 0, all: 0 }
  const up = Math.sin(alt * Math.PI / 180)
  const air = 1 / (up + 0.50572 * (alt + 6.07995) ** -1.6364)
  const all = 1098 * up * Math.exp(-0.059 / up)
  // The two models cross near the horizon, so the direct part never exceeds nine tenths of the total.
  const beam = Math.min(1353 * 0.7 ** (air ** 0.678), 0.9 * all / up)
  return { beam, sky: all - beam * up, all }
}

/** Every sun position of the year that is above the horizon, week by week. */
function year(s: Scene) {
  const suns: { week: number; slot: number; sun: Sun }[] = []
  for (let week = 0; week < DAYS; week++) for (let slot = 0; slot < SLOTS; slot++) {
    const sun = sunAt(s.place, s.facing, instant(s.place.tz, week, slot))
    if (sun.alt > 0) suns.push({ week, slot, sun })
  }
  return suns
}

/** Weeks within `half` weeks of the longest day (or the shortest). Warmth trails the sun, so heat asks for a `lag`. */
export function near(lat: number, season: 'summer' | 'winter', week: number, half: number, lag = 0) {
  const mid = ((lat >= 0 === (season === 'summer') ? 24.6 : 50.7) + lag) % 52.14
  const gap = Math.abs(week - mid)
  return Math.min(gap, 52.14 - gap) <= half
}

/** Directions spread evenly over a level surface's view of the sky, weighted by how much each one lights it. */
const DOME: Vec[] = Array.from({ length: 800 }, (_, i) => {
  const y = Math.sqrt(1 - (i + 0.5) / 800), r = Math.sqrt(1 - y * y), a = i * 2.399963
  return { x: r * Math.cos(a), y, z: r * Math.sin(a) }
})
const EVEN: Vec[] = Array.from({ length: 400 }, (_, i) => {
  const y = (i + 0.5) / 400, r = Math.sqrt(1 - y * y), a = i * 2.399963
  return { x: r * Math.cos(a), y, z: r * Math.sin(a) }
})

/** Share of the open sky's light that reaches a level spot: under an even clear sky, and under a grey one that is brighter overhead. */
function skyShare(s: Scene, holes: Hole[], dome: Vec[], x: number, y: number, z: number) {
  let clear = 0, grey = 0
  for (const d of dome) if (reach(s, holes, x, y, z, d) >= 0) { clear++; grey += (1 + 2 * d.y) * 3 / 7 }
  return { clear: clear / DOME.length, grey: grey / DOME.length }
}

const openSky = (s: Scene, dirs: Vec[]) => dirs.filter((d) => !underSkyline(s, d))
const holesOf = (s: Scene) => s.space === 'room' ? s.openings.map((o) => hole(s, o)) : []

export function analyse(s: Scene): Report {
  const size = Math.max(0.25, Math.sqrt(s.w * s.d / 600))
  const nx = Math.max(4, Math.round(s.w / size)), nz = Math.max(4, Math.round(s.d / size)), n = nx * nz
  const xs = Array.from({ length: n }, (_, i) => ((i % nx + 0.5) / nx - 0.5) * s.w)
  const zs = Array.from({ length: n }, (_, i) => ((Math.floor(i / nx) + 0.5) / nz - 0.5) * s.d)
  const holes = holesOf(s), glass = s.space === 'room'
  const suns = year(s)

  const carpet = new Float32Array(DAYS * SLOTS).fill(-1)
  const hours: Record<Season, Float32Array> = { summer: new Float32Array(n), winter: new Float32Array(n), year: new Float32Array(n) }
  const light = { clear: new Float32Array(n), grey: new Float32Array(n) }
  const daily = new Float32Array(DAYS)
  const count = { summer: 0, winter: 0, grow: 0 }
  const summer: boolean[] = [], winter: boolean[] = [], grow: boolean[] = []
  for (let w = 0; w < DAYS; w++) {
    count.summer += +(summer[w] = near(s.place.lat, 'summer', w, 6.6))
    count.winter += +(winter[w] = near(s.place.lat, 'winter', w, 6.6))
    count.grow += +(grow[w] = near(s.place.lat, 'summer', w, 13))
  }

  let skySum = 0, allSum = 0
  for (const { week, slot, sun } of suns) {
    const at = week * SLOTS + slot, d = sun.dir
    const power = clearSky(sun.alt)
    if (grow[week]) { skySum += power.sky; allSum += power.all }
    carpet[at] = 0
    if (underSkyline(s, d) || (glass && !holes.some((k) => d.x * k.ox + d.z * k.oz > 0))) continue
    const seen = holes.map((k) => slant(d.x * k.ox + d.z * k.oz) * GLASS)
    let lit = 0
    for (let i = 0; i < n; i++) {
      const via = reach(s, holes, xs[i], 0, zs[i], d)
      if (via < 0) continue
      lit++
      hours.year[i] += HOUR / DAYS
      if (summer[week]) hours.summer[i] += HOUR / count.summer
      if (winter[week]) hours.winter[i] += HOUR / count.winter
      if (grow[week]) light.clear[i] += power.beam * d.y * (glass ? seen[via] : 1)
    }
    carpet[at] = lit / n
    if (lit) daily[week] += HOUR
  }

  const dome = openSky(s, DOME), pass = glass ? GLASS : 1
  const toMoles = PAR * 600 / 1e6 / count.grow
  for (let i = 0; i < n; i++) {
    const share = skyShare(s, holes, dome, xs[i], 0, zs[i])
    light.clear[i] = (light.clear[i] + share.clear * skySum * pass) * toMoles
    // Thick cloud lets about a quarter of clear-sky light down, all of it scattered.
    light.grey[i] = share.grey * allSum * 0.25 * pass * toMoles
  }

  return { nx, nz, carpet, hours, light, daily, ...gain(s, suns), dark: gap(daily), desk: deskReport(s, s.desk, suns) }
}

/** Longest run of weeks without sun, going around the new year. */
function gap(daily: Float32Array): Report['dark'] {
  if (daily.every((v) => v === 0)) return { from: 0, weeks: DAYS }
  let best = { from: 0, weeks: 0 }, run = 0
  for (let i = 0; i < DAYS * 2; i++) {
    run = daily[i % DAYS] ? 0 : run + 1
    if (run > best.weeks) best = { from: (i - run + 1) % DAYS, weeks: run }
  }
  return best.weeks ? best : null
}

/** Sun heat through the glass on clear days: kWh per week's typical day, and the worst moment of the summer. */
function gain(s: Scene, suns: ReturnType<typeof year>) {
  const heat = new Float32Array(DAYS), peak = { watts: 0, week: 0, slot: 0 }
  if (s.space === 'open') return { heat, peak }
  const holes = holesOf(s), sky = openSky(s, EVEN)
  const panes = holes.map((k, i) => {
    const spots = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((u) => [0.1, 0.3, 0.5, 0.7, 0.9].map((v) => {
      const across = k.mid + (u * 2 - 1) * k.half, inside = k.near - 1e-4
      return { x: k.ox * inside + k.rx * across, y: k.lo + v * (k.hi - k.lo), z: k.oz * inside + k.rz * across }
    }))
    const open = (d: Vec) => spots.filter((p) => reach(s, [k], p.x, p.y, p.z, d) >= 0).length / spots.length
    let share = 0
    for (const d of sky) { const cos = d.x * k.ox + d.z * k.oz; if (cos > 0) share += cos * open(d) }
    // On an even sky an upright pane gets half of what level ground does, less whatever is in the way.
    return { k, open, area: s.openings[i].w * s.openings[i].h, sky: share * 2 / EVEN.length }
  })
  for (const { week, slot, sun } of suns) {
    const p = clearSky(sun.alt), hidden = underSkyline(s, sun.dir)
    let watts = 0
    for (const { k, open, area, sky } of panes) {
      const cos = sun.dir.x * k.ox + sun.dir.z * k.oz
      if (cos > 0 && !hidden) watts += area * GAIN * slant(cos) * cos * p.beam * open(sun.dir)
      // Plus a fifth of all light bouncing up off the ground.
      watts += area * GAIN * (p.sky * sky + 0.2 * p.all * 0.5)
    }
    heat[week] += watts * HOUR / 1000
    if (watts > peak.watts && near(s.place.lat, 'summer', week, 6.6, LAG)) Object.assign(peak, { watts, week, slot })
  }
  return { heat, peak }
}

const EYES = Math.cos(60 * Math.PI / 180)

function glare(s: Scene, holes: Hole[], desk: Desk, d: Vec) {
  const look = toward(desk.turn, 0)
  const ahead = d.x * look.x + d.z * look.z
  const eyes = ahead > EYES && reach(s, holes, desk.x, 1.2, desk.z, d) >= 0
  // The screen faces you, so only light from behind you lands on it.
  const screen = ahead < -0.1 && [-0.25, 0, 0.25].some((u) => reach(s, holes, desk.x + look.x * 0.7 - look.z * u, 1.1, desk.z + look.z * 0.7 + look.x * u, d) >= 0)
  return { eyes, screen }
}

export function deskReport(s: Scene, desk: Desk, suns = year(s)): DeskReport {
  const holes = holesOf(s), weeks = Array.from({ length: DAYS }, () => [] as number[])
  let eyes = 0, screen = 0
  for (const { week, slot, sun } of suns) {
    if (slot < WORK[0] || slot >= WORK[1] || underSkyline(s, sun.dir)) continue
    const g = glare(s, holes, desk, sun.dir)
    eyes += +g.eyes
    screen += +g.screen
    if (g.eyes || g.screen) weeks[week].push(slot)
  }
  const most = weeks.reduce((a, w, i) => w.length > weeks[a].length ? i : a, 0), at = weeks[most]
  const scale = HOUR * 365 / DAYS
  return { eyes: eyes * scale, screen: screen * scale, worst: at.length ? { week: most, slot: at[at.length >> 1] } : null }
}

/** Tries spots half a metre apart facing each wall: least glare first, then the most daylight. */
export function adviseDesk(s: Scene): DeskAdvice {
  const holes = holesOf(s), all = year(s), dome = openSky(s, DOME).filter((_, i) => i % 4 === 0)
  const suns = all.filter(({ week, slot, sun }) => week % 2 === 0 && slot % 2 === 0 && slot >= WORK[0] && slot < WORK[1] && !underSkyline(s, sun.dir))
  const line = (size: number) => { const free = Math.max(0, size - 1), n = Math.min(12, Math.floor(free / 0.5)); return Array.from({ length: n + 1 }, (_, i) => n ? (i / n - 0.5) * free : 0) }
  let best: Desk | null = null, low = Infinity
  for (const x of line(s.w)) for (const z of line(s.d)) {
    const day = Math.min(0.1, skyShare(s, holes, dome, x, 0.75, z).clear * 4)
    for (const turn of [0, 90, 180, 270]) {
      const look = toward(turn, 0)
      if (Math.abs(x + look.x) > s.w / 2 || Math.abs(z + look.z) > s.d / 2) continue
      let score = -200 * day
      for (const { sun } of suns) {
        const g = glare(s, holes, { x, z, turn }, sun.dir)
        score += (+g.eyes + 0.7 * +g.screen) * HOUR * 4 * 365 / DAYS
        if (score > low) break
      }
      if (score < low) { low = score; best = { x, z, turn } }
    }
  }
  const desk = best ?? { ...s.desk }
  return { desk, report: deskReport(s, desk, all) }
}

/** The shade depth that keeps out the most summer heat for the least winter sun. */
export function adviseShade(s: Scene): ShadeAdvice {
  const none = { depth: 0, summerCut: 0, winterLoss: 0 }
  if (s.space === 'open' || !s.openings.length) return none
  const all = year(s), hot = all.filter((a) => near(s.place.lat, 'summer', a.week, 6.6, LAG)), cold = all.filter((a) => near(s.place.lat, 'winter', a.week, 6.6, LAG))
  const at = (depth: number) => {
    const shaded = { ...s, openings: s.openings.map((o) => ({ ...o, shade: depth })) }
    const sum = (suns: typeof all) => gain(shaded, suns).heat.reduce((a, b) => a + b, 0)
    return { hot: sum(hot), cold: sum(cold) }
  }
  const bare = at(0)
  let best = none, top = 0.05 // anything less is not worth building
  for (let depth = 0.2; depth < 1.55; depth += 0.1) {
    const now = at(depth), summerCut = 1 - now.hot / bare.hot, winterLoss = bare.cold ? 1 - now.cold / bare.cold : 0
    // These are clear days, and winter has fewer of them, so its sun counts for a little less. Deeper shades cost more to build.
    const worth = summerCut - 0.7 * winterLoss - 0.06 * depth
    if (worth > top) { top = worth; best = { depth: Math.round(depth * 10) / 10, summerCut, winterLoss } }
  }
  return best
}
