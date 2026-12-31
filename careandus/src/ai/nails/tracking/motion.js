// Where did a finger go from one picture to the next? On a slow phone a hand moves further than a look at a nail can
// reach. So the end of each finger is cut out of the last picture and looked for in this one, on small copies.
// Pure maths, unit-tested.

const SIDE = 160 // px, long side of the small copies
const ACROSS = [-0.45, -0.22, 0, 0.22, 0.45] // nail widths
const ALONG = [0.4, 0.2, 0, -0.2, -0.4, -0.7, -1, -1.3, -1.6] // nail lengths, from the tip down the finger
const STEP = 2 // px between two places of the first search
const WORST = 150 // difference of a point (red + green + blue) from which on it does not get any worse
const HELP = 1 // how much the other nails have to say: the fingers of a hand move together
const NEAR = 40 // a place that is far away must fit better: difference for the whole length of the picture
const SURE = 0.45 // the best place must fit this much better than places usually do

/** Small copy of a picture. @param {{data: Uint8ClampedArray, width: number, height: number}} img @param {number} k its scale */
export function smallCopy({ data, width, height }, k) {
  const by = Math.max(1, Math.round(Math.max(width, height) / SIDE))
  const w = Math.floor(width / by)
  const h = Math.floor(height / by)
  const px = new Uint8Array(w * h * 3)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) sum += data[((y * by + j) * width + x * by + i) * 4 + c]
        px[(y * w + x) * 3 + c] = sum / (by * by)
      }
    }
  }
  return { px, w, h, k: k / by }
}

/** Places on the nail and down its finger with their colours, in px of the small copy. */
function fingerEnd({ px, w, h, k }, { cx, cy, ux, uy, len, wid }) {
  const out = []
  const l = Math.max(len, 0.8 * wid)
  for (const b of ALONG) {
    for (const a of ACROSS) {
      const x = Math.floor((cx + ux * b * l - uy * a * wid) * k)
      const y = Math.floor((cy + uy * b * l + ux * a * wid) * k)
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const o = (y * w + x) * 3
      out.push(x, y, px[o], px[o + 1], px[o + 2])
    }
  }
  return out
}

/** How different the finger's end is from what lies `dx`, `dy` further in the new picture (0 = the same .. WORST). */
function difference(end, { px, w, h }, dx, dy) {
  let sum = 0
  for (let i = 0; i < end.length; i += 5) {
    const x = end[i] + dx
    const y = end[i + 1] + dy
    if (x < 0 || y < 0 || x >= w || y >= h) {
      sum += WORST * 0.6
      continue
    }
    const o = (y * w + x) * 3
    sum += Math.min(WORST, Math.abs(px[o] - end[i + 2]) + Math.abs(px[o + 1] - end[i + 3]) + Math.abs(px[o + 2] - end[i + 4]))
  }
  return sum / (end.length / 5)
}

/**
 * @param {ReturnType<typeof smallCopy>} before the last picture
 * @param {ReturnType<typeof smallCopy>} now this picture, same size
 * @param {{cx, cy, ux, uy, len, wid}[]} nails where they were in the last picture, frame px
 * @param {number} reach how far to look, as a share of the long side
 * @returns {([number, number]|null)[]} the way each of them went in frame px; null = not found again
 */
export function whereTo(before, now, nails, reach = 0.3) {
  const r = Math.round((reach * Math.max(now.w, now.h)) / STEP)
  const n = 2 * r + 1
  const far = (dx, dy) => (NEAR * Math.hypot(dx, dy)) / Math.max(now.w, now.h)
  const ends = nails.map((nail) => fingerEnd(before, nail))
  const maps = ends.map((end) => {
    const map = new Float32Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) map[j * n + i] = end.length ? difference(end, now, (i - r) * STEP, (j - r) * STEP) : WORST
    return map
  })
  // a hand also turns a little: the others may lie one place further
  const soft = maps.map((map) =>
    map.map((_, at) => {
      const [i, j] = [at % n, Math.floor(at / n)]
      let low = WORST
      for (let y = Math.max(0, j - 1); y <= Math.min(n - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(n - 1, i + 1); x++) low = Math.min(low, map[y * n + x])
      return low
    }),
  )
  return maps.map((map, one) => {
    if (ends[one].length < 60) return null
    let best = Infinity
    let at = 0
    let usual = 0
    for (let v = 0; v < map.length; v++) {
      let help = 0
      for (let o = 0; o < soft.length; o++) if (o !== one) help += soft[o][v]
      const all = map[v] + (soft.length > 1 ? (HELP * help) / (soft.length - 1) : 0) + far(((v % n) - r) * STEP, (Math.floor(v / n) - r) * STEP)
      usual += map[v]
      if (all < best) [best, at] = [all, v]
    }
    const [x0, y0] = [((at % n) - r) * STEP, (Math.floor(at / n) - r) * STEP]
    let low = Infinity
    let to = [x0, y0]
    for (let y = y0 - STEP; y <= y0 + STEP; y++) {
      for (let x = x0 - STEP; x <= x0 + STEP; x++) {
        const d = difference(ends[one], now, x, y)
        if (d + far(x, y) < low) [low, to] = [d + far(x, y), [x, y]]
      }
    }
    return difference(ends[one], now, ...to) < (1 - SURE) * (usual / map.length) ? to.map((v) => v / now.k) : null
  })
}
