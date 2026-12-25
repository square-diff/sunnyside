<script lang="ts">
  import { app } from './store.svelte.ts'
  import { clock, part } from './words.ts'
  import Roll from './Roll.svelte'

  const r = $derived(app.report), tip = $derived(app.shadeAdvice)
  const kwh = $derived(r ? r.heat[Math.min(52, Math.round(r.peak.week))] : 0)
  const like = (w: number) => w < 300 ? 'a few light bulbs' : w < 1400 ? 'a small heater' : Math.round(w / 1800) < 2 ? 'a hair dryer' : `${Math.round(w / 1800)} hair dryers`
  const many = $derived(app.scene.openings.length > 1)
  const shade = $derived(app.scene.openings[0]?.shade ?? 0)
  const setShade = (v: number) => { for (const o of app.scene.openings) o.shade = v }
  const pc = (v: number) => `${Math.round(v * 100)}%`
</script>

{#if app.scene.space === 'open'}
  <h2>Heat and shade are about rooms.</h2>
  <p>Out here the sun simply lands on you. Pick a room in Your room to see what the glass lets in.</p>
{:else if r && !app.scene.openings.length}
  <h2>No windows, no sun heat.</h2>
{:else if r}
  <h2>On a clear day in {part(r.peak.week)} {many ? 'these windows let' : 'this window lets'} in <Roll value={kwh} text={(v) => (v < 10 ? v.toFixed(1) : String(Math.round(v)))} /> kWh.</h2>
  <p>At <button class="link" onclick={() => { app.playing = false; app.week = r.peak.week; app.slot = r.peak.slot }}>{clock(r.peak.slot)}</button> that is like running {like(r.peak.watts)}.</p>
  <label class="field"><span>Shade above the glass <b>{shade.toFixed(1)} m</b></span>
    <input type="range" min="0" max="1.5" step="0.1" value={shade} oninput={(e) => setShade(+e.currentTarget.value)} /></label>
  {#if tip && tip.depth > 0}
    <p>A {tip.depth.toFixed(1)} m shade keeps out {pc(tip.summerCut)} of the summer heat and costs {pc(tip.winterLoss)} of the winter sun.</p>
    <button class="btn" onclick={() => setShade(tip.depth)}>Best shade</button>
  {:else if tip}
    <p>A shade would not help much here.</p>
  {/if}
  <p class="quiet">These are clear-sky numbers. Cloudy days bring less.</p>
{:else}
  <h2>Adding up the heat.</h2>
{/if}
