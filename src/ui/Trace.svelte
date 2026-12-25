<script lang="ts">
  // Trace the rooflines through the camera. The picture is only shown, never recorded or kept.
  import { onMount } from 'svelte'
  import { heading } from '../sensors.ts'
  import { app } from './store.svelte.ts'

  let { close }: { close: () => void } = $props()

  let dialog: HTMLDialogElement
  let video: HTMLVideoElement
  let width = $state(0), height = $state(0)
  let now = $state<{ h: number; t: number } | null>(null)
  let bins = $state<(number | null)[]>(Array(72).fill(null))
  let tracing = $state(false)
  let waiting = $state(false)
  let error = $state('')
  let camera = $state(true)

  let stream: MediaStream | undefined
  let stopSensor: (() => void) | undefined
  let gone = false
  let previous: { bin: number; tilt: number } | null = null

  // shortcut: assumes the camera sees about 65 degrees top to bottom, so the drawn line is a guide, not an overlay to the pixel.
  const perDegree = $derived(height / 65)
  const count = $derived(bins.filter((b) => b !== null).length)
  const around = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
  const segments = $derived.by(() => {
    if (!now) return []
    const { h, t } = now
    return bins.flatMap((a, i) => {
      const b = bins[(i + 1) % 72]
      const d = around(i * 5 - h)
      if (a === null || Math.abs(d) > 90) return []
      const x = width / 2 + d * perDegree
      return [{ x1: x, y1: height / 2 - (a - t) * perDegree, x2: b === null ? x : x + 5 * perDegree, y2: height / 2 - ((b ?? a) - t) * perDegree }]
    })
  })

  function reading(h: number, t: number) {
    now = { h, t }
    if (!tracing) return
    const bin = Math.round(((h % 360) + 360) / 5) % 72
    const tilt = Math.min(90, Math.max(0, t))
    const from = previous ?? { bin, tilt }
    // Fill the bins jumped over since the last reading, the short way round.
    let step = bin - from.bin
    if (step > 36) step -= 72
    if (step < -36) step += 72
    for (let i = 1; i <= Math.abs(step); i++) bins[(from.bin + Math.sign(step) * i + 72) % 72] = from.tilt + ((tilt - from.tilt) * i) / Math.abs(step)
    bins[bin] = tilt
    previous = { bin, tilt }
  }

  async function compass() {
    error = ''
    waiting = true
    try {
      const stop = await heading(reading)
      if (gone) stop()
      else stopSensor = stop
    } catch (e) {
      error = e instanceof Error ? e.message : 'The compass could not be read.'
    }
    waiting = false
  }

  function toggle() {
    previous = null
    tracing = !tracing
  }
  function again() {
    bins = Array(72).fill(null)
    previous = null
    tracing = false
  }
  function done() {
    app.scene.skyline = bins.map((b) => Math.round((b ?? 0) * 10) / 10)
    close()
  }
  function clear() {
    app.scene.skyline = null
    close()
  }
  function release() {
    stream?.getTracks().forEach((t) => t.stop())
    stream = undefined
  }

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null
    dialog.showModal()
    const hide = () => { release(); close() }
    addEventListener('pagehide', hide)
    void (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (gone) return s.getTracks().forEach((t) => t.stop())
        stream = s
        video.srcObject = s
      } catch {
        camera = false
      }
    })()
    return () => {
      gone = true
      removeEventListener('pagehide', hide)
      release()
      stopSensor?.()
      opener?.focus()
    }
  })
</script>

<dialog bind:this={dialog} aria-labelledby="trace-title" oncancel={(e) => { e.preventDefault(); close() }} onclose={close}>
  <div class="view" bind:clientWidth={width} bind:clientHeight={height}>
    <video bind:this={video} autoplay playsinline muted hidden={!camera} aria-hidden="true"></video>
    <svg {width} {height} aria-hidden="true">
      {#each segments as s}<line class="roof" {...s} />{/each}
      <path class="cross" d="M{width / 2 - 24} {height / 2}h48M{width / 2} {height / 2 - 24}v48" />
    </svg>
  </div>

  <header>
    <h2 id="trace-title">Trace the rooflines</h2>
    <p>Stand at the window. Point at the left end of what you see, press Start tracing, then sweep right, keeping the cross on the rooftops and trees.</p>
    <p>On an iPhone, first tip the phone a little towards the floor, then lift it. A compass can be 10 degrees off or more.</p>
    <p>This adds to the buildings you drew.{camera ? '' : ' No camera, so only your line is shown.'}</p>
  </header>

  <footer>
    <p role="status">
      {#if error}{error}
      {:else if waiting}Waiting for the compass.
      {:else if now}{count} of 72 directions traced.
      {/if}
    </p>
    <div class="buttons">
      {#if !now}<button class="main" onclick={compass} disabled={waiting}>Turn on compass</button>
      {:else}<button class="main" onclick={toggle}>{tracing ? 'Pause' : 'Start tracing'}</button>{/if}
      <button onclick={done} disabled={!count}>Done</button>
      <button onclick={again} disabled={!count}>Start again</button>
      {#if app.scene.skyline}<button onclick={clear}>Clear</button>{/if}
      <button onclick={close}>Cancel</button>
    </div>
  </footer>
</dialog>

<style>
  dialog { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; background: #1b2430; color: #fff; }
  .view, video, svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  video { object-fit: cover; }
  .roof { stroke: #ffc94d; stroke-width: 4; stroke-linecap: round; }
  .cross { stroke: #fff; stroke-width: 2; fill: none; filter: drop-shadow(0 0 2px #000); }
  header, footer { position: absolute; left: 0; right: 0; padding: 1rem; background: rgb(10 14 20 / 0.72); }
  header { top: 0; padding-top: max(1rem, env(safe-area-inset-top)); }
  footer { bottom: 0; padding-bottom: max(1rem, env(safe-area-inset-bottom)); }
  h2 { margin: 0 0 0.25rem; font-size: 1.15rem; }
  p { margin: 0.25rem 0; font-size: 0.9rem; line-height: 1.35; }
  .buttons { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  button { min-height: 44px; padding: 0.5rem 1rem; border: 1px solid #ffffff80; border-radius: 999px; background: transparent; color: inherit; font: inherit; }
  button.main { border-color: #ffc94d; background: #ffc94d; color: #1b2430; font-weight: 600; }
  button:disabled { opacity: 0.45; }
  button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
</style>
