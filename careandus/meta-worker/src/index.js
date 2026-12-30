// Care & Us message server (Cloudflare Workers Free + one KV namespace).
//
//   GET  /webhook    Meta checks the address once (verify token)
//   POST /webhook    Meta delivers messages (signed with the app secret)
//   GET  /card/ID    the picture of an offer, for one day, so that Instagram and Facebook can fetch it
//   POST /status     which channels work                       team
//   POST /send       a reply inside the 24 hours                team
//   POST /offer      an offer to the next customers on WhatsApp owner and managers
//   POST /post       an offer on Facebook and Instagram         owner and managers
//
// The keys of Meta and of the database live only in the secrets of this worker.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { firestore, serviceToken } from './firestore.js';
import { graph, GENERAL, MetaError, parts } from './graph.js';
import { chatIdOf, messageId, read, store } from './inbound.js';

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const PORTION = 15; // customers per call: the free plan allows 50 outside requests each time
const TOGETHER = 5;
const KINDS = ['text', 'offer', 'barcode', 'order'];
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const CARD = /^\/card\/([a-f0-9]{32})\.jpg$/;

class HttpError extends Error {
  constructor(status, code, detail) {
    super(code);
    Object.assign(this, { status, code, detail });
  }
}
const log = (event, fields = {}) => console.error(JSON.stringify({ event, ...fields })); // never texts, names, numbers or keys

let jwks = null;
async function verifyToken(token, env) {
  jwks ||= createRemoteJWKSet(new URL(JWKS_URL));
  const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`, audience: env.FIREBASE_PROJECT_ID, algorithms: ['RS256'] });
  return payload;
}

const bytes = (s) => new TextEncoder().encode(s);
/** Compares without telling by the time it takes how much was right. */
function same(a, b) {
  const x = bytes(a);
  const y = bytes(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) diff |= (x[i] ?? 0) ^ y[i];
  return diff === 0;
}
export async function signature(raw, secret) {
  const key = await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, raw));
  return `sha256=${[...mac].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** The day in Muscat, as the app writes it: 2026-12-30. */
const muscatDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const muscatDate = (key, lang) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));

async function readBody(request, max) {
  const raw = await request.arrayBuffer();
  if (raw.byteLength > max) throw new HttpError(413, 'too-big');
  return raw;
}
async function readJson(request, max) {
  try {
    const j = JSON.parse(new TextDecoder().decode(await readBody(request, max)));
    if (j && typeof j === 'object') return j;
  } catch (e) {
    if (e instanceof HttpError) throw e;
  }
  throw new HttpError(400, 'bad-request');
}

/* ---------- Meta calls us ---------- */

function verifyAddress(url, env) {
  const q = url.searchParams;
  const ok = env.META_VERIFY_TOKEN && q.get('hub.mode') === 'subscribe' && same(q.get('hub.verify_token') || '', env.META_VERIFY_TOKEN);
  return ok ? new Response(q.get('hub.challenge') || '', { headers: { 'Content-Type': 'text/plain' } }) : new Response('no', { status: 403 });
}

async function webhook(request, env, tools) {
  if (!env.META_APP_SECRET) throw new HttpError(500, 'config');
  const raw = await readBody(request, 1024 * 1024);
  if (!same(request.headers.get('X-Hub-Signature-256') || '', await signature(raw, env.META_APP_SECRET))) return new Response('no', { status: 401 });
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response('ok');
  }
  await store(read(body, env), { ...tools, salonId: env.SALON_ID }); // an error answers 500 and Meta sends it again
  return new Response('ok');
}

/* ---------- the app calls us ---------- */

async function member(request, env, { db, verify }, body, roles) {
  const token = /^Bearer\s+([A-Za-z0-9._-]{1,4096})$/.exec(request.headers.get('Authorization') || '')?.[1];
  if (!token) throw new HttpError(401, 'auth');
  let payload;
  try {
    payload = await verify(token, env);
  } catch {
    throw new HttpError(401, 'auth');
  }
  if (!ID.test(payload.sub || '') || payload.firebase?.sign_in_provider === 'anonymous') throw new HttpError(401, 'auth');
  if (!env.SALON_ID || body.salonId !== env.SALON_ID) throw new HttpError(403, 'other-salon');
  const me = await db.get(`salons/${env.SALON_ID}/staff/${payload.sub}`);
  if (!me?.active || !roles.includes(me.role)) throw new HttpError(403, 'not-allowed');
  return { ...me, uid: payload.sub };
}
const TEAM = ['owner', 'manager', 'stylist'];
const LEAD = ['owner', 'manager'];
const why = (e) => (e instanceof MetaError ? e.message : 'network').slice(0, 160);

