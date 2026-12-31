// Offers: the salon's list, the running ones on the website, and who got which one (never twice, only with a yes).
import { collection, doc, getDocs, serverTimestamp, setDoc, writeBatch, deleteDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { fire, created, updated, newId, uid } from '../base.js';
import { logAudit, diffFields } from '../audit.js';
import { FIELDS, pick } from '../schema.js';
import { offerRuns } from '../../salon/logic.js';
import { watchList } from './live.js';

const at = (salonId, kind, id) => doc(db, 'salons', salonId, kind, id);
const shown = (salonId, id) => doc(db, 'publicSalons', salonId, 'offers', id);

export const watchOffers = (salonId, cb) => watchList(['salons', salonId, 'offers'], [], cb, (a, b) => (a.from < b.from ? 1 : -1));
export const watchSends = (salonId, cb) => watchList(['salons', salonId, 'offerSends'], [], cb);

/** The offers of today for the website. Empty when there are none or no connection. */
export async function runningOffers(salonId) {
  try {
    const s = await getDocs(collection(db, 'publicSalons', salonId, 'offers'));
    return s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((o) => offerRuns(o));
  } catch {
    return [];
  }
}

export function saveOffer(salonId, offer) {
  const id = offer.id || newId('f');
  const data = { ...pick(offer, FIELDS.offer), ...(offer.id ? updated() : created()) };
  const batch = writeBatch(db);
  batch.set(at(salonId, 'offers', id), data, { merge: true });
  if (data.active) batch.set(shown(salonId, id), { ...pick(data, ['title', 'titleAr', 'text', 'textAr', 'section', 'discountPct', 'from', 'to']), ...updated() });
  else batch.delete(shown(salonId, id));
  fire(batch.commit(), 'offer');
  logAudit(salonId, offer.id ? 'offer.update' : 'offer.create', `salons/${salonId}/offers/${id}`, diffFields({}, pick(data, ['title', 'titleAr', 'discountPct', 'from', 'to', 'active'])));
  return id;
}

/** WhatsApp was opened with the offer for this customer. */
export function markSent(salonId, offerId, clientId, channel = 'whatsapp') {
  fire(setDoc(at(salonId, 'offerSends', `${offerId}_${clientId}`), { offerId, clientId, channel, status: 'opened', at: serverTimestamp(), by: uid() }), 'offerSend');
}
export function unmarkSent(salonId, offerId, clientId) {
  fire(deleteDoc(at(salonId, 'offerSends', `${offerId}_${clientId}`)), 'offerSend');
}

export function setOffersOk(salonId, client, ok) {
  fire(setDoc(at(salonId, 'clients', client.id), { offersOk: ok, ...updated() }, { merge: true }), 'client');
  logAudit(salonId, 'client.offers', `salons/${salonId}/clients/${client.id}`, { offersOk: [String(client.offersOk ?? null), String(ok)] });
}
