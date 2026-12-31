/**
 * Rules of the salon's day: bookings, the customer's page, stock, orders, attendance, extra time, salaries, offers, inbox.
 * Run with the emulator:  npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { GeoPoint, Timestamp, collection, deleteDoc, doc, getDoc, getDocs, increment, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

const S = 'salon-muscat';
const OWNER = 'alice';
const MANAGER = 'manny';
const STYLIST = 'sara';
const OTHER = 'nora'; // another stylist
const GUEST = 'olivia'; // real account, not of the team
const CODE = 'ABCD2345';
const CODE2 = 'WXYZ6789';
const HERE = new GeoPoint(23.6, 58.5);
const NEAR = new GeoPoint(23.6006, 58.5004); // about 80 m
const FAR = new GeoPoint(23.62, 58.5); // about 2.2 km
const PAST = Timestamp.fromDate(new Date('2026-01-01T08:00:00Z'));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dayOff = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));

let env;
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore();
const anon = (uid = 'anon-1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const nobody = () => env.unauthenticatedContext().firestore();
const at = (db, ...p) => doc(db, 'salons', S, ...p);
const passAt = (db, code) => doc(db, 'publicSalons', S, 'passes', code);
const now = serverTimestamp;
const created = (uid) => ({ createdAt: now(), createdBy: uid, updatedAt: now(), updatedBy: uid });
const touched = (uid) => ({ updatedAt: now(), updatedBy: uid });
const old = (uid) => ({ createdAt: PAST, createdBy: uid, updatedAt: PAST, updatedBy: uid });

const booking = (over = {}) => ({
  clientId: 'c1', clientName: 'Maryam', clientPhone: '+96891234567', lang: 'ar', section: 'nails', items: [], staffUid: STYLIST, staffName: 'Sara',
  dayKey: today(), time: '10:00', minutes: 60, status: 'booked', confirmed: false, source: 'phone', note: '', choice: '', stockId: null, visitId: null, offerId: null, ...over,
});
const pass = (over = {}) => ({ name: 'Maryam', section: 'nails', dayKey: today(), time: '10:00', status: 'booked', lang: 'ar', choice: '', staffName: 'Sara', ...over });
const stock = (over = {}) => ({ name: 'Classic red', nameAr: 'أحمر', section: 'nails', unit: 'ml', hex: '#aa1122', qty: 100, perVisit: 4, lowAt: 20, fullAt: 150, active: true, ...over });
const order = (over = {}) => ({ clientId: 'c1', clientName: 'Maryam', clientPhone: null, productId: 'p1', name: 'Oil', nameAr: 'زيت', qty: 1, priceBaisa: 4500, status: 'new', source: 'whatsapp', dayKey: today(), ...over });
const clock = (uid, over = {}) => ({ uid, name: uid, dayKey: today(), inAt: now(), inPlace: NEAR, outAt: null, outPlace: null, fixedBy: null, ...created(uid), ...over });
const offer = (over = {}) => ({ title: 'Winter', titleAr: 'الشتاء', text: '', textAr: '', section: 'nails', discountPct: 20, from: today(), to: dayOff(5), active: true, ...over });
const chat = (over = {}) => ({ channel: 'whatsapp', clientId: null, name: 'Maryam', handle: '+96891234567', lastText: 'Hi', lastFrom: 'salon', lastAt: now(), unread: 0, ...over });

const seed = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-careandus-day', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    const settings = { privateMode: true, idleWipeMin: 5, aiPreview: false, aiDailyCap: 20, growthCmPerMonth: 1.25, retentionDays: 365, tryAtHome: true, place: HERE, placeRadiusM: 150 };
    await setDoc(doc(db, 'salons', S), { name: 'Salon', nameAr: 'صالون', languages: ['ar', 'en'], timezone: 'Asia/Muscat', schemaVersion: 1, sections: { hair: true, nails: true, beard: true }, settings, whatsapp: null, ...old(OWNER) });
    await setDoc(doc(db, 'publicSalons', S), { name: 'Salon', nameAr: 'صالون', tryAtHome: true, whatsapp: null, sections: { hair: true, nails: true, beard: true }, updatedAt: PAST, updatedBy: OWNER });
    for (const [uid, role] of [[OWNER, 'owner'], [MANAGER, 'manager'], [STYLIST, 'stylist'], [OTHER, 'stylist']]) {
      await setDoc(at(db, 'staff', uid), { uid, name: uid, email: `${uid}@example.com`, role, active: true, sections: ['hair', 'nails', 'beard'], ...old(OWNER) });
    }
    await setDoc(at(db, 'clients', 'c1'), { displayName: 'Maryam', phone: '+96891234567', visits: 1, offersOk: true, ...old(STYLIST) });
    await setDoc(at(db, 'clients', 'c2'), { displayName: 'Huda', phone: '+96891234568', visits: 0, ...old(STYLIST) });
    await setDoc(at(db, 'products', 'p1'), { name: 'Oil', nameAr: 'زيت', category: 'retail', section: null, priceOmr: 4.5, active: true, onShelf: 6, ...old(OWNER) });
    await setDoc(at(db, 'stock', 'i1'), { ...stock(), ...old(OWNER) });
  });
});

/** A finished visit of one hour with its page, stored without the rules. */
const finished = (code = CODE, over = {}, answer = {}) => seed(async (db) => {
  const end = Date.now() - 5 * 60000;
  const t = { arrivedAt: Timestamp.fromMillis(end - 65 * 60000), startedAt: Timestamp.fromMillis(end - 60 * 60000), finishedAt: Timestamp.fromMillis(end) };
  await setDoc(at(db, 'bookings', code), { ...booking({ status: 'finished', totalBaisa: 12000, paidBy: 'cash', ...t, ...over }), ...old(STYLIST) });
  await setDoc(passAt(db, code), { ...pass({ status: 'finished', ...t, ...answer }), createdAt: PAST, updatedAt: PAST });
});

