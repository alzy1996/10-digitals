// The hair colour pass: technique masks (PRD 7.2), pigment model (7.1), finishes (4.8), light switcher (7.3),
// regrowth (7.5) and the hijab visible zone (7.8).
import { COLOR, NEAREST, PIGMENT } from './glsl.js';
import { REACH } from '../style/fit.js';

export const TECHNIQUES = `
uniform int uTech;        // 0 none, 1 global, 2 root, 3 drench, 4 highlights, 5 partial, 6 babylights, 7 lowlights,
                          // 8 balayage, 9 foilyage, 10 ombre, 11 sombre, 12 reverse, 13 melt, 14 shadow,
                          // 15 money, 16 peekaboo, 17 split, 18 chunky, 19 chroma, 20 gloss, 21 light tips (cropped hair)
uniform float uStart;
uniform float uDensity;
uniform float uSoftness;
uniform vec3 uDye;        // linear RGB, primary shade
uniform vec3 uDye2;       // second shade (melt root / shadow root / chroma B / split B)
uniform vec3 uDye3;       // melt middle stop
uniform vec3 uDyeEnds;    // foilyage ends (one extra level)
uniform float uKeepOwn;   // 1 = no second shade chosen: where it would go, her own hair stays as it is
uniform float uMaxCm;     // root distance 1 in cm
uniform float uRegrowthCm;
uniform float uRegrowthSoft;

float band(float x, float a, float b) { return smoothstep(a, b, x); }

// streak threshold: density = coverage fraction (streak textures are rank-normalized)
float streaks(float s, float density, float softness) {
  float t = 1.0 - density;
  float w = 0.05 + softness * 0.18;
  // lightened strands sit among her own hair: never a flat full-strength block
  return smoothstep(t - w, t + w, s) * mix(0.75, 1.0, smoothstep(t, 1.0, s));
}

struct Zone {
  float r;       // distance from the root 0..1
  float side;    // 0 left, 1 right of the parting, in between for one centimetre to each side
  float outer;   // outer layer
  float money;   // 1 next to the face, 0 at 4 cm
  float partial; // layer around the face
  float lower;   // hidden lower layer, 0 at the jaw, 1 at the tips
  float scalp;   // cm from the roots, along the parting and the hairline
  float crown;   // top of the head
  vec4 streak;   // fine, medium, chunky, sweep
};

// On black hair a tenth of blonde already looks half blonde. Count the share the way the eye does, so a soft border
// stays soft. own = brightness of her own hair, in stops
float eyeShare(float m, vec3 dye, float own) {
  return pow(m, 1.0 + clamp((midTone(dye) - own) / 4.0, 0.0, 1.0));
}

/** How much dye lands here (0..1) and which dye. */
float place(Zone z, out vec3 dye) {
  dye = uDye;
  float m = 0.0;
  float soft = uSoftness;
  // every strand takes the dye a little higher or lower than its neighbour: no line across the head
  float uneven = (z.streak.r - 0.5) * 0.35 + (z.streak.g - 0.5) * 0.4 + (z.streak.b - 0.5) * 0.25;
  float r = clamp(z.r + uneven * 0.14, 0.0, 1.0);
  float cm = z.scalp + uneven * 1.2;
  float hairs = mix(0.62, 1.0, smoothstep(0.08, 0.6, z.streak.r)); // a foil holds many hairs, some stay out of it
  if (uTech == 1 || uTech == 3 || uTech == 20) {
    m = 1.0;
  } else if (uTech == 2) {
    m = 1.0 - band(cm, 1.6, 3.4 + soft);
  } else if (uTech == 4) {
    m = streaks(z.streak.g, uDensity, soft) * hairs * band(cm, 0.2, 2.2);
  } else if (uTech == 5) {
    m = streaks(z.streak.g, uDensity * mix(0.3, 1.1, z.partial), soft) * hairs * band(cm, 0.2, 2.2);
  } else if (uTech == 6) {
    // babylights: very fine and dense
    m = mix(0.08, 0.92, streaks(mix(z.streak.g, z.streak.r, 0.6), uDensity, soft + 0.25)) * band(cm, 0.1, 1.8);
  } else if (uTech == 7) {
    m = 0.9 * streaks(1.0 - z.streak.g, uDensity, soft) * hairs * band(cm, 0.3, 2.4); // where her own strands are darker
  } else if (uTech == 18) {
    m = streaks(z.streak.b * 0.86 + z.streak.g * 0.14, uDensity, soft * 0.5) * hairs * band(cm, 0.1, 1.4);
  } else if (uTech == 8 || uTech == 9 || uTech == 12) {
    float sweep = mix(1.0, smoothstep(0.15, 0.85, z.streak.a), 0.55);
    float painted = mix(0.45, 1.0, streaks(z.streak.g, clamp(uDensity + 0.2, 0.0, 1.0), 0.9));
    m = smoothstep(uStart, min(0.98, uStart + 0.6), r) * sweep * painted * mix(0.55, 1.0, z.outer);
    m = clamp(m * (0.8 + uDensity * 0.5), 0.0, 1.0);
    if (uTech == 9) dye = mix(uDye, uDyeEnds, smoothstep(0.6, 0.95, r));
  } else if (uTech == 10) {
    m = smoothstep(uStart, uStart + 0.15 + soft * 0.1, r);
  } else if (uTech == 11) {
    m = smoothstep(uStart, uStart + 0.4 + soft * 0.1, r);
  } else if (uTech == 13) {
    float low = smoothstep(uStart, 0.5, r);
    m = mix(1.0, low, uKeepOwn);
    dye = r < 0.5 ? mix(uDye2, uDye3, max(low, uKeepOwn)) : mix(uDye3, uDye, smoothstep(0.5, 0.9, r));
  } else if (uTech == 14) {
    float low = band(cm, 1.5, 3.0 + soft * 1.5);
    m = mix(1.0, low, uKeepOwn);
    dye = mix(uDye2, uDye, max(low, uKeepOwn));
  } else if (uTech == 15) {
    m = smoothstep(0.3, 0.7, z.money + uneven * 0.5) * hairs * mix(0.3, 1.0, band(cm, 0.1, 1.6));
  } else if (uTech == 16) {
    m = smoothstep(0.38, 0.78, z.lower + uneven * 0.7) * hairs;
  } else if (uTech == 17) {
    float other = smoothstep(0.4, 0.6, z.side + uneven * 0.8);
    m = 1.0 - uKeepOwn * other;
    dye = mix(uDye, uDye2, other * (1.0 - uKeepOwn));
  } else if (uTech == 19) {
    m = smoothstep(max(0.0, uStart - 0.1), uStart + 0.02, r);
    dye = mix(uDye, uDye2, smoothstep(0.55, 0.75, r));
  } else if (uTech == 21) {
    m = z.crown * mix(0.6 * uDensity, 0.4 + 0.6 * uDensity, z.streak.r);
  }
  // regrowth: her natural root shows for the first uRegrowthCm
  if (uRegrowthCm > 0.0) m *= smoothstep(uRegrowthCm - uRegrowthSoft, uRegrowthCm + uRegrowthSoft, cm);
  return m;
}
`;

