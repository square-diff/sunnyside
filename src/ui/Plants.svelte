<script lang="ts">
  import { flip } from 'svelte/animate'
  import { fade } from 'svelte/transition'
  import { suits } from '../plants.ts'
  import { app, cell } from './store.svelte.ts'
  import Roll from './Roll.svelte'

  const r = $derived(app.report)
  // Until a spot is tapped, answer for the brightest one.
  const at = $derived.by(() => {
    if (!r) return 0
    if (app.pick) return cell(r, app.scene, app.pick.x, app.pick.z)
    let best = 0
    for (let i = 1; i < r.light.clear.length; i++) if (r.light.clear[i] > r.light.clear[best]) best = i
    return best
  })
  const clear = $derived(r ? r.light.clear[at] : 0), grey = $derived(r ? r.light.grey[at] : 0)
  const found = $derived(suits(clear, grey))
  // Lead with the plant that asks for the most light: that is the news.
  const fit = $derived({ thrives: [...found.thrives].sort((a, b) => b.best - a.best), copes: found.copes })
  const pc = (v: number) => `${Math.min(100, (v / 45) * 100)}%`
</script>

{#if r}
  <h2>{#if fit.thrives[0]}{fit.thrives[0].name} would be happy {app.pick ? 'here' : 'in the brightest spot'}.{:else if fit.copes[0]}{fit.copes[0].name} would cope here, not much else.{:else}Too dim here for most plants.{/if}</h2>
  <div class="light">
    <div class="track"><span class="fill" style:left={pc(Math.min(grey, clear))} style:right="calc(100% - {pc(clear)})"></span></div>
    <p class="quiet">Daily light from <Roll value={grey} /> on a grey day to <Roll value={clear} /> on a clear one (mol per m²).</p>
  </div>
  {#if fit.thrives.length}
    <p class="lead">Thrives</p>
    <ul class="chips">{#each fit.thrives.slice(0, 6) as p (p.name)}<li animate:flip={{ duration: 300 }} in:fade={{ duration: 200 }}>{p.name}{#if p.edible}<small> to eat</small>{/if}</li>{/each}</ul>
  {/if}
  {#if fit.copes.length}
    <p class="lead">Would cope</p>
    <ul class="chips dim">{#each fit.copes.slice(0, 6) as p (p.name)}<li animate:flip={{ duration: 300 }} in:fade={{ duration: 200 }}>{p.name}</li>{/each}</ul>
  {/if}
  <p class="quiet">Tap the floor to try another spot.{#if app.pick} <button class="link" onclick={() => (app.pick = null)}>Back to the brightest</button>{/if}</p>
{:else}
  <h2>Measuring the light.</h2>
{/if}
