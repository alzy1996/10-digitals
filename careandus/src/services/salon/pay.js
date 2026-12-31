// Salaries and approved extra time. pay and payments open for the owner only (the rules refuse everybody else).
import { doc, deleteDoc, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { fire, newId, uid } from '../base.js';
import { logAudit, diffFields } from '../audit.js';
import { watchList } from './live.js';

const at = (salonId, kind, id) => doc(db, 'salons', salonId, kind, id);

export const watchPay = (salonId, cb) => watchList(['salons', salonId, 'pay'], [], cb);
export const watchPayments = (salonId, month, cb) => watchList(['salons', salonId, 'payments'], [where('month', '==', month)], cb, (a, b) => (b.at?.seconds || 0) - (a.at?.seconds || 0));
export const watchExtras = (salonId, from, to, cb) => watchList(['salons', salonId, 'extras'], [where('dayKey', '>=', from), where('dayKey', '<=', to)], cb);

export function savePay(salonId, staffUid, next, before = {}) {
  const data = { uid: staffUid, baseBaisa: next.baseBaisa, ratePct: next.ratePct, extraBaisaPerHour: next.extraBaisaPerHour };
  fire(setDoc(at(salonId, 'pay', staffUid), { ...data, updatedAt: serverTimestamp(), updatedBy: uid() }), 'pay');
  const { id: _id, _pending, ...old } = before || {};
  logAudit(salonId, 'pay.update', `salons/${salonId}/pay/${staffUid}`, diffFields(old, data));
}

export function addPayment(salonId, { staffUid, month, kind, amountBaisa, note = '' }) {
  const id = newId('y');
  fire(setDoc(at(salonId, 'payments', id), { uid: staffUid, month, kind, amountBaisa, note: note.trim().slice(0, 200), at: serverTimestamp(), by: uid() }), 'payment');
  logAudit(salonId, `payment.${kind}`, `salons/${salonId}/payments/${id}`, { uid: [null, staffUid], month: [null, month], amountBaisa: [null, String(amountBaisa)] });
}

export function deletePayment(salonId, p) {
  fire(deleteDoc(at(salonId, 'payments', p.id)), 'payment');
  logAudit(salonId, 'payment.delete', `salons/${salonId}/payments/${p.id}`, { uid: [p.uid, null], amountBaisa: [String(p.amountBaisa), null] });
}

/** x: a line of extraList(). The rules check the customer's yes again before "approved" is stored. */
export function decideExtra(salonId, x, status) {
  fire(setDoc(at(salonId, 'extras', x.id), { uid: x.booking.staffUid, dayKey: x.booking.dayKey, minutes: x.minutes, status, at: serverTimestamp(), by: uid() }), 'extra');
  logAudit(salonId, `extra.${status}`, `salons/${salonId}/extras/${x.id}`, { minutes: [null, String(x.minutes)] });
}
export function undoExtra(salonId, x) {
  fire(deleteDoc(at(salonId, 'extras', x.id)), 'extra');
  logAudit(salonId, 'extra.undo', `salons/${salonId}/extras/${x.id}`, { status: [x.state, null] });
}
