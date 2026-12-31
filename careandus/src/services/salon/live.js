// Live lists for the salon's day. Moments written a second ago show the phone's estimate until the server answers,
// so "Arrived 10:02" is on the screen at once, also without a signal.
import { collection, onSnapshot, query } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { pendingOf } from '../base.js';

const row = (d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }), _pending: pendingOf(d) });

/** path: ['salons', salonId, 'bookings']; limits: where(), orderBy(), limit(). */
export function watchList(path, limits, cb, sort) {
  return onSnapshot(
    query(collection(db, ...path), ...limits),
    (s) => cb(sort ? s.docs.map(row).sort(sort) : s.docs.map(row)),
    (err) => {
      console.warn(`[salon] ${path.at(-1)} not readable (${err?.code || 'unknown'})`);
      cb([]);
    },
  );
}

/** One document, or null when it does not exist (or may not be read). */
export function watchOne(ref, cb) {
  return onSnapshot(ref, (d) => cb(d.exists() ? row(d) : null), () => cb(null));
}
