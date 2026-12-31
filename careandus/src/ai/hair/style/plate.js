// The photo without its hair: what lies behind it is filled in once per photo, on this device. A hairstyle that is
// shorter than the own hair needs it, otherwise the own hair would still hang below the new one.
// 1. a network draws what could be there, 2. a second one says what each of those pixels would be (wall, skin or
// clothes), 3. every material is coloured from the real wall, skin or clothes around it. So the drawing only decides
// the shapes; a wrong colour or a lock of invented hair cannot stay.
import { boxMean, resample } from '../analysis/imageOps.js';
import { inpaint, pushPullFill } from '../models/inpaint.js';
import { segmentClasses } from '../models/segmenter.js';
import { HEAD_POINTS, OVAL_COUNT, headFrom } from './fit.js';

const LONG = 640; // long side of the filled picture; it is only seen next to the new hair

const plates = new WeakMap(); // photo pixels -> job, so it goes away together with the photo

// Brows, eyes, nose and mouth: never filled just because hair is near, only where hair really covers them.
const FACE = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 446, 345, 352, 411, 287, 422, 424, 418, 421, 200, 201, 194, 204, 202, 57, 187, 123, 116, 226];

// Parts of the face that are no example for skin colour: brow with eye (both sides) and the lips.
const NOT_SKIN = [
  [70, 63, 105, 66, 107, 55, 193, 245, 128, 121, 120, 119, 118, 117, 111, 35, 124, 46],
  [300, 293, 334, 296, 336, 285, 417, 465, 357, 350, 349, 348, 347, 346, 340, 265, 353, 276],
  [57, 186, 92, 165, 167, 164, 393, 391, 322, 410, 287, 273, 335, 406, 313, 18, 83, 182, 106, 43],
];

// Brow and eye themselves, up to the corner of the eye: beside them a strand over the temple may go.
const EYES = [
  [70, 63, 105, 66, 107, 55, 193, 233, 232, 231, 230, 229, 228, 31, 226, 113, 46],
  [300, 293, 334, 296, 336, 285, 417, 453, 452, 451, 450, 449, 448, 261, 446, 342, 276],
];

// The outline of the face itself, from the forehead round the chin.
const OVAL = HEAD_POINTS.slice(0, OVAL_COUNT).map(([id]) => id);

/** Is (x, y) inside the polygon? */
function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Drops spots that are not part of the hair (a dark button, a shadow on the wall). */
function realHair(most, w, h) {
  const label = new Int32Array(w * h);
  const parts = [];
  const queue = new Int32Array(w * h);
  for (let s = 0; s < w * h; s += 1) {
    if (most[s] <= 0.08 || label[s]) continue;
    const id = parts.length + 1;
    let head = 0;
    let tail = 0;
    let peak = 0;
    queue[tail++] = s;
    label[s] = id;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      peak = Math.max(peak, most[i]);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && !label[j] && most[j] > 0.08) {
          label[j] = id;
          queue[tail++] = j;
        }
      }
    }
    parts.push({ size: tail, peak });
  }
  const biggest = Math.max(0, ...parts.map((p) => p.size));
  const keep = parts.map((p) => p.peak > 0.6 && p.size > biggest * 0.02);
  const hole = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) if (label[i] && keep[label[i] - 1]) hole[i] = 1;
  return hole;
}

/** Distance to the nearest marked pixel, in pixels (straight steps count 1, diagonal ones 1.4). */
function distance(mask, w, h) {
  const d = Float32Array.from(mask, (v) => (v ? 0 : 1e6));
  const near = (i, j, step) => {
    if (d[j] + step < d[i]) d[i] = d[j] + step;
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (x > 0) near(i, i - 1, 1);
      if (y > 0) near(i, i - w, 1);
      if (y > 0 && x > 0) near(i, i - w - 1, 1.4);
      if (y > 0 && x < w - 1) near(i, i - w + 1, 1.4);
    }
  }
  for (let y = h - 1; y >= 0; y -= 1) {
    for (let x = w - 1; x >= 0; x -= 1) {
      const i = y * w + x;
      if (x < w - 1) near(i, i + 1, 1);
      if (y < h - 1) near(i, i + w, 1);
      if (y < h - 1 && x < w - 1) near(i, i + w + 1, 1.4);
      if (y < h - 1 && x > 0) near(i, i + w - 1, 1.4);
    }
  }
  return d;
}

/**
 * 1 where the own hair is or touches, 0 elsewhere. Exported for tests.
 * @param {ArrayLike<number>} alpha hair 0..1 per photo pixel (W x H)
 * @param {number} grow how far around the hair, in pixels of the small picture (w x h)
 * @param {number[][]} [pts] face landmarks in photo pixels
 * @param {Uint8Array} [ears] 1 = a visible ear (w x h), only filled where hair really covers it
 */
