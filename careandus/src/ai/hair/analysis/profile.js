// Builds the HairProfile (PRD 5.9) from one calibrated front photo and the model outputs.
// Pure function of its inputs, so it is unit-testable without MediaPipe.
import { boxMean, imageToLab, gray, guidedFilter, resample, resampleLabels, downscale, lmPx } from './imageOps.js';
import { computeScale } from './scale.js';
import { faceShape } from './faceShape.js';
import { sampleSkin, skinFromSamples, cheekBalance, contrastBand } from './skinTone.js';
import { eyeColor } from './eyes.js';
import { rootDistanceField } from './rootField.js';
import { hairZones, regrowthCm } from './hairLevel.js';
import { greyPercent } from './grey.js';
import { structureTensor, strandsAlong, classifyTexture, density } from './texture.js';
import { measureLength } from './length.js';
import { findParting } from './parting.js';

export const PROFILE_VERSION = 1;

/**
 * Where the hair segmenter may add to the class map: on the background (flying strands) and next to hair. Alone it
 * takes a full beard, black clothes and dark glasses for hair; the class map tells them apart.
 * @param {{width:number, height:number, labels:ArrayLike<number>, hairConf:Float32Array}} seg
 * @param {number} cm px per cm in the class map
 */
export function mayBeHair({ width, height, labels, hairConf }, cm) {
  const r = Math.max(1, Math.round(cm * 0.6));
  const near = boxMean(boxMean(hairConf, width, height, r), width, height, r);
  return near.map((v, i) => (labels[i] === 0 ? 1 : ramp(0.03, 0.25, v)));
}

/** Combine the multiclass hair confidence and the hair segmenter, then refine with a guided filter. */
export function refineHairAlpha({ img, seg, hair, face }) {
  const { width: w, height: h } = img;
  let coarse = new Float32Array(w * h);
  if (seg?.hairConf) coarse = resample(seg.hairConf, seg.width, seg.height, w, h);
  if (hair?.conf) {
    const h2 = resample(hair.conf, hair.width, hair.height, w, h);
    const may = seg?.hairConf && seg.labels ? resample(mayBeHair(seg, face ? (face.cm * seg.height) / h : 3), seg.width, seg.height, w, h) : null;
    for (let i = 0; i < coarse.length; i += 1) {
      const more = h2[i] * (may ? may[i] : 1);
      coarse[i] = Math.max(coarse[i] * 0.6 + more * 0.4, Math.min(coarse[i], more) * 1.2);
    }
  }
  if (face) skinStays(coarse, face);
  const g = gray(img);
  const r = Math.max(4, Math.round(Math.min(w, h) * 0.008));
  const alpha = guidedFilter(g, coarse, w, h, r, 2e-3);
  // the filter pulls every dark line that touches the hair back in, an eyebrow too
  return face ? skinStays(alpha, face) : alpha;
}

// eyebrows from their outer end inwards, and eyelids
const BROWS = [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55], [300, 293, 334, 296, 336], [276, 283, 282, 295, 285]];
const LIDS = [[33, 160, 158, 133], [33, 144, 153, 133], [263, 387, 385, 362], [263, 373, 380, 362]];
const ramp = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * What the class map knows about the face.
 * @param {ArrayLike<number>} labels class per pixel, 3 = skin of the face and the ears
 * @param {number[][]} pts face landmarks in px
 * @returns {ReturnType<typeof faceZones>}
 */
export function faceSkin(labels, pts, w, h) {
  // the class map is coarse: its edge is only trusted about one of its cells further in
  const map = new Float32Array(w * h);
  for (let i = 0; i < map.length; i += 1) map[i] = labels[i] === 3 ? 1 : 0;
  return faceZones(boxMean(map, w, h, Math.max(1, Math.round(Math.max(w, h) / 256))), pts, w, h);
}

/**
 * The same from a soft map.
 * @param {Float32Array} skin how sure it is that a pixel is skin of the face, 0..1
 * @param {Float32Array} [hair] live: how sure it is that a pixel is hair
 * @returns {{cm:number, skin:Float32Array, ear:Float32Array, line:Float32Array}|null} skin, ear, eyebrows and lashes per pixel, 0..1
 */
