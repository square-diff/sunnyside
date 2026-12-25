import { test } from 'node:test'
import assert from 'node:assert/strict'
import db from '../src/data/cities.ts'
import { findPlaces, here, nearest } from '../src/places.ts'
import { PLANTS, suits } from '../src/plants.ts'
import { aim } from '../src/sensors.ts'

test('every city entry is complete and its time zone is known', () => {
  for (const tz of db.tz) new Intl.DateTimeFormat('en', { timeZone: tz })
  for (const col of [db.lat, db.lon, db.t, db.c, db.r]) assert.equal(col.length, db.n.length)
  assert.ok(db.t.every((i) => db.tz[i]) && db.c.every((i) => db.co[i]) && db.r.every((i) => db.re[i]))
  assert.ok(JSON.stringify(db).length < 800_000)
})

test('search ignores accents and case, biggest first', async () => {
  for (const q of ['zurich', 'ZÜRICH', 'züri']) assert.equal((await findPlaces(q))[0].area, 'Switzerland')
  for (const q of ['munich', 'münchen', 'köln', 'cologne', 'geneva', 'seville', 'gothenburg', 'lodz', 'bangalore', 'nyc']) assert.ok((await findPlaces(q)).length, q)
  assert.equal((await findPlaces('london'))[0].area, 'United Kingdom')
  assert.equal((await findPlaces('paulo')).some((p) => p.tz === 'America/Sao_Paulo'), true) // word prefix
  assert.equal((await findPlaces('san', 3)).length, 3)
  assert.deepEqual(await findPlaces('  '), [])
  assert.deepEqual(await findPlaces('qqqqzz'), [])
})

const first = async (q: string) => { const [p] = await findPlaces(q); return p && `${p.name}, ${p.area}` }

test('a country or state narrows the search', async () => {
  for (const [q, want] of Object.entries({
    'Paris, France': 'Paris, France', 'paris texas': 'Paris, Texas, United States', 'London UK': 'London, United Kingdom', 'london, on': 'London, Ontario, Canada', 'Boston, MA': 'Boston, Massachusetts, United States',
    'portland maine': 'Portland, Maine, United States', 'new york usa': 'New York City, New York, United States', 'san jose costa rica': 'San José, Costa Rica', 'perth wa': 'Perth, Western Australia, Australia', 'quebec city': 'Québec, Quebec, Canada', 'istanbul turkey': 'Istanbul, Türkiye',
  })) assert.equal(await first(q), want, q)
  assert.equal(await first('paris japan'), undefined)
})

test('whole names come first, however they are spelled', async () => {
  for (const [q, want] of Object.entries({
    bath: 'Bath, United Kingdom', leh: 'Leh, 255 km from Srinagar, India', manali: 'Manali, 9 km from Chennai, India', dehradun: 'Dehradun, India', 'dehra dun': 'Dehradun, India', galway: 'Galway, 186 km from Dublin, Ireland', gaillimh: 'Galway, 186 km from Dublin, Ireland', limerick: 'Limerick, Ireland', valletta: 'Valletta, 5 km from Birkirkara, Malta', ulaanbaatar: 'Ulaanbaatar, Mongolia',
    koeln: 'Cologne, Germany', muenchen: 'Munich, Germany', zuerich: 'Zürich, Switzerland', xian: 'Xi’an, China', 'washington dc': 'Washington, D.C., District of Columbia, United States', 'Washington, D.C.': 'Washington, D.C., District of Columbia, United States', 'st petersburg': 'Saint Petersburg, Russia', 'saint louis': 'St. Louis, Missouri, United States',
  })) assert.equal(await first(q), want, q)
})

test('no two results read the same', async () => {
  const seen = new Map<string, number>()
  db.n.forEach((n, i) => { const k = `${n}|${db.c[i]}|${db.r[i]}`; seen.set(k, (seen.get(k) ?? 0) + 1) })
  const twins = [...seen].filter(([, c]) => c > 1)
  assert.ok(twins.length > 50)
  for (const [k] of twins) {
    const rows = (await findPlaces(k.split('|')[0], 12)).map((p) => p.name + p.area)
    assert.equal(new Set(rows).size, rows.length, k)
  }
})

test('coordinates and nearest', async () => {
  for (const q of ['38.72 -9.14', '38,72 -9,14', '38.72N 9.14W', '9.14w, 38.72n', '38°43′12″N 9°8′24″W', `38°43'12"N 9°8'24"W`, '38.7223° N, 9.1393° W']) assert.equal((await findPlaces(q))[0]?.name, '38.72, -9.14', q)
  assert.equal((await findPlaces('38,72'))[0].name, '38, 72')
  for (const q of ['10N 20N', '38.72', '1' + ' '.repeat(58) + 'x']) assert.deepEqual(await findPlaces(q), [], q)
  // Closer to a Spanish city than to any listed Portuguese one, yet on Lisbon time.
  assert.equal((await findPlaces('38.95, -7.07'))[0].tz, 'Europe/Lisbon')
  const [spot] = await findPlaces('38.72, -9.14')
  assert.deepEqual([spot.name, spot.lat, spot.lon, spot.tz], ['38.72, -9.14', 38.72, -9.14, 'Europe/Lisbon'])
  assert.deepEqual(await findPlaces('95, 10'), [])
  assert.equal((await nearest(41.15, -8.62)).name, 'Porto')
  await assert.rejects(here(), /Type a place/)
})

test('plants by light', () => {
  assert.ok(PLANTS.every((p) => p.min < p.best && p.best < p.max))
  const sunny = suits(30, 14)
  assert.ok(sunny.thrives.some((p) => p.name === 'Tomatoes'))
  // Too much light is not coping either.
  assert.ok(![...sunny.thrives, ...sunny.copes].some((p) => p.name === 'Cast iron plants'))
  assert.ok(suits(6, 2).copes.some((p) => p.name === 'Snake plants'))
  assert.deepEqual(suits(0, 0), { thrives: [], copes: [] })
})

test('where the back camera points', () => {
  const check = (a: number, b: number, heading: number | null, tilt: number) => {
    const got = aim(a, b, 0)
    if (heading !== null) assert.ok(Math.abs(((got.heading - heading + 540) % 360) - 180) < 1e-6, `heading ${got.heading}`)
    assert.ok(Math.abs(got.tilt - tilt) < 1e-6, `tilt ${got.tilt}`)
  }
  check(0, 0, null, -90) // flat, face up
  check(0, 90, 0, 0) // upright, facing north
  check(270, 90, 90, 0) // turned east
  check(0, 120, 0, 30) // tipped to look up
  const rolled = aim(90, 0, -90) // on its side (landscape), camera north
  assert.ok(Math.abs(rolled.tilt) < 1e-6 && Math.min(rolled.heading, 360 - rolled.heading) < 1e-6)
})