async function status(env, { api }) {
  const check = async (ready, work) => {
    if (!ready) return 'off';
    try {
      return (await work()) || 'on';
    } catch (e) {
      return why(e);
    }
  };
  const [whatsapp, facebook, instagram] = await Promise.all([
    check(api.whatsappReady, async () => { await api.number(); await api.listenWhatsApp(); }),
    check(api.pageReady, async () => { await api.page(); await api.listenPage(); }),
    check(api.pageReady, async () => ((await api.page()).instagram ? 'on' : 'Instagram is not linked to the Facebook Page.')),
  ]);
  return { whatsapp, facebook, instagram };
}

async function send(env, { db, api, now }, me, body) {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!/^(wa|ig|fb)_[A-Za-z0-9_-]{1,80}$/.test(body.chatId || '') || !text || text.length > 2000 || !KINDS.includes(body.kind || 'text')) throw new HttpError(400, 'bad-request');
  if (body.refId != null && !ID.test(body.refId)) throw new HttpError(400, 'bad-request');
  const path = `salons/${env.SALON_ID}/chats/${body.chatId}`;
  const chat = await db.get(path);
  if (!chat || chat.demo) throw new HttpError(404, 'no-chat');
  if (!chat.windowUntil || chat.windowUntil <= now()) throw new HttpError(409, 'closed');

  let mid = '';
  if (chat.channel === 'whatsapp') {
    if (!api.whatsappReady) throw new HttpError(409, 'not-connected');
    mid = await api.whatsapp(chat.handle, { type: 'text', text: { body: text, preview_url: true } });
  } else {
    if (!api.pageReady) throw new HttpError(409, 'not-connected');
    for (const part of parts(text, chat.channel === 'instagram' ? 1000 : 2000)) mid = await api.direct(body.chatId.slice(3), part);
  }
  const at = now();
  await db.commit([
    db.set(`${path}/messages/${messageId(mid || crypto.randomUUID())}`, { from: 'salon', text, kind: body.kind || 'text', status: 'sent', refId: body.refId || null, at, by: me.uid }),
    db.set(path, { lastText: text.slice(0, 300), lastFrom: 'salon', lastAt: at, unread: 0, updatedAt: at, updatedBy: me.uid }),
  ]);
  return { ok: true };
}

/** Meta refuses line breaks and long gaps inside the open places of a template. */
const flat = (s) => String(s || '').replace(/\s*\n+\s*/g, ' · ').replace(/\s{2,}/g, ' ').trim();
const either = (o, key, lang) => (lang === 'ar' ? o[`${key}Ar`] || o[key] : o[key] || o[`${key}Ar`]) || '';

export function offerWords(offer, salon, client, lang) {
  const pct = offer.discountPct ? `${offer.discountPct}%` : '';
  const what = [either(offer, 'title', lang), either(offer, 'title', lang).includes(pct) ? '' : pct, either(offer, 'text', lang)].filter(Boolean).join(' · ');
  return [flat(client.displayName) || (lang === 'ar' ? 'عميلنا' : 'there'), flat(either(salon, 'name', lang)) || 'Care & Us', flat(what).slice(0, 700), muscatDate(offer.to, lang)];
}
const wholeText = ([name, salon, what, until], lang) => (lang === 'ar' ? `مرحباً ${name}، عرض جديد من ${salon}:\n${what}\nالعرض حتى ${until}.` : `Hello ${name}, a new offer from ${salon}:\n${what}\nValid until ${until}.`);

