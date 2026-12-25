import assert from 'node:assert/strict'
import test from 'node:test'
import { adviseDesk, adviseShade, analyse, daylight, instant, isLit, patches, preset, sunAt, wallClock, SLOTS, type Scene, type Sun, type Vec } from '../src/engine/index.ts'
import { clearSky } from '../src/engine/analyse.ts'
import { toward } from '../src/engine/sun.ts'
import { CLEAR, RISE, SUN } from './reference.ts'

const lisbon = { name: 'Lisbon', lat: 38.72, lon: -9.14, tz: 'Europe/Lisbon' }
const bare = (over: Partial<Scene> = {}): Scene => ({
  ...preset('studio', lisbon), w: 4, d: 6, h: 3, facing: 180, blocks: [], skyline: null,
  openings: [{ id: 'a', wall: 'front', x: 0, w: 2, sill: 0, h: 2, shade: 0 }], ...over,
})
const sunFrom = (bearing: number, alt: number): Sun => ({ az: 0, alt, dir: toward(bearing, alt) })
const area = (p: Vec[]) => Math.abs(p.reduce((a, v, i) => { const q = p[(i + 1) % p.length]; return a + v.x * q.z - q.x * v.z }, 0)) / 2
const inside = (poly: Vec[], x: number, z: number) => {
  const side = poly.map((a, i) => { const b = poly[(i + 1) % poly.length]; return (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x) })
  return side.every((v) => v > 0) || side.every((v) => v < 0)
}

test('sun position agrees with NREL SPA to 0.03 degrees', () => {
  for (const [lat, lon, ms, az, alt] of SUN) {
    if (alt < -0.5) continue
    const s = sunAt({ lat, lon }, 0, ms)
    const off = Math.abs(((s.az - az + 540) % 360) - 180) * Math.cos(alt * Math.PI / 180)
    assert.ok(Math.abs(s.alt - alt) < 0.03 && off < 0.03, `${lat},${lon} ${new Date(ms).toISOString()}: ${s.az} ${s.alt} not ${az} ${alt}`)
  }
})

test('sunrise and sunset agree with SPA to 5 minutes, across clock changes and polar days', () => {
  for (const [tz, lat, lon, date, rise, set] of RISE) {
    const week = (Date.parse(date) - Date.UTC(2026, 0, 1)) / 86_400_000 / 7
    // daylight() uses this year; the sun moves by well under a minute between years at the same date.
    const d = daylight({ name: '', tz, lat, lon }, week)
    if (rise === null) { assert.ok(d.up && d.rise === null, `${tz} ${date} should have no night`); continue }
    assert.ok(Math.abs(d.rise! - rise) < 0.5 && Math.abs(d.set! - set!) < 0.5, `${tz} ${date}: ${d.rise} ${d.set} not ${rise} ${set}`)
  }
})

test('clear-sky light follows Haurwitz and never exceeds what arrives', () => {
  for (const [alt, all] of CLEAR) assert.ok(Math.abs(clearSky(alt).all - all) < 1)
  for (let alt = 0.1; alt < 90; alt += 0.5) { const c = clearSky(alt); assert.ok(c.sky >= 0 && c.beam >= 0 && c.beam < 1100, `${alt}`) }
})

test('local time survives a round trip, half-hour zones and clock changes included', () => {
  for (const tz of ['Europe/Lisbon', 'Asia/Kolkata', 'America/New_York', 'Australia/Lord_Howe', 'Pacific/Chatham', 'UTC'])
    for (let day = 0; day < 365; day += 3) for (const slot of [30, 75.5, 140]) {
      const back = wallClock(tz, instant(tz, day / 7, slot))
      assert.ok(Math.abs(back.week * 7 - day) < 1e-6 && Math.abs(back.slot - slot) < 0.11, `${tz} ${day} ${slot} ${JSON.stringify(back)}`)
    }
})

test('a 2 m door in a 0.2 m wall with the sun at 45 degrees lights 1.8 m of floor', () => {
  const [p] = patches(bare(), sunFrom(0, 45))
  assert.ok(Math.abs(area(p.poly) - 2 * 1.8) < 1e-6)
  assert.equal(isLit(bare(), { x: 0, y: 0, z: -3 + 1.79 }, toward(0, 45)), true)
  assert.equal(isLit(bare(), { x: 0, y: 0, z: -3 + 1.81 }, toward(0, 45)), false)
})

test('a 0.5 m shade takes 0.5 m off that patch', () => {
  const s = bare(); s.openings[0].shade = 0.5
  assert.ok(Math.abs(area(patches(s, sunFrom(0, 45))[0].poly) - 2 * 1.3) < 1e-6)
  assert.equal(isLit(s, { x: 0, y: 0, z: -3 + 1.29 }, toward(0, 45)), true)
  assert.equal(isLit(s, { x: 0, y: 0, z: -3 + 1.31 }, toward(0, 45)), false)
})

