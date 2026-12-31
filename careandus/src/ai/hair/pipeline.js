// Browser analysis pipeline: photo -> models -> calibration -> HairProfile + render inputs.
import { detectImage } from './models/landmarker.js';
import { segmentImage, fallbackToCpu } from './models/segmenter.js';
import { segmentHair } from './models/hairSegmenter.js';
import { estimateAge } from './models/age.js';
import { cardGains, grayWorldGains, applyGains } from './capture/whiteCard.js';
import { headFrame } from './capture/framing.js';
import { personMask, feather, blurredBackground, compositePrivate, paintBackground } from './capture/privacyBlur.js';
import { buildProfile, classSelfTest } from './analysis/profile.js';
import { lmPx, resampleLabels } from './analysis/imageOps.js';
import { faceLight, hairTone, partingOf, readScene, sideLight, skinOf } from './render/scene.js';
import { buildAux } from './render/textures.js';
import { linearToLab } from './analysis/color.js';

export const WORK_MAX = 1080;

/** Decode a Blob into a canvas at most WORK_MAX on the long side. */
export async function decodeToCanvas(blob, max = WORK_MAX) {
  const bmp = await createImageBitmap(blob);
  const c = drawPart(bmp, { x: 0, y: 0, w: bmp.width, h: bmp.height }, Math.min(1, max / Math.max(bmp.width, bmp.height)));
  bmp.close?.();
  return c;
}

function drawPart(bmp, part, scale) {
  const c = document.createElement('canvas');
  c.width = Math.round(part.w * scale);
  c.height = Math.round(part.h * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, part.x, part.y, part.w, part.h, 0, 0, c.width, c.height);
  return c;
}

/** The photo as the analysis works on it, with the face in it. Where the head is small: only head, hair and shoulders. */
async function frame(blob, whiteCardPoint) {
  const bmp = await createImageBitmap(blob);
  const whole = drawPart(bmp, { x: 0, y: 0, w: bmp.width, h: bmp.height }, Math.min(1, WORK_MAX / Math.max(bmp.width, bmp.height)));
  let out = { canvas: whole, det: await detectImage(whole) };
  if (out.det) {
    const pts = lmPx(out.det.landmarks, whole.width, whole.height);
    const part = headFrame(pts, await segmentHair(whole).catch(() => null), whole.width, whole.height);
    if (part) {
      const k = bmp.width / whole.width; // cut from the photo in its full size
      const near = drawPart(bmp, { x: part.x * k, y: part.y * k, w: part.w * k, h: part.h * k }, Math.min(1.5, WORK_MAX / (Math.max(part.w, part.h) * k)));
      const det = await detectImage(near);
      if (det) out = { canvas: near, det };
    }
  }
  bmp.close?.();
  // the white card may lie outside of that part, so it is measured before
  return { ...out, card: whiteCardPoint ? cardGains(canvasToImg(whole), whiteCardPoint) : null };
}

export function canvasToImg(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: d.data };
}

export function imgToCanvas(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c;
}

const yieldUi = () => new Promise((r) => setTimeout(r, 0));

/**
 * @param {Blob} blob front photo
 * @param {object} o { whiteCardPoint?: {x,y} in working px, privateMode, history, scannedLevels, onStep(key) }
 */
