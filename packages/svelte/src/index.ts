export { default as WaveMaker } from './WaveMaker.svelte'

// Re-export types from core
export type {
  WaveMakerOptions,
  Look,
  PresetName,
  Preset,
} from '@rising-company/wave-maker-core'

export { getPreset, presetNames } from '@rising-company/wave-maker-core'
