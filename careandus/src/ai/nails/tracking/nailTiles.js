// Where to look for a nail: one square tile per fingertip, cut from the camera frame and turned so
// the finger points up. Five tiles side by side make the strip the nail network reads in one pass.
// Pure geometry, no DOM (unit-tested).
import { FINGER_CHAINS, FINGER_KEYS } from '../nailGeometry.js'

export const TILE = 96 // px, side of one tile = height of the network input
export const SLOTS = 5 // tiles per strip
export const STRIP_W = TILE * SLOTS

// Measured on hand-labelled photos: the nail centre sits ~0.92 of the way along the last finger bone (DIP to TIP).
const CENTRE = { thumb: 0.92, index: 0.94, middle: 0.95, ring: 0.9, pinky: 0.88 }
const FIRST_SIDE = 2.4 // first look: tile side in bone lengths
const NAIL_FILL = 0.45 // afterwards: the nail fills this much of the tile
const MIN_BONE = 0.26 // a finger pointing at the camera looks short; never go below this share of the palm width

const hypot = Math.hypot

/** Tile for a square window in the frame. (ux, uy) = unit vector towards the nail tip (frame px, y down). */
export function makeTile(cx, cy, side, ux, uy, extra) {
  return { cx, cy, side, ux, uy, ...extra }
}

/** Frame px -> tile px (0..TILE, tip up). */
export function toTile(t, x, y) {
  const dx = x - t.cx
  const dy = y - t.cy
  return [((-dx * t.uy + dy * t.ux) / t.side + 0.5) * TILE, (0.5 - (dx * t.ux + dy * t.uy) / t.side) * TILE]
}

/** Tile px -> frame px. */
export function fromTile(t, tx, ty) {
  const a = (tx / TILE - 0.5) * t.side
  const b = (0.5 - ty / TILE) * t.side
  return [t.cx - t.uy * a + t.ux * b, t.cy + t.ux * a + t.uy * b]
}

/** Canvas 2D transform that draws the frame into slot `slot` of the strip. */
export function tileTransform(t, slot, size = TILE) {
  const k = size / t.side
  const a = -t.uy * k
  const c = t.ux * k
  const b = -t.ux * k
  const d = -t.uy * k
  return [a, b, c, d, size / 2 - (a * t.cx + c * t.cy) + slot * size, size / 2 - (b * t.cx + d * t.cy)]
}

/** Finger bones of one hand in frame px: base (DIP), direction, length and the camera-space 3D axes. */
export function fingerBones(hand, W, H) {
  const lm = hand.landmarks
  const palm = hypot((lm[5].x - lm[17].x) * W, (lm[5].y - lm[17].y) * H)
  const out = {}
  for (const finger of FINGER_KEYS) {
    const [, , d, t] = FINGER_CHAINS[finger]
    const dx = (lm[t].x - lm[d].x) * W
    const dy = (lm[t].y - lm[d].y) * H
    let len = hypot(dx, dy)
    let ux
    let uy
    if (len < 0.08 * palm || len < 2) {
      // fingertip points straight at the camera: borrow the direction of the whole finger
      const [m] = FINGER_CHAINS[finger]
      const ex = (lm[t].x - lm[m].x) * W
      const ey = (lm[t].y - lm[m].y) * H
      const l = hypot(ex, ey) || 1
      ux = ex / l
      uy = ey / l
    } else {
      ux = dx / len
      uy = dy / len
    }
    len = Math.max(len, MIN_BONE * palm, 3)
    out[finger] = { x: lm[d].x * W, y: lm[d].y * H, ux, uy, len, palm }
  }
  return out
}

/** A found hand as a ruler: { hand, pts: its points in frame px, cm: how many px one centimetre is there } or null. */
export function rulerOf(hand, W, H) {
  const pts = hand.landmarks.map((p) => [p.x * W, p.y * H])
  const real = hand.world // metres, seen from the same side as the picture
  if (!real?.length) return null
  const mean = (list) => list.reduce((a, v) => [a[0] + v[0] / list.length, a[1] + v[1] / list.length], [0, 0])
  const m = mean(pts)
  const r = mean(real.map((p) => [p.x, p.y]))
  let both = 0
  let own = 0
  pts.forEach(([x, y], i) => {
    const [a, b] = [real[i].x - r[0], real[i].y - r[1]]
    both += (x - m[0]) * a + (y - m[1]) * b
    own += a * a + b * b
  })
  const cm = both / own / 100
  return cm > 0 ? { hand, pts, cm } : null
}

