// The light in the picture: how bright it is and which tint it has. A shade card is made in daylight;
// the same hair in a dim, warm room is darker and warmer, and only then it looks like part of the picture.
// Pure maths on pixels, unit-tested.
import { labToLinear, linearToLab } from '../analysis/color.js';
import { LIN } from '../analysis/imageOps.js';

const WHITE = 0.6; // luminance of white things in a normally exposed picture
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// one white patch on each side of each iris: [corner of the eye, ring of the iris]
const PATCHES = [[33, [469, 470, 471, 472]], [133, [469, 470, 471, 472]], [362, [474, 475, 476, 477]], [263, [474, 475, 476, 477]]];
const CHEEKS = [50, 280, 117, 346, 205, 425];
// places on the face that mirror each other; hair that hides one of them spoils only that pair
const MIRRORED = [[50, 280], [117, 346], [205, 425], [207, 427], [187, 411]];
// what is known without asking: colours in daylight as [ln(R/G), ln(B/G)], measured on studio portraits
const EYE = [0.22, -0.12]; // the white of the eye is slightly red
const EYE_Y = 0.32; // and this bright in a normally exposed picture
const LIGHT_SKIN = { y: 0.37, c: [0.54, -0.26] };
const DARK_SKIN = { y: 0.1, c: [0.95, -0.55] };

const middle = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

const pixel = (data, i) => [LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]]];

/** Mean colour (linear RGB) of a small square around each of the face points, null outside the picture. */
function squares(data, w, h, pts, ids) {
  const r = Math.max(1, Math.round(Math.hypot(pts[454][0] - pts[234][0], pts[454][1] - pts[234][1]) * 0.025));
  return ids.map((id) => {
    const cx = Math.round(pts[id][0]);
    const cy = Math.round(pts[id][1]);
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y += 1) {
      for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x += 1) {
        const c = pixel(data, (y * w + x) * 4);
        for (let j = 0; j < 3; j += 1) sum[j] += c[j];
        n += 1;
      }
    }
    return n ? sum.map((v) => v / n) : null;
  });
}

/** Colour of the cheeks in linear RGB. */
export function skinOf(data, w, h, pts) {
  const spots = squares(data, w, h, pts, CHEEKS).filter(Boolean);
  return spots.length > 2 ? [0, 1, 2].map((j) => Math.max(1e-4, middle(spots.map((c) => c[j])))) : null;
}

/**
 * From which side the light falls. Measured on portraits taken from the front: towards the light the hair gets lighter
 * 0.85 times as fast as the face. The two halves of a turned face look different in any light, so there it says nothing.
 * @returns {number} stops per centimetre, above 0 = the right side of the picture is lighter
 */
export function sideLight(data, w, h, pts) {
  const up = [pts[10][0] - pts[152][0], pts[10][1] - pts[152][1]];
  const tall = Math.hypot(...up);
  if (tall < 20) return 0;
  const cm = tall / 18; // chin to hairline
  /** Centimetres from one point to another, to the right of the head. */
  const right = (a, b) => ((pts[b][0] - pts[a][0]) * -up[1] + (pts[b][1] - pts[a][1]) * up[0]) / tall / cm;
  const found = MIRRORED.map(([a, b]) => {
    const [p, q] = squares(data, w, h, pts, [a, b]);
    return p && q ? Math.log2((lumOf(q) + 0.003) / (lumOf(p) + 0.003)) / Math.max(4, right(a, b)) : null;
  }).filter((v) => v !== null);
  if (found.length < 2) return 0;
  const turned = Math.abs(right(1, 454) - right(234, 1)) / Math.max(1, right(234, 454));
  return clamp(0.85 * middle(found), -0.14, 0.14) * clamp((0.6 - turned) / 0.35, 0, 1);
}

/**
 * Where the parting can be: above the forehead, along the middle of the head.
 * @param {number[][]} pts face landmarks in px
 * @returns {number[]|null} [x, y] of the top of the forehead in px, then the direction to the crown divided by px per cm
 */
