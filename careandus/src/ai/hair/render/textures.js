// Precomputes the renderer's auxiliary textures from the on-device analysis (once per photo).
// Everything stays in memory on this device.
import { boxMean, downscale, resample, resampleLabels } from '../analysis/imageOps.js';
import { faceReach } from '../style/fit.js';
import { cellNoise, drawOut, makeRng, ownStrands, patches, rankNormalize, resampleFlow, ribbons, scatterCoils, smoothNoise, windCurls } from './strands.js';
import { smooth, spread, techniqueZones } from './zones.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** For every pixel the index of the nearest one where `isSource(i)` is true (-1 when there is none at all). */
export function nearestOf(w, h, isSource) {
  const from = new Int32Array(w * h).fill(-1);
  const d = new Float32Array(w * h).fill(1e9);
  for (let i = 0; i < w * h; i += 1) {
    if (isSource(i)) {
      from[i] = i;
      d[i] = 0;
    }
  }
  const ask = (i, j, step) => {
    if (d[j] + step < d[i]) {
      d[i] = d[j] + step;
      from[i] = from[j];
    }
  };
  for (const way of [1, -1]) {
    for (let k = 0; k < w * h; k += 1) {
      const i = way > 0 ? k : w * h - 1 - k;
      const x = i % w;
      const y = (i - x) / w;
      const back = way > 0 ? x > 0 : x < w - 1;
      const fore = way > 0 ? x < w - 1 : x > 0;
      if (back) ask(i, i - way, 1);
      if (way > 0 ? y > 0 : y < h - 1) {
        ask(i, i - way * w, 1);
        if (back) ask(i, i - way * w - way, Math.SQRT2);
        if (fore) ask(i, i - way * w + way, Math.SQRT2);
      }
    }
  }
  return from;
}

function pack(channels, n) {
  const out = new Uint8Array(n * 4);
  for (let c = 0; c < 4; c += 1) {
    const ch = channels[c];
    if (!ch) continue;
    for (let i = 0; i < n; i += 1) out[i * 4 + c] = Math.round(clamp01(ch[i]) * 255);
  }
  return out;
}

