import type { Scene } from '../engine/index.ts'
import { app } from './store.svelte.ts'

const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' })
let asked = 0, sent = 0, waiting: Scene | null = null, timer = 0

// One job at a time: while the worker is busy only the newest scene is kept.
function send() {
  if (!waiting) return
  sent = ++asked
  worker.postMessage({ id: sent, scene: waiting })
  waiting = null
}
worker.onmessage = ({ data }) => {
  if (data.report) return void (app.report = data.report)
  if (data.deskAdvice) { app.deskAdvice = data.deskAdvice; app.shadeAdvice = data.shadeAdvice }
  // Old numbers must not pass for this room's.
  if (data.error) { console.error(data.error); app.report = null }
  sent = 0
  app.busy = !!waiting
  send()
}
worker.onerror = () => { app.report = null; sent = 0; app.busy = !!waiting; send() }

/** Call from an $effect with $state.snapshot(app.scene). */
export function study(scene: Scene) {
  waiting = scene
  app.busy = true
  clearTimeout(timer)
  timer = window.setTimeout(() => { if (!sent) send() }, 120)
}