export function holeFrom(alpha, W, H, w, h, grow, pts, ears) {
  const most = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.floor((y * H) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h));
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.floor((x * W) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w));
      let m = 0;
      for (let v = y0; v < y1; v += 1) for (let u = x0; u < x1; u += 1) m = Math.max(m, alpha[v * W + u]);
      most[y * w + x] = m;
    }
  }
  const hole = realHair(most, w, h);
  const far = distance(hole, w, h);
  const wide = Uint8Array.from(far, (d) => (d <= grow ? 1 : 0));
  const face = pts ? faceArea(pts, W, H, w, h) : null;
  const eyes = pts ? faceArea(pts, W, H, w, h, EYES) : null;
  for (let i = 0; i < w * h; i += 1) {
    const least = eyes?.[i] ? 0.4 : ears?.[i] ? 0.5 : face?.[i] ? 0.12 : 0;
    if (wide[i] && most[i] < least) wide[i] = 0;
  }
  return wide;
}

/** 1 inside the given parts of the face (w x h); without parts: brows, eyes, nose and mouth together. */
function faceArea(pts, W, H, w, h, parts = [FACE]) {
  const out = new Uint8Array(w * h);
  for (const part of parts) {
    const poly = part.map((id) => [(pts[id][0] * w) / W, (pts[id][1] * h) / H]);
    const ys = poly.map((p) => p[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(h, Math.max(...ys)); y += 1) {
      for (let x = 0; x < w; x += 1) if (inside(poly, x + 0.5, y + 0.5)) out[y * w + x] = 1;
    }
  }
  return out;
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Picture px <-> centimetres on the average head (x right, y up, 0 between the ears).
 * @returns {{to: (x: number, y: number) => number[], from: (X: number, Y: number) => number[], cm: number}} cm = px per centimetre
 */
export function headSpace(pts) {
  const { mx, my, inv, pxPerCm } = headFrom(pts);
  const tx = mx[2] * -2 + mx[3];
  const ty = my[2] * -2 + my[3];
  return {
    to: (x, y) => [inv[0] * (x - tx) + inv[1] * (y - ty), inv[2] * (x - tx) + inv[3] * (y - ty)],
    from: (X, Y) => [mx[0] * X + mx[1] * Y + tx, my[0] * X + my[1] * Y + ty],
    cm: pxPerCm,
  };
}

/**
 * Is the own hair short, so that a short cut can keep its sides? Long hair would hang out below the new cut.
 * @param {Float32Array} alpha hair share per pixel (W x H)
 */
export function ownHairIsShort(alpha, W, H, pts) {
  const head = headSpace(pts);
  const step = Math.max(1, Math.round(W / 160));
  let all = 0;
  let low = 0;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (alpha[y * W + x] < 0.5) continue;
      all += 1;
      if (head.to(x, y)[1] < -5) low += 1;
    }
  }
  return low < all * 0.05;
}

/**
 * Own hair that a new style cannot replace well. 'eye': it hides an eye; what is under it is not in the photo and is not
 * invented. 'long': it hangs far down in front of the body. '': nothing is in the way.
 * @param {Float32Array} alpha hair share per pixel (W x H)
 */
export function hairInTheWay(alpha, W, H, pts) {
  const k = Math.min(1, 200 / W);
  const w = Math.round(W * k);
  const h = Math.round(H * k);
  const at = (x, y) => alpha[Math.min(H - 1, Math.floor((y + 0.5) / k)) * W + Math.min(W - 1, Math.floor((x + 0.5) / k))];
  const eye = EYES.some((part) => {
    const area = faceArea(pts, W, H, w, h, [part]);
    let all = 0;
    let hidden = 0;
    for (let i = 0; i < w * h; i += 1) {
      if (!area[i]) continue;
      all += 1;
      if (at(i % w, Math.floor(i / w)) > 0.5) hidden += 1;
    }
    return hidden > all * 0.25;
  });
  if (eye) return 'eye';
  const head = headSpace(pts);
  let all = 0;
  let low = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (at(x, y) < 0.5) continue;
      all += 1;
      if (head.to((x + 0.5) / k, (y + 0.5) / k)[1] < -32) low += 1;
    }
  }
  return low > all * 0.12 ? 'long' : '';
}

const NECK = 5.6; // half the width of a neck, cm
const SHOULDER = [18, 19]; // where the shoulder is when nothing of it can be seen: cm beside and below the ears