/** The four strand maps: fine fibres, foil ribbons, chunky ribbons, broad sweep. All 0..1, every value equally frequent. */
function strandMaps(rd, { w, h, k, cm, hair, scale, goOn }) {
  const near = boxMean(hair, w, h, Math.max(2, Math.round(0.5 * cm)));
  const inside = (i) => near[i] > 0.02; // a little further than the mask: strands stand out over its edge
  const flow = (r) => (rd.flow ? resampleFlow(rd.flow, rd.flowW, rd.flowH, w, h, r) : new Float32Array(w * h).fill(Math.PI / 2));
  const wound = flow(0);
  const curl = rd.curl || 0;
  const coil = rd.coil || 0;
  if (curl > 0.02) windCurls(wound, w, h, curl * (1 - coil), cm);
  if (coil > 0.02) scatterCoils(wound, w, h, coil, cm);
  const rng = makeRng(1234567);
  const rank = (m) => rankNormalize(m, inside);
  if (rd.cropped) {
    // single hairs of a few millimetres, no strands
    const steps = Math.max(2, Math.round(0.3 * cm));
    return [1, 1, 2].map((cell) => rank(drawOut(cellNoise(w, h, cell, rng), wound, w, h, inside, steps))).concat([rank(smoothNoise(w, h, w * 0.07, rng))]);
  }
  const steps = Math.min(Math.round(22 * scale), coil > 0.02 ? Math.round((0.5 + 2 * (1 - coil)) * cm) : Infinity);
  const fibres = drawOut(cellNoise(w, h, Math.max(1, (2 * scale) / k), rng), wound, w, h, inside, Math.max(2, steps));
  const fine = rank(drawOut(fibres, wound, w, h, inside, 2)); // the second walk takes the beads off

  // foils follow the lock as a whole, and the light strands the photo shows
  const calm = flow(Math.round(0.35 * cm));
  const own = ownStrands(downscale(rd.lab.L, rd.width, rd.height, k).data, w, h, (i) => hair[i] > 0.6, cm);
  const o = { angle: calm, w, h, inside, rng };
  let maps = [
    ribbons({ ...o, own: curl > 0.5 ? null : own.light, width: (0.28 + 0.35 * curl) * cm, long: (14 - 7 * curl) * cm, even: Math.round(2.2 * cm) }),
    ribbons({ ...o, own: curl > 0.5 ? null : own.light, width: (0.95 + 0.25 * curl) * cm, long: (16 - 8 * curl) * cm, even: Math.round(4.5 * cm) }),
    ribbons({ ...o, own: null, width: 3.2 * cm, long: 9 * cm, even: Math.round(12 * cm) }),
  ];
  if (coil > 0.02) {
    // coils hide where a strand comes from: small tufts instead of ribbons
    const spots = [0.35, 0.8, 4].map((c) => patches(w, h, c * cm, inside, rng));
    maps = maps.map((m, j) => rank(m.map((v, i) => v + (spots[j][i] - v) * coil)));
  }
  if (curl > 0.02) {
    // nobody can invent better curls than the ones in the photo: the light ones take the colour, the gaps stay dark
    // (where the photo is plain black, tufts of the same size stand in for them)
    const tufts = patches(w, h, 0.45 * cm, inside, rng);
    const curls = (i) => tufts[i] + own.seen[i] * (0.5 + 0.5 * own.light[i] - tufts[i]);
    const mix = (m, share, soft) => rank(m.map((v, i) => v + share * curl * (curls(i) - v))).map((v) => 0.5 + (v - 0.5) * (1 - soft));
    const soft = 0.2 * curl + 0.3 * coil;
    return [rank(fine.map((v, i) => v + 0.85 * curl * own.seen[i] * (0.5 + 0.5 * own.light[i] - v))), ...[0.5, 0.35, 0].map((share, j) => goOn(mix(maps[j], share, j < 2 ? soft : 0)))];
  }
  return [fine, ...maps.map(goOn)];
}

/**
 * @param {object} rd renderData from analysis/profile.js
 * @param {number} mmPerPx
 * @returns {{width, height, aux1, aux2, aux3, aux4, hairMeanL, hairTall, maxCm, light, side, skinColor, hairSpread, parting, curl, fray}}
 */
