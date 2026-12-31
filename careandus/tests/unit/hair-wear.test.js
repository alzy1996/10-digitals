// The hairstyle on the head: where it sits, how it hangs, and how the picture without the own hair is made.
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEAD_POINTS, REACH, behindCheek, createSwing, faceReach, headFrom, layStyle, wearStyle } from '../../src/ai/hair/style/fit.js';
import { steadyMask, steadyPoints } from '../../src/ai/hair/live/steady.js';
import { beardStays, faceSkin, skinStays } from '../../src/ai/hair/analysis/profile.js';
import { faceLight, hairTone, partingOf, readScene, sideLight } from '../../src/ai/hair/render/scene.js';
import { colourIn, hairInTheWay, headSpace, holeFrom, leftovers, materials, neckline, ownHairIsShort, rim, shoulderLine } from '../../src/ai/hair/style/plate.js';
import hairstyles from '../../src/data/hairstyles.json';
import cuts from '../../src/data/cuts.json';
import { person } from '../fixtures/person.js';

/** A picture-sized map filled by fn(X, Y) in head centimetres. */
function draw(w, h, pts, fn) {
  const head = headSpace(pts);
  return Float32Array.from({ length: w * h }, (_, i) => fn(...head.to((i % w) + 0.5, Math.floor(i / w) + 0.5)));
}

describe('the head in the picture', () => {
  it('finds size, place and turn from the face points', () => {
    const head = headFrom(person({ s: 11, cx: 300, cy: 250 }));
    expect(head.pxPerCm).toBeCloseTo(11, 3);
    expect(head.mx[3]).toBeCloseTo(300, 3);
    expect(head.my[3]).toBeCloseTo(250, 3);
    expect(Math.max(...head.outline.map(Math.abs))).toBeLessThan(0.02);
    expect(Math.abs(headFrom(person({ turn: 0.5 })).turn)).toBeGreaterThan(0.3);
  });
  it('centimetres to pixels and back', () => {
    const head = headSpace(person({ tilt: 0.3, turn: 0.2 }));
    const [x, y] = head.from(...head.to(123, 87));
    expect(x).toBeCloseTo(123, 6);
    expect(y).toBeCloseTo(87, 6);
  });
});

describe('wearing a hairstyle', () => {
  const pts = person({ s: 9, cx: 260, cy: 230 });
  const mesh = layStyle({ width: 520, height: 640, points: HEAD_POINTS.map(([id]) => pts[id]), tips: 0.9 });

  it('on the head it was made for, the picture lies exactly where it was', () => {
    const at = wearStyle(mesh, headFrom(pts));
    let worst = 0;
    for (let v = 0; v < mesh.count; v += 1) worst = Math.max(worst, Math.hypot(at[v * 2] - mesh.uv[v * 2] * 520, at[v * 2 + 1] - mesh.uv[v * 2 + 1] * 640));
    expect(worst).toBeLessThan(1);
  });
  it('a head twice as big wears it twice as big', () => {
    const a = wearStyle(mesh, headFrom(pts));
    const b = wearStyle(mesh, headFrom(person({ s: 18, cx: 260, cy: 230 })));
    const wide = (p) => p[(mesh.count - 1) * 2] - p[(mesh.count - 27) * 2];
    expect(wide(b) / wide(a)).toBeCloseTo(2, 1);
  });
  it('long hair hangs down when the head tilts', () => {
    const tilt = 0.35;
    const at = wearStyle(mesh, headFrom(person({ s: 9, cx: 260, cy: 230, tilt })));
    const middle = (row) => row * 27 + 13;
    const [top, tip] = [middle(20), middle(36)];
    const lean = Math.atan2(at[top * 2] - at[tip * 2], at[tip * 2 + 1] - at[top * 2 + 1]);
    expect(Math.abs(lean)).toBeLessThan(tilt * 0.45);
  });
  it('a turned head gets hair behind the far cheek, a straight or nodding one does not', () => {
    expect(behindCheek(headFrom(pts))).toBeNull();
    expect(behindCheek(headFrom(person({ tilt: 0.4 })))).toBeNull();
    const right = behindCheek(headFrom(person({ s: 9, turn: 0.5 })));
    const left = behindCheek(headFrom(person({ s: 9, turn: -0.5 })));
    expect(right.far).toBe(1); // the nose points to the right, the far cheek is on the right
    expect(right.x).toBeLessThan(-9 * 1.5); // moved in towards the face
    expect(left.far).toBe(-1);
    expect(left.x).toBeCloseTo(-right.x, 6);
  });
  it('the outline of the face is measured all around', () => {
    const reach = faceReach(pts);
    const past = ([x, y]) => Math.max(...Array.from(reach, (r, k) => x * Math.cos((k / REACH) * 2 * Math.PI) + y * Math.sin((k / REACH) * 2 * Math.PI) - r));
    expect(Math.max(...pts.map(past))).toBeLessThan(0.001); // no point of the face lies outside
    expect(past([260 + 9 * 9.5, 230])).toBeGreaterThan(9); // a place beside the ear does
  });
  it('the tips swing after a movement and come to rest', () => {
    const swing = createSwing();
    const at = (cx) => headFrom(person({ s: 9, cx, cy: 230 }));
    expect(swing(at(200), 1 / 30)).toBeCloseTo(0, 6);
    const pushed = swing(at(230), 1 / 30);
    expect(pushed).toBeLessThan(-1);
    let last = pushed;
    for (let i = 0; i < 90; i += 1) last = swing(at(230), 1 / 30);
    expect(Math.abs(last)).toBeLessThan(0.05);
  });
  it('on a slow phone they come to rest just as fast', () => {
    const at = (cx) => headFrom(person({ s: 9, cx, cy: 230 }));
    for (const fps of [30, 10, 4, 2]) {
      const swing = createSwing();
      swing(at(200), 1 / fps);
      let last;
      for (let t = 0; t < 0.5; t += 1 / fps) last = swing(at(230), 1 / fps);
      expect([fps, Math.abs(last) < 0.3]).toEqual([fps, true]);
    }
  });
});

