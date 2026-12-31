// Orchestrates camera/photo -> hand AI -> nail network -> WebGL render. UI-agnostic (React talks to it via callbacks).
// Live rule: one video frame is copied once, and that same copy is searched, measured and drawn. The polish
// and the hand on the screen always belong to the same moment, however slow the phone is.
import { loadHandTracker, detectVideo, detectImage } from './handTracker.js'
import { handKeys, dorsalScore } from './nailGeometry.js'
import { loadNailNet } from './tracking/nailNet.js'
import { loadFaceGuard } from './tracking/faceGuard.js'
import { NailFinder, FINE } from './tracking/NailFinder.js'
import { TILE, SLOTS, fingerBones, guessNail, makeTile } from './tracking/nailTiles.js'
import { carryMap, warpMask } from './tracking/nailPose.js'
import { sceneFromSkin, sceneFromWhite, median } from './lib/color.js'
import { findAutoWhite } from './skinAnalysis.js'
import { NailRenderer } from './render/NailRenderer.js'

const PHOTO_MAX = 1600 // photo / HD capture cap
const LIVE_MAX = 1280 // live picture cap, long side
const BUDGET = 30 // ms per live frame before the hand detector gets a break
const SLOW = 200 // ms from one live frame to the next: from here on it gets none

export class TryOnEngine {
  constructor(canvas, { onStatus, onFrame, onFit } = {}) {
    this.canvas = canvas
    this.onStatus = onStatus || (() => {})
    this.onFrame = onFrame || (() => {})
    this.onFit = onFit || (() => {})
    this.renderer = new NailRenderer(canvas)
    this.finder = new NailFinder()
    this.net = null
    this.scene = null // { cast, sat } read from the skin
    this.design = null
    this.opts = { exposure: 1, illum: [1, 1, 1], tilt: [0, 0], showOriginal: false, showEdges: false, forceVisible: false }
    this.mode = 'idle' // 'live' | 'photo'
    this.video = null
    this.raf = 0
    this.frame = document.createElement('canvas') // the one copy of the current video frame
    this.fctx = this.frame.getContext('2d', { alpha: false })
    this.photo = null // HTMLCanvasElement holding the still image
    this.photoNails = [] // detected (photo mode)
    this.overrides = new Map() // key -> nail (fine-tuned)
    this.removed = new Set()
    this.manual = [] // manually added nails
    this.hands = []
    this.fitToken = 0
    this.lastStatus = ''
    this.cost = { hand: 0, nail: 0 }
    this.sinceHand = 99
    this.lastStep = 0
    this.fps = 0
    this._fpsT = performance.now()
    this._fpsN = 0
    this.dirty = true
  }

  async init() {
    this.status('loading_ai')
    const net = loadNailNet().catch((e) => {
      console.warn('[engine] nail network not available, drawing nails from the hand landmarks', e)
      return null
    })
    await loadHandTracker()
    this.net = await net
    // keeps polish off faces; it comes last and the mirror does not wait for it
    loadFaceGuard()
      .then((find) => (this.finder.faces = find))
      .catch((e) => console.warn('[engine] face detector not available', e))
    this.status('ready')
  }

  status(s) {
    if (s !== this.lastStatus) {
      this.lastStatus = s
      this.onStatus(s)
    }
  }

  setDesign(design) {
    this.design = design
    this.dirty = true
    if (this.mode === 'photo') this.renderPhoto()
  }

  setOptions(patch) {
    Object.assign(this.opts, patch)
    this.dirty = true
    if (this.mode === 'photo') this.renderPhoto()
  }

