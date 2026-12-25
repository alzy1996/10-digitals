// From the network's answer (how sure it is that each pixel of a tile is nail) to one nail:
// which blob is this finger's nail, its centre, direction, length, width and outline.
// Pure maths on typed arrays, no DOM (unit-tested).
import { TILE } from './nailTiles.js'

const N = TILE * TILE
const MIN_AREA = 45 // px in a 96 px tile; smaller blobs are noise
export const ROWS = 16 // outline samples from cuticle to tip
export const WAY = TILE / 4 // the way to the tip is read on a coarse grid

const lab = new Int16Array(N)
const THREAD = -1 // cut away: belongs to no nail
const stack = new Int32Array(N)
const dist = new Int16Array(N)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Nails in one tile: [{ id, area, x, y, sum, border }]. `p` is one tile, TILE x TILE, 0..1.
 * Two nails side by side are sometimes linked by a line a few pixels wide; such threads are cut.
 */
export function findBlobs(p, thr = 0.5) {
  lab.fill(0)
  const blobs = []
  let next = 1
  for (let s = 0; s < N; s++) {
    if (lab[s] || p[s] < thr) continue
    const id = next++
    const area = fill(s, id, (i) => !lab[i] && p[i] >= thr)
    const parts = area < MIN_AREA ? [id] : cutThreads(id, area, next)
    next = Math.max(next, ...parts.map((v) => v + 1))
    for (const part of parts) blobs.push(describe(p, part))
  }
  return blobs
}

/** Gives every pixel connected to `s` for which `free` holds the number `id`. Returns how many there are. */
function fill(s, id, free) {
  let top = 0
  let area = 0
  stack[top++] = s
  lab[s] = id
  while (top) {
    const i = stack[--top]
    const x = i % TILE
    area++
    if (x > 0 && free(i - 1)) (lab[i - 1] = id), (stack[top++] = i - 1)
    if (x < TILE - 1 && free(i + 1)) (lab[i + 1] = id), (stack[top++] = i + 1)
    if (i >= TILE && free(i - TILE)) (lab[i - TILE] = id), (stack[top++] = i - TILE)
    if (i < N - TILE && free(i + TILE)) (lab[i + TILE] = id), (stack[top++] = i + TILE)
  }
  return area
}

function describe(p, id) {
  let area = 0
  let sx = 0
  let sy = 0
  let sum = 0
  let border = 0
  for (let i = 0; i < N; i++) {
    if (lab[i] !== id) continue
    const x = i % TILE
    const y = (i / TILE) | 0
    const w = p[i]
    area++
    sum += w
    sx += w * x
    sy += w * y
    if (x === 0 || y === 0 || x === TILE - 1 || y === TILE - 1) border++
  }
  return { id, area, x: sx / sum + 0.5, y: sy / sum + 0.5, sum, border }
}