describe('calm but never late', () => {
  it('flicker is damped, a real change passes at once', () => {
    const first = steadyMask(Float32Array.of(0.8, 0.2), null);
    const next = steadyMask(Float32Array.of(0.84, 0.95), first);
    expect(next[0]).toBeLessThan(0.825);
    expect(next[1]).toBeGreaterThan(0.94);
  });
  it('a moving face is not held back', () => {
    const a = person();
    const still = a.map(([x, y]) => [x + 0.2, y]);
    expect(steadyPoints(still, a)[10][0] - a[10][0]).toBeLessThan(0.15);
    const moved = a.map(([x, y]) => [x + 12, y]);
    expect(steadyPoints(moved, a)).toBe(moved);
  });
});

describe('light and own colour', () => {
  const grey = (v, n) => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 255 : v));

  it('a normal picture leaves new colours alone, a dim one darkens them', () => {
    const day = readScene(grey(205, 400), 20, 20);
    day.forEach((v) => expect(v).toBeCloseTo(1, 1));
    expect(readScene(grey(90, 400), 20, 20)[1]).toBeLessThan(0.6);
  });
  it('without open eyes the face says nothing about the light', () => {
    const pts = person();
    const closed = grey(170, 400 * 420);
    for (const id of [159, 386]) {
      for (let y = -14; y <= 14; y += 1) for (let x = -24; x <= 24; x += 1) closed.fill(60, ((Math.round(pts[id][1]) + y) * 400 + Math.round(pts[id][0]) + x) * 4, ((Math.round(pts[id][1]) + y) * 400 + Math.round(pts[id][0]) + x) * 4 + 3);
    }
    expect(faceLight(grey(170, 400 * 420), 400, 420, pts).cast).toEqual([0, 0]); // no colour in the skin: a black-and-white photo
    expect(faceLight(closed, 400, 420, pts)).toBeNull();
    expect(faceLight(grey(120, 100), 10, 10, pts.slice(0, 468))).toBeNull();
  });
  it('finds the side the light comes from, and nothing on a turned head', () => {
    /** Skin that gets lighter to the right by `stops` per centimetre. */
    const lit = (stops) => {
      const lum = (x) => 0.3 * 2 ** (((x % 400) - 200) / 8 * stops);
      const code = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
      return Uint8ClampedArray.from({ length: 400 * 420 * 4 }, (_, i) => (i % 4 === 3 ? 255 : code(Math.min(1, lum(i >> 2)))));
    };
    expect(sideLight(lit(0.1), 400, 420, person())).toBeCloseTo(0.085, 2);
    expect(sideLight(lit(-0.1), 400, 420, person())).toBeCloseTo(-0.085, 2);
    expect(sideLight(lit(0), 400, 420, person())).toBeCloseTo(0, 5);
    expect(sideLight(lit(0.1), 400, 420, person({ turn: 0.9 }))).toBe(0);
    expect(sideLight(lit(0.1), 400, 420, person({ cx: 900 }))).toBe(0); // the face is outside the picture
  });
  it('the tint of the own hair comes from its lit half', () => {
    const data = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i += 1) data.set(i < 50 ? [30, 30, 30, 255] : [170, 110, 60, 255], i * 4);
    const tone = hairTone(data, 10, 10, () => 1);
    expect(tone.color[0] / tone.color[2]).toBeGreaterThan(3);
    expect(tone.spread).toBeGreaterThan(1);
    expect(hairTone(data, 10, 10, () => 0.2)).toBeNull();
  });
  it('the parting starts at the top of the forehead and points to the crown', () => {
    const pts = person({ s: 8 });
    const [x, y, ux, uy] = partingOf(pts);
    expect([x, y]).toEqual(pts[10]);
    expect(ux).toBeCloseTo(0, 6);
    expect(uy).toBeLessThan(-0.1);
    expect(partingOf(null)).toBeNull();
  });
});