export function faceZones(skin, pts, w, h, hair) {
  const [top, chin] = [pts[10], pts[152]];
  const tall = Math.hypot(top[0] - chin[0], top[1] - chin[1]);
  if (tall < 20) return null;
  const cm = tall / 18;
  const up = [(top[0] - chin[0]) / tall, (top[1] - chin[1]) / tall];
  const ear = new Float32Array(w * h);
  for (const [near, far] of [[pts[234], pts[454]], [pts[454], pts[234]]]) {
    const out = Math.sign((near[0] - far[0]) * -up[1] + (near[1] - far[1]) * up[0]) || 1;
    const R = 6 * cm;
    within([near], R, w, h, (x, y, i) => {
      if (skin[i] < 0.5) return;
      const [dx, dy] = [x - near[0], y - near[1]];
      const high = (dx * up[0] + dy * up[1]) / cm;
      const side = ((dx * -up[1] + dy * up[0]) * out) / cm;
      const zone = ramp(-0.6, 0, side) * (1 - ramp(5, 6, side)) * ramp(-5, -4.2, high) * (1 - ramp(2.8, 3.8, high));
      ear[i] = Math.max(ear[i], zone * ramp(0.5, 0.95, skin[i]));
    });
  }
  // eyebrows and lashes, where nothing lies over them
  const line = new Float32Array(w * h);
  for (const ids of [...BROWS, ...LIDS]) {
    const at = ids.map((id) => pts[id]);
    // the live network is not sure that the end of a brow is skin: enough when it is no hair, up to where the brow ends
    const brow = hair && BROWS.includes(ids);
    const [end, start] = [at[0], at[at.length - 1]];
    const long = Math.hypot(end[0] - start[0], end[1] - start[1]) || 1;
    const past = (x, y) => ((x - end[0]) * (end[0] - start[0]) + (y - end[1]) * (end[1] - start[1])) / long / cm;
    within(at, 0.8 * cm, w, h, (x, y, i) => {
      const free = Math.max(ramp(0.3, 0.7, skin[i]), brow ? (1 - ramp(0.3, 0.6, hair[i])) * (1 - ramp(0, 0.3, past(x, y))) : 0);
      if (!free) return;
      let d = Infinity;
      for (let k = 1; k < at.length; k += 1) {
        const [a, b] = [at[k - 1], at[k]];
        const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
        d = Math.min(d, Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t));
      }
      line[i] = Math.max(line[i], (1 - ramp(0.45, 0.8, d / cm)) * free);
    });
  }
  return { cm, skin, ear, line };
}

function within(points, R, w, h, visit) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.max(0, Math.floor(Math.min(...xs) - R)), Math.min(w - 1, Math.ceil(Math.max(...xs) + R))];
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(...ys) - R)), Math.min(h - 1, Math.ceil(Math.max(...ys) + R))];
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) visit(x, y, y * w + x);
}

/**
 * Three places where the hair mask runs over the face and a new colour would show at once: inside the ear, at the
 * outer end of an eyebrow and at the lashes. Where the class map says skin, only what the hair networks are really
 * sure of stays hair (a fringe over the brow, for example).
 * @param {Float32Array} mask 0..1, changed in place
 * @param {ReturnType<typeof faceZones>} face
 */
export function skinStays(mask, { ear, line }) {
  for (let i = 0; i < mask.length; i += 1) {
    const share = Math.max(ear[i], line[i]);
    if (share > 0) mask[i] *= 1 - share * (1 - ramp(0.5, 0.9, mask[i]));
  }
  return mask;
}

/**
 * A beard keeps its own colour. The live network takes the lower part of a full beard for hair now and then. When no hair
 * hangs down beside the face, between nose and mouth, there is none below either, so what it sees there is beard.
 * @param {Float32Array} mask 0..1, changed in place
 * @param {number[][]} pts face landmarks in px
 */