/** The hand (one of `rulers`) that a nail lies on, or null when no hand is within 6 cm of it. */
function handAt(nail, rulers) {
  let near = 6 // cm
  let hand = null
  for (const r of rulers) {
    for (const [x, y] of r.pts) {
      const d = hypot(x - nail.cx, y - nail.cy) / r.cm
      if (d < near) (near = d), (hand = r)
    }
  }
  return hand
}

const sizeOf = (nail) => Math.sqrt(nail.len * nail.wid)

/** Is this the size of a nail (0.4 to 2.7 cm) on the hand it lies on? Without a hand near by nobody can say: true. */
export function nailSized(nail, rulers) {
  const hand = handAt(nail, rulers)
  return !hand || (sizeOf(nail) > 0.4 * hand.cm && sizeOf(nail) < 2.7 * hand.cm)
}

/**
 * The same for something away from the hands that were found. A second hand may be nearer to the camera or further
 * away: 0.25 to 4 cm will do. So will anything as big as the `nails` that are known already.
 */
export function nailSizedAway(nail, rulers, nails) {
  const like = nails.some((n) => sizeOf(nail) > 0.5 * sizeOf(n) && sizeOf(nail) < 2 * sizeOf(n))
  return !rulers.length || like || rulers.some((r) => sizeOf(nail) > 0.25 * r.cm && sizeOf(nail) < 4 * r.cm)
}

/**
 * The fingertip a nail lies on or next to: { off, finger, hand, ux, uy }, or null without a hand near by. `off` = cm from
 * the last bone of that finger (0 = on it or just beyond it). The cuticle counts as well as the middle of the nail,
 * because a long nail reaches far out. (ux, uy) = the way the finger points.
 */
export function nearestTip(nail, rulers) {
  const at = handAt(nail, rulers)
  if (!at) return null
  const spots = [[nail.cx, nail.cy], [nail.cx - 0.5 * nail.len * nail.ux, nail.cy - 0.5 * nail.len * nail.uy]]
  let best = null
  for (const finger of FINGER_KEYS) {
    const [, , d, t] = FINGER_CHAINS[finger]
    const [ax, ay] = at.pts[d]
    const dx = at.pts[t][0] - ax
    const dy = at.pts[t][1] - ay
    const l = hypot(dx, dy) || 1
    for (const [x, y] of spots) {
      const k = Math.max(0, Math.min(1.2, ((x - ax) * dx + (y - ay) * dy) / (l * l)))
      const off = hypot(x - ax - k * dx, y - ay - k * dy) / at.cm
      if (!best || off < best.off) best = { off, finger, hand: at.hand, ux: dx / l, uy: dy / l }
    }
  }
  return best
}

/**
 * Does this lie where rings, watches and bracelets are worn: on the lowest bone of a finger or around the wrist?
 * A big stone or a watch face looks just like a nail.
 */
export function whereJewelleryIs(nail, rulers) {
  return rulers.some(({ pts, cm }) => {
    const off = (a, b) => {
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const k = Math.max(0, Math.min(1, ((nail.cx - a[0]) * dx + (nail.cy - a[1]) * dy) / (dx * dx + dy * dy || 1)))
      return hypot(nail.cx - a[0] - k * dx, nail.cy - a[1] - k * dy) / cm
    }
    if (['index', 'middle', 'ring', 'pinky'].some((f) => off(pts[FINGER_CHAINS[f][0]], pts[FINGER_CHAINS[f][1]]) < 0.8)) return true
    // from the middle knuckle through the wrist and on along the arm
    const [x, y] = pts[0]
    const dx = x - pts[9][0]
    const dy = y - pts[9][1]
    const k = cm / (hypot(dx, dy) || 1)
    return off([x - dx * k, y - dy * k], [x + 7 * dx * k, y + 7 * dy * k]) < 3.5
  })
}