describe('bookings, half hours and the customer page', () => {
  const book = (db, uid, code, over = {}) => {
    const b = writeBatch(db);
    b.set(at(db, 'bookings', code), { ...booking(over), ...created(uid) });
    b.set(passAt(db, code), { ...pass(), createdAt: now(), updatedAt: now() });
    b.set(at(db, 'slots', `${STYLIST}_${today()}_1000`), { bookingId: code, at: now(), by: uid });
    return b.commit();
  };
  it('any team member books; the same half hour of the same person cannot be booked twice', async () => {
    await assertSucceeds(book(as(STYLIST), STYLIST, CODE));
    await assertFails(book(as(MANAGER), MANAGER, CODE2));
  });
  it('strangers do not book, read or list', async () => {
    await assertFails(book(as(GUEST), GUEST, CODE));
    await assertFails(getDocs(collection(as(GUEST), 'salons', S, 'bookings')));
    await assertFails(getDoc(at(nobody(), 'bookings', CODE)));
  });
  it('refuses a wrong code, phone, day, person or unknown field', async () => {
    const db = as(STYLIST);
    const put = (code, over) => setDoc(at(db, 'bookings', code), { ...booking(over), ...created(STYLIST) });
    await assertFails(put('abc', {}));
    await assertFails(put('ABCD0145', {}));
    await assertFails(put(CODE, { clientPhone: '91234567' }));
    await assertFails(put(CODE, { dayKey: 'tomorrow' }));
    await assertFails(put(CODE, { staffUid: '' }));
    await assertFails(put(CODE, { price: 5 }));
    await assertSucceeds(put(CODE, {}));
  });
  it('arrival, start and finish are the server clock, never typed', async () => {
    await book(as(STYLIST), STYLIST, CODE);
    const db = as(STYLIST);
    await assertFails(updateDoc(at(db, 'bookings', CODE), { status: 'arrived', arrivedAt: PAST, ...touched(STYLIST) }));
    await assertSucceeds(updateDoc(at(db, 'bookings', CODE), { status: 'arrived', arrivedAt: now(), ...touched(STYLIST) }));
    await assertFails(updateDoc(passAt(db, CODE), { arrivedAt: PAST, updatedAt: now() }));
    await assertSucceeds(updateDoc(passAt(db, CODE), { status: 'arrived', arrivedAt: now(), updatedAt: now() }));
  });
  it('"Finish visit" is one batch and works once: stock, shelf, history and money never count twice', async () => {
    await book(as(STYLIST), STYLIST, CODE);
    const finish = () => {
      const db = as(STYLIST);
      const b = writeBatch(db);
      b.set(at(db, 'bookings', CODE), { status: 'finished', confirmed: true, items: [{ id: 'p2', name: 'Gel', priceBaisa: 12000, qty: 1 }], used: [{ stockId: 'i1', qty: 4 }], sold: [{ productId: 'p1', qty: 1, priceBaisa: 4500 }], totalBaisa: 16500, paidBy: 'card', work: 'Gel', arrivedAt: now(), startedAt: now(), finishedAt: now(), finishedBy: STYLIST, ...touched(STYLIST) }, { merge: true });
      b.set(passAt(db, CODE), { status: 'finished', work: 'Gel', totalBaisa: 16500, arrivedAt: now(), startedAt: now(), finishedAt: now(), updatedAt: now() }, { merge: true });
      b.update(at(db, 'stock', 'i1'), { qty: increment(-4), ...touched(STYLIST) });
      b.set(at(db, 'stockMoves', `m${Math.random().toString(36).slice(2)}`), { stockId: 'i1', delta: -4, reason: 'visit', bookingId: CODE, at: now(), by: STYLIST });
      b.update(at(db, 'products', 'p1'), { onShelf: increment(-1), ...touched(STYLIST) });
      b.set(at(db, 'clients', 'c1'), { lastVisitAt: now(), visits: increment(1), ...touched(STYLIST) }, { merge: true });
      return b.commit();
    };
    await assertSucceeds(finish());
    await assertFails(finish());
    await seed(async (db) => {
      const qty = (await getDoc(at(db, 'stock', 'i1'))).data().qty;
      const shelf = (await getDoc(at(db, 'products', 'p1'))).data().onShelf;
      if (qty !== 96 || shelf !== 5) throw new Error(`counted twice: ${qty} ${shelf}`);
    });
    await assertFails(updateDoc(at(as(STYLIST), 'bookings', CODE), { totalBaisa: 1, ...touched(STYLIST) }));
    await assertSucceeds(updateDoc(at(as(MANAGER), 'bookings', CODE), { totalBaisa: 15000, ...touched(MANAGER) }));
    await assertFails(updateDoc(at(as(MANAGER), 'bookings', CODE), { staffUid: MANAGER, ...touched(MANAGER) }));
  });
  it('a time can be freed again by the team only', async () => {
    await book(as(STYLIST), STYLIST, CODE);
    const slot = `${STYLIST}_${today()}_1000`;
    await assertFails(deleteDoc(at(as(GUEST), 'slots', slot)));
    await assertSucceeds(deleteDoc(at(as(OTHER), 'slots', slot)));
    await assertFails(setDoc(at(as(OTHER), 'slots', slot), { bookingId: 'ZZZZ2222', at: now(), by: OTHER }));
  });
  it('sample rows with invented moments are the owner’s only', async () => {
    const row = (uid) => ({ ...booking({ demo: true, status: 'finished', finishedAt: PAST, startedAt: PAST }), ...created(uid) });
    await assertFails(setDoc(at(as(STYLIST), 'bookings', CODE), row(STYLIST)));
    await assertSucceeds(setDoc(at(as(OWNER), 'bookings', CODE), row(OWNER)));
  });
});

