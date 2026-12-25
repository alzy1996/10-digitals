// "Book now": the request lands in the salon's request list (when the website is linked to a salon)
// and opens WhatsApp with the message ready. Nothing is sent without the visitor pressing send there.
import { normalizeOmanPhone } from '../reports/csv.js';
import { fromKey } from './calendar.js';

export const TIMES = Array.from({ length: 25 }, (_, i) => `${String(9 + (i >> 1)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** Returns { field: messageKey } for everything that has to be corrected. */
export function checkBooking(f, today) {
  const bad = {};
  if (!f.name.trim()) bad.name = 'site.err_name';
  if (!normalizeOmanPhone(f.phone)) bad.phone = 'site.err_phone';
  if (!f.day || f.day < today) bad.day = 'site.err_day';
  if (!TIMES.includes(f.time)) bad.time = 'site.err_time';
  return bad;
}

export const niceDay = (key, lang) => (key ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'long' }).format(fromKey(key)) : '');

export function bookingText(f, t, lang) {
  return [
    t('site.wa_hello'),
    `${t('site.f_name')}: ${f.name.trim()}`,
    `${t('site.f_phone')}: ${normalizeOmanPhone(f.phone) || f.phone}`,
    `${t('site.f_service')}: ${t(`site.${f.service}`)}`,
    `${t('site.f_day')}: ${niceDay(f.day, lang)}`,
    `${t('site.f_time')}: ${f.time}`,
    `${t('site.f_guests')}: ${f.guests}`,
    f.code.trim() ? `${t('site.f_code')}: ${f.code.trim().toUpperCase()}` : '',
    f.note.trim() ? `${t('site.f_note')}: ${f.note.trim()}` : '',
  ].filter(Boolean).join('\n');
}

/** Empty number: WhatsApp asks which contact to send it to. */
export const waLink = (number, text) => `https://wa.me/${String(number || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

/** Something to read in the new window while it waits for its address. */
function say(win, words) {
  const { head, body } = win.document;
  head.innerHTML = '<meta name="viewport" content="width=device-width,initial-scale=1">'; // an empty page has none
  body.style.cssText = 'margin:0;height:100vh;display:grid;place-items:center;background:#FAF9F7;color:#141312;font:600 20px system-ui,sans-serif';
  body.textContent = words;
}

/**
 * Opens WhatsApp with the message ready. Phones open a new window only in the tap itself, so while the salon is
 * still unknown (`salon` is undefined: weak signal) the window opens with `waiting` in it and gets its address with
 * the answer. Without one WhatsApp opens all the same, and the visitor picks the contact.
 */
export async function openChat(salon, answer, text, waiting = '', patience = 12000) {
  if (salon !== undefined) {
    window.open(waLink(salon?.whatsapp, text), '_blank', 'noopener');
    return;
  }
  const chat = window.open('', '_blank');
  if (chat) say(chat, waiting);
  const found = await Promise.race([answer.catch(() => null), new Promise((done) => setTimeout(done, patience, null))]);
  const url = waLink(found?.whatsapp, text);
  if (!chat) {
    window.location.assign(url); // a browser inside another app has only this window
    return;
  }
  chat.opener = null;
  chat.location.replace(url);
}
