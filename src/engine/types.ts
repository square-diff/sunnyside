/**
 * Everything is in metres and degrees, in the room's own frame, seen from inside with your back to the back wall:
 * +x is right, +y is up, -z is out through the front wall. (0,0,0) is the middle of the floor.
 * `facing` is the true compass bearing of -z: 0 north, 90 east, 180 south.
 */
export type Wall = 'front' | 'right' | 'back' | 'left'

export interface Opening {
  id: string
  wall: Wall
  /** Centre, in metres from the middle of the wall. Positive is to the right when you stand inside and look at that wall. */
  x: number
  w: number
  /** Bottom edge above the floor. 0 makes it a glass door. */
  sill: number
  h: number
  /** Depth of a horizontal shade fixed just above the opening, outside. 0 is none. */
  shade: number
}

/** A solid box outside: a building, tree, wall or the balcony above. y0 is its underside relative to this floor and can be negative. */
export interface Block { id: string; kind: 'building' | 'tree' | 'wall' | 'slab'; x: number; z: number; w: number; d: number; y0: number; h: number }

export interface Place { name: string; lat: number; lon: number; /** IANA time zone */ tz: string }

export interface Scene {
  name: string
  place: Place
  facing: number
  /** 'open' is a balcony, terrace or garden: no walls, no ceiling, no glass. */
  space: 'room' | 'open'
  w: number
  d: number
  /** Ceiling height. Ignored when open. */
  h: number
  /** Metres from the street up to this floor. */
  up: number
  openings: Opening[]
  blocks: Block[]
  /** Height in degrees of the skyline every 5°, from true north going clockwise, so it stays put when the room is turned. 72 numbers, or null. */
  skyline: number[] | null
  desk: Desk
}
/** Where you sit. `turn` is the way you look, clockwise from straight out of the front. The screen is 0.7 m in front of you. */
export interface Desk { x: number; z: number; turn: number }

/** Unit vector towards the sun in the room's frame. */
export interface Vec { x: number; y: number; z: number }
export interface Sun { /** true bearing */ az: number; alt: number; dir: Vec }

export const DAYS = 53
export const SLOTS = 144
export type Season = 'summer' | 'winter' | 'year'

export interface Report {
  /** Cells of 0.25 m or so, row by row from the front-left corner: i = row * nx + col. */
  nx: number
  nz: number
  /** DAYS × SLOTS (week by week from 1 January, 10-minute steps of local clock time): share of the floor in direct sun, 0..1. -1 when the sun is down. */
  carpet: Float32Array
  /** Average hours of direct sun a day on the floor, per cell. Summer and winter are the three months around the longest and the shortest day. */
  hours: Record<Season, Float32Array>
  /** Daily light per cell, mol/m²/day of plant-usable light, over the growing half of the year: under clear and under grey sky. */
  light: { clear: Float32Array; grey: Float32Array }
  /** Hours a day (any part of the floor in sun) for each of the 53 weeks. */
  daily: Float32Array
  /** Heat through the glass on a clear day, kWh, for each week. All zero when open. */
  heat: Float32Array
  /** When the most heat comes through the glass on a clear summer day (June to early September in the north). */
  peak: { watts: number; week: number; slot: number }
  /** Longest run of weeks with no direct sun at all, or null. */
  dark: { from: number; weeks: number } | null
  desk: DeskReport
}
export interface DeskReport {
  /** Hours a year between 9:00 and 18:00 with the sun in your eyes, or on the screen. */
  eyes: number
  screen: number
  /** When it is worst. */
  worst: { week: number; slot: number } | null
}
export interface DeskAdvice { desk: Desk; report: DeskReport }
export interface ShadeAdvice {
  /** Best depth in metres. 0 when a shade would not help. */
  depth: number
  /** Share of the summer's sun heat kept out and of the winter's lost, 0..1. */
  summerCut: number
  winterLoss: number
}
