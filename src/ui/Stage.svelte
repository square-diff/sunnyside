<script lang="ts">
  import { onMount } from 'svelte'
  import { instant, sunAt, type Scene } from '../engine/index.ts'
  import { app, sun } from './store.svelte.ts'
  import { createStage, type Stage } from './stage.ts'

  let canvas: HTMLCanvasElement
  let stage = $state.raw<Stage | null>(null)
  let failed = $state(false)
  let still = $state(false)

  // A plain copy, so the stage can read it later without Svelte tracking, and any deep edit still lands here.
  const scene = $derived($state.snapshot(app.scene) as Scene)
  const day = $derived(Math.floor(app.week * 7))
  const arc = $derived.by(() => {
    const { place, facing } = app.scene
    return Array.from({ length: 73 }, (_, i) => sunAt(place, facing, instant(place.tz, day / 7, Math.min(143.99, i * 2))))
  })

  const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
  const label = $derived.by(() => {
    const s = sun(), what = app.scene.space === 'open' ? 'outdoor space' : 'room'
    const light = s.alt <= 0 ? 'The sun is down.' : `The sun is ${Math.round(s.alt)} degrees up in the ${POINTS[Math.round(s.az / 45) % 8]}.`
    return `A small model of your ${what}, ${app.scene.w} by ${app.scene.d} metres, showing where sunlight falls. ${light}`
  })

  onMount(() => {
    const st = createStage(canvas)
    failed = !st.ok
    st.onpick((p) => { app.pick = p })
    st.ondesk((d) => Object.assign(app.scene.desk, d))
    st.onopening((id, change) => {
      const o = app.scene.openings.find((o) => o.id === id)
      if (o) Object.assign(o, change)
    })
    st.onselect((id) => { app.selected = id })
    const calm = matchMedia('(prefers-reduced-motion: reduce)')
    const setCalm = () => (still = calm.matches)
    setCalm()
    calm.addEventListener('change', setCalm)
    const ro = new ResizeObserver(() => st.resize())
    ro.observe(canvas)
    stage = st
    return () => {
      ro.disconnect()
      calm.removeEventListener('change', setCalm)
      st.dispose()
    }
  })

  $effect(() => {
    stage?.update({ scene, sun: sun(), view: app.view, report: app.report, season: app.season, pick: app.pick, selected: app.selected, still, arc })
  })
</script>

<!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role (a picture of the room; the answers are in the page text) -->
<canvas bind:this={canvas} role="img" aria-label={label} class={{ failed }}></canvas>
{#if failed}
  <p>This browser can't draw the room, but the answers still work.</p>
{/if}

<style>
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    outline: none;
  }
  .failed {
    visibility: hidden;
  }
  p {
    position: absolute;
    inset: 0 0 30% 0;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 1.5rem;
    text-align: center;
  }
</style>
