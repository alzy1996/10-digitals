// Puts a hairstyle on a face. Pure maths, no browser parts, so it is unit-tested.
//
// 1. The average head (MediaPipe canonical face model, Apache-2.0, centimetres) is matched with the face
//    landmarks of this very frame. That gives the turn, tilt and size of the head.
// 2. The hairstyle picture was laid on the same average head once, on a shell around the skull.
// 3. Moving the head moves the shell; near the face the hair also follows the person's own outline.

/** [landmark, x, y, z, weight in the fit]; the first 36 are the outline of the face. */
export const HEAD_POINTS = [
  [10, 0, 8.26, 4.48, 1.5], [338, 1.89, 8.24, 4.27, 1.2], [297, 3.52, 8.01, 3.73, 1.2], [332, 5.13, 7.49, 2.66, 1.2],
  [284, 6.28, 6.62, 1.43, 1.2], [251, 7.09, 5.43, 0.1, 1.2], [389, 7.56, 4.11, -0.99, 1.2], [356, 7.74, 2.36, -2.01, 1.2],
  [454, 7.66, 0.67, -2.44, 1.2], [323, 7.54, -1.05, -2.43, 0.4], [361, 7.27, -2.89, -2.25, 0.15], [288, 6.72, -4.79, -1.75, 0],
  [397, 5.94, -6.22, -0.63, 0], [365, 5.09, -7.18, 0.71, 0], [379, 4.07, -7.99, 1.93, 0], [378, 3.21, -8.53, 2.8, 0],
  [400, 2.31, -8.97, 3.61, 0], [377, 1.29, -9.3, 4.09, 0], [152, 0, -9.4, 4.26, 0], [148, -1.29, -9.3, 4.09, 0],
  [176, -2.31, -8.97, 3.61, 0], [149, -3.21, -8.53, 2.8, 0], [150, -4.07, -7.99, 1.93, 0], [136, -5.09, -7.18, 0.71, 0],
  [172, -5.94, -6.22, -0.63, 0], [58, -6.72, -4.79, -1.75, 0], [132, -7.27, -2.89, -2.25, 0.15], [93, -7.54, -1.05, -2.43, 0.4],
  [234, -7.66, 0.67, -2.44, 1.2], [127, -7.74, 2.36, -2.01, 1.2], [162, -7.56, 4.11, -0.99, 1.2], [21, -7.09, 5.43, 0.1, 1.2],
  [54, -6.28, 6.62, 1.43, 1.2], [103, -5.13, 7.49, 2.66, 1.2], [67, -3.52, 8.01, 3.73, 1.2], [109, -1.89, 8.24, 4.27, 1.2],
  [151, 0, 6.55, 5.03, 1], [9, 0, 4.89, 5.39, 1], [8, 0, 4.02, 5.28, 1], [168, 0, 3.27, 5.24, 1.5],
  [6, 0, 2.47, 5.79, 1.5], [197, 0, 1.73, 6.32, 1], [195, 0, 1.06, 6.77, 1], [5, 0, 0.37, 7.24, 0.8],
  [4, 0, -0.46, 7.59, 0.8], [1, 0, -1.13, 7.48, 0.8], [33, -4.45, 2.66, 3.17, 1.5], [263, 4.45, 2.66, 3.17, 1.5],
  [133, -1.86, 2.59, 3.76, 1.2], [362, 1.86, 2.59, 3.76, 1.2], [130, -4.67, 2.66, 3.08, 1], [359, 4.67, 2.66, 3.08, 1],
  [226, -5.17, 2.54, 2.67, 0.8], [446, 5.17, 2.54, 2.67, 0.8], [117, -5.26, 0.95, 2.97, 1], [346, 5.26, 0.95, 2.97, 1],
  [50, -4.77, -0.7, 3.53, 0.8], [280, 4.77, -0.7, 3.53, 0.8], [116, -6.47, 0.94, 1.69, 1], [345, 6.47, 0.94, 1.69, 1],
  [123, -6.34, -0.53, 1.88, 0.8], [352, 6.34, -0.53, 1.88, 0.8], [69, -3.06, 6.57, 4.53, 1], [299, 3.06, 6.57, 4.53, 1],
  [108, -1.62, 6.6, 4.92, 1], [337, 1.62, 6.6, 4.92, 1], [104, -4.54, 6.32, 3.68, 1], [333, 4.54, 6.32, 3.68, 1],
  [68, -5.6, 5.72, 2.72, 1], [298, 5.6, 5.72, 2.72, 1], [71, -6.37, 4.79, 1.59, 1], [301, 6.37, 4.79, 1.59, 1],
  [139, -6.85, 3.66, 0.72, 1], [368, 6.85, 3.66, 0.72, 1], [34, -7.21, 2.26, 0.07, 1], [264, 7.21, 2.26, 0.07, 1],
  [143, -6.41, 2.24, 1.56, 1], [372, 6.41, 2.24, 1.56, 1],];
export const OVAL_COUNT = 36;

