// Hair type (do neighbouring strands run the same way?) and density (scalp near the part). PRD 5.6.
import { boxMean } from './imageOps.js';

/**
 * Structure tensor on L* (Sobel), smoothed; returns per-pixel orientation (strand direction, radians)
 * and coherence 0..1. Run on a working-resolution L map.
 */
export function structureTensor(L, w, h, radius = 4) {
  const n = w * h;
  const Jxx = new Float32Array(n);
  const Jyy = new Float32Array(n);
  const Jxy = new Float32Array(n);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const gx =
        L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1];
      const gy =
        L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
      Jxx[i] = gx * gx;
      Jyy[i] = gy * gy;
      Jxy[i] = gx * gy;
    }
  }
  const sxx = boxMean(Jxx, w, h, radius);
  const syy = boxMean(Jyy, w, h, radius);
  const sxy = boxMean(Jxy, w, h, radius);
  const angle = new Float32Array(n);
  const coherence = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = sxx[i];
    const b = syy[i];
    const c = sxy[i];
    const tr = a + b;
    const diff = Math.sqrt((a - b) * (a - b) + 4 * c * c);
    coherence[i] = tr > 1e-6 ? diff / tr : 0;
    // gradient direction; strands run perpendicular to it
    angle[i] = 0.5 * Math.atan2(2 * c, a - b) + Math.PI / 2;
  }
  return { angle, coherence };
}

/**
 * How much strands next to each other run the same way, 0..1, measured where strands show clearly.
 * On 18 portraits: straight hair .81 to .96, waves about .77, curls .55 to .65, tight curls .36 to .45.
 */
export function strandsAlong(L, coherence, alpha, w, h) {
  let sum = 0;
  let all = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      if (alpha[i] < 0.9) continue;
      const clear = Math.min(30, Math.hypot(L[i + 1] - L[i - 1], L[i + w] - L[i - w]));
      sum += clear * coherence[i];
      all += clear;
    }
  }
  return all > 0 ? sum / all : 0;
}

const TYPES = [[0.8, 'straight'], [0.7, 'wavy'], [0.5, 'curly'], [0, 'coily']];

/** @param {number} along from strandsAlong() @param {boolean} [short] hair of a few centimetres hardly shows its pattern */
export function classifyTexture(along, short = false) {
  const unsure = short && along >= 0.5 && along < 0.8;
  const texture = unsure ? 'wavy' : TYPES.find(([from]) => along >= from)[1];
  const margin = Math.min(...TYPES.slice(0, 3).map(([from]) => Math.abs(along - from)));
  return { texture, confidence: unsure ? 0.3 : Math.round(Math.min(0.85, 0.5 + margin * 3) * 100) / 100 };
}

/** Scalp visibility near the part: share of skin-like pixels in the hair band around the part. */
export function density(lab, alpha, labels, w, h, { midX, topY, faceW, skinLab, mmPerPx }) {
  const bandH = mmPerPx ? 30 / mmPerPx : faceW * 0.25;
  const bandW = faceW * 0.12;
  let hair = 0;
  let scalp = 0;
  for (let y = Math.max(0, Math.round(topY)); y < Math.min(h, Math.round(topY + bandH)); y += 1) {
    for (let x = Math.max(0, Math.round(midX - bandW)); x < Math.min(w, Math.round(midX + bandW)); x += 1) {
      const i = y * w + x;
      const isHair = alpha[i] > 0.4;
      const skinLike =
        labels[i] === 3 ||
        (skinLab && Math.hypot(lab.L[i] - skinLab[0], lab.A[i] - skinLab[1], lab.B[i] - skinLab[2]) < 12);
      if (isHair || skinLike) hair += 1;
      if (skinLike && alpha[i] < 0.8) scalp += 1;
    }
  }
  if (hair < 30) return { density: 'medium', confidence: 0.3, scalpPct: 0 };
  const pct = scalp / hair;
  const d = pct > 0.12 ? 'fine' : pct > 0.05 ? 'medium' : 'thick';
  return { density: d, confidence: 0.55, scalpPct: Math.round(pct * 100) };
}
