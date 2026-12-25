// Shared GLSL for the hair engine: colour spaces and the pigment model.
//
// The pigment model keeps the light that falls on the hair and replaces only the pigment:
//   volume  = how bright this part of the head is compared with the whole hair (large scale)
//   strand  = how bright this strand is compared with its neighbours (small scale)
// Both are kept in stops (log2). The colour at each lightness then follows a curve measured on photos of real
// hair, and the first reflection on a single strand has the colour of the lamp, not of the dye. That is what
// makes a colour look dyed and not painted.

export const COLOR = `
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
const float FLOOR = 0.0035;
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 toSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
float stops(vec3 linear) { return log2(max(dot(linear, LUM), 0.0) + FLOOR); }
`;

export const PIGMENT = `
uniform float uFinishSpec;
uniform float uFinishTight;
uniform vec3 uFinishTint;
uniform float uLightSpec;

// CIELAB from and to linear light
vec3 labOf(vec3 c) {
  vec3 x = mat3(0.4124564, 0.2126729, 0.0193339, 0.3575761, 0.7151522, 0.1191920, 0.1804375, 0.0721750, 0.9503041) * c;
  x /= vec3(0.95047, 1.0, 1.08883);
  vec3 f = mix(7.787037 * x + 0.1379310, pow(max(x, vec3(0.0)), vec3(1.0 / 3.0)), step(0.008856, x));
  return vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
}
vec3 linOf(vec3 lab) {
  float y = (lab.x + 16.0) / 116.0;
  vec3 f = vec3(y + lab.y / 500.0, y, y - lab.z / 200.0);
  vec3 x = mix((f - 0.1379310) / 7.787037, f * f * f, step(0.2068966, f)) * vec3(0.95047, 1.0, 1.08883);
  return mat3(3.2404542, -0.9692660, 0.0556434, -1.5371385, 1.8760108, -0.2040259, -0.4985314, 0.0415560, 1.0572252) * x;
}
float lightness(float y) { return y > 0.008856 ? 116.0 * pow(y, 1.0 / 3.0) - 16.0 : 903.3 * max(y, 0.0); }

// A shade card shows the light parts of the hair: light shades need room above the mid tone for their shine.
float midTone(vec3 dye) {
  float mid = stops(dye);
  return mid - max(0.0, mid + 2.6) * 0.36;
}

// tone in stops around the mid tone of the hair -> dyed colour in linear light
// strand = the part of the tone that belongs to single strands: only those mirror the lamp
// The colour curve is measured on photos of real brown, golden and red hair: the colour is equally strong from the mid
// tones up to the light strands, gets weaker in the shade and pale close to white. Golden hair is never yellower than
// about 32 (more looks like paint) but keeps its red part, without it the colour turns khaki.
vec3 pigment(vec3 dye, float t, float strand) {
  float gloss = uFinishSpec * uLightSpec;
  t *= t > 0.0 ? clamp(0.55 + 0.45 * gloss, 0.6, 1.2) : 1.0;
  t = t < 0.0 ? -3.2 * tanh(-t / 3.2) : 2.3 * tanh(t / 2.3);
  float mid = midTone(dye);
  float shine = max(0.0, t + mid + 0.9);
  float light = lightness(exp2(t + mid - 0.36 * shine * shine / (0.6 + shine)));
  vec2 tint = labOf(dye).yz;
  float strong = max(length(tint), 1e-3);
  float hue = atan(tint.y, tint.x);
  float warm = smoothstep(0.30, 0.60, hue) * (1.0 - smoothstep(1.75, 2.05, hue));
  float gold = warm * smoothstep(0.96, 1.28, hue);
  float most = mix(mix(200.0, 62.0, warm), 46.0, gold);
  float held = most * tanh(strong / most) / strong;
  float shade = tanh(1.35 * light / max(lightness(exp2(mid)), 1.0)) / 0.874;
  float pale = 1.0 - 0.55 * smoothstep(64.0, 100.0, light);
  float lamp = pow(clamp((0.35 * t + 0.85 * strand - 0.15 - 0.25 * uFinishTight) / 1.4, 0.0, 1.0), 1.4) * 0.24 * gloss;
  tint *= vec2(mix(held, 1.0, 0.8 * gold), held);
  tint.x = mix(tint.x, max(tint.x, 0.17 * tint.y), gold); // yellow without any red looks green on hair
  // the shade of blonde hair is a warm brown, of cool blondes too (grey-green otherwise); only their light parts stay cool
  float deep = 1.0 - smoothstep(0.55, 1.15, light / max(lightness(exp2(mid)), 1.0));
  tint.x = mix(tint.x, max(tint.x, 0.42 * tint.y), gold * mix(0.8 * deep, 0.35 + 0.65 * deep, smoothstep(20.0, 32.0, strong)));
  tint *= shade * pale * (1.0 - clamp(lamp, 0.0, 0.7));
  vec3 c = linOf(vec3(light, tint)) * mix(vec3(1.0), uFinishTint, clamp(lamp * 2.0, 0.0, 1.0));
  return clamp(c, vec3(0.0), vec3(1.0));
}

// light scatters through light hair and fills its shadows, dark hair keeps them
float contrastFor(vec3 dye) { return clamp(exp2((-3.4 - midTone(dye)) * 0.2), 0.7, 1.12); }
`;

