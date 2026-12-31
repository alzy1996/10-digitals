// Eyes, lips, an earring, a curl of hair: on a face a lot looks a little like a nail. A small face detector
// (BlazeFace, Google, Apache-2.0, 230 KB) says where a face is, so nothing is ever painted there.
// It is asked only when something was found that lies on no fingertip, so most sessions never run it.
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'
import { MODELS, wasmBase } from '../../shared/cdn.js'

let guardPromise = null

/** The detector sees brows to chin; the hair, the ears and the chin around it belong to the face as well. */
export function wholeHead({ originX: x, originY: y, width: w, height: h }, sure = 1) {
  return { x0: x - 0.3 * w, y0: y - 0.55 * h, x1: x + 1.3 * w, y1: y + 1.2 * h, sure }
}

/**
 * Loads once. Resolves to find(canvas) -> [{ x0, y0, x1, y1, sure }] in px of that canvas. Measured on 23 portraits:
 * 17 faces score 0.75 to 0.97, turned or covered ones less. A hand that fills the picture can look like a face too,
 * up to 0.67, so a low score is only a hint (see NailFinder).
 */
export function loadFaceGuard() {
  if (!guardPromise) {
    guardPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(wasmBase(import.meta.env))
      const net = await FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODELS.faceDetector, delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.4,
      })
      return (canvas) => net.detect(canvas).detections.filter((d) => d.boundingBox).map((d) => wholeHead(d.boundingBox, d.categories[0]?.score))
    })()
    guardPromise.catch(() => {
      guardPromise = null
    })
  }
  return guardPromise
}