export function buildAux(rd, mmPerPx) {
  const { width: w, height: h, alpha, r, lab, labels, pts } = rd;
  const n = w * h;
  const pxPerCm = mmPerPx ? 10 / mmPerPx : w / 40;
  const scale = Math.max(w, h) / 1080;

  let sumL = 0;
  let cntL = 0;
  for (let i = 0; i < n; i += 1) {
    if (alpha[i] > 0.6) {
      sumL += lab.L[i];
      cntL += 1;
    }
  }
  const hairMeanL = cntL ? sumL / cntL : 30;

  // geometry
  const chinY = pts[152][1];
  const hairlineY = rd.hairlineY ?? pts[10][1];
  const topY = rd.topY ?? 0;
  const tipY = rd.tipY || h;
  const hairH = Math.max(1, tipY - topY);
  const jawY = (pts[172][1] + pts[397][1]) / 2;

  // everything below is worked out at half size
  const k = 2;
  const hw = Math.floor(w / k);
  const hh = Math.floor(h / k);
  const cm = pxPerCm / k;
  const hair = downscale(alpha, w, h, k).data;
  const small = resampleLabels(labels, w, h, hw, hh);
  const px = ([x, y]) => [x / k, y / k];
  const dFace = spread(Float32Array.from(small, (c) => (c === 3 ? 0 : Infinity)), hw, hh);
  const dEdge = spread(hair.map((a) => (a < 0.4 ? 0 : Infinity)), hw, hh);
  const flow = rd.flow ? resampleFlow(rd.flow, rd.flowW, rd.flowH, hw, hh) : new Float32Array(hw * hh).fill(Math.PI / 2);
  const zones = techniqueZones({
    hair, labels: small, ear: rd.ear && downscale(rd.ear, w, h, k).data, angle: flow, w: hw, h: hh,
    at: { top: px(pts[10]), chin: px(pts[152]), brow: px(pts[168]), jawY: jawY / k, reach: faceReach(pts.map(px)) }, tipY: tipY / k, cm, part: rd.part || 0, curl: rd.curl || 0,
  });
  // two sides, two colours: a strand that crosses the middle has only one of them, the one of the side it mostly lies on
  const lock = rd.flow ? resampleFlow(rd.flow, rd.flowW, rd.flowH, hw, hh, Math.round(0.35 * cm)) : flow;
  const crossing = drawOut(zones.side, lock, hw, hh, (i) => hair[i] > 0.4, Math.round((4 * cm) / 3), 3);
  const curls = Math.max(rd.curl || 0, rd.coil || 0);
  const tufts = smoothNoise(hw, hh, Math.max(2, 1.1 * cm), makeRng(97531)); // curls part around whole tufts, not along a ruler
  const sides = zones.side.map((v, i) => crossing[i] + (clamp01(0.5 + 3.5 * (v - 0.5 + 0.9 * (tufts[i] - 0.5))) - crossing[i]) * curls);
  const outer = new Float32Array(hw * hh);
  const hijabVisible = new Float32Array(hw * hh);
  for (let y = 0; y < hh; y += 1) {
    const above = (hairlineY / k - y) / cm;
    const below = (y - chinY / k) / cm;
    const inBand = (1 - smooth(1, 4, above)) * (1 - smooth(5, 10, below));
    for (let x = 0; x < hw; x += 1) {
      const i = y * hw + x;
      const d = dFace[i] / cm;
      outer[i] = 0.35 + 0.65 * Math.max(inBand * (1 - smooth(1.5, 3.5, d)), 1 - smooth(0.5, 4, dEdge[i] / cm));
      // shayla worn loosely: front hair around the hairline and temples stays visible down to the jaw
      hijabVisible[i] = (1 - smooth(2, 3.5, d)) * (1 - smooth(jawY, jawY + 2 * pxPerCm, y * k));
    }
  }

  // strands stand out over the edge of the mask: there every map goes on with what the nearest hair has
  const inside = nearestOf(hw, hh, (i) => hair[i] >= 0.6);
  const root = Float32Array.from(r);
  const goOn = (map) => {
    const far = map.map((v, i) => (hair[i] >= 0.6 || inside[i] < 0 ? v : map[inside[i]]));
    const even = boxMean(far, hw, hh, Math.max(1, Math.round(0.2 * cm))); // copies of one pixel make stripes
    return far.map((v, i) => (hair[i] >= 0.6 ? v : even[i]));
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (alpha[i] >= 0.6) continue;
      const q = inside[Math.min(hh - 1, Math.floor(y / k)) * hw + Math.min(hw - 1, Math.floor(x / k))];
      if (q >= 0) root[i] = r[Math.floor(q / hw) * k * w + (q % hw) * k];
    }
  }
  const maps = strandMaps(rd, { w: hw, h: hh, k, cm, hair, scale, goOn });
  const up = (map) => resample(map, hw, hh, w, h);

  return {
    width: w,
    height: h,
    aux1: pack([alpha, root, null, up(goOn(outer))], n),
    aux2: pack([rd.ear && rd.line ? rd.ear.map((v, i) => Math.max(v, rd.line[i])) : rd.ear, rd.skin, up(goOn(zones.lower)), up(goOn(hijabVisible))], n),
    aux3: pack(maps.map(up), n),
    aux4: pack([zones.money, zones.partial, zones.roots, sides].map((m) => up(goOn(m))), n),
    hairMeanL,
    maxCm: (rd.maxDistPx * (mmPerPx || 0.1)) / 10,
    hairTall: hairH / h,
    light: rd.light,
    side: rd.side,
    skinColor: rd.skinColor,
    hairSpread: rd.hairSpread,
    parting: rd.parting,
    curl: rd.curl || 0,
    fray: [(rd.cropped ? 0.12 : 0.25 + 0.45 * (rd.curl || 0)) * pxPerCm, rd.cropped ? 0.4 : 1],
  };
}
