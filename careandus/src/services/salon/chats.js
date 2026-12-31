// The one inbox. Messages of customers arrive through the message server; replies go out through it, or without it
// through WhatsApp with the text ready. Either way the conversation is kept here for the whole team.
import { doc, limit, limitToLast, orderBy, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db, demoMode } from '../../lib/firebase.js';
import { fire, created, updated, clean, newId, uid } from '../base.js';
import { waLink } from '../../site/booking.js';
import { watchList } from './live.js';
import { metaReady, metaSend } from './meta.js';

const at = (salonId, id) => doc(db, 'salons', salonId, 'chats', id);
export const waChatId = (phone) => `wa_${String(phone).replace(/\D/g, '')}`;

export const watchChats = (salonId, cb) => watchList(['salons', salonId, 'chats'], [orderBy('lastAt', 'desc'), limit(80)], cb);
export const watchMessages = (salonId, chatId, cb) => watchList(['salons', salonId, 'chats', chatId, 'messages'], [orderBy('at', 'asc'), limitToLast(120)], cb);

export function patchChat(salonId, chatId, patch) {
  fire(setDoc(at(salonId, chatId), { ...patch, ...updated() }, { merge: true }), 'chat');
}
export const openChat = (salonId, chat) => (chat.unread ? patchChat(salonId, chat.id, { unread: 0 }) : undefined);
export const takeChat = (salonId, chat, take) => patchChat(salonId, chat.id, { takenBy: take ? uid() : null });

/** WhatsApp with the text ready. The demo has no real customers: it shows the message instead of opening WhatsApp. */
export function openWhatsApp(phone, text) {
  if (demoMode) window.dispatchEvent(new CustomEvent('careandus:message', { detail: { phone, text } }));
  else window.open(waLink(phone, text), '_blank', 'noopener');
}

/** The message is written down and WhatsApp opens with it. Works today, without Meta and without cost. */
export function writeInWhatsApp(salonId, { phone, name = '', clientId = null, text, kind = 'text', refId = null, chat = null }) {
  const id = chat?.id || waChatId(phone);
  openWhatsApp(phone, text);
  const batch = writeBatch(db);
  const last = { lastText: text.slice(0, 300), lastFrom: 'salon', lastAt: serverTimestamp() };
  batch.set(at(salonId, id), chat ? { ...last, unread: 0, ...updated() } : clean({ channel: 'whatsapp', clientId, name, handle: phone, unread: 0, ...last, ...created() }), { merge: Boolean(chat) });
  batch.set(doc(db, 'salons', salonId, 'chats', id, 'messages', newId('m')), { from: 'salon', text, kind, status: 'opened', refId, at: serverTimestamp(), by: uid() });
  fire(batch.commit(), 'message');
}

/**
 * A reply in a conversation. Through the message server while the 24 hours are open; otherwise WhatsApp opens on this
 * phone (Instagram and Facebook have no such door: the caller shows why).
 */
export async function reply(salonId, chat, text, { open = false, kind = 'text', refId = null } = {}) {
  if (demoMode) {
    const batch = writeBatch(db);
    batch.set(at(salonId, chat.id), { lastText: text.slice(0, 300), lastFrom: 'salon', lastAt: serverTimestamp(), unread: 0, ...updated() }, { merge: true });
    batch.set(doc(db, 'salons', salonId, 'chats', chat.id, 'messages', newId('m')), { from: 'salon', text, kind, status: 'sent', refId, at: serverTimestamp(), by: uid() });
    return fire(batch.commit(), 'message');
  }
  if (metaReady && open) return metaSend(salonId, chat.id, text, kind, refId);
  if (chat.channel === 'whatsapp') return writeInWhatsApp(salonId, { phone: chat.handle, text, kind, refId, chat });
  throw Object.assign(new Error('closed'), { code: metaReady ? 'closed' : 'not-connected' });
}
