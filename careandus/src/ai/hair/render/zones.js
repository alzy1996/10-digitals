// Where on the head a technique lands: front locks, top layer, hidden layer, roots, left and right side.
// Soft ramps only; the strands decide in the shader where a zone really ends. Pure functions on small maps, no DOM.
const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Distance in px to the nearest start, plus what that start begins with (Infinity = no start). */
export function spread(start, w, h) {
  const d = Float32Array.from(start, (v) => (Number.isFinite(v) ? v : 1e9));
  const b = Math.SQRT2;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1] + b);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + b);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y -= 1) {
    for (let x = w - 1; x >= 0; x -= 1) {
      const i = y * w + x;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 1);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + b);
        if (x > 0) v = Math.min(v, d[i + w - 1] + b);
      }
      d[i] = v;
    }
  }
  return d;
}

/**
 * How many cm the hair hangs down from the top of the forehead, measured along the head: a tilted head has its tips on
 * one side of the picture. The last hundredth of the hair (single strands, specks) does not count. 0 = cannot be told.
 * @param {Float32Array} conf hair 0..1, w x h
 * @param {number[]} top x, y (px of a W x H picture) and the direction to the crown per cm
 */
export function tipsBelow(conf, w, h, top, W, H) {
  if (!top[2] && !top[3]) return 0;
  const cms = new Uint32Array(80);
  let all = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (conf[y * w + x] <= 0.5) continue;
      all += 1;
      const up = (((x + 0.5) * W) / w - top[0]) * top[2] + (((y + 0.5) * H) / h - top[1]) * top[3];
      if (up < 0) cms[Math.min(79, Math.floor(-up))] += 1;
    }
  }
  let k = 79;
  for (let rest = all / 100; k > 0; k -= 1) if ((rest -= cms[k]) < 0) break;
  return all ? k + 1 : 0;
}

/**
 * What the hair hangs around: the face, and below the chin everything between the left and the right side of the hair.
 * Front locks fall, they do not follow the hair where it ends on a shoulder: the opening widens downwards only a little.
 * @returns {{face: Uint8Array, neck: Uint8Array}}
 */
export function frontOpening({ hair, labels, ear, w, h, chin }) {
  const face = new Uint8Array(w * h);
  const neck = new Uint8Array(w * h);
  for (let i = 0; i < face.length; i += 1) face[i] = labels[i] === 3 && !(ear && ear[i] > 0.3) && hair[i] < 0.5 ? 1 : 0;
  const mid = Math.max(0, Math.min(w - 1, Math.round(chin[0])));
  for (const way of [-1, 1]) {
    let edge = Infinity; // how far the opening reaches to this side
    for (let y = Math.max(0, Math.round(chin[1])); y < h; y += 1) {
      let x = 0;
      while (mid + way * x >= 0 && mid + way * x < w && hair[y * w + mid + way * x] <= 0.5) x += 1;
      const open = mid + way * x < 0 || mid + way * x >= w; // no hair on this side
      if (open && edge === Infinity) continue;
      edge = Math.min(open ? Infinity : x, edge + 0.15);
      for (let k = 0; k < edge && mid + way * k >= 0 && mid + way * k < w; k += 1) neck[y * w + mid + way * k] = 1;
    }
  }
  return { face, neck };
}

/**
 * @param {object} o all maps w x h, all lengths in px of these maps
 * @param {Float32Array} o.hair 0..1
 * @param {ArrayLike<number>} o.labels class per pixel (3 = face)
 * @param {ArrayLike<number>} [o.ear]
 * @param {Float32Array} o.angle strand direction
 * @param {{top:number[], chin:number[], brow:number[], jawY:number, reach:ArrayLike<number>}} o.at places on the face; reach from faceReach()
 * @param {number} o.tipY
 * @param {number} o.cm px per cm
 * @param {number} o.part how far the parting lies beside the middle, cm
 * @param {number} [o.curl] 1 = curls: they stand off the whole hairline
 * @returns {{money, partial, lower, roots, side}} Float32Arrays:
 *   money 1 next to the face, 0 at 4 cm; partial 1 in the layer around the face, 0 far from it;
 *   lower 0 at the jaw, 1 at the tips close to the neck; roots cm from the scalp / 6; side 0 left, 1 right of the parting
 */
