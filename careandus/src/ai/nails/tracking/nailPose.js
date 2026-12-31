// One nail between two frames: from tile to frame coordinates, its 3D direction, its light, and carrying
// the outline over from the previous frame. Pure maths, no DOM (unit-tested).
import { FINGER_CHAINS } from '../nailGeometry.js'
import { TILE, fromTile } from './nailTiles.js'

const N = TILE * TILE
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const without = (a, axis) => {
  const d = dot(a, axis)
  return unit([a[0] - axis[0] * d, a[1] - axis[1] * d, a[2] - axis[2] * d])
}

/** A direction in the tile -> the same direction in the frame. */
export function wayInFrame(tile, x, y) {
  return [-tile.uy * x - tile.ux * y, tile.ux * x - tile.uy * y]
}

/** A direction in the frame -> the same direction in the tile (x right, y down). */
export function wayInTile(tile, x, y) {
  return [-tile.uy * x + tile.ux * y, -tile.ux * x - tile.uy * y]
}

/** The same nail, pointing the other way. Its mask stays where it is. */
export function turnRound(n) {
  return { ...n, ux: -n.ux, uy: -n.uy, left: n.right.slice().reverse(), right: n.left.slice().reverse() }
}

/** measure() result (tile px, tip up) -> nail in frame px. */
export function nailInFrame(tile, m, extra) {
  const [cx, cy] = fromTile(tile, m.cx, m.cy)
  const k = tile.side / TILE
  const [ux, uy] = wayInFrame(tile, m.ux, m.uy)
  return {
    cx,
    cy,
    ux,
    uy,
    len: m.len * k,
    wid: m.wid * k,
    left: Array.from(m.left, (v) => v * k),
    right: Array.from(m.right, (v) => v * k),
    tile,
    conf: m.conf,
    ...extra,
  }
}

/** Along the nail and straight out of it, from the hand's 3D landmarks ([x right, y down, z towards the camera]), or null. */
function nailAxes(hand, finger, ux, uy) {
  const P = hand?.world
  if (!P || P.length < 21) return null
  const v = (a, b) => [P[b].x - P[a].x, P[b].y - P[a].y, P[a].z - P[b].z]
  const [, , d, t] = FINGER_CHAINS[finger]
  const az = clamp(unit(v(d, t))[2], -0.8, 0.8)
  const h = Math.sqrt(1 - az * az)
  const along = [ux * h, uy * h, az]
  const lateral = unit(v(5, 17)) // from the index side to the little-finger side
  const side = hand.handedness === 'Left' ? 1 : hand.handedness === 'Right' ? -1 : 0
  if (finger === 'thumb') {
    // the thumb is rolled: its nail looks away from the fingers and up from the back of the hand
    if (!side) return null
    const n = unit(cross(v(0, 5), v(0, 17)))
    const back = [n[0] * -side, n[1] * -side, n[2] * -side]
    return { along, outward: without([back[0] * 0.55 - lateral[0] * 0.8, back[1] * 0.55 - lateral[1] * 0.8, back[2] * 0.55 - lateral[2] * 0.8], along) }
  }
  return { along, outward: cross(along, without(lateral, along)), side }
}

/**
 * Does this finger show its nail or its soft side? 1 = the nail faces the camera, -1 = it faces away, null = nobody
 * knows. Only a hint: the 3D points of a hand are rough.
 */
export function nailFacing(hand, finger, ux, uy) {
  const axes = nailAxes(hand, finger, ux, uy)
  if (!axes) return null
  if (finger === 'thumb') return axes.outward[2]
  return axes.side ? axes.outward[2] * -axes.side : null
}

/**
 * Which way the nail faces, from the hand's 3D landmarks. Nine numbers: across, along, outward
 * (camera space: x right, y down, z towards the camera). The visible 2D direction (ux, uy) stays the boss.
 */
export function nailBasis(hand, finger, ux, uy) {
  const axes = nailAxes(hand, finger, ux, uy)
  if (!axes) return [-uy, ux, 0, ux, uy, 0, 0, 0, 1]
  const { along } = axes
  let { outward } = axes
  if (finger !== 'thumb') {
    const lateral = cross(outward, along)
    if (lateral[0] * -uy + lateral[1] * ux < 0) outward = [-outward[0], -outward[1], -outward[2]]
  }
  // we can see the nail, so it must face the camera at least a little
  if (outward[2] < 0.35) outward = without([outward[0] * 0.6, outward[1] * 0.6, Math.max(outward[2], 0) + 0.55], along)
  const across = cross(outward, along)
  return [...across, ...along, ...outward]
}

