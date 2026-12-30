// Stock: colours and supplies, counted in visits. Every change leaves a line: how much, why, for which visit, by whom.
import { doc, increment, limit, orderBy, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase.js';
import { fire, created, updated, newId, uid } from '../base.js';
import { logAudit, diffFields } from '../audit.js';
import { FIELDS, pick } from '../schema.js';
import { round3 } from '../../salon/logic.js';
import { watchList } from './live.js';

export const watchStock = (salonId, cb) => watchList(['salons', salonId, 'stock'], [], cb, (a, b) => (a.name || a.nameAr).localeCompare(b.name || b.nameAr));
export const watchMoves = (salonId, cb, max = 40) => watchList(['salons', salonId, 'stockMoves'], [orderBy('at', 'desc'), limit(max)], cb);

const at = (salonId, id) => doc(db, 'salons', salonId, 'stock', id);
const move = (salonId, batch, m) => batch.set(doc(db, 'salons', salonId, 'stockMoves', newId('m')), { bookingId: null, ...m, at: serverTimestamp(), by: uid() });

/** Create or edit an item. Editing the quantity here is a count ("I looked, there are 12"). */
export function saveStock(salonId, item) {
  const old = item.id && item.createdAt ? item : null;
  const id = item.id || newId('i');
  const data = { ...pick(item, FIELDS.stock), qty: round3(item.qty), ...(old ? updated() : created()) };
  delete data.demo;
  const batch = writeBatch(db);
  batch.set(at(salonId, id), data, { merge: true });
  const delta = round3(item.qty - (item.before ?? 0));
  if (delta) move(salonId, batch, { stockId: id, delta, reason: old ? 'counted' : 'added' });
  fire(batch.commit(), 'stock');
  logAudit(salonId, old ? 'stock.update' : 'stock.create', `salons/${salonId}/stock/${id}`, diffFields(old ? { qty: item.before } : {}, { name: data.name || data.nameAr, qty: data.qty }));
  return id;
}

export function addStock(salonId, item, qty, reason = 'added') {
  const batch = writeBatch(db);
  batch.update(at(salonId, item.id), { qty: increment(qty), ...updated() });
  move(salonId, batch, { stockId: item.id, delta: qty, reason });
  fire(batch.commit(), 'stock');
  logAudit(salonId, `stock.${reason}`, `salons/${salonId}/stock/${item.id}`, { qty: [String(item.qty), String(round3(item.qty + qty))] });
}

export function hideStock(salonId, item) {
  fire(setDoc(at(salonId, item.id), { active: false, ...updated() }, { merge: true }), 'stock');
  logAudit(salonId, 'stock.hide', `salons/${salonId}/stock/${item.id}`, { active: ['true', 'false'] });
}

/** New items in one go: the CSV file of the old sheet, or the salon's own nail polishes (same id, so never twice). */
export function importStock(salonId, rows) {
  for (let i = 0; i < rows.length; i += 200) {
    const batch = writeBatch(db);
    for (const r of rows.slice(i, i + 200)) {
      const id = r.id || newId('i');
      batch.set(at(salonId, id), { ...pick(r, FIELDS.stock), active: true, ...created() });
      if (r.qty) move(salonId, batch, { stockId: id, delta: r.qty, reason: 'added' });
    }
    fire(batch.commit(), 'stockImport');
  }
  logAudit(salonId, 'stock.import', `salons/${salonId}/stock`, { rows: [null, String(rows.length)] });
}