/** Writes a smooth curve between two points into `line`; `sa` and `sb` = px down per px outwards at its ends. */
function curve(line, xa, ya, sa, xb, yb, sb) {
  const side = Math.sign(xb - xa) || 1;
  const dx = Math.abs(xb - xa);
  if (dx < 1) return;
  const dy = yb - ya;
  const long = Math.hypot(dx, dy);
  const [la, lb] = [long / Math.hypot(1, sa), long / Math.hypot(1, sb)];
  let last = Math.round(xa);
  for (let k = 0; k <= 200; k += 1) {
    const t = k / 200;
    const u = 1 - t;
    const go = 3 * u * t * t + t ** 3;
    const x = Math.round(xa + side * (go * dx + u * u * t * la - u * t * t * lb));
    for (let c = last; (x - c) * side >= 0; c += side) if (c >= 0 && c < line.length && (xb - c) * side >= 0) line[c] = ya + go * dy + u * u * t * la * sa - u * t * t * lb * sb;
    if ((x - last) * side > 0) last = x;
  }
}

/**
 * The outline from the neck over the shoulders, one height per column: above it there is only wall. Under the hair it is
 * one curve: it leaves the neck steeply and meets the first piece of shoulder that can be seen at the angle that piece
 * really has. Exported for tests.
 * @param {Float32Array} wall share of wall per pixel (w x h)
 * @returns {Float32Array} y in px, NaN where the line says nothing
 */
export function shoulderLine(wall, hole, w, h, head) {
  const line = new Float32Array(w).fill(NaN);
  const [cx, y0] = head.from(0, -11);
  const first = Math.max(4, Math.round(y0));
  /** Height of the visible outline in one column: wall above, a real pixel below, no hair near it. */
  const seen = (x) => {
    if (x < 0 || x >= w) return NaN;
    for (let y = first; y < h; y += 1) {
      const i = y * w + x;
      if (wall[i] > 0.5) continue;
      return [0, 1, 2, 3, 4].every((d) => !hole[i - d * w]) && wall[i - 4 * w] > 0.5 ? y : NaN;
    }
    return NaN;
  };
  for (const side of [-1, 1]) {
    const x0 = cx + side * NECK * head.cm;
    let x1 = cx + side * SHOULDER[0] * head.cm;
    let y1 = y0 + (SHOULDER[1] - 11) * head.cm;
    let fall = 2; // how steep the outline is at that point, px down per px outwards
    for (let x = Math.round(x0 + side * 2 * head.cm); x >= 0 && x < w && Math.abs(x - cx) < 26 * head.cm; x += side) {
      const y = seen(x);
      if (Number.isNaN(y)) continue;
      x1 = x;
      y1 = y;
      const step = Math.max(2, Math.round(1.5 * head.cm));
      const next = seen(x + side * step);
      fall = Number.isNaN(next) ? 2 : Math.min(3, Math.max(0.15, (next - y) / step));
      break;
    }
    curve(line, x0, y0, 1.55, x1, y1, fall);
    // skin or clothes that can be seen below a strand: the shoulder is at least that high
    let over = 0;
    let at = null;
    for (let x = Math.round(x0 + side * 2 * head.cm); (x1 - x) * side > 0 && x >= 0 && x < w; x += side) {
      for (let y = first; y < line[x]; y += 1) {
        const i = y * w + x;
        if (hole[i] || wall[i] > 0.4) continue;
        if (line[x] - y > over) (over = line[x] - y), (at = [x, y]);
        break;
      }
    }
    if (at && over > 0.3 * head.cm) {
      const y = at[1] - 0.3 * head.cm;
      const slope = Math.min(1.5, Math.max(0.3, (y1 - y) / Math.max(1, Math.abs(x1 - at[0]))));
      curve(line, x0, y0, 1.55, at[0], y, slope * 0.6);
      curve(line, at[0], y, slope * 0.6, x1, y1, fall);
    }
  }
  return line;
}

/**
 * The neckline under the hair. Drawn skin likes to run out onto the shirt; a neckline has only one edge, from the
 * shoulder round to the piece of it that can be seen below the chin. Sides with bare shoulders have none.
 * @returns {(X: number, Y: number) => number} head centimetres -> 0 inside the neckline .. 1 outside it. Exported for tests.
 */
export function neckline(skin, cloth, hole, w, h, head) {
  const real = { mid: new Map(), side: { '-1': [0, 0], 1: [0, 0] } };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (hole[i] || skin[i] + cloth[i] < 0.5) continue;
      const [X, Y] = head.to(x + 0.5, y + 0.5);
      if (Y > -12 || Y < -34) continue;
      const k = cloth[i] > skin[i] ? 1 : 0;
      if (Math.abs(X) < 3.5) {
        const row = Math.round(Y * 2);
        const [a, b] = real.mid.get(row) || [0, 0];
        real.mid.set(row, [a + 1 - k, b + k]);
      } else if (Math.abs(X) > NECK + 2 && Math.abs(X) < 18 && Y > -24) real.side[Math.sign(X)][k] += 1;
    }
  }
  // the first half centimetre below the chin that shows clothes; hidden: a round neck, a hand's breadth deep
  const rows = [...real.mid].filter(([, [a, b]]) => a + b > 2).sort((p, q) => q[0] - p[0]);
  const deep = Math.min(-15, (rows.find(([, [a, b]]) => b > a)?.[0] ?? -38) / 2);
  const bare = [-1, 1].filter((s) => real.side[s][0] > real.side[s][1] * 0.6);
  return (X, Y) => {
    if (bare.includes(Math.sign(X))) return 0;
    const t = Math.min(1, Math.max(0, (-12.5 - Y) / (-12.5 - deep)));
    const wide = (NECK + 2.6) * Math.sqrt(1 - t * t);
    return smooth(-11, -12.5, Y) * smooth(wide - 0.3, wide + 0.4, Math.abs(X)) * (1 - smooth(15, 18, Math.abs(X)));
  };
}

