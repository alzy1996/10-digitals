// Strands as maps: noise drawn out along the hair. Short fibres make the surface of lifted hair, long ribbons are what
// a foil picks up, from the root to the tips. Pure functions on small maps, no DOM.
import { boxMean, resample } from '../analysis/imageOps.js';

const SEEN = [0.35, 1.4]; // range of lightness between neighbouring strands: only camera noise .. clearly visible

/** Deterministic noise: the same photo always gets the same strands. */
export function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** One random value per cell of `cell` px (cell 1 = per pixel). */
export function cellNoise(w, h, cell, rng) {
  const c = Math.max(1, Math.round(cell));
  const cw = Math.ceil(w / c);
  const g = new Float32Array(cw * Math.ceil(h / c));
  for (let i = 0; i < g.length; i += 1) g[i] = rng();
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const gy = Math.floor(y / c) * cw;
    for (let x = 0; x < w; x += 1) out[y * w + x] = g[gy + Math.floor(x / c)];
  }
  return out;
}

export function smoothNoise(w, h, cell, rng) {
  const cw = Math.max(2, Math.ceil(w / cell) + 1);
  const ch = Math.max(2, Math.ceil(h / cell) + 1);
  const g = new Float32Array(cw * ch);
  for (let i = 0; i < g.length; i += 1) g[i] = rng();
  return resample(g, cw, ch, w, h);
}

/**
 * Strand directions in another size, smoothed over `r` px. A strand has no "up" or "down": +90 and -90 degrees are the
 * same direction and must not average to 0, so the mean is taken on the doubled angle.
 */
export function resampleFlow(angle, sw, sh, w, h, r = 0) {
  const c = new Float32Array(angle.length);
  const s = new Float32Array(angle.length);
  for (let i = 0; i < angle.length; i += 1) {
    c[i] = Math.cos(2 * angle[i]);
    s[i] = Math.sin(2 * angle[i]);
  }
  let cc = resample(c, sw, sh, w, h);
  let ss = resample(s, sw, sh, w, h);
  if (r >= 1) {
    cc = boxMean(cc, w, h, r);
    ss = boxMean(ss, w, h, r);
  }
  return cc.map((v, i) => 0.5 * Math.atan2(ss[i], v));
}

/**
 * Line integral convolution: every pixel becomes the mean of what lies on its strand, `steps` of `stride` px both ways.
 * The walk always goes on ahead, whatever sign the direction has in the next pixel.
 * @param {Float32Array} src
 * @param {Float32Array} angle strand direction
 * @param {(i:number) => boolean} inside only hair is walked and filled
 */
export function drawOut(src, angle, w, h, inside, steps, stride = 1) {
  const out = new Float32Array(w * h);
  const dx = angle.map(Math.cos);
  const dy = angle.map(Math.sin);
  const hair = new Uint8Array(w * h);
  for (let i = 0; i < hair.length; i += 1) hair[i] = inside(i) ? 1 : 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!hair[i]) continue;
      let sum = src[i];
      let n = 1;
      for (let way = -1; way <= 1; way += 2) {
        let ax = dx[i] * way;
        let ay = dy[i] * way;
        let px = x + 0.5;
        let py = y + 0.5;
        for (let k = 0; k < steps; k += 1) {
          px += ax * stride;
          py += ay * stride;
          if (px < 0 || py < 0 || px >= w || py >= h) break;
          const j = (py | 0) * w + (px | 0);
          if (!hair[j]) break;
          sum += src[j];
          n += 1;
          const ahead = dx[j] * ax + dy[j] * ay < 0 ? -1 : 1;
          ax = dx[j] * ahead;
          ay = dy[j] * ahead;
        }
      }
      out[i] = sum / n;
    }
  }
  return out;
}

/** Spreads values over 0..1 so that a threshold t leaves exactly 1 - t of the hair. */
export function rankNormalize(values, inside, lo = 0, hi = 1) {
  const bins = 1024;
  const hist = new Float64Array(bins);
  const at = (v) => Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo)) * bins)));
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (!inside(i)) continue;
    hist[at(values[i])] += 1;
    total += 1;
  }
  if (!total) return values.map(() => 0.5);
  let acc = 0;
  const share = hist.map((n) => {
    acc += n;
    return (acc - n / 2) / total;
  });
  return values.map((v) => share[at(v)]);
}