const CX = 0;
const CZ = -4.5;
const JAW = -7;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Inverse of a small square matrix (Gauss-Jordan). */
function invert(m) {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j += 1) a[c][j] /= d;
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = a[r][c];
      if (f) for (let j = 0; j < 2 * n; j += 1) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}

// The points never change, so the least-squares solution is one fixed table (4 numbers per point).
const SOLVE = (() => {
  const N = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (const [, x, y, z, w] of HEAD_POINTS) {
    const v = [x, y, z, 1];
    for (let i = 0; i < 4; i += 1) for (let j = 0; j < 4; j += 1) N[i][j] += w * v[i] * v[j];
  }
  const I = invert(N);
  return HEAD_POINTS.map(([, x, y, z, w]) => {
    const v = [x, y, z, 1];
    return I.map((row) => w * (row[0] * v[0] + row[1] * v[1] + row[2] * v[2] + row[3] * v[3]));
  });
})();

/**
 * Where the head is in the picture: image px = m * (X, Y, Z, 1) in centimetres.
 * @param {number[][]} pts 468+ face landmarks in px
 */
export function headFrom(pts) {
  const mx = [0, 0, 0, 0];
  const my = [0, 0, 0, 0];
  for (let i = 0; i < HEAD_POINTS.length; i += 1) {
    const p = pts[HEAD_POINTS[i][0]];
    const s = SOLVE[i];
    for (let k = 0; k < 4; k += 1) {
      mx[k] += p[0] * s[k];
      my[k] += p[1] * s[k];
    }
  }
  const det = mx[0] * my[1] - mx[1] * my[0];
  const inv = [my[1] / det, -mx[1] / det, -my[0] / det, mx[0] / det];
  const pxPerCm = Math.sqrt(Math.abs(det));
  // how this face differs from the average head, along its outline (cm)
  const outline = new Float32Array(OVAL_COUNT * 2);
  for (let i = 0; i < OVAL_COUNT; i += 1) {
    const [id, x, y, z] = HEAD_POINTS[i];
    const dx = pts[id][0] - (mx[0] * x + mx[1] * y + mx[2] * z + mx[3]);
    const dy = pts[id][1] - (my[0] * x + my[1] * y + my[2] * z + my[3]);
    outline[i * 2] = inv[0] * dx + inv[1] * dy;
    outline[i * 2 + 1] = inv[2] * dx + inv[3] * dy;
  }
  // sideways turn: the nose (positive Z) moves away from the ears
  const turn = Math.atan2(Math.hypot(mx[2], my[2]), pxPerCm) * Math.sign(mx[2] || 1);
  return { mx, my, inv, pxPerCm, outline, turn };
}

/** How far in front of the ears the hair lies (cm): a shell around the skull, then falling to the chest. */
export function hairDepth(x, y) {
  const rho = Math.min(0.98, Math.hypot((x - CX) / 9.6, (y - 2) / 13));
  const shell = CZ + 10.5 * Math.cos((rho * Math.PI) / 2) ** 0.7;
  const fall = -3 + 5 * smooth(-8, -24, y);
  const k = smooth(-10, -2, y);
  return fall + (shell - fall) * k;
}

/**
 * Lays a hairstyle picture on the average head (once per style).
 * @param {{width:number, height:number, points:number[][], tips?:number, nx?:number, ny?:number}} s points = face landmarks of
 *   the picture in px, in the order of HEAD_POINTS; tips = where the hair ends in the picture (0..1 of the height)
 */
export function layStyle({ width, height, points, tips = 1, nx = 26, ny = 36 }) {
  const pts = [];
  HEAD_POINTS.forEach(([id], i) => {
    pts[id] = points[i];
  });
  const head = headFrom(pts);
  const n = (nx + 1) * (ny + 1);
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const weight = new Float32Array(n * OVAL_COUNT);
  const place = new Float32Array(n * 2);
  const CROWN = 12.5;
  const end = Math.min(5, head.inv[2] * (width / 2 - head.mx[3]) + head.inv[3] * (tips * height - head.my[3]));
  for (let j = 0; j <= ny; j += 1) {
    for (let i = 0; i <= nx; i += 1) {
      const v = j * (nx + 1) + i;
      const u = i / nx;
      const w = j / ny;
      uv[v * 2] = u;
      uv[v * 2 + 1] = w;
      let z = CZ;
      let x = 0;
      let y = 0;
      for (let k = 0; k < 6; k += 1) {
        const dx = u * width - head.mx[2] * z - head.mx[3];
        const dy = w * height - head.my[2] * z - head.my[3];
        x = head.inv[0] * dx + head.inv[1] * dy;
        y = head.inv[2] * dx + head.inv[3] * dy;
        z += (hairDepth(x, y) - z) * 0.7;
      }
      pos[v * 3] = x;
      pos[v * 3 + 1] = y;
      pos[v * 3 + 2] = z;
      // near the face the hair follows this person's own outline, further away it keeps its shape
      let sum = 0.25;
      for (let o = 0; o < OVAL_COUNT; o += 1) {
        const d2 = (HEAD_POINTS[o][1] - x) ** 2 + (HEAD_POINTS[o][2] - y) ** 2;
        const g = Math.exp(-d2 / (2 * 2.6 * 2.6));
        weight[v * OVAL_COUNT + o] = g;
        sum += g;
      }
      for (let o = 0; o < OVAL_COUNT; o += 1) weight[v * OVAL_COUNT + o] /= sum;
      place[v * 2] = clamp01((CROWN - y) / (CROWN - end));
      place[v * 2 + 1] = 1 - 0.25 / sum;
    }
  }
  const index = new Uint16Array(nx * ny * 6);
  let q = 0;
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      index.set([a, c, b, b, c, d], q);
      q += 6;
    }
  }
  return { pos, uv, weight, place, index, outline: head.outline, count: n };
}

