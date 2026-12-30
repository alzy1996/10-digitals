// The message server (careandus/meta-worker, a free Cloudflare Worker). It alone holds the keys of Meta. This phone
// only proves who is signed in; without VITE_META_WORKER_URL everything keeps working through WhatsApp links.
import { auth, demoMode } from '../../lib/firebase.js';

const URL_ = (import.meta.env.VITE_META_WORKER_URL || '').replace(/\/+$/, '');
export const metaReady = Boolean(URL_) && !demoMode;

async function call(path, body) {
  const token = await auth.currentUser?.getIdToken();
  let r;
  try {
    r = await fetch(`${URL_}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('network'), { code: 'network' });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.detail || j.error || 'meta'), { code: j.error || 'meta', status: r.status });
  return j;
}

/** { whatsapp, instagram, facebook }: 'on', 'off' or the short reason Meta gives. */
export const metaStatus = (salonId) => (metaReady ? call('/status', { salonId }) : Promise.resolve({ whatsapp: 'off', instagram: 'off', facebook: 'off' }));
export const metaSend = (salonId, chatId, text, kind = 'text', refId = null) => call('/send', { salonId, chatId, text, kind, refId });
/** One portion of customers (the free server allows a few calls each time): { sent, failed, left }. */
export const metaOffer = (salonId, offerId) => call('/offer', { salonId, offerId });
/** Puts the offer on Facebook and Instagram. `card`: the picture as a JPEG data URL. */
export const metaPost = (salonId, offerId, card, text) => call('/post', { salonId, offerId, card, text });
