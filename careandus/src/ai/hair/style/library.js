// The hairstyles that can be worn. Each is one small picture that holds only light and shape (no colour, no face)
// plus the face landmarks of the head it was made on. Files: public/hair/.
import { publicUrl } from '../../../lib/url.js';
import { layStyle } from './fit.js';

const RANGE = 3.5; // stops on each side of the mid tone, must match the pictures
const SPREAD = 1.05; // light-dark range of real brown hair, in stops

let listPromise = null;
const loaded = new Map();

function list() {
  if (!listPromise) {
    listPromise = fetch(publicUrl('hair/styles.json'))
      .then((r) => {
        if (!r.ok) throw new Error('styles');
        return r.json();
      })
      .catch((e) => {
        listPromise = null;
        throw e;
      });
  }
  return listPromise;
}

async function picture(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('style-picture');
  // the tone under transparent pixels matters, so no premultiplying on the way to the graphics card
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** @returns {Promise<{id:string, image:ImageBitmap, mesh:object, range:number, even:number, mean:number, side:number}>} */
export function loadStyle(id) {
  if (!loaded.has(id)) {
    const job = (async () => {
      const all = await list();
      const s = all[id];
      if (!s) throw new Error(`style ${id}`);
      const image = await picture(publicUrl(`hair/${id}.webp`));
      return { id, image, range: RANGE, even: SPREAD / s.spread, mean: s.mean, side: s.side, mesh: layStyle({ width: s.w, height: s.h, points: s.points, tips: s.tips }) };
    })().catch((e) => {
      loaded.delete(id);
      throw e;
    });
    loaded.set(id, job);
  }
  return loaded.get(id);
}
