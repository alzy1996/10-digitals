// How polish looks: glow colours of magnetic polish and the length of a new shape.
import { describe, expect, it } from 'vitest';
import { glowHex, hexToLab, isHex, labToLch } from '../../src/ai/nails/lib/color.js';
import { extension, resolveLook } from '../../src/ai/nails/render/NailRenderer.js';
import { LENGTHS, SHAPE_BY_KEY } from '../../src/data/nails/taxonomy.js';

const hue = (hex) => labToLch(hexToLab(hex))[2];
const chroma = (hex) => labToLch(hexToLab(hex))[1];
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

describe('glow of magnetic polish', () => {
  for (const hex of ['#5A1330', '#4B2A6B', '#17324F', '#2F5D50']) {
    it(`${hex} glows brighter in its own colour, not in grey`, () => {
      const glow = glowHex(hex, 40, 62);
      expect(isHex(glow)).toBe(true);
      expect(hexToLab(glow)[0]).toBeGreaterThan(60);
      expect(apart(hue(glow), hue(hex))).toBeLessThan(6);
      expect(chroma(glow)).toBeGreaterThan(0.75 * chroma(hex));
    });
  }
  it('black glows silver and white stays a colour a screen can show', () => {
    expect(chroma(glowHex('#000000', 40, 62))).toBeLessThan(1);
    expect(hexToLab(glowHex('#FFFFFF', 40, 62))[0]).toBeGreaterThan(90);
  });
  it('cat eye and velvet without a second colour use it, a chosen second colour stays', () => {
    const look = (finish, hex2) => resolveLook({ base: { hex: '#5A1330', finish, hex2 } }, 'index').hex2;
    expect(look('cateye')).toBe(glowHex('#5A1330', 40, 62));
    expect(look('velvet')).toBe(glowHex('#5A1330', 22, 36));
    expect(look('cateye', '#C0C0C0')).toBe('#C0C0C0');
  });
});

describe('length of a new shape', () => {
  const nail = (len, wid, basis = null) => ({ len, wid, basis });
  const look = (shape, length = 0) => ({ shape: SHAPE_BY_KEY[shape], length });
  const total = (n, l) => n.len + extension(n, l);

  it('the natural nail stays as long as it is, short or long', () => {
    for (const n of [nail(40, 40), nail(60, 40), nail(95, 40)]) expect(extension(n, look('natural'))).toBeLessThanOrEqual(0);
  });
  it('"long" is about equally long on a short, an ordinary and a long nail', () => {
    const long = look('coffin', Math.max(...LENGTHS.map((l) => l.value ?? l.len ?? 0)) || 1.05);
    const [short, usual, own] = [nail(42, 40), nail(60, 40), nail(90, 40)].map((n) => total(n, long));
    expect(own).toBeLessThan(1.05 * usual);
    expect(short).toBeGreaterThan(0.75 * usual);
  });
  it('a salon shape always reaches over the real tip', () => {
    for (const shape of ['oval', 'almond', 'coffin', 'stiletto']) expect(extension(nail(110, 40), look(shape))).toBeGreaterThan(5);
  });
  it('a short wide nail gets more, so that a pointed shape looks slim', () => {
    expect(extension(nail(40, 40), look('almond'))).toBeGreaterThan(0.3 * 0.95 * 40);
  });
  it('a finger that points at the camera gets a shorter one', () => {
    const flat = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const tilted = [1, 0, 0, 0, 0.5, 0.87, 0, 0, 1];
    expect(extension(nail(30, 40, tilted), look('coffin', 0.75))).toBeLessThan(extension(nail(30, 40, flat), look('coffin', 0.75)));
  });
});
