// A nail has a calm outline without dents. The network's answer and the colour edge are right on average but wobble
// from pixel to pixel; this draws the smooth curve that runs through them.
// Everything is counted in the nail's own proportions: x in half widths, y in half lengths. So the corners of a long
// tip get as many directions as its sides, and a coffin tip keeps them.
// Pure maths on typed arrays, no DOM (unit-tested).

const RAYS = 72
const STEP = (Math.PI * 2) / RAYS
const WAVES = [1, 1, 1, 1, 0.9, 0.7, 0.5, 0.3, 0.15] // how much of each wave around the outline stays
const COS = Float64Array.from({ length: RAYS }, (_, i) => Math.cos(i * STEP))
const SIN = Float64Array.from({ length: RAYS }, (_, i) => Math.sin(i * STEP))
const BINS = 8 // the width of the nail is read at so many places from the middle to each end
const ROUND = [1.6, 1.8, 2, 2.3, 2.7, 3.2, 4, 5.5, 8] // from pointed over oval to square
const NARROW = [-0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6] // how much an end is narrower than the middle

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const ramp = (a, b, x) => clamp((x - a) / (b - a), 0, 1)

/** Half width of an end at y (0 middle .. 1 end): a rounded box that gets narrower. */
const widthAt = (p, t, y) => (1 - t * y) * (1 - y ** p) ** (1 / p)

const WIDTHS = ROUND.map((p) => NARROW.map((t) => Float64Array.from({ length: BINS }, (_, k) => widthAt(p, t, (k + 0.5) / BINS))))

/** Which rounded box an end of the nail looks like: [index in ROUND, index in NARROW]. */
function boxOf(widths) {
  let best = [2, 2]
  let least = Infinity
  WIDTHS.forEach((row, i) =>
    row.forEach((w, j) => {
      let e = 0
      for (let k = 0; k < BINS; k++) e += (w[k] - widths[k]) ** 2
      if (e < least) (least = e), (best = [i, j])
    }),
  )
  return best
}

const known = new Map()
/** Distance from the middle to the edge of that box for the directions 0 .. RAYS / 2. */
function boxReach([i, j]) {
  const id = i * NARROW.length + j
  if (known.has(id)) return known.get(id)
  const p = ROUND[i]
  const t = NARROW[j]
  const out = new Float64Array(RAYS / 2 + 1)
  for (let k = 0; k <= RAYS / 2; k++) {
    const [c, s] = [Math.abs(COS[k]), Math.abs(SIN[k])]
    let a = 0
    let b = 2
    for (let q = 0; q < 24; q++) {
      const r = (a + b) / 2
      const y = Math.min(1, s * r)
      if (s * r < 1 && c * r < widthAt(p, t, y)) a = r
      else b = r
    }
    out[k] = Math.max(0.2, a)
  }
  known.set(id, out)
  return out
}

/** Keeps the long waves of a closed curve and drops the ripples. */
function calm(r) {
  const out = new Float64Array(RAYS)
  for (let k = 0; k < WAVES.length; k++) {
    let a = 0
    let b = 0
    for (let i = 0; i < RAYS; i++) {
      const j = (i * k) % RAYS
      a += r[i] * COS[j]
      b += r[i] * SIN[j]
    }
    const g = (WAVES[k] * (k ? 2 : 1)) / RAYS
    for (let i = 0; i < RAYS; i++) {
      const j = (i * k) % RAYS
      out[i] += g * (a * COS[j] + b * SIN[j])
    }
  }
  return out
}

