// Strands, zones and measurements of the hair: everything a technique needs to know where it lands.
import { describe, expect, it } from 'vitest';
import { makeRng, drawOut, ownStrands, rankNormalize, resampleFlow, ribbons, smoothNoise } from '../../src/ai/hair/render/strands.js';
import { frontOpening, spread, techniqueZones, tipsBelow } from '../../src/ai/hair/render/zones.js';
import { nearestOf } from '../../src/ai/hair/render/textures.js';
import { anchorOf, noiseSheet } from '../../src/ai/hair/render/flow.js';
import { forThisHair, NEEDS_LENGTH, TECH_IDS } from '../../src/ai/hair/render/techniques.js';
import { liveDrawParams, lookDrawParams } from '../../src/ai/hair/render/look.js';
import { partingOf } from '../../src/ai/hair/render/scene.js';
import { findParting } from '../../src/ai/hair/analysis/parting.js';
import { faceZones, mayBeHair } from '../../src/ai/hair/analysis/profile.js';
import { rootDistanceField } from '../../src/ai/hair/analysis/rootField.js';
import { classifyTexture, strandsAlong, structureTensor } from '../../src/ai/hair/analysis/texture.js';
import { headFrame } from '../../src/ai/hair/capture/framing.js';
import { faceReach } from '../../src/ai/hair/style/fit.js';
import { farSide, farStrand } from '../../src/ai/hair/live/farStrand.js';
import { faceBox, hairBox, nextView, ontoFrame, ownHairOnly, unite } from '../../src/ai/hair/live/view.js';
import shades from '../../src/data/shades.json';
import techniques from '../../src/data/techniques.json';
import { person } from '../fixtures/person.js';

const all = () => true;
const map = (w, h, fn) => Float32Array.from({ length: w * h }, (_, i) => fn(i % w, Math.floor(i / w)));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

describe('strands', () => {
  const [w, h] = [80, 80];
  const down = map(w, h, () => Math.PI / 2);

  it('the same photo always gets the same strands', () => {
    const [a, b] = [makeRng(7), makeRng(7)];
    for (let i = 0; i < 50; i += 1) expect(a()).toBe(b());
  });
  it('noise is drawn out along the hair and stays different across it', () => {
    const out = drawOut(map(w, h, makeRng(3)), down, w, h, all, 10);
    let [along, across] = [0, 0];
    for (let y = 20; y < 60; y += 1) {
      for (let x = 20; x < 60; x += 1) {
        along += Math.abs(out[y * w + x] - out[(y + 1) * w + x]);
        across += Math.abs(out[y * w + x] - out[y * w + x + 1]);
      }
    }
    expect(across).toBeGreaterThan(4 * along);
  });
  it('a strand ends where the hair ends', () => {
    const out = drawOut(map(w, h, (x, y) => (y < 40 ? 0 : 1)), down, w, h, (i) => i < 40 * w, 20);
    expect(Math.max(...out)).toBe(0);
  });
  it('up and down are the same direction', () => {
    const out = resampleFlow(map(w, h, (x) => (x % 2 ? 1 : -1) * (Math.PI / 2)), w, h, 40, 40, 3);
    expect(Math.min(...out.map((v) => Math.abs(Math.sin(v))))).toBeGreaterThan(0.99);
  });
  it('a third of the foils is a third of the hair, on both sides of the head', () => {
    const rows = map(w, h, (x) => (x < w / 2 ? 0 : 0.6)); // one side is lighter
    const out = ribbons({ angle: down, w, h, inside: all, width: 3, long: 30, own: rows, even: 12, rng: makeRng(11) });
    const share = (from) => mean(map(w / 2, h, (x, y) => (out[y * w + x + from] > 2 / 3 ? 1 : 0)));
    expect(share(0)).toBeGreaterThan(0.22);
    expect(share(0)).toBeLessThan(0.44);
    expect(share(w / 2)).toBeGreaterThan(0.22);
    expect(share(w / 2)).toBeLessThan(0.44);
  });
  it('light strands of the photo are found, plain black hair has none to follow', () => {
    const striped = ownStrands(map(w, h, (x) => 30 + 6 * Math.sin(x)), w, h, all, 8);
    const at = (a, x) => a[40 * w + x];
    expect(at(striped.light, 45)).toBeGreaterThan(0.3); // sin 45 = .85
    expect(at(striped.light, 42)).toBeLessThan(-0.3); // sin 42 = -.92
    expect(at(striped.seen, 40)).toBe(1);
    expect(at(ownStrands(map(w, h, () => 4), w, h, all, 8).seen, 40)).toBe(0);
  });
  it('every value of a ranked map is equally frequent', () => {
    const out = rankNormalize(smoothNoise(w, h, 6, makeRng(5)), all);
    for (const t of [0.2, 0.5, 0.8]) expect(out.filter((v) => v > t).length / out.length).toBeCloseTo(1 - t, 1);
  });
});

