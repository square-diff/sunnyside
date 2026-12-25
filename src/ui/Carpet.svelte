<script lang="ts">
  import { untrack } from 'svelte'
  import { Tween } from 'svelte/motion'
  import { cubicInOut } from 'svelte/easing'
  import { DAYS, daylight } from '../engine/index.ts'
  import { app, setNow } from './store.svelte.ts'
  import { clamp, clock, day, span, still, weave } from './words.ts'

  const range = $derived(span(app.report?.carpet)), EARLY = $derived(range.a), LATE = $derived(range.b), N = $derived(LATE - EARLY)
  let canvas: HTMLCanvasElement, w = $state(0), h = $state(0), tick = $state(0)
  let fresh: HTMLCanvasElement | null = null, old: HTMLCanvasElement | null = null
  const reveal = new Tween(1, { duration: still() ? 0 : 900, easing: cubicInOut })

  $effect(() => {
    if (!app.report) return
    old = fresh
    fresh = weave(app.report.carpet, range)
    untrack(() => { reveal.set(0, { duration: 0 }); reveal.set(1); tick++ })
  })
  $effect(() => {
    void tick
    const k = reveal.current
    if (!w || !h) return
    const dpr = devicePixelRatio, W = (canvas.width = Math.round(w * dpr)), H = (canvas.height = Math.round(h * dpr))
    const g = canvas.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    if (old) g.drawImage(old, 0, 0, W, H)
    if (fresh) { g.save(); g.beginPath(); g.rect(0, 0, W * k, H); g.clip(); g.drawImage(fresh, 0, 0, W, H); g.restore() }
  })

  // The day runs by itself: sunrise to sunset in 12 s, slow at both ends.
  $effect(() => {
    if (!app.playing) return
    const d = daylight(app.scene.place, app.week), a = (d.rise ?? 36) - 4, t0 = performance.now()
    // In the far north the sun sets after midnight: keep the day running forwards.
    let b = (d.set ?? 120) + 4
    if (b < a || (d.rise !== null && d.set !== null && d.set < d.rise)) b += 144
    let id = requestAnimationFrame(function step(t) {
      const p = ((t - t0) / 12000) % 1
      app.slot = (a + (b - a) * (p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2) + 144) % 144
      id = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(id)
  })

  function drag(e: PointerEvent) {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    const r = canvas.getBoundingClientRect()
    app.playing = false
    app.week = clamp((e.clientX - r.left) / r.width, 0, 0.999) * DAYS
    app.slot = Math.min(143.9, EARLY + clamp((e.clientY - r.top) / r.height, 0, 1) * N)
  }
  function key(e: KeyboardEvent) {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
    if (!d) return
    e.preventDefault()
    app.playing = false
    app.week = clamp(app.week + d[0], 0, DAYS - 0.01)
    app.slot = clamp(Math.round(app.slot) + d[1], EARLY, Math.min(143, LATE))
  }
  const said = $derived(`${day(app.week)}, ${clock(Math.min(143, Math.round(app.slot)))}`)
  const months = Array.from({ length: 12 }, (_, m) => ({ name: new Date(Date.UTC(2026, m, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }), at: (Date.UTC(2026, m, 1) - Date.UTC(2026, 0, 1)) / 864e5 / (DAYS * 7) }))
</script>

<section class="carpet" aria-label="The year of sun">
  <div class="keys">
    <button class="pill" aria-pressed={app.playing} onclick={() => (app.playing = !app.playing)}>{app.playing ? 'Pause' : 'Play the day'}</button>
    <button class="pill" onclick={() => { app.playing = false; setNow() }}>Now</button>
  </div>
  <div class="band" bind:clientWidth={w} bind:clientHeight={h}>
    <canvas bind:this={canvas} role="slider" tabindex="0" aria-label="Date and time" aria-valuemin="0" aria-valuemax="52" aria-valuenow={Math.floor(app.week)} aria-valuetext={said}
      onpointerdown={(e) => { canvas.setPointerCapture(e.pointerId); drag(e) }} onpointermove={drag} onkeydown={key}></canvas>
    {#each [0, 6, 12, 18].filter((x) => x * 6 > EARLY + 4 && x * 6 < LATE - 4) as hour (hour)}<span class="hour" style:top="{((hour * 6 - EARLY) / N) * 100}%">{hour}:00</span>{/each}
    <span class="thumb" style:left="{(app.week / DAYS) * 100}%" style:top="{(clamp(app.slot - EARLY, 0, N) / N) * 100}%"><output class={{ flip: app.week > 40, start: app.week < 8, under: app.slot < EARLY + 36 }}>{said}</output></span>
  </div>
  <div class="months" aria-hidden="true">{#each months as m (m.name)}<span style:left="{m.at * 100}%">{m.name}</span>{/each}</div>
</section>
