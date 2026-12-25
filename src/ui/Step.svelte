<script lang="ts">
  import type { Snippet } from 'svelte'
  import { slide } from 'svelte/transition'
  import { still } from './words.ts'
  let { title, hint = '', open = $bindable(), children }: { title: string; hint?: string; open: string; children: Snippet } = $props()
</script>

<div class="step">
  <button class="head" aria-expanded={open === title} onclick={() => (open = open === title ? '' : title)}><b>{title}</b><span>{hint}</span></button>
  {#if open === title}<div class="body" transition:slide={{ duration: still() ? 0 : 280 }}>{@render children()}</div>{/if}
</div>