describe('zones on the head', () => {
  const [w, h, cm] = [200, 260, 6];
  const mid = 100;
  // a face, hair around it and down both sides to y = 230
  const inFace = (x, y) => ((x - mid) / (7 * cm)) ** 2 + ((y - 90) / (9 * cm)) ** 2 < 1;
  const inHair = (x, y) => !inFace(x, y) && (((x - mid) / (11 * cm)) ** 2 + ((y - 80) / (12 * cm)) ** 2 < 1 || (y > 80 && y < 230 && Math.abs(x - mid) > 5 * cm && Math.abs(x - mid) < 11 * cm)) && !(y > 130 && Math.abs(x - mid) <= 5 * cm);
  const hair = map(w, h, (x, y) => (inHair(x, y) ? 1 : 0));
  const labels = map(w, h, (x, y) => (inFace(x, y) ? 3 : inHair(x, y) ? 1 : 0));
  const o = {
    hair, labels, w, h, cm, tipY: 230, part: 0,
    angle: map(w, h, (x, y) => (y > 80 ? Math.PI / 2 : Math.atan2(y - 60, x - mid))),
    at: { top: [mid, 90 - 9 * cm], chin: [mid, 90 + 9 * cm], brow: [mid, 70], jawY: 130, reach: faceReach(person({ s: cm, cx: mid, cy: 90 })) },
  };
  const z = techniqueZones(o);
  const at = (m, x, y) => m[y * w + x];

  it('front locks lie next to the face, the back of the hair is no front lock', () => {
    expect(at(z.money, mid - 7 * cm - 4, 100)).toBeGreaterThan(0.7);
    expect(at(z.money, mid - 11 * cm + 2, 100)).toBeLessThan(0.15);
    expect(at(z.partial, mid - 7 * cm - 4, 100)).toBeGreaterThan(at(z.partial, mid - 11 * cm + 2, 100));
  });
  it('below the chin they fall on between both sides of the hair', () => {
    const { neck } = frontOpening({ hair, labels, w, h, chin: o.at.chin });
    expect(at(neck, mid, 200)).toBe(1);
    expect(at(neck, mid - 8 * cm, 200)).toBe(0);
    expect(at(z.money, mid - 5 * cm - 3, 200)).toBeGreaterThan(0.7);
  });
  it('the hidden layer starts at the jaw and is full at the tips', () => {
    expect(at(z.lower, mid - 6 * cm, 110)).toBeLessThan(0.05);
    expect(at(z.lower, mid - 6 * cm, 226)).toBeGreaterThan(0.9);
  });
  it('left and right of the parting', () => {
    expect(at(z.side, mid - 40, 60)).toBe(0);
    expect(at(z.side, mid + 40, 60)).toBe(1);
    const moved = techniqueZones({ ...o, part: 3 });
    expect(at(moved.side, mid + 2 * cm, 28)).toBeLessThan(0.5); // the parting lies 3 cm further to the right
  });
  it('roots start at the parting and the hairline and grow longer from there', () => {
    expect(at(z.roots, mid, 30)).toBeLessThan(0.05);
    expect(at(z.roots, mid - 9 * cm, 180)).toBe(1);
  });
  it('a fringe has its roots at the parting, not where it ends on the forehead', () => {
    const fringe = (x, y) => y < 72 && y > 30 && Math.abs(x - mid) < 20;
    const cut = techniqueZones({ ...o, hair: map(w, h, (x, y) => (inHair(x, y) || fringe(x, y) ? 1 : 0)), labels: map(w, h, (x, y) => (fringe(x, y) ? 1 : o.labels[y * w + x])), angle: map(w, h, () => Math.PI / 2) });
    expect(at(cut.roots, mid + 12, 69)).toBeGreaterThan(0.6); // 6 cm = 1
    expect(at(z.roots, mid + 5 * cm, 44)).toBeLessThan(0.4); // the hairline itself
  });
  it('distance to the nearest start', () => {
    const d = spread(map(9, 9, (x, y) => (x === 4 && y === 4 ? 0 : Infinity)), 9, 9);
    expect(d[4 * 9 + 8]).toBeCloseTo(4, 5);
    expect(d[0]).toBeCloseTo(4 * Math.SQRT2, 5);
  });
  it('every pixel knows its nearest source, without a source it knows none', () => {
    const from = nearestOf(8, 6, (i) => i === 0 || i === 47);
    expect(from[1]).toBe(0);
    expect(from[46]).toBe(47);
    expect(nearestOf(4, 4, () => false).every((v) => v === -1)).toBe(true);
  });
});

