/**
 * The sample day against the real rules: the owner of a real salon can load it and take it away again, and nothing of
 * it stays behind. The demo build has no rules, so without this test a mistake would show only in a real salon.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { GeoPoint, collection, doc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';

const S = 'salon-muscat';
const OWNER = 'alice';
const holder = vi.hoisted(() => ({ db: null }));
vi.mock('../../src/lib/firebase.js', () => ({
  get db() { return holder.db; },
  auth: { currentUser: { uid: 'alice', isAnonymous: false } },
  demoMode: false, usingEmulators: true, projectId: 'demo-careandus-sample', getAppCheckToken: async () => null,
}));

let env;
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore();
const TABLES = ['staff', 'products', 'stock', 'clients', 'bookings', 'slots', 'extras', 'attendance', 'pay', 'payments', 'orders', 'chats', 'offers', 'requests'];
const sizes = async () => {
  const out = {};
  await env.withSecurityRulesDisabled(async (c) => {
    for (const k of TABLES) out[k] = (await getDocs(collection(c.firestore(), 'salons', S, k))).size;
    for (const k of ['passes', 'offers']) out[`public ${k}`] = (await getDocs(collection(c.firestore(), 'publicSalons', S, k))).size;
  });
  return out;
};

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-careandus-sample', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const signed = { createdAt: serverTimestamp(), createdBy: OWNER, updatedAt: serverTimestamp(), updatedBy: OWNER };
    const settings = { privateMode: true, idleWipeMin: 5, aiPreview: false, aiDailyCap: 20, growthCmPerMonth: 1.25, retentionDays: 365, tryAtHome: true, place: new GeoPoint(23.6, 58.5), placeRadiusM: 150 };
    const sections = { hair: true, nails: true, beard: true };
    await setDoc(doc(db, 'salons', S), { name: 'Salon', nameAr: 'صالون', languages: ['ar', 'en'], timezone: 'Asia/Muscat', schemaVersion: 1, sections, settings, whatsapp: null, ...signed });
    await setDoc(doc(db, 'publicSalons', S), { name: 'Salon', nameAr: 'صالون', tryAtHome: true, whatsapp: null, sections, updatedAt: serverTimestamp(), updatedBy: OWNER });
    for (const [uid, role] of [[OWNER, 'owner'], ['manny', 'manager']]) await setDoc(doc(db, 'salons', S, 'staff', uid), { uid, name: uid, email: `${uid}@example.com`, role, active: true, sections: ['hair', 'nails', 'beard'], ...signed });
  });
});

describe('sample day in a real salon', () => {
  it('the owner loads it, everything is linked, and deleting it leaves the salon empty again', async () => {
    holder.db = as(OWNER);
    const { loadSampleDay } = await import('../../src/services/salon/sample.js');
    const { deleteDemo } = await import('../../src/services/demo.js');
    const before = await sizes();
    await loadSampleDay(S, ['hair', 'nails', 'beard'], 'en');
    const full = await sizes();
    for (const k of ['products', 'stock', 'clients', 'bookings', 'slots', 'extras', 'attendance', 'pay', 'payments', 'orders', 'chats', 'offers', 'public passes']) expect(full[k], k).toBeGreaterThan(0);
    expect(full['public offers']).toBe(0); // a sample offer never reaches a real website
    expect(full['public passes']).toBe(full.bookings);
    // every booking points to a customer, a person of the team and products that exist
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const ids = async (k) => new Set((await getDocs(collection(db, 'salons', S, k))).docs.map((d) => d.id));
      const [clients, staff, products, stock] = await Promise.all(['clients', 'staff', 'products', 'stock'].map(ids));
      for (const d of (await getDocs(collection(db, 'salons', S, 'bookings'))).docs) {
        const b = d.data();
        expect(clients.has(b.clientId)).toBe(true);
        expect(staff.has(b.staffUid)).toBe(true);
        for (const i of [...b.items, ...(b.sold || []).map((x) => ({ id: x.id || x.productId }))]) expect(products.has(i.id)).toBe(true);
        for (const u of b.used || []) expect(stock.has(u.stockId)).toBe(true);
      }
    });
    await deleteDemo(S, true);
    expect(await sizes()).toEqual(before);
  }, 60000);

  it('a manager cannot load it', async () => {
    holder.db = as('manny');
    const { loadSampleDay } = await import('../../src/services/salon/sample.js');
    await assertFails(loadSampleDay(S, ['hair', 'nails', 'beard'], 'en'));
  }, 60000);
});

describe('"delete my data"', () => {
  it('nothing with the name or the number stays, finished visits stay for the accounts', async () => {
    holder.db = as(OWNER);
    const { loadSampleDay } = await import('../../src/services/salon/sample.js');
    const { forgetClient } = await import('../../src/services/salon/forget.js');
    await loadSampleDay(S, ['hair', 'nails', 'beard'], 'en');
    const rows = async (...path) => {
      let out;
      await env.withSecurityRulesDisabled(async (c) => { out = (await getDocs(collection(c.firestore(), ...path))).docs.map((d) => ({ id: d.id, ...d.data() })); });
      return out;
    };
    const bookings = await rows('salons', S, 'bookings');
    const chats = await rows('salons', S, 'chats');
    const clients = await rows('salons', S, 'clients');
    const who = clients.find((c) => c.phone && bookings.some((b) => b.clientId === c.id && b.status === 'finished') && chats.some((x) => x.clientId === c.id || x.handle === c.phone))
      || clients.find((c) => bookings.some((b) => b.clientId === c.id && b.status === 'finished'));
    const finished = bookings.filter((b) => b.clientId === who.id && b.status === 'finished');
    const money = finished.reduce((n, b) => n + b.totalBaisa, 0);
    await forgetClient(S, who);
    const all = [];
    for (const k of ['clients', 'bookings', 'orders', 'chats', 'requests', 'offerSends', 'consultations', 'slots']) all.push(...await rows('salons', S, k));
    all.push(...await rows('publicSalons', S, 'passes'));
    const text = JSON.stringify(all);
    expect(text).not.toContain(who.id);
    if (who.phone) expect(text).not.toContain(who.phone);
    expect(all.some((x) => [x.name, x.clientName, x.displayName].includes(who.displayName))).toBe(false);
    const after = (await rows('salons', S, 'bookings')).filter((b) => finished.some((f) => f.id === b.id));
    expect(after).toHaveLength(finished.length);
    expect(after.reduce((n, b) => n + b.totalBaisa, 0)).toBe(money);
  });
  it('nobody can use this to change who a finished visit belongs to', async () => {
    holder.db = as(OWNER);
    const { loadSampleDay } = await import('../../src/services/salon/sample.js');
    await loadSampleDay(S, ['hair', 'nails', 'beard'], 'en');
    let b;
    await env.withSecurityRulesDisabled(async (c) => { b = (await getDocs(collection(c.firestore(), 'salons', S, 'bookings'))).docs.find((d) => d.data().status === 'finished'); });
    const mine = doc(as('manny'), 'salons', S, 'bookings', b.id);
    const stamp = { updatedAt: serverTimestamp(), updatedBy: 'manny' };
    await assertFails(setDoc(mine, { clientName: 'Somebody else', ...stamp }, { merge: true }));
    await assertFails(setDoc(mine, { clientId: null, clientName: '—', clientPhone: null, staffUid: 'manny', ...stamp }, { merge: true }));
  });
});

