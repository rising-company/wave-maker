<script lang="ts">
  import { onMount } from 'svelte'
  import { WaveMaker as WaveMakerCore, type WaveMakerOptions } from '@rising-company/wave-maker-core'

  // No defaults here: an unset prop must reach core as undefined, so the
  // preset can supply its own value.
  let {
    preset, look, colors, speed, amplitude, waveCount, valley, valleyDepth,
    blur, noiseDetail, fps, pixelRatio, animate,
    class: className = '', ...restProps
  }: WaveMakerOptions & { class?: string; [key: string]: any } = $props()

  let canvasEl: HTMLCanvasElement
  let instance: WaveMakerCore | null = null

  const options = $derived<WaveMakerOptions>({
    preset, look, colors: colors && [...colors], speed, amplitude, waveCount, valley, valleyDepth,
    blur, noiseDetail, fps, pixelRatio, animate,
  })

  onMount(() => {
    instance = new WaveMakerCore(canvasEl, options)
    return () => { instance?.destroy(); instance = null }
  })

  // Read options first so this tracks them even before the instance exists
  $effect(() => {
    const next = options
    instance?.setOptions(next)
  })
</script>

<div class={className} style="position: relative; overflow: hidden;" {...restProps}>
  <canvas bind:this={canvasEl} style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: block;"></canvas>
</div>