describe('measuring the hair', () => {
  it('how far the hair hangs down is measured along the head, not along the picture', () => {
    const [w, h] = [160, 120];
    /** Hair around a head whose crown points `lean` degrees to the right; it ends 15 cm below the top of the forehead. */
    const head = (lean) => {
      const a = (lean * Math.PI) / 180;
      const [ux, uy] = [Math.sin(a), -Math.cos(a)];
      const conf = Float32Array.from({ length: w * h }, (_, i) => {
        const [dx, dy] = [((i % w) + 0.5) * 6 - 480, (Math.floor(i / w) + 0.5) * 6 - 200]; // 20 px per cm in a 960 x 720 picture
        const up = (dx * ux + dy * uy) / 20;
        const across = (dx * -uy + dy * ux) / 20;
        return up > -15 && up < 6 && Math.abs(across) < 9 ? 1 : 0;
      });
      return tipsBelow(conf, w, h, [480, 200, ux / 20, uy / 20], 960, 720);
    };
    expect(head(0)).toBe(15);
    expect(head(12)).toBe(15);
    expect(head(-25)).toBe(15);
    expect(tipsBelow(new Float32Array(w * h), w, h, [480, 200, 0, -0.05], 960, 720)).toBe(0); // no hair
    expect(tipsBelow(new Float32Array(w * h).fill(1), w, h, [0, 0, 0, 0], 960, 720)).toBe(0); // no face
    // a few specks further down (a collar, a leaf) change nothing
    const specks = Float32Array.from({ length: w * h }, (_, i) => (Math.floor(i / w) < 60 || i % 997 === 0 ? 1 : 0));
    expect(tipsBelow(specks, w, h, [480, 100, 0, -0.05], 960, 720)).toBe(13);
  });
  it('finds a parting beside the middle and says nothing without one', () => {
    const [w, h, cm] = [160, 120, 8];
    const o = { alpha: map(w, h, () => 1), coherence: map(w, h, () => 1), w, h, top: [80, 80], up: [0, -1], cm };
    const parted = (at) => map(w, h, (x) => (x < 80 + at * cm ? (3 * Math.PI) / 4 : Math.PI / 4)); // falls to the left | to the right
    expect(findParting({ ...o, angle: parted(2) })).toBeCloseTo(2, 0);
    expect(findParting({ ...o, angle: parted(-3) })).toBeCloseTo(-3, 0);
    expect(findParting({ ...o, angle: parted(0) })).toBeCloseTo(0, 0);
    expect(findParting({ ...o, angle: parted(2), coherence: map(w, h, () => 0.01) })).toBe(0);
  });
  it('strands that run the same way are straight, strands in every direction are coils', () => {
    const [w, h] = [96, 96];
    const rng = makeRng(9);
    const straight = map(w, h, (x) => 40 + 12 * Math.sin(x * 1.3));
    const coils = map(w, h, () => 40 + 24 * rng());
    const along = (L) => strandsAlong(L, structureTensor(L, w, h, 3).coherence, map(w, h, () => 1), w, h);
    expect(classifyTexture(along(straight)).texture).toBe('straight');
    expect(classifyTexture(along(coils)).texture).toBe('coily');
    expect(classifyTexture(0.75).texture).toBe('wavy');
    expect(classifyTexture(0.6).texture).toBe('curly');
    expect(classifyTexture(0.6, true)).toEqual({ texture: 'wavy', confidence: 0.3 });
  });
  it('roots start on the skull, not at the top of voluminous hair', () => {
    const [w, h] = [80, 100];
    const hair = map(w, h, (x, y) => (y >= 5 && y < 60 ? 1 : 0));
    const labels = new Uint8Array(w * h);
    const field = (skullY) => rootDistanceField(hair, labels, w, h, { eyeY: 50, midX: 40, skullY });
    expect(field(undefined).dist[5 * w + 40]).toBe(0);
    expect(field(25).dist[25 * w + 40]).toBe(0);
    expect(field(25).dist[5 * w + 40]).toBe(20);
  });
  it('the second hair network may add strands on the wall and next to hair, never on clothes', () => {
    const [w, h] = [60, 60];
    const labels = Uint8Array.from({ length: w * h }, (_, i) => (i < 20 * w ? 0 : i < 30 * w ? 1 : 4)); // wall, hair, clothes
    const may = mayBeHair({ width: w, height: h, labels, hairConf: map(w, h, (x, y) => (y >= 20 && y < 30 ? 1 : 0)) }, 3);
    expect(may[2 * w + 30]).toBe(1);
    expect(may[31 * w + 30]).toBeGreaterThan(0.9);
    expect(may[50 * w + 30]).toBe(0);
  });
});