export const LIGHT = `
uniform mat3 uLight;      // linear-RGB light transform (Bradford)
uniform float uContrast;
// Light Switcher: Bradford toward the preset white, fixed D65 display
vec3 lit(vec3 linear) {
  vec3 srgb = toSrgb(max(uLight * linear, vec3(0.0)));
  return clamp((srgb - 0.5) * uContrast + 0.5, 0.0, 1.0);
}
`;

export const PAINT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSrc;    // photo or camera frame
uniform sampler2D uMatte;  // R hair share, strand by strand
uniform sampler2D uHair;   // sure hair with mip levels (weighted colour)
uniform sampler2D uRest;   // everything that is surely not hair, the same way
uniform sampler2D uAux1;   // R soft mask, G root distance, A outer layer
uniform sampler2D uAux2;   // R ears and eyebrows, G skin of the face, B lower layer, A hijab-visible
uniform sampler2D uAux3;   // R fine streaks, G medium, B chunky, A sweep noise
uniform sampler2D uAux4;   // R front locks, G layer around the face, B cm from the roots / 6, A side of the parting
uniform float uEven;       // evens out the light-dark range of the own hair
uniform float uVolume;     // mip level whose size separates "volume" from "strand"
uniform float uThin;       // 1 = cropped dark hair: skin shines through between the hairs
uniform vec3 uScene;        // brightness and tint of the light in this picture
uniform vec3 uSkin;         // cheeks, linear
uniform vec4 uTop;          // xy top of the forehead (px), zw direction to the crown per cm (0 = no face)
uniform vec2 uSpan;        // live mode: top and bottom of the hair in uv.y (0,0 = use the maps)
uniform float uTips;       // live mode: cm from the top of the forehead down to the tips, along the head
uniform float uReach[${REACH}]; // live mode: how far the face reaches in every direction (px)
uniform float uCm;         // live mode: px per cm, 0 = no face found
uniform float uHijab;
uniform float uShowMask;
uniform float uAmount;
uniform float uDisplay;    // 1 = last pass (light switcher + sRGB), 0 = a style follows
${COLOR}
${NEAREST}
${PIGMENT}
${TECHNIQUES}
${LIGHT}

