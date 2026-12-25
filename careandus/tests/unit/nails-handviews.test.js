// The other views of a photo in which the hand detector gets another try.
import { describe, expect, it } from 'vitest';
import { VIEWS, WITH_ROOM, framing, inPicture } from '../../src/ai/nails/tracking/handViews.js';

const [W, H] = [1200, 900];
/** Where a place of the picture (shares) lies in a view, the way drawImage puts it there. */
function inView([px, py], view) {
  const f = framing(W, H, view);
  const x = f.to[0] + ((px * W - f.from[0]) / f.from[2]) * f.to[2];
  const y = f.to[1] + ((py * H - f.from[1]) / f.from[3]) * f.to[3];
  return { x: (view.flip ? f.W - x : x) / f.W, y: y / f.H, z: 0.1 };
}

describe('views of a photo', () => {
  it('a hand found in any view lies where it really is', () => {
    for (const view of VIEWS) {
      const places = [[view.x + 0.3 * view.part, view.y + 0.4 * view.part], [view.x + 0.9 * view.part, view.y + 0.1 * view.part]];
      const hand = inPicture({ handedness: 'Left', world: null, landmarks: places.map((p) => inView(p, view)) }, view);
      hand.landmarks.forEach((p, i) => {
        expect(p.x).toBeCloseTo(places[i][0], 2);
        expect(p.y).toBeCloseTo(places[i][1], 2);
      });
    }
  });
  it('depth keeps the scale of the picture', () => {
    expect(inPicture({ landmarks: [{ x: 0.5, y: 0.5, z: 0.1 }], world: null }, WITH_ROOM).landmarks[0].z).toBeCloseTo(0.15, 5);
  });
  it('a mirrored view turns a left hand into a right one: both are turned back', () => {
    const flip = VIEWS.find((v) => v.flip);
    const seen = { handedness: 'Left', score: 0.9, world: [{ x: 0.02, y: 0.03, z: 0.01 }], landmarks: [{ x: 0.2, y: 0.5, z: 0 }] };
    expect(inPicture(seen, flip)).toEqual({ handedness: 'Right', score: 0.9, world: [{ x: -0.02, y: 0.03, z: 0.01 }], landmarks: [{ x: 0.8, y: 0.5, z: 0 }] });
    expect(inPicture({ ...seen, handedness: 'Unknown' }, flip).handedness).toBe('Unknown');
  });
  it('the pieces cover the whole photo, no view is bigger than the detector needs', () => {
    const pieces = VIEWS.filter((v) => v.part < 1);
    for (let y = 0.02; y < 1; y += 0.08) for (let x = 0.02; x < 1; x += 0.08) expect(pieces.some((v) => x >= v.x && x <= v.x + v.part && y >= v.y && y <= v.y + v.part)).toBe(true);
    for (const view of VIEWS) {
      const f = framing(4000, 3000, view);
      expect(Math.max(f.W, f.H)).toBeLessThanOrEqual(960);
      expect(f.W / f.H).toBeCloseTo(4 / 3, 2);
    }
    expect(framing(400, 300, WITH_ROOM)).toMatchObject({ W: 400, H: 300 }); // small photos are not blown up
  });
});