describe('photos of a whole person', () => {
  const [w, h] = [1000, 1500];
  const hairAt = (list) => ({ width: 100, height: 150, conf: map(100, 150, (x, y) => (list.some(([a, b, c, d]) => x >= a && x < c && y >= b && y < d) ? 1 : 0)) });

  it('a small head is cut to head, hair and shoulders', () => {
    const cut = headFrame(person({ s: 9, cx: 500, cy: 300 }), hairAt([[38, 14, 62, 60]]), w, h);
    expect(cut.x).toBeLessThan(380);
    expect(cut.x + cut.w).toBeGreaterThan(620);
    expect(cut.y).toBeLessThan(140);
    expect(cut.y + cut.h).toBeGreaterThan(600);
    expect(cut.w * cut.h).toBeLessThan(0.5 * w * h);
  });
  it('the hair of somebody else does not count', () => {
    const pts = person({ s: 9, cx: 300, cy: 300 });
    const alone = headFrame(pts, hairAt([[20, 14, 40, 45]]), w, h);
    expect(headFrame(pts, hairAt([[20, 14, 40, 45], [80, 14, 95, 45]]), w, h)).toEqual(alone);
  });
  it('a portrait stays as it is, a tiny face too', () => {
    expect(headFrame(person({ s: 50, cx: 500, cy: 700 }), null, w, h)).toBeNull();
    expect(headFrame(person({ s: 0.4, cx: 500, cy: 700 }), null, w, h)).toBeNull();
  });
});

