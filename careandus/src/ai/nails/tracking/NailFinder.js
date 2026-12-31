// Finds the real nails in one picture and follows them from frame to frame.
// Hand landmarks only say where to look; the outline, the size and the exact place always come from the
// nail network reading the very frame that is about to be drawn. Nothing here filters positions over time,
// so the polish can never trail behind the hand.
import { FINGER_KEYS, dorsalScore, handKeys } from '../nailGeometry.js'
import { rgb8ToLab, lin8, deltaE2000, median } from '../lib/color.js'
import { segmentStrip } from './nailNet.js'
import { TILE, SLOTS, STRIP_W, makeTile, toTile, fromTile, tileTransform, fingerBones, fingerTile, boneMemo, followTile, scanTiles, besideTiles, aroundTiles, Seen, rulerOf, nailSized, nailSizedAway, nearestTip, whereJewelleryIs, insideHand } from './nailTiles.js'
import { WAY, findBlobs, pickBlob, splitBlob, inBlob, twoNails, surest, isolate, measure, nailLike, wayToTip } from './nailShape.js'
import { nailInFrame, wayInFrame, wayInTile, turnRound, nailBasis, nailFacing, mixBasis, nailLight, evenLight, carryMap, carryMask, warpMask } from './nailPose.js'
import { refineEdge } from './edgeRefine.js'
import { smallCopy, whereTo } from './motion.js'
import { smoothOutline } from './outline.js'
import { whiteTip, longerNail } from './whiteTip.js'

const N = TILE * TILE
const ROWS = 2 // live atlas: two strips = ten nails
const LOOKS = 15 // live: tiles per frame at most
const FADE_IN = 80 // ms
const FADE_OUT = 130
const KEEP = 1500 // ms a finger remembers where its nail was
const RECENT = 200 // ms: a nail seen so short a time ago is still being followed, ...
const FAR = 70 // ms from one picture to the next: from here on a hand can get further than a look reaches
const PICTURES = 2 // ... and so is one seen in the last two pictures: a slow phone needs longer than that for a single one
const QUIET = 24 // so many strips look at the whole picture about twice
export const FINE = 192 // mask resolution in photo mode
// How sure the network must be (mean over the outline). Real nails score 0.85 to 0.95, a painted fingertip 0.69.
const SURE_SEEN = 0.5 // a find of the search at all
const SURE_NEW = 0.5 // live: a new nail on a finger of a found hand (a followed one may be weaker for a moment)
const SURE_LOOSE = 0.65 // live: a new nail that belongs to no finger of a found hand
const SURE_FIRST = 0.68 // live: the same, while fewer than two nails are followed: nothing else speaks for it yet
const SURE_SMALL = 0.74 // live: the same, much smaller than the other nails (a little finger, or a lamp)
// live, for a new nail in a doubtful place (see doubtful()):
const SURE_BESIDE = 0.66 // on no fingertip, although a hand is in the picture
const SURE_TURNED = 0.8 // on a finger that shows its soft side
const SURE_CLEAR = 0.8 // it has the colour of the table, or a face may be there
const SURE_WORN = 0.9 // rings, watches or bracelets are worn there
const SURE_STILL = 0.7 // a nail that was followed already
const BESIDE = 0.35 // cm from the end of a finger
const SIDEWAYS = 0.35 // nailFacing(): from here on the nail can be seen (measured: real nails 0.4 to 1)
const FACE = 0.75 // so sure must the face detector be to rule a nail out (see faceGuard.js)
const FACE_AGE = 10 // frames until the faces are looked for again
const LIKE_TABLE = 0.08 // so much of the surroundings has the colour of the nail (see ColourProbe.through)
const MOST = 12 // photo: more nails than two hands have, a little finger may be found twice
const AT_ONCE = 15 // photo: so many finds of one search get a closer look, the best ones
const SURE_HAND = 0.55 // photo: on a finger of a found hand
const SURE_FREE = 0.7 // photo: found without a hand, beside a clear nail (see inCompany())
const SURE_ACROSS = 0.85 // photo: the same, found by the search for fingers that lie across
const SURE_LEAD = 0.85 // photo: a clear nail. It counts alone, and says where and in which size to look for the next ones
// photo, where rings, watches and bracelets are worn and on no found finger: so clearly must a find show the way to its tip
// (measured: 15 of 16 real nails do, 1 of 10 stones)
const SURE_STONE = 0.75
const SURE_GEM = 0.94 // ... unless it is surer than any stone was
// photo, the closer look: so much of its tile the nail fills. From very close the outline is the most exact; a blurred or
// half hidden nail is known only from a little further away, with its finger around it
const CLOSE = [
  [0.5, 0.46],
  [0.34, 0.3],
]
const SURE_TIP = 0.35 // from here on the network knows which end of the nail is the tip
// live, on no fingertip of a found hand: lamps, stones, buttons and watches are round, the network sees no clear way to
// a tip. Such a find is followed but not painted until its way is clear (mean of two looks or more). Measured: a real
// nail that is unclear at first is clear on the second look, a ring stone hardly ever.
const SURE_WAY = 0.6
const LOOKS_FOR_WAY = 3 // so many more looks it gets for that (67 of 68 real nails need at most two)
const PROOF = 150 // ms: so long it must be followed before it is painted, unless it is as sure as SURE_WORN. A ring fools the network for a moment only
const FREE_FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb']

const ACROSS = { ux: 1, uy: 0 } // fingers that come into the picture from the left or the right
const PLACES = Array.from({ length: 25 }, (_, i) => [((i % 5) + 0.5) * 0.2 * TILE, (Math.floor(i / 5) + 0.5) * 0.2 * TILE]) // spread over a tile

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

/** A place on a nail: a across (-0.5 .. 0.5), b along (-0.5 cuticle .. 0.5 tip) -> frame px. */
const onNail = (n, a, b) => [n.cx - n.uy * a * n.wid + n.ux * b * n.len, n.cy + n.ux * a * n.wid + n.uy * b * n.len]

function canvas(w, h, opts) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d', opts)]
}

/** A small copy of the picture for reading colours. */
export class ColourProbe {
  constructor() {
    ;[this.c, this.g] = canvas(8, 8, { willReadFrequently: true })
    this.k = 0
  }

  load(source, W, H, side = 320, frame = 0) {
    this.frame = frame
    const k = Math.min(1, side / Math.max(W, H))
    const w = Math.max(1, Math.round(W * k))
    const h = Math.max(1, Math.round(H * k))
    if (this.c.width !== w || this.c.height !== h) {
      this.c.width = w
      this.c.height = h
    }
    this.g.drawImage(source, 0, 0, w, h)
    this.img = this.g.getImageData(0, 0, w, h)
    this.k = k
  }

  rgb(x, y) {
    const { width, height, data } = this.img
    const xi = Math.floor(x * this.k)
    const yi = Math.floor(y * this.k)
    if (xi < 0 || yi < 0 || xi >= width || yi >= height) return null
    const o = (yi * width + xi) * 4
    return [data[o], data[o + 1], data[o + 2]]
  }

  lab(x, y) {
    const c = this.rgb(x, y)
    return c && rgb8ToLab(c[0], c[1], c[2])
  }

  /** The usual colour of these places; with `lit` only the brighter ones count (skin lies next to dark gaps). */
  median(points, lit = false) {
    let px = points.map(([x, y]) => this.rgb(x, y)).filter(Boolean)
    if (px.length < 3) return null
    if (lit) px = px.sort((a, b) => b[1] - a[1]).slice(0, Math.max(3, Math.ceil(px.length * 0.6)))
    const m = [0, 1, 2].map((i) => median(px.map((p) => p[i])))
    return { lab: rgb8ToLab(m[0], m[1], m[2]), y: 0.2126 * lin8(m[0]) + 0.7152 * lin8(m[1]) + 0.0722 * lin8(m[2]), n: px.length }
  }

  /** (x, y) => could this be skin? With `skins` (Lab, beside the nails that are known) only the skin of these hands counts. */
  skinNear(skins) {
    if (!skins.length) return (x, y) => skinLike(this.lab(x, y) || [0, 0, 0])
    return (x, y) => {
      const l = this.lab(x, y)
      return !!l && oneOf(skins, l)
    }
  }

