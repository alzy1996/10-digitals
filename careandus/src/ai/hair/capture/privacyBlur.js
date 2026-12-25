// Private Mode: the background is blurred on screen and in anything saved (PRD 5.2).
// The blur is a strong down/up-sample blur that works on every browser (no ctx.filter needed).

/** Person mask from multiclass labels: hair, body-skin, face-skin, clothes (and "others" accessories). */
export function personMask(labels, hairAlpha) {
  const n = labels.length;
  const m = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const c = labels[i];
    m[i] = c === 0 ? 0 : 1;
    if (hairAlpha && hairAlpha[i] > m[i]) m[i] = hairAlpha[i];
  }
  return m;
}

/** Feather a 0..1 mask with a few box passes. */
export function feather(mask, w, h, radius = 3) {
  let src = mask;
  for (let pass = 0; pass < 2; pass += 1) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      let acc = 0;
      for (let x = -radius; x < w; x += 1) {
        const add = x + radius < w ? src[y * w + x + radius] : 0;
        const sub = x - radius - 1 >= 0 ? src[y * w + x - radius - 1] : 0;
        acc += add - sub;
        if (x >= 0) out[y * w + x] = acc / (2 * radius + 1);
      }
    }
    const out2 = new Float32Array(w * h);
    for (let x = 0; x < w; x += 1) {
      let acc = 0;
      for (let y = -radius; y < h; y += 1) {
        const add = y + radius < h ? out[(y + radius) * w + x] : 0;
        const sub = y - radius - 1 >= 0 ? out[(y - radius - 1) * w + x] : 0;
        acc += add - sub;
        if (y >= 0) out2[y * w + x] = acc / (2 * radius + 1);
      }
    }
    src = out2;
  }
  return src;
}

const sheet = () => {
  const c = document.createElement('canvas');
  return { c, x: c.getContext('2d') };
};
/** Four canvases to work with; the live preview keeps its own for all frames. */
export const blurSheets = () => [sheet(), sheet(), sheet(), sheet()];

/** Draws `source` into a canvas of w x h px. */
function into({ c, x }, source, w, h) {
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  x.imageSmoothingQuality = 'high';
  x.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/**
 * Fills `ctx` with a heavily blurred background. The person is left out of the blur, otherwise the hair and the clothes
 * would glow into the wall around them.
 * @param {CanvasImageSource} source photo or video
 * @param {CanvasImageSource|null} person opaque where the person is, any size
 */
export function paintBackground(ctx, source, person, w, h, strength = 26, [wall, small, ...rest] = blurSheets()) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const k = 6; // px of the picture per pixel of the first copy
  into(wall, source, w / k, h / k);
  const enlarge = (c) => ctx.drawImage(into(rest[1], c, w / k, h / k), 0, 0, w, h); // in two steps, one shows squares
  enlarge(into(small, wall.c, w / strength, h / strength));
  if (!person) return;
  wall.x.globalCompositeOperation = 'destination-out';
  for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) wall.x.drawImage(person, dx, dy, wall.c.width, wall.c.height);
  wall.x.globalCompositeOperation = 'source-over';
  into(small, wall.c, w / strength, h / strength);
  // from coarse to fine: where a fine square holds nothing but person, the coarser one below it shows
  for (const n of [16, 8, 4, 2, 1]) enlarge(into(rest[0], small.c, small.c.width / n, small.c.height / n));
}

/** The blurred background of a photo as pixels. */
export function blurredBackground(source, mask, w, h, strength = 26) {
  const person = sheet();
  person.c.width = w;
  person.c.height = h;
  const px = person.x.createImageData(w, h);
  for (let i = 0; i < mask.length; i += 1) px.data[i * 4 + 3] = mask[i] * 255;
  person.x.putImageData(px, 0, 0);
  const out = sheet();
  out.c.width = w;
  out.c.height = h;
  paintBackground(out.x, source, person.c, w, h, strength);
  return out.x.getImageData(0, 0, w, h).data;
}

/** Composite sharp person over a blurred background. Returns new RGBA data. */
export function compositePrivate(sharp, blurred, mask) {
  const out = new Uint8ClampedArray(sharp.length);
  for (let i = 0, p = 0; p < sharp.length; i += 1, p += 4) {
    const a = mask[i];
    out[p] = sharp[p] * a + blurred[p] * (1 - a);
    out[p + 1] = sharp[p + 1] * a + blurred[p + 1] * (1 - a);
    out[p + 2] = sharp[p + 2] * a + blurred[p + 2] * (1 - a);
    out[p + 3] = 255;
  }
  return out;
}
