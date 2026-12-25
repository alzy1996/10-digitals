// A French tip or a grown white edge belongs to the nail, but where it lies on pale skin the network is unsure and
// often stops in front of it. This walks from the outline towards the tip over everything that is clearly whiter than
// the nail and the skin, up to where the white ends.
// Pure maths on typed arrays, no DOM (unit-tested).

const COLS = 13 // lines side by side, from one side of the nail to the other
const MOST = 0.34 // a white edge is never longer than this share of the nail
const SLANT = 0.24 // radians: a free edge lies across the nail; more than this and the nail points another way

const mid = (v) => {
  const s = v.slice().sort((a, b) => a - b)
  return s.length ? s[s.length >> 1] : NaN
}

/**
 * @param rgba the tile, size x size x 4
 * @param mask Float32Array size x size, 0..1: the nail as found so far
 * @param n    { cx, cy, ux, uy, len, wid } in mask pixels
 * @returns { mask, gain, turn } or null when there is no white edge to add. gain = how many pixels the nail got longer,
 *   turn = how far its direction was off (radians, clockwise on the screen)
 */
export function whiteTip(rgba, mask, size, n, turned = 0) {
  const rx = -n.uy
  const ry = n.ux
  const [hw, hl] = [n.wid / 2, n.len / 2]
  const step = size / 192
  const px = (X, Y) => {
    const x = Math.floor(n.cx + rx * X * hw + n.ux * Y)
    const y = Math.floor(n.cy + ry * X * hw + n.uy * Y)
    return x < 0 || y < 0 || x >= size || y >= size ? -1 : y * size + x
  }
  // how white: the weakest of the three colours (skin and nail are warm, white is not)
  const pale = (X, Y) => {
    const i = px(X, Y)
    return i < 0 ? NaN : Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
  }
  const near = (list) => mid(list.map(([X, Y]) => pale(X, Y * hl)).filter((v) => !Number.isNaN(v)))
  const grid = [-0.5, -0.25, 0, 0.25, 0.5]
  const plate = near(grid.flatMap((X) => [-0.5, -0.3, -0.1, 0.1, 0.3].map((Y) => [X, Y])))
  const skin = near([-1.3, 1.3].flatMap((X) => [-0.8, -0.6, -0.4, -0.2, 0].map((Y) => [X, Y])).concat(grid.map((X) => [X, -1.3])))
  const ref = Math.max(plate, Number.isNaN(skin) ? 0 : skin)
  const need = Math.max(16, 0.28 * (255 - ref))

  const lines = []
  for (let c = 0; c < COLS; c++) {
    const X = -0.84 + (1.68 * c) / (COLS - 1)
    // where the outline ends on this line
    let edge = NaN
    let hole = 0
    for (let Y = 0; Y < hl * 1.3 && hole < 0.06 * hl + 2 * step; Y += step) {
      const i = px(X, Y)
      if (i >= 0 && mask[i] >= 0.5) (edge = Y), (hole = 0)
      else hole += step
    }
    if (Number.isNaN(edge)) continue
    // the whitest place around the edge, then on to where the white stops
    let top = 0
    let at = edge
    for (let Y = edge - 0.22 * hl; Y < edge + 0.16 * hl; Y += step) {
      const v = pale(X, Y)
      if (v > top) (top = v), (at = Y)
    }
    if (!(top - ref > need)) continue
    const line = { X, edge, end: NaN }
    const cut = ref + 0.5 * (top - ref)
    for (let Y = at; Y < edge + 2 * MOST * hl; Y += step) {
      const v = pale(X, Y)
      if (Number.isNaN(v)) break // the edge of the picture
      const drop = v - pale(X, Y + 3 * step)
      if (v < cut || drop > 0.45 * (top - ref)) {
        line.end = Math.max(edge, Y + (v < cut ? 0 : 1.5 * step))
        break
      }
    }
    lines.push(line)
  }
  const known = lines.filter((l) => !Number.isNaN(l.end))
  if (lines.length < 0.6 * COLS || known.length < 0.45 * COLS) return null

  // the free edge is one calm curve: a parabola through the ends, without the line that fits worst
  let use = known
  let curve = null
  for (let round = 0; round < 3; round++) {
    curve = parabola(use.map((l) => [l.X, l.end]))
    if (!curve) return null
    const off = use.map((l) => Math.abs(l.end - curve(l.X)))
    const worst = Math.max(...off)
    if (worst < 0.05 * hl || use.length < 6) break
    use = use.filter((l, i) => off[i] < worst)
  }
  const slant = Math.atan((curve(0.5) - curve(-0.5)) / hw)
  if (Math.abs(slant) > SLANT) {
    // the missing tip had turned the nail: its two sides know better which way it points
    const lean = leanOf(mask, px, hw, hl, step)
    if (turned || Math.abs(lean) < 0.08 || Math.abs(lean + slant) > 0.22) return null
    const [c, s] = [Math.cos(lean), Math.sin(lean)]
    return whiteTip(rgba, mask, size, { ...n, ux: n.ux * c + rx * s, uy: n.uy * c + ry * s }, lean)
  }
  const wobble = Math.sqrt(use.reduce((s, l) => s + (l.end - curve(l.X)) ** 2, 0) / use.length)
  const gain = mid(known.map((l) => curve(l.X) - l.edge))
  const most = Math.max(...known.map((l) => curve(l.X) - l.edge))
  if (wobble > 0.09 * hl || most < 1.5 * step || most > 2 * MOST * hl) return null

  // the white edge is as wide as the nail in front of it
  const front = []
  for (let Y = 0.1 * hl; Y < 0.6 * hl; Y += step) front.push(Y)
  const [left, right] = [-1, 1].map((side) => mid(front.map((Y) => reach(mask, px, side, Y))))
  const out = Float32Array.from(mask)
  for (let i = 0; i < out.length; i++) {
    if (out[i] >= 1) continue
    const dx = (i % size) + 0.5 - n.cx
    const dy = Math.floor(i / size) + 0.5 - n.cy
    const Y = dx * n.ux + dy * n.uy
    if (Y < 0.3 * hl) continue
    const X = (dx * rx + dy * ry) / hw
    const over = Math.max(Y - curve(Math.max(-1, Math.min(1, X))), (X > 0 ? X - right : -X - left) * hw)
    const v = Math.min(1, Math.max(0, 0.5 - over / (1.5 * step)))
    if (v > out[i]) out[i] = v
  }
  return { mask: out, gain: Math.max(0, gain), turn: turned }
}