/** Rows stay top-down like the uploaded photo: uRows = 1 for passes into a texture, -1 for the screen. */
export const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform float uRows;
void main() {
  vUv = vec2(aPos.x, aPos.y * uRows) * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * Pass 1 (small): splits the frame into "surely hair" and "surely not hair", both weighted.
 * Their mip levels give, at any pixel, the average colour of the hair and of the surroundings near it.
 */
export const SPLIT = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 oHair;
layout(location = 1) out vec4 oRest;
uniform sampler2D uSrc;
uniform sampler2D uAux1;
uniform vec2 uReach;
void main() {
  vec3 c = texture(uSrc, vUv).rgb;
  float a = texture(uAux1, vUv).r;
  float lo = a;
  float hi = a;
  for (int i = 0; i < 8; i++) {
    float w = float(i) * 0.7853982;
    float s = texture(uAux1, vUv + vec2(cos(w), sin(w)) * uReach).r;
    lo = min(lo, s);
    hi = max(hi, s);
  }
  float hair = smoothstep(0.70, 0.95, lo);
  float rest = 1.0 - smoothstep(0.03, 0.22, hi);
  hair *= step(0.1, hair);
  rest *= step(0.1, rest);
  oHair = vec4(c * hair, hair);
  oRest = vec4(c * rest, rest);
}`;

export const NEAREST = `
// nearest known colour around uv: fine levels win as soon as they hold something
vec4 nearest(sampler2D s, vec2 uv, float from) {
  vec4 acc = vec4(0.0);
  float k = 1.0;
  for (int i = 0; i < 9; i++) {
    vec4 t = textureLod(s, uv, from + float(i));
    acc += t * k * smoothstep(0.01, 0.06, t.a);   // too little to trust: ask the next level
    k *= 0.14;
  }
  if (acc.a < 1e-5) acc = textureLod(s, vec2(0.5), 14.0) * 1e-3;
  return vec4(acc.rgb / max(acc.a, 1e-6), acc.a);
}
`;

/**
 * Pass 2 (full size): the hair mask, strand by strand. Between "surely hair" and "surely not hair" every pixel
 * is a mix of the two colours next to it, so its place on the line between them is its share of hair.
 */
export const MATTE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform sampler2D uAux1;
uniform sampler2D uAux2;    // R ears, eyebrows and lashes, G skin of the whole face (photo only)
uniform sampler2D uAux3;    // strand noise along the hair (photo only)
uniform sampler2D uHair;
uniform sampler2D uRest;
uniform vec3 uSkin;         // cheeks, linear
uniform vec4 uTop;          // xy top of the forehead (px), zw direction to the crown per cm (0 = no face)
uniform vec3 uFray;         // how far strands may stand out where the picture cannot tell (xy uv, photo only), z how wild
uniform float uCurls;       // 1 = curls (photo only)
${NEAREST}
// how much two sRGB colours differ in tint, whatever their brightness
float tintGap(vec3 a, vec3 b) {
  a = max(a, vec3(0.02));
  b = max(b, vec3(0.02));
  return 2.2 * length(log2(a.rb / a.g) - log2(b.rb / b.g));
}
// Loose strands stand further out than the mask knows. In front of a wall they still show: they leave its colour in the
// direction of the hair colour. Not in front of skin, where every shadow does the same, and not on the ears.
float loose() {
  if (textureLod(uHair, vUv, 3.0).a < 0.004) return 0.0;
  vec2 rel = vUv * vec2(textureSize(uSrc, 0)) - uTop.xy;
  float up = dot(rel, uTop.zw);
  float side = abs(rel.x * uTop.w - rel.y * uTop.z);
  float free = max(smoothstep(-6.0, -4.0, up), smoothstep(10.0, 12.0, side) * smoothstep(-24.0, -20.0, up));
  if (free < 0.01) return 0.0;
  vec3 F = nearest(uHair, vUv, 2.0).rgb;
  vec3 B = nearest(uRest, vUv, 3.0).rgb;
  vec3 c = texture(uSrc, vUv).rgb - B;
  vec3 d = F - B;
  float len = max(dot(d, d), 1e-4);
  float along = dot(c, d) / len;
  float aside = length(c - along * d) / sqrt(len);
  float skin = tintGap(B, pow(uSkin, vec3(1.0 / 2.2)));
  return free * smoothstep(0.10, 0.75, along) * (1.0 - smoothstep(0.35, 0.7, aside)) * smoothstep(0.02, 0.08, len) * smoothstep(0.35, 0.6, skin);
}
// Between curls at the outline the wall shines through: such a pixel has the colour of what is behind the head.
float hole(vec3 c) {
  float edge = uCurls * smoothstep(0.02, 0.12, textureLod(uRest, vUv, 4.0).a);
  if (edge < 0.01) return 0.0;
  vec3 B = nearest(uRest, vUv, 2.0).rgb;
  vec3 d = nearest(uHair, vUv, 3.0).rgb - B;
  float len = max(dot(d, d), 1e-4);
  float line = clamp(dot(c - B, d) / len, 0.0, 1.0);
  float aside = length(c - B - line * d) / sqrt(len);
  return edge * smoothstep(0.03, 0.12, len) * (1.0 - smoothstep(0.25, 0.5, aside)) * (1.0 - line);
}
void main() {
  float soft = texture(uAux1, vUv).r;
  float hair = texture(uHair, vUv).a;
  float rest = texture(uRest, vUv).a;
  float a = soft;
  float wide = soft;
  float lo = soft;
  float hi = soft;
  if (uFray.x > 0.0) {
    for (int i = 0; i < 12; i++) {
      float w = float(i) * 2.399963;
      float s = texture(uAux1, vUv + vec2(cos(w), sin(w)) * uFray.xy * sqrt((float(i) + 0.5) / 12.0)).r;
      wide += s;
      lo = min(lo, s);
      hi = max(hi, s);
    }
    wide /= 13.0;
  }
  if ((hair < 0.995 && rest < 0.995) || (uFray.x > 0.0 && wide > 0.02 && wide < 0.98)) {
    vec3 c = texture(uSrc, vUv).rgb;
    vec4 F = nearest(uHair, vUv, 1.0);
    vec4 B = nearest(uRest, vUv, 1.0);
    vec3 d = F.rgb - B.rgb;
    float len = dot(d, d);
    float line = clamp((dot(c - B.rgb, d) / max(len, 1e-4) - 0.06) / 0.86, 0.0, 1.0);
    // a sunlit strand is off that line but still far from the background colour; so is a sunlit bit of skin
    vec2 face = texture(uAux2, vUv).rg;
    float lit = smoothstep(0.30, 0.95, length(c - B.rgb) / max(sqrt(len), 1e-2)) * smoothstep(0.15, 0.5, soft);
    line = max(line, lit * (1.0 - face.g) * smoothstep(-0.15, 0.15, tintGap(c, pow(uSkin, vec3(1.0 / 2.2))) - tintGap(c, F.rgb)));
    float trust = smoothstep(0.006, 0.05, len) * step(1e-5, F.a) * step(1e-5, B.a);
    // black hair on black clothes: nothing to measure, so the edge ends in strands instead of a cut
    vec2 fray = texture(uAux3, vUv).rg - 0.5;
    // only along an edge: no flecks fly off, and black clothes the mask is half sure of get no pattern
    float open = 4.0 * wide * (1.0 - wide) * smoothstep(0.25, 0.7, hi - lo) * uFray.z;
    float guess = smoothstep(0.30, 0.70, wide + open * dot(fray, vec2(0.6, 0.5)));
    a = mix(uFray.x > 0.0 ? guess : smoothstep(0.28, 0.72, soft), mix(line, 1.0, hair) * (1.0 - rest) * smoothstep(0.01, 0.08, soft), trust);
    // the folds of an ear and the eyebrows have the colours of the hair: there the mask alone decides
    a = mix(a, smoothstep(0.45, 0.9, soft), face.r);
    a = max(a, loose() * rest * (1.0 - face.r));
  } else {
    a = hair >= 0.995 ? 1.0 : loose() * (1.0 - texture(uAux2, vUv).r);
  }
  a *= 1.0 - hole(texture(uSrc, vUv).rgb);
  outColor = vec4(a, soft, 0.0, 1.0);
}`;