describe('the photo without its hair', () => {
  const W = 400;
  const H = 480;
  const pts = person({ s: 8, cx: 200, cy: 150 });
  const cap = (X, Y) => Math.hypot(X / 10, (Y - 3) / 12) < 1 && !(Math.abs(X) < 6.5 && Y < 6);
  const long = (X, Y) => cap(X, Y) || (Math.abs(X) > 5.5 && Math.abs(X) < 12 && Y < 5 && Y > -25);

  it('tells short, long and very long hair apart', () => {
    const is = (fn) => draw(W, H, pts, (X, Y) => (fn(X, Y) ? 1 : 0));
    expect(ownHairIsShort(is(cap), W, H, pts)).toBe(true);
    expect(ownHairIsShort(is(long), W, H, pts)).toBe(false);
    expect(hairInTheWay(is(long), W, H, pts)).toBe('');
    const small = person({ s: 6, cx: 200, cy: 110 });
    expect(hairInTheWay(draw(W, H, small, (X, Y) => (cap(X, Y) || (Math.abs(X) > 5.5 && Math.abs(X) < 12 && Y < 5 && Y > -55) ? 1 : 0)), W, H, small)).toBe('long');
    expect(hairInTheWay(is((X, Y) => long(X, Y) || (X > 1.5 && X < 9 && Y > -6)), W, H, pts)).toBe('eye');
  });
  it('the hole covers the hair with a margin and leaves the eyes and loose spots alone', () => {
    const alpha = draw(W, H, pts, (X, Y) => (cap(X, Y) ? 1 : 0));
    alpha[470 * W + 20] = 1; // a dark button far away
    const hole = holeFrom(alpha, W, H, 200, 240, 5, pts);
    const head = headSpace(pts.map(([x, y]) => [x / 2, y / 2]));
    const at = (X, Y) => {
      const [x, y] = head.from(X, Y);
      return hole[Math.round(y) * 200 + Math.round(x)];
    };
    expect(at(0, 12)).toBe(1);
    expect(at(0, 15.8)).toBe(1); // margin
    expect(at(0, 17.8)).toBe(0);
    expect(at(-3.2, 2.6)).toBe(0);
    expect(hole[235 * 200 + 10]).toBe(0);
  });

  // shoulders of a real person: a smooth slope from the neck, seen from 15 cm outwards
  const slope = (X) => -12 - 0.33 * Math.max(0, Math.abs(X) - 5.6) - 0.004 * Math.max(0, Math.abs(X) - 5.6) ** 3;
  const body = (X, Y) => (Math.abs(X) < 5.6 && Y > -13 ? Y < -4 : Y < slope(X));

  it('the shoulder under the hair meets the shoulder that can be seen, without a step', () => {
    const head = headSpace(pts);
    const wall = draw(W, H, pts, (X, Y) => (body(X, Y) || Math.hypot(X / 7.6, Y / 9) < 1 ? 0 : 1));
    const hole = Uint8Array.from(draw(W, H, pts, (X, Y) => (Math.abs(X) < 14 && Y > -26 && Math.abs(X) > 5 ? 1 : 0)));
    const line = shoulderLine(wall, hole, W, H, head);
    for (const side of [-1, 1]) {
      let last = null;
      for (let X = 6.5; X < 13.8; X += 0.25) {
        const [x] = head.from(side * X, 0);
        const y = line[Math.round(x)];
        expect(Number.isNaN(y)).toBe(false);
        const real = head.from(side * X, slope(X))[1];
        expect(Math.abs(y - real)).toBeLessThan(2.4 * head.cm);
        if (last !== null) expect(y - last).toBeGreaterThan(-0.05 * head.cm); // it never rises again: no horns
        last = y;
      }
      const [xe] = head.from(side * 14.2, 0);
      const seen = head.from(side * 14.2, slope(14.2))[1];
      const [xi] = head.from(side * 13.6, 0);
      expect(Math.abs(line[Math.round(xi)] - seen)).toBeLessThan(1.2 * head.cm);
      expect(Number.isNaN(line[Math.round(xe + side * head.cm)])).toBe(true); // the visible part stays as it is
    }
  });
  it('inside the neckline is skin, beside it are clothes; bare shoulders have no neckline', () => {
    const head = headSpace(pts);
    const none = new Uint8Array(W * H);
    const skin = draw(W, H, pts, (X, Y) => (Math.abs(X) < 5 && Y > -17 && Y < -10 ? 1 : 0));
    const cloth = draw(W, H, pts, (X, Y) => (Y < -17 || (Math.abs(X) > 7 && Y < -14) ? 1 : 0));
    const beyond = neckline(skin, cloth, none, W, H, head);
    expect(beyond(0, -15)).toBeLessThan(0.05);
    expect(beyond(12, -16)).toBeGreaterThan(0.9);
    const bare = neckline(draw(W, H, pts, (X, Y) => (Y > -24 && Y < -10 ? 1 : 0)), new Float32Array(W * H), none, W, H, head);
    expect(bare(12, -16)).toBe(0);
  });
  it('beside the head there is wall, below the shoulder line there are clothes, whatever the drawing says', () => {
    const w = 200;
    const h = 240;
    const small = pts.map(([x, y]) => [x / 2, y / 2]);
    const head = headSpace(small);
    const hole = Uint8Array.from(draw(w, h, small, (X, Y) => (long(X, Y) ? 1 : 0)));
    const skull = (X, Y) => Math.hypot(X / 7.4, (Y - 0.5) / 9.4) < 1 || (Math.abs(X) < 5 && Y > -14 && Y < -5);
    const isBody = (X, Y) => body(X, Y) && !skull(X, Y);
    // the drawing invents hair beside the neck and a patch of skin on the shirt
    const hair = draw(w, h, small, (X, Y) => (Math.abs(X) > 7 && Math.abs(X) < 11 && Y > -10 && Y < 0 ? 1 : 0));
    const patch = (X, Y) => X > 8 && X < 10 && Y < -19 && Y > -22;
    const map = (fn) => draw(w, h, small, (X, Y) => (fn(X, Y) ? 0.95 : 0.01)).map((v, i) => (hair[i] ? 0 : v));
    const zero = new Float32Array(w * h);
    const { share } = materials(
      [map((X, Y) => !isBody(X, Y) && !skull(X, Y)), hair, map((X, Y) => (skull(X, Y) && Y < -5) || patch(X, Y)), map((X, Y) => skull(X, Y) && Y >= -5), map((X, Y) => isBody(X, Y) && !patch(X, Y)), zero],
      hole,
      w,
      h,
      { head, face: Uint8Array.from(draw(w, h, small, (X, Y) => (Math.hypot(X / 7, Y / 9) < 1 ? 1 : 0))), ears: new Uint8Array(w * h) },
    );
    const what = (X, Y) => {
      const [x, y] = head.from(X, Y);
      const i = (Math.floor(y) * w + Math.floor(x)) * 3;
      return [share[i], share[i + 1], share[i + 2]].indexOf(Math.max(share[i], share[i + 1], share[i + 2]));
    };
    expect(what(9.2, -4)).toBe(0); // invented hair is gone
    expect(what(-9.2, 2)).toBe(0);
    expect(what(0, 9)).toBe(1); // the forehead goes on under the hair
    expect(what(9, -20.5)).toBe(2); // the lost patch is shirt
    expect(what(-9, -20)).toBe(2);
  });
  it('filled pixels take the real colour around them, a foreign colour does not stay', () => {
    const w = 60;
    const h = 40;
    const n = w * h;
    const data = new Uint8ClampedArray(n * 4);
    const share = new Float32Array(n * 3);
    const hole = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const x = i % w;
      const y = Math.floor(i / w);
      const c = x < 30 ? 0 : 2;
      share[i * 3 + c] = 1;
      hole[i] = y > 10 && y < 30 && x > 10 && x < 50 ? 1 : 0;
      const real = c ? [40, 60, 150] : [200, 190, 180];
      data.set(hole[i] ? [220, 60, 200, 255] : [...real, 255], i * 4); // the drawing is pink
    }
    colourIn(data, hole, { share, fits: new Float32Array(n).fill(1) }, w, h);
    const at = (x, y) => [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];
    at(18, 20).forEach((v, j) => expect(Math.abs(v - [200, 190, 180][j])).toBeLessThan(8));
    at(42, 20).forEach((v, j) => expect(Math.abs(v - [40, 60, 150][j])).toBeLessThan(8));
  });
  it('real skin beside the hair counts as a colour source although the network is not quite sure', () => {
    const [w, h] = [60, 40];
    const n = w * h;
    const data = new Uint8ClampedArray(n * 4);
    const share = new Float32Array(n * 3);
    const hole = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const x = i % w;
      hole[i] = x > 20 && x < 40 ? 1 : 0;
      const sure = x < 8 ? 1 : 0.75; // sure only far away, where the skin lies in the shade
      share.set([1 - sure, sure, 0], i * 3);
      data.set([...(x < 8 ? [170, 130, 110] : [205, 160, 135]), 255], i * 4);
    }
    colourIn(data, hole, { share, fits: new Float32Array(n) }, w, h);
    const red = data[(20 * w + 22) * 4];
    expect(Math.abs(red - 205)).toBeLessThan(6); // goes on from its neighbour, no seam
  });
  it('a curl on the cheek that the mask forgot goes, a mole in the middle of the face stays', () => {
    const [w, h] = [80, 60];
    const n = w * h;
    const photo = new Uint8ClampedArray(n * 4);
    const share = new Float32Array(n * 3);
    const hole = new Uint8Array(n);
    const no = new Uint8Array(n);
    const curl = (x, y) => Math.abs(y - 30) < 2 && x >= 20 && x < 29;
    const mole = (x, y) => Math.hypot(x - 60, y - 30) < 2.5;
    for (let i = 0; i < n; i += 1) {
      const [x, y] = [i % w, Math.floor(i / w)];
      hole[i] = x < 20 ? 1 : 0;
      share[i * 3 + 1] = 1;
      photo.set(hole[i] || curl(x, y) || mole(x, y) ? [40, 28, 22, 255] : [205 - x * 0.4, 160 - x * 0.3, 135, 255], i * 4);
    }
    const added = leftovers(photo, hole, share, w, h, { cm: 10, face: no.map(() => 1), skip: no, keep: no });
    expect(added).toBeGreaterThan(20);
    expect(hole[30 * w + 26]).toBe(1);
    expect(hole[30 * w + 60]).toBe(0);
    expect(hole[45 * w + 26]).toBe(0);
  });
  it('on the rim the sharp photo stays unless a strand was there', () => {
    const w = 30;
    const photo = new Uint8ClampedArray(w * w * 4).fill(200);
    const clean = new Uint8ClampedArray(w * w * 4).fill(202);
    const [sx, sy] = [6, 20];
    for (let j = 0; j < 3; j += 1) photo[(sy * w + sx) * 4 + j] = 90; // a dark strand
    const hole = new Uint8Array(w * w).fill(1);
    const sure = Uint8Array.from({ length: w * w }, (_, i) => (i % w > 20 ? 1 : 0));
    const use = rim(photo, clean, hole, sure, w, w);
    expect(use[5 * w + 25]).toBe(1);
    expect(use[sy * w + sx]).toBeCloseTo(1, 5);
    expect(use[5 * w + 6]).toBeCloseTo(0.5, 5);
    expect(rim(photo, clean, new Uint8Array(w * w), new Uint8Array(w * w), w, w)[0]).toBe(0);
  });
});

