// Products kept for a customer: asked in a chat, ready on the shelf, picked up and paid.
import { doc, increment, where, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { fire, created, updated, clean, newId } from '../base.js';
import { logAudit } from '../audit.js';
import { addDaysKey, dayKey } from '../../lib/time.js';
import { omrBaisa } from '../../salon/logic.js';
import { watchList } from './live.js';

export const watchOrders = (salonId, cb, from = addDaysKey(dayKey(), -45)) => watchList(['salons', salonId, 'orders'], [where('dayKey', '>=', from)], cb, (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

const at = (salonId, id) => doc(db, 'salons', salonId, 'orders', id);

export function createOrder(salonId, { product, qty = 1, client, source = 'whatsapp' }) {
  const id = newId('o');
  const batch = writeBatch(db);
  const clientId = client.id || newId('c');
  if (!client.id) batch.set(doc(db, 'salons', salonId, 'clients', clientId), { displayName: client.displayName, phone: client.phone || null, demo: false, visits: 0, ...created() });
  batch.set(at(salonId, id), clean({
    clientId,
    clientName: client.displayName,
    clientPhone: client.phone || null,
    productId: product.id,
    name: product.name || '',
    nameAr: product.nameAr || '',
    qty,
    priceBaisa: omrBaisa(product.priceOmr),
    status: 'new',
    source,
    dayKey: dayKey(),
    ...created(),
  }));
  fire(batch.commit(), 'order');
  logAudit(salonId, 'order.create', `salons/${salonId}/orders/${id}`, { for: [null, client.displayName], product: [null, product.name || product.nameAr] });
  return id;
}

export function setOrder(salonId, order, status, { paidBy = null, counted = false } = {}) {
  const batch = writeBatch(db);
  batch.set(at(salonId, order.id), { status, ...(status === 'done' ? { paidBy, dayKey: dayKey() } : {}), ...updated() }, { merge: true });
  if (status === 'done' && counted) batch.update(doc(db, 'salons', salonId, 'products', order.productId), { onShelf: increment(-order.qty), ...updated() });
  fire(batch.commit(), 'order');
  logAudit(salonId, `order.${status}`, `salons/${salonId}/orders/${order.id}`, { status: [order.status, status] });
}