export function partingOf(pts) {
  if (!pts || pts.length < 468) return null;
  const up = [pts[10][0] - pts[152][0], pts[10][1] - pts[152][1]];
  const tall = Math.hypot(...up);
  if (tall < 20) return null;
  const cm = tall / 18; // chin to hairline
  return [pts[10][0], pts[10][1], up[0] / tall / cm, up[1] / tall / cm];
}

/**
 * The light on the face. The white of the eye is the only thing in a selfie whose own colour and brightness are
 * known; it also tells how light the skin really is, and with that which colour the skin should have.
 * @param {ArrayLike<number>} data RGBA
 * @param {number[][]} pts 478 face landmarks in px of this picture
 * @returns {{cast:number[], level:number}|null} cast = [ln R/G, ln B/G] away from daylight, level = exposure (1 = normal);
 *   null when the eyes are closed, covered or too small
 */
export function faceLight(data, w, h, pts) {
  if (!pts || pts.length < 478) return null;
  const skin = skinOf(data, w, h, pts);
  if (!skin) return null;
  const found = [];
  let light = 0;
  for (const [corner, ring] of PATCHES) {
    const eye = ring[0] === 469 ? [33, 133] : [362, 263];
    const wide = Math.hypot(pts[eye[0]][0] - pts[eye[1]][0], pts[eye[0]][1] - pts[eye[1]][1]);
    if (wide < 14) continue;
    let edge = null;
    let gap = Infinity;
    for (const id of ring) {
      const d = Math.hypot(pts[id][0] - pts[corner][0], pts[id][1] - pts[corner][1]);
      if (d < gap) {
        gap = d;
        edge = pts[id];
      }
    }
    if (gap < wide * 0.12) continue;
    const cx = edge[0] + (pts[corner][0] - edge[0]) * 0.42;
    const cy = edge[1] + (pts[corner][1] - edge[1]) * 0.42;
    const r = Math.max(1, wide * 0.06);
    const px = [];
    for (let y = Math.max(0, Math.round(cy - r)); y <= Math.min(h - 1, Math.round(cy + r)); y += 1) {
      for (let x = Math.max(0, Math.round(cx - r)); x <= Math.min(w - 1, Math.round(cx + r)); x += 1) {
        const c = pixel(data, (y * w + x) * 4);
        px.push({ c, k: lumOf(c) * (Math.min(...c) / (Math.max(...c) + 1e-6)) ** 1.5 });
      }
    }
    if (px.length < 3) continue;
    // lashes and lids are darker and redder than the white
    px.sort((a, b) => b.k - a.k);
    const best = px.slice(0, Math.max(2, Math.floor(px.length / 3))).map((p) => p.c);
    const c = [0, 1, 2].map((j) => Math.max(1e-4, middle(best.map((v) => v[j]))));
    found.push([Math.log(c[0] / c[1]), Math.log(c[2] / c[1])]);
    light += lumOf(c);
  }
  if (found.length < 2) return null;
  const white = light / found.length;
  if (white < lumOf(skin) * 0.42) return null; // in shadow or closed
  const rg = middle(found.map((f) => f[0]));
  const bg = middle(found.map((f) => f[1]));
  const spread = Math.max(...found.map((f) => Math.abs(f[0] - rg)));
  if (rg > 0.8 || rg < -0.45 || bg > 0.6 || spread > 0.5) return null; // hair or make-up over the eye
  const level = clamp(white / EYE_Y, 0.25, 1.4);
  // skin without any colour: a black-and-white photo says nothing about the tint of the light
  if (Math.abs(Math.log(skin[0] / skin[1])) < 0.1 && Math.abs(Math.log(skin[2] / skin[1])) < 0.1) return { level, cast: [0, 0] };
  const s = clamp(Math.log(LIGHT_SKIN.y / (lumOf(skin) / level)) / Math.log(LIGHT_SKIN.y / DARK_SKIN.y), 0, 1.2);
  const own = LIGHT_SKIN.c.map((v, i) => v + (DARK_SKIN.c[i] - v) * s);
  return {
    level,
    cast: [
      (Math.log(skin[0] / skin[1]) - own[0]) * 0.62 + (rg - EYE[0]) * 0.38,
      (Math.log(skin[2] / skin[1]) - own[1]) * 0.62 + (bg - EYE[1]) * 0.38,
    ],
  };
}