/** 1 .. 0 for drawn skin within 2.5 cm of real skin that lies outside the neckline (a hand, an arm). */
function limbs(flesh, hole, w, h, head, beyond) {
  const real = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (hole[i] || flesh[i] < 0.6) continue;
      const [X, Y] = head.to(x + 0.5, y + 0.5);
      if (beyond(X, Y) > 0.9) real[i] = 1;
    }
  }
  return distance(real, w, h).map((d) => 1 - smooth(1.5, 2.5, d / head.cm));
}

/** One material per pixel under the hair, with an edge one pixel soft: a foggy border looks painted. */
function crisp(share, hole, w, h) {
  const n = w * h;
  const maps = [0, 1, 2].map((c) => {
    const m = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const o = i * 3;
      m[i] = hole[i] ? Number(share[o + c] >= Math.max(share[o], share[o + 1], share[o + 2])) : share[o + c];
    }
    return boxMean(m, w, h, 1);
  });
  for (let i = 0; i < n; i += 1) if (hole[i]) for (let c = 0; c < 3; c += 1) share[i * 3 + c] = maps[c][i];
}

/** Parts of one material that touch no real pixel of it (a lost patch of skin on a shirt) get what surrounds them. */
function noIslands(share, hole, w, h) {
  const n = w * h;
  const what = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const o = i * 3;
    what[i] = share[o] >= share[o + 1] && share[o] >= share[o + 2] ? 0 : share[o + 1] >= share[o + 2] ? 1 : 2;
  }
  const safe = new Uint8Array(n);
  const queue = new Int32Array(n);
  let tail = 0;
  for (let i = 0; i < n; i += 1) if (!hole[i]) (safe[i] = 1), (queue[tail++] = i);
  for (let head = 0; head < tail; head += 1) {
    const i = queue[head];
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < n && !safe[j] && what[j] === what[i]) (safe[j] = 1), (queue[tail++] = j);
    }
  }
  if (tail === n) return share;
  const map = new Uint8ClampedArray(n * 4);
  // together with the soft edge around them, otherwise a ring stays
  const edge = least(Float32Array.from(safe), w, h, Math.max(2, Math.round(w * 0.012)));
  const lost = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    lost[i] = hole[i] && !edge[i] ? 1 : 0;
    for (let c = 0; c < 3; c += 1) map[i * 4 + c] = share[i * 3 + c] * 255;
  }
  const near = pushPullFill({ width: w, height: h, data: map }, lost);
  for (let i = 0; i < n; i += 1) {
    if (!lost[i]) continue;
    const p = [0, 1, 2].map((c) => (near[i * 4 + c] / 255 + 1e-3) ** 3);
    for (let c = 0; c < 3; c += 1) share[i * 3 + c] = p[c] / (p[0] + p[1] + p[2]);
  }
  return share;
}

/**
 * What each pixel is once the hair is gone: `share` = shares of wall, skin and clothes (3 numbers per pixel), `fits` = how
 * far the drawing shows that material too. Exported for tests.
 * @param {Float32Array[]} classes six maps w x h: wall, hair, body skin, face skin, clothes, other things
 * @param {Uint8Array} hole 1 = hair was here
 * @param {{head: ReturnType<typeof headSpace>, face: Uint8Array, ears: Uint8Array}} [person] where the head is, 1 inside
 *   the outline of the face, 1 on a visible ear
 */
