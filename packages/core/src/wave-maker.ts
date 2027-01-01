import type { WaveMakerOptions, Look, PresetName, Preset } from './types'
import { DEFAULT_OPTIONS } from './types'
import { getPreset } from './presets'
import { createWebGLContext } from './renderer/webgl-context'
import { createProgram } from './renderer/shader-compiler'
import { uploadGradientTexture } from './renderer/gradient-texture'
import { AnimationLoop } from './renderer/animation-loop'
import { buildVertexShader } from './shaders/vertex'
import { buildFragmentShader } from './shaders/fragment'

/** Fully resolved options with no optional fields */
export interface ResolvedOptions {
  preset: PresetName
  look: Look
  colors: string[]
  speed: number
  amplitude: number
  waveCount: 1 | 2 | 3
  valley: boolean
  valleyDepth: number
  blur: number
  noiseDetail: number
  fps: number
  pixelRatio: number
  animate: boolean
}

/**
 * Swell costs more per pixel and its light is soft, so extra density is wasted
 * on it. Classic depends on density for its scale, so it is left alone.
 */
function defaultPixelRatio(look: Look): number {
  const ratio = typeof window !== 'undefined' ? window.devicePixelRatio : 1
  return look === 'swell' ? Math.min(ratio, 1.5) : ratio
}

/**
 * Resolves user-provided options against preset defaults and global defaults.
 * Pure function — no WebGL or DOM access needed.
 */
export function resolveOptions(opts: WaveMakerOptions): ResolvedOptions {
  const presetName: PresetName = opts.preset ?? 'ocean'
  const preset: Preset = getPreset(presetName)
  const presetDefaults = preset.defaults ?? {}
  const look = opts.look ?? presetDefaults.look ?? DEFAULT_OPTIONS.look

  return {
    preset: presetName,
    look,
    colors: opts.colors ?? preset.colors,
    speed: opts.speed ?? presetDefaults.speed ?? DEFAULT_OPTIONS.speed,
    amplitude:
      opts.amplitude ?? presetDefaults.amplitude ?? DEFAULT_OPTIONS.amplitude,
    waveCount:
      opts.waveCount ?? presetDefaults.waveCount ?? DEFAULT_OPTIONS.waveCount,
    valley: opts.valley ?? presetDefaults.valley ?? DEFAULT_OPTIONS.valley,
    valleyDepth:
      opts.valleyDepth ??
      presetDefaults.valleyDepth ??
      DEFAULT_OPTIONS.valleyDepth,
    blur: opts.blur ?? presetDefaults.blur ?? DEFAULT_OPTIONS.blur,
    noiseDetail:
      opts.noiseDetail ??
      presetDefaults.noiseDetail ??
      DEFAULT_OPTIONS.noiseDetail,
    fps: opts.fps ?? presetDefaults.fps ?? DEFAULT_OPTIONS.fps,
    pixelRatio:
      opts.pixelRatio ??
      presetDefaults.pixelRatio ??
      defaultPixelRatio(look),
    animate: opts.animate ?? presetDefaults.animate ?? DEFAULT_OPTIONS.animate,
  }
}

/**
 * WaveMaker — animated WebGL wave gradient renderer.
 *
 * Attaches to a canvas element and renders layered wave gradients
 * using simplex noise and a color gradient texture.
 */
export class WaveMaker {
  private _canvas: HTMLCanvasElement
  private _gl: WebGLRenderingContext | WebGL2RenderingContext
  private _isWebGL2: boolean
  private _program: WebGLProgram
  private _texture: WebGLTexture
  private _loop: AnimationLoop
  private _resizeObserver: ResizeObserver | null = null
  /** Only what the caller chose, so preset defaults can fill in the rest */
  private _userOptions: WaveMakerOptions
  private _options: ResolvedOptions
  /** Animation position in seconds, already scaled by speed */
  private _time = 0

  // Cached uniform locations
  private _uniforms: Record<string, WebGLUniformLocation | null> = {}

  // Quad buffer
  private _positionBuffer: WebGLBuffer | null = null

  constructor(canvas: HTMLCanvasElement, options: WaveMakerOptions = {}) {
    this._canvas = canvas
    this._userOptions = { ...options }
    this._options = resolveOptions(options)

    // Create WebGL context
    const { gl, isWebGL2 } = createWebGLContext(canvas)
    this._gl = gl
    this._isWebGL2 = isWebGL2

    // Compile shaders and create program
    const vertexSource = buildVertexShader(isWebGL2)
    const fragmentSource = buildFragmentShader(isWebGL2)
    this._program = createProgram(gl, vertexSource, fragmentSource)
    gl.useProgram(this._program)

    // Set up fullscreen quad geometry
    this._setupQuad()

    // Create and upload gradient texture
    const texture = gl.createTexture()
    if (!texture) {
      throw new Error('Failed to create WebGL texture')
    }
    this._texture = texture
    uploadGradientTexture(gl, this._texture, this._options.colors, this._options.look)

    // Cache uniform locations
    this._cacheUniforms()

    // Set up ResizeObserver
    this._resizeObserver = new ResizeObserver(() => {
      this.handleResize()
    })
    this._resizeObserver.observe(canvas)
    this.syncSize()

    // Create animation loop
    this._loop = new AnimationLoop(
      (delta: number) => {
        this._time += delta * this._options.speed
        this.render()
      },
      this._options.fps
    )

    // Auto-start if configured
    if (this._options.animate) {
      this.play()
    } else {
      // Render a single frame at t=0
      this.render()
    }
  }