/** The same spread of light and dark everywhere: no part of the head without strands, none full of them. */
function evenOut(v, w, h, inside, r) {
  const one = Float32Array.from(v, (_, i) => (inside(i) ? 1 : 0));
  const n = boxMean(one, w, h, r);
  const mean = boxMean(v.map((a, i) => a * one[i]), w, h, r);
  const square = boxMean(v.map((a, i) => a * a * one[i]), w, h, r);
  return v.map((a, i) => {
    if (!one[i]) return 0;
    const m = mean[i] / n[i];
    return (a - m) / (Math.sqrt(Math.max(0, square[i] / n[i] - m * m)) + 1e-4);
  });
}

/**
 * Light and dark strands of the photo itself. A ribbon that follows them looks like hair that is there.
 * @param {Float32Array} L lightness 0..100
 * @returns {{light: Float32Array, seen: Float32Array}} light -1..1; seen 0 = plain black (or blown out), 1 = every strand shows
 */
export function ownStrands(L, w, h, inside, cm) {
  const one = Float32Array.from(L, (_, i) => (inside(i) ? 1 : 0));
  const r = Math.max(2, Math.round(0.45 * cm));
  const n = boxMean(one, w, h, r);
  const mean = boxMean(L.map((v, i) => v * one[i]), w, h, r);
  const d = L.map((v, i) => (one[i] ? v - mean[i] / n[i] : 0));
  const wide = Math.max(3, Math.round(1.5 * cm));
  const n2 = boxMean(one, w, h, wide);
  const power = boxMean(d.map((v) => v * v), w, h, wide);
  const light = new Float32Array(d.length);
  const seen = new Float32Array(d.length);
  for (let i = 0; i < d.length; i += 1) {
    if (!one[i]) continue;
    const range = Math.sqrt(power[i] / n2[i]);
    light[i] = Math.max(-1, Math.min(1, d[i] / (2 * range + 0.5)));
    seen[i] = Math.max(0, Math.min(1, (range - SEEN[0]) / (SEEN[1] - SEEN[0])));
  }
  return { light, seen };
}

/**
 * Ribbons from the root to the tips, 0..1 with every value equally frequent.
 * @param {object} o
 * @param {number} o.width of a ribbon in px
 * @param {number} o.long how far a strand is followed each way, px
 * @param {Float32Array} [o.own] light and dark strands of the photo
 * @param {number} o.even px over which the share of light strands stays the same
 */
export function ribbons({ angle, w, h, inside, width, long, own, even, rng }) {
  const noise = smoothNoise(w, h, Math.max(1.6, width), rng);
  const src = noise.map((v, i) => v - 0.5 + (own ? 0.45 * own[i] : 0));
  const near = drawOut(src, angle, w, h, inside, 3, 1);
  const far = drawOut(near, angle, w, h, inside, Math.max(1, Math.round(long / 4)), 4);
  // steps of 4 px leave beads on the ribbon: one more short walk takes them away
  return rankNormalize(evenOut(drawOut(far, angle, w, h, inside, 4, 1), w, h, inside, even), inside, -3.5, 3.5);
}

/** Patches of about `cell` px without a direction: what a brush of colour does to tight coils. */
export function patches(w, h, cell, inside, rng) {
  const wide = smoothNoise(w, h, cell, rng);
  const small = smoothNoise(w, h, Math.max(1.6, cell * 0.4), rng);
  return rankNormalize(wide.map((v, i) => 0.65 * v + 0.35 * small[i]), inside);
}

/**
 * Curls: the strands wind around their way down, neighbours in step. Bends `angle` in place.
 * @param {number} cm px per centimetre
 */
export function windCurls(angle, w, h, curl, cm) {
  const wave = Math.max(5, (1.9 - 0.9 * curl) * cm);
  const shift = smoothNoise(w, h, Math.max(3, Math.round(wave * 0.9)), makeRng(7654321));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      angle[i] += 1.1 * curl * Math.sin(2 * Math.PI * (y / wave + 1.3 * shift[i]));
    }
  }
}

/** Tight coils share no direction: every few millimetres the strands turn somewhere else. Bends `angle` in place. */
export function scatterCoils(angle, w, h, coil, cm) {
  const rng = makeRng(24681357);
  const wide = smoothNoise(w, h, Math.max(3, Math.round(0.55 * cm)), rng);
  const tight = smoothNoise(w, h, Math.max(2, Math.round(0.25 * cm)), rng);
  for (let i = 0; i < angle.length; i += 1) angle[i] += coil * 2 * Math.PI * (1.6 * (wide[i] - 0.5) + 0.9 * (tight[i] - 0.5));
}