vec3 around(vec2 uv, float lod) {
  vec2 px = exp2(lod) / vec2(textureSize(uHair, 0));
  vec4 s = nearest(uHair, uv, lod);
  vec3 c = s.rgb * 2.0;
  c += nearest(uHair, uv + vec2(px.x, 0.0) * 0.8, lod).rgb;
  c += nearest(uHair, uv - vec2(px.x, 0.0) * 0.8, lod).rgb;
  c += nearest(uHair, uv + vec2(0.0, px.y) * 0.8, lod).rgb;
  c += nearest(uHair, uv - vec2(0.0, px.y) * 0.8, lod).rgb;
  return c / 6.0;
}

vec2 tintOf(vec3 c) { return log2((c.rb + 0.01) / (c.g + 0.01)); }

// 1 on top of the head, 0 at the sides (1 everywhere without a face)
float crown() {
  if (dot(uTop.zw, uTop.zw) < 1e-9) return 1.0;
  return smoothstep(-1.5, 1.8, dot(vUv * vec2(textureSize(uSrc, 0)) - uTop.xy, uTop.zw));
}

// The skin that shows in the parting: much lighter than the hair around it and as light and warm as the face.
float scalp(vec3 lin) {
  vec2 rel = vUv * vec2(textureSize(uSrc, 0)) - uTop.xy;
  float up = dot(rel, uTop.zw);
  float side = rel.x * uTop.w - rel.y * uTop.z;
  float zone = smoothstep(-1.0, 1.0, up) * (1.0 - smoothstep(8.0, 10.0, up)) * (1.0 - smoothstep(4.5, 6.5, abs(side))) * step(1e-9, dot(uTop.zw, uTop.zw));
  if (zone < 0.01) return 0.0;
  float rise = stops(lin) - stops(toLinear(around(vUv, uVolume)));
  float far = length(log2(max(lin.rb, vec2(1e-4)) / max(lin.g, 1e-4)) - log2(uSkin.rb / uSkin.g));
  return zone * smoothstep(0.5, 1.2, rise) * smoothstep(-1.7, -0.8, stops(lin) - stops(uSkin)) * (1.0 - smoothstep(0.28, 0.46, far)); // golden hair in the sun begins at 0.45
}

// Camera picture: its mask is coarse, so at the hairline and at the ends of a fringe skin lies between dark strands.
// Skin is no light hair: painted like it, it would be the palest part of the whole head.
float bare(vec3 lin, float whole) {
  float darker = clamp(stops(uSkin / uScene) - whole - 1.2, 0.0, 1.0);
  float next = smoothstep(0.02, 0.15, textureLod(uRest, vUv, uVolume + 1.0).a);
  if (darker * next < 0.01) return 0.0;
  vec2 tint = log2(max(lin.rb, vec2(1e-3)) / max(lin.g, 1e-3)) - log2(uSkin.rb / uSkin.g);
  return darker * next * (1.0 - smoothstep(0.55, 0.95, length(tint))) * smoothstep(-3.0, -1.6, stops(lin) - stops(uSkin));
}