export function beardStays(mask, pts, w, h) {
  const [top, chin, left, right] = [pts[10], pts[152], pts[234], pts[454]];
  const tall = Math.hypot(top[0] - chin[0], top[1] - chin[1]);
  const half = Math.hypot(left[0] - right[0], left[1] - right[1]) / 2 / tall; // half the width of the face
  if (tall < 20 || half < 0.15) return mask;
  const up = [(top[0] - chin[0]) / tall, (top[1] - chin[1]) / tall];
  const mid = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
  const place = (x, y) => [((x - mid[0]) * -up[1] + (y - mid[1]) * up[0]) / tall, ((x - chin[0]) * up[0] + (y - chin[1]) * up[1]) / tall];
  const sum = [0, 0];
  const n = [0, 0];
  within([mid, chin], (half + 0.3) * tall, w, h, (x, y, i) => {
    const [side, high] = place(x, y);
    const out = Math.abs(side) - half;
    if (high < 0.2 || high > 0.42 || out < 0.06 || out > 0.25) return;
    const k = side > 0 ? 1 : 0;
    sum[k] += mask[i];
    n[k] += 1;
  });
  const hangs = Math.max(sum[0] / (n[0] || 1), sum[1] / (n[1] || 1));
  const short = 1 - ramp(0.05, 0.2, hangs);
  if (!short || !n[0] || !n[1]) return mask;
  within([chin], (half + 0.4) * tall, w, h, (x, y, i) => {
    if (!mask[i]) return;
    const [side, high] = place(x, y);
    mask[i] *= 1 - short * (1 - ramp(0.24, 0.32, high)) * ramp(-0.45, -0.35, high) * (1 - ramp(half + 0.06, half + 0.12, Math.abs(side)));
  });
  return mask;
}

/** Class self-test (mediapipe #6142): the nose tip must be face-skin, the chin area not background. */
export function classSelfTest(labels, w, h, pts) {
  const at = (p) => labels[Math.max(0, Math.min(h - 1, Math.round(p[1]))) * w + Math.max(0, Math.min(w - 1, Math.round(p[0])))];
  const nose = at(pts[1]);
  const cheekL = at(pts[50]);
  const cheekR = at(pts[280]);
  const skinVotes = [nose, cheekL, cheekR].filter((c) => c === 3).length;
  return skinVotes >= 2;
}

/**
 * @param {object} p
 * @param {{width:number,height:number,data:Uint8ClampedArray}} p.img calibrated RGBA
 * @param {Array<{x:number,y:number,z:number}>} p.landmarks normalized
 * @param {{yaw:number,pitch:number,roll:number}} p.pose
 * @param {{width:number,height:number,labels:Uint8Array,hairConf:Float32Array}} p.seg
 * @param {{width:number,height:number,conf:Float32Array}|null} p.hair
 * @param {{gains:number[], source:string}} p.calibration
 * @param {object} [p.age]
 * @param {object} [p.history]
 * @param {Record<number, number[]>} [p.scannedLevels]
 */
