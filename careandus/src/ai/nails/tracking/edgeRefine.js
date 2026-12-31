// Photos only: moves the outline onto the real colour edge between nail and skin.
// Next to the outline we know what "nail" and what "skin" look like; every pixel in between is placed on the
// line between those two colours. Where nail and skin look alike (bare nails) the network's answer stays.
// Pure maths on typed arrays, no DOM (unit-tested).

function boxBlur(src, tmp, out, size, r) {
  const inv = 1 / (2 * r + 1)
  for (let y = 0; y < size; y++) {
    const o = y * size
    let acc = 0
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(size - 1, Math.max(0, x))]
    for (let x = 0; x < size; x++) {
      tmp[o + x] = acc * inv
      acc += src[o + Math.min(size - 1, x + r + 1)] - src[o + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < size; x++) {
    let acc = 0
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(size - 1, Math.max(0, y)) * size + x]
    for (let y = 0; y < size; y++) {
      out[y * size + x] = acc * inv
      acc += tmp[Math.min(size - 1, y + r + 1) * size + x] - tmp[Math.max(0, y - r) * size + x]
    }
  }
}

/**
 * @param rgba  Uint8ClampedArray of the tile (size x size)
 * @param p     Float32Array, the network's mask enlarged to size x size (0..1)
 * @param strength 0..1
 * @returns new Float32Array mask
 */
export function refineEdge(rgba, p, size, strength = 0.75) {
  const n = size * size
  const r = Math.max(3, Math.round(size / 24))
  const tmp = new Float32Array(n)
  const a = new Float32Array(n)
  const wIn = new Float32Array(n)
  const wOut = new Float32Array(n)
  const mIn = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  const mOut = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  const sure = new Float32Array(n)
  const soft = new Float32Array(n)
  boxBlur(p, tmp, soft, size, Math.max(1, Math.round(size / 96)))
  const fill = (dst, weight, ch) => {
    for (let i = 0; i < n; i++) a[i] = weight(i) * (ch < 0 ? 1 : rgba[i * 4 + ch])
    boxBlur(a, tmp, dst, size, r)
  }
  const inside = (i) => (soft[i] > 0.9 ? 1 : 0)
  const outside = (i) => (soft[i] < 0.1 ? 1 : 0)
  fill(wIn, inside, -1)
  fill(wOut, outside, -1)
  for (let c = 0; c < 3; c++) {
    fill(mIn[c], inside, c)
    fill(mOut[c], outside, c)
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const v = soft[i]
    out[i] = v
    if (v <= 0.03 || v >= 0.97 || wIn[i] < 0.02 || wOut[i] < 0.02) continue
    let num = 0
    let den = 0
    for (let c = 0; c < 3; c++) {
      const s = mOut[c][i] / wOut[i]
      const d = mIn[c][i] / wIn[i] - s
      num += (rgba[i * 4 + c] - s) * d
      den += d * d
    }
    const alpha = Math.min(1, Math.max(0, num / (den + 1)))
    sure[i] = den / (den + 900) // about 30 levels of difference = half sure
    out[i] = v + (alpha - v) * strength * sure[i]
  }
  boxBlur(out, tmp, a, size, 1)
  for (let i = 0; i < n; i++) if (sure[i] > 0) out[i] = a[i]
  return out
}
