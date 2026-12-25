// The nail finder: our own small network (trained for Care & Us, ~0.3 MB). It reads a strip of five
// fingertip tiles and answers for every pixel how sure it is that the pixel is nail, and which way the tip is.
// It runs inside the MediaPipe runtime the hand tracker already loaded, so nothing else is downloaded.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'
import { withBase } from '../lib/base.js'
import { wasmBase } from '../../shared/cdn.js'
import { STRIP_W, TILE } from './nailTiles.js'

export const MODEL_URL = import.meta.env?.VITE_NAIL_NET_URL || withBase('/models/nailnet-v3.tflite')
let netPromise = null

/**
 * Loads once. It runs on the processor: MediaPipe 1.1 cannot build this network for the graphics chip, and it is small
 * enough (90 million steps per look). So the answer is the same on every device.
 */
export function loadNailNet() {
  if (!netPromise) {
    netPromise = (async () => {
      const net = await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(wasmBase(import.meta.env)), {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      })
      // the first look takes longer than all others: better now than on the first picture of the camera
      const empty = document.createElement('canvas')
      empty.width = STRIP_W
      empty.height = TILE
      empty.getContext('2d')
      segmentStrip(net, empty)
      return net
    })()
    netPromise.catch(() => {
      netPromise = null
    })
  }
  return netPromise
}

/**
 * strip: canvas STRIP_W x TILE with five tiles. Returns { nail, right, down } (Float32Array STRIP_W * TILE, 0..1) or null.
 * right/down = the way to the nail's tip in the tile, 0.5 = none; only read when `tips` is set.
 */
export function segmentStrip(net, strip, tips = false) {
  let out = null
  net.segment(strip, (res) => {
    const m = res.confidenceMasks
    if (!m?.length) return
    if (m[0].width !== STRIP_W || m[0].height !== TILE) {
      console.warn('[nailNet] unexpected mask size', m[0].width, m[0].height)
      return
    }
    const read = (k) => m[k].getAsFloat32Array().slice()
    const ways = tips && m.length === 3
    out = { nail: read(0), right: ways ? read(1) : null, down: ways ? read(2) : null }
  })
  return out
}
