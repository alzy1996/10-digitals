// Where the hair is parted. Left of the parting the strands lean to the left, right of it to the right; the line where
// that changes best is the parting. Pure function on small maps.

const REACH = 5.5; // cm to each side of the middle of the forehead
const CLEAR = 0.04; // a found parting has to be this much better than the middle

/**
 * @param {object} o
 * @param {Float32Array} o.angle strand direction as measured (no assumptions mixed in)
 * @param {Float32Array} o.coherence 0..1, how clear that direction is
 * @param {ArrayLike<number>} o.alpha hair 0..1
 * @param {number} o.w
 * @param {number} o.h
 * @param {number[]} o.top top of the forehead in px of this map
 * @param {number[]} o.up unit vector to the crown
 * @param {number} o.cm px per cm in this map
 * @returns {number} how far the parting lies beside the middle, in cm (0 = in the middle, or not to be seen)
 */
export function findParting({ angle, coherence, alpha, w, h, top, up, cm }) {
  const side = [-up[1], up[0]];
  const bins = Math.round(REACH * 4) * 2 + 1; // 2.5 mm each
  const lean = new Float64Array(bins);
  let all = 0;
  const R = Math.ceil(REACH * 1.5 * cm);
  for (let y = Math.max(0, Math.floor(top[1] - R)); y <= Math.min(h - 1, Math.ceil(top[1] + R)); y += 1) {
    for (let x = Math.max(0, Math.floor(top[0] - R)); x <= Math.min(w - 1, Math.ceil(top[0] + R)); x += 1) {
      const i = y * w + x;
      if (alpha[i] < 0.8) continue;
      const [dx, dy] = [x - top[0], y - top[1]];
      const high = (dx * up[0] + dy * up[1]) / cm;
      const off = (dx * side[0] + dy * side[1]) / cm;
      if (high < 0.3 || high > 6 || Math.abs(off) > REACH) continue;
      // direction in the frame of the head: > 0 falls to the right, < 0 to the left
      const [cx, sy] = [Math.cos(angle[i]), Math.sin(angle[i])];
      const along = cx * side[0] + sy * side[1];
      const rise = cx * up[0] + sy * up[1];
      const weight = coherence[i] * coherence[i];
      lean[Math.round((off + REACH) * 4)] += -2 * along * rise * weight;
      all += weight;
    }
  }
  if (all < 20) return 0;
  // best step: everything left of it leans left, everything right of it leans right
  let right = lean.reduce((s, v) => s + v, 0);
  let left = 0;
  const score = new Float64Array(bins);
  for (let k = 0; k < bins; k += 1) {
    score[k] = (right - left) / all;
    left += lean[k];
    right -= lean[k];
  }
  const mid = (bins - 1) / 2;
  let best = mid;
  for (let k = 2; k < bins - 2; k += 1) if (score[k] > score[best]) best = k;
  return score[best] - score[mid] > CLEAR ? best / 4 - REACH : 0;
}
