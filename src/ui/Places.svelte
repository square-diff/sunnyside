<script lang="ts">
  import { onDestroy } from 'svelte'
  import { flip } from 'svelte/animate'
  import { fade } from 'svelte/transition'
  import type { Scene } from '../engine/index.ts'
  import { load, save } from '../saved.ts'
  import { app } from './store.svelte.ts'
  import { compass, hm, reach, seasons, weave } from './words.ts'

  let { close }: { close: () => void } = $props()
  let dialog: HTMLDialogElement
  let list = $state(load()), gone = $state<{ scene: Scene; at: number } | null>(null), timer = 0
  let sums = $state<{ summer: number; winter: number; carpet: Float32Array; reach: [number, number] }[]>([])
  let worker: Worker | undefined

  // A fresh worker per list, so replies can never land on the wrong row.
  $effect(() => {
    const scenes = $state.snapshot(list) as Scene[]
    const got: typeof sums = []
    sums = got
    worker?.terminate()
    const w = (worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' }))
    w.onmessage = ({ data }) => { if (data.report) { got.push({ ...seasons(data.report, scenes[got.length].place.lat), carpet: data.report.carpet, reach: [reach(data.report.hours.summer), reach(data.report.hours.winter)] }); sums = [...got] } }
    scenes.forEach((scene, id) => w.postMessage({ id, scene }))
  })
  onDestroy(() => { worker?.terminate(); clearTimeout(timer) })
  $effect(() => dialog.showModal())

  const keep = () => save($state.snapshot(list) as Scene[])
  let refused = $state(false)
  function add() { list.push($state.snapshot(app.scene) as Scene); refused = !keep(); if (refused) list.pop() }
  function drop(i: number) {
    gone = { scene: list.splice(i, 1)[0], at: i }
    keep()
    clearTimeout(timer)
    timer = window.setTimeout(() => (gone = null), 7000)
  }
  function undo() { if (gone) { list.splice(gone.at, 0, gone.scene); gone = null; keep() } }
  const paint = (c: HTMLCanvasElement, carpet: Float32Array) => { const img = weave(carpet); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0) }
</script>

<dialog bind:this={dialog} onclose={close} aria-labelledby="places-title">
  <h2 id="places-title">Compare places</h2>
  {#if !list.length}<p>Nothing saved yet. Save this one, change the room or the city, and save again.</p>{/if}
  <ul class="places">
    {#each list as s, i (s)}
      <li animate:flip={{ duration: 300 }} in:fade={{ duration: 200 }}>
        <div>
          <b>{s.name || s.place.name}</b>
          <span class="quiet">{s.place.name}, facing {compass(s.facing)}</span>
          {#if sums[i]}
            <span in:fade>Summer {hm(sums[i].summer)}, on {sums[i].reach[0]}% of the floor. Winter {hm(sums[i].winter)}, on {sums[i].reach[1]}%.</span>
            <canvas class="mini" {@attach (c) => paint(c, sums[i].carpet)} aria-hidden="true"></canvas>
          {:else}<span class="quiet">Working it out</span>{/if}
        </div>
        <button class="pill" onclick={() => { app.scene = $state.snapshot(s) as Scene; dialog.close() }}>Open</button>
        <button class="pill" aria-label="Delete {s.name || s.place.name}" onclick={() => drop(i)}>Delete</button>
      </li>
    {/each}
  </ul>
  <p aria-live="polite">{#if gone}Deleted. <button class="link" onclick={undo}>Undo</button>{/if}</p>
  <div class="row">
    {#if list.length < 30}<button class="btn" onclick={add}>Save this one</button>{:else}<span class="quiet">That is 30 places, the most it keeps.</span>{/if}
    <button class="pill" onclick={() => dialog.close()}>Close</button>
  </div>
  <p class="quiet" aria-live="polite">{refused ? 'This browser would not save it.' : 'Saved on this device only.'}</p>
</dialog>
