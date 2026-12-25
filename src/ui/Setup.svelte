<script module lang="ts">
  // The side each outside block was last on, so a long sideways offset does not hand it to another side.
  const held = new WeakMap<object, string>()
</script>

<script lang="ts">
  import { tick } from 'svelte'
  import { slide } from 'svelte/transition'
  import { PRESETS, preset, type Block, type Place, type Scene, type Wall } from '../engine/index.ts'
  import { findPlaces, here, type Found } from '../places.ts'
  import { toLink } from '../share.ts'
  import { canSense, heading } from '../sensors.ts'
  import { app } from './store.svelte.ts'
  import { compass, uid } from './words.ts'
  import Dial from './Dial.svelte'
  import Trace from './Trace.svelte'
  import Step from './Step.svelte'

  const s = $derived(app.scene)
  let query = $state(''), found = $state<Found[]>([]), said = $state(''), note = $state(''), tracing = $state(false), open = $state('Where')
  let stop = $state<(() => void) | null>(null)
  let box = $state<HTMLInputElement>(), status = $state<HTMLElement>()
  $effect(() => {
    const q = query.trim()
    if (q.length < 2) return void (found = [])
    let live = true
    findPlaces(q).then((f) => {
      if (!live) return
      found = f
      said = f.length ? '' : `No place called “${q}”. Try a larger town nearby, or coordinates such as 51.5N 0.1W.`
    }, () => { if (live) said = 'The list of places did not load. Check your connection, then type again.' })
    return () => { live = false }
  })
  function go(p: Place) { app.scene.place = { name: p.name, lat: p.lat, lon: p.lon, tz: p.tz }; query = ''; said = `Moved to ${p.name}.` }
  async function pick(p: Place) {
    go(p)
    // The pressed row is about to go. The message takes the focus, not the box, which would open a phone's keyboard.
    await tick()
    status?.focus()
  }
  async function type(e: KeyboardEvent) {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' && found.length) { e.preventDefault(); status?.parentElement?.querySelector<HTMLElement>('.found button')?.focus() }
    if (e.key !== 'Enter' || query.trim().length < 2) return
    // Asked afresh, so Enter works before the list has caught up with the typing.
    const [first] = await findPlaces(query).catch(() => [])
    if (first) go(first)
  }
  function move(e: KeyboardEvent & { currentTarget: HTMLElement }) {
    const row = e.currentTarget.parentElement!
    const to = e.key === 'ArrowDown' ? row.nextElementSibling?.querySelector('button') : e.key === 'ArrowUp' ? row.previousElementSibling?.querySelector('button') ?? box : e.key === 'Escape' ? box : null
    if (to) { e.preventDefault(); to.focus() }
  }
  async function locate() {
    said = 'Finding you'
    try { go(await here()) } catch (e) { said = e instanceof Error ? e.message : 'That did not work.' }
  }
  async function phone() {
    if (stop) { stop(); stop = null; return }
    try { stop = await heading((deg) => (app.scene.facing = Math.round(deg) % 360)) } catch (e) { note = e instanceof Error ? e.message : 'No compass on this device.' }
  }
  $effect(() => () => stop?.())
  const start = (id: (typeof PRESETS)[number]['id']) => (app.scene = { ...preset(id, $state.snapshot(s.place)), facing: s.facing })
  const addWindow = () => s.openings.push({ id: uid(), wall: 'front', x: 0, w: 1.2, sill: 0.9, h: 1.3, shade: 0 })
  const outside = { building: [12, 12, 15], tree: [5, 4, 7], wall: [8, 0.3, 2.5] } as const
  function addBlock(kind: keyof typeof outside) {
    const [w, d, h] = outside[kind]
    s.blocks.push({ id: uid(), kind, x: 0, z: -(s.d / 2 + 10 + d / 2), w, d, y0: -s.up, h })
  }
  // A block belongs to the side on which it stands clear of the room. Distance runs along that axis, the offset along the other.
  const gap = (b: Block, k: Wall) => k === 'front' ? -b.z - b.d / 2 - s.d / 2 : k === 'back' ? b.z - b.d / 2 - s.d / 2 : k === 'right' ? b.x - b.w / 2 - s.w / 2 : -b.x - b.w / 2 - s.w / 2
  function side(b: Block): Wall {
    let k = held.get(b) as Wall | undefined
    if (!k || gap(b, k) < -1e-6) held.set(b, (k = (['front', 'back', 'right', 'left'] as const).find((w) => gap(b, w) >= -1e-6) ?? 'front'))
    return k
  }
  const across = (k: Wall) => k === 'front' || k === 'back'
  // Unrounded, so that moving one slider leaves the other measure exactly where it was.
  const away = (b: Block) => Math.max(0, gap(b, side(b)))
  const along = (b: Block) => (across(side(b)) ? b.x : b.z)
  function put(b: Block, k: Wall, dist: number, off: number) {
    held.set(b, k)
    if (across(k)) { b.z = (k === 'front' ? -1 : 1) * (s.d / 2 + dist + b.d / 2); b.x = off }
    else { b.x = (k === 'right' ? 1 : -1) * (s.w / 2 + dist + b.w / 2); b.z = off }
  }
  function turn(b: Block, k: Wall) {
    const dist = away(b), off = along(b)
    if (across(side(b)) !== across(k)) [b.w, b.d] = [b.d, b.w]
    put(b, k, dist, off)
  }
  function floor(n: number) {
    const up = n * 3
    for (const b of s.blocks) if (b.kind !== 'slab') b.y0 -= up - s.up
    app.scene.up = up
  }
  const walls: Wall[] = ['front', 'right', 'back', 'left']
  async function copy() {
    const link = location.origin + location.pathname + toLink($state.snapshot(s) as Scene)
    try { await navigator.clipboard.writeText(link); note = 'Link copied.' } catch { note = link }
  }
