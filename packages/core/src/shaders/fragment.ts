import { noiseGLSL } from './noise'

/**
 * Builds the wave gradient fragment shader.
 *
 * The default 'silk' look lights each wave as a fold, or as a glowing ribbon
 * when valley is on. The 'classic' look keeps the two modes from 0.1:
 * - Alex Harri mode (valley off): Full-canvas flowing gradient with subtle wave boundaries.
 *   Faithfully adapted from https://alexharri.com/blog/webgl-gradients
 * - Stitch mode (valley on): Dark background with luminous aurora-like wave bands.
 *   Inspired by the Google Stitch landing page (stitch.withgoogle.com).
 */
export function buildFragmentShader(isWebGL2: boolean): string {
  const versionHeader = isWebGL2
    ? '#version 300 es\nprecision highp float;\n'
    : 'precision highp float;\n'

  const textureSample = isWebGL2 ? 'texture' : 'texture2D'
  const fragColorDecl = isWebGL2 ? 'out vec4 fragColor;\n' : ''
  const fragColorName = isWebGL2 ? 'fragColor' : 'gl_FragColor'

  return `${versionHeader}
${fragColorDecl}
uniform float u_time;
uniform vec2 u_resolution;
uniform sampler2D u_gradient;

uniform float u_silk;
uniform float u_pixel_ratio;
uniform float u_amplitude;
uniform float u_valley;
uniform float u_valley_depth;
uniform float u_blur;
uniform float u_wave_count;
uniform float u_noise_detail;

const float PI = 3.14159;

${noiseGLSL}

// Set at the top of main(). Classic measures in device pixels, as 0.1 did;
// silk measures in CSS pixels so every screen density shows the same wave.
vec2 fc;
vec2 res;
float x_scale = 1.0;
float blur_px = 345.0;

// Center x coordinate (from Alex Harri's get_x)
float get_x() {
  return 900.0 + (fc.x - res.x / 2.0) * x_scale;
}

// Utility functions
float smooth5(float t) {
  return t * t * t * (t * (6.0 * t - 15.0) + 10.0);
}

float lerp(float a, float b, float t) {
  return a * (1.0 - t) + b * t;
}

float ease_in(float x) {
  return 1.0 - cos((x * PI) * 0.5);
}

// Wave blur part — multi-sample blur for smooth edges
float wave_alpha_part(float dist, float blur_amount, float t) {
  float e = mix(0.90000, 1.20000, t);
  float v = pow(blur_amount, e);
  v = ease_in(v);
  v = smooth5(v);
  v = clamp(v, 0.008, 1.0);
  v *= blur_px * u_blur;
  float alpha = clamp(0.5 + dist / v, 0.0, 1.0);
  alpha = smooth5(alpha);
  return alpha;
}

// Background noise — stacked 3D simplex for color variation
float background_noise(float offset) {
  const float S = 0.064;
  const float L = 0.00085;
  const float L1 = 1.5, L2 = 0.9, L3 = 0.6;
  const float LY1 = 1.00, LY2 = 0.85, LY3 = 0.70;
  const float F = 0.04;
  const float Y_SCALE = 1.0 / 0.27;

  float x = get_x() * L;
  float y = fc.y * L * Y_SCALE;
  float time = u_time + offset;
  float x_shift = time * F;
  float sum = 0.5;
  sum += simplex_noise(vec3(x * L1 +  x_shift * 1.1, y * L1 * LY1, time * S)) * 0.30;
  if (u_noise_detail >= 2.0)
    sum += simplex_noise(vec3(x * L2 + -x_shift * 0.6, y * L2 * LY2, time * S)) * 0.25;
  if (u_noise_detail >= 3.0)
    sum += simplex_noise(vec3(x * L3 +  x_shift * 0.8, y * L3 * LY3, time * S)) * 0.20;
  return sum;
}

// Wave boundary noise — stacked 2D simplex at different frequencies
float wave_y_noise(float offset) {
  float time = u_time + offset;
  float x = get_x() * 0.000845;
  float y = time * 0.075;
  float x_shift = time * 0.026;

  float sum = 0.0;
  sum += simplex_noise(vec2(x * 1.30 + x_shift, y * 0.54)) * 0.85;
  sum += simplex_noise(vec2(x * 1.00 + x_shift, y * 0.68)) * 1.15;
  sum += simplex_noise(vec2(x * 0.70 + x_shift, y * 0.59)) * 0.60;
  sum += simplex_noise(vec2(x * 0.40 + x_shift, y * 0.48)) * 0.40;
  return sum;
}

// Blur bias — oscillates over time for breathing effect
float calc_blur_bias() {
  const float S = 0.261;
  float bias_t = (sin(u_time * S) + 1.0) * 0.5;
  return lerp(-0.17, -0.04, bias_t);
}

// Blur factor — noise-modulated for irregular edge softness
float calc_blur(float offset) {
  float time = u_time + offset;
  float x = get_x() * 0.0011;

  float blur_fac = calc_blur_bias();
  blur_fac += simplex_noise(vec2(x * 0.60 + time * 0.03, time * 0.07 * 0.7)) * 0.5;
  blur_fac += simplex_noise(vec2(x * 1.30 + time * 0.03 * -0.8, time * 0.07)) * 0.4;
  blur_fac = (blur_fac + 1.0) * 0.5;
  blur_fac = clamp(blur_fac, 0.0, 1.0);
  return blur_fac;
}

// Wave alpha given a pre-computed wave Y position
float wave_alpha_at(float wave_y, float offset) {
  float dist = wave_y - fc.y;
  float blur_fac = calc_blur(offset);

  const float PART = 1.0 / 7.0;
  float sum = 0.0;
  for (int i = 0; i < 7; i++) {
    float t = PART * float(i);
    sum += wave_alpha_part(dist, blur_fac, t) * PART;
  }
  return sum;
}

// Wave alpha with built-in Alex Harri geometry (no valley)
float wave_alpha_harri(float Y, float wave_height, float offset) {
  float wave_y = Y + wave_y_noise(offset) * wave_height * u_amplitude;
  return wave_alpha_at(wave_y, offset);
}

vec3 calc_color(float lightness) {
  lightness = clamp(lightness, 0.0, 1.0);
  return vec3(${textureSample}(u_gradient, vec2(lightness, 0.5)));
}

// =============================================
// SILK — lit, overlapping folds
// =============================================

// Color field for one layer. d is the distance below its crest, so the bands
// run along the wave instead of across the screen.
float silk_field(float d, float offset) {
  float t = u_time + offset;
  vec2 p = vec2(get_x() * 0.0011, d / res.y * 1.1);
  p += 0.30 * vec2(
    simplex_noise(vec3(p * 0.8, t * 0.05)),
    simplex_noise(vec3(p * 0.8 + 7.3, t * 0.05))
  );
  float sum = 0.0;
  float amp = 0.26;
  vec2 freq = vec2(1.0);
  float dir = 1.0;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= u_noise_detail) break;
    sum += amp * simplex_noise(vec3(p * freq + vec2(t * 0.03 * dir, 0.0), t * 0.06));
    // Finer octaves stretch along the wave, so detail reads as threads, not clouds
    amp *= 0.36;
    freq *= vec2(1.25, 2.1);
    dir = -dir;
  }
  return sum;
}

// Lay one fold over what is behind it: shadow above the crest, light on it.
float silk_fold(float behind, float wave_y, float offset) {
  float h = res.y;
  float d = wave_y - fc.y;
  float shadow = 0.20 * exp(min(d, 0.0) / (0.10 * h));
  float light = 0.20 * exp(-max(d, 0.0) / (0.09 * h));
  float depth = 0.14 * smoothstep(0.0, 0.5 * h, d);
  float fold = 0.48 + silk_field(d, offset) + light - depth;
  return mix(behind - shadow, fold, wave_alpha_at(wave_y, offset));
}

// Lay one glowing ribbon over what is behind it, fading out below the crest.
vec3 silk_ribbon(vec3 behind, float wave_y, float offset) {
  float h = res.y;
  float d = wave_y - fc.y;
  float a = wave_alpha_at(wave_y, offset);
  float body = a * exp(-max(d, 0.0) / (0.26 * h));
  float crest = exp(-abs(d) / (0.035 * h));
  float halo = (1.0 - a) * 0.22 * exp(min(d, 0.0) / (0.07 * h));
  vec3 color = calc_color(0.62 + 1.1 * silk_field(d, offset));
  return mix(behind, color * (1.0 + 0.35 * crest), clamp(body + halo + 0.25 * crest, 0.0, 1.0));
}

vec3 silk() {
  float h = res.y;
  if (u_valley > 0.5) {
    float edge = abs(fc.x / res.x * 2.0 - 1.0);
    // Tied to width on tall screens, or a phone gets a steep V over the content
    float rise = u_valley_depth * min(h, res.x) * 1.25 * pow(edge, 2.4);
    // Square root keeps low amplitudes from flattening into a plain bowl
    float amp = sqrt(max(u_amplitude, 0.0)) * h;
    vec3 col = calc_color(0.0);
    if (u_wave_count >= 2.0)
      col = silk_ribbon(col, 0.27 * h + rise + wave_y_noise(8100.0) * 0.08 * amp, 8100.0);
    col = silk_ribbon(col, 0.17 * h + rise * 0.85 + wave_y_noise(5475.0) * 0.09 * amp, 5475.0);
    if (u_wave_count >= 3.0)
      col = silk_ribbon(col, 0.07 * h + rise * 0.7 + wave_y_noise(12300.0) * 0.07 * amp, 12300.0);
    return col;
  }

  float amp = u_amplitude * h;
  float L = 0.40 + silk_field(1.2 * h - fc.y, -192.4);
  if (u_wave_count >= 2.0)
    L = silk_fold(L, 0.84 * h + wave_y_noise(8100.0) * 0.13 * amp, 8100.0);
  L = silk_fold(L, 0.48 * h + wave_y_noise(5475.0) * 0.16 * amp, 5475.0);
  if (u_wave_count >= 3.0)
    L = silk_fold(L, 0.20 * h + wave_y_noise(12300.0) * 0.11 * amp, 12300.0);
  return calc_color(L);
}

// Interleaved gradient noise: under one color step, enough to hide banding
float dither() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
}

void main() {
  fc = gl_FragCoord.xy;
  res = u_resolution;

  if (u_silk > 0.5) {
    fc /= u_pixel_ratio;
    res /= u_pixel_ratio;
    // Narrow screens squeeze the wave so a phone still shows a full curve
    x_scale = clamp(1100.0 / res.x, 1.0, 2.0);
    blur_px = min(345.0, res.y * 0.45);
    ${fragColorName} = vec4(silk() + dither() / 255.0, 1.0);
    return;
  }

  float h = res.y;
  float w = res.x;

  if (u_valley > 0.5) {
    // =============================================
    // STITCH MODE — luminous aurora waves on dark background
    // =============================================
    // Most of the screen is black. Waves live in the bottom ~35%.
    // The valley pushes waves upward at left/right edges, creating
    // a U-shape with a dark center for content.
    // Additive composition: overlapping waves get brighter.

    float nx = fc.x / w; // 0..1 across screen
    float ny = fc.y / h; // 0..1 up screen

    // Valley curve: smooth U-shape, steep at edges, flat in center.
    float edge_dist = abs(nx * 2.0 - 1.0); // 0 at center, 1 at edges
    float valley_curve = pow(edge_dist, 2.0);
    float valley_push = u_valley_depth * h * 1.5 * valley_curve;

    // Wave base positions — confined to bottom 35% of screen
    float W1_BASE = 0.18 * h;
    float W2_BASE = 0.30 * h;
    float W3_BASE = 0.08 * h;

    // Moderate wave heights
    float W1_H = 0.15 * h;
    float W2_H = 0.12 * h;
    float W3_H = 0.10 * h;

    // Compute wave Y positions: base + valley push + noise
    float w1_y = W1_BASE + valley_push + wave_y_noise(5475.0) * W1_H * u_amplitude;
    float w2_y = W2_BASE + valley_push + wave_y_noise(8100.0) * W2_H * u_amplitude;
    float w3_y = W3_BASE + valley_push + wave_y_noise(12300.0) * W3_H * u_amplitude;

    // Wave alphas
    float w1_a = wave_alpha_at(w1_y, 5475.0);
    float w2_a = u_wave_count >= 2.0 ? wave_alpha_at(w2_y, 8100.0) : 0.0;
    float w3_a = u_wave_count >= 3.0 ? wave_alpha_at(w3_y, 12300.0) : 0.0;

    // Per-wave color variation via background noise.
    // Remap to 0..1 range (background_noise returns ~0.2-0.8)
    float w1_color = clamp((background_noise(273.3) - 0.3) * 2.0, 0.0, 1.0);
    float w2_color = clamp((background_noise(623.1) - 0.3) * 2.0, 0.0, 1.0);
    float w3_color = clamp((background_noise(911.7) - 0.3) * 2.0, 0.0, 1.0);

    // ADDITIVE composition on black background.
    // Lightness values target the upper portion of the gradient
    // (0.0-0.33 is black in the gradient, 0.33+ is where color starts).
    // Each wave adds a modest amount; overlap brightens.
    float lightness = 0.0; // pure black background

    // Wave 1 (main): lightness in 0.33-0.60 range (purple zone)
    lightness += w1_a * (0.33 + w1_color * 0.27);
    // Wave 2 (secondary): lightness in 0.35-0.65 range
    lightness += w2_a * (0.35 + w2_color * 0.30);
    // Wave 3 (accent): lightness in 0.30-0.55 range
    if (u_wave_count >= 3.0)
      lightness += w3_a * (0.30 + w3_color * 0.25);

    lightness = clamp(lightness, 0.0, 1.0);
    ${fragColorName} = vec4(calc_color(lightness), 1.0);

  } else {
    // =============================================
    // ALEX HARRI MODE — full-canvas flowing gradient
    // =============================================
    float WAVE1_Y = 0.45 * h;
    float WAVE2_Y = 0.90 * h;
    float WAVE3_Y = 0.25 * h;
    float WAVE1_HEIGHT = 0.195 * h;
    float WAVE2_HEIGHT = 0.144 * h;
    float WAVE3_HEIGHT = 0.12 * h;

    float bg_lightness = background_noise(-192.4);
    float w1_lightness = background_noise( 273.3);
    float w2_lightness = background_noise( 623.1);
    float w3_lightness = background_noise( 911.7);

    float w1_alpha = wave_alpha_harri(WAVE1_Y, WAVE1_HEIGHT, 112.5 * 48.75);
    float w2_alpha = u_wave_count >= 2.0 ? wave_alpha_harri(WAVE2_Y, WAVE2_HEIGHT, 225.0 * 36.00) : 0.0;
    float w3_alpha = u_wave_count >= 3.0 ? wave_alpha_harri(WAVE3_Y, WAVE3_HEIGHT, 337.5 * 24.00) : 0.0;

    float lightness = bg_lightness;
    lightness = lerp(lightness, w2_lightness, w2_alpha);
    lightness = lerp(lightness, w1_lightness, w1_alpha);
    lightness = lerp(lightness, w3_lightness, w3_alpha);

    ${fragColorName} = vec4(calc_color(lightness), 1.0);
  }
}
`
}
