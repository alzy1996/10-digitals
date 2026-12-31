// The nail engine's maths: where to look, what was found, and the outline that is painted.
import { describe, expect, it, vi } from 'vitest';
import { TILE, SLOTS, STRIP_W, makeTile, toTile, fromTile, tileTransform, fingerBones, fingerTile, boneMemo, followTile, scanTiles, besideTiles, aroundTiles, Seen, rulerOf, nailSized, nailSizedAway, nearestTip, whereJewelleryIs, insideHand } from '../../src/ai/nails/tracking/nailTiles.js';
import { WAY, findBlobs, splitBlob, surest, inBlob, pickBlob, twoNails, isolate, measure, nailLike, boxLean, wayToTip } from '../../src/ai/nails/tracking/nailShape.js';
import { noDents, outlineOf, smoothOutline } from '../../src/ai/nails/tracking/outline.js';
import { nailInFrame, wayInFrame, wayInTile, turnRound, nailBasis, nailFacing, carryMap, carryMask, warpMask, nailLight, evenLight } from '../../src/ai/nails/tracking/nailPose.js';
import { refineEdge } from '../../src/ai/nails/tracking/edgeRefine.js';
import { whiteTip, longerNail } from '../../src/ai/nails/tracking/whiteTip.js';
import { NailFinder, ColourProbe, claim, dropDoubles, oneEach, nailOrPart, pointing, fivePerHand, sameHands, inCompany, whiteEdge, shineOf } from '../../src/ai/nails/tracking/NailFinder.js';
import { wholeHead } from '../../src/ai/nails/tracking/faceGuard.js';

const rad = (deg) => (deg * Math.PI) / 180;

/** A soft rounded nail (superellipse), leaning `lean` radians to the right, as the network would answer it. */
function nailMask({ size = TILE, cx = size / 2, cy = size / 2, len = 46, wid = 30, lean = 0, p = 2.6, bump = () => 0 } = {}) {
  const m = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const b = dx * Math.sin(lean) - dy * Math.cos(lean); // towards the tip
      const a = dx * Math.cos(lean) + dy * Math.sin(lean);
      const r = (Math.abs(a / (wid / 2)) ** p + Math.abs(b / (len / 2)) ** p) ** (1 / p) + bump(Math.atan2(b, a));
      m[y * size + x] = Math.min(1, Math.max(0, 0.5 + (1 - r) * wid * 0.35));
    }
  }
  return m;
}
const both = (a, b) => a.map((v, i) => Math.max(v, b[i]));
/** What the network says about the tip when it is equally sure everywhere: tile px, x right, y down. */
const wayMap = (x, y) => Float32Array.from({ length: 2 * WAY * WAY }, (_, i) => (i % 2 ? y : x));
const iou = (a, b) => {
  let both = 0;
  let any = 0;
  for (let i = 0; i < a.length; i += 1) {
    const p = a[i] >= 0.5;
    const q = b[i] >= 0.5;
    if (p && q) both += 1;
    if (p || q) any += 1;
  }
  return both / any;
};

describe('tiles', () => {
  it('a point goes to the tile and back', () => {
    const t = makeTile(300, 200, 120, Math.sin(rad(35)), -Math.cos(rad(35)));
    const [x, y] = fromTile(t, ...toTile(t, 333, 181));
    expect(x).toBeCloseTo(333, 6);
    expect(y).toBeCloseTo(181, 6);
  });
  it('the canvas transform puts the picture where toTile() says, in the right slot', () => {
    const t = makeTile(300, 200, 120, 0.6, -0.8);
    const [a, b, c, d, e, f] = tileTransform(t, 3);
    const [tx, ty] = toTile(t, 320, 190);
    expect(a * 320 + c * 190 + e).toBeCloseTo(tx + 3 * TILE, 6);
    expect(b * 320 + d * 190 + f).toBeCloseTo(ty, 6);
    expect(STRIP_W).toBe(SLOTS * TILE);
  });
  it('the finger tip points up in its tile, also when the finger points at the camera', () => {
    const lm = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + (i % 4) * 0.02, y: 0.9 - (i % 4) * 0.05, z: 0 }));
    lm[5] = { x: 0.3, y: 0.7, z: 0 };
    lm[17] = { x: 0.6, y: 0.7, z: 0 };
    lm[7] = { x: 0.32, y: 0.4, z: 0 };
    lm[8] = { x: 0.32, y: 0.3, z: 0 };
    lm[19] = { x: 0.6, y: 0.5, z: 0 };
    lm[20] = { x: 0.6, y: 0.5, z: 0 }; // straight at the camera
    const bones = fingerBones({ landmarks: lm }, 1000, 1000);
    expect(bones.index).toMatchObject({ x: 320, y: 400 });
    expect(bones.index.uy).toBeCloseTo(-1, 5);
    expect(bones.pinky.len).toBeCloseTo(0.26 * 300, 5);
    const t = fingerTile(bones.index, 'index');
    expect(toTile(t, 320, 300)[1]).toBeLessThan(TILE / 2);
  });
  it('remembers where on the finger the nail sat, but refuses nonsense', () => {
    const bone = { x: 100, y: 200, ux: 0, uy: -1, len: 50 };
    const memo = boneMemo(bone, { cx: 104, cy: 155, len: 30, wid: 20 }, null);
    expect(memo).toMatchObject({ along: 0.9, across: 0.08, size: 0.6 });
    expect(boneMemo(bone, { cx: 400, cy: 155, len: 30, wid: 20 }, memo)).toBe(memo);
    const t = fingerTile({ ...bone, x: 200 }, 'index', memo);
    expect([t.cx, t.cy]).toEqual([204, 155]);
  });
  it('looks ahead of a moving nail, but never further than a quarter tile', () => {
    const now = { cx: 100, cy: 100, len: 20, wid: 14, ux: 0, uy: -1 };
    expect(followTile(now, { cx: 96, cy: 100 }).cx).toBeCloseTo(104, 6);
    const jump = followTile(now, { cx: 0, cy: 100 });
    expect(jump.cx - 100).toBeCloseTo(jump.side * 0.25, 6);
  });
  it('the scan covers every corner of the picture', () => {
    for (const [w, h] of [[720, 1280], [1280, 720], [900, 900]]) {
      const tiles = scanTiles(w, h, 3);
      const inOne = (x, y) => tiles.some((t) => Math.abs(x - t.cx) <= t.side / 2 && Math.abs(y - t.cy) <= t.side / 2);
      for (let x = 1; x < w; x += 37) for (let y = 1; y < h; y += 37) expect(inOne(x, y)).toBe(true);
    }
  });
  it('a photo is searched all around a nail: the next finger may be longer or shorter', () => {
    const nail = { cx: 400, cy: 400, ux: 0.6, uy: -0.8, len: 60, wid: 40 };
    const tiles = aroundTiles(nail, 800, 800);
    const shown = (x, y) => tiles.some((t) => Math.max(...toTile(t, x, y).map((v) => Math.abs(v - TILE / 2))) < 0.36 * TILE);
    for (const across of [-130, -90, 90, 130]) for (const along of [-80, 0, 80]) expect(shown(400 + 0.8 * across + 0.6 * along, 400 + 0.6 * across - 0.8 * along)).toBe(true);
    expect(tiles.every((t) => t.ux === 0.6 && t.uy === -0.8)).toBe(true);
    expect(aroundTiles({ ...nail, cx: 5, cy: 5 }, 800, 800).every((t) => t.cx > 0 && t.cy > 0)).toBe(true);
  });
  it('also when the tiles are turned the way the nails point, and a little over the edge', () => {
    const [w, h] = [720, 1280];
    const tiles = scanTiles(w, h, 3, { ux: 0.8, uy: -0.6 }, 0.08);
    const inOne = (x, y) => tiles.some((t) => toTile(t, x, y).every((v) => v >= 0 && v <= TILE));
    for (let x = 1; x < w; x += 37) for (let y = 1; y < h; y += 37) expect(inOne(x, y)).toBe(true);
    const straight = scanTiles(w, h, 3, null, 0.08);
    expect(Math.min(...straight.map((t) => t.cx - t.side / 2))).toBeLessThan(-10);
    expect(Math.max(...straight.map((t) => t.cy + t.side / 2))).toBeGreaterThan(h + 10);
  });
});