/** Takes the thin parts off blob `id`. What hangs together only by a thread becomes several blobs; returns their numbers. */
function cutThreads(id, area, next) {
  const r = clamp(Math.round(0.1 * Math.sqrt(area)), 1, 4)
  // distance to the outline (3 = one pixel, 4 = one diagonal step); beyond the tile the nail goes on
  for (let i = 0; i < N; i++) {
    if (lab[i] !== id) {
      dist[i] = 0
      continue
    }
    const x = i % TILE
    let d = 999
    if (x > 0) d = Math.min(d, dist[i - 1] + 3)
    if (i >= TILE) {
      d = Math.min(d, dist[i - TILE] + 3)
      if (x > 0) d = Math.min(d, dist[i - TILE - 1] + 4)
      if (x < TILE - 1) d = Math.min(d, dist[i - TILE + 1] + 4)
    }
    dist[i] = d
  }
  for (let i = N - 1; i >= 0; i--) {
    if (!dist[i]) continue
    const x = i % TILE
    let d = dist[i]
    if (x < TILE - 1) d = Math.min(d, dist[i + 1] + 3)
    if (i < N - TILE) {
      d = Math.min(d, dist[i + TILE] + 3)
      if (x < TILE - 1) d = Math.min(d, dist[i + TILE + 1] + 4)
      if (x > 0) d = Math.min(d, dist[i + TILE - 1] + 4)
    }
    dist[i] = d
  }
  // the thick inner parts, each with a number of its own
  const deep = 3 * r
  const parts = []
  for (let s = 0; s < N; s++) {
    if (lab[s] !== id || dist[s] <= deep) continue
    const size = fill(s, next, (i) => lab[i] === id && dist[i] > deep)
    parts.push({ id: next++, size })
  }
  if (!parts.length) return [id]
  const most = Math.max(...parts.map((v) => v.size))
  const real = parts.filter((v) => v.size >= 0.06 * most)
  // grow them back to the outline, step by step, but not into the threads
  let edge = []
  const keep = new Set(real.map((v) => v.id))
  for (let i = 0; i < N; i++) if (keep.has(lab[i])) edge.push(i)
  for (let step = 0; step <= r; step++) {
    const more = []
    for (const i of edge) {
      const x = i % TILE
      for (let dy = -TILE; dy <= TILE; dy += TILE) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy + dx
          if (j < 0 || j >= N || x + dx < 0 || x + dx >= TILE || lab[j] !== id) continue
          lab[j] = lab[i]
          more.push(j)
        }
      }
    }
    edge = more
  }
  for (let i = 0; i < N; i++) if (lab[i] === id || (lab[i] >= parts[0].id && lab[i] < next && !keep.has(lab[i]))) lab[i] = THREAD
  return real.map((v) => v.id)
}

/**
 * Two nails that touch: the blob is cut along the weakest line between them. `seeds` = [x, y] in tile px of the
 * nails that are known to be there, the wanted one first; it keeps the number `id`. Call right after findBlobs().
 */
export function splitBlob(p, id, seeds) {
  const LEVELS = 64
  const queue = Array.from({ length: LEVELS }, () => [])
  const own = new Uint8Array(N)
  const put = (i, k, most) => {
    own[i] = k
    queue[Math.min(most, Math.floor(p[i] * (LEVELS - 1)))].push(i)
  }
  seeds.forEach(([sx, sy], k) => {
    for (let y = Math.max(0, Math.round(sy) - 3); y <= Math.min(TILE - 1, Math.round(sy) + 3); y++) {
      for (let x = Math.max(0, Math.round(sx) - 3); x <= Math.min(TILE - 1, Math.round(sx) + 3); x++) {
        const i = y * TILE + x
        if (lab[i] === id && !own[i]) put(i, k + 1, LEVELS - 1)
      }
    }
  })
  // like water rising from the sure places: two nails meet where the network was least sure
  for (let level = LEVELS - 1; level >= 0; level--) {
    const q = queue[level]
    for (let n = 0; n < q.length; n++) {
      const i = q[n]
      const x = i % TILE
      if (x > 0 && lab[i - 1] === id && !own[i - 1]) put(i - 1, own[i], level)
      if (x < TILE - 1 && lab[i + 1] === id && !own[i + 1]) put(i + 1, own[i], level)
      if (i >= TILE && lab[i - TILE] === id && !own[i - TILE]) put(i - TILE, own[i], level)
      if (i < N - TILE && lab[i + TILE] === id && !own[i + TILE]) put(i + TILE, own[i], level)
    }
  }
  for (let i = 0; i < N; i++) if (own[i] > 1) lab[i] = id + 1000 * own[i]
}

/** Is this tile px part of blob `id`? */
export function inBlob(id, x, y) {
  const xi = Math.round(x - 0.5)
  const yi = Math.round(y - 0.5)
  return xi >= 0 && yi >= 0 && xi < TILE && yi < TILE && lab[yi * TILE + xi] === id
}