describe('no dye on the face', () => {
  const [w, h, cm] = [320, 320, 9];
  const pts = person({ s: cm, cx: 160, cy: 170 });
  const at = (p, dx = 0, dy = 0) => Math.round(p[1] + dy * cm) * w + Math.round(p[0] + dx * cm);
  const beside = Math.sign(pts[454][0] - pts[234][0]);
  const ear = at(pts[454], 1.2 * beside, 0);
  const brow = at(pts[105]);
  const temple = at(pts[454], 0.2 * beside, -5.4);
  const labels = new Uint8Array(w * h).fill(3);
  const run = (value, classes = labels) => skinStays(new Float32Array(w * h).fill(value), faceSkin(classes, pts, w, h));

  it('an unsure mask gives way on the ear and on the brow, not at the hairline', () => {
    const mask = run(0.5);
    expect(mask[ear]).toBeLessThan(0.02);
    expect(mask[brow]).toBeLessThan(0.02);
    expect(mask[temple]).toBeCloseTo(0.5, 5);
  });
  it('hair that really lies over the ear or the brow stays hair', () => {
    const mask = run(0.95);
    expect(mask[ear]).toBeCloseTo(0.95, 5);
    expect(mask[brow]).toBeCloseTo(0.95, 5);
  });
  it('where the class map says hair nothing is taken away', () => {
    const mask = run(0.5, new Uint8Array(w * h).fill(1));
    expect(mask.every((v) => v === 0.5)).toBe(true);
  });
  it('a face too small to measure changes nothing', () => {
    expect(faceSkin(labels, person({ s: 0.5 }), w, h)).toBeNull();
  });
});

