// Calms the small flicker of the networks without holding real movement back. Pure maths, unit-tested.

/**
 * Small changes are averaged over a few frames, a real change passes at once.
 * @param {Float32Array} now confidence of this frame
 * @param {Float32Array|null} before result of the last call (is updated and returned)
 */
export function steadyMask(now, before) {
  if (!before || before.length !== now.length) return Float32Array.from(now);
  for (let i = 0; i < now.length; i += 1) {
    const d = now[i] - before[i];
    before[i] += d * Math.min(1, 0.4 + Math.abs(d) * 2.6);
  }
  return before;
}

const KEY = [10, 152, 234, 454, 4, 33, 263];

/** The same for the face points: still face = calm hairstyle, moving face = no delay. */
export function steadyPoints(now, before) {
  if (!before) return now;
  const width = Math.hypot(now[454][0] - now[234][0], now[454][1] - now[234][1]) || 1;
  let move = 0;
  for (const i of KEY) move += Math.hypot(now[i][0] - before[i][0], now[i][1] - before[i][1]);
  move /= KEY.length * width;
  const a = Math.min(1, 0.3 + move * 55);
  if (a >= 1) return now;
  return now.map((p, i) => [before[i][0] + (p[0] - before[i][0]) * a, before[i][1] + (p[1] - before[i][1]) * a]);
}