export function techniqueZones({ hair, labels, ear, angle, w, h, at, tipY, cm, part, curl = 0 }) {
  const n = w * h;
  const { face, neck } = frontOpening({ hair, labels, ear, w, h, chin: at.chin });
  const none = Infinity;
  const front = spread(Float32Array.from(face, (v, i) => (v || neck[i] ? 0 : none)), w, h);
  const inner = spread(Float32Array.from(neck, (v) => (v ? 0 : none)), w, h);

  const tall = Math.hypot(at.top[0] - at.chin[0], at.top[1] - at.chin[1]) || 1;
  const up = [(at.top[0] - at.chin[0]) / tall, (at.top[1] - at.chin[1]) / tall];
  const right = [-up[1], up[0]];

  // Roots: where strands grow out of the hairline (not where they only pass along the face), and along the parting.
  // The hairline runs along the outline of the face; hair that ends further inside is a fringe, its roots are elsewhere.
  const ways = Array.from(at.reach, (_, k) => [Math.cos((2 * Math.PI * k) / at.reach.length), Math.sin((2 * Math.PI * k) / at.reach.length)]);
  const depth = (x, y) => Math.min(...ways.map(([cx, cy], k) => at.reach[k] - cx * x - cy * y)) / cm;
  const start = new Float32Array(n).fill(none);
  for (let y = 2; y < h - 2; y += 1) {
    for (let x = 2; x < w - 2; x += 1) {
      const i = y * w + x;
      if (hair[i] < 0.5 || !(face[i - 2] || face[i + 2] || face[i - 2 * w] || face[i + 2 * w])) continue;
      const [dx, dy] = [x - at.brow[0], y - at.brow[1]];
      const d = Math.hypot(dx, dy) || 1;
      const grows = Math.max(curl, Math.abs((Math.cos(angle[i]) * dx + Math.sin(angle[i]) * dy) / d));
      const high = (dx * up[0] + dy * up[1]) / cm;
      start[i] = (4.5 * (1 - smooth(0.4, 0.85, grows)) + Math.max(0, 2.5 - high) + 5 * smooth(1.2, 2.4, depth(x, y))) * cm;
    }
  }
  const from = [at.top[0] + right[0] * part * cm, at.top[1] + right[1] * part * cm];
  for (let k = 0; k < 0.36 * tall; k += 1) {
    const x = Math.round(from[0] + up[0] * k);
    const y = Math.round(from[1] + up[1] * k);
    if (x < 0 || y < 0 || x >= w || y >= h) break;
    if (hair[y * w + x] >= 0.3) start[y * w + x] = 0;
  }
  const roots = spread(start, w, h);

  const money = new Float32Array(n);
  const partial = new Float32Array(n);
  const lower = new Float32Array(n);
  const side = new Float32Array(n);
  const reach = Math.max(2 * cm, tipY - at.jawY);
  const longer = smooth(1, 7, (tipY - at.jawY) / cm); // hair that ends at the jaw: the hidden layer is its lower third
  const topY = at.top[1] - 0.3 * tall;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      money[i] = clamp01(1 - front[i] / (4 * cm));
      partial[i] = 1 - smooth(2, 7, front[i] / cm);
      const third = smooth(0.5, 1.05, (y - topY) / Math.max(1, tipY - topY));
      const below = smooth(-0.1, 0.9, (y - at.jawY) / reach) * (0.55 + 0.45 * (1 - smooth(1.5, 5, inner[i] / cm)));
      lower[i] = third + (below - third) * longer;
      const [dx, dy] = [x - from[0], y - from[1]];
      const high = dx * up[0] + dy * up[1];
      const off = dx * right[0] + dy * right[1];
      // the line runs along the parting and swings to the middle of the chin on its way over the face
      const line = part * cm * smooth(0, 1, -high / tall) * -1;
      side[i] = clamp01(0.5 + (off - line) / (2 * cm)); // the strands decide where exactly one colour ends
    }
  }
  return { money, partial, lower, roots: roots.map((v) => clamp01(v / (6 * cm))), side };
}