export async function analyzePhoto(blob, o = {}) {
  const t0 = performance.now();
  const timings = {};
  let last = t0;
  let lastKey = null;
  const step = (key) => {
    const now = performance.now();
    if (lastKey) timings[lastKey] = Math.round(now - last);
    last = now;
    lastKey = key;
    if (key) (o.onStep || (() => {}))(key);
  };
  step('face');
  const { canvas, det, card } = await frame(blob, o.whiteCardPoint);
  const raw = canvasToImg(canvas);
  if (!det) throw Object.assign(new Error('no-face'), { code: 'no-face' });
  await yieldUi();

  step('hair');
  let seg = await segmentImage(canvas);
  const ptsRaw = lmPx(det.landmarks, canvas.width, canvas.height);
  const labelsFull = resampleLabels(seg.labels, seg.width, seg.height, canvas.width, canvas.height);
  let selfTest = classSelfTest(labelsFull, canvas.width, canvas.height, ptsRaw);
  if (!selfTest) {
    // classes scrambled (mediapipe #6142): rebuild on the CPU delegate and retry once
    await fallbackToCpu();
    seg = await segmentImage(canvas);
    selfTest = classSelfTest(resampleLabels(seg.labels, seg.width, seg.height, canvas.width, canvas.height), canvas.width, canvas.height, ptsRaw);
  }
  const hair = await segmentHair(canvas).catch(() => null);
  await yieldUi();

  step('color');
  const calibration = card || grayWorldGains(raw, labelsFull);
  const img = applyGains(raw, calibration.gains);
  await yieldUi();

  step('level');
  const { profile, renderData } = buildProfile({
    img,
    landmarks: det.landmarks,
    pose: det.pose,
    seg,
    hair,
    calibration,
    history: o.history,
    scannedLevels: o.scannedLevels,
  });
  renderData.light = readScene(img.data, img.width, img.height, faceLight(img.data, img.width, img.height, renderData.pts));
  renderData.side = sideLight(img.data, img.width, img.height, renderData.pts);
  renderData.skinColor = skinOf(img.data, img.width, img.height, renderData.pts);
  const tone = toneOf(img, renderData.alpha);
  renderData.hairSpread = tone?.spread;
  renderData.parting = partingOf(renderData.pts);
  renderData.hairLab = tone ? linearToLab(tone.color) : renderData.zones?.midLab; // own colour for a hairstyle without a new shade
  await yieldUi();

  step('age');
  const faceCrop = cropFace(canvas, renderData.pts);
  profile.ageBand = await estimateAge(faceCrop);

  step('preview');
  // display image: calibrated, background blurred in Private Mode
  let display = img.data;
  if (o.privateMode !== false) {
    const mask = feather(personMask(renderData.labels, renderData.alpha), img.width, img.height, Math.max(2, Math.round(img.width / 300)));
    display = compositePrivate(img.data, blurredBackground(imgToCanvas(img), mask, img.width, img.height), mask);
  }
  // render textures take a moment; Profile can open first and they are built right after (deferAux)
  const aux = o.deferAux ? null : buildAux(renderData, profile.scale.mmPerPx);
  step(null);
  const ms = Math.round(performance.now() - t0);
  return {
    profile,
    renderData,
    aux,
    display: { width: img.width, height: img.height, data: display },
    diagnostics: { ms, timings, selfTest, calibration: calibration.source, scaleConfidence: profile.scale.confidence },
  };
}

/** Own colour and light-dark range of the hair, measured on a small copy like in the live mirror. */
function toneOf(img, alpha) {
  const w = 96;
  const h = Math.max(8, Math.round((w * img.height) / img.width));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(imgToCanvas(img), 0, 0, w, h);
  const at = (u, v) => alpha[Math.floor(((v + 0.5) / h) * img.height) * img.width + Math.floor(((u + 0.5) / w) * img.width)];
  return hairTone(x.getImageData(0, 0, w, h).data, w, h, at);
}

function cropFace(canvas, pts) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.max(0, Math.min(...xs) - 20);
  const y0 = Math.max(0, Math.min(...ys) - 30);
  const w = Math.min(canvas.width - x0, Math.max(...xs) - x0 + 20);
  const h = Math.min(canvas.height - y0, Math.max(...ys) - y0 + 20);
  const c = document.createElement('canvas');
  c.width = 224;
  c.height = 224;
  c.getContext('2d').drawImage(canvas, x0, y0, w, h, 0, 0, 224, 224);
  return c;
}

/** Build the deferred render textures for an analysis result (returns a new result object). */
export function withRenderAux(result) {
  if (result.aux) return result;
  return { ...result, aux: buildAux(result.renderData, result.profile.scale.mmPerPx) };
}

/** Private-blurred version of an extra shot (left/right/back) for display only. */
export async function privateDisplay(blob, privateMode = true) {
  const canvas = await decodeToCanvas(blob);
  if (!privateMode) return canvas;
  try {
    const seg = await segmentImage(canvas);
    const img = canvasToImg(canvas);
    const labels = resampleLabels(seg.labels, seg.width, seg.height, img.width, img.height);
    const mask = feather(personMask(labels, null), img.width, img.height, 3);
    return imgToCanvas({ width: img.width, height: img.height, data: compositePrivate(img.data, blurredBackground(canvas, mask, img.width, img.height), mask) });
  } catch {
    paintBackground(canvas.getContext('2d'), canvas, null, canvas.width, canvas.height); // nothing sharp may show
    return canvas;
  }
}