/** Blend two bases (k = share of the new one) and make the axes square again. */
export function mixBasis(a, b, k) {
  if (!a) return b
  const m = b.map((v, i) => a[i] + (v - a[i]) * k)
  const along = unit([m[3], m[4], m[5]])
  const outward = without([m[6], m[7], m[8]], along)
  return [...cross(outward, along), ...along, ...outward]
}

/**
 * How bright the light on this nail is, 1 = a normally lit photo. A bare nail plate reflects about the same on
 * everybody, so it is the better light meter; polished nails fall back to the skin beside them.
 */
export function nailLight(nailY, skinY, bare) {
  const v = bare ? Math.pow(Math.max(nailY, 0.01) / 0.4, 0.6) : Math.pow(Math.max(skinY, 0.01) / 0.3, 0.45)
  return clamp(v, 0.55, 1.15)
}

/** The nails of a hand are lit by the same lamps: a reading that stands apart (a shadow between two fingers) is pulled to the others. */
export function evenLight(list) {
  if (list.length < 2) return list
  const s = list.slice().sort((a, b) => a - b)
  const mid = (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2
  return list.map((v) => mid * clamp(Math.pow(v / mid, 0.4), 0.88, 1.1))
}

/**
 * Affine map: pixel of the new tile -> pixel of the old tile, so that the old nail lands on the new one.
 * With `still` the old outline stays where it was in the picture instead.
 */
export function carryMap(tile, nail, oldTile, oldNail, still = false) {
  const map = (tx, ty) => {
    let [x, y] = fromTile(tile, tx, ty)
    if (!still) {
      const dx = x - nail.cx
      const dy = y - nail.cy
      const a = ((-dx * nail.uy + dy * nail.ux) / nail.wid) * oldNail.wid
      const b = ((dx * nail.ux + dy * nail.uy) / nail.len) * oldNail.len
      x = oldNail.cx - oldNail.uy * a + oldNail.ux * b
      y = oldNail.cy + oldNail.ux * a + oldNail.uy * b
    }
    const ox = x - oldTile.cx
    const oy = y - oldTile.cy
    return [((-ox * oldTile.uy + oy * oldTile.ux) / oldTile.side + 0.5) * TILE, (0.5 - (ox * oldTile.ux + oy * oldTile.uy) / oldTile.side) * TILE]
  }
  const o = map(0, 0)
  const i = map(1, 0)
  const j = map(0, 1)
  return [i[0] - o[0], j[0] - o[0], o[0], i[1] - o[1], j[1] - o[1], o[1]]
}

/** Read `src` (size x size) through an affine map into `out` (TILE x TILE or size `outSize`). */
export function warpMask(src, m, out, size = TILE, outSize = TILE) {
  const s = size / TILE
  const q = TILE / outSize
  for (let j = 0, o = 0; j < outSize; j++) {
    const ty = (j + 0.5) * q
    let x = (m[0] * 0.5 * q + m[1] * ty + m[2]) * s - 0.5
    let y = (m[3] * 0.5 * q + m[4] * ty + m[5]) * s - 0.5
    const dx = m[0] * q * s
    const dy = m[3] * q * s
    for (let i = 0; i < outSize; i++, o++, x += dx, y += dy) {
      const x0 = Math.floor(x)
      const y0 = Math.floor(y)
      if (x0 < 0 || y0 < 0 || x0 >= size - 1 || y0 >= size - 1) {
        out[o] = 0
        continue
      }
      const a = x - x0
      const b = y - y0
      const k = y0 * size + x0
      out[o] = (src[k] * (1 - a) + src[k + 1] * a) * (1 - b) + (src[k + size] * (1 - a) + src[k + size + 1] * a) * b
    }
  }
  return out
}

const tmp = new Float32Array(N)

/**
 * Calm the outline: blend the previous mask, moved to where the nail is now, into the new one (in place).
 * k = share of the new mask. Returns the overlap; below `minIou` the new mask is left untouched.
 */
export function carryMask(cur, prev, map, k, minIou = 0.72) {
  warpMask(prev, map, tmp)
  let both = 0
  let any = 0
  for (let i = 0; i < N; i++) {
    const a = cur[i] > 0.5
    const b = tmp[i] > 0.5
    if (a && b) both++
    if (a || b) any++
  }
  const iou = any ? both / any : 0
  if (iou >= minIou) for (let i = 0; i < N; i++) cur[i] = cur[i] * k + tmp[i] * (1 - k)
  return iou
}