describe('the customer page (barcode)', () => {
  const ask = (db, uid, code = CODE, over = {}, reqOver = {}) => {
    const b = writeBatch(db);
    b.set(at(db, 'requests', code), { section: 'nails', params: {}, customerName: 'Maryam', customerPhone: '+96891234567', note: '', preferredDate: `${today()} 10:00`, status: 'new', lang: 'ar', createdAt: now(), createdBy: uid, ...reqOver });
    b.set(passAt(db, code), { name: 'Maryam', section: 'nails', dayKey: today(), time: '10:00', status: 'requested', lang: 'ar', choice: '', createdAt: now(), updatedAt: now(), ...over });
    return b.commit();
  };
  it('the website stores the request and its page together', async () => {
    await assertSucceeds(ask(nobody(), 'public'));
    await assertSucceeds(ask(anon(), 'anon-1', CODE2));
  });
  it('a page without a request, or with a visit already in it, is refused', async () => {
    await assertFails(setDoc(passAt(nobody(), CODE), { ...pass({ status: 'requested' }), createdAt: now(), updatedAt: now() }));
    await assertFails(ask(nobody(), 'public', CODE, { status: 'finished' }));
    await assertFails(ask(nobody(), 'public', CODE, { finishedAt: now() }));
    await assertFails(ask(nobody(), 'public', CODE, { totalBaisa: 1 }));
    await assertFails(ask(nobody(), 'public', CODE, { answer: 'yes' }));
  });
  it('opens with the exact code only: nobody can list the pages', async () => {
    await finished();
    await assertSucceeds(getDoc(passAt(nobody(), CODE)));
    await assertFails(getDocs(collection(nobody(), 'publicSalons', S, 'passes')));
    await assertFails(getDocs(collection(as(GUEST), 'publicSalons', S, 'passes')));
    await assertSucceeds(getDocs(query(collection(as(STYLIST), 'publicSalons', S, 'passes'), where('dayKey', '==', today()))));
  });
  it('the customer answers once, only after the visit', async () => {
    await finished();
    const yes = { answer: 'yes', answerAt: now(), answerBy: 'public', rating: 5, comment: '', updatedAt: now() };
    await assertFails(updateDoc(passAt(nobody(), CODE), { ...yes, work: 'more' }));
    await assertFails(updateDoc(passAt(nobody(), CODE), { ...yes, rating: 9 }));
    await assertSucceeds(updateDoc(passAt(nobody(), CODE), yes));
    await assertFails(updateDoc(passAt(nobody(), CODE), { ...yes, answer: 'no' }));
    await finished(CODE2, { status: 'working' });
    await seed((db) => updateDoc(passAt(db, CODE2), { status: 'working' }));
    await assertFails(updateDoc(passAt(nobody(), CODE2), yes));
  });
  it('nobody of the team answers for the customer', async () => {
    await finished();
    for (const uid of [STYLIST, MANAGER, OWNER]) await assertFails(updateDoc(passAt(as(uid), CODE), { answer: 'yes', answerAt: now(), answerBy: uid, updatedAt: now() }));
  });
});

