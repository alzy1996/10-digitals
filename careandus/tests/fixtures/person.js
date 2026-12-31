// The average face, drawn into a picture of any size.
import { readFileSync } from 'node:fs';

const face = JSON.parse(readFileSync(new URL('./averageFace.json', import.meta.url), 'utf8')).points;

/** Face points in px: `s` px per cm, centre of the head at (cx, cy), tilted by `tilt` and turned by `turn`. */
export function person({ s = 8, cx = 200, cy = 180, tilt = 0, turn = 0 } = {}) {
  const [ct, st, cu, su] = [Math.cos(tilt), Math.sin(tilt), Math.cos(turn), Math.sin(turn)];
  return face.map(([x, y, z]) => {
    const u = x * cu + z * su;
    return [cx + s * (u * ct + y * st), cy + s * (u * st - y * ct)];
  });
}