// Camera picture: no maps, every zone follows from the place on the head. The same rules as in zones.js.
void onHead(inout Zone z) {
  z.r = clamp((vUv.y - uSpan.x) / (uSpan.y - uSpan.x), 0.0, 1.0);
  z.outer = 1.0;
  z.scalp = z.r * uMaxCm;
  z.side = step(0.5, vUv.x);
  if (uCm <= 0.0) return;
  vec2 size = vec2(textureSize(uSrc, 0));
  vec2 px = vUv * size;
  vec2 rel = px - uTop.xy;
  vec2 at = vec2(rel.y * uTop.z - rel.x * uTop.w, dot(rel, uTop.zw)); // cm to the right and up, from the top of the forehead
  z.side = clamp(0.5 + 0.5 * at.x, 0.0, 1.0);
  z.scalp = length(vec2(at.x, min(0.0, at.y)));
  float past = -1e5;
  for (int k = 0; k < ${REACH}; k++) {
    float a = float(k) * ${((2 * Math.PI) / REACH).toFixed(7)};
    past = max(past, dot(px, vec2(cos(a), sin(a))) - uReach[k]);
  }
  // front locks lie along the face and fall straight on below the jaw
  float beside = max(abs(at.x) - 5.0, 0.0);
  float front = min(max(past / uCm, 0.0), beside + max(at.y + 15.0, 0.0));
  z.money = clamp(1.0 - front / 4.0, 0.0, 1.0);
  z.partial = 1.0 - smoothstep(2.0, 7.0, front);
  // the hidden layer of hair that ends at the jaw is its lower third, longer hair shows it below the jaw
  float third = smoothstep(0.5, 1.05, (5.0 - at.y) / (uTips + 5.0));
  float below = smoothstep(-0.1, 0.9, (-15.0 - at.y) / max(2.0, uTips - 15.0)) * (0.55 + 0.45 * (1.0 - smoothstep(1.5, 5.0, beside)));
  z.lower = mix(third, below, smoothstep(16.0, 22.0, uTips));
}

// Cropped dark hair: x = how much of this pixel is the skin below the hairs, y = how sure that is (its tint says so).
// dark = the hair itself next to this pixel, both in daylight.
vec2 through(vec3 day, vec3 dark) {
  if (uThin < 0.01) return vec2(0.0);
  vec3 skin = uSkin / uScene;
  float share = dot(day - dark, LUM) / max(dot(skin - dark, LUM), 0.02);
  vec2 tint = log2(max(day.rb, vec2(1e-3)) / max(day.g, 1e-3)) - log2(skin.rb / skin.g);
  return vec2(clamp(share, 0.0, 1.0), uThin * (1.0 - smoothstep(0.55, 0.95, length(tint))));
}

