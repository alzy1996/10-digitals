// Attendance: the phone asks where it is, the rules of the database measure the distance to the salon and write the
// time. The place is stored only at the moment of clocking in and out, never in between.
import { doc, deleteDoc, GeoPoint, serverTimestamp, setDoc, Timestamp, where } from 'firebase/firestore';
import { db, demoMode } from '../../lib/firebase.js';
import { committed, created, fire, updated, uid } from '../base.js';
import { logAudit } from '../audit.js';
import { dayKey } from '../../lib/time.js';
import { metres } from '../../salon/logic.js';
import { DEFAULTS } from '../../config/app.js';
import { watchList } from './live.js';

const at = (salonId, id) => doc(db, 'salons', salonId, 'attendance', id);
const byIn = (a, b) => (b.inAt?.toMillis?.() || 0) - (a.inAt?.toMillis?.() || 0);

/** Managers: everybody. */
export const watchAttendance = (salonId, from, to, cb) => watchList(['salons', salonId, 'attendance'], [where('dayKey', '>=', from), where('dayKey', '<=', to)], cb, byIn);
/** The team: their own days. */
export const watchMyAttendance = (salonId, cb) => watchList(['salons', salonId, 'attendance'], [where('uid', '==', uid())], cb, byIn);

/** Where this phone is now: { latitude, longitude, accuracy }. Rejects with code 'denied' | 'unavailable' | 'timeout'. */
export function whereAmI() {
  const fail = (code) => Object.assign(new Error(code), { code });
  return new Promise((ok, no) => {
    if (!navigator.geolocation) no(fail('unavailable'));
    else navigator.geolocation.getCurrentPosition(
      (p) => ok({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => no(fail({ 1: 'denied', 2: 'unavailable', 3: 'timeout' }[e.code] || 'unavailable')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

/** The phone's place when it is at the salon. Rejects with 'no-place', 'far' (and .metres), 'denied', 'unavailable', 'timeout'. */
export async function atSalon(settings) {
  if (demoMode) return new GeoPoint(settings?.place?.latitude ?? 23.6, settings?.place?.longitude ?? 58.5); // nobody is at the demo salon
  if (!settings?.place) throw Object.assign(new Error('no-place'), { code: 'no-place' });
  const p = await whereAmI();
  const away = metres(p, settings.place);
  if (away > (settings.placeRadiusM || DEFAULTS.placeRadiusM)) throw Object.assign(new Error('far'), { code: 'far', metres: Math.round(away) });
  return new GeoPoint(p.latitude, p.longitude);
}

/** rows: my rows of today. Three parts a day at most (a break is clocking out and in again). */
export async function clockIn(salonId, me, settings, rows) {
  const today = dayKey();
  const part = rows.filter((r) => r.dayKey === today).length + 1;
  if (part > 3) throw Object.assign(new Error('three'), { code: 'three' });
  const inPlace = await atSalon(settings);
  await committed(setDoc(at(salonId, `${me.uid}_${today}_${part}`), { uid: me.uid, name: me.name || '', dayKey: today, inAt: serverTimestamp(), inPlace, outAt: null, outPlace: null, fixedBy: null, ...created() }), 'clockIn');
}

export async function clockOut(salonId, row, settings) {
  const outPlace = await atSalon(settings);
  await committed(setDoc(at(salonId, row.id), { outAt: serverTimestamp(), outPlace, ...updated() }, { merge: true }), 'clockOut');
}

/** A manager corrects or adds a day, with a reason. row.id empty: a new one. */
export function fixAttendance(salonId, { row = null, member, day, inAt, outAt, note, part = 1 }) {
  const id = row?.id || `${member.uid}_${day}_${part}`;
  const data = { inAt: Timestamp.fromDate(inAt), outAt: outAt ? Timestamp.fromDate(outAt) : null, fixedBy: uid(), fixNote: note.trim().slice(0, 200) };
  fire(setDoc(at(salonId, id), row ? { ...data, ...updated() } : { uid: member.uid, name: member.name || '', dayKey: day, inPlace: null, outPlace: null, ...data, ...created() }, { merge: true }), 'attendance');
  logAudit(salonId, 'attendance.fix', `salons/${salonId}/attendance/${id}`, { inAt: [row?.inAt?.toDate?.().toISOString() || null, inAt.toISOString()], outAt: [row?.outAt?.toDate?.().toISOString() || null, outAt?.toISOString() || null], note: [null, data.fixNote] });
}

export function removeAttendance(salonId, row) {
  fire(deleteDoc(at(salonId, row.id)), 'attendance');
  logAudit(salonId, 'attendance.delete', `salons/${salonId}/attendance/${row.id}`, { day: [row.dayKey, null], name: [row.name, null] });
}

export const geo = (p) => new GeoPoint(p.latitude, p.longitude);
