// Live mirror: strands without a prepared map. Small passes find out which way the hair runs in this frame and draw noise
// out along it, so a foil follows the real hair. A photo gets the same maps on the processor (strands.js).
import { makeRng } from './strands.js';
import { COLOR } from './glsl.js';

export const FLOW_SIZE = 256; // power of two: averaged through its mip levels
export const SHEET = 512; // px of the noise picture ..
const SHEET_CM = 16; // .. that covers this much of the head
const CELLS = [0.08, 0.28, 0.95, 3.2]; // cm: single hairs, foils, wide strands, sweep

/** Noise with a cell size per channel, without a seam at its border. */
export function noiseSheet(n = SHEET, perCm = SHEET / SHEET_CM) {
  const rng = makeRng(90210);
  const out = new Uint8Array(n * n * 4);
  CELLS.forEach((cm, c) => {
    const k = Math.max(2, Math.round(n / Math.max(1, cm * perCm)));
    const g = Float32Array.from({ length: k * k }, rng);
    for (let y = 0; y < n; y += 1) {
      const v = (y * k) / n;
      const [y0, fy] = [Math.floor(v), v % 1];
      for (let x = 0; x < n; x += 1) {
        const u = (x * k) / n;
        const [x0, fx] = [Math.floor(u), u % 1];
        const at = (i, j) => g[((y0 + j) % k) * k + ((x0 + i) % k)];
        const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
        const low = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
        out[(y * n + x) * 4 + c] = Math.round((top + (low - top) * fy) * 255);
      }
    }
  });
  return out;
}

