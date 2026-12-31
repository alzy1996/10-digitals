import { describe, expect, it } from 'vitest';
import { handle, offerWords, signature } from '../src/index.js';
import { chatIdOf, messageId, read } from '../src/inbound.js';
import { graph, parts } from '../src/graph.js';
import { decode, encode } from '../src/firestore.js';

const ENV = { SALON_ID: 's1', WA_PHONE_ID: '111', FB_PAGE_ID: '222', META_TOKEN: 'k', META_APP_SECRET: 'app-secret', META_VERIFY_TOKEN: 'long-word', FIREBASE_PROJECT_ID: 'p', ALLOWED_ORIGINS: 'https://salon.example' };
const wa = (value, field = 'messages') => ({ object: 'whatsapp_business_account', entry: [{ id: '9', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '111' }, ...value } }] }] });

describe('the address of the webhook', () => {
  const ask = (q) => handle(new Request(`https://w.example/webhook?${new URLSearchParams(q)}`), ENV);
  it('answers the challenge only with the right word', async () => {
    const ok = await ask({ 'hub.mode': 'subscribe', 'hub.verify_token': 'long-word', 'hub.challenge': '4711' });
    expect([ok.status, await ok.text()]).toEqual([200, '4711']);
    expect((await ask({ 'hub.mode': 'subscribe', 'hub.verify_token': 'long-wore', 'hub.challenge': '4711' })).status).toBe(403);
    expect((await ask({ 'hub.mode': 'subscribe', 'hub.challenge': '4711' })).status).toBe(403);
  });
  it('refuses everything that Meta did not sign', async () => {
    const body = JSON.stringify(wa({ messages: [] }));
    const post = (sig) => handle(new Request('https://w.example/webhook', { method: 'POST', body, headers: sig ? { 'X-Hub-Signature-256': sig } : {} }), ENV);
    expect((await post(await signature(new TextEncoder().encode(body), 'app-secret'))).status).toBe(200);
    expect((await post(await signature(new TextEncoder().encode(body), 'other'))).status).toBe(401);
    expect((await post(null)).status).toBe(401);
  });
  it('signs like the known example of HMAC-SHA256', async () => {
    expect(await signature(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'), 'key')).toBe('sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  });
});

describe('reading what Meta sends', () => {
  it('WhatsApp text, with the name and the number', () => {
    const [m] = read(wa({ contacts: [{ profile: { name: 'Muna' }, wa_id: '96890001234' }], messages: [{ from: '96890001234', id: 'wamid.A/b+c=', timestamp: '1767081600', type: 'text', text: { body: 'مرحبا' } }] }), ENV);
    expect(m).toMatchObject({ type: 'message', channel: 'whatsapp', person: '96890001234', handle: '+96890001234', name: 'Muna', from: 'customer', text: 'مرحبا', kind: 'text', at: 1767081600000 });
    expect(messageId(m.mid)).toBe('m_wamid.A_b-c');
  });
  it('a customer who hides the number still gets a conversation', () => {
    const [m] = read(wa({ contacts: [{ profile: { name: 'Muna' }, user_id: 'OM.123' }], messages: [{ from_user_id: 'OM.123', id: 'x', timestamp: '1', type: 'text', text: { body: 'hi' } }] }), ENV);
    expect(m).toMatchObject({ handle: 'OM.123', name: 'Muna' });
    expect(chatIdOf('whatsapp', m.person)).toBe('wa_OM_123');
  });
  it('pictures and places become a readable line, reactions are left out', () => {
    const base = { from: '96890001234', timestamp: '1' };
    const list = read(wa({ messages: [{ ...base, id: '1', type: 'image', image: { caption: 'this colour' } }, { ...base, id: '2', type: 'location', location: { latitude: 23.6, longitude: 58.5 } }, { ...base, id: '3', type: 'reaction', reaction: { emoji: 'x' } }, { ...base, id: '4', type: 'something-new' }] }), ENV);
    expect(list.map((x) => x.text)).toEqual(['صورة · Photo\nthis colour', 'موقع · Location\nhttps://maps.google.com/?q=23.6,58.5', expect.stringContaining('cannot be shown')]);
  });
  it('messages of another number of the same business stay out', () => {
    expect(read(wa({ metadata: { phone_number_id: '999' }, messages: [{ from: '1234567', id: '1', timestamp: '1', type: 'text', text: { body: 'x' } }] }), ENV)).toEqual([]);
  });
  it('answers from the phone of the salon and delivery states', () => {
    expect(read(wa({ message_echoes: [{ from: '968', to: '96890001234', id: 'e', timestamp: '2', type: 'text', text: { body: 'yes' } }] }, 'smb_message_echoes'), ENV)[0]).toMatchObject({ from: 'salon', person: '96890001234' });
    expect(read(wa({ statuses: [{ id: 'm', recipient_id: '96890001234', status: 'failed', timestamp: '3', errors: [{ code: 131049, title: 'Not delivered' }] }] }), ENV)[0]).toMatchObject({ type: 'state', state: 'failed', error: '131049 Not delivered' });
  });
  it('Instagram and Facebook', () => {
    const body = (object, x) => ({ object, entry: [{ id: '222', messaging: [{ sender: { id: '77' }, recipient: { id: '222' }, timestamp: 5, ...x }] }] });
    expect(read(body('instagram', { message: { mid: 'a', text: 'hi' } }), ENV)[0]).toMatchObject({ channel: 'instagram', person: '77', from: 'customer', text: 'hi', at: 5 });
    expect(read(body('page', { message: { mid: 'a', attachments: [{ type: 'image' }] } }), ENV)[0]).toMatchObject({ channel: 'facebook', kind: 'media' });
    expect(read(body('page', { sender: { id: '222' }, recipient: { id: '77' }, message: { mid: 'a', text: 'hello', is_echo: true } }), ENV)[0]).toMatchObject({ person: '77', from: 'salon' });
    expect(read(body('page', { read: { watermark: 1 } }), ENV)).toEqual([]);
    expect(read(body('instagram', { message: { mid: 'a', is_deleted: true } }), ENV)).toEqual([]);
  });
  it('nonsense does not break it', () => {
    for (const x of [{}, { object: 'user' }, { object: 'page', entry: [{}] }, wa({})]) expect(read(x, ENV)).toEqual([]);
  });
});

describe('sending', () => {
  it('cuts long Arabic answers for Instagram between words, nothing gets lost', () => {
    const text = 'مرحباً بكم في صالوننا '.repeat(60).trim();
    const list = parts(text, 1000);
    expect(list.length).toBeGreaterThan(1);
    for (const p of list) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(1000);
    expect(list.join(' ')).toBe(text);
    expect(parts('x'.repeat(2500), 1000).map((p) => p.length)).toEqual([1000, 1000, 500]);
  });
  it('numbers go to "to", hidden numbers to "recipient", and the key is never in the address', async () => {
    const seen = [];
    const api = graph(ENV, { fetch: async (url, o) => { seen.push({ url, ...JSON.parse(o.body), auth: o.headers.Authorization }); return Response.json({ messages: [{ id: 'w1' }] }); } });
    await api.whatsapp('+96890001234', { type: 'text', text: { body: 'a' } });
    await api.whatsapp('OM.123', { type: 'text', text: { body: 'a' } });
    expect(seen[0]).toMatchObject({ url: 'https://graph.facebook.com/v27.0/111/messages', to: '96890001234', auth: 'Bearer k' });
    expect(seen[1]).toMatchObject({ recipient: 'OM.123' });
    expect(seen[1].to).toBeUndefined();
  });
  it('says in one word why Meta refused', async () => {
    const api = (code, status = 400) => graph(ENV, { fetch: async () => Response.json({ error: { code, message: 'no' } }, { status }) }).number();
    await expect(api(190, 401)).rejects.toMatchObject({ code: 'token' });
    await expect(api(131047)).rejects.toMatchObject({ code: 'closed' });
    await expect(api(131042)).rejects.toMatchObject({ code: 'payment' });
    await expect(api(1, 500)).rejects.toMatchObject({ code: 'network' });
    await expect(api(777)).rejects.toMatchObject({ code: 'meta', message: 'no' });
  });
  it('the four places of the offer message: no line breaks, never empty', () => {
    const offer = { title: 'Gel week', titleAr: 'أسبوع الجل', text: 'All colours\nall week', textAr: '', discountPct: 20, to: '2026-12-31' };
    expect(offerWords(offer, { name: 'Care & Us' }, { displayName: 'Muna' }, 'en')).toEqual(['Muna', 'Care & Us', 'Gel week · 20% · All colours · all week', '31 December']);
    const ar = offerWords(offer, {}, { displayName: ' ' }, 'ar');
    expect(ar.every((w) => w && !/\n/.test(w))).toBe(true);
    expect(ar[2]).toContain('أسبوع الجل');
  });
});

describe('the door for the app', () => {
  const call = (path, o = {}) => handle(new Request(`https://w.example${path}`, { method: 'POST', body: '{"salonId":"s1"}', headers: { Origin: 'https://salon.example', Authorization: 'Bearer abc' }, ...o }), ENV, { verify: async () => { throw new Error('bad'); } });
  it('only from the salon site, only signed in, only known addresses', async () => {
    expect((await call('/send', { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call('/send')).status).toBe(401);
    expect((await call('/send', { headers: { Origin: 'https://salon.example' } })).status).toBe(401);
    expect((await call('/toString')).status).toBe(404);
    expect((await call('/send', { method: 'GET', body: undefined })).status).toBe(405);
    expect((await call('/send', { body: 'x' })).status).toBe(400);
    expect((await call('/send', { body: `{"a":"${'x'.repeat(40000)}"}` })).status).toBe(413);
  });
  it('lets the browser ask first', async () => {
    const r = await call('/post', { method: 'OPTIONS', body: undefined });
    expect([r.status, r.headers.get('Access-Control-Allow-Origin')]).toEqual([204, 'https://salon.example']);
  });
});

it('Firestore values survive the way there and back', () => {
  for (const v of ['a', '', 12, 1.5, true, false, null, new Date('2026-12-30T10:00:00.000Z')]) expect(decode(encode(v))).toEqual(v);
});