export function materials(classes, hole, w, h, person) {
  const [wall, hair, body, face, cloth, other] = classes;
  const n = w * h;
  const known = new Uint8ClampedArray(n * 4);
  const share = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    share[i * 3] = wall[i];
    share[i * 3 + 1] = body[i] + face[i];
    share[i * 3 + 2] = cloth[i] + other[i];
    for (let c = 0; c < 3; c += 1) known[i * 4 + c] = share[i * 3 + c] * 255;
  }
  // where the drawing still shows hair, the materials around it decide
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) open[i] = hole[i] || hair[i] > 0.4 ? 1 : 0;
  const near = pushPullFill({ width: w, height: h, data: known }, open);
  // the drawing proposes, the real materials around the hole can veto it
  const mix = [0, 1, 2].map((c) => {
    const m = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const about = near[i * 4 + c] / 255;
      m[i] = hole[i] ? share[i * 3 + c] * (0.12 + about) + (hair[i] * 0.7 + 0.1) * about : share[i * 3 + c];
    }
    const r = Math.max(1, Math.round(w * 0.011)); // no crumbs smaller than this
    return boxMean(boxMean(m, w, h, r), w, h, r);
  });
  const head = person?.head;
  const line = head ? shoulderLine(wall, hole, w, h, head) : null;
  const flesh = body.map((v, i) => v + face[i]);
  const beyond = head ? neckline(flesh, cloth, hole, w, h, head) : null;
  // a hand or an arm in front of the clothes goes on a little under the hair
  const limb = head ? limbs(flesh, hole, w, h, head, beyond) : null;
  // the face ends at its own outline, with an edge about 3 mm soft
  const soft = head ? Math.max(1, Math.round(0.15 * head.cm)) : 0;
  const oval = head ? boxMean(boxMean(Float32Array.from(person.face), w, h, soft), w, h, soft) : null;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!hole[i]) continue;
      const v = [mix[0][i], mix[1][i], mix[2][i]];
      if (head) {
        const [X, Y] = head.to(x + 0.5, y + 0.5);
        const r = Math.hypot(X / (8.4 - 0.8 * (1 - smooth(-0.5, 4.5, Y))), (Y - 2.5) / 10.3); // the head itself, every hairstyle is bigger
        const high = smooth(-8.5, -6, Y); // above the jaw
        // above the eyes the skull, below them the face as it is in this photo
        const skull = 1 - smooth(0.97, 1.02, r);
        const low = 1 - smooth(-1, 2.5, Y);
        const inn = person.ears[i] ? 1 : Math.max(high * skull * (1 - low), oval[i]);
        const neck = (1 - smooth(-5.5, -4.5, Y)) * smooth(-17, -13, Y) * (1 - smooth(NECK - 0.5, NECK + 0.1, Math.abs(X))) * (1 - inn);
        const out = high * (1 - inn) * (1 - neck); // beside and above the head there is only wall
        v[1] = v[1] * (1 - out) + 2 * inn;
        v[2] *= (1 - out) * (1 - inn);
        v[0] = v[0] * (1 - inn) * (1 - neck) + 2 * out;
        v[1] += v[0] * neck;
        if (line[x] === line[x]) {
          // beside the neck: wall above the line of the shoulder, body below it
          const over = (1 - high) * smooth(-0.35, 0.35, (line[x] - y - 0.5) / head.cm) * (1 - neck) * (1 - inn);
          const under = (1 - high) * (1 - smooth(-0.35, 0.35, (line[x] - y - 0.5) / head.cm)) * smooth(-30, -24, Y);
          v[1] = (v[1] + (v[0] * under * v[1]) / (v[1] + v[2] + 1e-3)) * (1 - over);
          v[2] = (v[2] + (v[0] * under * v[2]) / (v[1] + v[2] + 1e-3)) * (1 - over);
          v[0] = v[0] * (1 - under) + 2 * over;
        }
        const shirt = v[1] * beyond(X, Y) * (1 - inn) * (1 - neck) * (1 - limb[i]);
        v[1] -= shirt;
        v[2] += shirt;
      }
      const p = v.map((q) => q ** 3);
      const sum = p[0] + p[1] + p[2] + 1e-9;
      for (let c = 0; c < 3; c += 1) share[i * 3 + c] = p[c] / sum;
    }
  }
  noIslands(share, hole, w, h);
  crisp(share, hole, w, h);
  // how well the drawing shows the same material: where it shows another one, its colours are no use
  const fits = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const all = wall[i] + body[i] + face[i] + cloth[i] + other[i] + 1e-3;
    fits[i] = (share[i * 3] * wall[i] + share[i * 3 + 1] * (body[i] + face[i]) + share[i * 3 + 2] * (cloth[i] + other[i])) / all;
  }
  return { share, fits };
}

/** The colours that really occur in one material: a coarse table with 16 steps per channel. */
function palette(draft, n, isReal) {
  const table = new Uint32Array(4096);
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    if (!isReal(i)) continue;
    table[((draft[i * 4] >> 4) << 8) | ((draft[i * 4 + 1] >> 4) << 4) | (draft[i * 4 + 2] >> 4)] += 1;
    total += 1;
  }
  const list = [];
  table.forEach((count, k) => {
    if (count > total * 0.01) list.push([(k >> 8) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8]);
  });
  return list;
}

