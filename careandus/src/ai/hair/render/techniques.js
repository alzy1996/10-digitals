// Technique ids -> shader mask ids and per-technique uniforms (PRD 7.2).
import levels from '../../../data/levels.json';
import { hexToLab } from '../analysis/color.js';

export const TECH_IDS = {
  none: 0, global: 1, root: 2, drench: 3, highlights: 4, partial: 5, babylights: 6, lowlights: 7,
  balayage: 8, foilyage: 9, ombre: 10, sombre: 11, reverse: 12, melt: 13, shadow: 14,
  money: 15, peekaboo: 16, split: 17, chunky: 18, chroma: 19, gloss: 20, tips: 21,
};

/** Techniques that need hair with some length: painted along it, or on locks that fall. */
export const NEEDS_LENGTH = new Set(['balayage', 'foilyage', 'ombre', 'sombre', 'reverse', 'melt', 'shadow', 'chroma', 'money', 'peekaboo']);

/** How many of the hairs on top get light when a technique lands on cropped hair. */
const TIPS = Object.fromEntries([
  ...[...NEEDS_LENGTH].map((m) => [m, 0.85]),
  ['money', 0.5], ['peekaboo', 0.5], ['highlights', 0.5], ['partial', 0.45], ['babylights', 0.6], ['chunky', 0.5],
].map(([m, share]) => [TECH_IDS[m], share]));

/** Two-tone techniques: without a second shade the other part stays her own hair. */
const KEEPS_OWN = new Set(['melt', 'shadow', 'split']);

/** Techniques that wrap single strands. */
const FOILS = new Set(['highlights', 'partial', 'babylights', 'lowlights', 'chunky'].map((m) => TECH_IDS[m]));

/**
 * The same technique on this kind of hair.
 * Hair of two or three centimetres has no length to paint along and no strands to wrap: all of that shows as light tips.
 * Curls turn in and out of every foil, so its border is never a line.
 * @param {object} p draw parameters with `cropped` and `curl` (0 straight .. 1 curls)
 */
export function forThisHair(p) {
  if (p.cropped && p.tech === TECH_IDS.root) return { ...p, tech: TECH_IDS.global }; // all of it is root
  if (p.cropped) return TIPS[p.tech] ? { ...p, tech: TECH_IDS.tips, density: TIPS[p.tech] } : p;
  return p.curl && FOILS.has(p.tech) ? { ...p, softness: (p.softness ?? 0.3) + 1.4 * p.curl } : p;
}

const LEVEL_LAB = Object.fromEntries(levels.map((l) => [l.level, hexToLab(l.swatch)]));

export function levelLabOf(level, scanned) {
  const lv = Math.max(1, Math.min(12, Math.round(level)));
  return scanned?.[lv] || LEVEL_LAB[lv];
}

/** Shift a shade Lab by n levels (keeps its tone shift, moves lightness to the new level). */
export function shiftLevels(lab, fromLevel, n, scanned) {
  const to = Math.max(1, Math.min(12, Math.round(fromLevel + n)));
  const base = levelLabOf(fromLevel, scanned);
  const dest = levelLabOf(to, scanned);
  return [dest[0] + (lab[0] - base[0]), lab[1] + (dest[1] - base[1]) * 0.5, lab[2] + (dest[2] - base[2]) * 0.5];
}

/**
 * Uniforms for one technique render.
 * @param {object} p { technique, params, shadeLab, shadeLevel, shade2Lab, naturalLab, naturalLevel, scanned }
 */
export function techniqueUniforms({ technique, params, shadeLab, shadeLevel, shade2Lab, naturalLab, naturalLevel, scanned }) {
  const mask = technique?.mask || 'none';
  const pr = { ...(technique?.params || {}), ...(params || {}) };
  let target = shadeLab;
  let target2 = shade2Lab || naturalLab;
  let target3 = null;
  let foilEnds = shiftLevels(shadeLab, shadeLevel, 1, scanned);
  if (mask === 'sombre' || mask === 'ombre') {
    // only 2 levels of lift for ombre/sombre
    const maxLevel = (naturalLevel || shadeLevel) + 2;
    if (shadeLevel > maxLevel) target = shiftLevels(shadeLab, shadeLevel, maxLevel - shadeLevel, scanned);
  }
  if (mask === 'melt') {
    target3 = [(target[0] + target2[0]) / 2, (target[1] + target2[1]) / 2, (target[2] + target2[2]) / 2];
  }
  if (mask === 'chroma' && !shade2Lab) target2 = shiftLevels(shadeLab, shadeLevel, 1, scanned);
  return {
    tech: TECH_IDS[mask] ?? 1,
    start: pr.start ?? 0,
    density: pr.density ?? 1,
    softness: pr.softness ?? 0.3,
    target,
    target2: target2 || target,
    target3: target3 || target,
    foilEnds,
    keepOwn: !shade2Lab && KEEPS_OWN.has(mask),
  };
}
