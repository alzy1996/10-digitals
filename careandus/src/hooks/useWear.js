// The hairstyle picture on the current photo: first the style itself, a moment later the photo without the own hair.
import { useEffect, useRef, useState } from 'react';
import { cleanPlate, hairInTheWay, loadStyle, ownHairIsShort } from '../ai/hair/index.js';
import hairstyles from '../data/hairstyles.json';

export const hairstyleOf = (id) => hairstyles.find((s) => s.id === id) || null;
/** The hairstyle picture that shows this cut, if there is one. A cut that keeps the length needs none: that is her own hair. */
export const hairstyleForCut = (cut) => (cut && cut.length !== 'any' && hairstyles.find((s) => s.cuts.includes(cut.id))) || null;

/**
 * @param {ReturnType<typeof import('./useStage.js').useStageData>} stage
 * @param {string|null} id hairstyle id
 * @param {(worn: object) => void} [onFirst] called as soon as the style can be shown, before the background is ready
 * @returns {Promise<{key: string, style: object|null, pts: number[][], plate: object|null, note: ''|'eye'|'long'}|null>} note: own
 *   hair that spoils the result; the screen asks for another photo
 */
export async function dress(stage, id, onFirst) {
  const def = hairstyleOf(id);
  if (!def || !stage) return null;
  const picture = await loadStyle(id);
  const { display, renderData } = stage;
  const { alpha, pts, labels } = renderData;
  // short men's cuts keep the own sides, as long as those are short themselves
  const keep = Boolean(def.keep) && ownHairIsShort(alpha, display.width, display.height, pts);
  const way = keep ? '' : hairInTheWay(alpha, display.width, display.height, pts);
  if (way === 'eye') return { key: `${stage.version}|${id}|own`, style: null, pts, plate: null, note: way }; // another photo is needed
  const note = def.short ? way : ''; // long hair behind a long style does no harm
  const first = { key: `${stage.version}|${id}`, style: { ...picture, keep }, pts, plate: null, note };
  onFirst?.(first);
  return { ...first, key: `${first.key}|clean`, plate: await cleanPlate(display, alpha, pts, labels) };
}

/** The same as a hook for the screens with a photo stage. */
export function useWear(data, id) {
  const [worn, setWorn] = useState(null);
  const now = useRef(data);
  now.current = data;
  const version = data?.version;
  useEffect(() => {
    let alive = true;
    const show = (x) => alive && setWorn(x);
    dress(now.current, id, show)
      .then(show)
      .catch((e) => console.warn('[hairstyle]', e));
    return () => {
      alive = false;
    };
  }, [version, id]);
  return id ? worn : null;
}

/** Puts it on (or takes it off) a renderer that already holds the photo. */
export function wearOn(renderer, worn) {
  if (!worn?.style) {
    renderer.setStyle(null);
    return;
  }
  renderer.setStyle(worn.style);
  renderer.setFace(worn.pts);
  if (worn.plate) renderer.setPlate(worn.plate.data, worn.plate.width, worn.plate.height);
}
