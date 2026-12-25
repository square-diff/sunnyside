<script lang="ts">
  import { Tween } from 'svelte/motion'
  import { cubicOut } from 'svelte/easing'
  import { still } from './words.ts'
  let { value, text = (v: number) => String(Math.round(v)) }: { value: number; text?: (v: number) => string } = $props()
  const t = Tween.of(() => value, { duration: still() ? 0 : 700, easing: cubicOut })
</script>

<span class="roll">{text(t.current)}</span>
