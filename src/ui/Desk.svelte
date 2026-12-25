<script lang="ts">
  import { app } from './store.svelte.ts'
  import { clock, compass, day, still } from './words.ts'
  import Roll from './Roll.svelte'
  import Dial from './Dial.svelte'

  const d = $derived(app.report?.desk), tip = $derived(app.deskAdvice)
  const looks = (turn: number) => `Looking ${compass(app.scene.facing + turn)}`
  let before = $state<number | null>(null)

  function best() {
    if (!tip || !d) return
    before = d.eyes
    const from = { ...app.scene.desk }, to = tip.desk, t0 = performance.now(), ms = still() ? 1 : 900
    const turn = ((((to.turn - from.turn) % 360) + 540) % 360) - 180
    requestAnimationFrame(function step(t) {
      const p = Math.min(1, (t - t0) / ms), e = 1 - (1 - p) ** 3
      app.scene.desk = p === 1 ? { ...to } : { x: from.x + (to.x - from.x) * e, z: from.z + (to.z - from.z) * e, turn: from.turn + turn * e }
      if (p < 1) requestAnimationFrame(step)
    })
  }
</script>

{#if d}
  <h2>{#if d.eyes < 0.5 && d.screen < 0.5}No sun in your eyes at this desk.{:else}Sun in your eyes for <Roll value={d.eyes} /> hours a year.{/if}</h2>
  {#if d.screen >= 0.5}<p>And on your screen for <Roll value={d.screen} /> hours.</p>{/if}
  {#if before !== null && Math.round(before) !== Math.round(d.eyes)}<p>{Math.round(d.eyes)} hours instead of {Math.round(before)}.</p>{/if}
  {#if d.worst}<p>Worst around <button class="link" onclick={() => { app.playing = false; app.week = d.worst!.week; app.slot = d.worst!.slot }}>{day(d.worst.week)}, {clock(d.worst.slot)}</button></p>{/if}
  <div class="row">
    <Dial bind:value={app.scene.desk.turn} label="Which way you look" text={looks} step={15} />
    <span>{looks(app.scene.desk.turn)}.<br /><span class="quiet">Turn the dial, or drag the desk in the room.</span></span>
  </div>
  <button class="btn" disabled={!tip} onclick={best}>Find the best spot</button>
  {#if tip && before === null && tip.report.eyes + 0.5 < d.eyes}<p class="quiet">There is a spot with {Math.round(tip.report.eyes)} hours instead of {Math.round(d.eyes)}.</p>{/if}
  <p class="quiet">Counted from 9:00 to 18:00, under clear skies.</p>
{:else}
  <h2>Looking for glare.</h2>
{/if}
