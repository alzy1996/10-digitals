// Where a finger went between two pictures of a slow phone.
import { describe, expect, it } from 'vitest'
import { smallCopy, whereTo } from '../../src/ai/nails/tracking/motion.js'

const W = 320
const H = 240
const SKIN = [205, 150, 125]
const NAIL = [170, 40, 70]
const nails = [
  { cx: 120, cy: 90, ux: 0, uy: -1, len: 26, wid: 20 },
  { cx: 165, cy: 80, ux: 0, uy: -1, len: 26, wid: 20 },
  { cx: 210, cy: 95, ux: 0, uy: -1, len: 26, wid: 20 },
]

/** A table with a pattern and fingers that come up from below, each with a nail; `go(i)` = how far finger i has moved. */
function picture(go = () => [0, 0], { fingers = nails, table = (x, y) => [90 + ((x * 7 + y * 3) % 60), 95 + ((x * 5) % 40), 110 + ((y * 11) % 50)] } = {}) {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      let c = table(x, y)
      fingers.forEach((n, i) => {
        const [dx, dy] = go(i)
        const a = Math.abs(x + 0.5 - n.cx - dx)
        const b = y + 0.5 - n.cy - dy
        if (a < 17 && (b > 0 || Math.hypot(a, b) < 17)) c = SKIN
        if (Math.hypot(a / 10, b / 13) < 1) c = NAIL
      })
      data.set([...c, 255], (y * W + x) * 4)
    }
  }
  return { data, width: W, height: H }
}
const small = (img, k = 1) => smallCopy(img, k)

describe('where did the finger go', () => {
  it('a small copy keeps places and colours', () => {
    const s = small(picture(), 0.5) // the picture itself is a copy at half size of the camera's
    expect([s.w, s.h, s.k]).toEqual([160, 120, 0.25])
    const o = (45 * s.w + 60) * 3 // the middle of the first nail
    expect([...s.px.slice(o, o + 3)]).toEqual(NAIL)
  })
  it('finds the hand again after a jump much wider than a nail', () => {
    for (const [dx, dy] of [[0, 0], [30, 0], [-44, 16], [24, 60], [-60, -40]]) {
      const ways = whereTo(small(picture()), small(picture(() => [dx, dy])), nails)
      for (const way of ways) {
        expect(Math.abs(way[0] - dx)).toBeLessThanOrEqual(3)
        expect(Math.abs(way[1] - dy)).toBeLessThanOrEqual(3)
      }
    }
  })
  it('answers in the pixels of the camera picture', () => {
    const camera = nails.map((n) => ({ ...n, cx: n.cx * 3, cy: n.cy * 3, len: n.len * 3, wid: n.wid * 3 }))
    const [way] = whereTo(small(picture(), 1 / 3), small(picture(() => [20, 10]), 1 / 3), camera)
    expect(Math.abs(way[0] - 60)).toBeLessThanOrEqual(9)
    expect(Math.abs(way[1] - 30)).toBeLessThanOrEqual(9)
  })
  it('the nails of one hand look alike: they still go the same way, not to their neighbour', () => {
    const ways = whereTo(small(picture()), small(picture(() => [45, -10])), nails) // now the first is where the second was
    for (const way of ways) expect(Math.abs(way[0] - 45)).toBeLessThanOrEqual(3)
  })
  it('a hand that is gone is not found anywhere', () => {
    expect(whereTo(small(picture()), small(picture(undefined, { fingers: [] })), nails)).toEqual([null, null, null])
  })
  it('a nail outside the picture has no way', () => {
    const [way] = whereTo(small(picture()), small(picture()), [{ ...nails[0], cx: -200 }])
    expect(way).toBeNull()
  })
})