describe('measuring a nail', () => {
  it('finds size, place and lean', () => {
    const m = measure(nailMask({ cx: 50, cy: 44, len: 50, wid: 28, lean: rad(12) }));
    expect(m.cx).toBeCloseTo(50, 0);
    expect(m.cy).toBeCloseTo(44, 0);
    expect(Math.abs(m.len - 50)).toBeLessThan(2);
    expect(Math.abs(m.wid - 28)).toBeLessThan(2);
    expect((Math.atan2(m.ux, -m.uy) * 180) / Math.PI).toBeCloseTo(12, 0);
    expect(nailLike(m)).toBe(true);
  });
  it('a short square nail still shows how it lies', () => {
    const { ang, sure } = boxLean(nailMask({ len: 34, wid: 32, lean: rad(20), p: 8 }));
    expect(Math.abs(Math.abs((ang * 180) / Math.PI) - 20)).toBeLessThan(4);
    expect(sure).toBeGreaterThan(0.5);
  });
  it('takes the nail of this finger, not the bigger one next to it', () => {
    const p = nailMask({ cx: 44, cy: 48, len: 30, wid: 20 });
    const other = nailMask({ cx: 82, cy: 30, len: 40, wid: 24 });
    for (let i = 0; i < p.length; i += 1) p[i] = Math.max(p[i], other[i]);
    const blobs = findBlobs(p);
    expect(blobs).toHaveLength(2);
    const mine = pickBlob(blobs, TILE / 2, TILE / 2);
    expect(mine.x).toBeCloseTo(44, 0);
    const only = isolate(p, mine.id, new Float32Array(p.length));
    expect(only[30 * TILE + 82]).toBe(0);
    expect(only[48 * TILE + 44]).toBe(1);
  });
  it('two nails linked by a thin line are two nails', () => {
    const p = both(nailMask({ cx: 26, len: 44, wid: 26 }), nailMask({ cx: 68, len: 44, wid: 26 }));
    for (let x = 30; x < 64; x += 1) for (const y of [47, 48]) p[y * TILE + x] = Math.max(p[y * TILE + x], 0.7);
    const blobs = findBlobs(p);
    expect(blobs).toHaveLength(2);
    expect(blobs.map((b) => Math.round(b.x)).sort((a, b) => a - b)).toEqual([26, 68]);
    expect(findBlobs(nailMask())).toHaveLength(1);
  });
  it('two nails that touch are cut where the network was least sure', () => {
    const p = both(nailMask({ cx: 30, len: 44, wid: 30 }), nailMask({ cx: 62, len: 44, wid: 30 }));
    for (let y = 30; y < 66; y += 1) for (let x = 44; x < 49; x += 1) p[y * TILE + x] = 0.6;
    const blobs = findBlobs(p);
    expect(blobs).toHaveLength(1);
    const { id } = blobs[0];
    expect(surest(p, id).map((v) => Math.round(v.x)).sort((a, b) => a - b)).toEqual([30, 62]);
    splitBlob(p, id, [[62, 48], [30, 48]]);
    expect(inBlob(id, 62, 48)).toBe(true);
    expect(inBlob(id, 30, 48)).toBe(false);
    const m = measure(isolate(p, id, new Float32Array(p.length)));
    expect(m.cx).toBeCloseTo(62, -0.5);
    expect(m.wid).toBeLessThan(36);
  });
  it('the network says where the tip is, the shape gives the exact axis', () => {
    const lean = nailMask({ lean: rad(20) });
    const down = measure(lean, [-0.1, 0.8]);
    expect((Math.atan2(down.ux, -down.uy) * 180) / Math.PI).toBeCloseTo(-160, 0);
    // a short nail is wider than long: without the network it would lie across the finger
    const short = nailMask({ len: 28, wid: 42 });
    const up = measure(short, [0.1, -0.9]);
    expect(up.uy).toBeLessThan(-0.99);
    expect(up.wid).toBeGreaterThan(up.len);
    // a long nail can only point one of two ways
    const long = measure(nailMask({ len: 70, wid: 26 }), [0.7, -0.5]);
    expect(Math.abs(long.uy)).toBeGreaterThan(0.99);
  });
  it('reads the way to the tip only inside the nail', () => {
    const [x, y] = wayToTip(nailMask(), wayMap(1.2, -1.6), 2);
    expect([x, y].map((v) => +v.toFixed(5))).toEqual([0.6, -0.8]);
    expect(wayToTip(new Float32Array(TILE * TILE), wayMap(1, 1))).toEqual([0, 0]);
  });
  it('noise is not a nail', () => {
    const p = new Float32Array(TILE * TILE);
    p[500] = 1;
    p[501] = 1;
    expect(pickBlob(findBlobs(p), 48, 48)).toBeNull();
    expect(measure(p)).toBeNull();
    expect(nailLike(null)).toBe(false);
  });
  it('one nail is painted once', () => {
    const tile = makeTile(100, 100, 80, 0, -1);
    const near = { job: { key: 'a', tile, bone: { len: 40 } }, nail: { cx: 101, cy: 100, len: 30, wid: 20 } };
    const far = { job: { key: 'b', tile: makeTile(130, 100, 80, 0, -1), bone: { len: 40 } }, nail: { cx: 102, cy: 101, len: 30, wid: 20 } };
    expect(dropDoubles([far, near]).map((f) => f.job.key)).toEqual(['a']);
  });
});

describe('which finds are the nails of this picture', () => {
  const nail = (cx, cy, more = {}) => ({ cx, cy, ux: 0, uy: -1, len: 40, wid: 28, conf: 0.9, score: 3, ...more });
  it('every nail once, the best view of it', () => {
    const seen = [nail(100, 100), nail(103, 99, { score: 3.4 }), nail(160, 100), nail(130, 100, { len: 50, wid: 90, score: 3.8 })];
    const out = oneEach(seen);
    expect(out).toHaveLength(2); // the one across both nails is gone
    expect(out[0]).toBe(seen[1]);
  });
  it('a whole long nail instead of its pink part or its white tip', () => {
    const whole = nail(100, 80, { len: 90, conf: 0.86, score: 2.9 });
    expect(oneEach([nail(100, 104, { len: 38 }), nail(100, 52, { len: 32 }), whole])).toEqual([whole]);
  });
  it('knows the way most nails point', () => {
    const way = pointing([nail(0, 0), nail(50, 0, { ux: 0.1, uy: -0.995 }), nail(100, 0, { ux: 1, uy: 0, score: 2 })]);
    expect(way.uy).toBeLessThan(-0.99);
    expect(pointing([])).toBeNull();
  });
  it('a hand has five nails: the least sure extra ones go, clear ones never', () => {
    const five = [0, 1, 2, 3, 4].map((i) => nail(i * 60, 0));
    const lamp = nail(400, 0, { conf: 0.8 });
    expect(fivePerHand([...five, lamp], 1)).toEqual(five);
    expect(fivePerHand([...five, nail(400, 0)], 0)).toHaveLength(6);
    expect(fivePerHand([...five, lamp], 2)).toHaveLength(6);
  });
  it('seven clear nails are two hands, even when only one was found', () => {
    const clear = (n) => Array.from({ length: n }, (_, i) => nail(i * 60, 0));
    const weak = nail(700, 0, { conf: 0.75 });
    expect(fivePerHand([...clear(6), weak], 1)).toHaveLength(6);
    expect(fivePerHand([...clear(7), weak], 1)).toHaveLength(8);
  });
  it('nails of one picture have about the same size', () => {
    const four = [0, 1, 2, 3].map((i) => nail(i * 60, 0));
    const ring = nail(300, 0, { len: 22, wid: 18, conf: 0.84 });
    const small = nail(300, 0, { len: 22, wid: 18, conf: 0.94 });
    expect(sameHands([...four, ring])).toEqual(four);
    expect(sameHands([...four, small])).toHaveLength(5);
    expect(sameHands([...four, nail(300, 0, { len: 130, wid: 110 })])).toEqual(four);
  });
  it('a photo: a find that is not quite clear needs a clear nail of its size near it', () => {
    const weak = nail(60, 0, { conf: 0.75 });
    const clear = nail(0, 0);
    expect(inCompany([clear, weak])).toEqual([clear, weak]);
    expect(inCompany([weak])).toEqual([]);
    expect(inCompany([weak, nail(0, 0, { conf: 0.75 })])).toEqual([]);
    expect(inCompany([clear, nail(900, 0, { conf: 0.75 })])).toEqual([clear]); // on the other side of the picture
    expect(inCompany([clear, { ...weak, len: 90, wid: 80 }])).toEqual([clear]);
    expect(inCompany([{ ...weak, hand: {} }])).toHaveLength(1); // on a finger of a found hand
  });
});

