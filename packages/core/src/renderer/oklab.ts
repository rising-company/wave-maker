/** sRGB color, 0-255 per channel */
export type RGB = [number, number, number]

const toLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4

const toGamma = (c: number) =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055

function toOklab(rgb: RGB): RGB {
  const [r, g, b] = rgb.map((c) => toLinear(c / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function fromOklab([L, a, b]: RGB): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear: RGB = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear.map((c) =>
    Math.round(255 * toGamma(Math.min(1, Math.max(0, c))))
  ) as RGB
}

/** Evenly spaced color stops blended in OKLab, as RGBA bytes. */
export function oklabRamp(stops: RGB[], size: number): Uint8ClampedArray {
  const labs = stops.map(toOklab)
  const out = new Uint8ClampedArray(size * 4)
  for (let i = 0; i < size; i++) {
    const t = (i / (size - 1)) * (labs.length - 1)
    const k = Math.min(Math.floor(t), labs.length - 2)
    const mix = labs[k].map((c, n) => c + (labs[k + 1][n] - c) * (t - k)) as RGB
    out.set([...fromOklab(mix), 255], i * 4)
  }
  return out
}