/** A nail has no dents: distances of the tightest outline without one (the convex hull) round the same centre. */
export function noDents(r) {
  const pts = Array.from(r, (v, i) => [v * COS[i], v * SIN[i]])
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  let far = 0
  for (let i = 1; i < RAYS; i++) if (r[i] > r[far]) far = i
  // the points already go round the centre, so one walk from the farthest one (always a corner) is enough
  const hull = []
  for (let k = 0; k <= RAYS; k++) {
    const i = (far + k) % RAYS
    while (hull.length > 1 && turn(pts[hull.at(-2)], pts[hull.at(-1)], pts[i]) <= 0) hull.pop()
    hull.push(i)
  }
  const out = Float64Array.from(r)
  for (let h = 1; h < hull.length; h++) {
    const a = pts[hull[h - 1]]
    const b = pts[hull[h]]
    for (let i = (hull[h - 1] + 1) % RAYS; i !== hull[h]; i = (i + 1) % RAYS) {
      const d = COS[i] * (b[1] - a[1]) - SIN[i] * (b[0] - a[0])
      if (Math.abs(d) > 1e-9) out[i] = Math.max(r[i], (a[0] * (b[1] - a[1]) - a[1] * (b[0] - a[0])) / d)
    }
  }
  return out
}

/** The nail's own proportions: half width and half length in mask pixels, and the two axes. */
function frameOf(mask, size, n) {
  const count = [new Float64Array(BINS), new Float64Array(BINS)] // tip half, cuticle half
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 0.5) continue
    const y = (((i % size) + 0.5 - n.cx) * n.ux + (Math.floor(i / size) + 0.5 - n.cy) * n.uy) / (n.len / 2)
    const k = Math.floor(Math.abs(y) * BINS)
    if (k < BINS) count[y > 0 ? 0 : 1][k]++
  }
  const mid = Math.max(1, count[0][0] + count[1][0]) / 2
  const [tip, back] = count.map((c) => boxReach(boxOf(Array.from(c, (v) => v / mid))))
  const px = (mid / (n.len / 2 / BINS) + n.wid) / 2 // the width of the middle, and the largest one
  return { hw: px / 2, hl: n.len / 2, rx: -n.uy, ry: n.ux, base: Float64Array.from({ length: RAYS }, (_, i) => (i <= RAYS / 2 ? tip[i] : back[RAYS - i])) }
}

/** How far the mask reaches in each direction, as a share of `base`. NaN = nothing there. */
function reachOf(mask, size, n, { hw, hl, rx, ry, base }) {
  const at = (x, y) => {
    const fx = x - 0.5
    const fy = y - 0.5
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    if (x0 < 0 || y0 < 0 || x0 >= size - 1 || y0 >= size - 1) return 0
    const a = fx - x0
    const b = fy - y0
    const i = y0 * size + x0
    return (mask[i] * (1 - a) + mask[i + 1] * a) * (1 - b) + (mask[i + size] * (1 - a) + mask[i + size + 1] * a) * b
  }
  const gap = Math.max(1.5, n.wid * 0.07) // a shine or a scratch this wide does not end the nail
  const rho = new Float64Array(RAYS)
  for (let i = 0; i < RAYS; i++) {
    let dx = rx * COS[i] * hw + n.ux * SIN[i] * hl
    let dy = ry * COS[i] * hw + n.uy * SIN[i] * hl
    const unit = Math.hypot(dx, dy) // pixels per step of 1
    dx /= unit
    dy /= unit
    const edge = base[i] * unit
    let last = -1
    let before = 1
    for (let r = edge * 0.3; r < edge * 1.6; r += 0.5) {
      const v = at(n.cx + dx * r, n.cy + dy * r)
      if (v >= 0.5) last = r
      else {
        if (before >= 0.5 && last >= 0) last = r - 0.5 + (0.5 * (before - 0.5)) / (before - v + 1e-6)
        if (last >= 0 && r - last > gap) break
      }
      before = v
    }
    rho[i] = last < 0 ? NaN : last / edge
  }
  return rho
}

/**
 * The smooth outline of a nail: distance from its centre per direction, in half widths and half lengths (direction 0 =
 * to the right of the nail, a quarter turn = to the tip). Null when the mask has no clear shape.
 * @param mask Float32Array size x size, 0..1
 * @param n    { cx, cy, ux, uy, len, wid } in mask pixels
 */