describe('light and shine on the real nail', () => {
  const grid = (value) => Array.from({ length: 9 * 13 }, (_, i) => value(i % 9, Math.floor(i / 9)));
  it('finds a white free edge, also when the last line is already the finger', () => {
    expect(whiteEdge(grid(() => 0.4))).toBe(1);
    const french = (x, y) => (y >= 9 ? 0.8 : 0.4);
    expect(whiteEdge(grid(french))).toBeGreaterThan(0.6);
    expect(whiteEdge(grid(french))).toBeLessThan(0.75);
    expect(whiteEdge(grid((x, y) => (y === 12 ? 0.35 : french(x, y))))).toBeLessThan(0.75);
  });
  it('a streak of light is shine, a white tip and an even nail are not', () => {
    expect(shineOf(grid((x) => (x === 4 ? 0.9 : 0.4)))).toBeGreaterThan(0.9);
    expect(shineOf(grid(() => 0.4))).toBe(0);
    const v = grid((x, y) => (y >= 9 ? 0.8 : 0.4));
    expect(shineOf(v, whiteEdge(v))).toBe(0);
  });
  it('one nail in the shadow is not painted darker than its neighbours', () => {
    const out = evenLight([1, 1.02, 0.55, 0.98]);
    expect(out[2]).toBeGreaterThan(0.85);
    expect(out[0]).toBeCloseTo(1, 1);
    expect(evenLight([0.7])).toEqual([0.7]);
  });
});

describe('the hand as a ruler', () => {
  // a hand 18 cm long, seen upright, 20 px per cm, its middle at (400, 300)
  const world = Array.from({ length: 21 }, (_, i) => ({ x: ((i % 5) - 2) * 0.018, y: ((i % 4) - 1.5) * 0.045, z: 0 }));
  const hand = { world, landmarks: world.map((p) => ({ x: (400 + p.x * 2000) / 960, y: (300 + p.y * 2000) / 720, z: 0 })) };

  it('measures how many pixels a centimetre has', () => {
    expect(rulerOf(hand, 960, 720).cm).toBeCloseTo(20, 1);
    expect(rulerOf({ landmarks: hand.landmarks, world: null }, 960, 720)).toBeNull();
  });
  it('the gap between thumb and finger is too big for a nail', () => {
    const rulers = [rulerOf(hand, 960, 720)];
    const at = { cx: 400, cy: 310 };
    expect(nailSized({ ...at, len: 28, wid: 24 }, rulers)).toBe(true);
    expect(nailSized({ ...at, len: 118, wid: 54 }, rulers)).toBe(false);
    expect(nailSized({ ...at, len: 7, wid: 6 }, rulers)).toBe(false);
  });
  it('says nothing about a nail far away from that hand', () => {
    expect(nailSized({ cx: 900, cy: 700, len: 118, wid: 54 }, [rulerOf(hand, 960, 720)])).toBe(true);
    expect(nailSized({ cx: 400, cy: 310, len: 118, wid: 54 }, [])).toBe(true);
  });
});