describe('stock, products and orders', () => {
  it('the team changes the quantity, managers the rest', async () => {
    const db = as(STYLIST);
    await assertSucceeds(updateDoc(at(db, 'stock', 'i1'), { qty: increment(-4), ...touched(STYLIST) }));
    await assertFails(updateDoc(at(db, 'stock', 'i1'), { lowAt: 0, ...touched(STYLIST) }));
    await assertFails(setDoc(at(db, 'stock', 'i2'), { ...stock(), ...created(STYLIST) }));
    await assertSucceeds(setDoc(at(as(MANAGER), 'stock', 'i2'), { ...stock(), ...created(MANAGER) }));
    await assertFails(setDoc(at(as(MANAGER), 'stock', 'i3'), { ...stock({ qty: -1 }), ...created(MANAGER) }));
    await assertFails(setDoc(at(as(MANAGER), 'stock', 'i3'), { ...stock({ unit: 'box' }), ...created(MANAGER) }));
    await assertFails(getDocs(collection(as(GUEST), 'salons', S, 'stock')));
  });
  it('stock lines are written once and never changed', async () => {
    const m = { stockId: 'i1', delta: 50, reason: 'added', bookingId: null, at: now(), by: STYLIST };
    await assertSucceeds(setDoc(at(as(STYLIST), 'stockMoves', 'm1'), m));
    await assertFails(updateDoc(at(as(OWNER), 'stockMoves', 'm1'), { delta: 5 }));
    await assertFails(deleteDoc(at(as(OWNER), 'stockMoves', 'm1')));
    await assertFails(setDoc(at(as(STYLIST), 'stockMoves', 'm2'), { ...m, by: OWNER }));
  });
  it('sold pieces leave the shelf, prices stay with managers', async () => {
    const db = as(STYLIST);
    await assertSucceeds(updateDoc(at(db, 'products', 'p1'), { onShelf: increment(-1), ...touched(STYLIST) }));
    await assertFails(updateDoc(at(db, 'products', 'p1'), { priceOmr: 1, ...touched(STYLIST) }));
    await assertSucceeds(updateDoc(at(as(MANAGER), 'products', 'p1'), { onShelf: 20, priceOmr: 5, ...touched(MANAGER) }));
  });
  it('an order is paid once', async () => {
    const db = as(STYLIST);
    await assertSucceeds(setDoc(at(db, 'orders', 'o1'), { ...order(), ...created(STYLIST) }));
    await assertSucceeds(updateDoc(at(db, 'orders', 'o1'), { status: 'ready', ...touched(STYLIST) }));
    await assertSucceeds(updateDoc(at(db, 'orders', 'o1'), { status: 'done', paidBy: 'cash', ...touched(STYLIST) }));
    await assertFails(updateDoc(at(as(MANAGER), 'orders', 'o1'), { status: 'done', paidBy: 'cash', ...touched(MANAGER) }));
    await assertFails(setDoc(at(db, 'orders', 'o2'), { ...order({ qty: 0 }), ...created(STYLIST) }));
    await assertFails(getDoc(at(as(GUEST), 'orders', 'o1')));
  });
});

