// A photo gets more than one try at its hands. A hand that fills the picture, is small, cut off or seen from an unusual
// side is often found only in another view of the same photo. (Measured on 17 photos where the photo itself showed the
// detector no hand: these views bring it back on 10.) Pure maths, unit-tested.

/** `x`, `y`, `part` = piece of the picture (shares of its width and height), `room` = border around it, `flip` = mirrored. */
const WHOLE = { x: 0, y: 0, part: 1, room: 1, flip: false }
const PART = 0.62
const piece = (i, j) => ({ ...WHOLE, x: i * (1 - PART), y: j * (1 - PART), part: PART })

export const WITH_ROOM = { ...WHOLE, room: 1.5 } // a hand that fills the picture is recognised with a border around it
/** The views in the order they are tried. */
export const VIEWS = [WITH_ROOM, { ...WHOLE, flip: true }, { ...WHOLE, room: 1.25 }, piece(0.5, 0.5), piece(0, 0), piece(1, 0), piece(0, 1), piece(1, 1), { ...WHOLE, room: 2 }]

/**
 * How to draw this view of a picture of w x h px: { W, H } = size of the canvas (long side at most `most` px),
 * `from` and `to` = [x, y, w, h] for drawImage.
 */
export function framing(w, h, { x, y, part, room }, most = 960) {
  const k = Math.min(1, most / (part * Math.max(w, h)))
  const [W, H] = [Math.round(part * w * k), Math.round(part * h * k)]
  return { W, H, from: [x * w, y * h, part * w, part * h], to: [(W - W / room) / 2, (H - H / room) / 2, W / room, H / room] }
}

const OTHER = { Left: 'Right', Right: 'Left' }

/** A hand found in a view -> the same hand in the whole picture. */
export function inPicture(hand, { x, y, part, room, flip }) {
  const back = (v, from) => from + part * ((v - 0.5) * room + 0.5)
  return {
    ...hand,
    landmarks: hand.landmarks.map((p) => ({ ...p, x: back(flip ? 1 - p.x : p.x, x), y: back(p.y, y), z: p.z * room * part })),
    world: flip && hand.world ? hand.world.map((p) => ({ ...p, x: -p.x })) : hand.world,
    handedness: (flip && OTHER[hand.handedness]) || hand.handedness,
  }
}