describe('no polish where there is no nail', () => {
  // the back of a right hand, fingers up, in cm from the wrist (x right, y down); 20 px per cm, wrist at (480, 600)
  const cm = [[0, 0], [-2.5, -2], [-4.5, -4], [-5.8, -6], [-6.6, -8], [-3, -9], [-3.2, -13], [-3.3, -15.2], [-3.4, -17.2], [-1, -9.4], [-1, -14], [-1, -16.6], [-1, -18.8], [1, -9], [1.1, -13.2], [1.2, -15.6], [1.2, -17.6], [2.8, -8], [3.1, -11.2], [3.3, -13], [3.4, -14.6]];
  const px = ([x, y]) => [480 + 20 * x, 600 + 20 * y];
  const hand = {
    handedness: 'Right',
    world: cm.map(([x, y]) => ({ x: x / 100, y: y / 100, z: 0 })),
    landmarks: cm.map(px).map(([x, y]) => ({ x: x / 960, y: y / 720, z: 0 })),
  };
  const rulers = [rulerOf(hand, 960, 720)];
  const nailAt = (spot, extra) => ({ cx: px(spot)[0], cy: px(spot)[1], ux: 0, uy: -1, len: 26, wid: 20, conf: 0.9, ...extra });

  it('knows which fingertip a nail lies on, long nails included', () => {
    expect(nearestTip(nailAt([-1, -18.6]), rulers)).toMatchObject({ finger: 'middle', hand });
    expect(nearestTip(nailAt([-1, -18.6]), rulers).off).toBeLessThan(0.1);
    expect(nearestTip(nailAt([-1, -20.6], { len: 70 }), rulers).off).toBeLessThan(0.1);
    expect(nearestTip(nailAt([-2.1, -12]), rulers).off).toBeGreaterThan(1);
    expect(nearestTip(nailAt([20, -20]), rulers)).toBeNull();
    expect(nearestTip(nailAt([-1, -18.6]), [])).toBeNull();
  });
  it('knows what lies between the fingers and what lies outside', () => {
    expect(insideHand(nailAt([-2.1, -12]), rulers)).toBe(true);
    expect(insideHand(nailAt([-7, -14]), rulers)).toBe(false);
    expect(insideHand(nailAt([-2.1, -12]), [])).toBe(false);
  });
  it('knows the back of a hand from its palm', () => {
    expect(nailFacing(hand, 'index', 0, -1)).toBeGreaterThan(0.9);
    expect(nailFacing({ ...hand, handedness: 'Left' }, 'index', 0, -1)).toBeLessThan(-0.9);
    expect(nailFacing({ ...hand, handedness: 'Unknown' }, 'index', 0, -1)).toBeNull();
    expect(nailFacing({ landmarks: hand.landmarks }, 'index', 0, -1)).toBeNull();
  });
  it('a shoulder is no nail: the hand in the picture tells the scale', () => {
    const shoulder = { len: 200, wid: 120 };
    expect(nailSizedAway(shoulder, rulers, [])).toBe(false);
    expect(nailSizedAway(shoulder, rulers, [{ len: 190, wid: 130 }])).toBe(true);
    expect(nailSizedAway(shoulder, [], [])).toBe(true);
    expect(nailSizedAway({ len: 40, wid: 30 }, rulers, [])).toBe(true);
  });
  it('hair and ears belong to the face', () => {
    const { x0, y0, x1, y1, sure } = wholeHead({ originX: 100, originY: 100, width: 100, height: 100 }, 0.9);
    expect([x0, y0, x1, y1].map(Math.round)).toEqual([70, 45, 230, 220]);
    expect(sure).toBe(0.9);
  });

  /** Asks the finder's rules without a camera: `table` = how much of the surroundings looks like the nail. */
  const doubtful = (nail, { table = 0, face = 0, hands = [], tr, frameNo = 1 } = {}) =>
    NailFinder.prototype.doubtful.call({ tracks: new Map(), frameNo, rulers: hands, probe: { frame: frameNo, through: () => table }, onFace: () => face }, { nail, tr }, null, 960, 720);

  it('the table seen between two fingers is refused unless the network is very sure', () => {
    expect(doubtful(nailAt([0, 0], { conf: 0.75 }), { table: 0.3 })).toBe(true);
    expect(doubtful(nailAt([0, 0], { conf: 0.85 }), { table: 0.3 })).toBe(false);
    expect(doubtful(nailAt([0, 0], { conf: 0.75 }))).toBe(false);
    // inside the hand and on no fingertip: never
    expect(doubtful(nailAt([-2.1, -12], { conf: 0.97 }), { table: 0.3, hands: rulers })).toBe(true);
  });
  it('nothing is painted on a face, however sure the network is', () => {
    expect(doubtful(nailAt([0, 0], { conf: 0.97 }), { face: 0.9 })).toBe(true);
    // a hand that only looks a little like a face
    expect(doubtful(nailAt([0, 0], { conf: 0.85 }), { face: 0.6 })).toBe(false);
    expect(doubtful(nailAt([0, 0], { conf: 0.75 }), { face: 0.6 })).toBe(true);
    // a nail on a fingertip in front of a face stays
    expect(doubtful(nailAt([-1, -18.6], { conf: 0.8 }), { face: 0.9, hands: rulers })).toBe(false);
  });
  it('a finger that shows its soft side has no nail to paint', () => {
    const palm = [{ ...rulers[0], hand: { ...hand, handedness: 'Left' } }];
    expect(doubtful(nailAt([-1, -18.6], { conf: 0.75 }), { hands: rulers })).toBe(false);
    expect(doubtful(nailAt([-1, -18.6], { conf: 0.75 }), { hands: palm })).toBe(true);
    expect(doubtful(nailAt([-1, -18.6], { conf: 0.85 }), { hands: palm })).toBe(false);
  });
  it('a followed nail is checked in its first frames, later now and then', () => {
    const tr = { key: 'free0:index', clear: true };
    const ask = (frameNo) => doubtful(nailAt([0, 0], { conf: 0.65 }), { table: 0.3, tr, frameNo });
    expect([1, 2, 3, 4].map(ask)).toEqual([true, true, true, true]);
    expect([5, 7, 11, 12].map(ask)).toEqual([false, false, false, true]);
  });
  it('a ring, a watch or a bracelet is no nail', () => {
    const worn = [[1.05, -11], [-1, -12], [0, 0], [0.3, 4], [2, 1]];
    for (const spot of worn) {
      expect(whereJewelleryIs(nailAt(spot), rulers)).toBe(true);
      expect(doubtful(nailAt(spot, { conf: 0.85 }), { hands: rulers })).toBe(true);
      expect(doubtful(nailAt(spot, { conf: 0.93 }), { hands: rulers })).toBe(false);
    }
    for (const spot of [[-1, -18.6], [-6.4, -7.8], [0, 14], [-9, -3]]) expect(whereJewelleryIs(nailAt(spot), rulers)).toBe(false);
    expect(whereJewelleryIs(nailAt([0, 0]), [])).toBe(false);
    // a nail that went by a finger's name before may pass there
    expect(doubtful(nailAt([0, 0]), { hands: rulers, tr: { key: 'h1:index', clear: true } })).toBe(false);
  });
  it('with both hands in the picture nothing far away from them is a nail', () => {
    const second = { ...rulers[0], pts: rulers[0].pts.map(([x, y]) => [x - 300, y]) };
    const lamp = nailAt([20, -20], { conf: 0.96 });
    expect(doubtful(lamp, { hands: rulers })).toBe(false); // the other hand may be there
    expect(doubtful(lamp, { hands: [...rulers, second] })).toBe(true);
  });
  it('a lamp shows no way to a tip: it gets a few looks and is never painted', () => {
    const ask = (tr) => [1, 2, 3, 4].map(() => doubtful(nailAt([0, 0]), { tr }));
    expect(ask({ key: 'free0:index' })).toEqual([false, false, false, true]);
    expect(ask({ key: 'free0:index', pointed: true })).toEqual([false, false, false, false]);

    /** The finds of some frames in one place; `tips` = how clearly each look shows the way to the tip. */
    const watch = (tips, onTip = false) => {
      const finder = Object.assign(Object.create(NailFinder.prototype), { tracks: new Map(), free: 0 });
      let tr;
      return tips.map((tip, i) => {
        const nail = { ...nailAt([0, 0]), tip: [0, -tip], left: [1, 1], right: [1, 1], mask: nailMask(), tile: makeTile(480, 600, 60, 0, -1) };
        tr = finder.follow({ job: { key: 'free0:index', finger: 'index', bone: null }, nail, tr, onTip }, new Set(), 40 * i, 40, 3);
        return tr.alpha > 0;
      });
    };
    expect(watch([1, 1, 1])).toEqual([false, true, true]);
    expect(watch([0.42, 0.99, 1])).toEqual([false, true, true]);
    expect(watch([0.63, 0.24, 0.26, 0.41])).toEqual([false, false, false, false]);
    expect(watch([0.2, 0.2], true)).toEqual([false, true]); // on a fingertip nothing has to be proven
  });
  it('a ring fools the network for a moment only: a weaker find has to last before it is painted', () => {
    /** Painted or not, picture by picture, `ms` apart; the network is `conf` sure. */
    const watch = (ms, conf, onTip) => {
      const finder = Object.create(NailFinder.prototype);
      finder.reset();
      let tr;
      return [0, 1, 2, 3, 4].map((i) => {
        finder.frameNo += 1;
        const nail = { ...nailAt([0, 0]), conf, tip: [0, -1], left: [1, 1], right: [1, 1], mask: nailMask(), tile: makeTile(480, 600, 60, 0, -1) };
        tr = finder.follow({ job: { key: 'free0:index', finger: 'index', bone: null }, nail, tr, onTip }, new Set(), 1000 + ms * i, ms, 3);
        return tr.alpha > 0;
      });
    };
    expect(watch(40, 0.84)).toEqual([false, false, false, false, true]);
    expect(watch(40, 0.93)).toEqual([false, true, true, true, true]);
    expect(watch(40, 0.84, true)).toEqual([false, true, true, true, true]); // on a fingertip
    expect(watch(200, 0.84)).toEqual([false, true, true, true, true]); // a slow phone
  });
});

describe('which nail is which', () => {
  const track = (key, x, y = 200) => ({ key, at: [x, y], nail: { cx: x, cy: y, len: 50, wid: 40 } });
  const find = (key, x, bone = { len: 60 }, at = x) => ({ job: { key, bone, tile: { cx: at, cy: 200, side: 110 } }, nail: { cx: x, cy: 200, len: 50, wid: 40 } });

  it('a nail stays the same nail when the hand detector calls its finger something else', () => {
    const known = [track('h0:index', 100), track('h0:middle', 170)];
    const found = claim([find('h0:middle', 101), find('h0:ring', 171)], known);
    expect(found.map((f) => f.tr?.key)).toEqual(['h0:index', 'h0:middle']);
  });
  it('after a quick move the finger says where its nail went', () => {
    const known = [track('h0:index', 100), track('h0:middle', 170)];
    const found = claim([find('h0:index', 148), find('h0:middle', 218)], known);
    expect(found.map((f) => f.tr?.key)).toEqual(['h0:index', 'h0:middle']);
  });
  it('a nail that was not there before is a new one', () => {
    const found = claim([find('free7:index', 300, null)], [track('h0:index', 100)]);
    expect(found[0].tr).toBeUndefined();
  });
  it('one nail is never handed to two finds', () => {
    const found = claim([find('h0:index', 104), find('h0:middle', 96)], [track('h0:index', 100)]);
    expect(found.filter((f) => f.tr)).toHaveLength(1);
  });
});