/** How far a pixel is from a colour: `light` (share, below 0 = darker) and `tint` (levels). */
function apart(a, b, o) {
  const d = [a[o] - b[o], a[o + 1] - b[o + 1], a[o + 2] - b[o + 2]];
  const mean = (d[0] + d[1] + d[2]) / 3;
  return { light: (mean * 3) / (b[o] + b[o + 1] + b[o + 2] + 24), tint: Math.hypot(d[0] - mean, d[1] - mean, d[2] - mean) };
}

/** The colour of one material everywhere, carried on from its real pixels. null = there is too little of it. */
function layerOf(draft, hole, share, c, w, h, skip) {
  const n = w * h;
  const img = { width: w, height: h, data: draft };
  const miss = new Uint8Array(n);
  let have = 0;
  for (let i = 0; i < n; i += 1) {
    if (hole[i] || skip?.[i] || share[i * 3 + c] < 0.85) miss[i] = 1;
    else have += 1;
  }
  if (have <= n * 0.002) return null;
  const first = pushPullFill(img, miss);
  // next to the hair the network is less sure. Real pixels there that look right count too, otherwise a seam is left
  let more = 0;
  for (let i = 0; i < n; i += 1) {
    if (!miss[i] || hole[i] || share[i * 3 + c] < 0.55) continue;
    const { light, tint } = apart(draft, first, i * 4);
    if (Math.abs(light) > 0.3 || tint > 18) continue;
    miss[i] = 0;
    more += 1;
  }
  return more ? pushPullFill(img, miss) : first;
}

/** The skin colour around every pixel: a wide average (radius r) without the pixels that stand out from it. */
function skinAround(photo, use, w, h, r) {
  const n = w * h;
  const out = new Float32Array(n * 4);
  let weight = Float32Array.from(use);
  for (let round = 0; round < 2; round += 1) {
    const all = boxMean(weight, w, h, r);
    for (let c = 0; c < 3; c += 1) {
      const part = boxMean(weight.map((k, i) => k * photo[i * 4 + c]), w, h, r);
      for (let i = 0; i < n; i += 1) out[i * 4 + c] = all[i] > 0.01 ? part[i] / all[i] : 0;
    }
    for (let i = 0; i < n; i += 1) out[i * 4 + 3] = all[i] > 0.01 ? 1 : 0;
    if (round) break;
    weight = weight.map((k, i) => {
      if (!k) return 0;
      const { light, tint } = apart(photo, out, i * 4);
      return light < -0.15 || light > 0.35 || tint > 12 ? 0 : 1;
    });
  }
  return out;
}

/**
 * Curls and single strands on the face that the hair mask does not know: they begin at the hair and do not look like the
 * skin around them. They are added to the hole. Exported for tests.
 * @param {Uint8ClampedArray} photo RGBA (w x h)
 * @param {Float32Array} share from materials(), these pixels become skin
 * @param {{cm: number, face: Uint8Array, skip: Uint8Array, keep: Uint8Array}} o px per centimetre; 1 = inside the face,
 *   no example for skin, never touched
 * @returns {number} how many pixels were added
 */
export function leftovers(photo, hole, share, w, h, { cm, face, skip, keep }) {
  const n = w * h;
  const skin = skinAround(photo, Uint8Array.from(face, (v, i) => (v && !hole[i] && !skip[i] ? 1 : 0)), w, h, Math.round(1.1 * cm));
  const far = distance(hole, w, h);
  /** 0 = skin, 1 = could be the edge of a strand, 2 = a strand */
  const odd = (i) => {
    if (!face[i] || hole[i] || keep[i] || !skin[i * 4 + 3] || far[i] > 1.8 * cm) return 0;
    const { light, tint } = apart(photo, skin, i * 4);
    return light < -0.26 || tint > 20 ? 2 : light < -0.13 || tint > 11 ? 1 : 0;
  };
  const spots = new Uint8Array(n);
  const queue = [];
  for (let i = 0; i < n; i += 1) if (far[i] <= Math.max(2, 0.5 * cm) && odd(i) === 2) (spots[i] = 1), queue.push(i);
  for (let k = 0; k < queue.length; k += 1) {
    const i = queue[k];
    for (const j of [i % w > 0 ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < n && !spots[j] && odd(j)) (spots[j] = 1), queue.push(j);
    }
  }
  if (!queue.length) return 0;
  const edge = distance(spots, w, h);
  let added = 0;
  for (let i = 0; i < n; i += 1) {
    if (hole[i] || keep[i] || edge[i] > 1.5) continue;
    hole[i] = 1;
    added += 1;
    for (let c = 0; c < 3; c += 1) share[i * 3 + c] = c === 1 ? 1 : 0;
  }
  return added;
}

/**
 * Colours the filled pixels: every material takes its colour from the real pixels of that material around the hole.
 * The drawing stays where it agrees with them (folds, a pattern, the grain of the wall). Exported for tests.
 * @param {Uint8ClampedArray} draft RGBA after the network, changed in place
 * @param {{share: Float32Array, fits: Float32Array}} stuff from materials()
 * @param {Uint8Array} [skip] 1 = no colour source (brows, eyes and lips are not skin)
 */