/**
 * Do these two places in blob `id` lie on two nails that touch, or twice on the same nail? Two nails have a seam where
 * the network is unsure, or they lie side by side and make a blob that is wider than long. Call right after findBlobs().
 */
export function twoNails(p, id, [ax, ay], [bx, by]) {
  const at = (x, y) => p[clamp(Math.round(y - 0.5), 0, TILE - 1) * TILE + clamp(Math.round(x - 0.5), 0, TILE - 1)]
  let low = 1
  for (let k = 0; k <= 20; k++) low = Math.min(low, at(ax + ((bx - ax) * k) / 20, ay + ((by - ay) * k) / 20))
  if (low < 0.65 * Math.min(at(ax, ay), at(bx, by))) return true
  let [x0, x1, y0, y1] = [TILE, 0, TILE, 0]
  for (let i = 0; i < N; i++) {
    if (lab[i] !== id) continue
    const x = i % TILE
    const y = (i / TILE) | 0
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    y1 = y
  }
  return x1 - x0 > 1.2 * (y1 - y0) && Math.abs(bx - ax) > Math.abs(by - ay)
}

/** The middles of the surest parts of a blob, largest first: more than one means that several nails touch. */
export function surest(p, id, thr = 0.86) {
  const seen = new Uint8Array(N)
  const out = []
  for (let s = 0; s < N; s++) {
    if (seen[s] || lab[s] !== id || p[s] < thr) continue
    let top = 0
    let area = 0
    let sx = 0
    let sy = 0
    stack[top++] = s
    seen[s] = 1
    const go = (i) => {
      if (!seen[i] && lab[i] === id && p[i] >= thr) (seen[i] = 1), (stack[top++] = i)
    }
    while (top) {
      const i = stack[--top]
      const x = i % TILE
      area++
      sx += x
      sy += (i / TILE) | 0
      if (x > 0) go(i - 1)
      if (x < TILE - 1) go(i + 1)
      if (i >= TILE) go(i - TILE)
      if (i < N - TILE) go(i + TILE)
    }
    if (area >= MIN_AREA) out.push({ x: sx / area + 0.5, y: sy / area + 0.5, area })
  }
  return out.sort((a, b) => b.area - a.area)
}

/** The blob that belongs to this finger: big and close to where the nail is expected (tile px). */
export function pickBlob(blobs, ex, ey, reach = 26) {
  let best = null
  let bestScore = 0
  for (const b of blobs) {
    if (b.area < MIN_AREA) continue
    const d2 = (b.x - ex) ** 2 + (b.y - ey) ** 2
    const score = Math.sqrt(b.area) * Math.exp(-d2 / (2 * reach * reach)) * (b.sum / b.area)
    if (score > bestScore) (best = b), (bestScore = score)
  }
  return best && bestScore > 1.2 ? best : null
}

/**
 * Keep only this blob (plus its soft edge) in `out`, so a finger never paints its neighbour's nail.
 * Call right after findBlobs() on the same tile.
 */
export function isolate(p, id, out) {
  out.fill(0)
  for (let i = 0; i < N; i++) if (lab[i] === id) out[i] = p[i]
  for (let y = 1; y < TILE - 1; y++) {
    for (let x = 1; x < TILE - 1; x++) {
      const i = y * TILE + x
      if (lab[i] !== 0) continue
      let near = false
      let other = false
      for (let dy = -2; dy <= 2; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= TILE) continue
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= TILE) continue
          const l = lab[yy * TILE + xx]
          if (l === id) near = true
          else if (l > 0) other = true
        }
      }
      if (near && !other) out[i] = p[i]
    }
  }
  return out
}

/**
 * The tightest box around a blob: { ang: lean from vertical (radians, -45..45 degrees), sure: 0..1 }.
 * Short square nails have no long axis, but their straight sides still show how they lie.
 */