describe('the mirror on a fast and on a slow phone', () => {
  /** Three nails side by side, the first one at x. */
  const hand = (x) => [0, 1, 2].map((i) => ({ cx: x + 90 * i, cy: 300, ux: 0, uy: -1, len: 50, wid: 40 }));

  /** What the camera sees, at a quarter of its size: a table with a pattern, fingers that come up from below, dark red nails. */
  function photo(nails) {
    const data = new Uint8ClampedArray(240 * 180 * 4);
    for (let y = 0; y < 180; y += 1) {
      for (let x = 0; x < 240; x += 1) {
        let c = [90 + ((x * 7 + y * 3) % 60), 95 + ((x * 5) % 40), 110 + ((y * 11) % 50)];
        for (const n of nails) {
          const a = Math.abs(4 * x + 2 - n.cx);
          const b = 4 * y + 2 - n.cy;
          if (a < 34 && (b > 0 || Math.hypot(a, b) < 34)) c = [205, 150, 125];
          if (Math.hypot(a / 20, b / 25) < 1) c = [150, 30, 60];
        }
        data.set([...c, 255], (y * 240 + x) * 4);
      }
    }
    return { data, width: 240, height: 180 };
  }

  /** The live tracker itself; only the network's part, telling the nail in a tile, is played by the test. Returns show(nails, ms) -> how many are painted. */
  function mirror() {
    let world = [];
    const probe = { k: 0.25, load: () => (probe.img = photo(world)) };
    const finder = Object.assign(Object.create(NailFinder.prototype), { probe, atlas: new Uint8Array(2 * STRIP_W * TILE), doubtful: () => false, colours: () => {} });
    finder.reset();
    const inside = (tile) => world.find((n) => Math.hypot(n.cx - tile.cx, n.cy - tile.cy) < 0.3 * tile.side);
    finder.scanFrame = (net, level, W, H, jobs) => {
      for (const n of world.filter((v) => !jobs.some((j) => inside(j.tile) === v))) {
        jobs.push({ key: `free${finder.free++}:index`, finger: 'index', bone: null, tile: followTile({ ...n, finger: 'index' }, null) });
      }
    };
    finder.look = (net, level, jobs, each) => jobs.forEach((job) => each(job));
    finder.pick = ({ tile, key, finger }) => inside(tile) && { ...inside(tile), key, finger, tile, conf: 0.93, tip: [0, -1], left: [1, 1], right: [1, 1], mask: nailMask() };
    return (nails, t) => {
      world = nails;
      return finder.live(null, null, 960, 720, t, null).filter((n) => n.alpha > 0.4).length;
    };
  }
  /** The same pictures, `ms` apart. */
  const watch = (ms, pictures) => {
    const show = mirror();
    return pictures.map((nails, i) => show(nails, 5000 + ms * i));
  };
  const speeds = [40, 100, 200, 260, 500, 1000, 2500];

  it('nails are painted from the second picture on, however long one picture takes', () => {
    for (const ms of speeds) expect([ms, watch(ms, [0, 1, 2, 3, 4].map(() => hand(300)))]).toEqual([ms, [0, 3, 3, 3, 3]]);
  });
  it('also when the hand moves on from picture to picture', () => {
    for (const ms of speeds) expect([ms, watch(ms, [0, 1, 2, 3, 4].map((i) => hand(300 + 14 * i)))]).toEqual([ms, [0, 3, 3, 3, 3]]);
  });
  it('on a slow phone the hand is far away in the next picture: the polish goes with it', () => {
    const wave = [300, 300, 420, 540, 400, 250].map(hand);
    for (const ms of [100, 250, 1000]) expect([ms, watch(ms, wave)]).toEqual([ms, [0, 3, 3, 3, 3, 3]]);
  });
  it('missed in one picture, the nail is back at once in the next', () => {
    expect(watch(250, [hand(300), hand(300), [], hand(300), hand(300)])).toEqual([0, 3, 0, 3, 3]);
    expect(watch(1000, [hand(300), hand(300), [], hand(300), hand(300)])).toEqual([0, 3, 0, 3, 3]);
  });
  it('away for longer, it has to be seen twice again', () => {
    expect(watch(250, [hand(300), hand(300), [], [], [], hand(300), hand(300)])).toEqual([0, 3, 0, 0, 0, 0, 3]);
  });
  it('nothing stays painted when the hand left while the app was in the background', () => {
    const show = mirror();
    for (const i of [0, 1, 2, 3, 4]) show(hand(300), 5000 + 40 * i);
    expect(show([], 65000)).toBe(0);
    expect(show(hand(500), 65040)).toBe(0);
    expect(show(hand(500), 65080)).toBe(3);
  });
});

describe('which way a finished nail points', () => {
  const lean = (m) => (Math.atan2(m.ux, -m.uy) * 180) / Math.PI;
  const wide = nailMask({ len: 38, wid: 36, lean: rad(38), p: 4 });

  it('a nail as wide as long has no axis of its own: the network leads, the outline only corrects a little', () => {
    expect(Math.abs(lean(measure(wide, [0, -1])))).toBeGreaterThan(30);
    expect(Math.abs(lean(measure(wide, [0, -1], true)))).toBeLessThan(11);
  });
  it('a long nail keeps the axis of its outline', () => {
    const long = nailMask({ len: 56, wid: 28, lean: rad(20) });
    expect(lean(measure(long, [0, -1], true))).toBeCloseTo(20, 0);
  });
  it('two fingers that end up on one nail give one nail, the surer one', () => {
    const at = (cx, conf) => ({ nail: { cx, cy: 50, len: 40, wid: 30, conf } });
    const left = dropDoubles([at(50, 0.8), at(53, 0.95), at(120, 0.7)], ({ nail }) => -nail.conf);
    expect(left.map((f) => f.nail.conf)).toEqual([0.95, 0.7]);
  });
});

describe('a photo: the closer look', () => {
  const NAIL = { cx: 300, cy: 200, ux: 0, uy: -1, len: 60, wid: 40, conf: 0.9, key: 'free0:index', finger: 'index' };

  /** The real closer look at `nails`; how sure the network is of nail i when it fills `fill` of its tile says sure(i, fill). Returns what is kept, and how often it looked. */
  function looked(nails, sure) {
    const fills = [];
    const finder = Object.assign(Object.create(NailFinder.prototype), { iso: new Float32Array(TILE * TILE), finish: (levels, last, from) => ({ ...last, from }) });
    finder.look = (net, level, jobs, each) => {
      for (const job of jobs) {
        const at = nails.indexOf(job.w.from);
        const fill = nails[at].len / job.tile.side;
        fills.push([at, Math.round(fill * 100) / 100]);
        const conf = sure(at, fill);
        each(job, nailMask({ len: nails[at].len * (TILE / job.tile.side), wid: nails[at].wid * (TILE / job.tile.side) }).map((v) => v * conf));
      }
    };
    return { found: finder.fine(null, null, nails), fills };
  }
  const second = { ...NAIL, cx: 420, key: 'free1:middle', finger: 'middle' };

  it('a nail that is clear from very close is not looked at again', () => {
    const { found, fills } = looked([NAIL], () => 0.95);
    expect(found).toHaveLength(1);
    expect(fills).toHaveLength(4);
    expect(Math.min(...fills.map(([, f]) => f))).toBeGreaterThan(0.4);
  });
  it('a nail the network knows only with its finger around it is read from a little further away', () => {
    const { found, fills } = looked([NAIL, second], (i, fill) => (i === 1 && fill > 0.4 ? 0.2 : 0.95));
    expect(found.map((n) => n.key)).toEqual(['free0:index', 'free1:middle']);
    expect(found[0].tile.side).toBeLessThan(0.75 * found[1].tile.side);
    expect(fills.filter(([i, f]) => i === 0 && f < 0.4)).toEqual([]);
  });
  it('what looks like a nail from no distance is dropped', () => {
    expect(looked([NAIL, second], (i) => (i === 1 ? 0.2 : 0.95)).found.map((n) => n.key)).toEqual(['free0:index']);
  });
});

