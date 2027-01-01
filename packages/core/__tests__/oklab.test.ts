import { describe, it, expect } from 'vitest'
import { oklabRamp } from '../src/renderer/oklab'

const at = (ramp: Uint8ClampedArray, i: number) => [...ramp.slice(i * 4, i * 4 + 4)]

describe('oklabRamp', () => {
  it('passes exactly through every stop', () => {
    const ramp = oklabRamp([[10, 12, 16], [42, 122, 223], [58, 240, 160]], 5)
    expect(at(ramp, 0)).toEqual([10, 12, 16, 255])
    expect(at(ramp, 2)).toEqual([42, 122, 223, 255])
    expect(at(ramp, 4)).toEqual([58, 240, 160, 255])
  })

  it('keeps midtones brighter than an sRGB blend', () => {
    const [r, g] = at(oklabRamp([[255, 0, 0], [0, 255, 0]], 3), 1)
    expect(r).toBeGreaterThan(128)
    expect(g).toBeGreaterThan(128)
  })
})