export function colourIn(draft, hole, { share, fits }, w, h, skip) {
  const n = w * h;
  const layers = [0, 1, 2].map((c) => layerOf(draft, hole, share, c, w, h, skip));
  const real = new Float32Array(n * 3);
  let trust = new Float32Array(n);
  // clothes can have several colours (a scarf on a jumper): there the drawing may use any of them
  const worn = palette(draft, n, (i) => !hole[i] && share[i * 3 + 2] > 0.85);
  for (let i = 0; i < n; i += 1) {
    if (!hole[i]) {
      trust[i] = 1;
      continue;
    }
    const o = i * 4;
    let sum = 1e-6;
    const v = [0, 0, 0];
    for (let c = 0; c < 3; c += 1) {
      if (!layers[c]) continue;
      const k = share[i * 3 + c];
      sum += k;
      for (let j = 0; j < 3; j += 1) v[j] += k * layers[c][o + j];
    }
    if (sum < 0.05) {
      for (let j = 0; j < 3; j += 1) real[i * 3 + j] = draft[o + j];
      continue;
    }
    for (let j = 0; j < 3; j += 1) real[i * 3 + j] = v[j] / sum;
    const d = [0, 1, 2].map((j) => draft[o + j] - v[j] / sum);
    const light = (d[0] + d[1] + d[2]) / 3;
    const tint = (d[0] - light) ** 2 + (d[1] - light) ** 2 + (d[2] - light) ** 2;
    trust[i] = Math.exp(-(light * light) / (2 * 22 * 22) - tint / (2 * 9 * 9)); // folds and grain yes, foreign colours no
    if (share[i * 3 + 2] > 0.6) {
      let near = Infinity;
      for (const c of worn) near = Math.min(near, (draft[o] - c[0]) ** 2 + (draft[o + 1] - c[1]) ** 2 + (draft[o + 2] - c[2]) ** 2);
      trust[i] = Math.max(trust[i], Math.exp(-near / (2 * 20 * 20)));
    }
    trust[i] *= smooth(0.2, 0.6, fits[i]);
  }
  // a drawn thing goes completely: also its edge, where its colour happens to pass through the right one
  const r = Math.max(1, Math.round(w * 0.012));
  trust = boxMean(least(trust, w, h, r), w, h, r);
  for (let i = 0; i < n; i += 1) {
    if (!hole[i]) continue;
    for (let j = 0; j < 3; j += 1) draft[i * 4 + j] = real[i * 3 + j] * (1 - trust[i]) + draft[i * 4 + j] * trust[i];
  }
  return draft;
}

/** Closes gaps in a small shape (strands over an ear) and drops its loose bits. */
function whole(mask, w, h, r) {
  const not = (m) => m.map((v) => 1 - v);
  const grown = not(least(not(Float32Array.from(mask)), w, h, r));
  const closed = least(grown, w, h, r + 1);
  return Uint8Array.from(not(least(not(closed), w, h, 1)));
}

/** Only the pieces with at least `size` pixels (an ear, not an earring between the strands). */
function bigOnly(mask, w, h, size) {
  const out = new Uint8Array(w * h);
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s += 1) {
    if (!mask[s] || seen[s]) continue;
    const piece = [s];
    seen[s] = 1;
    for (let k = 0; k < piece.length; k += 1) {
      const i = piece[k];
      for (const j of [i % w > 0 ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && mask[j] && !seen[j]) (seen[j] = 1), piece.push(j);
      }
    }
    if (piece.length >= size) for (const i of piece) out[i] = 1;
  }
  return out;
}

/** Smallest value within r pixels. */
function least(map, w, h, r) {
  const pass = (from, step, count, line, lines) => {
    const out = new Float32Array(from.length);
    for (let l = 0; l < lines; l += 1) {
      for (let i = 0; i < count; i += 1) {
        let m = 1;
        for (let k = Math.max(0, i - r); k <= Math.min(count - 1, i + r); k += 1) m = Math.min(m, from[l * line + k * step]);
        out[l * line + i * step] = m;
      }
    }
    return out;
  };
  return pass(pass(map, 1, w, w, h), w, h, 1, w);
}

/**
 * Where the prepared picture is used: under the hair always, on its outer rim only where the photo differs from it (a
 * strand, the shadow of the hair on the neck). Everywhere else the sharp photo stays. Exported for tests.
 */
