// Full-body photos: the networks see a fixed number of pixels, so a small head leaves them half sure of the hair and
// the colour lands in patches. The photo is cut to head, hair and shoulders first. Pure function, no DOM.

const SURE = 0.35; // hair confidence that counts
const ENOUGH = 0.75; // a cut that keeps more than this of the photo gains nothing

/**
 * @param {number[][]} pts face landmarks in px
 * @param {{width:number, height:number, conf:ArrayLike<number>}|null} hair hair confidence of the whole photo
 * @param {number} w photo size in px
 * @param {number} h
 * @returns {{x:number, y:number, w:number, h:number}|null} the part to keep, null = the head is large enough already
 */
export function headFrame(pts, hair, w, h) {
  const [top, chin] = [pts[10], pts[152]];
  const f = Math.hypot(top[0] - chin[0], top[1] - chin[1]);
  if (f < 12) return null;
  const mid = [(top[0] + chin[0]) / 2, (top[1] + chin[1]) / 2];
  let [x0, x1] = [mid[0] - 0.6 * f, mid[0] + 0.6 * f];
  let [y0, y1] = [mid[1] - 0.8 * f, mid[1] + 0.5 * f];
  if (hair?.conf) {
    const [kx, ky] = [w / hair.width, h / hair.height];
    for (let y = 0; y < hair.height; y += 1) {
      const py = (y + 0.5) * ky;
      if (py < mid[1] - 2.2 * f || py > mid[1] + 6 * f) continue;
      for (let x = 0; x < hair.width; x += 1) {
        const px = (x + 0.5) * kx;
        // the hair of somebody else in the picture stays out of it
        if (hair.conf[y * hair.width + x] < SURE || Math.abs(px - mid[0]) > 1.7 * f) continue;
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
    }
  }
  y0 = Math.max(0, y0 - 0.4 * f);
  y1 = Math.min(h, Math.max(y1 + 0.3 * f, chin[1] + 1.2 * f));
  const tall = y1 - y0;
  const wide = Math.min(w, Math.max(x1 - x0 + 0.9 * f, 2.4 * f, 0.62 * tall));
  const x = Math.max(0, Math.min(w - wide, (x0 + x1) / 2 - wide / 2));
  if (Math.max(wide, tall) > ENOUGH * Math.max(w, h)) return null;
  return { x, y: y0, w: wide, h: tall };
}
