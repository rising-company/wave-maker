/**
 * Manages a requestAnimationFrame loop with FPS throttling.
 */
export class AnimationLoop {
  private _onFrame: (delta: number) => void
  private _interval: number
  private _rafId: number | null = null
  private _lastFrameTime = 0
  private _lastDrawTime = 0
  private _playing = false

  /**
   * @param onFrame Callback invoked each frame with the seconds since the previous frame (pauses excluded)
   * @param fps Target frame rate cap
   */
  constructor(onFrame: (delta: number) => void, fps: number) {
    this._onFrame = onFrame
    this._interval = 1000 / fps
  }

  /** Whether the animation loop is currently running */
  get isPlaying(): boolean {
    return this._playing
  }

  /** Update the target frame rate */
  setFps(fps: number): void {
    this._interval = 1000 / fps
  }

  /** Start or resume the animation loop */
  play(): void {
    if (this._playing) return
    this._playing = true
    this._lastFrameTime = performance.now()
    this._lastDrawTime = this._lastFrameTime
    this._tick()
  }

  /** Pause the animation loop (can be resumed with play) */
  pause(): void {
    this._playing = false
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId)
      this._rafId = null
    }
  }

  private _tick = (): void => {
    if (!this._playing) return
    this._rafId = requestAnimationFrame(this._loop)
  }

  private _loop = (now: number): void => {
    if (!this._playing) return

    const elapsed = now - this._lastFrameTime
    if (elapsed >= this._interval) {
      this._lastFrameTime = now - (elapsed % this._interval)
      const delta = Math.max(0, now - this._lastDrawTime) / 1000
      this._lastDrawTime = now
      this._onFrame(delta)
    }

    this._tick()
  }
}
