// GLSL ES 3.00 shaders for photo-real nail polish.
// The camera frame is uploaded as SRGB8_ALPHA8, so sampling returns LINEAR light; all maths is linear and
// the result is encoded back to sRGB. Three things make polish look real here:
//   1. the outline is the real nail (network mask), not a drawn oval;
//   2. the shading and the highlights of the photo stay: only the paint underneath is exchanged;
//   3. gloss and chrome are reflections of one small studio (key light, strip light, ceiling, floor), looked up
//      with the 3D direction of each nail, so highlights travel over the nail when the hand turns.

export const COPY_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

export const COPY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec3 uTint;       // light preview (salon / daylight / evening hall), linear multiplier
out vec4 outColor;
vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  outColor = vec4(encode(texture(uSrc, vUv).rgb * uTint), 1.0);
}`

export const NAIL_VS = `#version 300 es
in vec2 aLocal;           // nail coordinates in px: x across (signed), y from the cuticle to the tip
uniform vec2 uRes;
uniform vec2 uCuticle;    // px position of the cuticle centre
uniform vec2 uAxis;       // unit vector cuticle -> tip (image space, y down)
uniform vec4 uTile;       // mask tile: centre px, side px, 1 = present
uniform vec2 uTileUp;     // direction of the tile's top edge
out vec2 vLocal;
out vec2 vUv;
out vec2 vTile;
void main() {
  vec2 perp = vec2(-uAxis.y, uAxis.x);
  vec2 p = uCuticle + perp * aLocal.x + uAxis * aLocal.y;
  vec2 d = p - uTile.xy;
  vLocal = aLocal;
  vUv = p / uRes;
  vTile = vec2(dot(d, vec2(-uTileUp.y, uTileUp.x)), -dot(d, uTileUp)) / max(uTile.z, 1.0) + 0.5;
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
}`

export const NAIL_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vUv;
in vec2 vTile;
out vec4 outColor;

uniform sampler2D uSrc;   // the frame (linear light)
uniform sampler2D uMask;  // atlas of nail masks, one tile per nail
uniform vec4 uAtlas;      // tile -> atlas: offset, scale
uniform vec4 uTile;
uniform float uTexel;     // one mask texel in tile units
uniform vec2 uRes;
uniform vec2 uAxis;
uniform vec2 uCenterUv;
uniform float uLen;       // real nail length px
uniform float uExt;       // extension px beyond the real free edge
uniform float uWid;       // nail width px
uniform vec2 uProf[16];   // half widths left / right along the nail, px
uniform mat3 uBasis;      // across, along, outward: the nail's axes in camera space (x right, y down, z to camera)
uniform float uTipRound, uTaper, uPoint, uCoffin;
uniform vec3 uColor, uColor2, uArtColor;
uniform int uArt;         // 0 none 1 french 2 microfrench 3 ombre 4 chrometip 5 halfmoon
uniform float uOpacity, uGloss, uRough, uMetal, uSparkle, uFlake, uIrid, uApex;
uniform int uMode;        // 0 std 1 chrome 2 holo 3 cateye 4 duochrome 5 velvet 6 pearl
uniform float uAlpha, uTime, uSeed, uExposure, uMeanLod, uFrameLod;
uniform vec2 uTilt;
uniform vec3 uKey;        // direction to the main light, camera space
uniform vec3 uIllum;
uniform float uShowEdges;
uniform vec3 uTint;
uniform vec3 uCast;       // colour cast of the photo, for the polish only
uniform float uSat;
uniform float uFeather;   // edge softness px
uniform float uShine;     // 0..1: how clearly the photo shows reflections on this nail
uniform float uWhite;     // where a white free edge begins (0 cuticle .. 1 tip), 1 = none

const float PI = 3.14159265;

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
// Light bounces between metal flakes and takes on more of their colour: the shadow of gold is brown, not olive.
vec3 inMetal(vec3 c, float light) {
  vec3 d = pow(max(c, vec3(0.002)), vec3(1.6));
  return mix(d * lum(c) / max(lum(d), 0.0005), c, clamp(light, 0.0, 1.0));
}
vec3 rainbow(float t) { return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67))); }

// ------------------------------------------------------------------ outline
float mask(vec2 t) {
  vec2 h = vec2(uTexel * 0.5);
  vec2 inside = step(vec2(0.0), t) * step(t, vec2(1.0));
  return texture(uMask, uAtlas.xy + clamp(t, h, 1.0 - h) * uAtlas.zw).r * inside.x * inside.y;
}
// cubic B-spline lookup: no stair steps when the mask is enlarged
float maskCubic(vec2 t) {
  vec2 p = t / uTexel - 0.5;
  vec2 f = fract(p);
  p = floor(p) + 0.5;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (p - 1.0 + w1 / g0) * uTexel;
  vec2 b = (p + 1.0 + w3 / g1) * uTexel;
  return (mask(a) * g0.x + mask(vec2(b.x, a.y)) * g1.x) * g0.y + (mask(vec2(a.x, b.y)) * g0.x + mask(b) * g1.x) * g1.y;
}
vec2 profile(float y) {
  float t = clamp(y / uLen * 16.0 - 0.5, 0.0, 15.0);
  int i = int(floor(t));
  return mix(uProf[i], uProf[min(i + 1, 15)], fract(t));
}
const float JOINT = 0.46;    // where an extension starts, as a share of the real nail
// half width of the drawn free edge (extensions and salon shapes); y from the cuticle, px
float tipWidth(float y, float w, float Lt) {
  y = min(y, Lt);
  float hw = w;
  float tStart = mix(Lt * 0.55, Lt * 0.25, max(uPoint, uCoffin * 0.6));
  if (y > tStart) {
    float t = (y - tStart) / max(Lt - tStart, 1.0);
    hw *= 1.0 - uTaper * (uCoffin > 0.5 ? t : t * t);
  }
  float wt = hw, tz, rr;
  if (uPoint > 0.0) { tz = min(wt * mix(1.0, 3.4, uPoint), Lt * 0.7); rr = wt; }
  else { rr = uTipRound * wt; tz = rr; }
  float yT = Lt - tz;
  if (y > yT && tz > 0.5) {
    float t = clamp((y - yT) / tz, 0.0, 1.0);
    hw = (wt - rr) + rr * pow(max(0.0, 1.0 - pow(t, mix(2.0, 1.15, uPoint))), mix(0.5, 1.3, uPoint));
  }
  return hw;
}
float cuticleWidth(float y, float w, float L) {
  y = max(y, 0.0);
  float rc = min(0.62 * w, 0.4 * L);
  if (y >= rc) return w;
  float t = (rc - y) / rc;
  return w * sqrt(max(0.0, 1.0 - t * t));
}

// ------------------------------------------------------------------ studio: what a glossy nail reflects
float panel(vec3 r, vec3 d, vec2 h, float soft) {
  float z = dot(r, d);
  if (z <= 0.02) return 0.0;
  vec3 kx = normalize(cross(vec3(0.0, -1.0, 0.0), d));
  vec3 ky = cross(d, kx);
  vec2 q = abs(vec2(dot(r, kx), dot(r, ky)) / z);
  vec2 e = 1.0 - smoothstep(max(h - soft, 0.0), h + soft, q);
  return e.x * e.y;
}
// r = reflected direction (y down). x: key + strip lights, y: room
vec2 studio(vec3 r, float rough) {
  float soft = mix(0.035, 0.75, rough);
  float spread = mix(1.0, 0.28, smoothstep(0.05, 0.8, rough));
  float key = panel(r, uKey, vec2(0.17, 0.40), soft);
  vec3 fillDir = normalize(vec3(-uKey.x * 1.25 + 0.05, uKey.y * 0.35, max(uKey.z, 0.25)));
  float fill = panel(r, fillDir, vec2(0.05, 0.50), soft * 0.8);
  float up = -r.y;
  float room = mix(0.10, 0.62, smoothstep(-0.75, 0.85, up)) + 0.25 * smoothstep(0.35, 0.95, up);
  return vec2((key + 0.34 * fill) * spread, room);
}

void main() {
  float Lt = uLen + uExt;
  float x = vLocal.x, y = vLocal.y;
  bool drawn = uExt > 1.0;
  bool real = uTile.w > 0.5;
  float w = uWid * 0.5;

  // ---------- signed distance to the outline in px (positive inside)
  float d, hwL = w, hwR = w;
  float edgeSoft;           // 0 at the outline, 1 a little inside
  vec2 inward = vec2(0.0);  // image direction from the outline into the nail
  vec2 perp = vec2(-uAxis.y, uAxis.x);
  float dAna = 1e4;
  float bare = 0.0;         // 1 where the real nail sticks out beside a slimmer new shape
  vec2 away = vec2(0.0);    // the shortest way out of the real nail, in tile axes
  if (!real || drawn) {
    float wa = w;
    vec2 pr = vec2(w);
    // built from side wall to side wall, as in a salon: from the full width of the plate, not from its narrow tip
    if (real) { pr = profile(min(y, uLen * JOINT)); wa = 0.5 * (pr.x + pr.y); x += 0.5 * (pr.x - pr.y); }
    float hw = min(tipWidth(y, wa, Lt), real ? 1e4 : cuticleWidth(y, wa, uLen));
    dAna = min(hw - abs(x), min(Lt - y, y));
    hwL = hwR = max(hw, 1.0);
  }
  if (real) {
    float px = uTile.z * uTexel;                 // mask texel in frame px
    float m = maskCubic(vTile);
    vec2 g = vec2(maskCubic(vTile + vec2(uTexel, 0.0)) - maskCubic(vTile - vec2(uTexel, 0.0)),
                  maskCubic(vTile + vec2(0.0, uTexel)) - maskCubic(vTile - vec2(0.0, uTexel))) / (2.0 * px);
    float dm = clamp((m - 0.5) / max(length(g), 0.035 / px), -8.0 * px, 8.0 * px);
    float r1 = 0.16 * uWid / uTile.z;
    float b = 0.0;
    vec2 gb = vec2(0.0);
    for (int k = 0; k < 8; k++) {
      float a = float(k) * PI * 0.25 + 0.3;
      vec2 o = vec2(cos(a), sin(a));
      float v = mask(vTile + o * r1) + mask(vTile + o * r1 * 0.5);
      b += v;
      gb += o * v;
    }
    edgeSoft = smoothstep(0.52, 0.98, b / 16.0);
    away = length(gb) > 0.4 ? -normalize(gb) : vec2(sign(vLocal.x), 0.0);
    if (!drawn) {
      d = dm;
      vec2 pr = profile(y);
      hwL = max(pr.x, uWid * 0.18);
      hwR = max(pr.y, uWid * 0.18);
    } else {
      float t = smoothstep(uLen * (JOINT - 0.06), uLen * (JOINT + 0.16), y);
      bare = smoothstep(-uFeather, uFeather, dm + 0.03 * uWid) * t;
      d = mix(dm, dAna, t);
      edgeSoft = mix(edgeSoft, smoothstep(0.0, 0.16 * uWid, dAna), t);
    }
    inward = gb / 8.0;                           // in tile axes; the tile is within a few degrees of the nail
    inward = perp * inward.x - uAxis * inward.y;
  } else {
    d = dAna;
    edgeSoft = smoothstep(0.0, 0.16 * uWid, dAna);
    inward = perp * (-sign(x)) * (1.0 - edgeSoft) * 0.6;
  }
  // paint reaches a hair over the measured edge: a rim of the old polish or bare nail is what gives a fake away
  float cov = smoothstep(-uFeather, uFeather, d + max(0.4, uWid * 0.014));
  vec3 beside = vec3(0.0);
  if (bare > 0.002) {
    // that corner would be filed off: show what lies right beside the nail there
    float r = 0.0;
    for (int k = 0; k < 9 && mask(vTile + away * r / uTile.z) > 0.2; k++) r += 0.035 * uWid;
    vec2 to = (perp * away.x - uAxis * away.y) / uRes;
    for (int k = 0; k < 3; k++) beside += texture(uSrc, vUv + to * (r + 1.0 + uWid * (0.015 + 0.02 * float(k)))).rgb / 3.0;
    beside = encode(beside * uTint);
  }
  bare *= 1.0 - cov;
  if (cov <= 0.002) {
    if (bare <= 0.002) discard;
    outColor = vec4(beside, bare * uAlpha);
    return;
  }

  float s = clamp(x < 0.0 ? x / hwL : x / hwR, -1.0, 1.0);        // across, -1..1
  float yn = clamp(y / Lt, 0.0, 1.0);                             // along, 0..1
  // the photo shows the real nail up to the joint; from there on it is a new nail and the old free edge must not show
  float natural = drawn ? 1.0 - smoothstep(uLen * JOINT, uLen * (JOINT + 0.34), y) : 1.0;

  // ---------- 3D surface: C-curve across, slight arch along, rounded polish edge
  float phi = s * 0.92;
  float psi = (yn - 0.42) * (0.30 + 0.35 * uApex);
  vec3 N = uBasis[0] * sin(phi) + uBasis[1] * sin(psi) + uBasis[2] * cos(phi) * cos(psi);
  N.xy -= inward * (1.0 - edgeSoft) * 0.55;
  vec2 q = vec2(s * w, y) / max(uWid, 1.0);
  float wob = mix(0.030, 0.008, uMetal);
  N.xy += (vec2(vnoise(q * 3.1 + uSeed * 31.0), vnoise(q * 3.1 + 17.0 + uSeed * 31.0)) - 0.5) * wob;
  N.xy += uTilt * 0.10;
  // the whole plate is in view, so no part of it is seen edge-on (that would mirror the room as a grey veil)
  N = normalize(N);
  N = normalize(vec3(N.xy, 0.5 + 0.5 * N.z));
  float nv = clamp(N.z, 0.0, 1.0);
  vec3 R = vec3(2.0 * N.z * N.xy, 2.0 * N.z * N.z - 1.0);

  // ---------- the photo: soft light on the nail, its real highlights, its grain
  vec3 src = texture(uSrc, vUv).rgb;
  float lSrc = lum(src);
  float lod = max(uMeanLod - 2.4, 0.0);
  float acc = 0.0, wsum = 1e-4;
  for (int k = 0; k < 10; k++) {
    float a = float(k) * 2.39996 + 0.7;
    float rr = sqrt((float(k) + 0.5) / 10.0) * 0.42 * uWid;
    vec2 o = vec2(cos(a), sin(a)) * rr;
    float mw = real ? smoothstep(0.35, 0.8, mask(vTile + vec2(dot(o, perp), -dot(o, uAxis)) / uTile.z)) : 1.0;
    acc += lum(textureLod(uSrc, vUv + o / uRes, lod).rgb) * mw;
    wsum += mw;
  }
  float low = max(acc / wsum, 0.002);
  vec3 plate = textureLod(uSrc, uCenterUv, max(uMeanLod - 0.8, 0.0)).rgb;
  float mean = max(lum(plate), 0.003);
  float pale = smoothstep(uWhite - 0.14, uWhite, y / uLen);       // on a white free edge brightness is colour, not light
  float shade = mix(1.0, clamp(low / mean, 0.72, 1.12), natural * 0.85 * (1.0 - pale));
  float fine = lum(textureLod(uSrc, vUv, max(uMeanLod - 3.2, 0.0)).rgb);
  float ripple = lSrc / max(fine, 0.002) - 1.0;                   // skin-like grain; a hard edge (a white tip) is not grain
  float grain = 1.0 + ripple * (1.0 - smoothstep(0.05, 0.14, abs(ripple)));
  // A reflection is a spot or a streak: the nail is clearly darker on two opposite sides of it. White tips, pale
  // moons, scratches and noise are not, so they never shine through the new polish.
  float spot = 0.0;
  float near = max(uMeanLod - 4.2, 0.0);
  float here = min(lum(textureLod(uSrc, vUv, near).rgb), lSrc * 1.25);
  for (int k = 0; k < 8; k++) {
    float a = float(k & 3) * PI * 0.25 + 0.2;
    vec2 o = vec2(cos(a), sin(a)) * uWid * (k < 4 ? 0.13 : 0.24);
    vec2 to = vec2(dot(o, perp), -dot(o, uAxis)) / uTile.z;
    float both = real ? smoothstep(0.5, 0.85, min(mask(vTile + to), mask(vTile - to))) : 1.0;
    float side = max(lum(textureLod(uSrc, vUv + o / uRes, near + 0.6).rgb), lum(textureLod(uSrc, vUv - o / uRes, near + 0.6).rgb));
    spot = max(spot, (here - side) * both);
  }
  spot *= smoothstep(0.16, 0.42, spot / mean) * (1.0 - pale);
  float hl = natural * spot;

  // ---------- which paint is here (nail art)
  vec3 paint = uColor;
  float tipMask = 0.0;
  float edgeY = drawn ? uLen * 0.93 : uLen * 0.80;
  if (uArt == 1 || uArt == 4) {
    float smile = edgeY - 0.16 * Lt * s * s;
    tipMask = smoothstep(smile - 1.0, smile + 1.0, y);
  } else if (uArt == 2) {
    float band = Lt - max(Lt * 0.09, 3.0) - 0.05 * Lt * s * s;
    tipMask = smoothstep(band - 0.8, band + 0.8, y);
  } else if (uArt == 3) {
    tipMask = smoothstep(0.3, 1.0, yn);
  } else if (uArt == 5) {
    float moon = 0.24 * Lt * (1.0 - 0.6 * s * s);
    tipMask = 1.0 - smoothstep(moon - 1.0, moon + 1.0, y);
  }
  paint = mix(paint, uArtColor, tipMask);
  int mode = uMode;
  float metal = uMetal, gloss = uGloss, rough = uRough;
  if (uArt == 4 && tipMask > 0.5) { mode = 1; metal = 1.0; gloss = 1.0; rough = 0.05; }

  // ---------- light
  vec3 illum = uIllum * uExposure;
  vec3 room = textureLod(uSrc, clamp(uCenterUv + R.xy * vec2(0.30, 0.34), 0.02, 0.98), uMeanLod + 1.2).rgb;
  float frameL = max(lum(textureLod(uSrc, vec2(0.5), uFrameLod).rgb), 0.03);
  vec3 roomTint = mix(vec3(1.0), room / max(lum(room), 0.02), 0.35);
  vec2 st = studio(R, rough);
  float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0);

  // ---------- paint layer
  float ndl = dot(N, uKey) * 0.5 + 0.5;
  float form = mix(0.74, 1.10, smoothstep(0.15, 1.0, ndl));        // sides turn away from the light
  vec3 diffuse = mix(paint, inMetal(paint, 0.0), metal) * illum * shade * form * mix(1.0, grain, 0.55) * (1.0 - metal * 0.9);
  // sheer polish: light goes through the tint, bounces off the real nail and comes back
  vec3 t1 = paint / max(max(paint.r, max(paint.g, paint.b)), 0.05);
  float deep = mix(1.0, 1.7, 1.0 - edgeSoft);
  vec3 under = mix(plate, mix(src, vec3(low) * src / max(lSrc, 0.004), 0.35), natural);   // an extension looks like the plate it continues
  vec3 jelly = under * pow(max(t1, 0.02), vec3(0.9 * deep));
  float op = max(uOpacity, tipMask * 0.98);
  vec3 col = mix(jelly, diffuse, op);

  // ---------- special finishes
  if (mode == 1 || mode == 2) {
    // Mirror polish on a curved nail: the nail is bent across and almost straight along, so everything it
    // reflects is stretched lengthwise. One bright light band, a darker band beside it, a lighter rim.
    vec3 H = normalize(uKey + vec3(0.0, 0.0, 1.0));
    float at = asin(clamp(dot(N, uBasis[0]), -1.0, 1.0));
    float light = clamp(asin(clamp(dot(H, uBasis[0]), -1.0, 1.0)), -0.42, 0.42);
    float side = light > 0.0 ? -1.0 : 1.0;
    float bend = 0.10 * (yn - 0.45) + 0.07 * (vnoise(vec2(yn * 2.2 + uSeed * 9.0, uSeed * 5.0)) - 0.5);
    float u = (at - light - bend) * side;                       // 0 at the light, positive on the shadow side
    float satin = mix(0.13, 0.26, smoothstep(0.02, 0.3, rough));
    float band = exp(-pow(u / satin, 2.0));
    float glow = exp(-pow(u / 0.52, 2.0));
    float dark = exp(-pow((u - 0.47) / 0.24, 2.0));
    float rim = exp(-pow((u - 0.98) / 0.20, 2.0)) + 0.7 * exp(-pow((u + 0.62) / 0.13, 2.0));
    float ends = mix(0.80, 1.0, smoothstep(0.0, 0.24, yn)) * mix(0.90, 1.0, 1.0 - smoothstep(0.78, 1.0, yn));
    float refl = (0.36 + 0.42 * glow + 0.78 * band - 0.17 * dark + 0.20 * rim) * ends;
    refl = mix(refl, refl * clamp(lum(room) / frameL, 0.5, 1.5), 0.25);
    vec3 metalCol = inMetal(paint, refl * 1.3 - 0.35) * illum * refl * mix(roomTint, vec3(1.0), 0.55) * mix(0.75, 1.0, shade);
    metalCol = mix(metalCol, vec3(refl) * illum * 0.80, 0.05 + 0.42 * band * ends);
    if (mode == 2) {
      float h = s * 0.8 + yn * 0.45 + R.x * 0.9 - R.y * 0.6 + uSeed;
      float streaks = 0.75 + 0.5 * vnoise(vec2(s * 9.0 + uSeed * 9.0, yn * 1.5));
      metalCol = mix(metalCol, rainbow(h) * (0.25 + 1.1 * refl) * streaks * illum, uIrid * 0.6);
    }
    col = mix(col, metalCol, mode == 1 ? 1.0 : 0.95);
  } else if (mode == 3) {
    float qx = s * 0.80 + (yn - 0.5) * 1.05;                      // diagonal magnetic line
    float c = clamp(uBasis[2].x * 0.9 + uTilt.x * 0.9 + (uSeed - 0.5) * 0.2, -0.6, 0.6);
    float line = exp(-pow((qx - c) / 0.20, 2.0));
    float halo = exp(-pow((qx - c) / 0.55, 2.0));
    float grit = 0.55 + 0.9 * vnoise(vLocal * 0.9 + uSeed * 50.0);
    col = col * mix(0.55, 0.85, halo) + uColor2 * illum * (line * 1.15 + halo * 0.18) * grit;
  } else if (mode == 4) {
    float t = clamp((1.0 - nv) * 1.5 + 0.35 * s + uTilt.x * 0.5, 0.0, 1.0);
    col = mix(col, uColor2 * illum * shade * form, smoothstep(0.12, 0.85, t));
    col += mix(uColor, uColor2, t) * illum * st.y * 0.35;
  } else if (mode == 5) {
    float glow = exp(-pow((s - uBasis[2].x * 0.5 - uTilt.x * 0.4) / 0.6, 2.0)) * (0.65 + 0.35 * sin(yn * 3.0 + uTilt.y * 2.0 + uSeed));
    float grit = 0.55 + 0.9 * vnoise(vLocal * 1.0 + uSeed * 50.0);
    col = col * 0.7 + (length(uColor2) > 0.01 ? uColor2 : paint * 2.0) * illum * glow * 0.75 * grit;
  } else if (mode == 6) {
    vec3 sheen = mix(vec3(1.0, 0.84, 0.90), vec3(0.82, 0.93, 1.0), clamp(R.x * 0.9 + 0.5, 0.0, 1.0));
    col = mix(col, sheen * illum * (0.35 + 0.65 * st.y), 0.22 * uIrid * (0.4 + pow(1.0 - nv, 1.5)));
    col += sheen * illum * studio(R, 0.45).x * 0.30 * uIrid;
  } else if (metal > 0.3) {
    vec2 sr = studio(R, max(rough, 0.3));
    float grit = 0.8 + 0.4 * vnoise(vLocal * 0.8 + uSeed * 50.0);
    col += inMetal(paint, sr.y * 0.7 + sr.x) * illum * (sr.y * 1.1 + sr.x * 1.5) * metal * grit * mix(0.85, 1.0, shade);
  }

  // ---------- flakes: every flake is a tiny mirror with its own tilt
  if (uSparkle > 0.0) {
    float cell = max(uFlake * uWid, 1.6);
    for (int layer = 0; layer < 2; layer++) {
      float cs = cell * (layer == 0 ? 1.0 : 0.62);
      vec2 g = vLocal / cs + float(layer) * 7.3;
      vec4 r = hash42(floor(g) + uSeed * 173.0 + float(layer) * 41.0);
      if (r.x > uSparkle * 0.95) continue;
      vec2 o = fract(g) - (vec2(0.3) + r.yz * 0.4);
      float shape = 1.0 - smoothstep(0.24, 0.42, length(o));
      vec3 fn = normalize(N + vec3((r.yz - 0.5) * 1.5, 0.0));
      vec3 fr = vec3(2.0 * fn.z * fn.xy, 2.0 * fn.z * fn.z - 1.0);
      vec2 fs = studio(fr, 0.18);
      vec3 fc = mix(paint * 1.5 + 0.03, vec3(1.0), 0.30);
      if (mode == 3 || mode == 5) fc = mix(paint * 1.5, uColor2, 0.35 + 0.5 * r.w);           // magnetic powder has the colour of its glow
      else fc = mix(fc, rainbow(r.w + fr.x * 0.5), clamp((uIrid - 0.12) * 1.4, 0.0, 0.8));
      float big = smoothstep(0.03, 0.08, uFlake);
      vec3 lit = fc * illum * (0.22 + fs.y * 0.8 + fs.x * mix(1.6, 4.2, big));
      col = mix(col, lit, shape * mix(0.42, 0.88, big));
    }
  }

  // ---------- clear coat: the photo's own highlights first, then the studio's
  float g = clamp(gloss, 0.0, 1.0);
  float keep = 1.0 - 0.9 * uShine;                                // the photo has reflections of its own: no second set
  vec3 coat = illum * roomTint * (st.x * 11.0 * F * keep + st.y * F * 0.9) * g;
  coat += mix(vec3(1.0), illum, 0.5) * hl * 1.35 * g * mix(1.0, 0.45, metal);
  col = col * (1.0 - F * g * 0.6) + coat * (mode == 1 || mode == 2 ? 0.35 : 1.0);
  if (rough > 0.8) col += illum * (0.018 + 0.05 * pow(1.0 - nv, 2.0)) * (0.8 + 0.4 * vnoise(vLocal * 1.3));  // matte: chalky veil

  // ---------- where polish meets skin: a thin soft shadow at the cuticle and side walls
  float wall = (1.0 - edgeSoft) * mix(1.0, 0.35, smoothstep(0.75, 1.0, yn));
  col *= 1.0 - 0.30 * wall * mix(1.0, 0.6, metal) * (0.35 + 0.65 * op);

  if (uShowEdges > 0.5) {
    float line = 1.0 - smoothstep(0.0, 1.6, abs(d - 1.0));
    col = mix(col, vec3(1.0, 0.85, 0.5), line * 0.9);
  }

  // same colour cast, saturation and highlight roll-off as the photo
  col = mix(vec3(lum(col)), col, uSat) * uCast;
  col = mix(col, 1.0 - exp(-(col - 0.75) / 0.25) * 0.25, step(0.75, col));
  float all = cov + bare;
  outColor = vec4(mix(encode(col * uTint), beside, bare / all), all * uAlpha);
}`
