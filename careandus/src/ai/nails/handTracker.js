// ISOLATED AI MODULE — MediaPipe Hand Landmarker (Apache-2.0). Image processing runs 100% on the device.
// Note (disclosed in /privacy): the MediaPipe Tasks runtime may send anonymous performance metrics to Google.
//
// Asset delivery (Care & Us): the runtime and the model load from pinned free CDNs only (src/ai/shared/cdn.js)
// and the service worker caches them; Firebase Hosting never serves them.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { wasmBase } from '../shared/cdn.js'

// Care & Us: one pinned MediaPipe runtime for all services (src/ai/shared/cdn.js, 1.1.1).
// Nothing is self-hosted (Firebase Hosting transfer is limited), so there is one source.
export const HAND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
const SOURCES = [{ wasm: wasmBase(import.meta.env), model: HAND_MODEL_URL }]

let landmarkerPromise = null
let currentMode = null
let delegateUsed = null
let sourceUsed = null

async function create(src, delegate) {
  const fileset = await FilesetResolver.forVisionTasks(src.wasm)
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: src.model, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  })
}

/** Loads once: CDN → self-hosted, GPU → CPU. */
export function loadHandTracker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      let lastErr
      for (const src of SOURCES) {
        for (const delegate of ['GPU', 'CPU']) {
          try {
            const lm = await create(src, delegate)
            delegateUsed = delegate
            sourceUsed = src.wasm.startsWith('http') ? 'cdn' : 'self'
            currentMode = 'VIDEO'
            return lm
          } catch (e) {
            lastErr = e
            console.warn(`[handTracker] ${delegate} via ${src.wasm} failed`, e)
          }
        }
      }
      throw lastErr || new Error('hand tracker unavailable')
    })()
    landmarkerPromise.catch(() => {
      landmarkerPromise = null
    })
  }
  return landmarkerPromise
}

export function trackerInfo() {
  return { delegate: delegateUsed, source: sourceUsed }
}

async function ensureMode(lm, mode) {
  if (currentMode !== mode) {
    await lm.setOptions({ runningMode: mode })
    currentMode = mode
  }
}

// A hand that fills the picture is often not recognised. With a border around the picture it is.
const ROOM = 1.5
let room = null

function withRoom(source) {
  const w = source.videoWidth || source.naturalWidth || source.width
  const h = source.videoHeight || source.naturalHeight || source.height
  const k = Math.min(1, 960 / Math.max(w, h))
  room ||= document.createElement('canvas')
  const [W, H] = [Math.round(w * k), Math.round(h * k)]
  if (room.width !== W || room.height !== H) {
    room.width = W
    room.height = H
  }
  const g = room.getContext('2d', { alpha: false })
  g.fillStyle = '#808080'
  g.fillRect(0, 0, W, H)
  g.drawImage(source, (W - W / ROOM) / 2, (H - H / ROOM) / 2, W / ROOM, H / ROOM)
  return room
}

/** Landmarks of the picture with a border -> of the picture itself. */
function withoutRoom(res) {
  for (const hand of res.hands) hand.landmarks = hand.landmarks.map((p) => ({ ...p, x: (p.x - 0.5) * ROOM + 0.5, y: (p.y - 0.5) * ROOM + 0.5, z: p.z * ROOM }))
  return res
}

let lastTs = 0
let roomy = false
/** Live video frame → result. Timestamps must strictly increase. */
export async function detectVideo(video, nowMs) {
  const lm = await loadHandTracker()
  await ensureMode(lm, 'VIDEO')
  const ts = Math.max(nowMs, lastTs + 1)
  lastTs = ts
  const seen = normalizeResult(lm.detectForVideo(roomy ? withRoom(video) : video, ts))
  const res = roomy ? withoutRoom(seen) : seen
  if (!res.hands.length) roomy = !roomy // while there is no hand, both ways take turns; a hand is followed the way it was found
  return res
}

/** Still image (photo / frozen frame) → result. */
export async function detectImage(source) {
  const lm = await loadHandTracker()
  await ensureMode(lm, 'IMAGE')
  const res = normalizeResult(lm.detect(source))
  return res.hands.length ? res : withoutRoom(normalizeResult(lm.detect(withRoom(source))))
}

function normalizeResult(res) {
  const hands = []
  const n = res?.landmarks?.length || 0
  for (let i = 0; i < n; i++) {
    const cat = (res.handedness && res.handedness[i] && res.handedness[i][0]) || null
    hands.push({
      landmarks: res.landmarks[i], // normalized x,y in [0,1], z relative depth
      world: res.worldLandmarks ? res.worldLandmarks[i] : null, // meters, origin at hand center
      handedness: cat ? cat.categoryName : 'Unknown',
      score: cat ? cat.score : 0,
    })
  }
  return { hands }
}