  /**
   * How many of 16 places around a nail show the same skin. A nail lies on a finger; a lamp or a button does not.
   * Near a window one side of a finger is bright and the other dark: the skin beside the nails that are known (`skins`, Lab) counts as well.
   */
  skinAround(n, skins = []) {
    const ring = []
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const l = this.lab(...onNail(n, 0.68 * Math.cos(a), 0.68 * Math.sin(a)))
      if (l && skinLike(l)) ring.push(l)
    }
    if (ring.length < 5) return 0
    const lab = [0, 1, 2].map((i) => median(ring.map((l) => l[i])))
    return Math.max(ring.filter((l) => deltaE2000(l, lab) < 13).length, ring.filter((l) => oneOf(skins, l)).length)
  }

  /**
   * Between two fingers the table shows, with skin on both sides just like a nail. But then the same colour is found
   * again all around the hand. How much of the surroundings (0..1) looks like the inside of `n`? 0 for a bare nail.
   * `nails` = the other nails of the picture: they may well have the same colour.
   */
  through(n, nails = []) {
    const inside = this.median([[0, 0], [-0.18, -0.1], [0.18, -0.1], [-0.12, 0.14], [0.12, 0.14], [0, -0.22], [0, 0.26]].map(([a, b]) => onNail(n, a, b)))
    if (!inside) return 0
    const others = nails.filter((o) => Math.hypot(o.cx - n.cx, o.cy - n.cy) > 0.5 * n.wid)
    const size = Math.max(n.len, n.wid)
    const skin = []
    let same = 0
    let all = 0
    for (const r of [0.75, 1, 1.35, 1.8, 2.4, 3.2]) {
      for (let i = 0; i < 16; i++) {
        const a = ((i + ((r * 4) % 1)) / 16) * Math.PI * 2
        const x = n.cx + r * size * Math.cos(a)
        const y = n.cy + r * size * Math.sin(a)
        const l = this.lab(x, y)
        if (!l || others.some((o) => Math.hypot(o.cx - x, o.cy - y) < 0.7 * Math.max(o.len, o.wid))) continue
        if (skinLike(l)) skin.push(l)
        else {
          all++
          if (deltaE2000(l, inside.lab) < 9) same++
        }
      }
    }
    if (!same || skin.length < 6) return 0
    return deltaE2000(inside.lab, [0, 1, 2].map((i) => median(skin.map((l) => l[i])))) > 10 ? same / (all + 4) : 0
  }

  /** Brightness of the nail on the grid whiteEdge() and shineOf() use. */
  grid(n) {
    const v = []
    for (let i = 0; i < COLS * LINES; i++) {
      const c = this.rgb(...onNail(n, ((i % COLS) / (COLS - 1) - 0.5) * 0.7, lineAt(Math.floor(i / COLS)) - 0.5))
      v.push(c ? 0.2126 * lin8(c[0]) + 0.7152 * lin8(c[1]) + 0.0722 * lin8(c[2]) : 0)
    }
    return v
  }

  /** Is there a white edge at the tip (a French manicure, a grown nail)? Then the outline has to look for its end. */
  paleTip(n) {
    const pale = (a, b) => {
      const c = this.rgb(...onNail(n, a, b))
      return c ? Math.min(...c) : 0
    }
    const across = [-0.3, -0.15, 0, 0.15, 0.3]
    const ref = Math.max(median(across.flatMap((a) => [-0.3, -0.15, 0, 0.15].map((b) => pale(a, b)))), median([-0.65, 0.65].flatMap((a) => [-0.4, -0.2, 0].map((b) => pale(a, b)))))
    const top = across.map((a) => Math.max(...[0.38, 0.44, 0.5, 0.56, 0.62].map((b) => pale(a, b))))
    return top.filter((v) => v - ref > Math.max(14, 0.24 * (255 - ref))).length > 2
  }

  /** Nail plate and the skin around it (behind the cuticle and beside the nail). */
  read(n) {
    const at = (a, b) => onNail(n, a, b)
    const nail = this.median([at(0, 0), at(-0.18, -0.1), at(0.18, -0.1), at(-0.12, 0.12), at(0.12, 0.12), at(0, -0.22)])
    const skin = this.median([at(0, -0.78), at(-0.3, -0.76), at(0.3, -0.76), at(0, -1.0), at(-0.2, -1.05), at(0.2, -1.05), at(-0.68, -0.3), at(0.68, -0.3)], true)
    if (!nail || !skin) return null
    const v = this.grid(n)
    const white = whiteEdge(v)
    return { nail, skin, white, shine: shineOf(v, white) }
  }
}

// Brightness of a nail on a small grid: COLS across, LINES from the cuticle (first) to the free edge (last).
const COLS = 9
const LINES = 13
const lineAt = (y) => 0.1 + (0.84 * y) / (LINES - 1) // 0 cuticle .. 1 tip

/** Where a white free edge (a French tip, a grown nail) begins: 0 cuticle .. 1 tip, 1 = there is none. */
export function whiteEdge(v) {
  const line = Array.from({ length: LINES }, (_, y) => median(v.slice(y * COLS + 1, y * COLS + COLS - 1)))
  const plate = median(line.slice(2, 7))
  const white = (y) => line[y] > 1.2 * plate
  let y = LINES - 1
  while (y > LINES - 4 && !white(y)) y-- // the last lines may already lie on the finger behind a round tip
  const last = y
  while (y > 5 && white(y)) y--
  return last - y > 1 ? lineAt(y + 0.5) : 1
}

/** How clearly a nail shows reflections (0..1): bright spots with darker nail on both sides. */
export function shineOf(v, white = 1) {
  const mid = Math.max(median([...v]), 0.004)
  let spots = 0
  let seen = 0
  for (let y = 0; y < LINES && lineAt(y) < white - 0.08; y++) {
    for (let x = 2; x < COLS - 2; x++) {
      const i = y * COLS + x
      const across = Math.max(v[i - 2], v[i + 2])
      const along = y > 1 && y < LINES - 2 ? Math.max(v[i - 2 * COLS], v[i + 2 * COLS]) : Infinity
      seen++
      if (v[i] - Math.min(across, along) > 0.22 * mid) spots++
    }
  }
  return seen ? clamp((spots / seen - 0.015) / 0.05, 0, 1) : 0
}

/** Is this colour one of these skins, in more or in less light? */
const oneOf = (skins, [L, a, b]) => skins.some((s) => Math.abs(L - s[0]) < 35 && Math.hypot(a - s[1], b - s[2]) < 5 + 0.4 * Math.hypot(s[1], s[2]))

/** Could this colour be human skin? Wide on purpose: every skin tone, warm and cold light. */
function skinLike([L, a, b]) {
  const c = Math.hypot(a, b)
  const h = (Math.atan2(b, a) * 180) / Math.PI
  return L > 8 && L < 97 && c > 4 && c < 62 && h > 5 && h < 100
}

export class NailFinder {
  constructor() {
    ;[this.strip, this.g] = canvas(STRIP_W, TILE, { alpha: false })
    this.g.imageSmoothingEnabled = true
    this.g.imageSmoothingQuality = 'high'
    this.atlas = new Uint8Array(ROWS * SLOTS * N)
    this.p = new Float32Array(N)
    this.iso = new Float32Array(N)
    this.probe = new ColourProbe()
    this.faces = null // finds the faces in a canvas (see faceGuard.js), as soon as it is loaded
    this.reset()
  }

  reset() {
    this.tracks = new Map()
    this.handIds = []
    this.frameNo = 0
    this.lastT = 0
    this.small = null // small copy of the last picture, on slow phones
    if (this.probe) this.probe.frame = 0 // what it holds is from before
    this.free = 0
    this.scanAt = 0
    this.seen = new Seen()
    this.rest = 0 // frames since the last search
    this.quiet = 0 // searches in a row without anything new
    this.known = 0 // nails followed at the last search
    this.rulers = [] // the hands that were found last, to tell how big a nail can be
    this.face = null // where faces were seen last
  }

  /** New customer: forget the last person's hands. */
  forget() {
    this.reset()
  }

