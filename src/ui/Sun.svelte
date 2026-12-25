<script lang="ts">
  import { crossfade } from 'svelte/transition'
  import { SLOTS, type Season } from '../engine/index.ts'
  import { app } from './store.svelte.ts'
  import { clock, day, hm, reach, seasons, still } from './words.ts'
  import Roll from './Roll.svelte'
  import Places from './Places.svelte'

  const [send, receive] = crossfade({ duration: still() ? 0 : 320 })
  const r = $derived(app.report)
  const s = $derived(r && seasons(r, app.scene.place.lat))
  const today = $derived.by(() => {
    if (!r) return null
    const row = Math.floor(app.week) * SLOTS
    let a = -1, b = -1
    for (let i = 0; i < SLOTS; i++) if (r.carpet[row + i] > 0) { if (a < 0) a = i; b = i + 1 }
    return a < 0 ? null : { a, b }
  })
  const maps: [Season, string][] = [['summer', 'Summer'], ['winter', 'Winter'], ['year', 'Whole year']]
  let comparing = $state(false)
</script>

{#if r && s}
  {#if s.summer < 0.05 && s.winter < 0.05}
    <h2>No direct sun reaches the floor here.</h2>
  {:else}
    <h2>Sun on the floor for <Roll value={s.summer} text={hm} /> a day in summer, <Roll value={s.winter} text={hm} /> in winter.</h2>
  {/if}
  <p>{today ? `First sun ${clock(today.a)}, last ${clock(today.b)} on ${day(app.week)}.` : `No sun on the floor on ${day(app.week)}.`}</p>
  <p class="fact">In summer it touches <Roll value={reach(r.hours.summer)} />% of the floor. <span>In winter, <Roll value={reach(r.hours.winter)} />%.</span></p>
  {#if r.dark}<p>No direct sun at all from {day(r.dark.from)} to {day((r.dark.from + r.dark.weeks) % 53)}.</p>{/if}
  <div class="seg" role="group" aria-label="Floor map">
    {#each maps as [id, name] (id)}
      <button aria-pressed={app.season === id} onclick={() => (app.season = id)}>
        {#if app.season === id}<span class="blob" in:receive={{ key: 0 }} out:send={{ key: 0 }}></span>{/if}<span>{name}</span>
      </button>
    {/each}
  </div>
  <p class="quiet hint">The floor shows where the sun stays longest.</p>
  <button class="pill" onclick={() => (comparing = true)}>Compare places</button>
{:else}
  <h2>Following the sun through the year.</h2>
{/if}
{#if comparing}<Places close={() => (comparing = false)} />{/if}