describe('attendance', () => {
  const id = (uid, n = 1, day = today()) => `${uid}_${day}_${n}`;
  it('clocks in at the salon, now, for oneself', async () => {
    await assertSucceeds(setDoc(at(as(STYLIST), 'attendance', id(STYLIST)), clock(STYLIST)));
  });
  it('refuses far away, without a place, another time, another person or another day', async () => {
    const db = as(STYLIST);
    await assertFails(setDoc(at(db, 'attendance', id(STYLIST)), clock(STYLIST, { inPlace: FAR })));
    await assertFails(setDoc(at(db, 'attendance', id(STYLIST)), clock(STYLIST, { inPlace: null })));
    await assertFails(setDoc(at(db, 'attendance', id(STYLIST)), clock(STYLIST, { inAt: PAST })));
    await assertFails(setDoc(at(db, 'attendance', id(OTHER)), clock(OTHER, { createdBy: STYLIST, updatedBy: STYLIST })));
    await assertFails(setDoc(at(db, 'attendance', id(STYLIST, 1, dayOff(-1))), clock(STYLIST, { dayKey: dayOff(-1) })));
    await assertFails(setDoc(at(db, 'attendance', id(STYLIST, 4)), clock(STYLIST)));
  });
  it('refuses while the salon has no place yet', async () => {
    await seed((db) => updateDoc(doc(db, 'salons', S), { 'settings.place': null }));
    await assertFails(setDoc(at(as(STYLIST), 'attendance', id(STYLIST)), clock(STYLIST)));
  });
  it('clocks out once, at the salon, and never changes the start', async () => {
    const db = as(STYLIST);
    await setDoc(at(db, 'attendance', id(STYLIST)), clock(STYLIST));
    await assertFails(updateDoc(at(db, 'attendance', id(STYLIST)), { outAt: now(), outPlace: FAR, ...touched(STYLIST) }));
    await assertFails(updateDoc(at(db, 'attendance', id(STYLIST)), { inAt: now(), ...touched(STYLIST) }));
    await assertSucceeds(updateDoc(at(db, 'attendance', id(STYLIST)), { outAt: now(), outPlace: HERE, ...touched(STYLIST) }));
    await assertFails(updateDoc(at(db, 'attendance', id(STYLIST)), { outAt: now(), outPlace: HERE, ...touched(STYLIST) }));
  });
  it('a manager corrects with a reason; nobody else, and not their own', async () => {
    await setDoc(at(as(STYLIST), 'attendance', id(STYLIST)), clock(STYLIST));
    const fix = (uid, note = 'Forgot the phone') => ({ outAt: Timestamp.fromMillis(Date.now() + 1000), fixedBy: uid, fixNote: note, ...touched(uid) });
    await assertFails(updateDoc(at(as(STYLIST), 'attendance', id(STYLIST)), fix(STYLIST)));
    await assertFails(updateDoc(at(as(MANAGER), 'attendance', id(STYLIST)), fix(MANAGER, '')));
    await assertSucceeds(updateDoc(at(as(MANAGER), 'attendance', id(STYLIST)), fix(MANAGER)));
    await setDoc(at(as(MANAGER), 'attendance', id(MANAGER)), clock(MANAGER));
    await assertFails(updateDoc(at(as(MANAGER), 'attendance', id(MANAGER)), fix(MANAGER)));
    await assertSucceeds(updateDoc(at(as(OWNER), 'attendance', id(MANAGER)), fix(OWNER)));
  });
  it('the team sees only its own days, managers see all', async () => {
    await setDoc(at(as(STYLIST), 'attendance', id(STYLIST)), clock(STYLIST));
    await assertFails(getDoc(at(as(OTHER), 'attendance', id(STYLIST))));
    await assertFails(getDocs(collection(as(OTHER), 'salons', S, 'attendance')));
    await assertSucceeds(getDocs(query(collection(as(STYLIST), 'salons', S, 'attendance'), where('uid', '==', STYLIST))));
    await assertSucceeds(getDocs(collection(as(MANAGER), 'salons', S, 'attendance')));
  });
});

