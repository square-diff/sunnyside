// Scenes kept in this browser. Storage can be missing or full, and what is in it is not trusted.
import type { Scene } from './engine/types.ts'
import { clean, toLink } from './share.ts'

const LIST = 'sunnyside:saved'
const LAST = 'sunnyside:last'
const MAX = 30

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}
function write(key: string, value: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false }
}

export function load(): Scene[] {
  const v = read(LIST)
  return Array.isArray(v) ? v.slice(0, MAX).map(clean).filter((s) => s !== null) : []
}
/** False when the browser would not store it. */
export const save = (scenes: Scene[]): boolean => write(LIST, scenes.slice(0, MAX))
export const last = (): Scene | null => clean(read(LAST))
export const remember = (scene: Scene): boolean => write(LAST, scene)

/** Before a room from a link takes over, puts this browser's own last room in the saved list, so it is never overwritten. */
export function stash(incoming: Scene): void {
  const mine = last(), all = load()
  if (mine && ![incoming, ...all].some((s) => toLink(s) === toLink(mine))) save([...all, mine])
}