export function boxLean(m) {
  const pts = []
  for (let y = 0; y < TILE; y++) {
    let a = -1
    let b = -1
    for (let x = 0, i = y * TILE; x < TILE; x++, i++) {
      if (m[i] < 0.5) continue
      if (a < 0) a = x
      b = x
    }
    if (a >= 0) pts.push(a, y, b, y)
  }
  if (pts.length < 24) return { ang: 0, sure: 0 }
  const box = (t) => {
    const c = Math.cos(t)
    const s = Math.sin(t)
    let x0 = 1e9
    let x1 = -1e9
    let y0 = 1e9
    let y1 = -1e9
    for (let i = 0; i < pts.length; i += 2) {
      const u = pts[i] * c + pts[i + 1] * s
      const v = pts[i + 1] * c - pts[i] * s
      if (u < x0) x0 = u
      if (u > x1) x1 = u
      if (v < y0) y0 = v
      if (v > y1) y1 = v
    }
    return (x1 - x0 + 1) * (y1 - y0 + 1)
  }
  const STEP = Math.PI / 48
  let best = 0
  let small = Infinity
  let large = 0
  for (let k = -12; k < 12; k++) {
    const a = box(k * STEP)
    if (a < small) (small = a), (best = k)
    if (a > large) large = a
  }
  // finer: the lowest point of the curve through the neighbours
  const l = box((best - 1) * STEP)
  const r = box((best + 1) * STEP)
  const bend = l + r - 2 * small
  const shift = bend > 1e-6 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * bend))) : 0
  return { ang: (best + shift) * STEP, sure: smooth(0.1, 0.26, 1 - small / large) }
}

/**
 * The way to the tip inside a mask, in tile px (x right, y down). Its length (0..1) says how sure the network is.
 * @param way Float32Array 2 * WAY * WAY: right and down for every cell, summed over `looks` readings
 */
export function wayToTip(mask, way, looks = 1) {
  let x = 0
  let y = 0
  let n = 0
  for (let i = 0; i < WAY * WAY; i++) {
    if (mask[(((i / WAY) | 0) * 4 + 2) * TILE + (i % WAY) * 4 + 2] < 0.5) continue
    x += way[2 * i]
    y += way[2 * i + 1]
    n++
  }
  return n ? [x / n / looks, y / n / looks] : [0, 0]
}

/**
 * Measure an isolated nail mask (tile px, tip up). Returns null when it is not nail-like.
 * { cx, cy, ux, uy, len, wid, conf, area, left[ROWS], right[ROWS] }: (ux, uy) points to the tip,
 * left/right are the outline's half widths (tile px) from cuticle (0) to tip (ROWS-1).
 * `tip`: the way to the tip as the network sees it (tile px); without it the tip is up, as in a tile cut along the finger.
 * `lead`: that way leads; the outline of a nail about as wide as long may only correct it a little.
 */