describe('extra time and salaries', () => {
  const extra = (uid, over = {}) => ({ uid: STYLIST, dayKey: today(), minutes: 45, status: 'approved', at: now(), by: uid, ...over });
  it('is approved only when the customer said yes', async () => {
    await finished();
    await assertFails(setDoc(at(as(OWNER), 'extras', CODE), extra(OWNER)));
    await assertSucceeds(setDoc(at(as(OWNER), 'extras', CODE), extra(OWNER, { status: 'refused' })));
    await seed((db) => updateDoc(passAt(db, CODE), { answer: 'no' }));
    await assertFails(setDoc(at(as(OWNER), 'extras', CODE), extra(OWNER)));
    await seed((db) => updateDoc(passAt(db, CODE), { answer: 'yes' }));
    await assertSucceeds(setDoc(at(as(OWNER), 'extras', CODE), extra(OWNER)));
  });
  it('never more minutes than the visit, never for another person, never by oneself', async () => {
    await finished(CODE, {}, { answer: 'yes' });
    await assertFails(setDoc(at(as(OWNER), 'extras', CODE), extra(OWNER, { minutes: 90 })));
    await assertFails(setDoc(at(as(OWNER), 'extras', CODE), extra(OWNER, { uid: OTHER })));
    await assertFails(setDoc(at(as(STYLIST), 'extras', CODE), extra(STYLIST)));
    await assertSucceeds(setDoc(at(as(MANAGER), 'extras', CODE), extra(MANAGER)));
    await finished(CODE2, { staffUid: MANAGER }, { answer: 'yes' });
    await assertFails(setDoc(at(as(MANAGER), 'extras', CODE2), extra(MANAGER, { uid: MANAGER })));
    await assertSucceeds(setDoc(at(as(OWNER), 'extras', CODE2), extra(OWNER, { uid: MANAGER })));
  });
  it('salaries open for the owner only', async () => {
    const pay = (uid) => ({ uid: STYLIST, baseBaisa: 200000, ratePct: 10, extraBaisaPerHour: 2000, updatedAt: now(), updatedBy: uid });
    await assertSucceeds(setDoc(at(as(OWNER), 'pay', STYLIST), pay(OWNER)));
    await assertFails(setDoc(at(as(MANAGER), 'pay', STYLIST), pay(MANAGER)));
    for (const uid of [MANAGER, STYLIST, GUEST]) await assertFails(getDoc(at(as(uid), 'pay', STYLIST)));
    await assertFails(setDoc(at(as(OWNER), 'pay', STYLIST), { ...pay(OWNER), ratePct: 120 }));
    const p = (uid) => ({ uid: STYLIST, month: today().slice(0, 7), kind: 'advance', amountBaisa: 20000, note: '', at: now(), by: uid });
    await assertSucceeds(setDoc(at(as(OWNER), 'payments', 'y1'), p(OWNER)));
    await assertFails(updateDoc(at(as(OWNER), 'payments', 'y1'), { amountBaisa: 1 }));
    await assertFails(setDoc(at(as(MANAGER), 'payments', 'y2'), p(MANAGER)));
    await assertFails(getDocs(collection(as(STYLIST), 'salons', S, 'payments')));
  });
});

