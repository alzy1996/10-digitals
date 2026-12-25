import { describe, expect, it } from 'vitest';
import cuts from '../../src/data/cuts.json';
import fringes from '../../src/data/fringes.json';
import shades from '../../src/data/shades.json';
import techniques from '../../src/data/techniques.json';
import { recommendLooks } from '../../src/ai/hair/recommend/looks.js';
import { scoreCut } from '../../src/ai/hair/recommend/cutScore.js';

const catalog = { cuts, fringes, shades, techniques };

function profile(over = {}) {
  return {
    faceShape: { top: 'oval', scores: { oval: 0.72, heart: 0.2, round: 0.05, square: 0.02, oblong: 0.01, diamond: 0, triangle: 0 } },
    skin: { mst: 5, undertone: 'warm', ita: 24 },
    eyes: { color: 'dark-brown' },
    contrast: 'high',
    ageBand: { band: '25-34' },
    hair: { rootLevel: 2, midLevel: 3, endsLevel: 5, flags: ['previously-lightened'], greyPct: 4, texture: 'wavy', density: 'thick', lengthBand: 'long', lengthCm: 46, warmth: 'warm' },
    history: { henna: 'none', recentColor: 'lighter', bleach: true, chemical: false },
    ...over,
  };
}

describe('Recommendation engine (PRD 6)', () => {
  it('is deterministic: same profile -> same 6 looks in the same order', () => {
    const a = recommendLooks(catalog, profile(), { change: 'both', upkeep: 'medium' });
    const b = recommendLooks(catalog, profile(), { change: 'both', upkeep: 'medium' });
    expect(a.looks).toHaveLength(6);
    expect(a.looks.map((l) => l.id)).toEqual(b.looks.map((l) => l.id));
  });
  it('never puts a blocked plan in Looks', () => {
    const p = profile({ history: { henna: 'pure', recentColor: 'none', bleach: false, chemical: false }, hair: { ...profile().hair, flags: [], rootLevel: 3, midLevel: 3, endsLevel: 3 } });
    const r = recommendLooks(catalog, p, { change: 'color', upkeep: 'low' });
    for (const lk of r.looks) expect(lk.color?.blocked).not.toBe(true);
    expect(r.notToday.length).toBeGreaterThan(0);
    expect(r.notToday.every((n) => n.blocked || n.plan.sessionsTotal >= 3)).toBe(true);
  });
  it('diversifies looks: no two share both cut family and color family', () => {
    const r = recommendLooks(catalog, profile(), { change: 'both' });
    const pairs = r.looks.map((l) => `${l.cutFamily}/${l.colorFamily}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
  it('shows at most two looks of one cut family', () => {
    const r = recommendLooks(catalog, profile({ faceShape: { top: 'diamond', scores: { oval: 0.14, heart: 0, round: 0, square: 0, oblong: 0.07, diamond: 0.79, triangle: 0 } } }), { change: 'both' });
    const families = r.looks.map((l) => l.cutFamily);
    for (const f of families) expect(families.filter((x) => x === f).length).toBeLessThanOrEqual(2);
    expect(r.looks).toHaveLength(6);
  });
  describe('hair does not grow in the chair', () => {
    const cropped = profile({ faceShape: { top: 'round', scores: { oval: 0.1, heart: 0, round: 0.8, square: 0.1, oblong: 0, diamond: 0, triangle: 0 } }, hair: { ...profile().hair, texture: 'coily', lengthBand: 'very-short', lengthCm: 5 } });
    const later = (r) => r.looks.map((l) => Boolean(l.cut?.tooLong));

    it('what can be done today comes first, at most three looks ask for longer hair', () => {
      for (const p of [cropped, profile({ hair: { ...profile().hair, lengthBand: 'chin', lengthCm: 22 } }), profile()]) {
        const r = recommendLooks(catalog, p, { change: 'both' });
        expect(r.looks).toHaveLength(6);
        expect(later(r)).toEqual(later(r).slice().sort());
        expect(later(r).filter(Boolean).length).toBeLessThanOrEqual(3);
      }
    });
    it('short hair with little to choose from also gets new colors as it is', () => {
      const own = (p) => recommendLooks(catalog, p, { change: 'both' }).looks.filter((l) => !l.cut);
      expect(own(cropped).length).toBeGreaterThan(0);
      expect(own(cropped).length).toBeLessThanOrEqual(2);
      for (const l of own(cropped)) expect(l.color).toBeTruthy();
      // and rather that than a cut that does not suit this hair
      const wavy = recommendLooks(catalog, profile({ hair: { ...profile().hair, lengthBand: 'short', lengthCm: 10 } }), { change: 'both' });
      expect(wavy.looks.map((l) => l.cut?.id)).not.toContain('curly-dry-cut');
      expect(own(profile())).toHaveLength(0);
    });
    it('whoever only wants a cut still gets six ideas', () => {
      const r = recommendLooks(catalog, cropped, { change: 'cut' });
      expect(r.looks.every((l) => l.cut)).toBe(true);
      expect(later(r)[0]).toBe(false);
    });
  });
  it('shows at most 3 reason chips per look', () => {
    const r = recommendLooks(catalog, profile(), { change: 'both' });
    for (const lk of r.looks) expect(lk.reasons.length).toBeLessThanOrEqual(3);
  });
  it('"must tie it back" hides cuts above the shoulder', () => {
    const r = recommendLooks(catalog, profile(), { change: 'cut', tieBack: true });
    for (const c of r.cuts) expect(['very-short', 'short', 'jaw', 'chin']).not.toContain(c.cut.length);
  });
  it('flags a big change when the cut is more than 15 cm shorter', () => {
    const pixie = cuts.find((c) => c.id === 'classic-pixie');
    expect(scoreCut(pixie, profile(), {}).bigChange).toBe(true);
  });
  it('grey 50%+ ranks coverage/blending first', () => {
    const p = profile({ hair: { ...profile().hair, greyPct: 60, flags: [], endsLevel: 4, rootLevel: 4, midLevel: 4 }, history: { henna: 'none', recentColor: 'none', bleach: false, chemical: false } });
    const r = recommendLooks(catalog, p, { change: 'color', upkeep: 'low' });
    const top = r.colors[0];
    expect(['global', 'babylights'].includes(top.techniqueId) || shades.find((s) => s.id === top.shadeId).tone === 'natural').toBe(true);
  });
  it('runs in under 100 ms', () => {
    const t = performance.now();
    recommendLooks(catalog, profile(), { change: 'both' });
    expect(performance.now() - t).toBeLessThan(100);
  });
});