describe('a photo: every nail of a hand', () => {
  const [W, H] = [1600, 1200];
  const up = (cx, cy, more) => ({ cx, cy, ux: 0, uy: -1, len: 60, wid: 44, ...more });
  /** A right hand from behind, fingers up; `s` px per cm, its wrist at (x, y). And its five nails. */
  const cm = [[0, 0], [-2.5, -2], [-4.5, -4], [-5.8, -6], [-6.6, -8], [-3, -9], [-3.2, -13], [-3.3, -15.2], [-3.4, -17.2], [-1, -9.4], [-1, -14], [-1, -16.6], [-1, -18.8], [1, -9], [1.1, -13.2], [1.2, -15.6], [1.2, -17.6], [2.8, -8], [3.1, -11.2], [3.3, -13], [3.4, -14.6]];
  const handAt = (x, y, s) => ({ handedness: 'Right', world: cm.map(([a, b]) => ({ x: a / 100, y: b / 100, z: 0 })), landmarks: cm.map(([a, b]) => ({ x: (x + s * a) / W, y: (y + s * b) / H, z: 0 })) });
  const nailsOf = (x, y, s) => [4, 8, 12, 16, 20].map((i) => {
    const [dx, dy] = [cm[i][0] - cm[i - 1][0], cm[i][1] - cm[i - 1][1]];
    const l = Math.hypot(dx, dy);
    return { cx: x + s * cm[i][0], cy: y + s * cm[i][1], ux: dx / l, uy: dy / l, len: 1.3 * s, wid: s };
  });

  /** What the network sees in this tile: every nail that lies in it and is not too small or too big. Before the closer look it may seem to be `first` times as big, and `off` its place. */
  function seen({ tile, w }, nails, blind, sure) {
    const p = new Float32Array(TILE * TILE);
    for (const n of nails) {
      const [dx, dy] = (!w && n.off) || [0, 0];
      const [cx, cy] = toTile(tile, n.cx + dx, n.cy + dy);
      const k = (TILE / tile.side) * (w ? 1 : n.first || 1);
      if ((!w && (Math.min(cx, cy) < 8 || Math.max(cx, cy) > TILE - 8)) || n.len * k < 13 || n.len * k > 80 || blind?.(tile, n)) continue;
      const lean = Math.atan2(n.uy * tile.ux - n.ux * tile.uy, n.ux * tile.ux + n.uy * tile.uy);
      nailMask({ cx, cy, len: n.len * k, wid: n.wid * k, lean }).forEach((v, i) => (p[i] = Math.max(p[i], sure * v)));
    }
    return p;
  }

  /** The real photo mode; only the network and the pixels are played (`tip` of a thing: how clearly it shows the way to a tip). Returns the nails it finds, the hands it used and how often it asked for another view. */
  function photo(world, { hands = [], views = [], blind, sure = 0.95 } = {}) {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) });
    let asked = 0;
    const finder = Object.assign(Object.create(NailFinder.prototype), { iso: new Float32Array(TILE * TILE), faces: null, probe: { load() {}, skinAround: () => 16, skinNear: () => () => true }, lightOf: () => null });
    finder.finish = (levels, nail, from) => ({ ...nail, alpha: 1, side: from.side });
    finder.look = (net, levels, jobs, each) => {
      for (const job of jobs) {
        const thing = world.find((n) => Math.hypot(n.cx - job.tile.cx, n.cy - job.tile.cy) < 0.4 * job.tile.side);
        Object.assign(job, { looks: 1, way: Float32Array.from({ length: 2 * WAY * WAY }, (_, i) => (i % 2 ? -(thing?.tip ?? 1) : 0)) });
        each(job, seen(job, world, blind, sure));
      }
    };
    const found = finder.photo(null, null, W, H, hands, () => (asked++, views.shift() || null));
    vi.unstubAllGlobals();
    const hit = world.filter((n) => found.nails.some((f) => Math.hypot(f.cx - n.cx, f.cy - n.cy) < 0.25 * n.wid));
    return { ...found, hit: hit.length, wrong: found.nails.length - hit.length, asked };
  }

  it('a found hand shows its five nails', () => {
    const hand = handAt(800, 1000, 40);
    expect(photo(nailsOf(800, 1000, 40), { hands: [hand] })).toMatchObject({ hit: 5, wrong: 0, hands: [hand], asked: 0 });
  });
  it('no hand found: small nails are found all the same, one leads to the others', () => {
    const row = [0, 1, 2, 3].map((i) => up(500 + 75 * i, 600 + 12 * i, { len: 42, wid: 32 }));
    expect(photo(row)).toMatchObject({ hit: 4, wrong: 0, hands: [] });
  });
  it('the hand detector thinks that all fingers but one are bent: the others are found beside it', () => {
    const hand = handAt(800, 1000, 30);
    for (const base of [2, 5, 13, 17]) {
      for (const list of [hand.landmarks, hand.world]) [1, 2, 3].forEach((i) => base + i < 21 && (list[base + i] = { ...list[base], y: list[base].y + (list[0].y - list[base].y) * 0.12 * i }));
    }
    expect(photo(nailsOf(800, 1000, 30), { hands: [hand] })).toMatchObject({ hit: 5, wrong: 0 });
  });
  it('the first look took the fingertip for the nail: the closer look moves on until all of the nail is in its tile', () => {
    for (const [wid, away] of [[44, 50], [44, 70], [30, 100]]) {
      const { nails } = photo([up(800, 600, { len: 60, wid, off: [0, -away] })]);
      expect(nails).toHaveLength(1);
      expect(Math.abs(nails[0].len - 60)).toBeLessThan(2);
      expect(Math.hypot(nails[0].cx - 800, nails[0].cy - 600)).toBeLessThan(2);
    }
  });
  it('a part of a nail is no second nail, the nail beside it is one', () => {
    const nail = up(263, 367, { len: 91, wid: 54 });
    expect(nailOrPart(nail, up(280, 353, { len: 51, wid: 42 }))).toBe(true);
    expect(nailOrPart(up(280, 353, { len: 51, wid: 42 }), nail)).toBe(true);
    expect(nailOrPart(nail, up(263 + 60, 367, { len: 91, wid: 54 }))).toBe(false);
  });
  it('the network hardly sees a nail that lies on its side: a thumb from the left is found with turned tiles', () => {
    const row = [0, 1, 2].map((i) => up(700 + 80 * i, 500));
    const thumb = up(400, 800, { ux: 1, uy: 0 });
    const blind = (tile, n) => Math.abs(tile.ux * n.ux + tile.uy * n.uy) < 0.5;
    expect(photo([...row, thumb], { blind })).toMatchObject({ hit: 4, wrong: 0 });
  });
  it('a stone on a ring is no nail, a nail that lies where rings are worn is one', () => {
    const hand = handAt(800, 1000, 40);
    const [bx, by] = [800 - 40 * 3.1, 1000 - 40 * 11]; // on the lowest bone of the index finger
    const ring = up(bx, by, { len: 44, wid: 40 });
    const painted = (tip) => {
      const { nails } = photo([...nailsOf(800, 1000, 40), { ...ring, tip }], { hands: [hand], sure: 0.9 });
      return [nails.length, nails.some((n) => Math.hypot(n.cx - bx, n.cy - by) < 20)];
    };
    expect(painted(0.3)).toEqual([5, false]);
    expect(painted(1)).toEqual([6, true]);
  });
  it('clear nails that are far too big for the hand: the hand was measured wrongly, its nails are found all the same', () => {
    const hand = handAt(800, 1000, 14);
    const middle = nailsOf(800, 1000, 14)[2];
    // 2.9 and 3.6 cm on that hand; 2.7 is the most a nail can have
    const big = [2.9, 3.6].map((size, i) => ({ ...middle, cx: middle.cx + 80 * i, len: 14 * size * 1.15, wid: (14 * size) / 1.15, first: 0.85 }));
    expect(photo(big, { hands: [hand] })).toMatchObject({ hit: 2, wrong: 0 });
  });
  it('a hand that shows no nail where it should: the next view of the photo is asked, and only as long as needed', () => {
    const wrong = handAt(300, 400, 14);
    const right = handAt(800, 1000, 40);
    const res = photo(nailsOf(800, 1000, 40), { hands: [wrong], views: [[wrong], [right], [wrong]] });
    expect(res).toMatchObject({ hit: 5, wrong: 0, hands: [right], asked: 2 });
  });
  it('a palm: every view is tried, the hand of the photo itself stays, nothing is painted', () => {
    const hand = handAt(800, 1000, 40);
    expect(photo([], { hands: [hand], views: [[handAt(300, 400, 14)]] })).toMatchObject({ nails: [], hands: [hand], asked: 2 });
  });
});

