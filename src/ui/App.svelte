<script lang="ts">
  import type { Component } from 'svelte'
  import { crossfade, fly } from 'svelte/transition'
  import type { Scene } from '../engine/index.ts'
  import { fromLink } from '../share.ts'
  import { last, remember, stash } from '../saved.ts'
  import { app, sun, setNow, type View } from './store.svelte.ts'
  import { study } from './work.ts'
  import { compass, still } from './words.ts'
  import { skyAt } from './sky.ts'
  import Stage from './Stage.svelte'
  import Carpet from './Carpet.svelte'
  import SunView from './Sun.svelte'
  import Plants from './Plants.svelte'
  import Desk from './Desk.svelte'
  import Heat from './Heat.svelte'
  import Setup from './Setup.svelte'

  const linked = fromLink(location.hash), back = linked ?? last()
  if (linked) { stash(linked); history.replaceState(null, '', location.pathname + location.search) }
  if (back) { app.scene = back; setNow() } else if (!still()) app.playing = true
  let intro = $state(!back), live = $state(''), panel = $state<HTMLElement>()

  $effect(() => study($state.snapshot(app.scene) as Scene))
  let first = true
  $effect(() => {
    const scene = $state.snapshot(app.scene) as Scene
    if (first) return void (first = false)
    const t = setTimeout(() => remember(scene), 800)
    return () => clearTimeout(t)
  })
  // Read the answer out only once the user has stopped moving things.
  $effect(() => {
    void [app.week, app.slot, app.view, app.report, app.pick]
    const t = setTimeout(() => (live = panel?.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''), 1500)
    return () => clearTimeout(t)
  })
  // A shared link pasted into the open tab.
  $effect(() => {
    const on = () => { const s = fromLink(location.hash); if (s) { stash(s); app.scene = s; history.replaceState(null, '', location.pathname + location.search) } }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  })
  if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {})

  const sky = $derived(skyAt(sun().alt))
  const tabs: [View, string, Component][] = [['sun', 'Sun', SunView], ['plants', 'Plants', Plants], ['desk', 'Desk', Desk], ['heat', 'Heat', Heat], ['setup', 'Your room', Setup]]
  const Answer = $derived(tabs.find((t) => t[0] === app.view)![2])
  const [send, receive] = crossfade({ duration: still() ? 0 : 340 })
  const show = (v: View) => { app.view = v; intro = false }
</script>

<div class={['app', { dark: sky.dark }]} style:--top={sky.top} style:--mid={sky.mid} style:--low={sky.low} style:--sun={sky.sun} style:--ink={sky.ink}>
  <div class="stage"><Stage /></div>
  <header>
    <h1>Sunnyside</h1>
    <p>{app.scene.name ? `${app.scene.name}, ` : ''}{app.scene.place.name}, facing {compass(app.scene.facing)}</p>
  </header>
  <main>
    <nav aria-label="Questions">
      {#each tabs as [id, name] (id)}
        <button aria-current={app.view === id ? 'page' : undefined} onclick={() => show(id)}>
          {#if app.view === id}<span class="blob" in:receive={{ key: 0 }} out:send={{ key: 0 }}></span>{/if}<span>{name}</span>
        </button>
      {/each}
    </nav>
    {#key app.view}
      <section class="answer" bind:this={panel} in:fly={{ y: still() ? 0 : 14, duration: 320 }}>
        {#if intro && app.view === 'sun'}
          <p class="hello">Where does the sun land?</p>
        {/if}
        <Answer />
        {#if intro && app.view === 'sun'}
          <button class="btn" onclick={() => show('setup')}>Make it your place</button>
        {/if}
      </section>
    {/key}
  </main>
  <Carpet />
  <p class="sr" aria-live="polite">{live}</p>
</div>
