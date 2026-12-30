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

/** What the promise brings, or null after `ms` milliseconds. An error counts as no answer. */
const within = (promise, ms) => Promise.race([promise.catch(() => null), new Promise((done) => setTimeout(done, ms, null))]);

/**
 * Opens WhatsApp with the message ready. While the salon is still unknown (`salon` is undefined: weak signal) the
 * visitor waits on this page: a window opened first would send it to the background, where phones slow a page down
 * or stop it. Then the booking is stored (`saved`) and WhatsApp opens, in this window when the browser allows no new
 * one so long after the tap. `text` can be a function of the salon. Without an answer WhatsApp opens all the same, and the visitor picks the contact.
 */
export async function openChat(salon, answer, text, saved = answer, patience = 12000) {
  const words = (s) => (typeof text === 'function' ? text(s) : text);
  if (salon !== undefined) {
    window.open(waLink(salon?.whatsapp, words(salon)), '_blank', 'noopener');
    return;
  }
  const known = await within(answer, patience);
  const url = waLink(known?.whatsapp, words(known));
  await within(saved, patience / 4);
  const chat = window.open(url, '_blank');
  if (chat) chat.opener = null;
  else window.location.assign(url);
}