describe('white edge at the tip', () => {
  const SIZE = 192;
  /** A pink nail (40 wide) on skin whose tip is white from `from` px above the middle on; the network saw it only up to there. */
  function french({ from = 34, to = 52, skin = [214, 160, 134], nail = [232, 178, 164], tip = [250, 246, 240] } = {}) {
    const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
    const mask = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      const x = (i % SIZE) + 0.5 - 96;
      const y = 96 - (Math.floor(i / SIZE) + 0.5);
      const on = Math.abs(x) < 30 && y > -46;
      const c = on && y < from ? nail : on && y < to ? tip : skin;
      rgba.set([...c, 255], i * 4);
      mask[i] = on && y < from ? 1 : 0;
    }
    return { rgba, mask };
  }
  const shape = { cx: 96, cy: 102, ux: 0, uy: -1, len: 80, wid: 60 }; // -46 .. 34 above the middle

  it('the outline goes on to where the white ends', () => {
    const { rgba, mask } = french();
    const got = whiteTip(rgba, mask, SIZE, shape);
    expect(got.gain).toBeGreaterThan(15);
    expect(got.gain).toBeLessThan(21);
    const at = (above) => got.mask[Math.floor(96 - above) * SIZE + 96];
    expect(at(48)).toBe(1);
    expect(at(57)).toBe(0);
  });
  it('no white, nothing to add', () => {
    const { rgba, mask } = french({ tip: [214, 160, 134] });
    expect(whiteTip(rgba, mask, SIZE, shape)).toBeNull();
  });
  it('a white table behind the finger is not part of the nail', () => {
    const { rgba, mask } = french({ to: 200 });
    expect(whiteTip(rgba, mask, SIZE, shape)).toBeNull();
  });
  it('a longer nail keeps its cuticle and its sides', () => {
    const nail = { cx: 100, cy: 100, ux: 0, uy: -1, len: 40, wid: 30, left: Array(10).fill(15), right: Array(10).fill(15) };
    const long = longerNail(nail, { gain: 10, turn: 0 });
    expect(long.len).toBe(50);
    expect(long.cy + long.len / 2).toBeCloseTo(120, 6);
    expect(long.left).toEqual(nail.left);
  });
});

describe('where to search next', () => {
  it('the search goes everywhere before it comes back', () => {
    const seen = new Seen();
    const tiles = scanTiles(960, 720, 3);
    const first = seen.pick(tiles, 4, 960, 720, 1);
    const then = seen.pick(tiles, 4, 960, 720, 3);
    expect(new Set([...first, ...then]).size).toBe(8);
    // a place that was just looked at waits
    const rest = new Seen();
    rest.mark(tiles[0], 960, 720, 1);
    expect(rest.pick(tiles, tiles.length, 960, 720, 1).at(-1)).toBe(tiles[0]);
  });
  it('the search goes to the hands first and to the table now and then', () => {
    const seen = new Seen();
    const tiles = scanTiles(960, 720, 3);
    seen.value((x) => x > 640, 960, 720); // skin on the right
    const right = tiles.filter((t) => t.cx > 640);
    const [first] = seen.pick(tiles, 1, 960, 720, 1);
    expect(right).toContain(first);
    expect(seen.worthOf(right[0], 960, 720)).toBeGreaterThan(0.8);
    expect(seen.worthOf(tiles.find((t) => t.cx < 320), 960, 720)).toBeCloseTo(0.1, 6);
    // twenty more looks: the table had its turn as well
    const then = Array.from({ length: 20 }, (_, i) => seen.pick(tiles, 1, 960, 720, 2 + i)[0]);
    expect(then.some((t) => t.cx < 320)).toBe(true);
  });
  it('skin is what looks like the skin beside the nails that are known', () => {
    const colours = { hand: [62, 16, 20], shade: [40, 14, 18], wood: [60, 14, 42], wall: [80, 0, 2] };
    const isSkin = (skins) => {
      const test = ColourProbe.prototype.skinNear.call({ lab: (x) => colours[x] }, skins);
      return Object.keys(colours).filter((c) => test(c));
    };
    expect(isSkin([])).toEqual(['hand', 'shade', 'wood']);
    expect(isSkin([[64, 15, 21]])).toEqual(['hand', 'shade']);
  });
  it('a finger beside a window: bright skin on one side, dark skin on the other, still a finger', () => {
    const nail = { cx: 100, cy: 100, ux: 0, uy: -1, len: 60, wid: 40 };
    const light = [78, 14, 18];
    const dark = [38, 15, 17];
    const around = (at, skins) => ColourProbe.prototype.skinAround.call({ lab: at }, nail, skins);
    const finger = (x) => (x < 100 ? light : dark);
    const alone = around(finger);
    const known = around(finger, [[58, 15, 18]]); // the skin beside the nails that are known
    expect(known).toBe(16);
    expect(alone).toBeLessThan(10);
    const table = () => [70, 1, 2];
    expect(around(table, [[58, 15, 18]])).toBe(0);
  });
  it('what lies on a seam of the first grid is in the middle of a tile of the second', () => {
    const grid = scanTiles(960, 720, 3, null, 0.08);
    const between = scanTiles(960, 720, 3, null, 0.08, true);
    const [a, b] = [grid[0], grid[1]]; // neighbours in one row
    const [c] = grid.filter((t) => t.cx === a.cx && t !== a); // the one below
    expect(between[0].cx).toBeCloseTo((a.cx + b.cx) / 2, 6);
    expect(Math.abs(between[0].cy - a.cy)).toBeCloseTo(Math.abs(c.cy - a.cy) / 2, 6);
  });
  it('looks to both sides of a nail, not outside the picture', () => {
    const nail = { cx: 100, cy: 300, ux: 0, uy: -1, len: 60, wid: 40 };
    const [l, r] = besideTiles(nail, 960, 720);
    expect([l.cx, r.cx]).toEqual([36, 164]);
    expect(besideTiles({ ...nail, cx: 30 }, 960, 720)).toHaveLength(1);
  });
});

describe('a nail was just found', () => {
  /** Runs the search once per picture with nothing to find and returns the tiles it looked at in each. */
  function searched(nails, pictures) {
    const looks = [];
    const finder = Object.assign(Object.create(NailFinder.prototype), {
      probe: { load() {}, skinNear: () => () => true, lab: () => null },
      lightOf: () => null,
      scan: (net, levels, tiles) => (looks.push(tiles), []),
    });
    finder.reset();
    const last = nails.map((nail) => ({ nail, at: [nail.cx, nail.cy] }));
    for (let i = 0; i < pictures; i += 1) {
      finder.frameNo += 1;
      finder.scanFrame(null, [{}], 960, 720, [{ tile: { cx: 480, cy: 360, side: 100 } }], last);
    }
    return looks;
  }
  it('the search looks at once to both sides of it, and only once', () => {
    const nail = { cx: 480, cy: 360, ux: 0, uy: -1, len: 60, wid: 40 };
    const sides = besideTiles(nail, 960, 720);
    const looks = searched([nail], 4);
    expect(looks[0].slice(-2)).toEqual(sides);
    expect(looks.map((tiles) => tiles.length)).toEqual([SLOTS + 2, SLOTS, SLOTS, SLOTS]);
  });
  it('four new nails at once: never more extra looks than one strip', () => {
    const nails = [200, 320, 440, 560].map((cx) => ({ cx, cy: 360, ux: 0, uy: -1, len: 60, wid: 40 }));
    const looks = searched(nails, 3);
    expect(looks.map((tiles) => tiles.length)).toEqual([SLOTS + 4, SLOTS + 4, SLOTS]);
  });
});

describe('one nail or two', () => {
  const blobAt = (m, x, y) => {
    const b = findBlobs(m).find((v) => inBlob(v.id, x, y));
    return b.id;
  };
  it('two places on one nail are one nail, along it and across it', () => {
    const one = nailMask({ len: 56, wid: 36 });
    const id = blobAt(one, 48, 48);
    expect(twoNails(one, id, [48, 38], [48, 60])).toBe(false);
    expect(twoNails(one, id, [40, 48], [56, 48])).toBe(false);
  });
  it('two nails side by side are two, with a seam or without one', () => {
    const pair = both(nailMask({ cx: 33, len: 44, wid: 32 }), nailMask({ cx: 63, len: 44, wid: 32 }));
    expect(twoNails(pair, blobAt(pair, 33, 48), [33, 48], [63, 48])).toBe(true);
    const seam = nailMask({ len: 60, wid: 60 });
    const id = blobAt(seam, 30, 48);
    expect(twoNails(seam, id, [34, 48], [62, 48])).toBe(false);
    for (let y = 0; y < TILE; y += 1) for (let x = 47; x < 50; x += 1) seam[y * TILE + x] = Math.min(seam[y * TILE + x], 0.55);
    expect(twoNails(seam, blobAt(seam, 30, 48), [34, 48], [62, 48])).toBe(true);
  });
  it('a direction goes from the picture into the tile and back', () => {
    const t = makeTile(100, 80, 60, 0.6, -0.8);
    const [x, y] = wayInTile(t, 0.6, -0.8);
    expect([x, y].map((v) => +v.toFixed(6))).toEqual([0, -1]);
    expect(wayInFrame(t, ...wayInTile(t, 0.28, 0.96)).map((v) => +v.toFixed(6))).toEqual([0.28, 0.96]);
  });
});