  // ------------------------------------------------------------ LIVE
  startLive(video) {
    this.stop()
    this.fitToken++
    this.renderer.clearMask()
    this.finder.reset()
    this.lastLiveNails = []
    this.scene = null
    this.sinceHand = 99
    this.mode = 'live'
    this.video = video
    const run = (this.run = (this.run || 0) + 1)
    const loop = async () => {
      if (this.mode !== 'live' || run !== this.run) return
      try {
        await this.liveStep()
      } catch (e) {
        // one bad frame must never freeze the mirror
        console.warn('[engine] frame skipped', e)
        this.finder.reset()
      }
      if (this.mode !== 'live' || run !== this.run) return
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  async liveStep() {
    const v = this.video
    if (!v || v.readyState < 2 || !v.videoWidth) return
    if (v.currentTime === this._lastVideoTime && !this.dirty) return
    this._lastVideoTime = v.currentTime
    this.dirty = false
    await this.step(v, v.videoWidth, v.videoHeight, performance.now())
  }

  /** Analyse and draw one picture of the live stream. Everything below works on the same copy of it. */
  async step(source, sw, sh, t) {
    const k = Math.min(1, LIVE_MAX / Math.max(sw, sh))
    const W = Math.round(sw * k)
    const H = Math.round(sh * k)
    const c = this.frame
    if (c.width !== W || c.height !== H) {
      c.width = W
      c.height = H
    }
    this.fctx.drawImage(source, 0, 0, W, H)

    // the hand detector may skip frames on slower phones; the nail network never does. On very slow ones the hand moves
    // too far from one picture to the next to be followed without it.
    const total = this.cost.hand + this.cost.nail
    const every = !this.net || total < BUDGET || t - this.lastStep > SLOW ? 1 : total < BUDGET * 1.7 ? 2 : 3
    this.lastStep = t
    const live = this.lastLiveNails || []
    const weak = !live.length || live.some((n) => n.alpha < 0.95 && !n.key.startsWith('free'))
    let hands = null
    if (++this.sinceHand >= every || weak) {
      const a = performance.now()
      try {
        hands = (await detectVideo(c, t)).hands
        this.hands = hands
        this.sinceHand = 0
      } catch (e) {
        console.warn('[engine] hand detection failed', e)
        return
      }
      this.cost.hand += (performance.now() - a - this.cost.hand) * 0.15
    }
    const b = performance.now()
    let nails
    if (this.net) {
      nails = this.finder.live(this.net, c, W, H, t, hands)
      this.renderer.setAtlas(this.finder.atlas, TILE, SLOTS, 2)
    } else nails = this.guessed(this.hands, W, H)
    if (this.opts.forceVisible && this.net) nails = this.addGuessed(nails, this.hands, W, H)
    this.cost.nail += (performance.now() - b - this.cost.nail) * 0.15

    this.updateScene(nails, 0.08)
    this.lastLiveNails = nails
    if (nails.some((n) => n.alpha > 0.3)) this.status('ok')
    else this.status(this.hands.length ? 'show_back' : 'no_hand')
    if (this.renderer.upload(c, W, H)) this.renderer.render(nails, this.design, { ...this.opts, ...this.sceneOpts(), time: t })
    this._fpsN++
    if (t - this._fpsT > 1000) {
      this.fps = Math.round((this._fpsN * 1000) / (t - this._fpsT))
      this._fpsN = 0
      this._fpsT = t
      this.onFrame({ fps: this.fps, hands: this.hands.length })
    }
  }

  /** Nails drawn from the finger bones alone: only when the network is missing or the customer insists. */
  guessed(hands, W, H) {
    const keys = handKeys(hands)
    return hands.flatMap((h, i) => {
      if (!this.opts.forceVisible && dorsalScore(h.landmarks, h.handedness, W, H) < 0) return []
      return Object.entries(fingerBones(h, W, H)).map(([finger, bone]) => ({ ...guessNail(bone, finger), key: `${keys[i]}:${finger}`, finger, alpha: 1, side: 1 }))
    })
  }

  addGuessed(nails, hands, W, H) {
    const extra = this.guessed(hands, W, H).filter((g) => !nails.some((n) => Math.hypot(n.cx - g.cx, n.cy - g.cy) < 0.9 * Math.max(g.len, g.wid)))
    return nails.concat(extra)
  }

  /** Freeze the current live frame into photo mode (customer can relax her arm). */
  async freeze() {
    const v = this.video
    if (!v || !v.videoWidth) return false
    const c = document.createElement('canvas')
    const sc = Math.min(1, PHOTO_MAX / Math.max(v.videoWidth, v.videoHeight))
    c.width = Math.round(v.videoWidth * sc)
    c.height = Math.round(v.videoHeight * sc)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    await this.setPhoto(c)
    return true
  }

  stop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.mode = 'idle'
  }

  // ------------------------------------------------------------ PHOTO
  /** source: HTMLImageElement | ImageBitmap | HTMLCanvasElement */
  async setPhoto(source) {
    this.stop()
    const sw = source.naturalWidth || source.videoWidth || source.width
    const sh = source.naturalHeight || source.videoHeight || source.height
    const sc = Math.min(1, PHOTO_MAX / Math.max(sw, sh))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(sw * sc))
    c.height = Math.max(1, Math.round(sh * sc))
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(source, 0, 0, c.width, c.height)
    this.photo = c
    this.mode = 'photo'
    this.overrides.clear()
    this.removed.clear()
    this.manual = []
    this.photoNails = []
    this.status('analyzing')
    this.renderer.clearMask()
    this.renderPhoto()
    await this.detectPhoto()
    this.renderPhoto()
    this.startPhotoAnimation()
    return { width: c.width, height: c.height }
  }