/**
 * Puts the laid-out style on a head. Hair below the jaw hangs down even when the head tilts, and swings.
 * @param {ReturnType<typeof layStyle>} mesh
 * @param {ReturnType<typeof headFrom>} head
 * @param {{out?: Float32Array, swing?: number, down?: number[]}} o swing = sideways push of the tips in cm
 * @returns {Float32Array} x, y in px per vertex
 */
export function wearStyle(mesh, head, { out = new Float32Array(mesh.count * 2), swing = 0, down = [0, 1] } = {}) {
  const { mx, my, outline, pxPerCm } = head;
  const diff = new Float32Array(OVAL_COUNT * 2);
  for (let i = 0; i < diff.length; i += 1) diff[i] = Math.max(-2.2, Math.min(2.2, outline[i] - mesh.outline[i]));
  for (let v = 0; v < mesh.count; v += 1) {
    let x = mesh.pos[v * 3];
    let y = mesh.pos[v * 3 + 1];
    const z = mesh.pos[v * 3 + 2];
    const y0 = y;
    for (let o = 0; o < OVAL_COUNT; o += 1) {
      const w = mesh.weight[v * OVAL_COUNT + o];
      if (w < 0.004) continue;
      x += w * diff[o * 2];
      y += w * diff[o * 2 + 1];
    }
    let px = mx[0] * x + mx[1] * y + mx[2] * z + mx[3];
    let py = my[0] * x + my[1] * y + my[2] * z + my[3];
    if (y0 < JAW) {
      const len = JAW - y0;
      const k = 0.8 * smooth(0, 9, len);
      const ax = mx[0] * x + mx[1] * JAW + mx[2] * z + mx[3];
      const ay = my[0] * x + my[1] * JAW + my[2] * z + my[3];
      const drop = (JAW - y) * pxPerCm;
      px += (ax + down[0] * drop - px) * k + swing * pxPerCm * (len / 20) ** 1.5;
      py += (ay + down[1] * drop - py) * k;
    }
    out[v * 2] = px;
    out[v * 2 + 1] = py;
  }
  return out;
}

export const REACH = 24; // directions in which the outline of the face is measured

/** How far the visible face reaches in REACH directions (px), first to the right, then clockwise. */
export function faceReach(pts, out = new Float32Array(REACH)) {
  for (let k = 0; k < REACH; k += 1) {
    const a = (k / REACH) * 2 * Math.PI;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    let most = -Infinity;
    for (const p of pts) if (p) most = Math.max(most, p[0] * c + p[1] * s);
    out[k] = most;
  }
  return out;
}

/**
 * On a turned head the hair on the far side goes on behind the cheek. The style picture shows a head from the front and
 * ends beside the face, so a second layer of it is moved in behind the face.
 * @returns {{far: number, x: number, y: number}|null} far = +1 the far cheek is on the right, x, y = the move in px
 */
export function behindCheek({ mx, my, pxPerCm }) {
  const wide = Math.hypot(mx[0], my[0]);
  const turn = Math.atan2((mx[2] * mx[0] + my[2] * my[0]) / wide, pxPerCm);
  const cm = 3.2 * smooth(0.06, 0.3, Math.abs(turn));
  if (cm < 0.1) return null;
  const far = Math.sign(turn);
  return { far, x: -far * cm * mx[0], y: -far * cm * my[0] };
}

/** The tips follow the head a moment later (a damped spring), like real hair, and just as fast on a slow phone. */
export function createSwing() {
  let last = null;
  let offset = 0;
  let speed = 0;
  return (head, seconds) => {
    const x = (head.mx[3] - head.mx[1] * 6) / head.pxPerCm;
    if (last !== null && Math.abs(x - last) < 12) offset -= (x - last) * 0.9;
    last = x;
    for (let left = Math.min(1, Math.max(0.001, seconds)); left > 1e-6; left -= 0.05) {
      const dt = Math.min(0.05, left); // a longer step would make the spring fly apart
      speed += (-70 * offset - 9 * speed) * dt;
      offset = Math.max(-5, Math.min(5, offset + speed * dt));
    }
    return offset;
  };
}
