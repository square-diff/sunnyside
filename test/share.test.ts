import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PRESETS, preset, type Scene } from '../src/engine/index.ts'
import { clean, fromLink, toLink } from '../src/share.ts'
import { last, load, remember, save } from '../src/saved.ts'

const place = { name: 'São Paulo', lat: -23.56, lon: -46.63, tz: 'America/Sao_Paulo' }
const bare = (s: Scene | null) => s && JSON.parse(JSON.stringify(s, (k, v) => (k === 'id' ? undefined : typeof v === 'number' ? Math.round(v * 10) / 10 : v)))
const base = () => preset(PRESETS[0].id, place)
const link = (json: string) => '#1.' + Buffer.from(json).toString('base64url')

test('every preset survives a round trip', () => {
  for (const { id } of PRESETS) {
    const s = preset(id, place)
    s.skyline = Array.from({ length: 72 }, (_, i) => i)
    assert.deepEqual(bare(clean(s)), bare(s), `clean ${id}`)
    assert.deepEqual(bare(fromLink(toLink(s))), bare(s), `link ${id}`)
    assert.match(toLink(s), /^#1\.[\w-]+$/)
  }
})

test('numbers are clamped or refused, strings trimmed, extra keys dropped', () => {
  const s = clean({ ...base(), w: 1e99, h: -5, facing: -90, up: 1e9, name: 'a\u202e\u0000b' + 'x'.repeat(1e6), extra: 1 })!
  assert.deepEqual([s.w, s.h, s.facing, s.up, s.name.length], [30, 2, 270, 500, 60])
  assert.ok(s.name.startsWith('abx') && !('extra' in s))
  const many = clean({ ...base(), openings: Array(99).fill({ wall: 'front', x: 99, w: 99, sill: 99, h: 1, shade: 0 }) })!
  assert.equal(many.openings.length, 12)
  assert.deepEqual([many.openings[0].x, many.openings[0].w, many.openings[0].sill], [0, many.w, many.h - 1])
  for (const patch of [{ w: NaN }, { w: Infinity }, { w: '4' }, { space: 'cave' }, { openings: {} }, { blocks: [null] }, { skyline: [1] }, { skyline: undefined }, { place: { ...place, tz: 'Mars/Olympus' } }, { desk: null }])
    assert.equal(clean({ ...base(), ...patch }), null, JSON.stringify(patch))
  for (const v of [null, undefined, 1, 'x', [], {}, { get w(): number { throw new Error() } }]) assert.equal(clean(v), null)
})

test('hostile links', () => {
  const good = toLink(base())
  for (const bad of ['', '#', '#1.', '#2.abc', good.slice(0, -7), '#1.!!!!', link('not json'), link('{}'), link('[1,2]'), link('{"__proto__":{"a":1}}'), '#1.' + 'A'.repeat(1 << 20)])
    assert.equal(fromLink(bad), null, bad.slice(0, 40))
  const json = Buffer.from(good.slice(3), 'base64url').toString()
  const polluted = fromLink(link(json.replace('[', '[{"__proto__":{"polluted":1}},').replace(/^\[(\{[^}]*\}\}),/, '[')))
  assert.ok(polluted)
  assert.equal(({} as { polluted?: number }).polluted, undefined)
  assert.equal(clean(JSON.parse('{"__proto__":{"w":4}}')), null)
})

test('saving, with good, broken and hostile storage', () => {
  const g = globalThis as { localStorage?: unknown }
  const map = new Map<string, string>()
  const fake = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
  Object.defineProperty(g, 'localStorage', { value: fake, configurable: true, writable: true })
  assert.deepEqual([load(), last()], [[], null])
  assert.ok(save(Array.from({ length: 40 }, base)) && remember(base()))
  assert.equal(load().length, 30)
  assert.deepEqual(bare(last()), bare(clean(base())))
  map.set('sunnyside:saved', '[{"w":1},null]')
  map.set('sunnyside:last', '{broken')
  assert.deepEqual([load(), last()], [[], null])
  const fail = () => { throw new Error('quota') }
  g.localStorage = { getItem: fail, setItem: fail }
  assert.deepEqual([load(), last(), save([base()]), remember(base())], [[], null, false, false])
})