void main() {
  vec3 lin = toLinear(texture(uSrc, vUv).rgb);
  float alpha = texture(uMatte, vUv).r;
  vec3 col = lin;
  float m = 0.0;

  if (uTech > 0 && alpha > 0.002) {
    vec4 a1 = texture(uAux1, vUv);
    vec4 a2 = texture(uAux2, vUv);
    vec4 a4 = texture(uAux4, vUv);
    Zone z;
    z.r = a1.g;
    z.side = a4.a;
    z.scalp = a4.b * 6.0;
    z.outer = a1.a;
    z.money = a4.r;
    z.partial = a4.g;
    z.lower = a2.b;
    z.crown = crown();
    z.streak = texture(uAux3, vUv);
    if (uSpan.y > uSpan.x) onHead(z);
    vec3 dye;
    m = place(z, dye) * uAmount;

    // her own hair colour at this pixel: thin strands are a mix with the background, so ask the hair next to them
    float sure = clamp((alpha - 0.3) / 0.5, 0.0, 1.0);
    vec3 near = toLinear(nearest(uHair, vUv, 1.0).rgb);
    vec3 own = mix(near, lin, smoothstep(0.55, 0.95, alpha));

    // all tones as they would be in daylight, the light of the picture comes back at the end
    vec4 all = textureLod(uHair, vec2(0.5), 14.0);
    float here = stops(own / uScene);
    vec3 wide = toLinear(around(vUv, uVolume)) / uScene;
    float volume = stops(wide);
    float whole = stops(toLinear(all.rgb / max(all.a, 1e-5)) / uScene);
    // what is brighter than the hair because skin shines through is no light on the hair
    vec3 dark = wide * exp2(min(0.0, whole + 0.3 - volume));
    vec2 skin = through(own / uScene, dark);
    volume = mix(volume, min(volume, whole + 0.3), uThin);
    here = mix(here, min(here, volume), skin.y);
    m = eyeShare(m, dye, whole) * (1.0 - scalp(lin));
    float g = (uEven < 1.0 ? mix(1.0, uEven, 0.5) : uEven) * contrastFor(dye); // the shaded side of the head stays in the shade
    float strand = contrastFor(dye) * mix(1.0, uEven, 0.6) * (here - volume) * sure * 0.95;
    // the surface of a hair mirrors the lamp whatever its pigment is: the darker the dye, the more that light stands out
    float darker = whole - midTone(dye);
    float shine = (0.45 + smoothstep(0.0, 3.0, darker)) * (1.0 - smoothstep(1.0, 1.4, uEven) * (1.0 - smoothstep(1.5, 3.0, darker)));
    strand = strand > 0.0 ? 1.1 * tanh(strand * (1.0 + shine) / 1.1) : strand; // skin shining through at the hairline is no lamp light
    float glint = strand / max(1.0, uEven * uEven); // range that was added back is no lamp light
    // dark hair that is lifted has little detail of its own left, and dye never takes the same on every strand
    strand += ((z.streak.r - 0.5) * 0.65 + (z.streak.g - 0.5) * 0.45) * smoothstep(0.3, 2.6, midTone(dye) - whole) * sure;
    // black hair hides its own volume: give it back from its shape, darker where it turns away and towards the ground
    float plain = smoothstep(1.1, 1.6, uEven);
    float lod = uVolume + 1.5;
    float hop = exp2(lod) / float(textureSize(uHair, 0).y);
    float body = textureLod(uHair, vUv, lod).a;
    float top = textureLod(uHair, vUv - vec2(0.0, hop), lod).a;
    float low = textureLod(uHair, vUv + vec2(0.0, hop), lod).a;
    float relief = plain * (1.1 * (min(body, 0.9) - 0.75) + 0.8 * (low - top));
    float t = strand + g * (volume - whole) * (0.4 + 0.6 * sure) * 0.85 + relief;
    if (uSpan.y > uSpan.x) {
      float light = bare(lin, whole);
      t = mix(t, 0.7 * tanh(t / 0.7), light);
      glint *= 1.0 - light;
    }
    vec3 dyed;
    if (uTech == 20) {
      // gloss / toner: deposit only, about one level
      float mid = midTone(dye);
      dyed = pigment(dye, clamp(t + mid, here - 0.7, here + 0.35) - mid, glint);
      // a much darker shade does not get there in one thin coat, her own colour shows through it (Beer-Lambert)
      vec3 coat = pow(max(dye, vec3(1e-4)), vec3(-0.7 / log2(clamp(dot(dye, LUM), 1e-4, 0.6))));
      dyed = mix(dyed, own / uScene * coat, smoothstep(0.7, 1.7, darker));
    } else {
      dyed = pigment(dye, t, glint);
    }
    // only the hairs take the dye, the skin between them stays
    dyed = dyed * (1.0 - skin.x * skin.y) + skin.y * max(own / uScene - (1.0 - skin.x) * dark, vec3(0.0));
    dyed *= uScene;
    // exchange only the hair's own part of the pixel, whatever is behind it stays
    vec3 behind = (1.0 - alpha) * lin;
    if (alpha < 0.95) {
      vec3 part = lin / max(own, vec3(1e-3));
      vec3 left = max(lin - alpha * own * min(1.0, min(part.r, min(part.g, part.b)) / alpha), vec3(0.0));
      vec3 bg = toLinear(nearest(uRest, vUv, 1.0).rgb);
      // more colourful than the pixel and further from what is behind it: then it was no hair that was taken off
      vec3 plain = lin * dot(left, LUM) / max(dot(lin, LUM), 1e-4);
      vec2 aim = tintOf(bg);
      left = mix(left, plain, smoothstep(0.0, 0.3, length(tintOf(left) - aim) - length(tintOf(lin) - aim)));
      float d1 = length(toSrgb(left / max(1.0 - alpha, 0.05)) - toSrgb(bg));
      float d2 = length(toSrgb(lin) - toSrgb(bg));
      behind = mix(behind, left, smoothstep(0.4, 0.6, d2 / (d1 + d2 + 1e-3)));
    }
    col = mix(lin, behind + alpha * dyed, m);
  }

  col = mix(col, vec3(0.62, 0.30, 0.52), uShowMask * m * alpha * 0.45);
  if (uHijab > 0.5) col *= mix(1.0, 0.3, alpha * (1.0 - texture(uAux2, vUv).a));
  outColor = vec4(uDisplay > 0.5 ? lit(col) : toSrgb(col), 1.0);
}`;