async function offer(env, { db, api, now }, me, body) {
  if (!ID.test(body.offerId || '')) throw new HttpError(400, 'bad-request');
  const root = `salons/${env.SALON_ID}`;
  const [o, salon] = await db.getAll([`${root}/offers/${body.offerId}`, root]);
  if (!o || o.active === false || o.to < muscatDay(now())) throw new HttpError(409, 'offer-over');
  if (!api.whatsappReady) return { sent: 0, failed: 0, left: 0, off: true };

  const [clients, sends] = await Promise.all([
    db.where(root, 'clients', 'offersOk', true, ['displayName', 'phone', 'lang', 'demo']),
    db.where(root, 'offerSends', 'offerId', body.offerId, ['clientId', 'status', 'at']),
  ]);
  const again = now().getTime() - 10 * 60 * 1000; // a failed one may be tried again later, not in the same round
  const got = new Set(sends.filter((s) => s.status !== 'failed' || s.at?.getTime() > again).map((s) => s.clientId));
  const queue = clients.filter((c) => !c.demo && /^\+\d{6,15}$/.test(c.phone || '') && !got.has(c.id));
  const batch = queue.slice(0, PORTION);
  if (!batch.length) return { sent: 0, failed: 0, left: 0 };

  // written down before it is sent: two phones pressing at once never send the same offer twice
  const failedBefore = new Set(sends.filter((s) => s.status === 'failed').map((s) => s.clientId));
  const sendPath = (c) => `${root}/offerSends/${body.offerId}_${c.id}`;
  const claim = (c, state) => ({ offerId: body.offerId, clientId: c.id, channel: 'whatsapp', status: state, at: now(), by: me.uid });
  const mine = await db.each(batch.map((c) => db.set(sendPath(c), claim(c, 'opened'), { fresh: !failedBefore.has(c.id) })));
  const todo = batch.filter((_, i) => mine[i]);
  const chats = await db.getAll(todo.map((c) => `${root}/chats/${chatIdOf('whatsapp', c.phone.slice(1))}`));

  const results = [];
  let general = null;
  const one = async (c, chat) => {
    const lang = ['ar', 'en'].includes(c.lang) ? c.lang : env.WA_OFFER_LANG === 'en' ? 'en' : 'ar';
    const words = offerWords(o, salon || {}, c, lang);
    const text = wholeText(words, lang);
    const open = chat?.windowUntil > now(); // the customer wrote today: a normal message is allowed
    try {
      const mid = await api.whatsapp(c.phone, open ? { type: 'text', text: { body: text } } : { type: 'template', template: { name: env.WA_OFFER_TEMPLATE || 'care_offer', language: { code: lang }, components: [{ type: 'body', parameters: words.map((w) => ({ type: 'text', text: w })) }] } });
      results.push({ c, chat, text, mid });
    } catch (e) {
      if (GENERAL.has(e.code)) general ||= e;
      results.push({ c, error: e });
    }
  };
  // the first one alone: when the key, the payment or the template is wrong, nobody else is tried
  if (todo.length) await one(todo[0], chats[0]);
  for (let i = 1; i < todo.length && !general; i += TOGETHER) await Promise.all(todo.slice(i, i + TOGETHER).map((c, k) => one(c, chats[i + k])));

  const at = now();
  const writes = [];
  for (const r of results) {
    if (r.error) {
      writes.push(GENERAL.has(r.error.code) ? db.remove(sendPath(r.c)) : db.set(sendPath(r.c), { status: 'failed' }));
      continue;
    }
    const path = `${root}/chats/${chatIdOf('whatsapp', r.c.phone.slice(1))}`;
    const last = { lastText: r.text.slice(0, 300), lastFrom: 'salon', lastAt: at, updatedAt: at, updatedBy: me.uid };
    writes.push(db.set(sendPath(r.c), { status: 'sent' }));
    writes.push(db.set(path, r.chat ? last : { ...last, channel: 'whatsapp', clientId: r.c.id, name: (r.c.displayName || '').slice(0, 80), handle: r.c.phone, unread: 0, createdAt: at, createdBy: me.uid }));
    writes.push(db.set(`${path}/messages/${messageId(r.mid || crypto.randomUUID())}`, { from: 'salon', text: r.text, kind: 'offer', status: 'sent', refId: body.offerId, at, by: me.uid }));
  }
  const tried = new Set(results.map((x) => x.c.id));
  for (const c of todo) if (!tried.has(c.id)) writes.push(db.remove(sendPath(c)));
  await db.each(writes);
  if (general) throw new HttpError(502, general.code, general.message);
  const sent = results.filter((r) => !r.error).length;
  return { sent, failed: todo.length - sent, left: queue.length - batch.length };
}

