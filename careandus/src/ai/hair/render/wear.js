// Passes for the hairstyle layer: first the own hair is taken out of the picture, then the new hair is laid on.
import { COLOR, NEAREST, PIGMENT } from './glsl.js';
import { TECHNIQUES, LIGHT } from './paint.js';
import { REACH } from '../style/fit.js';

/** Own hair out: replaced by the colours next to it, or by a clean picture when one was prepared (photo mode). */
export const CLEAR = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uStage;   // the frame after the colour pass
uniform sampler2D uMatte;
uniform sampler2D uHair;
uniform sampler2D uRest;
uniform sampler2D uPlate;   // the same photo without hair (photo mode), alpha 1 = use it, 1/2 = only where a strand reaches
uniform float uHasPlate;
uniform vec2 uSize;
uniform mat3 uToHead;       // px -> centimetres on the average head
uniform float uKeep;        // 1 = short styles: the own sides stay
uniform vec3 uSkin;         // linear
uniform float uShade;
uniform sampler2D uCover;   // where the new hair will be (small, blurred through its mip levels)
${COLOR}
${NEAREST}
${LIGHT}
vec3 fill(vec2 uv) {
  vec2 px = 6.0 / uSize;
  vec3 c = nearest(uRest, uv, 2.0).rgb * 2.0;
  for (int i = 0; i < 6; i++) {
    float w = float(i) * 1.0471976;
    c += nearest(uRest, uv + vec2(cos(w), sin(w)) * px, 2.0).rgb;
  }
  return c / 8.0;
}
// inside the prepared picture is used as it is, on the rim only where a strand still reaches out
float plateEdge(vec2 uv, float hair) {
  vec2 px = 1.2 / vec2(textureSize(uPlate, 0));
  float s = texture(uPlate, uv).a * 2.0;
  for (int i = 0; i < 4; i++) {
    float w = float(i) * 1.5707963;
    s += texture(uPlate, uv + vec2(cos(w), sin(w)) * px).a;
  }
  s /= 6.0;
  return max(smoothstep(0.55, 0.95, s), smoothstep(0.1, 0.4, s) * smoothstep(0.02, 0.12, hair));
}
void main() {
  vec3 c = texture(uStage, vUv).rgb;
  float a = texture(uMatte, vUv).r;
  vec2 h = (uToHead * vec3(vUv * uSize, 1.0)).xy;
  float skull = length(vec2(h.x / 8.9, (h.y - 2.5) / 12.0));
  float go = 1.0 - uKeep * (1.0 - smoothstep(0.98, 1.08, skull)) * smoothstep(-5.0, -3.5, h.y);
  float gone = a * go;
  // Here the clean picture replaces the photo completely. Without a prepared one that is the whole strip around the hair
  // as well: strands lit from behind are brighter than the hair and would stay as a thin line.
  float strip = (1.0 - texture(uRest, vUv).a) * smoothstep(0.95, 1.08, skull);
  float whole = go * (uHasPlate > 0.5 ? plateEdge(vUv, a) : strip);
  if (max(gone, whole) > 0.002) {
    vec3 clean = uHasPlate > 0.5 ? texture(uPlate, vUv).rgb : fill(vUv);
    // single strands over the skin: only their share is taken out, the skin below them stays
    vec3 own = mix(nearest(uHair, vUv, 1.0).rgb, c, smoothstep(0.55, 0.95, a));
    c = clamp(mix(c + gone * (clean - own), mix(c, clean, gone), smoothstep(0.5, 0.95, gone)), 0.0, 1.0);
    c = mix(c, clean, whole);
  }
  vec3 lin = toLinear(c);
  // the new hair throws a soft shadow on the skin next to it
  vec2 up = vec2(0.0, -uShade) / uSize;
  float near = textureLod(uCover, vUv + up, 3.0).r * 0.6 + textureLod(uCover, vUv + up * 2.0, 4.0).r * 0.6;
  vec3 hue = lin / max(dot(lin, LUM), 1e-3) - uSkin / max(dot(uSkin, LUM), 1e-3);
  float skin = 1.0 - smoothstep(0.45, 1.1, length(hue));
  lin *= 1.0 - 0.42 * clamp(near, 0.0, 1.0) * skin;
  outColor = vec4(lit(lin), 1.0);
}`;

export const WEAR_VERT = `#version 300 es
in vec2 aPx;
in vec2 aTex;
in vec2 aPlace;
out vec2 vTex;
out vec2 vPlace;
out vec2 vUv;
uniform vec2 uSize;
uniform float uFlip;
uniform vec2 uMove; // px, for the layer behind the far cheek
void main() {
  vTex = aTex;
  vPlace = aPlace;
  vUv = (aPx + uMove) / uSize;
  gl_Position = vec4(vUv.x * 2.0 - 1.0, (1.0 - vUv.y * 2.0) * uFlip, 0.0, 1.0);
}`;

/** The new hair: the picture holds only light (tone in stops) and shape, the colour comes from the pigment model. */
export const WEAR = `#version 300 es
precision highp float;
in vec2 vTex;
in vec2 vPlace;     // distance from the root 0..1, nearness to the face 0..1
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uStyle;   // R tone, A shape
uniform float uRange;       // stops for the full tone range
uniform float uEven;        // brings every picture to the same light-dark range
uniform vec2 uSide;         // side light in stops per centimetre: x = in the hairstyle picture, y = on this face
uniform vec3 uOwn;          // linear, her own colour for the undyed parts
uniform vec3 uScene;        // brightness and tint of the light in this frame
uniform float uCoverOnly;
uniform float uAmount;
uniform float uBehind;      // 0 = the hair in front, above 0 = hair behind the far cheek, how much light it still gets
uniform float uFar;         // side of the far cheek, +1 right
uniform float uCm;          // px per centimetre
uniform vec2 uSize;         // px
uniform mat3 uToHead;       // px -> centimetres on the average head
uniform float uReach[${REACH}];
uniform float uHijab;
uniform sampler2D uSrc;     // the photo or the camera frame
uniform sampler2D uMatte;   // the own hair in it
uniform vec3 uSkin;         // linear
${COLOR}
${PIGMENT}
${TECHNIQUES}
${LIGHT}
// Centimetres from the outline of the face, below 0 inside it.
float pastFace(vec2 px) {
  float past = -1e5;
  for (int k = 0; k < ${REACH}; k++) {
    float a = float(k) * ${((2 * Math.PI) / REACH).toFixed(7)};
    past = max(past, dot(px, vec2(cos(a), sin(a))) - uReach[k]);
  }
  return past / uCm;
}
// Outside the face, between the brow and the jaw, on the far side. The outline of the face points lies up to a centimetre
// outside the real cheek there: in that strip everything counts that is own hair or does not look like skin.
float behindFace() {
  vec2 px = vUv * uSize;
  float past = pastFace(px);
  vec2 h = (uToHead * vec3(px, 1.0)).xy;
  vec3 lin = toLinear(texture(uSrc, vUv).rgb);
  vec3 hue = lin / max(dot(lin, LUM), 1e-3) - uSkin / max(dot(uSkin, LUM), 1e-3);
  float other = max(smoothstep(0.35, 0.75, texture(uMatte, vUv).r), smoothstep(0.4, 0.9, length(hue)));
  float outside = max(smoothstep(-0.25, -0.05, past), smoothstep(-1.3, -0.9, past) * other);
  return outside * smoothstep(-8.5, -6.0, h.y) * (1.0 - smoothstep(4.0, 6.5, h.y)) * step(0.0, h.x * uFar);
}
void main() {
  vec4 s = texture(uStyle, vTex, -0.6);
  if (uBehind > 0.0) s.a *= behindFace();
  if (uCoverOnly > 0.5) {
    outColor = vec4(s.a);
    return;
  }
  if (s.a < 0.004) discard;
  vec2 at = (uToHead * vec3(vUv * uSize, 1.0)).xy;
  float across = clamp(at.x, -11.0, 11.0);
  float t = (s.r - 0.5) * 2.0 * uRange * uEven - uSide.x * across;
  float strand = 0.5 + 0.5 * tanh(t * 1.1);
  t += uSide.y * across;
  Zone z;
  z.r = vPlace.x;
  z.side = clamp(0.5 + 0.5 * at.x, 0.0, 1.0);
  z.scalp = vPlace.x * uMaxCm;
  z.outer = 1.0;
  z.money = smoothstep(0.35, 0.6, vPlace.y);
  z.partial = 1.0 - smoothstep(0.45, 0.6, vPlace.x);
  z.lower = smoothstep(0.6, 0.75, vPlace.x);
  z.crown = 1.0;
  z.streak = vec4(strand);
  vec3 dye = uOwn;
  float o = t * contrastFor(uOwn);
  vec3 c = pigment(uOwn, o, o);
  if (uTech > 0) {
    float m = eyeShare(place(z, dye) * uAmount, dye, stops(uOwn));
    float k = contrastFor(dye);
    c = mix(c, pigment(dye, t * k, t * k), m);
  }
  // under a loosely worn shayla only the hair along the face shows, down to the jaw (the same zone as in textures.js)
  if (uHijab > 0.5) c *= mix(0.3, 1.0, (1.0 - smoothstep(2.0, 3.5, pastFace(vUv * uSize))) * smoothstep(-8.2, -6.2, at.y));
  outColor = vec4(lit(c * uScene * (uBehind > 0.0 ? uBehind : 1.0)), s.a);
}`;