describe('the list of hairstyles', () => {
  const folder = new URL('../../public/hair/', import.meta.url);
  const data = JSON.parse(readFileSync(new URL('styles.json', folder), 'utf8'));

  it.each(hairstyles.map((s) => [s.id, s]))('%s has its picture, its thumbnail, face points and both names', (id, s) => {
    expect(existsSync(new URL(`${id}.webp`, folder))).toBe(true);
    expect(existsSync(new URL(`${id}-pick.webp`, folder))).toBe(true);
    expect(data[id].points).toHaveLength(HEAD_POINTS.length);
    expect(data[id].spread).toBeGreaterThan(0.4);
    expect(data[id].tips).toBeGreaterThan(0.3);
    expect(Math.abs(data[id].side)).toBeLessThanOrEqual(0.05);
    expect(s.name.en).toMatch(/[a-z]/i);
    expect(s.name.ar).toMatch(/[\u0600-\u06ff]/);
    expect(['women', 'men']).toContain(s.group);
    for (const c of s.cuts) expect(cuts.some((x) => x.id === c)).toBe(true);
  });
  it('no picture without an entry', () => {
    expect(Object.keys(data).sort()).toEqual(hairstyles.map((s) => s.id).sort());
  });
});

describe('a beard keeps its own colour', () => {
  const [w, h] = [400, 420];
  const pts = person({ s: 10, cx: 200, cy: 180 }); // 10 px per cm
  const chin = pts[152];
  const width = pts[454][0] - pts[234][0];
  // hair on the head, a full beard the networks are half sure of, and (or not) hair hanging down on one side
  const picture = (hangs) => {
    const mask = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const side = Math.abs(x - 200);
        if (y < pts[10][1] + 10 && y > 40 && side < width / 2) mask[y * w + x] = 1;
        if (y > chin[1] - 30 && y < chin[1] + 35 && side < width * 0.45) mask[y * w + x] = 0.7;
        if (hangs && x < pts[234][0] && x > pts[234][0] - 45 && y > 60 && y < 380) mask[y * w + x] = 1;
      }
    }
    return mask;
  };
  const at = (mask, x, y) => mask[Math.round(y) * w + Math.round(x)];
  it('short hair: nothing below the mouth is dyed, the hair on the head is', () => {
    const mask = beardStays(picture(false), pts, w, h);
    expect(at(mask, 200, chin[1] + 10)).toBeLessThan(0.01);
    expect(at(mask, 160, chin[1] - 10)).toBeLessThan(0.01);
    expect(at(mask, 200, pts[10][1])).toBe(1);
  });
  it('hair that hangs beside the face switches the rule off', () => {
    const mask = beardStays(picture(true), pts, w, h);
    expect(at(mask, 200, chin[1] + 10)).toBeCloseTo(0.7, 5);
    expect(at(mask, pts[234][0] - 20, 300)).toBe(1);
  });
  it('a face too small or seen from the side is left alone', () => {
    const before = picture(false);
    expect(beardStays(Float32Array.from(before), person({ s: 1, cx: 200, cy: 180 }), w, h)).toEqual(before);
    expect(beardStays(Float32Array.from(before), person({ s: 10, cx: 200, cy: 180, turn: Math.PI / 2 }), w, h)[Math.round(chin[1] + 10) * w + 200]).toBeGreaterThan(0);
  });
});
