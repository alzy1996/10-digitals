import { describe, expect, it } from 'vitest';
import { crownToTemple } from '../../src/ai/hair/analysis/length.js';
import { person } from '../fixtures/person.js';
import { irisWidthPx, mmPerPxFromIris, computeScale, roundLengthCm, IRIS_A, IRIS_B } from '../../src/ai/hair/analysis/scale.js';

function irisPts(cx, cy, r, tilt = 0) {
  const pts = Array.from({ length: 478 }, () => [0, 0, 0]);
  const put = (center, ids, x) => {
    pts[center] = [x, cy, 0];
    const angles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
    ids.forEach((id, i) => {
      const a = angles[i] + tilt;
      pts[id] = [x + r * Math.cos(a), cy + r * Math.sin(a), 0];
    });
  };
  put(468, IRIS_A, cx - 60);
  put(473, IRIS_B, cx + 60);
  return pts;
}

describe('Iris scale (PRD 5.3)', () => {
  it('picks the horizontal pair and converts iris width to mm per px', () => {
    const pts = irisPts(500, 400, 12); // 24 px iris
    expect(irisWidthPx(pts, IRIS_A)).toBeCloseTo(24, 5);
    expect(mmPerPxFromIris(24)).toBeCloseTo(11.7 / 24, 6);
    const s = computeScale(pts, 0);
    expect(s.mmPerPx).toBeCloseTo(0.4875 * 1.09, 4); // the ring of the model lies a little outside the iris
    expect(s.source).toBe('iris');
  });
  it('uses the larger (nearer) eye when the head is turned', () => {
    const pts = irisPts(500, 400, 12);
    for (const id of IRIS_B) pts[id] = [pts[473][0] + (pts[id][0] - pts[473][0]) * 0.8, pts[id][1], 0];
    expect(computeScale(pts, 20).irisPx).toBeCloseTo(24, 4);
    expect(computeScale(pts, 0).irisPx).toBeCloseTo(21.6, 4);
  });
  it('rounds lengths to 0.5 cm', () => {
    expect(roundLengthCm(17.74)).toBe(17.5);
    expect(roundLengthCm(17.76)).toBe(18);
    expect(roundLengthCm(46.2)).toBe(46);
  });
});

describe('Hair length from the parting', () => {
  const [w, h, cm] = [480, 560, 9]; // px, px, px per cm; the middle of the face lies at 240, 260
  const pts = person({ s: cm, cx: 240, cy: 260 });
  /** An oval of hair around the head: how far it reaches up, sideways and down from the middle of the face, in cm. */
  const hair = (up, side, down) => {
    const alpha = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const [u, v] = [(x - 240) / cm, (y - 260) / cm];
        if (v < down && Math.hypot(u / side, Math.min(v, 0) / up) < 1) alpha[y * w + x] = 1;
      }
    }
    return { alpha, w, h, pts, tipY: 260 + down * cm };
  };
  const extra = (...o) => crownToTemple(hair(...o)) / cm;
  it('adds the way over the head to hair that hangs beside the face', () => {
    expect(extra(15.5, 10, 24)).toBeGreaterThan(12);
    expect(extra(15.5, 10, 24)).toBeLessThan(18);
    expect(extra(15.5, 10, 8)).toBeGreaterThan(10); // a bob at the chin
  });
  it('adds nothing to cropped hair, a bun or an afro', () => {
    expect(extra(15, 8.5, 0)).toBe(0);
    expect(extra(26, 9, -2)).toBe(0);
    expect(extra(24, 20, 8)).toBe(0);
  });
});
