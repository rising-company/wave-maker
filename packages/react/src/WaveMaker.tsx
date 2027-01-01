import { useEffect, useRef, type CSSProperties } from 'react'
import {
  WaveMaker as WaveMakerCore,
  type WaveMakerOptions,
} from '@rising-company/wave-maker-core'

export interface WaveMakerProps extends WaveMakerOptions {
  /** CSS class name for the wrapper div */
  className?: string
  /** Inline styles for the wrapper div */
  style?: CSSProperties
  /** HTML id attribute for the wrapper div */
  id?: string
}

const wrapperStyle: CSSProperties = {
  position: 'relative',
  overflow: 'hidden',
}

const canvasStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  display: 'block',
}

export function WaveMaker({
  className,
  style,
  id,
  preset,
  look,
  colors,
  speed,
  amplitude,
  waveCount,
  valley,
  valleyDepth,
  blur,
  noiseDetail,
  fps,
  pixelRatio,
  animate,
}: WaveMakerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const instanceRef = useRef<WaveMakerCore | null>(null)

  // No defaults here: an unset prop must reach core as undefined, so the
  // preset can supply its own value.
  const options: WaveMakerOptions = {
    preset,
    look,
    colors,
    speed,
    amplitude,
    waveCount,
    valley,
    valleyDepth,
    blur,
    noiseDetail,
    fps,
    pixelRatio,
    animate,
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const instance = new WaveMakerCore(canvas, options)
    instanceRef.current = instance

    return () => {
      instance.destroy()
      instanceRef.current = null
    }
    // Created once per mount; later prop changes go through setOptions below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    instanceRef.current?.setOptions(options)
    // colors is compared by value so an inline array does not redraw every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, look, colors?.join(), speed, amplitude, waveCount, valley, valleyDepth, blur, noiseDetail, fps, pixelRatio, animate])

  return (
    <div
      className={className}
      style={{ ...wrapperStyle, ...style }}
      id={id}
    >
      <canvas ref={canvasRef} style={canvasStyle} />
    </div>
  )
}