describe('a technique on this hair', () => {
  const catalog = { shades, techniques };
  const live = (look) => liveDrawParams({ look: { shadeId: 'honey', ...look }, catalog, natural: [20, 5, 8] });

  it('cropped hair gets light tips instead of anything that needs length', () => {
    for (const mask of NEEDS_LENGTH) expect(forThisHair({ tech: TECH_IDS[mask], cropped: true }).tech, mask).toBe(TECH_IDS.tips);
    expect(forThisHair({ tech: TECH_IDS.global, cropped: true }).tech).toBe(TECH_IDS.global);
    expect(forThisHair({ tech: TECH_IDS.root, cropped: true }).tech).toBe(TECH_IDS.global); // all of it is root
    expect(forThisHair({ tech: TECH_IDS.money, cropped: false }).tech).toBe(TECH_IDS.money);
  });
  it('foils have a softer edge on curls', () => {
    expect(forThisHair({ tech: TECH_IDS.highlights, softness: 0.4, curl: 0.5 }).softness).toBeGreaterThan(0.8);
    expect(forThisHair({ tech: TECH_IDS.global, softness: 0.4, curl: 0.5 }).softness).toBe(0.4);
  });
  it('without a second shade the other part stays her own hair', () => {
    for (const technique of ['split-dye', 'shadow-root', 'color-melt']) {
      expect(live({ technique }).keepOwn, technique).toBe(true);
      expect(live({ technique, shade2Id: 'platinum' }).keepOwn, technique).toBe(false);
    }
    expect(live({ technique: 'balayage' }).keepOwn).toBe(false);
  });
  it('without a shade nothing is dyed', () => {
    expect(live({ shadeId: null }).tech).toBe(0);
  });
  it('the photo tells how long and how curly the hair is', () => {
    const profile = (lengthBand) => ({ hair: { lengthBand, rootLevel: 3, midLevel: 3, endLevel: 3, greyPct: 0, porosity: 'normal' }, history: {} });
    const params = (band, curl) => lookDrawParams({ look: { shadeId: 'honey', technique: 'balayage' }, catalog, profile: profile(band), renderData: { curl }, aux: {} });
    expect(params('very-short', 0)).toMatchObject({ cropped: true, curl: 0 });
    expect(params('long', 0.7)).toMatchObject({ cropped: false, curl: 0.7 });
  });
});

