// The live hair finder: our own small network (trained for Care & Us, 0.3 MB). One look at a square picture tells for
// every pixel how sure it is that this is hair, and how sure that this is skin of the face. Photos use a network that is
// fifty times larger; this one learned from it and is fast enough for every single frame of a phone camera.
import { publicUrl } from '../../../lib/url.js';
import { fileset, vision } from '../models/vision.js';

export const NET = 256; // px, side of the square it looks at
const MODEL = 'models/hairnet-v1.tflite';

let pen = null;
let ready = null;

/** The square picture the network looks at. */
function sheet() {
  if (!pen) {
    const square = document.createElement('canvas');
    square.width = NET;
    square.height = NET;
    pen = square.getContext('2d', { alpha: false });
    pen.imageSmoothingQuality = 'high';
  }
  return pen;
}

/** The network is careful and rarely quite sure. These limits bring its answer closest to the exact masks of 19 photos. */
const clear = (map, from, to) => map.map((v) => Math.min(1, Math.max(0, (v - from) / (to - from))));

function read(net) {
  let out = null;
  net.segment(sheet().canvas, (res) => {
    const m = res.confidenceMasks;
    if (m?.length === 2 && m[0].width === NET && m[0].height === NET) out = { hair: clear(m[0].getAsFloat32Array(), 0.2, 0.7), face: clear(m[1].getAsFloat32Array(), 0.15, 0.7) };
  });
  return out;
}

/**
 * Loads once. It runs on the processor: MediaPipe 1.1 cannot build this network for the graphics chip, and it is small
 * enough (90 million steps per look). So the answer is the same on every device.
 */
export function loadHairNet() {
  if (!ready) {
    ready = (async () => {
      const v = await vision();
      const net = await v.ImageSegmenter.createFromOptions(await fileset(), {
        baseOptions: { modelAssetPath: publicUrl(MODEL), delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
      sheet();
      read(net); // the first look takes longer than all others: better now than on the first picture of the camera
      return net;
    })();
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

/** The pixels of the last look: NET * NET, RGBA. */
export const lastLook = () => sheet().getImageData(0, 0, NET, NET).data;

/**
 * @param {object} net from loadHairNet()
 * @param {CanvasImageSource} frame
 * @param {{x,y,w,h}} view part of the frame to look at
 * @returns {{hair: Float32Array, face: Float32Array}|null} NET * NET values each, 0..1
 */
export function findHair(net, frame, view) {
  sheet().drawImage(frame, view.x, view.y, view.w, view.h, 0, 0, NET, NET);
  return read(net);
}
