// What Meta sends us: new messages, answers written on another phone, and "delivered / read / failed".
// read() turns the three formats into one; store() puts it into the inbox of the salon.

const LABEL = { image: 'صورة · Photo', video: 'فيديو · Video', audio: 'رسالة صوتية · Voice message', voice: 'رسالة صوتية · Voice message', document: 'ملف · File', file: 'ملف · File', sticker: 'ملصق · Sticker', location: 'موقع · Location', contacts: 'جهة اتصال · Contact', share: 'منشور · Post', story_mention: 'إشارة في قصة · Story mention' };
const OTHER = 'رسالة لا تظهر هنا · Message that cannot be shown here';
const STOP = /^\s*(stop|unsubscribe|إيقاف|ايقاف|الغاء|إلغاء)[\s.!]*$/i;
const RANK = { opened: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
const DAY = 24 * 60 * 60 * 1000;

const safe = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
/** The same message always gets the same id: Meta sends many of them twice. */
export const messageId = (mid) => `m_${String(mid).replace(/\//g, '_').replace(/\+/g, '-').replace(/=/g, '').slice(0, 400)}`;
export const chatIdOf = (channel, person) => `${{ whatsapp: 'wa', instagram: 'ig', facebook: 'fb' }[channel]}_${safe(person)}`;

function whatsappContent(m) {
  if (m.type === 'text') return { text: m.text?.body || '', kind: 'text' };
  if (m.type === 'button') return { text: m.button?.text || '', kind: 'text' };
  if (m.type === 'interactive') return { text: m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || OTHER, kind: 'text' };
  if (['reaction', 'system', 'edit', 'revoke'].includes(m.type)) return null;
  const more = m.type === 'location' && m.location ? `https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}` : m[m.type]?.caption || '';
  return { text: [LABEL[m.type] || OTHER, more].filter(Boolean).join('\n'), kind: 'media' };
}
function directContent(m) {
  if (m.is_deleted) return null;
  const files = (m.attachments || []).map((a) => LABEL[a.type] || OTHER);
  if (!files.length) return m.text ? { text: m.text, kind: 'text' } : m.is_unsupported ? { text: OTHER, kind: 'media' } : null;
  return { text: [...new Set(files), m.text].filter(Boolean).join('\n'), kind: 'media' };
}

/** A list of { type: 'message' | 'state', channel, person, handle, name, from, text, kind, mid, at, state, error }. */
export function read(body, env) {
  const out = [];
  for (const entry of body.entry || []) {
    if (body.object === 'whatsapp_business_account') {
      for (const { field, value = {} } of entry.changes || []) {
        if (value.metadata && value.metadata.phone_number_id !== env.WA_PHONE_ID) continue; // another number of the same business
        const names = value.contacts || [];
        const add = (m, person, from) => {
          const content = whatsappContent(m);
          if (!content || !person || !m.id) return;
          const digits = /^\d{6,15}$/.test(person);
          const c = names.find((x) => [x.wa_id, x.user_id].includes(person)) || (names.length === 1 ? names[0] : null);
          out.push({ type: 'message', channel: 'whatsapp', person, handle: digits ? `+${person}` : person, name: c?.profile?.name || c?.profile?.username || '', from, ...content, mid: m.id, at: Number(m.timestamp) * 1000 });
        };
        if (field === 'messages') {
          for (const m of value.messages || []) add(m, m.from || m.from_user_id, 'customer');
          for (const s of value.statuses || []) {
            const e = s.errors?.[0];
            out.push({ type: 'state', channel: 'whatsapp', person: s.recipient_id || s.recipient_user_id, mid: s.id, state: s.status, at: Number(s.timestamp) * 1000, error: e ? `${e.code} ${e.title || ''}`.trim().slice(0, 200) : null });
          }
        }
        if (field === 'smb_message_echoes') for (const m of value.message_echoes || []) add(m, m.to || m.to_user_id, 'salon');
      }
    } else if (body.object === 'page' || body.object === 'instagram') {
      const channel = body.object === 'page' ? 'facebook' : 'instagram';
      for (const x of entry.messaging || []) {
        const mine = Boolean(x.message?.is_echo);
        const person = mine ? x.recipient?.id : x.sender?.id;
        const content = x.message ? directContent(x.message) : x.postback?.title ? { text: x.postback.title, kind: 'text' } : null;
        const mid = x.message?.mid || x.postback?.mid;
        if (content && person && mid) out.push({ type: 'message', channel, person, handle: '', name: '', from: mine ? 'salon' : 'customer', ...content, mid, at: Number(x.timestamp) });
      }
    }
  }
  return out;
}

async function storeMessage(m, { db, api, salonId }) {
  const at = new Date(m.at || Date.now());
  const id = chatIdOf(m.channel, m.person);
  const path = `salons/${salonId}/chats/${id}`;
  const chat = await db.get(path);
  const text = m.text.slice(0, 2000);
  const last = { lastText: text.slice(0, 300), lastFrom: m.from, lastAt: at, updatedAt: new Date(), updatedBy: 'meta' };
  if (m.from === 'customer') last.windowUntil = new Date(at.getTime() + DAY);
  else last.unread = 0;

  // the customer behind the number, also when the customer was added after the first message
  let clientId = chat?.clientId || null;
  let client = null;
  if (m.handle.startsWith('+') && (!clientId || STOP.test(text))) {
    [client] = await db.where(`salons/${salonId}`, 'clients', 'phone', m.handle, ['displayName'], 1);
    if (client && !clientId) {
      clientId = client.id;
      last.clientId = clientId;
    }
  }
  if (!chat) {
    const person = m.channel === 'whatsapp' ? { name: m.name, handle: m.handle } : await api.person(m.channel, m.person);
    Object.assign(last, { channel: m.channel, clientId, name: (client?.displayName || person.name || m.name || '').slice(0, 80), handle: (person.handle || m.handle || '').slice(0, 80), createdAt: new Date(), createdBy: 'meta' });
  }
  const writes = [
    db.set(`${path}/messages/${messageId(m.mid)}`, { from: m.from, text, kind: m.kind, ...(m.from === 'salon' ? { status: 'sent' } : {}), at, by: null }, { fresh: true }),
    db.set(path, last, m.from === 'customer' ? { add: { unread: 1 } } : {}),
  ];
  // "stop" always counts, without anybody of the team doing something
  if (m.from === 'customer' && m.channel === 'whatsapp' && clientId && STOP.test(text)) writes.push(db.set(`salons/${salonId}/clients/${clientId}`, { offersOk: false, updatedAt: new Date(), updatedBy: 'meta' }));
  try {
    await db.commit(writes);
  } catch (e) {
    if (!e.exists) throw e; // it is in the inbox already
  }
}

async function storeState(s, { db, salonId }) {
  if (!(s.state in RANK) || s.state === 'sent' || !s.person) return;
  const path = `salons/${salonId}/chats/${chatIdOf('whatsapp', s.person)}`;
  const [chat, message] = await db.getAll([path, `${path}/messages/${messageId(s.mid)}`]);
  if (!message) {
    // faster than our own note about this message: Meta asks again in a moment. Older ones were written elsewhere.
    if (Date.now() - s.at < 20000) throw new Error('early-state');
    return;
  }
  if (RANK[s.state] <= (RANK[message.status] ?? 0)) return;
  const writes = [db.set(`${path}/messages/${message.id}`, { status: s.state, ...(s.error ? { error: s.error } : {}) })];
  if (s.state === 'failed' && message.kind === 'offer' && message.refId && chat?.clientId) writes.push(db.set(`salons/${salonId}/offerSends/${message.refId}_${chat.clientId}`, { status: 'failed' }));
  await db.commit(writes);
}

/** One after the other: two messages of one person must not count up the same number at once. */
export async function store(events, tools) {
  let failed = null;
  for (const e of events) {
    try {
      await (e.type === 'message' ? storeMessage(e, tools) : storeState(e, tools));
    } catch (err) {
      failed = err;
    }
  }
  if (failed) throw failed; // Meta sends all of it again; what is stored already is skipped
}