/** How far the nail reaches to one side (-1 left, 1 right) at height Y, in half widths. */
function reach(mask, px, side, Y) {
  let X = 0
  while (X < 1.4) {
    const i = px(side * X, Y)
    if (i < 0 || mask[i] < 0.5) break
    X += 0.02
  }
  return X
}

/** How much the line half way between the two sides leans to the right (radians). */
function leanOf(mask, px, hw, hl, step) {
  let [n, sy, sx, syy, syx] = [0, 0, 0, 0, 0]
  for (let Y = -0.6 * hl; Y < 0.25 * hl; Y += step) {
    const x = ((reach(mask, px, 1, Y) - reach(mask, px, -1, Y)) / 2) * hw
    n++
    sy += Y
    sx += x
    syy += Y * Y
    syx += Y * x
  }
  return Math.atan((n * syx - sy * sx) / (n * syy - sy * sy || 1))
}

/** Least squares y = a + b x + c x²; null when the points do not say enough. The bend may only be that of a nail. */
function parabola(pts) {
  if (pts.length < 4) return null
  const s = [0, 0, 0, 0, 0]
  const t = [0, 0, 0]
  for (const [x, y] of pts) {
    for (let k = 0; k < 5; k++) s[k] += x ** k
    for (let k = 0; k < 3; k++) t[k] += y * x ** k
  }
  const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])
  const M = [s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]]
  const d = det(M)
  if (Math.abs(d) < 1e-9) return null
  const col = (k) => det(M.map((v, i) => (i % 3 === k ? t[Math.floor(i / 3)] : v))) / d
  const [a, b, c] = [col(0), col(1), col(2)]
  return (x) => a + b * x + c * x * x
}

/** The same nail, `gain` longer at the tip (all in the same unit) and turned; its outline profile is stretched with it. */
export function longerNail(n, { gain, turn }) {
  const len = n.len + gain
  const ux = n.ux * Math.cos(turn) - n.uy * Math.sin(turn)
  const uy = n.uy * Math.cos(turn) + n.ux * Math.sin(turn)
  const out = { ...n, len, ux, uy, cx: n.cx + (ux * gain) / 2, cy: n.cy + (uy * gain) / 2 }
  const stretch = (v) =>
    v.map((_, k) => {
      const at = Math.min(v.length - 1, Math.max(0, (((k + 0.5) / v.length) * len * v.length) / n.len - 0.5))
      const i = Math.min(v.length - 2, Math.floor(at))
      return v[i] + (v[i + 1] - v[i]) * (at - i)
    })
  if (n.left) out.left = stretch(n.left)
  if (n.right) out.right = stretch(n.right)
  return out
}
