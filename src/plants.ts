// Daily light needs in mol/m²/day (DLI): min to get by, best to do well, max before it is too much.
// Anchored on university extension figures, the rest rounded judgement from the same bands:
//   Purdue HO-238-W (measuring DLI) and HO-303-W (ferns about 4, vegetable transplants 10-12, lettuce 15-17, tomatoes 20-30)
//   https://www.extension.purdue.edu/extmedia/ho/ho-238-w.pdf
//   Michigan State University floriculture DLI table and urban agriculture series (herbs and greens 12+, fruiting crops 15+)
//   https://www.canr.msu.edu/floriculture/uploads/files/Urban-Ag-Series-Part-2.pdf
//   Virginia Tech SPES-720, https://pubs.ext.vt.edu/SPES/spes-720/spes-720.html
// They are guides: varieties differ, and many plants last a long while below "min" without growing.

export interface Plant { name: string; min: number; best: number; max: number; edible: boolean }

const p = (name: string, min: number, best: number, max: number, edible = false): Plant => ({ name, min, best, max, edible })

export const PLANTS: Plant[] = [
  p('Cast iron plants', 1, 3, 8),
  p('Snake plants', 2, 6, 25),
  p('ZZ plants', 1.5, 5, 12),
  p('Pothos', 2, 5, 12),
  p('Peace lilies', 2, 5, 10),
  p('Parlour palms', 2, 5, 10),
  p('Boston ferns', 3, 5, 10),
  p('Heartleaf philodendrons', 2, 5, 12),
  p('Spider plants', 3, 7, 15),
  p('Monsteras', 3, 8, 15),
  p('Moth orchids', 3, 6, 10),
  p('Rubber plants', 4, 10, 20),
  p('Aloes', 6, 14, 35),
  p('Jade plants', 6, 14, 35),
  p('Pelargoniums', 8, 15, 35),
  p('Petunias', 10, 16, 40),
  p('Lavender', 12, 20, 45),
  p('Mint', 8, 13, 25, true),
  p('Parsley', 8, 13, 30, true),
  p('Lettuces', 10, 15, 20, true),
  p('Basil', 10, 16, 35, true),
  p('Rosemary', 12, 18, 45, true),
  p('Thyme', 12, 18, 45, true),
  p('Strawberries', 12, 18, 35, true),
  p('Chillies', 15, 22, 45, true),
  p('Tomatoes', 15, 22, 45, true),
]

/** What a spot suits, judged half way between an all-clear and an all-grey sky. */
export function suits(clear: number, grey: number): { thrives: Plant[]; copes: Plant[] } {
  const light = (clear + grey) / 2
  const thrives = PLANTS.filter((x) => light >= x.best && light <= x.max)
  return { thrives, copes: PLANTS.filter((x) => light > x.min && light <= x.max && !thrives.includes(x)) }
}
