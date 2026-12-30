/**
 * The message server (meta-worker) against the real database: what it writes must be what the app reads, and the team
 * must be able to go on with it under the rules. Meta itself is played by a small stand-in; nothing leaves this machine.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';
import { handle, signature } from '../../meta-worker/src/index.js';

const S = 'salon-muscat';
const PROJECT = 'demo-careandus-meta';
const SITE = 'https://salon.example';
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const PHONE = '96890001234';
const ENV = { FIREBASE_PROJECT_ID: PROJECT, SALON_ID: S, ALLOWED_ORIGINS: SITE, META_TOKEN: 'key', META_APP_SECRET: 'secret', META_VERIFY_TOKEN: 'v', WA_PHONE_ID: '111', WA_ACCOUNT_ID: '333', FB_PAGE_ID: '222', WA_OFFER_LANG: 'en' };
const JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;

let env;
let meta; // the stand-in: what was sent, and what it should answer
const cards = new Map();
const worker = { ...ENV, CARDS: { get: async (k) => cards.get(k) ?? null, put: async (k, v) => { cards.set(k, v); } } };

async function fakeFetch(url, o = {}) {
  if (String(url).startsWith(`http://${HOST}`)) return fetch(url, o);
  const path = String(url).replace('https://graph.facebook.com/v27.0/', '');
  const body = o.body ? JSON.parse(o.body) : null;
  meta.calls.push({ path, method: o.method, body });
  const refuse = meta.refuse?.(path, body);
  if (refuse) return Response.json({ error: { code: refuse, message: `error ${refuse}` } }, { status: 400 });
  if (path.startsWith('222?')) return Response.json({ name: 'Salon', access_token: 'page-key', instagram_business_account: meta.instagram ? { id: '444', username: 'salon' } : undefined });
  if (path.endsWith('?fields=name,username')) return Response.json({ name: 'Huda', username: 'huda.om' });
  if (path.endsWith('/media')) return Response.json({ id: 'box1' });
  if (path.startsWith('box1')) return Response.json({ status_code: 'FINISHED' });
  if (path === '111/messages') return Response.json({ messages: [{ id: `wamid.${meta.calls.length}/x==` }] });
  if (path === '222/messages') return Response.json({ message_id: `mid.${meta.calls.length}` });
  return Response.json({ success: true, id: '1' });
}
const deps = { fetch: fakeFetch, firestoreBase: `http://${HOST}/v1`, serviceToken: async () => 'owner', wait: async () => {}, verify: async (token) => ({ sub: token, firebase: { sign_in_provider: 'google.com' } }) };
const app = async (path, uid, body) => {
  const r = await handle(new Request(`https://w.example${path}`, { method: 'POST', headers: { Origin: SITE, Authorization: `Bearer ${uid}` }, body: JSON.stringify({ salonId: S, ...body }) }), worker, deps);
  return { status: r.status, ...(await r.json()) };
};
const hook = async (body) => {
  const raw = JSON.stringify(body);
  return (await handle(new Request('https://w.example/webhook', { method: 'POST', body: raw, headers: { 'X-Hub-Signature-256': await signature(new TextEncoder().encode(raw), 'secret') } }), worker, deps)).status;
};
const seconds = (minutesAgo = 0) => String(Math.floor(Date.now() / 1000) - minutesAgo * 60);
const wa = (value) => ({ object: 'whatsapp_business_account', entry: [{ id: '333', changes: [{ field: 'messages', value: { metadata: { phone_number_id: '111' }, contacts: [{ profile: { name: 'Muna on WhatsApp' }, wa_id: PHONE }], ...value } }] }] });
const says = (text, id, extra = {}) => wa({ messages: [{ from: PHONE, id, timestamp: seconds(), type: 'text', text: { body: text }, ...extra }] });

const admin = async (work) => {
  let out;
  await env.withSecurityRulesDisabled(async (c) => { out = await work(c.firestore()); });
  return out;
};
const at = (db, ...path) => doc(db, 'salons', S, ...path);
const one = (...path) => admin(async (db) => (await getDoc(at(db, ...path))).data());
const all = (...path) => admin(async (db) => (await getDocs(collection(db, 'salons', S, ...path))).docs.map((d) => ({ id: d.id, ...d.data() })));
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  meta = { calls: [], instagram: true };
  cards.clear();
  await env.clearFirestore();
  await admin(async (db) => {
    const signed = { createdAt: serverTimestamp(), createdBy: 'alice', updatedAt: serverTimestamp(), updatedBy: 'alice' };
    await setDoc(doc(db, 'salons', S), { name: 'Salon', nameAr: 'صالون', ...signed });
    for (const [uid, role, active] of [['alice', 'owner', true], ['manny', 'manager', true], ['sara', 'stylist', true], ['gone', 'manager', false]]) await setDoc(at(db, 'staff', uid), { uid, name: uid, role, active, ...signed });
    await setDoc(at(db, 'clients', 'muna'), { displayName: 'Muna', phone: `+${PHONE}`, visits: 0, demo: false, offersOk: true, ...signed });
    await setDoc(at(db, 'offers', 'gel'), { title: 'Gel week', titleAr: 'أسبوع الجل', text: '', textAr: '', section: 'nails', discountPct: 20, from: '2020-01-01', to: '2099-12-31', active: true, ...signed });
  });
});

describe('messages come in', () => {
  it('a WhatsApp message lands in the inbox, linked to the customer, and only once', async () => {
    const m = says('Is Thursday free?', 'wamid.1');
    expect(await hook(m)).toBe(200);
    expect(await hook(m)).toBe(200); // Meta often sends the same one twice
    const chat = await one('chats', `wa_${PHONE}`);
    expect(chat).toMatchObject({ channel: 'whatsapp', clientId: 'muna', name: 'Muna', handle: `+${PHONE}`, lastText: 'Is Thursday free?', lastFrom: 'customer', unread: 1 });
    expect(chat.windowUntil.toMillis() - chat.lastAt.toMillis()).toBe(24 * 3600 * 1000);
    expect(await all('chats', `wa_${PHONE}`, 'messages')).toHaveLength(1);
    await hook(says('Hello?', 'wamid.2'));
    expect((await one('chats', `wa_${PHONE}`)).unread).toBe(2);
  });
  it('the team can open, take and answer this conversation under the rules', async () => {
    await hook(says('Hi', 'wamid.1'));
    const mine = at(as('sara'), 'chats', `wa_${PHONE}`);
    await assertSucceeds(setDoc(mine, { unread: 0, takenBy: 'sara', updatedAt: serverTimestamp(), updatedBy: 'sara' }, { merge: true }));
    await assertFails(setDoc(mine, { windowUntil: null, updatedAt: serverTimestamp(), updatedBy: 'sara' }, { merge: true }));
  });
  it('Instagram gets the name from Meta', async () => {
    expect(await hook({ object: 'instagram', entry: [{ id: '444', messaging: [{ sender: { id: '77' }, recipient: { id: '444' }, timestamp: Date.now(), message: { mid: 'ig1', text: 'price?' } }] }] })).toBe(200);
    expect(await one('chats', 'ig_77')).toMatchObject({ channel: 'instagram', name: 'Huda', handle: '@huda.om', clientId: null, unread: 1 });
  });
  it('"stop" ends the offers for this customer at once', async () => {
    await hook(says('إيقاف', 'wamid.9'));
    expect((await one('clients', 'muna')).offersOk).toBe(false);
  });
});

describe('answers go out', () => {
  it('inside the 24 hours, by the team, and the inbox shows who wrote it', async () => {
    await hook(says('Hi', 'wamid.1'));
    expect(await app('/send', 'sara', { chatId: `wa_${PHONE}`, text: 'Welcome' })).toMatchObject({ status: 200, ok: true });
    expect(meta.calls.at(-1)).toMatchObject({ path: '111/messages', body: { to: PHONE, type: 'text', text: { body: 'Welcome' } } });
    const list = await all('chats', `wa_${PHONE}`, 'messages');
    const mine = list.find((x) => x.from === 'salon');
    expect(mine).toMatchObject({ text: 'Welcome', status: 'sent', by: 'sara' });
    expect(await one('chats', `wa_${PHONE}`)).toMatchObject({ unread: 0, lastFrom: 'salon', updatedBy: 'sara' });
    // delivered, read, and never backwards
    const mid = 'wamid.' + mine.id.replace('m_wamid.', '').replace('_x', '/x==');
    const state = (s) => hook(wa({ statuses: [{ id: mid, recipient_id: PHONE, status: s, timestamp: seconds() }] }));
    await state('read');
    await state('delivered');
    expect((await one('chats', `wa_${PHONE}`, 'messages', mine.id)).status).toBe('read');
  });
  it('not after 24 hours, not without a conversation, not by strangers', async () => {
    await hook(says('Hi', 'wamid.1', { timestamp: seconds(25 * 60) }));
    expect(await app('/send', 'sara', { chatId: `wa_${PHONE}`, text: 'late' })).toMatchObject({ status: 409, error: 'closed' });
    expect(await app('/send', 'sara', { chatId: 'wa_1234567', text: 'x' })).toMatchObject({ status: 404 });
    expect(await app('/send', 'nobody', { chatId: `wa_${PHONE}`, text: 'x' })).toMatchObject({ status: 403 });
    expect(await app('/send', 'gone', { chatId: `wa_${PHONE}`, text: 'x' })).toMatchObject({ status: 403 });
    expect(await app('/send', 'sara', { salonId: 'other', chatId: `wa_${PHONE}`, text: 'x' })).toMatchObject({ status: 403, error: 'other-salon' });
    expect(meta.calls.filter((c) => c.path.endsWith('/messages'))).toHaveLength(0);
  });
});

describe('offers', () => {
  const more = (n, over = {}) => admin(async (db) => {
    for (let i = 0; i < n; i++) await setDoc(at(db, 'clients', `c${i}`), { displayName: `C${i}`, phone: `+9689100${String(i).padStart(4, '0')}`, offersOk: true, demo: false, visits: 0, ...over });
  });
  const messages = () => meta.calls.filter((c) => c.path === '111/messages');

  it('go once to everybody who said yes, in portions, and to nobody else', async () => {
    await more(19);
    await admin(async (db) => {
      await setDoc(at(db, 'clients', 'no'), { displayName: 'No', phone: '+96892000000', offersOk: false });
      await setDoc(at(db, 'clients', 'sample'), { displayName: 'Sample', phone: '+96892000001', offersOk: true, demo: true });
      await setDoc(at(db, 'clients', 'nonumber'), { displayName: 'X', phone: null, offersOk: true });
    });
    expect(await app('/offer', 'manny', { offerId: 'gel' })).toMatchObject({ sent: 15, failed: 0, left: 5 });
    expect(meta.calls.length).toBeLessThan(40); // the free plan allows 50 outside requests
    expect(await app('/offer', 'manny', { offerId: 'gel' })).toMatchObject({ sent: 5, left: 0 });
    expect(await app('/offer', 'manny', { offerId: 'gel' })).toMatchObject({ sent: 0, left: 0 });
    const to = messages().map((c) => c.body.to);
    expect(to).toHaveLength(20);
    expect(new Set(to).size).toBe(20);
    expect(messages()[0].body.template).toMatchObject({ name: 'care_offer', language: { code: 'en' } });
    expect(messages()[0].body.template.components[0].parameters).toHaveLength(4);
    expect((await all('offerSends')).every((s) => s.status === 'sent' && s.by === 'manny')).toBe(true);
    expect(await one('chats', `wa_${PHONE}`)).toMatchObject({ clientId: 'muna', lastFrom: 'salon' });
  });
  it('two phones at the same moment send it once', async () => {
    await more(8);
    await Promise.all([app('/offer', 'alice', { offerId: 'gel' }), app('/offer', 'manny', { offerId: 'gel' })]);
    const to = messages().map((c) => c.body.to);
    expect(new Set(to).size).toBe(to.length);
    expect(to).toHaveLength(9);
  });
  it('a customer who wrote today gets a normal message', async () => {
    await hook(says('Hi', 'wamid.1'));
    await app('/offer', 'alice', { offerId: 'gel' });
    expect(messages()[0].body.type).toBe('text');
  });
  it('a missing template or payment stops everything, says why and forgets nobody', async () => {
    await more(8);
    meta.refuse = (path) => (path === '111/messages' ? 132001 : 0);
    expect(await app('/offer', 'alice', { offerId: 'gel' })).toMatchObject({ status: 502, error: 'template' });
    expect(messages()).toHaveLength(1);
    expect(await all('offerSends')).toHaveLength(0);
    meta.refuse = null;
    expect(await app('/offer', 'alice', { offerId: 'gel' })).toMatchObject({ sent: 9, left: 0 });
  });
  it('one number that fails does not stop the others and can be sent by hand', async () => {
    await more(3);
    meta.refuse = (path, body) => (body?.to === '96891000001' ? 131026 : 0);
    expect(await app('/offer', 'alice', { offerId: 'gel' })).toMatchObject({ sent: 3, failed: 1, left: 0 });
    expect((await one('offerSends', 'gel_c1')).status).toBe('failed');
    const mark = (id) => setDoc(at(as('sara'), 'offerSends', `gel_${id}`), { offerId: 'gel', clientId: id, channel: 'whatsapp', status: 'opened', at: serverTimestamp(), by: 'sara' });
    await assertSucceeds(mark('c1'));
    await assertFails(mark('c2'));
  });
  it('delivery refused later by Meta is seen on the offer too', async () => {
    await app('/offer', 'alice', { offerId: 'gel' });
    const m = (await all('chats', `wa_${PHONE}`, 'messages'))[0];
    await hook(wa({ statuses: [{ id: 'wamid.' + m.id.replace('m_wamid.', '').replace('_x', '/x=='), recipient_id: PHONE, status: 'failed', timestamp: seconds(), errors: [{ code: 131049, title: 'limit' }] }] }));
    expect(await one('chats', `wa_${PHONE}`, 'messages', m.id)).toMatchObject({ status: 'failed', error: '131049 limit' });
    expect((await one('offerSends', 'gel_muna')).status).toBe('failed');
  });
  it('only owner and managers, only offers that run', async () => {
    expect(await app('/offer', 'sara', { offerId: 'gel' })).toMatchObject({ status: 403 });
    expect(await app('/post', 'sara', { offerId: 'gel', card: JPG, text: 'x' })).toMatchObject({ status: 403 });
    await admin((db) => setDoc(at(db, 'offers', 'gel'), { to: '2020-01-02' }, { merge: true }));
    expect(await app('/offer', 'alice', { offerId: 'gel' })).toMatchObject({ status: 409, error: 'offer-over' });
  });
  it('one tap puts it on Facebook and Instagram, a second tap changes nothing', async () => {
    expect(await app('/post', 'alice', { offerId: 'gel', card: JPG, text: 'Gel week' })).toMatchObject({ facebook: 'ok', instagram: 'ok' });
    const photo = meta.calls.find((c) => c.path === '222/photos').body.url;
    const r = await handle(new Request(photo), worker, deps);
    expect([r.status, r.headers.get('Content-Type')]).toEqual([200, 'image/jpeg']);
    expect(meta.calls.find((c) => c.path === '444/media').body).toMatchObject({ image_url: photo, caption: 'Gel week' });
    const n = meta.calls.length;
    await app('/post', 'alice', { offerId: 'gel', card: JPG, text: 'Gel week' });
    expect(meta.calls.length).toBe(n);
    expect(await app('/post', 'alice', { offerId: 'gel', card: 'data:image/png;base64,AAAA', text: 'x' })).toMatchObject({ status: 400 });
  });
  it('Facebook goes out also when Instagram is not linked, and the reason is shown', async () => {
    meta.instagram = false;
    const r = await app('/post', 'alice', { offerId: 'gel', card: JPG, text: 'Gel week' });
    expect(r.facebook).toBe('ok');
    expect(r.instagram).toMatch(/not-linked/);
  });
});

it('the check in the settings switches the delivery on and names what is missing', async () => {
  expect(await app('/status', 'sara', {})).toMatchObject({ whatsapp: 'on', facebook: 'on', instagram: 'on' });
  expect(meta.calls.filter((c) => c.path.endsWith('subscribed_apps')).map((c) => c.path).sort()).toEqual(['222/subscribed_apps', '333/subscribed_apps']);
  meta.instagram = false;
  meta.refuse = (path) => (path.startsWith('111?') ? 190 : 0);
  expect(await app('/status', 'sara', {})).toMatchObject({ whatsapp: 'error 190', instagram: expect.stringContaining('not linked') });
});
