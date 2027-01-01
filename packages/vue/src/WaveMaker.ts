import {
  defineComponent,
  h,
  ref,
  onMounted,
  onBeforeUnmount,
  watch,
  type PropType,
  type CSSProperties,
} from 'vue'
import {
  WaveMaker as WaveMakerCore,
  type Look,
  type PresetName,
} from '@rising-company/wave-maker-core'

export const WaveMaker = defineComponent({
  name: 'WaveMaker',
  inheritAttrs: false,
  // No real defaults here: an unset prop must reach core as undefined, so the
  // preset can supply its own value. Booleans need it spelled out, or Vue
  // turns a missing one into false.
  props: {
    preset: {
      type: String as PropType<PresetName>,
      default: undefined,
    },
    look: {
      type: String as PropType<Look>,
      default: undefined,
    },
    colors: {
      type: Array as PropType<string[]>,
      default: undefined,
    },
    speed: {
      type: Number,
      default: undefined,
    },
    amplitude: {
      type: Number,
      default: undefined,
    },
    waveCount: {
      type: Number as PropType<1 | 2 | 3>,
      default: undefined,
    },
    valley: {
      type: Boolean,
      default: undefined,
    },
    valleyDepth: {
      type: Number,
      default: undefined,
    },
    blur: {
      type: Number,
      default: undefined,
    },
    noiseDetail: {
      type: Number,
      default: undefined,
    },
    fps: {
      type: Number,
      default: undefined,
    },
    pixelRatio: {
      type: Number,
      default: undefined,
    },
    animate: {
      type: Boolean,
      default: undefined,
    },
  },
  setup(props, { attrs }) {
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

    const wrapperStyle: CSSProperties = {
      position: 'relative',
      overflow: 'hidden',
    }

    const canvasStyle: CSSProperties = {
      position: 'absolute',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      display: 'block',
    }

    return () =>
      h(
        'div',
        {
          class: attrs.class,
          id: attrs.id,
          style: { ...wrapperStyle, ...(attrs.style as any) },
        },
        [h('canvas', { ref: canvasRef, style: canvasStyle })]
      )
  },
})