describe('offers', () => {
  const send = (uid, clientId, over = {}) => ({ offerId: 'f1', clientId, channel: 'whatsapp', status: 'opened', at: now(), by: uid, ...over });
  it('managers write them, the website shows them to everybody', async () => {
    await assertFails(setDoc(at(as(STYLIST), 'offers', 'f1'), { ...offer(), ...created(STYLIST) }));
    await assertFails(setDoc(at(as(MANAGER), 'offers', 'f1'), { ...offer({ to: dayOff(-3) }), ...created(MANAGER) }));
    await assertSucceeds(setDoc(at(as(MANAGER), 'offers', 'f1'), { ...offer(), ...created(MANAGER) }));
    const { active: _a, ...shown } = offer();
    await assertSucceeds(setDoc(doc(as(MANAGER), 'publicSalons', S, 'offers', 'f1'), { ...shown, ...touched(MANAGER) }));
    await assertFails(setDoc(doc(as(GUEST), 'publicSalons', S, 'offers', 'f2'), { ...shown, ...touched(GUEST) }));
    await assertSucceeds(getDocs(collection(nobody(), 'publicSalons', S, 'offers')));
  });
  it('goes only to customers who said yes, once each', async () => {
    const db = as(STYLIST);
    await assertSucceeds(setDoc(at(db, 'offerSends', 'f1_c1'), send(STYLIST, 'c1')));
    await assertFails(setDoc(at(db, 'offerSends', 'f1_c1'), send(STYLIST, 'c1')));
    await assertFails(setDoc(at(db, 'offerSends', 'f1_c2'), send(STYLIST, 'c2')));
    await assertFails(setDoc(at(db, 'offerSends', 'f1_c9'), send(STYLIST, 'c1')));
  });
});

describe('inbox', () => {
  const msg = (uid, over = {}) => ({ from: 'salon', text: 'Hello', kind: 'text', status: 'opened', refId: null, at: now(), by: uid, ...over });
  it('the team reads and answers; strangers see nothing', async () => {
    const db = as(STYLIST);
    await assertSucceeds(setDoc(at(db, 'chats', 'wa_96891234567'), { ...chat(), ...created(STYLIST) }));
    await assertSucceeds(setDoc(at(db, 'chats', 'wa_96891234567', 'messages', 'm1'), msg(STYLIST)));
    await assertFails(getDocs(collection(as(GUEST), 'salons', S, 'chats')));
    await assertFails(getDocs(collection(nobody(), 'salons', S, 'chats', 'wa_96891234567', 'messages')));
  });
  it('nobody writes a customer’s message or a delivery state from a phone', async () => {
    const db = as(OWNER);
    await setDoc(at(db, 'chats', 'wa_96891234567'), { ...chat(), ...created(OWNER) });
    await assertFails(setDoc(at(db, 'chats', 'wa_96891234567', 'messages', 'm1'), msg(OWNER, { from: 'customer' })));
    await assertFails(setDoc(at(db, 'chats', 'wa_96891234567', 'messages', 'm2'), msg(OWNER, { status: 'read' })));
    await assertFails(updateDoc(at(db, 'chats', 'wa_96891234567'), { windowUntil: Timestamp.fromMillis(Date.now() + 864e5), ...touched(OWNER) }));
    await assertFails(updateDoc(at(db, 'chats', 'wa_96891234567'), { lastFrom: 'customer', ...touched(OWNER) }));
    await assertSucceeds(updateDoc(at(db, 'chats', 'wa_96891234567'), { unread: 0, takenBy: OWNER, ...touched(OWNER) }));
  });
});

describe('place, hours and days off', () => {
  it('the owner sets the place and the hours of the salon', async () => {
    const set = (uid, p) => updateDoc(doc(as(uid), 'salons', S), { ...p, ...touched(uid) });
    await assertSucceeds(set(OWNER, { 'settings.place': NEAR, 'settings.placeRadiusM': 200, 'settings.openFrom': '10:00', 'settings.openTo': '01:00' }));
    await assertFails(set(OWNER, { 'settings.placeRadiusM': 50000 }));
    await assertFails(set(OWNER, { 'settings.openFrom': '25:00' }));
    await assertFails(set(STYLIST, { 'settings.place': FAR }));
  });
  it('the owner sets working hours and days off of the team', async () => {
    const set = (uid, p) => updateDoc(at(as(uid), 'staff', STYLIST), { ...p, ...touched(uid) });
    await assertSucceeds(set(OWNER, { workFrom: '12:00', workTo: '20:00', offDays: [5], offDates: [dayOff(3)] }));
    await assertFails(set(OWNER, { offDays: [9] }));
    await assertFails(set(OWNER, { workFrom: 'noon' }));
    await assertFails(set(STYLIST, { offDays: [] }));
  });
});
