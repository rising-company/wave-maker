// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { WaveMaker } from '../src/wave-maker'
import type { WaveMakerOptions } from '../src/types'

/** Just enough WebGL to record what each frame was drawn with. */
function fakeGL() {
  const uniforms: Record<string, number> = {}
  const gl: any = new Proxy(
    {
      createShader: () => ({}),
      createProgram: () => ({}),
      createTexture: () => ({}),
      createBuffer: () => ({}),
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getAttribLocation: () => 0,
      getUniformLocation: (_: unknown, name: string) => name,
      uniform1f: (name: string, v: number) => void (uniforms[name] = v),
      drawArrays: vi.fn(),
      texImage2D: vi.fn(),
    } as Record<string, unknown>,
    { get: (t, k: string) => (k in t ? t[k] : (t[k] = vi.fn())) }
  )
  return { gl, uniforms }
}

const fake2D = {
  createLinearGradient: () => ({ addColorStop: () => {} }),
  fillRect: () => {},
  getImageData: () => ({ data: new Uint8ClampedArray([10, 20, 30, 255]) }),
  createImageData: (w: number) => ({ data: new Uint8ClampedArray(w * 4) }),
  putImageData: () => {},
}

let fake: ReturnType<typeof fakeGL>
let onResize: () => void
let frame: ((now: number) => void) | null
let now: number

/** Advance the clock and run the pending animation frame. */
function tick(ms: number) {
  now += ms
  const f = frame
  frame = null
  f?.(now)
}

function make(options: WaveMakerOptions = {}) {
  const canvas = document.createElement('canvas')
  let width = 800
  Object.defineProperty(canvas, 'clientWidth', { get: () => width })
  Object.defineProperty(canvas, 'clientHeight', { get: () => 400 })
  const wave = new WaveMaker(canvas, { pixelRatio: 1, ...options })
  return { wave, canvas, setWidth: (w: number) => void (width = w) }
}

beforeEach(() => {
  fake = fakeGL()
  frame = null
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('requestAnimationFrame', (f: (n: number) => void) => ((frame = f), 1))
  vi.stubGlobal('cancelAnimationFrame', () => void (frame = null))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        onResize = cb
      }
      observe() {}
      disconnect() {}
    }
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === '2d' ? fake2D : fake.gl) as any)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('WaveMaker options', () => {
  it('setPreset applies the new preset defaults', () => {
    const { wave } = make({ preset: 'ocean', animate: false })
    wave.setPreset('stitch')
    expect(fake.uniforms.u_valley).toBe(1)
    expect(fake.uniforms.u_blur).toBe(2)
    wave.setPreset('ocean')
    expect(fake.uniforms.u_valley).toBe(0)
  })

  it('setPreset keeps options the user chose', () => {
    const { wave } = make({ valley: false, animate: false })
    wave.setAmplitude(0.7)
    wave.setPreset('stitch')
    expect(fake.uniforms.u_valley).toBe(0)
    expect(fake.uniforms.u_amplitude).toBe(0.7)
  })

  it('setOptions updates any option live, and undefined restores the preset value', () => {
    const { wave } = make({ preset: 'stitch', animate: false })
    wave.setOptions({ blur: 0.5, waveCount: 3, valley: false })
    expect(fake.uniforms).toMatchObject({ u_blur: 0.5, u_wave_count: 3, u_valley: 0 })
    wave.setOptions({ blur: undefined, valley: undefined })
    expect(fake.uniforms).toMatchObject({ u_blur: 2, u_wave_count: 3, u_valley: 1 })
  })

  it('setOptions only plays or pauses when animate changes', () => {
    const { wave } = make({ animate: true })
    wave.pause()
    wave.setOptions({ animate: true, blur: 2 })
    expect(wave.isPlaying).toBe(false)
    wave.setOptions({ animate: false })
    wave.setOptions({ animate: true })
    expect(wave.isPlaying).toBe(true)
  })

  it('uploads the gradient only when it changes', () => {
    const { wave } = make({ animate: false })
    const before = fake.gl.texImage2D.mock.calls.length
    wave.setOptions({ blur: 2 })
    expect(fake.gl.texImage2D.mock.calls.length).toBe(before)
    wave.setOptions({ colors: ['#111111', '#222222', '#333333'] })
    expect(fake.gl.texImage2D.mock.calls.length).toBe(before + 1)
  })

  it('draws the swell look unless classic is asked for', () => {
    const { wave } = make({ animate: false })
    expect(fake.uniforms.u_swell).toBe(1)
    wave.setOptions({ look: 'classic' })
    expect(fake.uniforms.u_swell).toBe(0)
  })
})

describe('WaveMaker frames', () => {
  it('redraws after a resize while paused', () => {
    const { setWidth } = make({ animate: false })
    fake.gl.drawArrays.mockClear()
    setWidth(500)
    onResize()
    expect(fake.gl.drawArrays).toHaveBeenCalledTimes(1)
  })

  it('continues from the same place after a pause', () => {
    const { wave } = make()
    tick(1000)
    expect(fake.uniforms.u_time).toBeCloseTo(1)
    wave.pause()
    now += 60_000
    wave.play()
    tick(100)
    expect(fake.uniforms.u_time).toBeCloseTo(1.1)
  })

  it('changing speed does not jump the wave', () => {
    const { wave } = make({ speed: 1 })
    tick(10_000)
    wave.setSpeed(3)
    expect(fake.uniforms.u_time).toBeCloseTo(10)
    tick(100)
    expect(fake.uniforms.u_time).toBeCloseTo(10.3)
  })
})