export function buildProfile({ img, landmarks, pose = { yaw: 0 }, seg, hair, calibration, age, history, scannedLevels, capturedAt = new Date() }) {
  const { width: w, height: h } = img;
  const n = w * h;
  const pts = lmPx(landmarks, w, h);
  const labels = resampleLabels(seg.labels, seg.width, seg.height, w, h);
  const face = faceSkin(labels, pts, w, h);
  const alpha = refineHairAlpha({ img, seg, hair, face });
  const lab = imageToLab(img);

  const scale = computeScale(pts, pose.yaw);
  const shape = faceShape(pts, labels, w, h);
  const skinSamples = sampleSkin(lab, labels, w, h, pts);
  const skin = skinFromSamples(skinSamples.all, { whiteCard: calibration?.source === 'card' }) || {
    lab: [60, 12, 18], ita: 20, mst: 5, undertone: 'neutral', confidence: 0.2,
  };
  const eyes = eyeColor(lab, w, h, pts);

  // root field on a half-resolution grid for speed
  const k = w * h > 900000 ? 2 : 1;
  const aSmall = k > 1 ? downscale(alpha, w, h, k) : { data: alpha, width: w, height: h };
  const lSmall = k > 1 ? resampleLabels(labels, w, h, aSmall.width, aSmall.height) : labels;
  const eyeY = Math.min(pts[33][1], pts[263][1]) / k;
  // the crown lies a third of a face above the forehead; hair standing up higher (afro, bun, quiff) grows from there
  const skullY = (pts[10][1] - 0.36 * Math.abs(pts[152][1] - pts[10][1])) / k;
  const field = rootDistanceField(aSmall.data, lSmall, aSmall.width, aSmall.height, { eyeY, midX: pts[10][0] / k, skullY });
  const r = k > 1 ? resample(field.r, aSmall.width, aSmall.height, w, h) : field.r;
  const distSmall = field.dist;
  const distPx = k > 1 ? resample(distSmall.map((d) => (d < 0 ? -1 : d * k)), aSmall.width, aSmall.height, w, h) : distSmall;
  const maxDistPx = field.maxDist * k;

  const zones = hairZones(lab, alpha, r, n, scannedLevels);
  const regrowth = regrowthCm(zones.profileL, maxDistPx, scale.mmPerPx);
  const grey = greyPercent(lab, alpha, distPx, n, { naturalL: Number.isFinite(zones.rootLowL) ? zones.rootLowL : zones.rootL, mmPerPx: scale.mmPerPx, width: w, height: h });

  // texture on a quarter-res L map
  const lq = downscale(lab.L, w, h, 2);
  const aq = downscale(alpha, w, h, 2);
  const along = strandsAlong(lq.data, structureTensor(lq.data, lq.width, lq.height, 3).coherence, aq.data, lq.width, lq.height);
  // strand flow for the renderer: a wider tensor (smoother orientation) than the texture estimate
  const st = structureTensor(lq.data, lq.width, lq.height, Math.max(6, Math.round(lq.width / 60)));
  const faceTall = Math.hypot(pts[10][0] - pts[152][0], pts[10][1] - pts[152][1]) || 1;
  const part = findParting({
    angle: st.angle, coherence: st.coherence, alpha: aq.data, w: lq.width, h: lq.height,
    top: [pts[10][0] / 2, pts[10][1] / 2], up: [(pts[10][0] - pts[152][0]) / faceTall, (pts[10][1] - pts[152][1]) / faceTall], cm: faceTall / 36,
  });
  // strand-flow prior: strands radiate from the crown and hang down below the jaw. Dark hair has weak
  // gradients, so low-coherence pixels lean on the prior (orientation blend on doubled angles).
  const faceLenPx = Math.max(1, pts[152][1] - pts[10][1]);
  const crown = [pts[10][0] / 2, (pts[10][1] - faceLenPx * 0.35) / 2];
  const jawQ = ((pts[172][1] + pts[397][1]) / 2) / 2;
  for (let y = 0; y < lq.height; y += 1) {
    for (let x = 0; x < lq.width; x += 1) {
      const i = y * lq.width + x;
      if (aq.data[i] < 0.3) continue;
      let prior = Math.atan2(y - crown[1], x - crown[0]);
      const down = Math.max(0, Math.min(1, (y - jawQ) / (faceLenPx * 0.25)));
      prior = Math.atan2(Math.sin(prior) * (1 - down) + down, Math.cos(prior) * (1 - down));
      const c = st.coherence[i];
      const wData = 0.85 * Math.max(0, Math.min(1, (c - 0.2) / 0.45));
      const cx = wData * Math.cos(2 * st.angle[i]) + (1 - wData) * Math.cos(2 * prior);
      const sy = wData * Math.sin(2 * st.angle[i]) + (1 - wData) * Math.sin(2 * prior);
      st.angle[i] = 0.5 * Math.atan2(sy, cx);
    }
  }
  const faceW = Math.hypot(pts[234][0] - pts[454][0], pts[234][1] - pts[454][1]);
  let topY = 0;
  for (let y = 0; y < h; y += 1) {
    if (alpha[y * w + Math.round(pts[10][0])] > 0.5) {
      topY = y;
      break;
    }
  }
  const dens = density(lab, alpha, labels, w, h, { midX: pts[10][0], topY, faceW, skinLab: skin.lab, mmPerPx: scale.mmPerPx });
  const faceLen = Math.max(1, shape.measures.faceLength);
  const len = measureLength({ alpha, dist: distPx, labels, w, h, pts, mmPerPx: scale.mmPerPx, faceLen });
  const short = len.lengthBand === 'very-short';
  const tex = classifyTexture(along, short);

  const profile = {
    version: PROFILE_VERSION,
    capturedAt: new Date(capturedAt).toISOString(),
    scale: { mmPerPx: scale.mmPerPx ? Math.round(scale.mmPerPx * 1000) / 1000 : null, source: scale.source, confidence: scale.confidence },
    faceShape: { top: shape.top, scores: shape.scores },
    skin: { ita: skin.ita, mst: skin.mst, undertone: skin.undertone, confidence: skin.confidence, lab: skin.lab },
    eyes: { color: eyes.color, confidence: eyes.confidence },
    contrast: contrastBand(zones.rootL, skin.lab[0]),
    ageBand: age || { band: null, source: 'chips', confidence: 0 },
    hair: {
      rootLevel: zones.rootLevel,
      midLevel: zones.midLevel,
      endsLevel: zones.endsLevel,
      flags: zones.flags,
      regrowthCm: regrowth,
      greyPct: grey.pct,
      texture: tex.texture,
      textureConfidence: tex.confidence,
      density: dens.density,
      lengthBand: len.lengthBand,
      lengthCm: len.lengthCm,
      warmth: zones.warmth,
    },
    history: history || { henna: 'none', recentColor: 'none', bleach: false, chemical: false },
    calibration: { whiteCard: calibration?.source === 'card', gains: (calibration?.gains || [1, 1, 1]).map((g) => Math.round(g * 100) / 100) },
    overrides: {},
  };

  // Everything the renderer needs stays on the device, never in the profile.
  const renderData = {
    width: w,
    height: h,
    alpha,
    r,
    distPx,
    maxDistPx,
    labels,
    ear: face?.ear,
    line: face?.line,
    skin: face?.skin,
    lab,
    pts,
    pose,
    flow: st.angle,
    flowW: lq.width,
    flowH: lq.height,
    part,
    curl: short ? 0 : 1 - ramp(0.55, 0.78, along),
    coil: short ? 1 - ramp(0.45, 0.6, along) : 1 - ramp(0.38, 0.46, along),
    cropped: short,
    along,
    zones,
    topY,
    tipY: len.tipY,
    shoulderY: len.shoulderY,
    hairlineY: shape.measures.hairlineY,
    cheekDiff: cheekBalance(skinSamples),
    skinLab: skin.lab,
  };
  return { profile, renderData };
}

/** Apply the stylist's one-tap overrides to a profile (overrides are recorded). */
export function applyOverride(profile, path, value) {
  const next = structuredClone(profile);
  const keys = path.split('.');
  let o = next;
  for (let i = 0; i < keys.length - 1; i += 1) o = o[keys[i]];
  o[keys[keys.length - 1]] = value;
  next.overrides = { ...next.overrides, [path]: value };
  return next;
}

/** The labels-only subset saved to Firestore (with consent). Raw ratios and calibration stay on the device. */
export function profileLabels(profile) {
  return {
    profile: {
      faceShape: profile.faceShape.top,
      mst: profile.skin.mst,
      undertone: profile.skin.undertone,
      eyes: profile.eyes.color,
      ageBand: profile.ageBand?.band || null,
    },
    hair: {
      rootLevel: profile.hair.rootLevel,
      endsLevel: profile.hair.endsLevel,
      greyPct: profile.hair.greyPct,
      texture: profile.hair.texture,
      density: profile.hair.density,
      lengthBand: profile.hair.lengthBand,
    },
  };
}