/** Which way the strands run. The direction is stored twice as steep, because up and down are the same for a strand. */
export const FLOW = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;       // RG direction, B how clearly it shows
uniform sampler2D uSrc;
uniform sampler2D uAux1; // R hair
uniform vec2 uStep;      // distance of the samples in uv
float tone(float x, float y) { return dot(texture(uSrc, vUv + vec2(x, y) * uStep).rgb, vec3(0.3, 0.59, 0.11)); }
void main() {
  float a = tone(-1.0, -1.0), b = tone(0.0, -1.0), c = tone(1.0, -1.0), d = tone(-1.0, 0.0);
  float e = tone(1.0, 0.0), f = tone(-1.0, 1.0), g = tone(0.0, 1.0), h = tone(1.0, 1.0);
  vec2 slope = vec2(c + 2.0 * e + h - a - 2.0 * d - f, f + 2.0 * g + h - a - 2.0 * b - c) * 0.25;
  float power = dot(slope, slope);
  // a hard edge says no more than a strand that shows clearly, camera noise says little
  float clear = smoothstep(0.5, 0.95, texture(uAux1, vUv).r) * power / (power + 0.002);
  vec2 way = vec2(slope.y * slope.y - slope.x * slope.x, -2.0 * slope.x * slope.y) / max(power, 1e-9);
  outColor = vec4(0.5 + 0.5 * way * clear, clear, 1.0);
}`;

/**
 * Draws noise out along the strands: first a short walk (hairs of a centimetre, with the light and dark strands of the
 * hair itself in it), then a long one over its result (foils from the root to the tips).
 */
export const WALK = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;        // R hairs, G foils, B wide strands, A sweep; after the long walk every value is equally frequent
uniform sampler2D uSrc;
uniform sampler2D uAux1;
uniform sampler2D uHair;
uniform sampler2D uFlow;
uniform sampler2D uNoise;
uniform sampler2D uWalk;  // result of the short walk
uniform vec2 uSize;       // px
uniform vec4 uHead;       // xy top of the forehead (px), zw direction to the crown per cm
uniform float uCm;        // px per cm
uniform float uNoiseLod;
uniform float uOwnLod;
uniform float uLong;
${COLOR}
vec2 onHead(vec2 px) {     // cm to the right, cm up
  vec2 r = px - uHead.xy;
  return vec2(r.y * uHead.z - r.x * uHead.w, dot(r, uHead.zw));
}
vec2 wayAt(vec2 uv) {
  vec2 way = textureLod(uFlow, uv, 2.6).rg * 2.0 - 1.0;
  // where nothing shows (black hair): from the parting over the head, then straight down
  vec2 h = onHead(uv * uSize) + vec2(0.0, 3.0);
  vec2 fall = h.y > 0.0 ? normalize(vec2(h.y, -h.x) + 1e-4) : vec2(0.0, -1.0);
  vec2 up = uHead.zw * uCm;
  vec2 dir = fall.x * vec2(-up.y, up.x) + fall.y * up;
  way += 0.06 * vec2(dir.x * dir.x - dir.y * dir.y, 2.0 * dir.x * dir.y);
  float a = 0.5 * atan(way.y, way.x);
  return vec2(cos(a), sin(a));
}
vec4 at(vec2 uv) {
  if (uLong > 0.5) return textureLod(uWalk, uv, 0.0);
  vec4 n = textureLod(uNoise, onHead(uv * uSize) / ${SHEET_CM}.0, uNoiseLod);
  vec4 near = textureLod(uHair, uv, uOwnLod);
  float own = clamp((stops(toLinear(textureLod(uSrc, uv, 0.0).rgb)) - stops(toLinear(near.rgb / max(near.a, 0.01)))) / 0.8, -1.0, 1.0);
  return n + vec4(0.12, 0.3, 0.3, 0.0) * own * smoothstep(0.05, 0.3, near.a);
}
// how rare a value is among averaged noise -> 0..1, equally frequent
vec4 rank(vec4 v, vec4 wide) { return 0.5 + 0.5 * tanh(0.85 * (v - 0.5) / wide); }
void main() {
  if (texture(uAux1, vUv).r < 0.12) {
    outColor = vec4(0.5);
    return;
  }
  float far = uLong > 0.5 ? 0.6 : 0.09;  // cm per step
  int steps = uLong > 0.5 ? 10 : 5;
  vec4 own = at(vUv);
  vec4 sum = own;
  vec4 n = vec4(1.0);
  for (int way = -1; way <= 1; way += 2) {
    vec2 uv = vUv;
    vec2 dir = wayAt(uv) * float(way);
    for (int k = 0; k < steps; k++) {
      uv += dir * far * uCm / uSize;
      if (texture(uAux1, uv).r < 0.35 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
      // single hairs stay short, wide sweeps too
      vec4 count = vec4(uLong > 0.5 && k > 1 ? 0.0 : 1.0, 1.0, 1.0, k > 6 ? 0.0 : 1.0);
      sum += at(uv) * count;
      n += count;
      vec2 next = wayAt(uv);
      dir = dot(next, dir) < 0.0 ? -next : next;
    }
  }
  vec4 v = sum / n;
  if (uLong < 0.5) {
    outColor = v;
    return;
  }
  // curls turn too fast for a long walk: there the curls of the picture themselves carry the colour
  vec3 f = textureLod(uFlow, vUv, 1.6).rgb;
  float along = length(f.rg * 2.0 - 1.0) / max(f.b, 1e-3);
  float curl = (1.0 - smoothstep(0.4, 0.7, along)) * smoothstep(0.02, 0.1, f.b);
  vec4 long4 = rank(v, vec4(0.09, 0.042, 0.075, 0.15));
  vec4 near4 = rank(own, vec4(0.13, 0.16, 0.2, 0.2));
  outColor = mix(long4, near4, vec4(0.0, 0.6, 0.35, 0.0) * curl);
}`;

/** px per cm and place of the head in the picture, for the noise to sit on; without a face the hair itself tells. */
export function anchorOf(top, span, size) {
  const up = Math.hypot(top[2], top[3]);
  if (up > 1e-9) return { head: top, cm: 1 / up };
  const cm = Math.max(4, ((span[1] - span[0]) * size.h) / 28);
  return { head: [size.w / 2, span[0] * size.h + 6 * cm, 0, -1 / cm], cm };
}