export function outlineOf(mask, size, n) {
  const frame = frameOf(mask, size, n)
  const rho = reachOf(mask, size, n, frame)
  const bad = rho.reduce((s, v) => s + (Number.isNaN(v) ? 1 : 0), 0)
  if (bad > RAYS / 4) return null
  if (bad) {
    const mean = rho.reduce((s, v) => s + (Number.isNaN(v) ? 0 : v), 0) / (RAYS - bad)
    for (let i = 0; i < RAYS; i++) if (Number.isNaN(rho[i])) rho[i] = mean
  }
  // single wrong spots are pulled onto the curve of their neighbours, twice
  let fit = calm(rho)
  for (let k = 0; k < 2; k++) {
    const pulled = rho.map((v, i) => {
      const d = v - fit[i]
      return fit[i] + d / (1 + (d / 0.06) ** 2)
    })
    fit = calm(pulled)
  }
  for (let i = 0; i < RAYS; i++) fit[i] = clamp(fit[i], 0.35, 1.7) * frame.base[i]
  return { r: noDents(fit), ...frame }
}

/**
 * Draws the nail again with its smooth outline.
 * @param mask  Float32Array size x size, 0..1
 * @param n     { cx, cy, ux, uy, len, wid } in mask pixels
 * @param soft  width of the soft edge in pixels
 * @param seen  optional second mask, the plain answer of the network: a large part of the outline where it is almost 0 is
 *   not painted (a finger lies in front of the nail), a small notch is
 */
export function smoothOutline(mask, size, n, soft = 1.3, seen = mask) {
  const line = outlineOf(mask, size, n)
  if (!line) return mask
  const { r: fit, hw, hl, rx, ry } = line
  // per direction: 1 = the network ends far inside the outline
  const away = reachOf(seen, size, n, line).map((v, i) => {
    const unit = Math.hypot(COS[i] * hw, SIN[i] * hl)
    return ramp(0.16, 0.28, ((fit[i] - (Number.isNaN(v) ? 0 : v) * line.base[i]) * unit) / n.wid)
  })
  const out = new Float32Array(mask.length)
  const far = Math.max(...fit)
  const reach = far * Math.max(hw, hl) + soft
  const x0 = Math.max(0, Math.floor(n.cx - reach))
  const x1 = Math.min(size, Math.ceil(n.cx + reach))
  const y0 = Math.max(0, Math.floor(n.cy - reach))
  const y1 = Math.min(size, Math.ceil(n.cy + reach))
  const rim = soft / Math.min(hw, hl)
  const near = (Math.min(...fit) - rim) * 0.96
  const hidden = away.some((v) => v > 0)
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const dx = x + 0.5 - n.cx
      const dy = y + 0.5 - n.cy
      const X = (dx * rx + dy * ry) / hw
      const Y = (dx * n.ux + dy * n.uy) / hl
      const r = Math.sqrt(X * X + Y * Y)
      if (r > far + rim) continue
      const i = y * size + x
      const low = hidden && seen[i] < 0.2
      let v = 1
      if (r > near || low) {
        const f = (Math.atan2(Y, X) / STEP + RAYS) % RAYS
        const a = Math.floor(f)
        const t = f - a
        const ra = fit[a % RAYS]
        const rb = fit[(a + 1) % RAYS]
        // distance to the edge in pixels, measured across it
        const slope = (rb - ra) / STEP / Math.max(r, 1e-6)
        const c = X / Math.max(r, 1e-6)
        const s = Y / Math.max(r, 1e-6)
        const steep = Math.hypot((c + slope * s) / hw, (s - slope * c) / hl)
        v = clamp((ra + (rb - ra) * t - r) / steep / soft + 0.5, 0, 1)
        if (low) v *= 1 - (away[a % RAYS] * (1 - t) + away[(a + 1) % RAYS] * t) * (1 - ramp(0.04, 0.2, seen[i]))
      }
      out[i] = v
    }
  }
  return out
}