export function rim(photo, clean, hole, sure, w, h) {
  const other = new Float32Array(w * h).fill(1); // 1 - difference, so least() widens the differences
  for (let i = 0; i < w * h; i += 1) {
    if (!hole[i] || sure[i]) continue;
    const o = i * 4;
    const d = Math.max(Math.abs(photo[o] - clean[o]), Math.abs(photo[o + 1] - clean[o + 1]), Math.abs(photo[o + 2] - clean[o + 2]));
    other[i] = 1 - smooth(5, 16, d);
  }
  const near = least(other, w, h, 1);
  return Float32Array.from(near, (v, i) => (sure[i] ? 1 : hole[i] ? 1 - v / 2 : 0));
}

function canvasOf(data, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return c;
}

/**
 * @param {{data: Uint8ClampedArray, width: number, height: number}} photo
 * @param {ArrayLike<number>} alpha hair 0..1 per photo pixel
 * @param {number[][]} pts face landmarks in photo pixels
 * @param {Uint8Array} labels what each photo pixel is (0 wall, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other)
 * @returns {Promise<{data: Uint8ClampedArray, width: number, height: number}>} alpha: 1 = take this picture, 1/2 = only where a
 *   strand reaches, 0 = the photo itself
 */
export function cleanPlate(photo, alpha, pts, labels) {
  if (!plates.has(photo.data)) {
    const job = (async () => {
      const k = Math.min(1, LONG / Math.max(photo.width, photo.height));
      const w = Math.round(photo.width * k);
      const h = Math.round(photo.height * k);
      const small = document.createElement('canvas');
      small.width = w;
      small.height = h;
      const x = small.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingQuality = 'high';
      x.drawImage(canvasOf(photo.data, photo.width, photo.height), 0, 0, w, h);
      const head = headSpace(pts.map((p) => [p[0] * k, p[1] * k]));
      const seenEars = new Uint8Array(w * h);
      for (let y = 0; y < h; y += 1) {
        for (let u = 0; u < w; u += 1) {
          const [X, Y] = head.to(u + 0.5, y + 0.5);
          if (Math.abs(X) < 7.4 || Math.abs(X) > 10.8 || Y < -5.5 || Y > 4) continue;
          const l = labels[Math.min(photo.height - 1, Math.floor((y + 0.5) / k)) * photo.width + Math.min(photo.width - 1, Math.floor((u + 0.5) / k))];
          if (l === 2 || l === 3) seenEars[y * w + u] = 1;
        }
      }
      const ears = bigOnly(whole(seenEars, w, h, Math.max(1, Math.round(0.3 * head.cm))), w, h, head.cm ** 2);
      const grow = Math.round(w * 0.02) + 1; // single strands stand further out than the mask knows
      const hole = holeFrom(alpha, photo.width, photo.height, w, h, grow, pts, ears);
      const before = x.getImageData(0, 0, w, h);
      const { data } = await inpaint(before, hole);
      const seen = await segmentClasses(canvasOf(data, w, h));
      const maps = seen.maps.map((m) => resample(m, seen.width, seen.height, w, h));
      // what the photo itself showed as skin or clothes stays that, also when it has the colour of the wall
      for (let i = 0; i < w * h; i += 1) {
        const l = hole[i] ? 0 : labels[Math.min(photo.height - 1, Math.floor((Math.floor(i / w) + 0.5) / k)) * photo.width + Math.min(photo.width - 1, Math.floor(((i % w) + 0.5) / k))];
        if (l < 2 || maps[0][i] < 0.4) continue;
        maps[l][i] += maps[0][i] - 0.2;
        maps[0][i] = 0.2;
      }
      const face = faceArea(pts, photo.width, photo.height, w, h, [OVAL]);
      const stuff = materials(maps, hole, w, h, { head, face, ears });
      const sure = holeFrom(alpha, photo.width, photo.height, w, h, grow - 3, pts, ears);
      const skip = faceArea(pts, photo.width, photo.height, w, h, NOT_SKIN);
      const known = hole.slice();
      // 3 mm away from the brows, the eyes, the lips and the line of the jaw
      const keep = distance(faceArea(pts, photo.width, photo.height, w, h, [...EYES, NOT_SKIN[2]]), w, h).map((d) => (d < 0.3 * head.cm ? 1 : 0));
      const within = distance(face.map((v) => 1 - v), w, h).map((d) => (d > 0.3 * head.cm ? 1 : 0));
      leftovers(before.data, hole, stuff.share, w, h, { cm: head.cm, face: within, skip, keep });
      for (let i = 0; i < w * h; i += 1) if (hole[i] && !known[i]) (stuff.fits[i] = 0), (sure[i] = 1);
      colourIn(data, hole, stuff, w, h, skip);
      const use = rim(before.data, data, hole, sure, w, h);
      for (let i = 0; i < w * h; i += 1) data[i * 4 + 3] = use[i] * 255;
      return { data, width: w, height: h };
    })().catch((e) => {
      plates.delete(photo.data);
      throw e;
    });
    plates.set(photo.data, job);
  }
  return plates.get(photo.data);
}