describe('smooth outline', () => {
  const real = nailMask();
  const ragged = nailMask({ bump: (a) => 0.09 * Math.sin(a * 17) + 0.05 * Math.sin(a * 29) });
  const shape = (m) => ({ ...measure(m) });

  it('a clean nail stays as it is', () => {
    expect(iou(smoothOutline(real, TILE, shape(real)), real)).toBeGreaterThan(0.95);
  });
  it('ragged edges become calm and come closer to the real nail', () => {
    const out = smoothOutline(ragged, TILE, shape(ragged));
    expect(iou(out, real)).toBeGreaterThan(iou(ragged, real));
    const wobble = (r) => r.reduce((s, v, i) => s + Math.abs(r[(i + 1) % r.length] - 2 * v + r[(i + r.length - 1) % r.length]), 0);
    expect(wobble(outlineOf(ragged, TILE, shape(ragged)).r)).toBeLessThan(2);
  });
  it('a long coffin tip keeps its corners', () => {
    // straight sides that run together, cut off at the tip
    const coffin = new Float32Array(TILE * TILE);
    for (let y = 0; y < TILE; y += 1) {
      for (let x = 0; x < TILE; x += 1) {
        const up = (48 - y - 0.5) / 33; // -1 cuticle .. 1 tip
        const half = up < 0 ? 13 * Math.sqrt(Math.max(0, 1 - up * up)) : 13 * (1 - 0.45 * up);
        coffin[y * TILE + x] = Math.abs(up) <= 1 ? Math.min(1, Math.max(0, half - Math.abs(x + 0.5 - 48) + 0.5)) : 0;
      }
    }
    const out = smoothOutline(coffin, TILE, shape(coffin));
    expect(iou(out, coffin)).toBeGreaterThan(0.955);
    expect(out[18 * TILE + 41] + out[18 * TILE + 54]).toBeGreaterThan(1.6); // both corners are painted
  });
  it('a small notch beside the fingertip is closed', () => {
    const notch = real.slice();
    for (let y = 40; y < 47; y += 1) for (let x = 60; x < TILE; x += 1) notch[y * TILE + x] = 0;
    expect(smoothOutline(notch, TILE, shape(real))[43 * TILE + 60]).toBeGreaterThan(0.8);
  });
  it('a nail has no dents', () => {
    const round = new Float64Array(72).fill(20);
    expect(Array.from(noDents(round), (v) => +v.toFixed(6))).toEqual(Array.from(round));
    const dent = round.slice();
    dent[10] = 14;
    dent[11] = 13;
    const out = noDents(dent);
    expect(Math.min(...out)).toBeGreaterThan(19.5);
    expect(Math.max(...out)).toBeCloseTo(20, 9);
  });
  it('one wrong spike does not pull the outline with it', () => {
    const spike = real.slice();
    for (let y = 44; y < 50; y += 1) for (let x = 60; x < 74; x += 1) spike[y * TILE + x] = 1;
    const out = smoothOutline(spike, TILE, shape(real));
    expect(out[47 * TILE + 72]).toBe(0);
    expect(iou(out, real)).toBeGreaterThan(0.93);
  });
  it('never paints where the network is sure there is no nail (a finger in front)', () => {
    const cut = real.slice();
    for (let y = 0; y < TILE; y += 1) for (let x = 53; x < TILE; x += 1) cut[y * TILE + x] = 0;
    const out = smoothOutline(real, TILE, shape(real), 1.3, cut);
    expect(out[48 * TILE + 58]).toBe(0);
    expect(out[48 * TILE + 46]).toBe(1);
  });
  it('without a clear shape nothing is invented', () => {
    const empty = new Float32Array(TILE * TILE);
    expect(smoothOutline(empty, TILE, { cx: 48, cy: 48, ux: 0, uy: -1, len: 40, wid: 30 })).toBe(empty);
  });
});

describe('from frame to frame', () => {
  it('nail in the tile -> nail in the picture', () => {
    const t = makeTile(400, 300, 192, 1, 0); // finger points to the right
    const n = nailInFrame(t, measure(nailMask({ cy: 40 })), { finger: 'index' });
    expect(n.ux).toBeCloseTo(1, 2);
    expect(n.cx).toBeGreaterThan(400);
    expect(n.cy).toBeCloseTo(300, 0);
    expect(n.len).toBeGreaterThan(n.wid);
  });
  it('the outline moves with the nail', () => {
    const a = nailMask();
    const m = measure(a);
    const t0 = makeTile(100, 100, 96, 0, -1);
    const t1 = makeTile(140, 90, 96, 0, -1);
    const n0 = nailInFrame(t0, m, {});
    const n1 = nailInFrame(t1, m, {});
    const cur = a.slice();
    expect(carryMask(cur, a, carryMap(t1, n1, t0, n0), 0.5)).toBeGreaterThan(0.95);
    expect(iou(cur, a)).toBeGreaterThan(0.97);
    // a completely different mask is never mixed in
    const other = nailMask({ cx: 20, cy: 20, len: 20, wid: 16 });
    const keep = a.slice();
    carryMask(keep, other, [1, 0, 0, 0, 1, 0], 0.5);
    expect(keep).toEqual(a);
  });
  it('enlarging a mask keeps its place', () => {
    const big = warpMask(nailMask(), [1, 0, 0, 0, 1, 0], new Float32Array(192 * 192), TILE, 192);
    expect(big[96 * 192 + 96]).toBeCloseTo(1, 5);
    expect(big[96 * 192 + 20]).toBe(0);
  });
  it('a nail that is turned round stays in its place', () => {
    const n = { cx: 5, cy: 6, ux: 0.6, uy: -0.8, len: 30, wid: 20, left: [1, 2, 3], right: [4, 5, 6] };
    expect(turnRound(n)).toMatchObject({ cx: 5, cy: 6, ux: -0.6, uy: 0.8, left: [6, 5, 4], right: [3, 2, 1] });
    expect(turnRound(turnRound(n))).toEqual(n);
  });
  it('the nail faces the camera, axes stay square', () => {
    const b = nailBasis(null, 'index', 0.6, -0.8);
    expect(b.slice(6)).toEqual([0, 0, 1]);
    const world = Array.from({ length: 21 }, (_, i) => ({ x: ((i - 1) % 4) * 0.001 + Math.floor((i - 1) / 4) * 0.02, y: -((i - 1) % 4) * 0.02, z: ((i - 1) % 4) * -0.01 }));
    const c = nailBasis({ world, handedness: 'Right' }, 'middle', 0, -1);
    const dot = (i, j) => c[i] * c[j] + c[i + 1] * c[j + 1] + c[i + 2] * c[j + 2];
    expect(dot(0, 3)).toBeCloseTo(0, 6);
    expect(dot(3, 6)).toBeCloseTo(0, 6);
    expect(dot(6, 6)).toBeCloseTo(1, 6);
    expect(c[8]).toBeGreaterThan(0);
  });
  it('light stays inside what a photo can show', () => {
    expect(nailLight(0.4, 0.3, true)).toBeCloseTo(1, 5);
    expect(nailLight(0.001, 0.001, true)).toBe(0.55);
    expect(nailLight(1, 1, false)).toBe(1.15);
  });
});

describe('colour edge', () => {
  const size = 96;
  const paint = (mask, nail, skin) => {
    const px = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
      const c = mask[i] >= 0.5 ? nail : skin;
      px.set([...c, 255], i * 4);
    }
    return px;
  };
  it('moves the outline onto the edge the picture shows', () => {
    const truth = nailMask({ wid: 34 });
    const seen = nailMask({ wid: 31 });
    const out = refineEdge(paint(truth, [180, 20, 30], [215, 170, 145]), seen, size, 1);
    expect(iou(out, truth)).toBeGreaterThan(iou(seen, truth));
  });
  it('keeps the network answer where nail and skin look alike', () => {
    const seen = nailMask();
    const out = refineEdge(paint(seen, [214, 170, 146], [215, 170, 145]), seen, size, 1);
    expect(iou(out, seen)).toBeGreaterThan(0.97);
  });
});
