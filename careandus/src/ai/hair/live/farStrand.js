// Hair behind the cheek that is turned away. Of a bob or of long hair only a narrow strand shows there, and the network
// takes it for a part of the cheek: it stayed black beside dyed hair. The picture itself knows better: a strip with the
// colour of the hair, right beside the face, that hangs down from the hair and ends before the wall behind it begins.
import { NET } from './hairNet.js';

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];

/** Up and out (towards the cheek that is turned away) as unit vectors, or null when the face is seen from the front. */
export function farSide(pts) {
  const [top, chin, nose] = [pts[10], pts[152], pts[1]];
  const tall = Math.hypot(top[0] - chin[0], top[1] - chin[1]);
  if (tall < 40) return null;
  const up = [(top[0] - chin[0]) / tall, (top[1] - chin[1]) / tall];
  const [a, b] = [pts[234], pts[454]].map((p) => (p[0] - nose[0]) * -up[1] + (p[1] - nose[1]) * up[0]);
  if (Math.min(Math.abs(a), Math.abs(b)) > 0.4 * Math.max(Math.abs(a), Math.abs(b))) return null;
  const away = -Math.sign(Math.abs(a) > Math.abs(b) ? a : b);
  return { tall, up, out: [-up[1] * away, up[0] * away], near: Math.abs(a) > Math.abs(b) ? 50 : 280 };
}

/**
 * Adds that strand to the hair and takes it away from the skin.
 * @param {{hair: Float32Array, face: Float32Array}} seen NET * NET values each, changed in place
 * @param {() => Uint8ClampedArray} picture the NET * NET pixels (RGBA) the network has looked at; only read for a turned head
 * @param {{x,y,w,h}} view the part of the frame they show
 * @param {number[][]} pts face landmarks in px of the frame
 */
export function farStrand(seen, picture, view, pts) {
  const turn = farSide(pts);
  if (!turn) return seen;
  const { tall, up, out, near } = turn;
  const rgba = picture();
  const cell = (x, y) => {
    const [i, j] = [Math.floor(((x - view.x) / view.w) * NET), Math.floor(((y - view.y) / view.h) * NET)];
    return i < 0 || j < 0 || i >= NET || j >= NET ? -1 : j * NET + i;
  };
  const color = (cells) => [0, 1, 2].map((c) => cells.reduce((sum, i) => sum + rgba[i * 4 + c], 0) / cells.length);
  const skin = [near, 195, 5].map((id) => cell(...pts[id])).filter((i) => i >= 0);
  const sure = [];
  for (let i = 0; i < seen.hair.length; i += 1) if (seen.hair[i] > 0.9) sure.push(i);
  if (skin.length < 2 || sure.length < 60) return seen;
  const [hair, face] = [color(sure), color(skin)];
  const like = (i) => gap([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]], hair) < 0.42 * gap(face, hair);
  if (gap(face, hair) < 45) return seen; // light hair beside light skin: the colour does not tell

  // how far the face reaches out, row by row from a little below the chin to the forehead
  const step = (0.7 * Math.max(view.w, view.h)) / NET;
  const chin = pts[152];
  const rows = Math.ceil((1.05 * tall) / step);
  const edge = new Float32Array(rows).fill(-Infinity);
  for (const [x, y] of pts) {
    const k = Math.round(((x - chin[0]) * up[0] + (y - chin[1]) * up[1] + 0.1 * tall) / step);
    const side = (x - chin[0]) * out[0] + (y - chin[1]) * out[1];
    for (let j = Math.max(0, k - 4); j <= Math.min(rows - 1, k + 4); j += 1) edge[j] = Math.max(edge[j], side);
  }

  const spotIn = (k) => {
    const high = k * step - 0.1 * tall;
    return (side) => cell(chin[0] + up[0] * high + out[0] * side, chin[1] + up[1] * high + out[1] * side);
  };
  // from the top down: it begins where the network sees hair, and every row goes on from the row above
  const runs = [];
  for (let k = rows - 1; k >= 0; k -= 1) {
    const last = runs[runs.length - 1];
    if (last && last.k - k > 6) break;
    const spot = spotIn(k);
    const run = edge[k] > -Infinity ? stripe(edge[k], tall, step, spot, like) : null;
    if (!run) continue;
    const [from, to] = run;
    if (last ? from < last.to + 3 * step && to > last.from - 3 * step : seen.hair[spot((from + to) / 2)] > 0.5) runs.push({ k, from, to });
  }
  if (runs.length < 4) return seen;
  // a row can be hidden by one odd pixel: close such gaps, and let the edge run smoothly
  const around = (i, key) => median(runs.slice(Math.max(0, i - 2), i + 3).map((r) => r[key]));
  const calm = runs.map((r, i) => ({ k: r.k, from: around(i, 'from'), to: around(i, 'to') }));
  calm.forEach((r, i) => {
    const next = calm[i + 1] || r;
    for (let k = r.k; k > next.k || k === r.k; k -= 1) {
      const t = next === r ? 0 : (r.k - k) / (r.k - next.k);
      const spot = spotIn(k);
      for (let side = r.from + (next.from - r.from) * t; side <= r.to + (next.to - r.to) * t; side += step) {
        const c = spot(side);
        if (c < 0) continue;
        seen.hair[c] = Math.max(seen.hair[c], 0.95);
        seen.face[c] = 0;
      }
    }
  });
  return seen;
}

/** The strip of hair colour beside the face in one row: [from, to], or null when there is none or when it does not end. */
function stripe(edge, tall, step, spot, like) {
  let from = null;
  for (let s = edge - 0.08 * tall; s < edge + 0.22 * tall; s += step) {
    const i = spot(s);
    if (i < 0) return null;
    if (like(i)) {
      if (from === null) {
        if (s < edge - 0.08 * tall + 1.5 * step) return null; // dark from inside the face on: a beard
        if (s > edge + 0.08 * tall) return null; // not beside the face
        from = s;
      }
    } else if (from !== null) return s - from > 1.5 * step ? [Math.max(from, edge - 0.045 * tall), s - step] : null;
  }
  return null;
}
