// Booking requests (from Nail Mirror, now for every service): a customer at home
// sends the look she designed with a name or phone. The look only, never a photo.
// "Book now" on the website sends a time without a look: params is an empty map then.
// The id of a request is a booking code: the customer gets her page with the barcode at once, and the same code stays
// on the booking, the visit and the history.
import { collection, doc, onSnapshot, setDoc, query, orderBy, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { fire, committed, updated, snapList, clean } from './base.js';
import { randomCode } from './lookCodes.js';
import { wantedTime } from '../salon/logic.js';
import { currentUser } from './auth.js';
import { sanitizeSectionParams } from './consultations.js';
import { normalizeOmanPhone } from '../reports/csv.js';
import { BOOKING_CODE_LENGTH, REQUEST_STATUS, SECTIONS } from './schema.js';

/** Resolves to the booking code. `code`: one made before, when a message already carries it. */
export async function sendRequest(salonId, { section, params = {}, customerName = '', customerPhone = '', note = '', preferredDate = '', choice = '', offersOk = false, lang = 'ar', code = null }) {
  if (!SECTIONS.includes(section)) throw new Error('bad-section');
  const phone = customerPhone ? normalizeOmanPhone(customerPhone) : '';
  if (customerPhone && !phone) throw new Error('bad-phone');
  const name = String(customerName).trim().slice(0, 60);
  if (!name && !phone) throw new Error('need-contact');
  const id = code || randomCode(BOOKING_CODE_LENGTH);
  const me = currentUser();
  const batch = writeBatch(db);
  batch.set(doc(db, 'salons', salonId, 'requests', id), clean({
    section,
    params: Object.keys(params).length ? sanitizeSectionParams(section, params) : {},
    customerName: name,
    customerPhone: phone,
    note: String(note).trim().slice(0, 300),
    preferredDate: String(preferredDate).slice(0, 40),
    status: 'new',
    lang,
    offersOk: offersOk ? true : undefined, // the customer's own yes to offers on WhatsApp
    createdAt: serverTimestamp(),
    createdBy: me ? me.uid : 'public',
  }));
  batch.set(doc(db, 'publicSalons', salonId, 'passes', id), { name, section, ...wantedTime(preferredDate), status: 'requested', lang, choice: String(choice).slice(0, 300), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await committed(batch.commit(), 'request');
  return id;
}

export function watchRequests(salonId, cb) {
  return onSnapshot(query(collection(db, 'salons', salonId, 'requests'), orderBy('createdAt', 'desc')), (s) => cb(snapList(s)), () => cb([]));
}

export function setRequestStatus(salonId, id, status) {
  if (!REQUEST_STATUS.includes(status)) throw new Error('bad-status');
  fire(setDoc(doc(db, 'salons', salonId, 'requests', id), { status, ...updated() }, { merge: true }), 'request');
}