test('drawn patches and traced rays agree on every wall and angle', () => {
  let lit = 0
  for (const wall of ['front', 'right', 'back', 'left'] as const) for (let b = 0; b < 360; b += 17) for (const alt of [8, 25, 50, 75]) {
    const s = bare({ openings: [{ id: 'a', wall, x: 0.4, w: 1.3, sill: 0.6, h: 1.5, shade: 0 }] })
    const sun = sunFrom(b, alt), polys = patches(s, sun)
    for (let x = -1.95; x < 2; x += 0.31) for (let z = -2.95; z < 3; z += 0.31) {
      const ray = isLit(s, { x, y: 0, z }, sun.dir)
      assert.equal(polys.some((p) => inside(p.poly, x, z)), ray, `${wall} ${b} ${alt} ${x} ${z}`)
      lit += +ray
    }
  }
  assert.ok(lit > 500)
})

test('buildings, skyline and the wrong side of the house all stop the sun', () => {
  const p = { x: 0, y: 0, z: -2.5 }, d = toward(0, 30)
  assert.equal(isLit(bare(), p, d), true)
  assert.equal(isLit(bare({ blocks: [{ id: 'b', kind: 'building', x: 0, z: -20, w: 10, d: 5, y0: 0, h: 12 }] }), p, d), false)
  assert.equal(isLit(bare({ blocks: [{ id: 'b', kind: 'building', x: 0, z: -20, w: 10, d: 5, y0: 0, h: 8 }] }), p, d), true)
  assert.equal(isLit(bare({ skyline: Array(72).fill(31) }), p, d), false)
  assert.equal(isLit(bare({ skyline: Array(72).fill(29) }), p, d), true)
  // A hill in the south hides the sun from a south window, and is not in the way of an east one.
  const hill = Array.from({ length: 72 }, (_, i) => (i > 30 && i < 42 ? 60 : 0))
  assert.equal(isLit(bare({ facing: 180, skyline: hill }), p, d), false)
  assert.equal(isLit(bare({ facing: 90, skyline: hill }), p, d), true)
  assert.equal(isLit(bare(), p, toward(180, 30)), false)
})

test('a north room in Lisbon has no winter sun, a south room has it every day, and the south flips below the equator', () => {
  const north = analyse(bare({ facing: 0 })), south = analyse(bare())
  assert.ok(north.dark && north.dark.weeks > 20 && Math.max(...north.hours.winter) === 0)
  assert.equal(south.dark, null)
  assert.ok(Math.max(...south.hours.winter) > 5)
  const sydney = analyse(bare({ place: { name: 'Sydney', lat: -33.87, lon: 151.21, tz: 'Australia/Sydney' }, facing: 0 }))
  assert.equal(sydney.dark, null)
  assert.ok(Math.max(...sydney.hours.winter) > 5)
})

test('an open garden gets the whole day, and the carpet adds up', () => {
  const r = analyse(bare({ space: 'open' }))
  const mid = daylight(lisbon, 24)
  assert.ok(Math.abs(r.daily[24] - (mid.set! - mid.rise!) / 6) < 0.35)
  // A clear summer half-year at 39° N gives roughly 45 to 60 mol of plant light a day outdoors.
  assert.ok(r.light.clear[0] > 45 && r.light.clear[0] < 60, String(r.light.clear[0]))
  assert.ok(Math.abs(r.light.grey[0] / r.light.clear[0] - 0.25) < 0.02)
  const noon = r.carpet[24 * SLOTS + 80]
  assert.equal(noon, 1)
  assert.equal(r.carpet[24 * SLOTS], -1)
})

test('best desk is never worse than sitting in the window, and stays in the room', () => {
  const s = bare({ desk: { x: 0, z: -2, turn: 0 } })
  const before = analyse(s).desk, after = adviseDesk(s)
  assert.ok(before.eyes > 100)
  assert.ok(after.report.eyes + after.report.screen < before.eyes / 4)
  assert.ok(Math.abs(after.desk.x) <= 2 && Math.abs(after.desk.z) <= 3)
})

test('a shade on a south window cuts summer more than winter', () => {
  const a = adviseShade(bare({ openings: [{ id: 'a', wall: 'front', x: 0, w: 2, sill: 0.8, h: 1.4, shade: 0 }] }))
  assert.ok(a.depth > 0 && a.summerCut > 0.2 && a.summerCut > a.winterLoss, JSON.stringify(a))
})

test('odd rooms do not break it', () => {
  const pole = { name: 'Pole', lat: 90, lon: 0, tz: 'UTC' }
  for (const s of [bare({ openings: [] }), bare({ place: pole }), bare({ space: 'open', openings: [], place: pole }), bare({ w: 30, d: 1.5 })]) {
    const r = analyse(s)
    for (const a of [r.hours.year, r.light.clear, r.light.grey, r.daily, r.heat]) assert.ok(a.every(Number.isFinite))
    assert.ok(Number.isFinite(adviseDesk(s).desk.x) && Number.isFinite(adviseShade(s).depth))
  }
  assert.equal(analyse(bare({ openings: [] })).dark?.weeks, 53)
})
