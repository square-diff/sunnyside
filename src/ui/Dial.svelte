<script lang="ts">
  import { Spring } from 'svelte/motion'
  import { still } from './words.ts'
  let { value = $bindable(), label, text, big = false, step = 5 }: { value: number; label: string; text: (v: number) => string; big?: boolean; step?: number } = $props()
  let el: HTMLElement
  // Unwrapped angle, so the needle takes the short way round past north.
  const shown = new Spring(value, { stiffness: 0.12, damping: 0.5 })
  $effect(() => {
    const d = ((((value - shown.target) % 360) + 540) % 360) - 180
    if (d) shown.set(shown.target + d, still() ? { instant: true } : undefined)
  })
  const set = (v: number) => (value = ((Math.round(v) % 360) + 360) % 360)
  function drag(e: PointerEvent) {
    if (!el.hasPointerCapture(e.pointerId)) return
    const r = el.getBoundingClientRect()
    set((Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) * 180) / Math.PI)
  }
  function key(e: KeyboardEvent) {
    const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key]
    if (d) { e.preventDefault(); set(value + d) }
  }
</script>

<div class={['dial', { big }]} bind:this={el} role="slider" tabindex="0" aria-label={label} aria-valuemin="0" aria-valuemax="359" aria-valuenow={value} aria-valuetext={text(value)}
  onpointerdown={(e) => { el.setPointerCapture(e.pointerId); drag(e) }} onpointermove={drag} onkeydown={key}>
  <span class="needle" style:rotate="{shown.current}deg"></span>
  {#if big}<span class="n">N</span>{/if}
</div>
