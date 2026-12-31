// "Delete my data": the customer's card, messages, requests and agreements go away; finished visits and sales stay for
// the accounts of the salon, without name and number. The privacy page of the website promises exactly this.
import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { committed, updated } from '../base.js';
import { logAudit } from '../audit.js';
import { slotIds } from '../../salon/logic.js';

export const NOBODY = '—'; // the rules accept only this name when a finished visit loses its customer

export async function forgetClient(salonId, client) {
  const table = (kind) => collection(db, 'salons', salonId, kind);
  const find = async (kind, field, value) => (value ? (await getDocs(query(table(kind), where(field, '==', value)))).docs : []);
  const [bookings, orders, talks, numbers, requests, sends, agreements] = await Promise.all([
    find('bookings', 'clientId', client.id),
    find('orders', 'clientId', client.id),
    find('chats', 'clientId', client.id),
    find('chats', 'handle', client.phone),
    find('requests', 'customerPhone', client.phone),
    find('offerSends', 'clientId', client.id),
    find('consultations', 'clientId', client.id),
  ]);
  const gone = [...requests, ...sends, ...agreements].map((d) => d.ref);
  const blank = [];
  for (const b of bookings) {
    const pass = doc(db, 'publicSalons', salonId, 'passes', b.id);
    if (b.data().status === 'finished') {
      blank.push([b.ref, { clientId: null, clientName: NOBODY, clientPhone: null, note: '', ...updated() }], [pass, { name: NOBODY, updatedAt: serverTimestamp() }]);
    } else {
      gone.push(b.ref, pass, ...slotIds(b.data()).map((s) => doc(db, 'salons', salonId, 'slots', s)));
    }
  }
  for (const o of orders) {
    if (o.data().status === 'done') blank.push([o.ref, { clientId: null, clientName: NOBODY, clientPhone: null, ...updated() }]);
    else gone.push(o.ref);
  }
  for (const [, c] of new Map([...talks, ...numbers].map((d) => [d.id, d]))) {
    (await getDocs(collection(c.ref, 'messages'))).docs.forEach((m) => gone.push(m.ref));
    gone.push(c.ref);
  }
  gone.push(doc(db, 'salons', salonId, 'clients', client.id)); // last: until everything is done the customer can be found and tried again

  const steps = [...blank.map(([ref, data]) => (b) => b.set(ref, data, { merge: true })), ...gone.map((ref) => (b) => b.delete(ref))];
  for (let i = 0; i < steps.length; i += 100) {
    const batch = writeBatch(db);
    steps.slice(i, i + 100).forEach((s) => s(batch));
    await committed(batch.commit(), 'forget');
  }
  logAudit(salonId, 'client.forget', `salons/${salonId}/clients/${client.id}`, { deleted: [null, String(gone.length)], blanked: [null, String(blank.length)] });
  return { deleted: gone.length, blanked: blank.length };
}
