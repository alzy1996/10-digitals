// Hand landmark basics shared by the nail engine: finger chains, which side of the hand we see, finger spacing.
export const FINGER_CHAINS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
}
export const FINGER_KEYS = ['thumb', 'index', 'middle', 'ring', 'pinky']

function px(lm, i, W, H) {
  const p = lm[i]
  return { x: p.x * W, y: p.y * H, z: p.z * W }
}
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) })
const len2 = (v) => Math.hypot(v.x, v.y)

/**
 * Is the BACK of the hand (nail side) facing the camera?
 * Uses the palm normal sign and handedness. Verified on MediaPipe's own test photos: for raw
 * (non-mirrored) frames the label matches the real hand ("Right" = right hand).
 * Right hand with its back to the camera → palm normal z > 0 (image coords: x right, y down).
 * Returns a score in [-1, 1]: > 0 means nails visible.
 */
export function dorsalScore(lm, handedness, W, H, mirrored = false) {
  if (handedness !== 'Left' && handedness !== 'Right') return 1 // unknown → assume nails visible
  const p0 = px(lm, 0, W, H)
  const a = sub(px(lm, 5, W, H), p0)
  const b = sub(px(lm, 17, W, H), p0)
  const nx = a.y * b.z - a.z * b.y
  const ny = a.z * b.x - a.x * b.z
  const nz = a.x * b.y - a.y * b.x
  const n = Math.hypot(nx, ny, nz) || 1
  let realRight = handedness === 'Right'
  if (mirrored) realRight = !realRight
  return (realRight ? 1 : -1) * (nz / n)
}

export function fingerSpacing(lm, W, H) {
  const d = (i, j) => len2(sub(px(lm, i, W, H), px(lm, j, W, H)))
  const s59 = d(5, 9)
  const s913 = d(9, 13)
  const s1317 = d(13, 17)
  return {
    index: s59,
    middle: (s59 + s913) / 2,
    ring: (s913 + s1317) / 2,
    pinky: s1317 * 0.92,
    thumb: s59 * 1.18,
  }
}

/** Stable key per hand across frames: handedness label + left-to-right order. */
export function handKeys(hands) {
  const counts = {}
  return hands.map((h) => {
    const base = h.handedness || 'U'
    counts[base] = (counts[base] || 0) + 1
    return base + (counts[base] > 1 ? counts[base] : '')
  })
}