export function measure(m, tip = null, lead = false) {
  let w0 = 0
  let sx = 0
  let sy = 0
  let area = 0
  let conf = 0
  for (let i = 0; i < N; i++) {
    const w = m[i]
    if (w <= 0.02) continue
    w0 += w
    sx += w * ((i % TILE) + 0.5)
    sy += w * (((i / TILE) | 0) + 0.5)
    if (w >= 0.5) {
      area++
      conf += w
    }
  }
  if (area < MIN_AREA) return null
  const gx = sx / w0
  const gy = sy / w0
  let xx = 0
  let yy = 0
  let xy = 0
  for (let i = 0; i < N; i++) {
    const w = m[i]
    if (w <= 0.02) continue
    const dx = (i % TILE) + 0.5 - gx
    const dy = ((i / TILE) | 0) + 0.5 - gy
    xx += w * dx * dx
    yy += w * dy * dy
    xy += w * dx * dy
  }
  xx /= w0
  yy /= w0
  xy /= w0
  // direction: the blob's own long axis, but only as far as it is really elongated; the finger bone decides the rest
  const root = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy)
  const l1 = (xx + yy) / 2 + root
  const l2 = Math.max((xx + yy) / 2 - root, 0.05)
  const long = 0.5 * Math.atan2(2 * xy, yy - xx) // lean from vertical
  const ratio = Math.sqrt(l1 / l2)
  const box = boxLean(m)
  let ang
  if (tip) {
    // the network says where the tip is; the shape gives the exact axis (a short nail may be wider than long)
    const way = Math.atan2(-tip[0], -tip[1])
    const axis = ratio > 1.25 ? long : box.sure > 0.2 ? box.ang : way
    const off = (k) => Math.cos(axis + (k * Math.PI) / 2 - way)
    const sides = ratio < 1.8 ? [0, 1, 2, 3] : [0, 2]
    ang = axis + (sides.reduce((a, b) => (off(b) > off(a) ? b : a)) * Math.PI) / 2
    if (lead && ratio < 1.6) {
      const most = 0.17 + 0.6 * smooth(1.3, 1.6, ratio)
      ang = way + Math.max(-most, Math.min(most, Math.atan2(Math.sin(ang - way), Math.cos(ang - way))))
    }
  } else {
    const trust = smooth(1.12, 1.6, ratio) * smooth(0.75, 0.45, Math.abs(long))
    const side = box.sure * (1 - trust) * smooth(0.7, 0.4, Math.abs(box.ang)) * 0.8
    ang = long * trust + box.ang * side
  }
  const ux = -Math.sin(ang)
  const uy = -Math.cos(ang)
  const rx = -uy
  const ry = ux
  // extent along the axis, near the middle line
  const sample = (x, y) => {
    const fx = x - 0.5
    const fy = y - 0.5
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    if (x0 < 0 || y0 < 0 || x0 >= TILE - 1 || y0 >= TILE - 1) return 0
    const a = fx - x0
    const b = fy - y0
    const i = y0 * TILE + x0
    return (m[i] * (1 - a) + m[i + 1] * a) * (1 - b) + (m[i + TILE] * (1 - a) + m[i + TILE + 1] * a) * b
  }
  const half = 2 * Math.sqrt(l2)
  let hi = 0
  let lo = 0
  for (let k = -2; k <= 2; k++) {
    const off = (k / 2) * half * 0.35
    const bx = gx + rx * off
    const by = gy + ry * off
    let r = 0
    while (r < TILE && sample(bx + ux * r, by + uy * r) >= 0.5) r += 0.5
    hi = Math.max(hi, r)
    r = 0
    while (r < TILE && sample(bx - ux * r, by - uy * r) >= 0.5) r += 0.5
    lo = Math.max(lo, r)
  }
  const len = hi + lo
  if (len < 6) return null
  const left = new Float32Array(ROWS)
  const right = new Float32Array(ROWS)
  let wid = 0
  for (let k = 0; k < ROWS; k++) {
    const t = -lo + ((k + 0.5) / ROWS) * len
    const bx = gx + ux * t
    const by = gy + uy * t
    let r = 0
    while (r < TILE / 2 && sample(bx - rx * r, by - ry * r) >= 0.5) r += 0.5
    left[k] = r
    r = 0
    while (r < TILE / 2 && sample(bx + rx * r, by + ry * r) >= 0.5) r += 0.5
    right[k] = r
    if (k >= 3 && k <= 12) wid = Math.max(wid, left[k] + right[k])
  }
  if (wid < 5) return null
  const mid = (hi - lo) / 2
  return { cx: gx + ux * mid, cy: gy + uy * mid, ux, uy, len, wid, area, conf: conf / area, left, right }
}

/** Is this measurement shaped like a nail? Rejects rings, lips of cups, reflections. */
export function nailLike(s) {
  if (!s) return false
  const ratio = s.len / s.wid
  const fill = s.area / (s.len * s.wid)
  return s.conf >= 0.5 && ratio > 0.35 && ratio < 5 && fill > 0.45
}