</script>

<h2>Make it your place.</h2>

<div class="steps">
<Step title="Where" hint={s.place.name} bind:open>
  <label class="field"><span>City or town</span>
    <input type="search" placeholder={s.place.name} autocomplete="off" bind:this={box} bind:value={query} oninput={() => (said = '')} onkeydown={type} /></label>
  {#if found.length}
    <ul class="found" transition:slide={{ duration: 200 }}>
      {#each found as p}<li><button onclick={() => pick(p)} onkeydown={move}>{p.name}<small>{p.area}</small></button></li>{/each}
    </ul>
  {/if}
  <p class="note" role="status" tabindex="-1" bind:this={status}>{said}{#if found.length}<span class="sr">{found.length} found. Press the down arrow to choose.</span>{/if}</p>
  <button class="pill" onclick={locate}>Use my location</button>
</Step>

<Step title="Which way" hint={compass(s.facing)} bind:open>
  <div class="row">
    <Dial bind:value={app.scene.facing} big label="Which way the front faces" text={(v) => `${compass(v)}, ${Math.round(v)} degrees`} />
    <span>The front faces <b>{compass(s.facing)}</b>.<br /><span class="quiet">Drag the needle, or use the arrow keys.</span></span>
  </div>
  {#if canSense()}<button class="pill" onclick={phone}>{stop ? 'Stop the compass' : "Use my phone's compass"}</button>{/if}
  {#if stop}<p>Hold the phone upright and point it straight out of the front. <b>{Math.round(s.facing)}°, {compass(s.facing)}</b></p>{/if}
</Step>

<Step title="Size" hint="{s.w.toFixed(1)} by {s.d.toFixed(1)} m" bind:open>
  <p class="quiet">Start from</p>
  <div class="starts">{#each PRESETS as p (p.id)}<button class="pill" title={p.note} onclick={() => start(p.id)}>{p.label}</button>{/each}</div>
  <label class="field"><span>Width <b>{s.w.toFixed(1)} m</b></span><input type="range" min="2" max="10" step="0.1" bind:value={app.scene.w} /></label>
  <label class="field"><span>Depth <b>{s.d.toFixed(1)} m</b></span><input type="range" min="2" max="10" step="0.1" bind:value={app.scene.d} /></label>
  {#if s.space === 'room'}<label class="field"><span>Ceiling <b>{s.h.toFixed(1)} m</b></span><input type="range" min="2.2" max="4.5" step="0.1" bind:value={app.scene.h} /></label>{/if}
  <label class="field"><span>Floor <b>{Math.round(s.up / 3) || 'ground'}</b></span><input type="range" min="0" max="30" step="1" value={Math.round(s.up / 3)} oninput={(e) => floor(+e.currentTarget.value)} /></label>
</Step>

{#if s.space === 'room'}
<Step title="Windows" hint={String(s.openings.length)} bind:open>
  <p class="quiet">Drag them on the model to move them.</p>
  {#each s.openings as o, i (o.id)}
    <fieldset transition:slide={{ duration: 200 }}>
      <legend>Window {i + 1}</legend>
      <label class="field"><span>Wall</span><select bind:value={o.wall}>{#each walls as w (w)}<option>{w}</option>{/each}</select></label>
      <label class="field"><span>Width <b>{o.w.toFixed(1)} m</b></span><input type="range" min="0.4" max="5" step="0.1" bind:value={o.w} /></label>
      <label class="field"><span>Height <b>{o.h.toFixed(1)} m</b></span><input type="range" min="0.4" max="3" step="0.1" bind:value={o.h} /></label>
      <label class="field"><span>Sill <b>{o.sill ? `${o.sill.toFixed(1)} m` : 'glass door'}</b></span><input type="range" min="0" max="1.8" step="0.1" bind:value={o.sill} /></label>
      <button class="link" onclick={() => s.openings.splice(i, 1)}>Remove window {i + 1}</button>
    </fieldset>
  {/each}
  {#if s.openings.length < 12}<button class="pill" onclick={addWindow}>Add a window</button>{/if}
</Step>
{/if}

<Step title="Outside" hint={s.blocks.length ? String(s.blocks.length) : 'open view'} bind:open>
  {#each s.blocks as b, i (b.id)}
    {#if b.kind !== 'slab'}
      <fieldset transition:slide={{ duration: 200 }}>
        <legend>{b.kind[0].toUpperCase() + b.kind.slice(1)} {i + 1}</legend>
        <label class="field"><span>Side</span><select value={side(b)} onchange={(e) => turn(b, e.currentTarget.value as Wall)}>{#each walls as w (w)}<option>{w}</option>{/each}</select></label>
        <label class="field"><span>Away <b>{Math.round(away(b))} m</b></span><input type="range" min="0" max="80" step="1" value={Math.round(away(b))} oninput={(e) => put(b, side(b), +e.currentTarget.value, along(b))} /></label>
        <label class="field"><span>Height <b>{b.h} m</b></span><input type="range" min="1" max="80" step="1" bind:value={b.h} /></label>
        <label class="field"><span>Width <b>{across(side(b)) ? b.w : b.d} m</b></span><input type="range" min="1" max="60" step="1" value={across(side(b)) ? b.w : b.d} oninput={(e) => { if (across(side(b))) b.w = +e.currentTarget.value; else b.d = +e.currentTarget.value }} /></label>
        <label class="field"><span>Left or right <b>{Math.round(along(b))} m</b></span><input type="range" min="-40" max="40" step="1" value={Math.round(along(b))} oninput={(e) => put(b, side(b), away(b), +e.currentTarget.value)} /></label>
        <button class="link" onclick={() => s.blocks.splice(i, 1)}>Remove {b.kind} {i + 1}</button>
      </fieldset>
    {/if}
  {/each}
  <div class="starts">
    {#if s.blocks.length < 40}
    <button class="pill" onclick={() => addBlock('building')}>Add a building</button>
    <button class="pill" onclick={() => addBlock('tree')}>Add a tree</button>
    <button class="pill" onclick={() => addBlock('wall')}>Add a wall</button>
    {/if}
    {#if canSense()}<button class="pill" onclick={() => (tracing = true)}>Trace the skyline</button>{/if}
  </div>
</Step>

<Step title="Share" hint={s.name} bind:open>
  <label class="field"><span>Name</span><input type="text" maxlength="40" bind:value={app.scene.name} /></label>
  <button class="btn" onclick={copy}>Copy link</button>
  <p class="quiet">The link holds the place and the room. Nothing is stored online.</p>
</Step>
</div>
<p class="note" aria-live="polite">{note}</p>
{#if tracing}<Trace close={() => (tracing = false)} />{/if}