  async detectPhoto() {
    const c = this.photo
    const W = c.width
    const H = c.height
    const token = ++this.fitToken
    this.onFit({ stage: 'start', p: 0 })
    let hands = []
    let more // other views of the photo, for hands the first look did not find
    try {
      ;({ hands, more } = await detectImage(c))
      // without the nail network nothing can check a hand: only the first other view (a border around the photo) is safe
      if (!this.net && !hands.length) hands = more() || []
    } catch (e) {
      console.warn('[engine] photo detect failed', e)
    }
    const t0 = performance.now()
    let nails = []
    try {
      if (this.net) ({ nails, hands } = this.finder.photo(this.net, c, W, H, hands, more))
    } catch (e) {
      console.warn('[engine] nail network failed on this photo', e)
    }
    const fitted = nails.length
    if (!this.net) nails = this.guessed(hands, W, H)
    else if (this.opts.forceVisible) nails = this.addGuessed(nails, hands, W, H)
    if (token !== this.fitToken) return
    this.hands = hands
    this.photoNails = nails
    this.photoWhite = findAutoWhite(this.photoImageData(720).img)
    this.updateScene(nails)
    this.dirty = true
    this.status(nails.length ? 'ok' : hands.length ? 'show_back' : 'no_hand_photo')
    this.onFit(fitted ? { stage: 'done', p: 1, fitted, ms: Math.round(performance.now() - t0) } : { stage: 'none', p: 1 })
  }

  /** Re-run detection with "always show nails" etc. */
  async redetect() {
    if (this.mode !== 'photo') return
    await this.detectPhoto()
    this.renderPhoto()
  }

  /**
   * Photo look (colour cast + saturation) applied to the polish. A neutral white surface in the photo wins;
   * otherwise a gentle hint from the skin around the nails. EMA-smoothed in live mode.
   */
  updateScene(nails, smooth = 0) {
    const labs = nails.filter((n) => n.skinLab && n.alpha > 0.3).map((n) => n.skinLab)
    if (!labs.length) return
    const skin = [0, 1, 2].map((i) => median(labs.map((l) => l[i])))
    const fromSkin = sceneFromSkin(skin)
    const white = this.mode === 'photo' ? this.photoWhite : null
    const next = white ? sceneFromWhite(white, fromSkin.sat) : fromSkin
    if (smooth && this.scene) {
      this.scene = {
        cast: this.scene.cast.map((v, i) => v + (next.cast[i] - v) * smooth),
        sat: this.scene.sat + (next.sat - this.scene.sat) * smooth,
      }
    } else this.scene = next
  }

  sceneOpts() {
    if (!this.scene || this.opts.calibrated || this.opts.sceneMatch === false) return { cast: [1, 1, 1], sat: 1 }
    return this.scene
  }

  /** New customer: forget the previous person's hands. */
  resetCalibration() {
    this.finder.forget()
  }

  currentNails() {
    if (this.mode === 'live') return this.lastLiveNails || []
    const out = []
    for (const n of this.photoNails) {
      if (this.removed.has(n.key)) continue
      out.push(this.overrides.get(n.key) || n)
    }
    for (const m of this.manual) if (!this.removed.has(m.key)) out.push(this.overrides.get(m.key) || m)
    return out
  }

  /** Moved, turned or resized by hand: the real outline moves along. */
  setNail(key, nail) {
    const base = this.photoNails.find((n) => n.key === key) || this.manual.find((n) => n.key === key)
    const next = { ...nail, alpha: 1 }
    if (base?.mask) {
      next.tile = makeTile(nail.cx, nail.cy, Math.max(nail.len, nail.wid) / 0.5, nail.ux, nail.uy, { finger: nail.finger })
      next.mask = warpMask(base.mask, carryMap(next.tile, next, base.tile, base), new Float32Array(FINE * FINE), FINE, FINE)
      const s = nail.wid / base.wid
      next.left = base.left.map((v) => v * s)
      next.right = base.right.map((v) => v * s)
      next.basis = null
    }
    this.overrides.set(key, next)
    this.renderPhoto()
  }

  removeNail(key) {
    this.removed.add(key)
    this.renderPhoto()
  }

