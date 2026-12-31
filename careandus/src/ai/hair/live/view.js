// Which part of the frame the hair finder looks at. The closer it looks, the finer the edge of the hair. But a cut that
// moves with every frame makes that edge tremble, so it stays where it is until the hair leaves it.
// Pure maths, unit-tested.

/** Box around everything that is surely hair, in frame px; null when there is next to none. */
export function hairBox({ conf, width: w, height: h }, W, H) {
  const cols = new Uint16Array(w);
  const rows = new Uint16Array(h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (conf[y * w + x] > 0.5) {
        cols[x] += 1;
        rows[y] += 1;
      }
    }
  }
  const first = (a) => a.findIndex((v) => v > 1);
  const last = (a) => a.findLastIndex((v) => v > 1);
  const [x0, x1, y0, y1] = [first(cols), last(cols), first(rows), last(rows)];
  if (x0 < 0 || y0 < 0 || (x1 - x0) * (y1 - y0) < 12) return null;
  return { x: (x0 / w) * W, y: (y0 / h) * H, w: ((x1 + 1 - x0) / w) * W, h: ((y1 + 1 - y0) / h) * H };
}

/** Box around the face points; short hair alone would be a strip that nobody recognises. */
export function faceBox(pts) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function unite(a, b) {
  if (!a || !b) return a || b || null;
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** The box with free space around it, never very narrow or very flat, inside the frame. */
function roomy(box, share, W, H) {
  const m = Math.max(8, share * Math.max(box.w, box.h));
  let [w, h] = [box.w + 2 * m, box.h + 2 * m];
  const flat = w > 1.7 * h;
  if (flat) h = w / 1.7;
  w = Math.min(W, Math.max(w, 0.6 * h));
  h = Math.min(H, h);
  // a flat box is the top of a head: the face is below it
  const y = flat ? box.y - m : box.y + box.h / 2 - h / 2;
  return { x: Math.min(W - w, Math.max(0, box.x + box.w / 2 - w / 2)), y: Math.min(H - h, Math.max(0, y)), w, h };
}

/**
 * @param {{x,y,w,h}|null} box where the hair (and the face) was in the last frame
 * @param {{x,y,w,h}|null} view what the finder looked at last time
 */
export function nextView(box, view, W, H) {
  if (!box) return { x: 0, y: 0, w: W, h: H };
  const need = roomy(box, 0.08, W, H);
  const good = roomy(box, 0.2, W, H);
  const inside = view && need.x >= view.x - 1 && need.y >= view.y - 1 && need.x + need.w <= view.x + view.w + 1 && need.y + need.h <= view.y + view.h + 1;
  return inside && view.w * view.h < 1.7 * good.w * good.h ? view : good;
}

/**
 * Lays an n x n answer of the finder onto a map of the whole frame. Nothing is known outside the view: 0.
 * @param {Float32Array} map n * n values
 * @param {{w:number,h:number}} grid size of the map of the frame (same shape as the frame)
 */
export function ontoFrame(map, n, view, W, H, grid) {
  const { w, h } = grid;
  const out = new Float32Array(w * h);
  const place = (size, frame, from, length) => {
    const at = new Int32Array(size).fill(-1);
    const part = new Float32Array(size);
    for (let i = 0; i < size; i += 1) {
      const v = ((((i + 0.5) / size) * frame - from) / length) * n;
      if (v < 0 || v >= n) continue;
      const c = Math.min(n - 1, Math.max(0, v - 0.5));
      at[i] = Math.min(n - 2, Math.floor(c));
      part[i] = c - at[i];
    }
    return { at, part };
  };
  const px = place(w, W, view.x, view.w);
  const py = place(h, H, view.y, view.h);
  for (let y = 0; y < h; y += 1) {
    if (py.at[y] < 0) continue;
    const [r, fy] = [py.at[y] * n, py.part[y]];
    for (let x = 0; x < w; x += 1) {
      const c = px.at[x];
      if (c < 0) continue;
      const fx = px.part[x];
      const top = map[r + c] + (map[r + c + 1] - map[r + c]) * fx;
      const low = map[r + n + c] + (map[r + n + c + 1] - map[r + n + c]) * fx;
      out[y * w + x] = top + (low - top) * fy;
    }
  }
  return out;
}

/**
 * Keeps only the hair of the person in the mirror: everything that hangs together with the hair around the face, and
 * loose parts below it (a hand or a strap can cut long hair in two). Leaves, lamps and other people beside the head go.
 * @param {Float32Array} conf hair map w x h, changed in place
 * @param {number[][]} pts face points in cells of the map
 */
export function ownHairOnly(conf, pts, w, h) {
  const [top, chin, left, right] = [pts[10], pts[152], pts[234], pts[454]];
  const tall = Math.hypot(top[0] - chin[0], top[1] - chin[1]);
  if (tall < 8) return conf; // too small to tell what belongs to it
  const [ux, uy] = [(top[0] - chin[0]) / tall, (top[1] - chin[1]) / tall];
  const [mx, my] = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
  const hers = new Uint8Array(w * h);
  const todo = new Int32Array(w * h);
  let n = 0;
  const reach = Math.ceil(tall * 0.95);
  for (let y = Math.max(0, Math.floor(my - reach)); y < Math.min(h, my + reach); y += 1) {
    for (let x = Math.max(0, Math.floor(mx - reach)); x < Math.min(w, mx + reach); x += 1) {
      const i = y * w + x;
      if (conf[i] > 0.5 && Math.hypot(x - mx, y - my) < reach) {
        hers[i] = 1;
        todo[n] = i;
        n += 1;
      }
    }
  }
  const visit = (i) => {
    if (hers[i] || conf[i] < 0.25) return;
    hers[i] = 1;
    todo[n] = i;
    n += 1;
  };
  while (n) {
    n -= 1;
    const i = todo[n];
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  // the soft rim of her hair stays: how many cells it is to the next bit of it
  const gap = new Uint8Array(w * h);
  for (let i = 0; i < gap.length; i += 1) gap[i] = hers[i] ? 0 : Math.min(200, i % w ? gap[i - 1] : 200, i >= w ? gap[i - w] : 200) + 1;
  for (let i = gap.length - 1; i >= 0; i -= 1) if (gap[i]) gap[i] = Math.min(gap[i], (i % w < w - 1 ? gap[i + 1] : 200) + 1, (i < w * (h - 1) ? gap[i + w] : 200) + 1);
  const smooth = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < conf.length; i += 1) {
    if (!gap[i] || conf[i] === 0) continue;
    const [dx, dy] = [(i % w) - mx, Math.floor(i / w) - my];
    const beside = Math.max(Math.abs(dx * uy - dy * ux), dx * ux + dy * uy) / tall; // to the side of the face or above it
    conf[i] *= 1 - smooth(0.9, 1.25, beside) * smooth(0.06, 0.16, gap[i] / tall);
  }
  return conf;
}