async function post(env, { db, api, now, wait }, me, body, origin) {
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2200) : '';
  const picture = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(body.card || '')?.[1];
  if (!ID.test(body.offerId || '') || !picture) throw new HttpError(400, 'bad-request');
  const o = await db.get(`salons/${env.SALON_ID}/offers/${body.offerId}`);
  if (!o || o.active === false || o.to < muscatDay(now())) throw new HttpError(409, 'offer-over');
  if (!api.pageReady) return { facebook: 'off', instagram: 'off' };
  const jpg = Uint8Array.from(atob(picture), (c) => c.charCodeAt(0));
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8) throw new HttpError(400, 'bad-request');

  const id = crypto.randomUUID().replace(/-/g, '');
  await env.CARDS.put(`card:${id}`, jpg, { expirationTtl: 86400 });
  const url = `${origin}/card/${id}.jpg`;
  const words = (await signature(bytes(text), body.offerId)).slice(7, 23);
  // pressed twice, or the WhatsApp part tried again: the same offer is not posted a second time
  const once = async (name, work) => {
    const key = `posted:${body.offerId}:${words}:${name}`;
    if (await env.CARDS.get(key)) return 'ok';
    try {
      await work();
    } catch (e) {
      return why(e);
    }
    await env.CARDS.put(key, '1', { expirationTtl: 60 * 86400 });
    return 'ok';
  };
  const [facebook, instagram] = await Promise.all([once('facebook', () => api.postFacebook(url, text)), once('instagram', () => api.postInstagram(url, text, wait))]);
  return { facebook, instagram };
}

/* ---------- the door ---------- */

const ROUTES = {
  '/status': { roles: TEAM, max: 4096, run: (env, tools) => status(env, tools) },
  '/send': { roles: TEAM, max: 32 * 1024, run: send },
  '/offer': { roles: LEAD, max: 4096, run: offer },
  '/post': { roles: LEAD, max: 4 * 1024 * 1024, run: post },
};

export async function handle(request, env, deps = {}) {
  const url = new URL(request.url);
  const f = deps.fetch || ((...a) => fetch(...a));
  const now = deps.now || (() => new Date());
  const tools = {
    now,
    wait: deps.wait,
    verify: deps.verify || verifyToken,
    api: graph(env, { fetch: f }),
    db: firestore({ projectId: env.FIREBASE_PROJECT_ID, fetch: f, base: deps.firestoreBase, token: deps.serviceToken || (() => serviceToken(env, { fetch: f })) }),
  };

  if (url.pathname === '/webhook') {
    if (request.method === 'GET') return verifyAddress(url, env);
    if (request.method !== 'POST') return new Response('no', { status: 405 });
    try {
      return await webhook(request, env, tools);
    } catch (e) {
      log('webhook', { error: String(e.message).slice(0, 80) });
      return new Response('again', { status: e instanceof HttpError ? e.status : 500 });
    }
  }
  const card = CARD.exec(url.pathname)?.[1];
  if (card && ['GET', 'HEAD'].includes(request.method)) {
    const jpg = await env.CARDS.get(`card:${card}`, 'arrayBuffer');
    return jpg ? new Response(request.method === 'HEAD' ? null : jpg, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } }) : new Response('gone', { status: 404 });
  }

  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const from = request.headers.get('Origin');
  const cors = { Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(allowed.includes(from) ? { 'Access-Control-Allow-Origin': from } : {}) };
  const answer = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
  const route = Object.hasOwn(ROUTES, url.pathname) ? ROUTES[url.pathname] : null;
  if (!route) return answer(404, { error: 'not-found' });
  if (!allowed.includes(from)) return answer(403, { error: 'origin' });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '7200' } });
  if (request.method !== 'POST') return answer(405, { error: 'method' });
  try {
    const body = await readJson(request, route.max);
    const me = await member(request, env, tools, body, route.roles);
    return answer(200, await route.run(env, tools, me, body, url.origin));
  } catch (e) {
    if (e instanceof HttpError) return answer(e.status, { error: e.code, ...(e.detail ? { detail: e.detail } : {}) });
    if (e instanceof MetaError) return answer(e.code === 'closed' ? 409 : 502, { error: e.code, detail: e.message });
    log('request', { path: url.pathname, error: String(e.message).slice(0, 80) });
    return answer(500, { error: 'server' });
  }
}

export default { fetch: (request, env) => handle(request, env) };
