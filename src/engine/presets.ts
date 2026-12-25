import type { Block, Opening, Place, Scene } from './types.ts'

export const PRESETS = [
  { id: 'studio', label: 'One-sided room', note: 'Windows on one wall, a street in front' },
  { id: 'corner', label: 'Corner room', note: 'Windows on two walls' },
  { id: 'balcony', label: 'Balcony', note: 'A wall behind, another balcony above' },
  { id: 'garden', label: 'Garden', note: 'A house, a fence and a tree' },
] as const

export function preset(id: (typeof PRESETS)[number]['id'], place: Place): Scene {
  let n = 0
  const win = (wall: Opening['wall'], x: number, w: number, sill: number, h: number): Opening => ({ id: `o${++n}`, wall, x, w, sill, h, shade: 0 })
  const block = (kind: Block['kind'], x: number, z: number, w: number, d: number, y0: number, h: number): Block => ({ id: `b${++n}`, kind, x, z, w, d, y0, h })
  const base = {
    name: PRESETS.find((p) => p.id === id)!.label, place, facing: place.lat >= 0 ? 205 : 25,
    space: 'room' as Scene['space'], h: 2.7, up: 9, openings: [] as Opening[], skyline: null,
  }
  if (id === 'studio') return {
    ...base, w: 4.6, d: 5.4, openings: [win('front', -1, 1.7, 0, 2.3), win('front', 1.2, 1.2, 0.8, 1.5)],
    blocks: [block('building', -7, -19, 13, 9, -9, 13), block('building', 9, -20, 11, 9, -9, 17)], desk: { x: -0.6, z: -0.9, turn: 0 },
  }
  if (id === 'corner') return {
    ...base, w: 5, d: 4.6, openings: [win('front', 0, 2, 0.7, 1.6), win('right', 0.2, 1.4, 0.7, 1.6)],
    blocks: [block('building', 2, -22, 16, 10, -9, 14), block('tree', 9, 1, 5, 5, -7, 9)], desk: { x: -0.8, z: 0.4, turn: 0 },
  }
  if (id === 'balcony') return {
    ...base, space: 'open', w: 3.8, d: 1.6, h: 2.6,
    blocks: [block('wall', 0, 0.95, 9, 0.3, -9, 18), block('slab', 0, 0, 3.8, 1.6, 2.6, 0.2), block('building', -6, -20, 14, 9, -9, 14)], desk: { x: 0.4, z: 0.3, turn: 0 },
  }
  return {
    ...base, space: 'open', w: 9, d: 7, up: 0,
    blocks: [block('building', 0, 7.7, 10, 8, 0, 6), block('wall', -4.6, 0, 0.15, 7, 0, 1.8), block('wall', 4.6, 0, 0.15, 7, 0, 1.8), block('tree', 2.8, -5.4, 3.2, 3.2, 1.6, 4)], desk: { x: -1, z: 1, turn: 0 },
  }
}
