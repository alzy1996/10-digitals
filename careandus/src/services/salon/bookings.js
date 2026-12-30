// Bookings: one document per visit, linked by one code to the request it came from, to the customer's page with the
// barcode, to the stock it used, to the salary of the person who did it and to the customer's history.
import { doc, increment, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { fire, created, updated, clean, newId, uid } from '../base.js';
import { logAudit } from '../audit.js';
import { currentUser } from '../auth.js';
import { randomCode } from '../lookCodes.js';
import { BOOKING_CODE_LENGTH, LOOK_CODE_ALPHABET } from '../schema.js';
import { addDaysKey, dayKey } from '../../lib/time.js';
import { byTime, slotIds } from '../../salon/logic.js';
import { appUrl } from '../../lib/url.js';
import { watchList, watchOne } from './live.js';

export const newCode = () => randomCode(BOOKING_CODE_LENGTH);
export const isBookingCode = (c) => new RegExp(`^[${LOOK_CODE_ALPHABET}]{${BOOKING_CODE_LENGTH}}$`).test(c || '');
export const showCode = (c) => `${c.slice(0, 4)} ${c.slice(4)}`;
/** What the barcode holds: the customer's own page. The salon's scanner reads the code out of it. */
export const passUrl = (salonId, code) => appUrl(`/b/${salonId}/${code}`);
/** A scanned barcode or a typed code, or null: { salonId | null, code }. */
export function readCode(text) {
  const link = /\/b\/([A-Za-z0-9_-]{1,80})\/([A-Z0-9]{8})(?:[/?#]|$)/.exec(text || '');
  if (link) return isBookingCode(link[2]) ? { salonId: link[1], code: link[2] } : null;
  const code = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return isBookingCode(code) ? { salonId: null, code } : null;
}

const at = (salonId, kind, id) => doc(db, 'salons', salonId, kind, id);
const passAt = (salonId, code) => doc(db, 'publicSalons', salonId, 'passes', code);
const slotDoc = (code) => ({ bookingId: code, at: serverTimestamp(), by: uid() });
const firstName = (name) => String(name || '').trim().slice(0, 80);

export const watchBookings = (salonId, from, to, cb) => watchList(['salons', salonId, 'bookings'], [where('dayKey', '>=', from), where('dayKey', '<=', to)], cb, byTime);
export const watchClientBookings = (salonId, clientId, cb) => watchList(['salons', salonId, 'bookings'], [where('clientId', '==', clientId)], cb, (a, b) => byTime(b, a));
export const watchVisitBooking = (salonId, visitId, cb) => watchList(['salons', salonId, 'bookings'], [where('visitId', '==', visitId)], (l) => cb(l[0] || null));
export const watchBooking = (salonId, code, cb) => watchOne(at(salonId, 'bookings', code), cb);
/** Everything the calendar and the stock need to know: yesterday to two months ahead. */
export const watchOpenBookings = (salonId, cb) => watchBookings(salonId, addDaysKey(dayKey(), -1), addDaysKey(dayKey(), 62), cb);

/**
 * A new booking. `client` is an existing customer or null (then she is added). `request`: the website request it
 * answers, whose code and page stay the same. Returns the code.
 */
export function createBooking(salonId, form, { client = null, request = null } = {}) {
  const keep = request && isBookingCode(request.id);
  const code = keep ? request.id : newCode();
  const batch = writeBatch(db);
  const name = firstName(form.clientName);
  const clientId = client?.id || newId('c');
  if (!client) batch.set(at(salonId, 'clients', clientId), { displayName: name, phone: form.clientPhone || null, demo: false, visits: 0, ...created() });
  else if (form.clientPhone && !client.phone) batch.set(at(salonId, 'clients', clientId), { phone: form.clientPhone, ...updated() }, { merge: true });
  const here = form.here === true; // she is already in the salon: the visit starts now
  const data = clean({
    clientId,
    clientName: name,
    clientPhone: form.clientPhone || null,
    lang: form.lang || 'ar',
    section: form.section,
    items: form.items || [],
    staffUid: form.staffUid,
    staffName: form.staffName || '',
    dayKey: form.dayKey,
    time: form.time,
    minutes: form.minutes,
    status: here ? 'working' : 'booked',
    confirmed: here || form.confirmed === true,
    source: form.source || 'phone',
    note: String(form.note || '').trim().slice(0, 300),
    choice: String(form.choice || '').trim().slice(0, 300),
    stockId: form.stockId || null,
    visitId: form.visitId || null,
    offerId: form.offerId || null,
    ...(here ? { arrivedAt: serverTimestamp(), startedAt: serverTimestamp() } : {}),
    ...created(),
  });
  batch.set(at(salonId, 'bookings', code), data);
  const pass = clean({
    name,
    section: data.section,
    dayKey: data.dayKey,
    time: data.time,
    status: data.status,
    lang: data.lang,
    choice: data.choice,
    staffName: data.staffName,
    ...(here ? { arrivedAt: serverTimestamp(), startedAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  });
  if (keep) batch.set(passAt(salonId, code), pass, { merge: true });
  else batch.set(passAt(salonId, code), { ...pass, createdAt: serverTimestamp() });
  for (const s of slotIds(data)) batch.set(at(salonId, 'slots', s), slotDoc(code));
  if (request) batch.set(at(salonId, 'requests', request.id), { status: 'booked', ...updated() }, { merge: true });
  fire(batch.commit(), 'booking');
  logAudit(salonId, 'booking.create', `salons/${salonId}/bookings/${code}`, { for: [null, `${name} ${data.dayKey} ${data.time}`] });
  return code;
}

/** Changes of an open booking: a new time or person moves its half hours too, all or nothing. */
export function changeBooking(salonId, b, patch) {
  const next = { ...b, ...patch };
  const batch = writeBatch(db);
  batch.set(at(salonId, 'bookings', b.id), clean({ ...patch, ...updated() }), { merge: true });
  const seen = clean({ dayKey: patch.dayKey, time: patch.time, staffName: patch.staffName, choice: patch.choice, section: patch.section });
  if (Object.keys(seen).length) batch.set(passAt(salonId, b.id), { ...seen, updatedAt: serverTimestamp() }, { merge: true });
  const old = new Set(slotIds(b));
  const now = new Set(slotIds(next));
  for (const s of old) if (!now.has(s)) batch.delete(at(salonId, 'slots', s));
  for (const s of now) if (!old.has(s)) batch.set(at(salonId, 'slots', s), slotDoc(b.id));
  fire(batch.commit(), 'booking');
  logAudit(salonId, 'booking.change', `salons/${salonId}/bookings/${b.id}`, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, [JSON.stringify(b[k] ?? null).slice(0, 200), JSON.stringify(v ?? null).slice(0, 200)]])));
}

/** booked -> arrived -> working, or cancelled / noshow. The server writes the time. */
export function moveVisit(salonId, b, status) {
  const moment = { arrived: { arrivedAt: serverTimestamp() }, working: { ...(b.arrivedAt ? {} : { arrivedAt: serverTimestamp() }), startedAt: serverTimestamp() } }[status] || {};
  const batch = writeBatch(db);
  batch.set(at(salonId, 'bookings', b.id), { status, ...moment, ...(status === 'arrived' || status === 'working' ? { confirmed: true } : {}), ...updated() }, { merge: true });
  batch.set(passAt(salonId, b.id), { status, ...moment, updatedAt: serverTimestamp() }, { merge: true });
  if (['cancelled', 'noshow'].includes(status)) for (const s of slotIds(b)) batch.delete(at(salonId, 'slots', s));
  fire(batch.commit(), 'booking');
  logAudit(salonId, `booking.${status}`, `salons/${salonId}/bookings/${b.id}`, { status: [b.status, status] });
}

/**
 * "Finish visit": one tap, one batch. The booking closes, the stock and the shelf go down, the customer's history and
 * her page get what was done, and the money counts for the day and for the salary. The rules refuse a second finish, so
 * two phones never count it twice. counted: the Done screen of the mirror has put this visit in the history already.
 */
export function finishVisit(salonId, b, { items, used, sold, totalBaisa, paidBy, work, stockId = b.stockId ?? null, offerId = null, counted = false }) {
  const batch = writeBatch(db);
  const start = b.startedAt ? {} : { startedAt: serverTimestamp() };
  const arrive = b.arrivedAt ? {} : { arrivedAt: serverTimestamp() };
  batch.set(at(salonId, 'bookings', b.id), clean({ status: 'finished', confirmed: true, items, used, sold, totalBaisa, paidBy, work, stockId, offerId, ...arrive, ...start, finishedAt: serverTimestamp(), finishedBy: uid(), ...updated() }), { merge: true });
  batch.set(passAt(salonId, b.id), clean({ status: 'finished', work, totalBaisa, ...arrive, ...start, finishedAt: serverTimestamp(), updatedAt: serverTimestamp() }), { merge: true });
  for (const u of used.filter((x) => x.qty > 0)) {
    batch.update(at(salonId, 'stock', u.stockId), { qty: increment(-u.qty), ...updated() });
    batch.set(at(salonId, 'stockMoves', newId('m')), { stockId: u.stockId, delta: -u.qty, reason: 'visit', bookingId: b.id, at: serverTimestamp(), by: uid() });
  }
  for (const p of sold.filter((x) => x.counted)) batch.update(at(salonId, 'products', p.productId), { onShelf: increment(-p.qty), ...updated() });
  if (b.clientId) batch.set(at(salonId, 'clients', b.clientId), { lastVisitAt: serverTimestamp(), ...(counted ? {} : { visits: increment(1) }), ...updated() }, { merge: true });
  fire(batch.commit(), 'finishVisit');
  logAudit(salonId, 'booking.finished', `salons/${salonId}/bookings/${b.id}`, { totalBaisa: [null, String(totalBaisa)], paidBy: [null, paidBy], by: [null, currentUser()?.displayName || ''] });
}

/* ---------- the customer's page ---------- */

export const watchPass = (salonId, code, cb) => watchOne(passAt(salonId, code), cb);
export const watchPasses = (salonId, from, to, cb) => watchList(['publicSalons', salonId, 'passes'], [where('dayKey', '>=', from), where('dayKey', '<=', to)], cb);

/** "Is this right?" from the customer. It is asked once. */
export function answerPass(salonId, code, { answer, rating = null, comment = '' }) {
  const batch = writeBatch(db);
  batch.set(passAt(salonId, code), { answer, answerAt: serverTimestamp(), answerBy: currentUser()?.uid || 'public', rating, comment: comment.trim().slice(0, 300), updatedAt: serverTimestamp() }, { merge: true });
  return fire(batch.commit(), 'passAnswer');
}