  // ------------------------------------------------------------ the network
  /**
   * Cut the jobs' tiles from `levels` ([{ source, k, w, h }], big to small), run the network, call each(job, p).
   * With `tips` every job also collects the way to the tip (job.way, see wayToTip).
   */
  look(net, levels, jobs, each, { mirror = false, tips = true } = {}) {
    const g = this.g
    for (let a = 0; a < jobs.length; a += SLOTS) {
      const part = jobs.slice(a, a + SLOTS)
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.fillStyle = '#727272'
      g.fillRect(0, 0, STRIP_W, TILE)
      part.forEach((job, s) => {
        const t = job.tile
        let lv = levels[0]
        for (const l of levels) if (TILE / t.side <= l.k * 1.02) lv = l
        const m = tileTransform(t, s)
        g.save()
        g.beginPath()
        if (mirror) g.rect(STRIP_W - (s + 1) * TILE, 0, TILE, TILE)
        else g.rect(s * TILE, 0, TILE, TILE)
        g.clip()
        if (mirror) g.setTransform(-m[0] / lv.k, m[1] / lv.k, -m[2] / lv.k, m[3] / lv.k, STRIP_W - m[4], m[5])
        else g.setTransform(m[0] / lv.k, m[1] / lv.k, m[2] / lv.k, m[3] / lv.k, m[4], m[5])
        const r = t.side * 0.72 // half diagonal of the tile
        const x0 = clamp((t.cx - r) * lv.k, 0, lv.w)
        const y0 = clamp((t.cy - r) * lv.k, 0, lv.h)
        const x1 = clamp((t.cx + r) * lv.k, 0, lv.w)
        const y1 = clamp((t.cy + r) * lv.k, 0, lv.h)
        if (x1 - x0 > 1 && y1 - y0 > 1) g.drawImage(lv.source, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
        g.restore()
      })
      const all = segmentStrip(net, this.strip, tips)
      if (!all) continue
      for (const [s, job] of part.entries()) if (job.pale) job.pixels = g.getImageData(s * TILE, 0, TILE, TILE).data
      part.forEach((job, s) => {
        for (let y = 0; y < TILE; y++) {
          if (mirror) for (let x = 0; x < TILE; x++) this.p[y * TILE + x] = all.nail[y * STRIP_W + STRIP_W - 1 - (s * TILE + x)]
          else this.p.set(all.nail.subarray(y * STRIP_W + s * TILE, y * STRIP_W + (s + 1) * TILE), y * TILE)
        }
        if (all.right) {
          job.way ||= new Float32Array(2 * WAY * WAY)
          job.looks = (job.looks || 0) + 1
          for (let i = 0; i < WAY * WAY; i++) {
            const x = s * TILE + (i % WAY) * 4 + 2
            const o = (((i / WAY) | 0) * 4 + 2) * STRIP_W + (mirror ? STRIP_W - 1 - x : x)
            job.way[2 * i] += (all.right[o] * 2 - 1) * (mirror ? -1 : 1)
            job.way[2 * i + 1] += all.down[o] * 2 - 1
          }
        }
        each(job, this.p)
      })
    }
  }

  /**
   * The nail this job was looking for, or null. job.others = [x, y] of nails known to be next to it (frame px),
   * job.most = the widest it can be (frame px): both help to cut nails apart that touch. job.still = photo: the
   * nail may be turned to its tip at once (live, follow() does that when several frames agree). job.bone = null: no
   * finger bone says how the nail lies, so the network's way to the tip does (job.tip = what earlier frames said).
   */
  pick(job, p, ex = TILE / 2, ey = TILE / 2, reach) {
    const blob = pickBlob(findBlobs(p), ex, ey, reach)
    if (!blob) return null
    const others = (job.others || []).map(([x, y]) => toTile(job.tile, x, y)).filter(([x, y]) => Math.hypot(x - ex, y - ey) > 8 && inBlob(blob.id, x, y) && twoNails(p, blob.id, [ex, ey], [x, y]))
    if (others.length) splitBlob(p, blob.id, [[ex, ey], ...others])
    isolate(p, blob.id, this.iso)
    let m = measure(this.iso)
    if (m && job.most && !others.length && m.wid * job.tile.side > job.most * TILE) {
      const parts = surest(p, blob.id).map((v) => [v.x, v.y])
      if (parts.length > 1) {
        const far = ([x, y]) => Math.hypot(x - ex, y - ey)
        splitBlob(p, blob.id, parts.sort((a, b) => far(a) - far(b)))
        isolate(p, blob.id, this.iso)
        m = measure(this.iso)
      }
    }
    if (!nailLike(m)) return null
    const tip = job.way && wayToTip(this.iso, job.way, job.looks)
    const way = tip || (job.tip && wayInTile(job.tile, ...job.tip))
    const sure = way ? Math.hypot(...way) : 0
    if (sure > SURE_TIP && (job.bone === null || (job.still && -way[1] < 0.5 * sure))) {
      m = measure(this.iso, way) // photo: the tile was cut the wrong way round
      if (!nailLike(m)) return null
    }
    const nail = { ...nailInFrame(job.tile, m, { key: job.key, finger: job.finger }), shape: m, cut: blob.border }
    if (tip) nail.tip = wayInFrame(job.tile, ...tip)
    if (job.sum) {
      nail.raw = this.iso.slice() // photo: the outline is drawn later, on the fine mask
      return nail
    }
    const white = job.pixels && whiteTip(job.pixels, this.iso, TILE, m)
    if (!white) return { ...nail, mask: smoothOutline(this.iso, TILE, m).slice() }
    return { ...longerNail(nail, { ...white, gain: (white.gain * job.tile.side) / TILE }), mask: smoothOutline(white.mask, TILE, longerNail(m, white)).slice() }
  }

  // ------------------------------------------------------------ live
  /** Same hand = same id, whatever left/right label the tracker gives it this frame. */
  idsFor(hands, W, H) {
    const at = hands.map((h) => [((h.landmarks[0].x + h.landmarks[9].x) / 2) * W, ((h.landmarks[0].y + h.landmarks[9].y) / 2) * H])
    const old = this.handIds.slice()
    const ids = at.map((p) => {
      let best = -1
      let d = 0.35 * Math.max(W, H)
      old.forEach((o, i) => {
        const q = o ? Math.hypot(o.x - p[0], o.y - p[1]) : Infinity
        if (q < d) (d = q), (best = i)
      })
      if (best < 0) return null
      const id = old[best].id
      old[best] = null
      return id
    })
    const used = new Set(ids.filter(Boolean))
    this.handIds = at.map((p, i) => {
      let id = ids[i]
      if (!id) {
        id = used.has('h0') ? 'h1' : 'h0'
        used.add(id)
      }
      return { id, x: p[0], y: p[1] }
    })
    return this.handIds.map((h) => h.id)
  }

  /**
   * One live frame. `hands` = the landmarks of this very frame, or null when the hand detector had a break
   * (then the nails are followed from where they were). Returns the nails to draw; this.atlas holds their masks.
   */
  live(net, source, W, H, t, hands) {
    this.slow = t - this.lastT >= FAR
    const dt = clamp(t - this.lastT, 1, 200)
    this.lastT = t
    this.frameNo++
    const level = [{ source, k: 1, w: W, h: H }]
    const last = [...this.tracks.values()].filter((tr) => tr.nail && !tr.gone && this.recent(tr, t))
    this.moved(source, W, H, last)
    if (hands) this.rulers = hands.map((h) => rulerOf(h, W, H)).filter(Boolean)
    const jobs = this.plan(hands, W, H, last)
    this.scanFrame(net, level, W, H, jobs, last)

    for (const job of jobs) job.others = last.filter((tr) => tr !== job.was).map((tr) => [tr.nail.cx, tr.nail.cy])
    let found = []
    // the way to the tip changes slowly: reading it now and then is enough
    const tips = this.frameNo % 5 === 1 || jobs.some((j) => !j.was?.tip || !j.was.clear)
    this.look(
      net,
      level,
      jobs,
      (job, p) => {
        const nail = this.pick(job, p)
        const was = job.was?.nail
        if (!nail || nail.len < 7 || nail.wid < 5 || !nailSized(nail, this.rulers)) return
        if (was && nail.len * nail.wid < 0.35 * was.len * was.wid) return // only a splinter of it is left
        found.push({ job, nail })
      },
      { tips },
    )
    found = dropDoubles(found, ({ job, nail }) => (job.was ? 0 : 0.2) + (job.bone ? 0 : 0.1) + Math.hypot(nail.cx - job.tile.cx, nail.cy - job.tile.cy) / job.tile.side)
    claim(found, last)
    found = found.filter((f) => {
      if (!this.doubtful(f, source, W, H)) return true
      if (f.tr) Object.assign(f.tr, { gone: true, memo: null }) // fades out and is not looked for again
      return false
    })
    const seen = new Set(found.map((f) => f.tr).filter(Boolean))
    // two that were followed turn out to be the same nail: only one of them goes on
    for (const tr of last) if (!seen.has(tr) && found.some((f) => within(tr.nail, f.nail))) this.tracks.delete(tr.key)
    for (const f of found) seen.add(this.follow(f, seen, t, dt, last.length))
    const bones = new Map(jobs.map((j) => [j.key, j.bone]))
    const moved = [...this.tracks.values()].filter((tr) => seen.has(tr) && tr.nail && tr.before)
    const drift = moved.length ? [median(moved.map((tr) => tr.nail.cx - tr.before.cx)), median(moved.map((tr) => tr.nail.cy - tr.before.cy))] : null
    for (const tr of this.tracks.values()) {
      if (seen.has(tr)) continue
      this.lose(tr, bones.get(tr.key), dt, drift)
      if (t - tr.seen > KEEP) this.tracks.delete(tr.key)
    }
    const shown = [...this.tracks.values()].filter((tr) => tr.nail && tr.alpha > 0.01).slice(0, ROWS * SLOTS)
    if (shown.length && (this.frameNo % 8 === 1 || shown.some((tr) => !tr.light))) this.colours(source, W, H, shown)
    return shown.map((tr, slot) => {
      this.put(slot, tr.mask)
      return { ...tr.nail, key: tr.key, finger: tr.finger, slot, alpha: tr.alpha, basis: tr.basis, light: tr.light || 1, shine: tr.shine || 0, white: tr.white ?? 1, skinLab: tr.skinLab }
    })
  }

  /**
   * Is this no nail but something else: the table between two fingers, an eye, a ring, a lamp, the soft side of a
   * fingertip? Then the network must be very sure of it. Asked when a nail is new, in its first frames again, and later now and then.
   */
  doubtful(f, source, W, H) {
    const { nail, tr } = f
    if (tr && (tr.checks = (tr.checks || 0) + 1) > 4 && tr.clear && this.frameNo % 6) return false
    const tip = nearestTip(nail, this.rulers)
    const onTip = (f.onTip = tip?.off < BESIDE)
    if (onTip && nail.conf < (tr ? SURE_STILL : SURE_TURNED)) {
      const facing = nailFacing(tip.hand, tip.finger, tip.ux, tip.uy)
      if (facing !== null && facing < SIDEWAYS) return true
    }
    const nails = [...this.tracks.values()].filter((o) => o.nail && o !== tr && o.clear).map((o) => o.nail)
    if (!tip && !nailSizedAway(nail, this.rulers, nails)) return true
    if (!onTip) {
      if (tr && !tr.pointed && tr.checks > LOOKS_FOR_WAY) return true
      if (!tr && this.rulers.length && nail.conf < SURE_BESIDE) return true
      if (!tr && this.rulers.length > 1 && !tip) return true // both hands are known, and this is far from them
      if ((!tr || tr.key.startsWith('free')) && nail.conf < SURE_WORN && whereJewelleryIs(nail, this.rulers)) return true
    }
    if (this.probe.frame !== this.frameNo) this.probe.load(source, W, H, 320, this.frameNo)
    if (!onTip) {
      const face = this.onFace(nail)
      if (face >= FACE || (face && nail.conf < SURE_CLEAR)) return true
    }
    if (this.probe.through(nail, nails) < LIKE_TABLE) return false
    return nail.conf < (tr ? SURE_STILL : SURE_CLEAR) || (!onTip && insideHand(nail, this.rulers))
  }

  /** How sure is it that a face is where this nail lies (0..1)? Uses the small picture of this.probe; faces are looked for again after a while. */
  onFace(nail) {
    if (!this.faces) return 0
    if (!this.face || this.frameNo - this.face.at > FACE_AGE) this.face = { at: this.frameNo, k: this.probe.k, boxes: this.faces(this.probe.c) }
    const x = nail.cx * this.face.k
    const y = nail.cy * this.face.k
    return Math.max(0, ...this.face.boxes.filter((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1).map((b) => b.sure))
  }

  /**
   * Where to look in this frame. Every nail that was followed is looked for where it was; the fingers of a found hand
   * say where else to look: where the hand has moved to, and where no nail is known yet. (Finger landmarks jump now
   * and then, on curled fingers and crossed hands, so they never decide alone.)
   */
  plan(hands, W, H, last) {
    const jobs = []
    if (hands?.length) {
      const ids = this.idsFor(hands, W, H)
      hands.slice(0, ROWS).forEach((hand, i) => {
        const bones = fingerBones(hand, W, H)
        for (const finger of FINGER_KEYS) {
          const key = `${ids[i]}:${finger}`
          const bone = bones[finger]
          const tile = fingerTile(bone, finger, this.tracks.get(key)?.memo)
          const out = tile.side * 0.3
          if (tile.cx < -out || tile.cy < -out || tile.cx > W + out || tile.cy > H + out) continue
          jobs.push({ key, finger, bone, hand, tile, most: bone.len })
        }
      })
    }
    for (const tr of last) {
      const tile = followTile(tr.nail, tr.before, tr.went)
      tr.at = [tile.cx, tile.cy]
      const far = (j) => Math.hypot(j.tile.cx - tile.cx, j.tile.cy - tile.cy)
      const size = Math.sqrt(tr.nail.len * tr.nail.wid)
      let job = jobs.filter((j) => j.bone && !j.was && far(j) < 0.5 * size).sort((a, b) => far(a) - far(b))[0]
      if (!job) jobs.push((job = { key: tr.key, finger: tr.finger, bone: null, tile }))
      else if (job.key !== tr.key || !tr.memo) job.tile = tile
      job.was = tr
      job.tip = tr.tip
      job.pale = tr.pale
      if (job.most) job.most = Math.max(job.most, 1.3 * tr.nail.wid)
    }
    // too much for one frame: look where the nails were, the rest gets its turn when the hand is calmer
    return jobs.length <= LOOKS ? jobs : [...jobs.filter((j) => j.was), ...jobs.filter((j) => !j.was)].slice(0, LOOKS)
  }

  /** When pictures come slowly: where did the nails go since the last one? Fast ones need no help. */
  moved(source, W, H, last) {
    for (const tr of last) tr.went = null
    if (!this.slow) return
    this.probe.load(source, W, H, 320, this.frameNo)
    const now = smallCopy(this.probe.img, this.probe.k)
    const before = this.small
    this.small = Object.assign(now, { frame: this.frameNo })
    // only a nail that was seen in the last picture shows what to look for; one that was missed there goes with the others
    const seen = last.filter((tr) => tr.picture === this.frameNo - 1)
    if (before?.frame !== this.frameNo - 1 || before.w !== now.w || before.h !== now.h || !seen.length) return
    whereTo(before, now, seen.map((tr) => tr.nail)).forEach((way, i) => (seen[i].went = way))
    const ways = seen.map((tr) => tr.went).filter(Boolean)
    if (ways.length) for (const tr of last) tr.went ||= [0, 1].map((i) => median(ways.map((way) => way[i])))
  }

  /** Is this nail still being followed? */
  recent(tr, t) {
    return t - tr.seen < RECENT || this.frameNo - tr.picture <= PICTURES
  }

  /** The nail goes on as the one it was (f.tr), or starts as a new one. Returns its track, or undefined if it is not sure enough. */
  follow(f, taken, t, dt, known) {
    const { job } = f
    let { nail, tr } = f
    if (!tr) {
      if (nail.conf < (job.bone ? SURE_NEW : job.small ? SURE_SMALL : known > 1 ? SURE_LOOSE : SURE_FIRST)) return undefined
      const old = this.tracks.get(job.key)
      if (old && !old.nail && !taken.has(old)) tr = Object.assign(old, { gone: false, checks: 0, born: t })
      else {
        if (old) this.rename(old, `free${this.free++}:${old.finger}`)
        tr = { key: job.key, finger: job.finger, alpha: 0, seen: t, born: t, memo: null }
        this.tracks.set(tr.key, tr)
      }
    } else if (job.bone && tr.key !== job.key) {
      // a finger points at a nail that goes by another name: it gets the finger's name, but not for a single frame's sake
      const old = this.tracks.get(job.key)
      tr.wrong = (tr.wrong || 0) + 1
      if (!old?.nail || tr.wrong > 5) {
        const name = tr.key
        if (old) this.rename(old, `free${this.free++}:${old.finger}`)
        this.rename(tr, job.key)
        if (old?.nail) this.rename(old, name)
        tr.wrong = 0
      }
    } else tr.wrong = 0
    const again = tr.tip && nail.tip
    if (nail.tip) tr.tip = again ? tr.tip.map((v, i) => v + (nail.tip[i] - v) * 0.4) : nail.tip
    if (tr.tip && nail.ux * tr.tip[0] + nail.uy * tr.tip[1] < -SURE_TIP) nail = turnRound(nail)
    tr.pointed ||= f.onTip || !tr.tip || (!!again && Math.hypot(...tr.tip) > SURE_WAY)
    tr.clear ||= tr.pointed && (f.onTip || nail.conf >= SURE_WORN || t - tr.born >= PROOF)
    let was = tr.nail
    if (was && was.ux * nail.ux + was.uy * nail.uy < -0.5) {
      was = turnRound(was)
      tr.basis = null
    }
    if (was && this.recent(tr, t)) {
      const size = Math.max(nail.len, nail.wid)
      const move = Math.hypot(nail.cx - was.cx, nail.cy - was.cy) / size
      const turn = Math.abs(nail.ux * was.uy - nail.uy * was.ux)
      const calm = move < 0.03 && turn < 0.05
      // the outline is averaged where it belongs on the nail (or in the picture, when the hand rests)
      carryMask(nail.mask, tr.mask, carryMap(nail.tile, nail, was.tile, was, calm), calm ? 0.35 : 0.6)
      const ease = (a, b) => a + (b - a) * clamp(0.3 + 7 * Math.abs(Math.log(b / a)), 0.3, 1)
      nail.len = ease(was.len, nail.len)
      nail.wid = ease(was.wid, nail.wid)
      const k = calm ? 0.4 : 0.75
      nail.left = nail.left.map((v, i) => was.left[i] + (v - was.left[i]) * k)
      nail.right = nail.right.map((v, i) => was.right[i] + (v - was.right[i]) * k)
      tr.alpha = Math.min(1, tr.alpha + dt / FADE_IN)
    } else if (!was) tr.alpha = 0 // a nail must be seen twice before it is painted
    else tr.alpha = Math.min(tr.alpha, 0.4)
    if (!tr.clear) tr.alpha = 0
    tr.before = was
    tr.mask = nail.mask
    nail.mask = null
    tr.nail = nail
    tr.seen = t
    tr.picture = this.frameNo
    if (job.bone && job.key !== tr.key) tr.basis = mixBasis(tr.basis, nailBasis(null, tr.finger, nail.ux, nail.uy), tr.basis ? 0.1 : 1)
    else if (job.bone) {
      tr.memo = boneMemo(job.bone, nail, tr.memo)
      if (nail.cut > 5 && tr.memo) tr.memo = { ...tr.memo, size: tr.memo.size * 1.2 } // cut off by the tile: look wider
      tr.way = nail.ux * job.bone.ux + nail.uy * job.bone.uy < 0 ? -1 : 1
      tr.basis = mixBasis(tr.basis, nailBasis(tr.way > 0 ? job.hand : null, job.finger, nail.ux, nail.uy), 0.4)
    } else tr.basis = mixBasis(tr.basis, nailBasis(null, job.finger, nail.ux, nail.uy), tr.basis ? 0.1 : 1)
    return tr
  }

  rename(tr, key) {
    if (this.tracks.get(tr.key) === tr) this.tracks.delete(tr.key)
    tr.key = key
    tr.finger = key.split(':')[1]
    tr.memo = null
    this.tracks.set(key, tr)
  }

  /** Not found in this frame: carry it with the other nails (or with its finger) for a moment, then let it go. */
  lose(tr, bone, dt, drift) {
    if (!tr.nail) return
    tr.alpha -= dt / FADE_OUT
    if (tr.alpha <= 0) {
      tr.alpha = 0
      // no longer painted, but on a slow phone still looked for: found again, it goes on at once
      if (this.frameNo - tr.picture > PICTURES) {
        tr.nail = null
        return
      }
    }
    if (!bone || !tr.memo || drift) {
      const [dx, dy] = drift || [0, 0]
      const { tile, cx, cy } = tr.nail
      tr.nail = { ...tr.nail, cx: cx + dx, cy: cy + dy, tile: { ...tile, cx: tile.cx + dx, cy: tile.cy + dy } }
      return
    }
    const x = bone.x + (bone.ux * tr.memo.along - bone.uy * tr.memo.across) * bone.len
    const y = bone.y + (bone.uy * tr.memo.along + bone.ux * tr.memo.across) * bone.len
    const n = tr.nail
    // same move for the nail and for its mask tile
    const ux = bone.ux * tr.way
    const uy = bone.uy * tr.way
    const c = ux * n.ux + uy * n.uy
    const s = n.ux * uy - n.uy * ux
    const rot = (vx, vy) => [vx * c - vy * s, vx * s + vy * c]
    const [ox, oy] = rot(n.tile.cx - n.cx, n.tile.cy - n.cy)
    const [tx, ty] = rot(n.tile.ux, n.tile.uy)
    tr.nail = { ...n, cx: x, cy: y, ux, uy, tile: { ...n.tile, cx: x + ox, cy: y + oy, ux: tx, uy: ty } }
  }

  put(slot, mask, atlas = this.atlas, size = TILE, cols = SLOTS) {
    const W = cols * size
    const x0 = (slot % cols) * size
    const y0 = Math.floor(slot / cols) * size
    for (let y = 0; y < size; y++) {
      let o = (y0 + y) * W + x0
      const s = y * size
      for (let x = 0; x < size; x++) atlas[o++] = mask[s + x] * 255
    }
  }

  colours(source, W, H, tracks) {
    if (this.probe.frame !== this.frameNo) this.probe.load(source, W, H, 320, this.frameNo)
    const read = tracks.map((tr) => [tr, this.lightOf(tr.nail)]).filter((v) => v[1])
    const even = evenLight(read.map((v) => v[1].light))
    read.forEach(([tr, c], i) => {
      tr.light = tr.light ? tr.light + (even[i] - tr.light) * 0.35 : even[i]
      for (const k of ['shine', 'white']) tr[k] = tr[k] == null ? c[k] : tr[k] + (c[k] - tr[k]) * 0.35
      if (c.skinLab) tr.skinLab = c.skinLab
      tr.pale = this.probe.paleTip(tr.nail)
    })
  }

  /** What the picture says about the light on a nail: { light, shine, white, nailLab, skinLab }, or null at the edge of the picture. */
  lightOf(nail) {
    const c = this.probe.read(nail)
    if (!c) return null
    const bare = deltaE2000(c.nail.lab, c.skin.lab) < 20
    return { light: nailLight(c.nail.y, c.skin.y, bare), shine: c.shine, white: c.white, nailLab: c.nail.lab, skinLab: skinLike(c.skin.lab) ? c.skin.lab : null }
  }

  // ------------------------------------------------------------ nails that belong to no found hand
  /**
   * The search goes on a little at a time (one strip of tiles), so the picture never stutters: beside the nails that
   * are followed already and over the whole frame, places with skin first. It looks in every frame while no hand is
   * found; once it has been everywhere without finding anything new it takes it easy.
   */
  scanFrame(net, level, W, H, jobs, last) {
    if (last.length !== this.known) this.quiet = 0
    this.known = last.length
    // without a found hand nothing else says where the other fingers are: then every frame looks a little further
    const pause = !jobs.length || (!this.rulers.length && this.quiet < QUIET) ? 1 : this.quiet < QUIET ? 2 : 8
    if (last.length >= ROWS * SLOTS || ++this.rest < pause) return
    this.rest = 0
    this.quiet++
    const near = (x, y, size) => jobs.find((j) => Math.hypot(j.tile.cx - x, j.tile.cy - y) < size)
    const nails = last.map((tr) => ({ ...tr.nail, cx: tr.at[0], cy: tr.at[1] })) // where they are now
    for (const n of nails) this.seen.mark(makeTile(n.cx, n.cy, 1.6 * Math.max(n.len, n.wid), n.ux, n.uy), W, H, this.frameNo)
    if (this.probe.frame !== this.frameNo) this.probe.load(level[0].source, W, H, 320, this.frameNo)
    const skins = last.map((tr, i) => tr.skinLab || this.lightOf(nails[i])?.skinLab).filter(Boolean)
    this.seen.value(this.probe.skinNear(skins), W, H)
    // a nail was just found: one extra look on both sides of it, even if the search has been there before
    const sides = []
    last.forEach((tr, i) => {
      if (tr.sides || sides.length + 2 > SLOTS) return
      tr.sides = true
      sides.push(...besideTiles(nails[i], W, H))
    })
    for (const tile of sides) this.seen.mark(tile, W, H, this.frameNo)
    // twice as much at once while nothing is known yet, and when pictures come slowly: else it takes seconds until every nail is found
    const many = !jobs.length || (this.slow && !this.rulers.length && this.quiet < QUIET) ? 2 * SLOTS : SLOTS
    // nails are known: tiles of that size, where the search has not been for longest; always one of any size as well
    const part = this.seen.pick([...nails.flatMap((n) => besideTiles(n, W, H)), ...sweep(nails, W, H)], many - 1, W, H, this.frameNo)
    const all = [3, 5, 2].flatMap((across) => scanTiles(W, H, across, null, 0.08))
    const hands = all.filter((t) => this.seen.worthOf(t, W, H) > 0.2)
    const any = hands.length ? hands : all
    while (part.length < many) part.push(any[this.scanAt++ % any.length])
    part.push(...sides)
    const sizes = jobs.map((j) => j.tile.side * 0.38)
    const usual = sizes.length ? median(sizes) : 0
    for (const nail of sameHands(oneEach(this.scan(net, level, part, skins)), sizes, 0.8)) {
      if (!nailSized(nail, this.rulers)) continue
      const job = near(nail.cx, nail.cy, nail.len * 0.6)
      if (job) {
        // known already, but perhaps only a part of it was followed (it came back from the edge of the picture)
        const old = job.was?.nail
        if (old && nail.conf > 0.8 && nail.len * nail.wid > 1.4 * old.len * old.wid && within(old, nail)) job.tile = followTile({ ...nail, finger: job.finger }, null)
      } else if (jobs.length < LOOKS) {
        const finger = FREE_FINGERS[this.free % FREE_FINGERS.length]
        const small = Math.sqrt(nail.len * nail.wid) < 0.65 * usual
        jobs.push({ key: `free${this.free++}:${finger}`, finger, bone: null, small, tip: nail.tip, tile: followTile({ ...nail, finger }, null) })
      }
    }
  }

  /** Everything in these tiles that could be a nail. Uses this.probe (already loaded) to tell fingers from other things; `skins` = skin of the hands that are known. */
  scan(net, levels, tiles, skins) {
    const out = []
    const jobs = tiles.map((tile) => ({ tile }))
    this.look(net, levels, jobs, (job, p) => {
      for (const b of findBlobs(p)) {
        if (b.area < 60 || b.border > 6) continue
        isolate(p, b.id, this.iso)
        const tip = job.way ? wayToTip(this.iso, job.way, job.looks) : [0, -1]
        const m = measure(this.iso, tip)
        if (!nailLike(m) || m.conf < SURE_SEEN) continue
        const n = nailInFrame(job.tile, m, { tip: wayInFrame(job.tile, ...tip) })
        const near = this.probe.skinAround(n, skins)
        if (near < 5) continue
        const fills = Math.max(m.len, m.wid) / TILE // seen too small or cut off, the outline is a guess
        out.push({ ...n, score: m.conf * Math.sqrt(near) * Math.min(1, fills / 0.2, 0.8 / fills) })
      }
    })
    return out
  }

  // ------------------------------------------------------------ photo
  /**
   * All nails of a still picture, with fine masks (FINE px) that sit on the real colour edge.
   * The fingers of the found hands say where to look first, then comes the whole picture. Every find gets a closer look,
   * and only what is still a nail there counts. Its neighbours are looked for in its size and turned like it, until
   * there is nothing new.
   * @param source canvas, W x H
   * @param seen   landmarks of the hands (may be empty)
   * @param more   () => hands of another view of the photo, or null: asked for while no finger shows a nail
   * @returns {{ nails, hands }} hands = the ones the nails belong to; without any, the first ones that were seen
   */
  photo(net, source, W, H, seen, more = () => null) {
    const levels = pyramid(source, W, H)
    this.probe.load(source, W, H, 900)
    this.face = null
    let hands = seen
    let rulers = []
    const work = [] // { from: the find, last: what the closer look made of it, sure }
    const known = () => work.map((w) => w.last)
    const clear = (nails) => nails.filter((n) => n.conf >= SURE_LEAD)
    const stones = []
    const stone = ({ from, last }) => !from.hand && last.conf < SURE_GEM && whereJewelleryIs(last, rulers) && !(last.tip && Math.hypot(...last.tip) > SURE_STONE)
    /** A closer look at these finds; returns those that are nails and new. */
    const keep = (found) => {
      const possible = found.filter((n) => nailSized(n, rulers) && nailSizedAway(n, rulers, known()) && (n.hand || nearestTip(n, rulers)?.off < BESIDE || this.onFace(n) < FACE))
      const look = possible.map((n) => ({ from: n, last: n, sure: false }))
      for (const fills of CLOSE) this.closer(net, levels, [...work, ...look], fills)
      stones.push(...look.filter((w) => w.sure && stone(w)).map((w) => w.last))
      // two finds may turn out to be one nail: the surer reading stays
      const fresh = dropDoubles(look.filter((w) => w.sure && !stone(w)).map((w) => ({ w, nail: w.last })), ({ nail }) => -nail.conf, nailOrPart).filter(({ nail }) => !known().some((o) => nailOrPart(o, nail)))
      const best = fresh.slice(0, Math.max(0, MOST - work.length)) // the surest ones come first
      work.push(...best.map(({ w }) => w))
      // a clear nail that is far too big for its hand: the hand was measured wrongly (half hidden), it tells no sizes
      rulers = rulers.filter((r) => clear(known()).every((n) => nailSized(n, [r])))
      return best.map(({ nail }) => nail)
    }
    const skins = () => clear(known()).map((n) => this.lightOf(n)?.skinLab).filter(Boolean)
    /** The same for what these tiles show and belongs to no found finger. */
    let free = 0
    const been = []
    const search = (tiles, sure = SURE_FREE) => {
      const found = []
      const fresh = tiles.filter((t) => !been.some((o) => Math.hypot(o.cx - t.cx, o.cy - t.cy) < 0.25 * t.side && o.side > 0.75 * t.side && o.side < 1.35 * t.side && Math.abs(o.ux * t.ux + o.uy * t.uy) > 0.7))
      been.push(...fresh)
      for (const n of oneEach(this.scan(net, levels, fresh, skins()))) {
        if (found.length >= AT_ONCE || [...known(), ...stones, ...found].some((o) => Math.hypot(o.cx - n.cx, o.cy - n.cy) < 0.6 * Math.max(o.len, o.wid))) continue
        const finger = FREE_FINGERS[free % FREE_FINGERS.length]
        found.push({ ...n, key: `free${free++}:${finger}`, finger, side: 1, sure })
      }
      return keep(found)
    }

    const take = (list) => {
      hands = list
      rulers = list.map((h) => rulerOf(h, W, H)).filter(Boolean)
    }
    const onFingers = () => {
      const keys = handKeys(hands)
      const found = []
      hands.forEach((hand, i) => {
        const bones = fingerBones(hand, W, H)
        const side = dorsalScore(hand.landmarks, hand.handedness, W, H)
        const jobs = FINGER_KEYS.map((finger) => ({ key: `${keys[i]}:${finger}`, finger, bone: bones[finger], hand, side, tile: fingerTile(bones[finger], finger), most: bones[finger].len, still: true }))
        this.look(net, levels, jobs, (job, p) => {
          const nail = this.pick(job, p)
          if (nail) found.push({ job, nail })
        })
      })
      keep(dropDoubles(found).map(({ job, nail }) => ({ ...nail, hand: job.hand, side: job.side })))
    }

    let first = seen
    for (let next = seen; next && !work.length; next = work.length ? null : more()) {
      if (!first.length) first = next
      take(next)
      onFingers()
    }
    if (!work.length) take([]) // palms, or no hands at all: they do not tell how big a nail is
    // not every finger is there: the whole picture, coarse at first, finer while nothing is known
    const missing = () => work.length < 5 * Math.max(1, hands.length)
    const all = (sizes, between, dir = null) => sizes.flatMap((across) => scanTiles(W, H, across, dir, 0.08, between))
    if (missing()) search(all([2, 3, 5]))
    // the network hardly sees a nail that lies on its side (a thumb): once more with turned tiles
    if (missing()) search(all([2, 3, 5], false, ACROSS), SURE_ACROSS)
    if (!work.length) search([...all([4, 7]), ...all([3, 5], true)])
    // one nail leads to the next
    const around = (nails) => {
      for (let next = clear(nails); next.length && work.length < MOST; ) next = clear(search(next.flatMap((n) => aroundTiles(n, W, H))))
    }
    around(known())
    if (work.length < 10) {
      // wherever there is skin like beside these nails, in their size: the thumb, the other hand
      const skin = this.probe.skinNear(skins())
      around(search(sweep(clear(known()), W, H, 14).filter((t) => PLACES.filter(([x, y]) => skin(...fromTile(t, x, y))).length > 2)))
    }

    const nails = dropDoubles(work.map((w) => ({ nail: this.finish(levels, w.last, w.from) })), ({ nail }) => -nail.conf, nailOrPart).map((f) => f.nail)
    return { nails: this.lit(fivePerHand(sameHands(inCompany(nails)), hands.length)), hands: hands.length ? hands : first }
  }

  /** Reads the light on every nail; all nails of a picture are lit by the same lamps. */
  lit(nails) {
    const read = nails.map((n) => this.lightOf(n))
    const even = evenLight(read.filter(Boolean).map((c) => c.light))
    let i = 0
    return nails.map((n, k) => {
      const c = read[k]
      if (!c) return n
      const out = { ...n, light: even[i++], shine: c.shine, white: c.white, nailLab: c.nailLab }
      if (c.skinLab) out.skinLab = c.skinLab
      return out
    })
  }

  /** Second, closer look at every nail, then the outline is moved onto the colour edge. */
  fine(net, levels, nails) {
    const work = nails.map((n) => ({ from: n, last: n, sure: false }))
    for (const fills of CLOSE) this.closer(net, levels, work, fills)
    return work.filter((w) => w.sure).map((w) => this.finish(levels, w.last, w.from))
  }

  /**
   * One closer look at the nails that are not sure yet: twice, each time straight and mirrored. The first look may have
   * taken the fingertip next to a nail for it: a nail that does not sit whole in the middle of its tile is looked at again there.
   */
  closer(net, levels, all, fills) {
    const work = all.filter((w) => !w.sure)
    for (const w of work) Object.assign(w, { last: w.from, ok: true })
    const again = fills.at(-1)
    for (const [i, fill] of [...fills, again, again].entries()) {
      const beside = (w) => all.filter((o) => (o.ok || o.sure) && o !== w).map((o) => [o.last.cx, o.last.cy])
      const jobs = work
        .filter((w) => w.ok && (i < fills.length || !sitsWell(w.last)))
        .map((w) => ({ w, key: w.from.key, finger: w.from.finger, others: beside(w), sum: new Float32Array(N), count: 0, still: true, tile: makeTile(w.last.cx, w.last.cy, Math.max(w.last.len, w.last.wid) / fill, w.last.ux, w.last.uy, { finger: w.from.finger }) }))
      for (const mirror of [false, true]) {
        this.look(
          net,
          levels,
          jobs,
          (job, p) => {
            for (let i = 0; i < N; i++) job.sum[i] += p[i]
            job.count++
          },
          { mirror },
        )
      }
      for (const job of jobs) {
        for (let i = 0; i < N; i++) job.sum[i] /= job.count || 1
        const next = job.count ? this.pick(job, job.sum) : null
        if (next) job.w.last = next
        else job.w.ok = false
      }
    }
    for (const w of work) w.sure = w.ok && w.last.conf >= (w.from.hand ? SURE_HAND : w.from.asked ? 0 : (w.from.sure ?? SURE_FREE))
  }

  finish(levels, nail, from) {
    // A nail about as wide as long has no clear axis of its own (measured: up to 40 degrees off). A pointed shape would
    // show that, so in the end the network says where the tip is and the outline may only correct it a little.
    const way = nail.tip && Math.hypot(...nail.tip) > SURE_TIP && nail.len < 1.5 * nail.wid && measure(nail.raw, wayInTile(nail.tile, ...nail.tip), true)
    if (nailLike(way)) nail = { ...nail, ...nailInFrame(nail.tile, way, { key: nail.key, finger: nail.finger }), conf: nail.conf, shape: way }
    const fine = new Float32Array(FINE * FINE)
    warpMask(nail.raw, [1, 0, 0, 0, 1, 0], fine, TILE, FINE)
    const k = FINE / TILE
    const m = nail.shape
    let shape = { cx: m.cx * k, cy: m.cy * k, ux: m.ux, uy: m.uy, len: m.len * k, wid: m.wid * k }
    const rgba = cutTile(levels[0].source, nail.tile, FINE)
    let edge = refineEdge(rgba, fine, FINE)
    const white = whiteTip(rgba, edge, FINE, shape)
    if (white) {
      edge = white.mask
      shape = longerNail(shape, white)
      nail = longerNail(nail, { ...white, gain: (white.gain * nail.tile.side) / FINE })
    }
    const mask = smoothOutline(edge, FINE, shape, 1.8, white ? edge : fine)
    const out = { ...nail, mask, maskSize: FINE, alpha: 1, side: from.side ?? 1, basis: nailBasis(from.hand, nail.finger, nail.ux, nail.uy) }
    delete out.cut
    delete out.shape
    delete out.raw
    return out
  }

  /** A nail the customer tapped: the network looks right there. Returns null when it sees no nail. */
  at(net, source, W, H, x, y, guess, key) {
    const levels = pyramid(source, W, H)
    this.probe.load(source, W, H, 900)
    const size = Math.max(guess.len, guess.wid)
    for (const f of [2.2, 3.4]) {
      const job = { key, finger: guess.finger, still: true, tile: makeTile(x, y, size * f, guess.ux, guess.uy, {}) }
      let hit = null
      this.look(net, levels, [job], (j, p) => {
        const [ex, ey] = toTile(j.tile, x, y)
        hit = this.pick(j, p, ex, ey, 20)
      })
      if (hit) return this.lit(this.fine(net, levels, [{ ...hit, side: 1, asked: true }]))[0] || null
    }
    return null
  }
}

/** Does the middle of nail `a` lie on nail `b`? */
const within = (a, b) => Math.abs((a.cx - b.cx) * b.ux + (a.cy - b.cy) * b.uy) < 0.5 * b.len && Math.abs((a.cy - b.cy) * b.ux - (a.cx - b.cx) * b.uy) < 0.5 * b.wid

const sitsWell = ({ cx, cy, len, wid, tile }) => Math.max(len, wid) < 0.6 * tile.side && Math.hypot(cx - tile.cx, cy - tile.cy) < 0.15 * tile.side // all of it is in its tile, in the middle
const sameNail = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < 0.225 * Math.min(a.len + a.wid, b.len + b.wid)

/**
 * Which nail is which: a nail that lies where a followed one was (or, after a quick move, where its finger went) is
 * that nail, whatever the finger that found it is called. Sets f.tr on the finds that are known already.
 * `known` = tracks: { key, nail, at: [x, y] where it should be now }.
 */
export function claim(found, known) {
  const pairs = []
  for (const f of found) {
    for (const tr of known) {
      const size = Math.sqrt(tr.nail.len * tr.nail.wid)
      let d = Math.hypot(f.nail.cx - tr.at[0], f.nail.cy - tr.at[1]) / size
      if (f.job.bone && f.job.key === tr.key) d = Math.min(d, 0.3 + Math.hypot(f.nail.cx - f.job.tile.cx, f.nail.cy - f.job.tile.cy) / size)
      if (d < 0.9) pairs.push({ f, tr, d })
    }
  }
  const taken = new Set()
  for (const { f, tr } of pairs.sort((a, b) => a.d - b.d)) {
    if (f.tr || taken.has(tr)) continue
    f.tr = tr
    taken.add(tr)
  }
  return found
}

/** Tiles over the whole frame in the size and the way that suit the nails known so far. */
function sweep(nails, W, H, finest = 6) {
  if (!nails.length) return []
  const side = median(nails.map((n) => Math.max(n.len, n.wid))) / 0.32
  const across = clamp((Math.max(W, H) / side - 0.22) / 0.78, 1.5, finest)
  const dir = pointing(nails.map((n) => ({ ...n, score: 1 })))
  return [...scanTiles(W, H, across, dir, 0.08), ...scanTiles(W, H, across, dir, 0.08, true)]
}

const offBone = ({ job, nail }) => Math.hypot(nail.cx - job.tile.cx, nail.cy - job.tile.cy) / job.bone.len

/** Two fingers may not paint the same nail: the one that expected it closer keeps it. */
export function dropDoubles(found, cost = offBone, same = sameNail) {
  const list = found.slice().sort((a, b) => cost(a) - cost(b))
  return list.filter((f, i) => !list.slice(0, i).some((o) => same(o.nail, f.nail)))
}

/** One nail, or a nail and a part of it (photo: the closer look at something beside a nail may end up on that nail). */
export const nailOrPart = (a, b) => sameNail(a, b) || within(a, b) || within(b, a)

/** The way most of these nails point (the thumb may lie across), or null. */
export function pointing(nails) {
  let best = null
  let most = 0
  for (const n of nails) {
    const votes = nails.map((o) => o.score * Math.max(0, n.ux * o.ux + n.uy * o.uy - 0.5))
    const sum = votes.reduce((a, b) => a + b, 0)
    if (sum <= most) continue
    most = sum
    const x = nails.reduce((a, o, i) => a + o.ux * votes[i], 0)
    const y = nails.reduce((a, o, i) => a + o.uy * votes[i], 0)
    const l = Math.hypot(x, y) || 1
    best = { ux: x / l, uy: y / l }
  }
  return best
}

/**
 * The search sees most nails several times: from far away two neighbours can look like one, and from close up
 * the pink part and the white tip of a long nail can look like two. Keeps one view, the best, of every nail.
 */
export function oneEach(seen) {
  const inside = (o, n) => {
    const dx = o.cx - n.cx
    const dy = o.cy - n.cy
    return Math.abs(dx * n.ux + dy * n.uy) < 0.55 * n.len && Math.abs(dy * n.ux - dx * n.uy) < 0.55 * n.wid
  }
  const smaller = (o, n) => o.len * o.wid < 0.75 * n.len * n.wid && inside(o, n)
  // two nails lie side by side; what lies one behind the other along the finger is one nail
  const beside = (a, b) => {
    const dx = b.cx - a.cx
    const dy = b.cy - a.cy
    const across = Math.max(Math.abs(dy * a.ux - dx * a.uy), Math.abs(dy * b.ux - dx * b.uy))
    return across > 0.6 * Math.min(a.wid, b.wid) && across > 0.6 * Math.hypot(dx, dy)
  }
  const single = seen.filter((n) => {
    const parts = seen.filter((o) => o !== n && smaller(o, n))
    return !parts.some((a, i) => parts.slice(0, i).some((b) => beside(a, b) && !inside(a, b) && !inside(b, a)))
  })
  single.sort((a, b) => b.score - a.score)
  const size = (n) => Math.max(n.len, n.wid)
  const out = []
  for (const n of single) {
    const part = out.findIndex((o) => smaller(o, n) && n.wid < 1.35 * o.wid && n.conf > o.conf - 0.12)
    if (part >= 0 && !out.some((o, i) => i !== part && !smaller(o, n) && inside(o, n))) {
      out[part] = n // the whole nail instead of a part of it
      for (let i = out.length - 1; i >= 0; i--) if (out[i] !== n && smaller(out[i], n)) out.splice(i, 1)
    } else if (!out.some((o) => inside(n, o) || Math.hypot(o.cx - n.cx, o.cy - n.cy) < 0.6 * Math.max(size(o), Math.min(size(n), 1.5 * size(o))))) out.push(n)
  }
  return out
}

/**
 * A hand has five nails. With more than that in the picture, the least sure ones are fingertips, knuckles or lamps.
 * Seven clear nails are two hands, also when the hand detector saw only one (six may be five and a mistake).
 */
export function fivePerHand(nails, hands) {
  const clear = nails.filter((n) => n.conf >= SURE_LEAD).length
  const most = 5 * Math.max(1, hands, Math.ceil((clear - 1) / 5))
  if (nails.length <= most) return nails
  const weak = nails.filter((n) => n.conf < (hands ? 0.85 : 0.82)).sort((a, b) => a.conf - b.conf)
  const drop = new Set(weak.slice(0, nails.length - most))
  return nails.filter((n) => !drop.has(n))
}

/**
 * Nails of one picture have about the same size. Something found without a hand that does not fit in is no nail
 * (a lamp, the light between two fingers). `known` = sizes of nails that are already followed, `clear` = how sure a
 * small one must be.
 */
export function sameHands(nails, known = [], clear = 0.9) {
  const size = (n) => Math.sqrt(n.len * n.wid)
  const free = (n) => !n.key || n.key.startsWith('free')
  const ofHands = nails.filter((n) => !free(n)).map(size)
  const sizes = [...known, ...(ofHands.length > 1 ? ofHands : nails.map(size))]
  const usual = sizes.length > 2 ? median(sizes) : 0
  // a small one must be a very clear nail: skin seen through a ring looks a little like one
  const fits = (n) => !usual || (size(n) > 0.45 * usual && size(n) < 2.2 * usual && (size(n) > 0.65 * usual || (n.conf ?? 1) > clear))
  return nails.filter((n) => !free(n) || fits(n))
}

/**
 * Photo: a find on no finger of a found hand that is not quite clear counts only near a clear nail of about its size.
 * Nails come together; a ring stone, a pearl or a lamp stands alone.
 */
export function inCompany(nails, clear = SURE_LEAD) {
  const size = (n) => Math.sqrt(n.len * n.wid)
  const together = (a, b) => size(a) < 1.8 * size(b) && size(b) < 1.8 * size(a) && Math.hypot(a.cx - b.cx, a.cy - b.cy) < 9 * Math.max(size(a), size(b))
  return nails.filter((n) => n.hand || n.conf >= clear || nails.some((o) => o !== n && o.conf >= clear && together(o, n)))
}

/** Half-size copies, so small tiles are cut from a smooth picture and never look pixelated to the network. */
function pyramid(source, W, H) {
  const levels = [{ source, k: 1, w: W, h: H }]
  let last = levels[0]
  while (last.k > 0.13 && Math.max(last.w, last.h) > 160) {
    const w = Math.max(1, Math.round(last.w / 2))
    const h = Math.max(1, Math.round(last.h / 2))
    const [c, g] = canvas(w, h, { alpha: false })
    g.imageSmoothingQuality = 'high'
    g.drawImage(last.source, 0, 0, w, h)
    last = { source: c, k: w / W, w, h }
    levels.push(last)
  }
  return levels
}

function cutTile(source, tile, size) {
  const [, g] = canvas(size, size, { willReadFrequently: true })
  g.imageSmoothingQuality = 'high'
  g.setTransform(...tileTransform(tile, 0, size))
  g.drawImage(source, 0, 0)
  return g.getImageData(0, 0, size, size).data
}