/** Does this point lie inside the outline of a hand's points (between its fingers, or on it)? */
export function insideHand(nail, rulers) {
  return rulers.some(({ pts }) => {
    // walk around the hand from the outside: a point is inside when it is on the same side of every step
    const left = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    const half = (list) => list.reduce((out, p) => {
      while (out.length > 1 && side(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
      return out
    }, [])
    const ring = [...half(left).slice(0, -1), ...half(left.reverse()).slice(0, -1)]
    return ring.length > 2 && ring.every((a, i) => side(a, ring[(i + 1) % ring.length], [nail.cx, nail.cy]) > 0)
  })
}

/**
 * The tile to analyse for one finger. `memo` = where this nail sat last time, relative to the bone
 * ({ along, across, size } in bone lengths): it only centres and zooms the tile, it never moves the polish.
 */
export function fingerTile(bone, finger, memo) {
  const along = memo ? memo.along : CENTRE[finger]
  const across = memo ? memo.across : 0
  const side = memo ? Math.min(3.6, Math.max(1.5, memo.size / NAIL_FILL)) : FIRST_SIDE
  return makeTile(
    bone.x + bone.ux * along * bone.len - bone.uy * across * bone.len,
    bone.y + bone.uy * along * bone.len + bone.ux * across * bone.len,
    side * bone.len,
    bone.ux,
    bone.uy,
    { finger },
  )
}

const WIDTH = { thumb: 0.62, index: 0.54, middle: 0.54, ring: 0.54, pinky: 0.52 }

/** An average nail for this finger, from the bone alone. Only used when the network cannot answer. */
export function guessNail(bone, finger) {
  const len = 0.62 * bone.len
  return { cx: bone.x + bone.ux * CENTRE[finger] * bone.len, cy: bone.y + bone.uy * CENTRE[finger] * bone.len, ux: bone.ux, uy: bone.uy, len, wid: WIDTH[finger] * bone.len }
}

/** What fingerTile() remembers about a nail that was found. */
export function boneMemo(bone, nail, prev) {
  const dx = nail.cx - bone.x
  const dy = nail.cy - bone.y
  const now = {
    along: (dx * bone.ux + dy * bone.uy) / bone.len,
    across: (-dx * bone.uy + dy * bone.ux) / bone.len,
    size: Math.max(nail.len, nail.wid) / bone.len,
  }
  if (!(now.along > 0.1 && now.along < 2 && Math.abs(now.across) < 0.8 && now.size > 0.15 && now.size < 3)) return prev || null
  if (!prev) return now
  const k = 0.35
  return { along: prev.along + (now.along - prev.along) * k, across: prev.across + (now.across - prev.across) * k, size: prev.size + (now.size - prev.size) * k }
}

/** Next tile for a nail that is followed without hand landmarks (between two hand detections, or in close-ups). `way` = where it went, if that is known. */
export function followTile(nail, prev, way) {
  const size = Math.max(nail.len, nail.wid) / NAIL_FILL
  if (way) return makeTile(nail.cx + way[0], nail.cy + way[1], size, nail.ux, nail.uy, { finger: nail.finger })
  const vx = prev ? nail.cx - prev.cx : 0
  const vy = prev ? nail.cy - prev.cy : 0
  const lim = size * 0.25
  const cl = (v) => Math.max(-lim, Math.min(lim, v))
  return makeTile(nail.cx + cl(vx), nail.cy + cl(vy), size, nail.ux, nail.uy, { finger: nail.finger })
}

/** Where the neighbours of a nail are: one tile on each side of it, turned the same way (fingers lie side by side). */
export function besideTiles(nail, W, H) {
  const side = Math.max(nail.len, nail.wid) / 0.36
  return [-1.6, 1.6]
    .map((k) => makeTile(nail.cx - nail.uy * k * nail.wid, nail.cy + nail.ux * k * nail.wid, side, nail.ux, nail.uy, { finger: null }))
    .filter((t) => t.cx > 0 && t.cy > 0 && t.cx < W && t.cy < H)
}

/** Photo: every place around a nail where the next ones can be. The fingers of a hand are not equally long. */
export function aroundTiles(nail, W, H) {
  const side = Math.max(nail.len, nail.wid) / 0.36
  const step = 0.62 * side
  const out = []
  for (const a of [-step, 0, step]) {
    for (const b of [step, 0, -step]) {
      if (a || b) out.push(makeTile(nail.cx - nail.uy * a + nail.ux * b, nail.cy + nail.ux * a + nail.uy * b, side, nail.ux, nail.uy, { finger: null }))
    }
  }
  return out.filter((t) => t.cx > 0 && t.cy > 0 && t.cx < W && t.cy < H)
}

const CELLS = 14 // per side
const OLD = 60 // frames; beyond that a place counts as never seen

/** Remembers when each part of the picture was last looked at, so the search always goes where it has not been for longest. */
export class Seen {
  constructor() {
    this.at = new Float32Array(CELLS * CELLS).fill(-OLD)
    this.worth = new Float32Array(CELLS * CELLS).fill(1)
  }

  /**
   * How much each part of the picture is worth a look: isSkin(x, y) tells for a place in frame px whether it could be
   * skin. A nail lies on a finger, so the search goes to the hands first and only now and then to the table.
   */
  value(isSkin, W, H) {
    const at = [0.2, 0.5, 0.8]
    for (let i = 0; i < CELLS * CELLS; i++) {
      let skin = 0
      for (const a of at) for (const b of at) if (isSkin((((i % CELLS) + a) / CELLS) * W, ((Math.floor(i / CELLS) + b) / CELLS) * H)) skin++
      this.worth[i] = 0.1 + 0.9 * Math.min(1, skin / 3)
    }
  }

  /** The mean worth (0.1 .. 1) of what this tile shows. */
  worthOf(tile, W, H) {
    let sum = 0
    let n = 0
    this.inside(tile, W, H, (i) => ((sum += this.worth[i]), n++))
    return n ? sum / n : 0.1
  }

  /** Calls each(i) for the parts of the picture inside this tile (without its outer rim: nails there are cut off). */
  inside(tile, W, H, each) {
    for (let i = 0; i < CELLS * CELLS; i++) {
      const [x, y] = toTile(tile, (((i % CELLS) + 0.5) / CELLS) * W, ((Math.floor(i / CELLS) + 0.5) / CELLS) * H)
      if (x > 0.12 * TILE && x < 0.88 * TILE && y > 0.12 * TILE && y < 0.88 * TILE) each(i)
    }
  }

  mark(tile, W, H, now) {
    this.inside(tile, W, H, (i) => (this.at[i] = now))
  }

  /** Takes the `n` tiles that show most of what is worth a look and was not looked at lately, and marks them. The first of equals wins. */
  pick(tiles, n, W, H, now) {
    const rest = tiles.slice()
    const out = []
    while (out.length < n && rest.length) {
      let best = 0
      let most = -1
      rest.forEach((t, k) => {
        let age = 0
        this.inside(t, W, H, (i) => (age += Math.min(OLD, now - this.at[i]) * this.worth[i]))
        if (age > most * 1.05) (most = age), (best = k)
      })
      const [tile] = rest.splice(best, 1)
      this.mark(tile, W, H, now)
      out.push(tile)
    }
    return out
  }
}

/**
 * Overlapping tiles that cover the whole frame: finds nails in close-ups where no full hand is visible.
 * `dir` = { ux, uy } turns the tiles so that nails pointing that way stand upright in them; `edge` = how far (in
 * tile sides) the tiles reach over the edge of the picture, so that nails cut off by it are found too. `between` = the
 * same grid moved by half a tile: its tiles have in the middle what lies on the seams of the first one.
 */
export function scanTiles(W, H, across = 3, dir = null, edge = 0, between = false) {
  const side = Math.max(W, H) / (across * 0.78 + 0.22)
  const ux = dir ? dir.ux : 0
  const uy = dir ? dir.uy : -1
  // the size of the picture seen along the tile's own two axes
  const w = Math.abs(uy) * W + Math.abs(ux) * H + 2 * edge * side
  const h = Math.abs(ux) * W + Math.abs(uy) * H + 2 * edge * side
  const n = (len) => Math.max(1, Math.ceil((len - side * 0.22) / (side * 0.78) - 0.02))
  const nx = n(w)
  const ny = n(h)
  const [sx, sy] = [nx, ny].map((v, k) => (between ? (v === 1 ? side : ([w, h][k] - side) / (v - 1)) / 2 : 0))
  const out = []
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = (nx === 1 ? 0 : (i / (nx - 1) - 0.5) * (w - side)) + sx
      const b = (ny === 1 ? 0 : (0.5 - j / (ny - 1)) * (h - side)) + sy
      const cx = W / 2 - uy * a + ux * b
      const cy = H / 2 + ux * a + uy * b
      const off = dir ? 0.4 * side : side // turned tiles in the corners would only see the outside
      if (cx < -off || cy < -off || cx > W + off || cy > H + off) continue
      out.push(makeTile(cx, cy, side, ux, uy, { finger: null }))
    }
  }
  return out
}