  /** Whether the animation is currently playing */
  get isPlaying(): boolean {
    return this._loop.isPlaying
  }

  /** The currently active preset name */
  get currentPreset(): PresetName {
    return this._options.preset
  }

  /** Start or resume animation */
  play(): void {
    this._loop.play()
  }

  /** Pause animation */
  pause(): void {
    this._loop.pause()
  }

  /** Clean up all WebGL resources, observers, and animation */
  destroy(): void {
    this._loop.pause()

    if (this._resizeObserver) {
      this._resizeObserver.disconnect()
      this._resizeObserver = null
    }

    const gl = this._gl

    if (this._positionBuffer) {
      gl.deleteBuffer(this._positionBuffer)
      this._positionBuffer = null
    }

    gl.deleteTexture(this._texture)
    gl.deleteProgram(this._program)
  }

  /** Manually trigger a resize (also called automatically by ResizeObserver) */
  resize(): void {
    this.handleResize()
  }

  /**
   * Update any options on the running instance. Options left out keep their
   * value; an option set to undefined goes back to the preset's default.
   */
  setOptions(options: WaveMakerOptions): void {
    const prev = this._options
    this._userOptions = { ...this._userOptions, ...options }
    const next = (this._options = resolveOptions(this._userOptions))

    if (next.look !== prev.look || next.colors.join() !== prev.colors.join()) {
      uploadGradientTexture(this._gl, this._texture, next.colors, next.look)
    }
    if (next.fps !== prev.fps) this._loop.setFps(next.fps)
    if (next.animate !== prev.animate) {
      if (next.animate) this.play()
      else this.pause()
    }
    this.syncSize()
    this.render()
  }

  /** Switch to a named preset. Clears custom colors, keeps other chosen options */
  setPreset(name: PresetName): void {
    this.setOptions({ preset: name, colors: undefined })
  }

  /** Update the gradient colors */
  setColors(colors: string[]): void {
    this.setOptions({ colors: [...colors] })
  }

  /** Update the animation speed multiplier */
  setSpeed(n: number): void {
    this.setOptions({ speed: n })
  }

  /** Update the wave amplitude multiplier */
  setAmplitude(n: number): void {
    this.setOptions({ amplitude: n })
  }

  /** Set up the fullscreen quad (2 triangles covering clip space) */
  private _setupQuad(): void {
    const gl = this._gl
    const vertices = new Float32Array([
      -1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1,
    ])

    this._positionBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this._positionBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)

    const posAttr = gl.getAttribLocation(this._program, 'a_position')
    gl.enableVertexAttribArray(posAttr)
    gl.vertexAttribPointer(posAttr, 2, gl.FLOAT, false, 0, 0)
  }

  /** Cache all uniform locations for the shader program */
  private _cacheUniforms(): void {
    const gl = this._gl
    const program = this._program
    const names = [
      'u_time',
      'u_resolution',
      'u_gradient',
      'u_swell',
      'u_amplitude',
      'u_valley',
      'u_valley_depth',
      'u_blur',
      'u_wave_count',
      'u_noise_detail',
    ]
    for (const name of names) {
      this._uniforms[name] = gl.getUniformLocation(program, name)
    }
  }

  /** Resizing a canvas clears it, so draw again even when paused */
  private handleResize(): void {
    if (this.syncSize()) this.render()
  }

  /** Match the canvas to its CSS size * pixel ratio. Returns whether it changed */
  private syncSize(): boolean {
    const dpr = this._options.pixelRatio
    const width = Math.round(this._canvas.clientWidth * dpr)
    const height = Math.round(this._canvas.clientHeight * dpr)
    if (this._canvas.width === width && this._canvas.height === height) return false

    this._canvas.width = width
    this._canvas.height = height
    this._gl.viewport(0, 0, width, height)
    return true
  }

  /** Push current option values to shader uniforms */
  private updateUniforms(): void {
    const gl = this._gl
    const u = this._uniforms
    const o = this._options

    gl.uniform1f(u.u_time, this._time)
    gl.uniform2f(u.u_resolution, this._canvas.width, this._canvas.height)
    gl.uniform1i(u.u_gradient, 0) // texture unit 0
    gl.uniform1f(u.u_swell, o.look === 'swell' ? 1.0 : 0.0)
    gl.uniform1f(u.u_amplitude, o.amplitude)
    gl.uniform1f(u.u_valley, o.valley ? 1.0 : 0.0)
    gl.uniform1f(u.u_valley_depth, o.valleyDepth)
    gl.uniform1f(u.u_blur, o.blur)
    gl.uniform1f(u.u_wave_count, o.waveCount)
    gl.uniform1f(u.u_noise_detail, o.noiseDetail)
  }

  /** Render a single frame at the current time */
  private render(): void {
    const gl = this._gl

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this._texture)

    this.updateUniforms()

    gl.drawArrays(gl.TRIANGLES, 0, 6)
  }
}