const dead = (v, edge) => Math.sign(v) * Math.max(0, Math.abs(v) - edge);

/**
 * @param {ArrayLike<number>} data RGBA, a small copy is enough (about 96 px wide)
 * @param {ReturnType<typeof faceLight>} [face]
 * @returns {number[]} linear RGB factor for new colours, [1, 1, 1] = daylight at normal exposure
 */
export function readScene(data, w, h, face = null) {
  const n = w * h;
  const hist = new Uint32Array(256);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const y = 0.2126 * LIN[data[i * 4]] + 0.7152 * LIN[data[i * 4 + 1]] + 0.0722 * LIN[data[i * 4 + 2]];
    lum[i] = y;
    hist[Math.min(255, Math.floor(y * 256))] += 1;
  }
  let left = n * 0.03;
  let k = 255;
  while (k > 0 && left > hist[k]) {
    left -= hist[k];
    k -= 1;
  }
  const white = (k + 0.5) / 256;
  // the estimate is rough (dark clothes on a dark wall), so it only counts for a part
  let level = 1 + (clamp(white / WHITE, 0.2, 1) - 1) * 0.7;
  if (face) level = Math.sqrt(level * Math.min(1, face.level));

  let tint = [1, 1, 1];
  if (face) {
    const [rg, bg] = face.cast;
    tint = [Math.exp(clamp(dead(rg, 0.1) * 0.9, -0.35, 0.42)), 1, Math.exp(clamp(dead(bg, 0.1) * 0.9, -0.55, 0.3))];
    const y = lumOf(tint);
    tint = tint.map((v) => v / y);
  } else {
    const sum = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < n; i += 1) {
      if (lum[i] < white * 0.45 || lum[i] > 0.96) continue;
      const c = [LIN[data[i * 4]], LIN[data[i * 4 + 1]], LIN[data[i * 4 + 2]]];
      if (Math.min(...c) < Math.max(...c) * 0.72) continue; // coloured: not a sign of the light
      for (let j = 0; j < 3; j += 1) sum[j] += c[j] / lum[i];
      count += 1;
    }
    const trust = clamp((count / n - 0.02) / 0.1, 0, 1);
    if (count) tint = sum.map((s) => 1 + (clamp(s / count, 0.88, 1.12) - 1) * trust);
  }
  return tint.map((v) => level * v);
}

/**
 * Own colour and light-dark range of the hair, from a small copy of the picture (about 96 px wide).
 * How light the hair is comes from all of it, its tint from the lit half: in the shade every hair looks grey.
 * @param {(x:number, y:number) => number} share how much of this pixel is hair (0..1)
 * @returns {{color:number[], spread:number, share:number}|null} color linear RGB; spread in stops
 */
export function hairTone(data, w, h, share) {
  const found = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (share(x, y) < 0.9) continue;
      const c = pixel(data, (y * w + x) * 4);
      found.push({ c, y: lumOf(c) });
    }
  }
  const n = found.length;
  if (n < 24) return null;
  found.sort((p, q) => p.y - q.y);
  const mean = (list) => [0, 1, 2].map((j) => list.reduce((s, p) => s + p.c[j], 0) / list.length);
  const stops = found.map((p) => Math.log2(p.y + 0.0035));
  const mid = stops.reduce((s, t) => s + t, 0) / n;
  const [L] = linearToLab(mean(found));
  const [, a, b] = linearToLab(mean(found.slice(Math.floor(n * 0.5), Math.ceil(n * 0.97))));
  return {
    color: labToLinear([L, a, b]).map((v) => Math.max(0, v)),
    spread: Math.sqrt(stops.reduce((s, t) => s + (t - mid) ** 2, 0) / n),
    share: n / (w * h),
  };
}