  /** Add a nail at a point (photo px): drawn at once, then the AI looks for the real nail right there. */
  addNailAt(x, y) {
    const ref = this.currentNails()
    const med = (arr, d) => (arr.length ? arr.slice().sort((a, b) => a - b)[arr.length >> 1] : d)
    const base = Math.min(this.photo.width, this.photo.height)
    const near = ref.slice().sort((a, b) => Math.hypot(a.cx - x, a.cy - y) - Math.hypot(b.cx - x, b.cy - y))[0]
    const len = med(ref.map((n) => n.len), base * 0.06)
    const wid = med(ref.map((n) => n.wid), base * 0.05)
    const key = 'manual:' + (this.manual.length + 1) + ':' + Math.round(x) + '_' + Math.round(y)
    let nail = { key, finger: 'middle', cx: x, cy: y, ux: near ? near.ux : 0, uy: near ? near.uy : -1, len, wid, alpha: 1, side: 1 }
    if (this.net) {
      try {
        nail = this.finder.at(this.net, this.photo, this.photo.width, this.photo.height, x, y, nail, key) || nail
      } catch (e) {
        console.warn('[engine] could not read the tapped nail', e)
      }
    }
    this.manual.push(nail)
    this.renderPhoto()
    return nail
  }

  resetEdits() {
    this.overrides.clear()
    this.removed.clear()
    this.manual = []
    this.renderPhoto()
  }

  /** The nails to draw, with their masks packed into the renderer's atlas (only when something changed). */
  packed() {
    const nails = this.currentNails()
    const withMask = nails.filter((n) => n.mask)
    const id = withMask.map((n) => n.mask)
    const same = this.packedMasks && id.length === this.packedMasks.length && id.every((m, i) => m === this.packedMasks[i])
    if (!same || !this.renderer.atlas) {
      if (id.length) {
        const rows = Math.ceil(id.length / SLOTS)
        const data = new Uint8Array(SLOTS * FINE * rows * FINE)
        id.forEach((m, i) => this.finder.put(i, m, data, FINE, SLOTS))
        this.renderer.setAtlas(data, FINE, SLOTS, rows)
      } else this.renderer.clearMask()
      this.packedMasks = id
    }
    return nails.map((n) => (n.mask ? { ...n, slot: id.indexOf(n.mask) } : { ...n, tile: null }))
  }

  drawOpts(extra) {
    return { ...this.opts, ...this.sceneOpts(), ...extra, time: performance.now() }
  }

  renderPhoto() {
    if (this.mode !== 'photo' || !this.photo) return
    if (this.renderer.upload(this.photo, this.photo.width, this.photo.height) || this.renderer.w) this.renderer.render(this.packed(), this.design, this.drawOpts())
  }

  /** Gentle re-render loop in photo mode so glitter / cat-eye respond to tilt & drag. */
  startPhotoAnimation() {
    cancelAnimationFrame(this.raf)
    let lastTilt = ''
    const loop = () => {
      if (this.mode !== 'photo') return
      const key = this.opts.tilt.map((v) => v.toFixed(3)).join(',')
      if (key !== lastTilt || this.dirty) {
        lastTilt = key
        this.dirty = false
        this.renderer.render(this.packed(), this.design, this.drawOpts())
      }
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  // ------------------------------------------------------------ outputs
  /** JPEG of the current view (photo mode: full res; live: current frame) */
  capture(design = this.design, quality = 0.9, extra = {}) {
    if (this.mode === 'photo') {
      this.renderer.upload(this.photo, this.photo.width, this.photo.height)
      const url = this.renderer.capture(this.packed(), design, this.drawOpts(extra), 'image/jpeg', quality)
      if (design !== this.design || extra.showOriginal !== undefined) this.renderPhoto() // restore the live view
      return url
    }
    return this.renderer.capture(this.lastLiveNails || [], design, this.drawOpts(extra), 'image/jpeg', quality)
  }

  /** Small JPEG thumbnail (≤ maxSide px). Care & Us: memory only, never sent to Firestore. */
  thumbnail(maxSide = 480, quality = 0.72, design = this.design) {
    const url = this.capture(design, 0.92)
    return downscaleDataUrl(url, maxSide, quality)
  }

  /** ImageData of the still photo (for skin analysis / calibration). */
  photoImageData(maxSide = 900) {
    if (!this.photo) return null
    const sc = Math.min(1, maxSide / Math.max(this.photo.width, this.photo.height))
    const c = document.createElement('canvas')
    c.width = Math.round(this.photo.width * sc)
    c.height = Math.round(this.photo.height * sc)
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(this.photo, 0, 0, c.width, c.height)
    return { img: ctx.getImageData(0, 0, c.width, c.height), scale: sc }
  }

  photoSize() {
    return this.photo ? { width: this.photo.width, height: this.photo.height } : null
  }

  dispose() {
    this.stop()
    this.renderer.dispose()
  }
}

export function downscaleDataUrl(url, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => {
      const sc = Math.min(1, maxSide / Math.max(im.width, im.height))
      const c = document.createElement('canvas')
      c.width = Math.round(im.width * sc)
      c.height = Math.round(im.height * sc)
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height)
      resolve(c.toDataURL('image/jpeg', quality))
    }
    im.onerror = reject
    im.src = url
  })
}
