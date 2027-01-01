<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, useAttrs } from 'vue'
import {
  WaveMaker as WaveMakerCore,
  type Look,
  type PresetName,
} from '@rising-company/wave-maker-core'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    preset?: PresetName
    look?: Look
    colors?: string[]
    speed?: number
    amplitude?: number
    waveCount?: 1 | 2 | 3
    valley?: boolean
    valleyDepth?: number
    blur?: number
    noiseDetail?: number
    fps?: number
    pixelRatio?: number
    animate?: boolean
  }>(),
  {
    // Without this Vue turns a missing boolean into false, hiding the preset's value
    valley: undefined,
    animate: undefined,
  }
)

const attrs = useAttrs()
const canvasRef = ref<HTMLCanvasElement | null>(null)
let instance: WaveMakerCore | null = null

onMounted(() => {
  if (!canvasRef.value) return
  instance = new WaveMakerCore(canvasRef.value, { ...props })
})

onBeforeUnmount(() => {
  instance?.destroy()
  instance = null
})

watch(
  () => ({ ...props }),
  (options) => instance?.setOptions(options),
  { deep: true }
)
</script>

<template>
  <div
    :class="(attrs.class as string)"
    :id="(attrs.id as string)"
    :style="{ position: 'relative', overflow: 'hidden', ...(attrs.style as any) }"
  >
    <canvas
      ref="canvasRef"
      style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: block;"
    />
  </div>
</template>