describe('the live mirror', () => {
  const [W, H] = [720, 1280];
  const seen = (x0, y0, x1, y1) => ({ width: 180, height: 320, conf: map(180, 320, (x, y) => (x >= x0 && x < x1 && y >= y0 && y < y1 ? 1 : 0)) });

  it('looks at the whole picture first, then closely at the hair', () => {
    expect(nextView(null, null, W, H)).toEqual({ x: 0, y: 0, w: W, h: H });
    const box = hairBox(seen(50, 60, 130, 140), W, H);
    expect(box).toEqual({ x: 200, y: 240, w: 320, h: 320 });
    const view = nextView(box, { x: 0, y: 0, w: W, h: H }, W, H);
    expect(view.w * view.h).toBeLessThan(0.35 * W * H);
    expect(view.x).toBeLessThan(box.x);
    expect(view.y + view.h).toBeGreaterThan(box.y + box.h);
  });
  it('stays where it is until the hair leaves it', () => {
    const view = nextView({ x: 200, y: 240, w: 320, h: 320 }, null, W, H);
    expect(nextView({ x: 212, y: 250, w: 316, h: 324 }, view, W, H)).toBe(view);
    const next = nextView({ x: 330, y: 240, w: 320, h: 320 }, view, W, H);
    expect(next).not.toBe(view);
    expect(next.x + next.w).toBeGreaterThanOrEqual(650);
    expect(next.x + next.w).toBeLessThanOrEqual(W);
  });
  it('a cropped head is shown with its face', () => {
    const top = { x: 240, y: 200, w: 240, h: 70 };
    const view = nextView(unite(top, faceBox(person({ s: 14, cx: 360, cy: 380 }))), null, W, H);
    expect(view.y + view.h).toBeGreaterThan(490);
    const alone = nextView(top, null, W, H); // no face found
    expect(alone.w / alone.h).toBeLessThan(1.75);
  });
  it('a few loose spots are no hair', () => {
    expect(hairBox(seen(10, 10, 11, 12), W, H)).toBeNull();
    expect(hairBox(seen(0, 0, 0, 0), W, H)).toBeNull();
  });
  it('the answer lands where the view was, outside of it nothing is known', () => {
    const view = { x: 180, y: 320, w: 360, h: 640 };
    const out = ontoFrame(map(64, 64, (x) => x / 63), 64, view, W, H, { w: 180, h: 320 });
    const at = (x, y) => out[y * 180 + x];
    expect(at(20, 160)).toBe(0);
    expect(at(90, 40)).toBe(0);
    expect(at(90, 160)).toBeCloseTo(0.5, 1);
    expect(at(130, 160)).toBeGreaterThan(0.9);
    expect(at(50, 160)).toBeLessThan(0.1);
  });
  it('only the hair of the person in the mirror counts', () => {
    const [w, h] = [320, 240];
    const pts = person({ s: 4, cx: 170, cy: 70 }); // 4 cells per cm, face about 68 cells tall
    const on = (x, y, x0, x1, y0, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
    const conf = map(w, h, (x, y) => {
      if (on(x, y, 125, 215, 20, 34) || on(x, y, 125, 137, 30, 150)) return 0.9; // hair on the head and down one side
      if (on(x, y, 125, 137, 175, 230)) return 0.9; // the same hair below a hand
      if (on(x, y, 137, 290, 24, 28)) return 0.4; // hair blown far to the side, soft but in one piece
      if (on(x, y, 290, 294, 24, 28)) return 0.15; // its soft rim
      if (on(x, y, 5, 40, 120, 200)) return 0.9; // a plant
      return 0;
    });
    const before = Float32Array.from(conf);
    ownHairOnly(conf, pts, w, h);
    const at = (x, y) => [conf[y * w + x], before[y * w + x]];
    for (const [x, y] of [[170, 25], [130, 140], [130, 200], [280, 26], [291, 26]]) expect(at(x, y)[0]).toBeCloseTo(at(x, y)[1], 5);
    expect(at(20, 160)[0]).toBe(0);
    // turned on its side the same picture gives the same answer
    const side = map(h, w, (x, y) => before[(h - 1 - x) * w + y]);
    ownHairOnly(side, pts.map(([x, y]) => [h - 1 - y, x]), h, w);
    expect(side[20 * h + (h - 1 - 160)]).toBe(0);
    expect(side[130 * h + (h - 1 - 200)]).toBeCloseTo(0.9, 5);
  });
  describe('hair behind the cheek that is turned away', () => {
    const N = 256;
    const view = { x: 0, y: 0, w: N, h: N };
    const SKIN = [190, 140, 115];
    const HAIR = [30, 25, 22];
    /** A turned head with a strand 9 px wide beside the far cheek; the network sees it only down to the eyes. */
    const scene = ({ turn = 0.7, wall = [200, 195, 185], beard = false, strand = true } = {}) => {
      const pts = person({ s: 9, cx: 128, cy: 130, turn });
      const right = Math.sign((farSide(pts) || { out: [1, 0] }).out[0]);
      const reach = (y, side) => pts.reduce((m, p) => (Math.abs(p[1] - y) < 5 ? Math.max(m, (p[0] - 128) * side) : m), -1e3);
      const [top, eyes, mouth, chin] = [pts[10][1], pts[33][1], pts[13][1], pts[152][1]];
      const rgba = new Uint8ClampedArray(N * N * 4);
      const seen = { hair: new Float32Array(N * N), face: new Float32Array(N * N) };
      for (let y = 0; y < N; y += 1) {
        const [far, near] = [reach(y, right), reach(y, -right)];
        for (let x = 0; x < N; x += 1) {
          const i = y * N + x;
          const out = (x - 128) * right;
          const inside = y >= top && y <= chin && out <= far && -out <= near;
          const cap = y < top && y > top - 30 && Math.abs(out) < 60;
          const beside = strand && y >= top && y < mouth && out > far - 2 && out < far + 7;
          const hairy = beard && inside && y > mouth;
          const color = cap || beside || hairy ? HAIR : inside ? SKIN : wall;
          rgba.set([...color, 255], i * 4);
          seen.hair[i] = cap || (beside && y < eyes) ? 1 : 0;
          seen.face[i] = inside && !seen.hair[i] ? 1 : 0;
        }
      }
      const at = (y, past) => Math.round(y) * N + Math.round(128 + right * (reach(y, right) + past));
      return { pts, rgba, seen, at, mid: (eyes + mouth) / 2, chin };
    };
    const run = (s) => {
      const before = Float32Array.from(s.seen.hair);
      let reads = 0;
      farStrand(s.seen, () => { reads += 1; return s.rgba; }, view, s.pts);
      return { reads, added: s.seen.hair.reduce((n, v, i) => n + (v > before[i] ? 1 : 0), 0) };
    };

    it('is hair down to its end, on both sides, and no skin any more', () => {
      for (const turn of [0.7, -0.7]) {
        const s = scene({ turn });
        expect(run(s).added).toBeGreaterThan(150);
        for (const past of [1, 3, 5]) {
          expect(s.seen.hair[s.at(s.mid, past)]).toBeGreaterThan(0.9);
          expect(s.seen.face[s.at(s.mid, past)]).toBe(0);
        }
        expect(s.seen.hair[s.at(s.mid, 12)]).toBe(0); // the wall
        expect(s.seen.hair[s.at(s.mid, -14)]).toBe(0); // the cheek
      }
    });
    it('nothing is added in front of a dark wall, without a strand, or to a beard', () => {
      expect(run(scene({ wall: [36, 30, 27] })).added).toBe(0);
      expect(run(scene({ strand: false })).added).toBe(0);
      const s = scene({ strand: false, beard: true });
      run(s);
      expect(s.seen.hair[s.at(s.chin - 12, -1)]).toBe(0);
    });
    it('a face seen from the front costs nothing', () => {
      expect(run(scene({ turn: 0 }))).toEqual({ reads: 0, added: 0 });
      expect(farSide(person())).toBeNull();
    });
  });
  it('the end of an eyebrow stays free of colour, a fringe over it does not', () => {
    const [w, h] = [240, 240];
    const pts = person({ s: 8, cx: 120, cy: 120 });
    const [bx, by] = pts[70].map(Math.round);
    const brow = by * w + bx + 1;
    const unsure = new Float32Array(w * h); // the network says neither skin nor hair
    const hair = map(w, h, () => 0.2);
    expect(faceZones(unsure, pts, w, h).line[brow]).toBe(0);
    expect(faceZones(unsure, pts, w, h, hair).line[brow]).toBeGreaterThan(0.9);
    expect(faceZones(unsure, pts, w, h, hair.map(() => 1)).line[brow]).toBe(0);
    const outward = Math.sign(pts[70][0] - pts[107][0]);
    expect(faceZones(unsure, pts, w, h, hair).line[by * w + bx + outward * 4]).toBe(0); // hair begins where the brow ends
  });
  it('the strand noise repeats without a seam and has four sizes', () => {
    const n = 64;
    const sheet = noiseSheet(n, 8);
    const step = (c, dx) => mean(map(n, n, (x, y) => Math.abs(sheet[(y * n + x) * 4 + c] - sheet[(y * n + ((x + dx) % n)) * 4 + c])));
    const seam = (c) => mean(map(1, n, (_, y) => Math.abs(sheet[(y * n + n - 1) * 4 + c] - sheet[y * n * 4 + c])));
    expect(step(0, 1)).toBeGreaterThan(step(1, 1));
    expect(step(1, 1)).toBeGreaterThan(step(2, 1));
    expect(step(2, 1)).toBeGreaterThan(step(3, 1));
    expect(seam(3)).toBeLessThan(3 * step(3, 1) + 2);
  });
  it('the noise sits on the head; without a face it sits on the hair', () => {
    const pts = person({ s: 12, cx: 360, cy: 500 });
    const held = anchorOf(partingOf(pts), [0.2, 0.7], { w: W, h: H });
    expect(held.head.slice(0, 2)).toEqual(pts[10]);
    expect(held.cm).toBeGreaterThan(8);
    const loose = anchorOf([0, 0, 0, 0], [0.2, 0.7], { w: W, h: H });
    expect(loose.head[0]).toBe(360);
    expect(loose.cm).toBeCloseTo(640 / 28, 5);
    expect(Math.hypot(loose.head[2], loose.head[3])).toBeCloseTo(1 / loose.cm, 6);
  });
});
