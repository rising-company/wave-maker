import { noiseGLSL } from './noise'

/**
 * Builds the wave gradient fragment shader.
 *
 * The default 'swell' look ray-marches a 3D water surface and lights it.
 * The 'classic' look keeps the two flat modes from 0.1:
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

uniform float u_swell;
uniform float u_amplitude;
uniform float u_valley;
uniform float u_valley_depth;
uniform float u_blur;
uniform float u_wave_count;
uniform float u_noise_detail;

const float PI = 3.14159;

${noiseGLSL}

// Center x coordinate (from Alex Harri's get_x)
float get_x() {
  return 900.0 + gl_FragCoord.x - u_resolution.x / 2.0;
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
  v *= 345.0 * u_blur;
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
  float y = gl_FragCoord.y * L * Y_SCALE;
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
  float dist = wave_y - gl_FragCoord.y;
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
// SWELL — a heavy 3D water surface, ray-marched and lit
// =============================================

// Height of the surface, 0..1. Each wave has a sharp crest and a broad trough,
// and drags the ones after it, so crests lean and bunch like real water.
float swell_height(vec2 p, int count, float t) {
  float amp = 1.0;
  float freq = 1.0;
  float speed = 1.0;
  float angle = 0.25;
  float sum = 0.0;
  float total = 0.0;
  for (int i = 0; i < 12; i++) {
    if (i >= count) break;
    vec2 dir = vec2(sin(angle), cos(angle));
    float x = dot(p, dir) * freq + t * speed + float(i) * 2.3;
    float wave = exp(sin(x) - 1.0);
    p -= dir * wave * cos(x) * amp * 0.40 / freq;
    sum += wave * amp;
    total += amp;
    amp *= i < 2 ? 0.58 : 0.47;
    freq *= 1.63;
    speed *= 1.22;
    angle = 1.15 * sin(float(i) * 2.4 + 2.0);
  }
  return sum / total;
}

// World-space surface height. The valley lifts both sides around the content.
float swell_surface(vec3 q, int count, float t, float height) {
  float side = q.x / (1.2 + 0.6 * q.z);
  float valley = u_valley * u_valley_depth * 1.5 * side * side * (1.0 + 0.3 * q.z);
  return swell_height(q.xz * 0.58, count, t) * height + valley;
}

vec3 swell() {
  const float FAR = 30.0;
  // Slow on purpose: at this scale, slow reads as heavy
  float t = u_time * 0.30;
  float amp = max(u_amplitude, 0.0);
  float height = 2.3 * mix(amp, sqrt(amp), u_valley);
  int coarse = 3 + int(u_wave_count);
  int fine = coarse + int(u_noise_detail);

  // Dividing by the frame size alone keeps every screen density identical
  float frame = max(u_resolution.y, u_resolution.x * 0.55);
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / frame;
  // Horizon height from the middle: high for open water, low under content
  float pitch = mix(0.26, -0.20, u_valley) * u_resolution.y / frame;
  vec3 eye = vec3(0.0, 0.95 + height * 0.80, 0.0);
  vec3 ray = normalize(vec3(uv.x, uv.y - pitch, 1.05));

  vec3 deep = calc_color(0.0);
  float glow = exp(-pow(ray.x / ray.z + 0.5, 2.0) * 1.6);
  vec3 sky = mix(deep, calc_color(0.5), (0.10 + 0.45 * glow) * exp(-max(uv.y - pitch, 0.0) * 6.0));

  // March to the surface. Steps grow with distance, where less detail shows.
  float near = 0.0;
  float d = 0.3;
  // Without a valley nothing is taller than height, so skip the empty air
  if (u_valley < 0.5 && eye.y > height) {
    if (ray.y >= 0.0) return sky;
    d = max(d, (height - eye.y) / ray.y);
    near = d;
  }
  bool hit = false;
  for (int i = 0; i < 72; i++) {
    if (d > FAR) break;
    vec3 q = eye + ray * d;
    float gap = q.y - swell_surface(q, coarse, t, height);
    if (gap < 0.0) { hit = true; break; }
    near = d;
    d += max(gap * 0.6, 0.012 + 0.014 * d);
  }
  if (!hit) return sky;
  for (int i = 0; i < 6; i++) {
    float mid = 0.5 * (near + d);
    vec3 q = eye + ray * mid;
    if (q.y < swell_surface(q, coarse, t, height)) d = mid;
    else near = mid;
  }

  vec3 q = eye + ray * d;
  float crest = swell_height(q.xz * 0.58, fine, t);
  vec3 ex = vec3(0.012 + 0.009 * d + 0.012 * u_blur, 0.0, 0.0);
  vec3 ez = ex.yyx;
  vec3 n = normalize(vec3(
    swell_surface(q - ex, fine, t, height) - swell_surface(q + ex, fine, t, height),
    2.0 * ex.x,
    swell_surface(q - ez, fine, t, height) - swell_surface(q + ez, fine, t, height)
  ));

  // Water body: dark in the troughs, light passing through the thin crests
  float face = max(dot(n, normalize(vec3(-0.25, 0.45, -0.85))), 0.0);
  float thin = smoothstep(0.46, 0.86, crest);
  float body = 0.10 + 0.90 * smoothstep(0.30, 0.78, crest) * (0.35 + 0.65 * face);
  vec3 col = mix(deep * 0.7, calc_color(0.20 + 0.28 * face + 0.34 * thin), body);

  // Reflection of the horizon glow, strongest at grazing angles
  vec3 light = normalize(vec3(-0.45, 0.30, 0.90));
  vec3 r = reflect(ray, n);
  float fresnel = pow(1.0 - max(dot(n, -ray), 0.0), 4.0);
  float toward = max(dot(normalize(r.xz + 1e-4), normalize(light.xz)), 0.0);
  vec3 mirrored = mix(deep, calc_color(0.66), exp(-max(r.y, 0.0) * 3.5) * (0.25 + 0.75 * toward * toward));
  col = mix(col, mirrored, clamp(0.05 + 0.90 * fresnel, 0.0, 1.0));

  // Hard light raking over the crests, rolled off so it never clips
  float spec = max(dot(r, light), 0.0);
  vec3 tint = calc_color(0.8);
  col += tint * pow(spec, 9.0) * 0.34 + (0.55 * tint + 0.45) * pow(spec, 90.0) * 0.75;
  col /= 1.0 + max(max(col.r, max(col.g, col.b)) - 0.85, 0.0);

  return mix(col, sky, smoothstep(0.30, 1.0, d / FAR));
}

// Interleaved gradient noise: under one color step, enough to hide banding
float dither() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
}

void main() {
  if (u_swell > 0.5) {
    ${fragColorName} = vec4(swell() + dither() / 255.0, 1.0);
    return;
  }

  float h = u_resolution.y;
  float w = u_resolution.x;

  if (u_valley > 0.5) {
    // =============================================
    // STITCH MODE — luminous aurora waves on dark background
    // =============================================
    // Most of the screen is black. Waves live in the bottom ~35%.
    // The valley pushes waves upward at left/right edges, creating
    // a U-shape with a dark center for content.
    // Additive composition: overlapping waves get brighter.

    float nx = gl_FragCoord.x / w; // 0..1 across screen
    float ny = gl_FragCoord.y / h; // 0..1 up screen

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
