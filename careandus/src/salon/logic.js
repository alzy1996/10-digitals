// The rules of the salon's day: hours, slots, stock, attendance, extra time, salaries. Pure functions, no Firestore,
// no React, so every number is unit-tested (tests/unit/salon.test.js). Money is a whole number of baisa.
import { addDaysKey, dayKey, muscatMidnight, toDate } from '../lib/time.js';
import { DEFAULTS } from '../config/app.js';

export const STEP = 30; // minutes per calendar row
const MIN = 60000;

/* ---------- numbers people type ---------- */

/** A number typed in English or Arabic digits, or NaN. At most three decimals, never negative. */
export function num(v) {
  const s = String(v ?? '').trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,]/g, '.');
  return /^\d{1,6}(\.\d{1,3})?$/.test(s) ? Number(s) : NaN;
}
/** Whole number typed by a person, or NaN. */
export const int = (v) => (Number.isInteger(num(v)) ? num(v) : NaN);
/** Rials typed by a person as baisa, or NaN. */
export const toBaisa = (v) => Math.round(num(v) * 1000);
/** Rials of the price list as baisa. */
export const omrBaisa = (omr) => Math.round((Number(omr) || 0) * 1000);

export function money(baisa, lang = 'ar') {
  const b = Math.round(baisa || 0);
  const a = Math.abs(b);
  const n = (a % 1000 ? (a / 1000).toFixed(3) : String(a / 1000)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const v = b < 0 ? `−${n}` : n;
  return lang === 'ar' ? `${v} ر.ع.` : `OMR ${v}`;
}

/* ---------- times of the day ---------- */

export const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
export const toHm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const isHm = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v || '');
export const isDayKey = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
/** 0 = Sunday ... 6 = Saturday of a Muscat day. */
export const weekday = (key) => new Date(`${key}T12:00:00Z`).getUTCDay();
export const monthOf = (key) => key.slice(0, 7);
export const monthDays = (month) => {
  const [y, m] = month.split('-').map(Number);
  return [`${month}-01`, `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`];
};
export const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7);
};

/** Half hours from opening to closing. A salon that closes after midnight also has the first hours of the day. */
export function dayTimes(from = DEFAULTS.openFrom, to = DEFAULTS.openTo) {
  const a = toMin(from);
  const b = toMin(to);
  const run = (x, y) => Array.from({ length: Math.max(0, Math.ceil((y - x) / STEP)) }, (_, i) => toHm(x + i * STEP));
  return b > a ? run(a, b) : [...run(0, b), ...run(a, 1440)];
}

/** The calendar rows one visit fills: 10:00 for 90 minutes = 10:00, 10:30, 11:00. */
export function slotTimes(time, minutes) {
  const start = Math.floor(toMin(time) / STEP) * STEP;
  const end = Math.min(1440, toMin(time) + Math.max(STEP, minutes || STEP));
  const out = [];
  for (let m = start; m < end; m += STEP) out.push(toHm(m));
  return out;
}
export const slotId = (uid, key, time) => `${uid}_${key}_${time.replace(':', '')}`;
export const slotIds = (b) => (b.staffUid ? slotTimes(b.time, b.minutes).map((x) => slotId(b.staffUid, b.dayKey, x)) : []);

/* ---------- who can take a visit ---------- */

export const OPEN_STATUS = ['booked', 'arrived', 'working'];
export const isOpen = (b) => OPEN_STATUS.includes(b.status);
const holds = (b) => isOpen(b) || b.status === 'finished';

export const hoursOf = (m, settings) => ({
  from: m?.workFrom || settings?.openFrom || DEFAULTS.openFrom,
  to: m?.workTo || settings?.openTo || DEFAULTS.openTo,
});
export const isOff = (m, key) => (m.offDays || []).includes(weekday(key)) || (m.offDates || []).includes(key);
export const works = (m, section, key) => Boolean(m.active) && (m.sections || []).includes(section) && !isOff(m, key);

/** Minutes of the visit that fall outside the hours of this person (0 = fits). */
export function fitsHours(m, time, minutes, settings) {
  const h = hoursOf(m, settings);
  const rows = new Set(dayTimes(h.from, h.to));
  return slotTimes(time, minutes).every((x) => rows.has(x));
}
export function isTaken(bookings, uid, key, time, minutes, ignore = null) {
  const want = new Set(slotTimes(time, minutes));
  return bookings.some((b) => b.id !== ignore && holds(b) && b.staffUid === uid && b.dayKey === key && slotTimes(b.time, b.minutes).some((x) => want.has(x)));
}
/** Free start times of one person on one day. `after` hides the hours that have passed. */
export function freeTimes(bookings, m, key, minutes, settings, { ignore = null, after = null } = {}) {
  const h = hoursOf(m, settings);
  return dayTimes(h.from, h.to).filter((x) => (!after || x > after) && fitsHours(m, x, minutes, settings) && !isTaken(bookings, m.uid, key, x, minutes, ignore));
}
/** Why a booking cannot be saved: { field: messageKey }. Empty = it can. */
export function checkVisit(b, { staff = [], bookings = [], settings, today = dayKey(), ignore = null }) {
  const bad = {};
  if (!String(b.clientName || '').trim()) bad.clientName = 'salon.err_name';
  if (b.phoneBad) bad.clientPhone = 'site.err_phone';
  if (!isDayKey(b.dayKey) || b.dayKey < today) bad.dayKey = 'salon.err_day';
  if (!isHm(b.time)) bad.time = 'salon.err_time';
  const m = staff.find((x) => x.uid === b.staffUid);
  if (!m) bad.staffUid = 'salon.err_staff';
  else if (!bad.dayKey && !works(m, b.section, b.dayKey)) bad.staffUid = isOff(m, b.dayKey) ? 'salon.err_off' : 'salon.err_section';
  else if (!bad.dayKey && !bad.time && !fitsHours(m, b.time, b.minutes, settings)) bad.time = 'salon.err_hours';
  else if (!bad.dayKey && !bad.time && isTaken(bookings, b.staffUid, b.dayKey, b.time, b.minutes, ignore)) bad.time = 'salon.err_taken';
  return bad;
}
export const byTime = (a, b) => (a.dayKey + a.time < b.dayKey + b.time ? -1 : a.dayKey + a.time > b.dayKey + b.time ? 1 : 0);

/** The same customer: by phone number, otherwise by the exact name of somebody without a number. */
export function sameClient(clients, { name = '', phone = '' }) {
  if (phone) return clients.find((c) => c.phone === phone) || null;
  const n = name.trim().toLowerCase();
  return n ? clients.find((c) => !c.phone && c.displayName?.trim().toLowerCase() === n) || null : null;
}
/** "2026-12-30 10:00" of a website request as { dayKey, time }, or empty. */
export function wantedTime(preferred) {
  const m = /^(\d{4}-\d{2}-\d{2}) ([0-2]\d:[0-5]\d)$/.exec(preferred || '');
  return m ? { dayKey: m[1], time: m[2] } : { dayKey: '', time: '' };
}

/* ---------- stock, counted in visits ---------- */

const usesItem = (b, i) => (i.section ? b.stockId === i.id : true);
/** What the open bookings will still use of this item. */
export const needOf = (i, bookings) => bookings.filter((b) => isOpen(b) && usesItem(b, i)).length * (i.perVisit || 0);
export const visitsLeft = (i) => (i.perVisit > 0 ? Math.max(0, Math.floor(i.qty / i.perVisit)) : 0);
/** short: booked visits need more than there is. out: not enough for one visit. low: time to order. */
export function stockState(i, bookings = []) {
  if (i.section && needOf(i, bookings) > i.qty) return 'short';
  if (i.qty < i.perVisit || i.qty <= 0) return 'out';
  if (needOf(i, bookings) > i.qty) return 'short';
  return i.qty <= i.lowAt ? 'low' : 'ok';
}
export const STATE_ORDER = { short: 0, out: 1, low: 2, ok: 3 };
/** A finished colour is never offered for a new visit. */
export const offered = (stock, section) => stock.filter((i) => i.active !== false && i.section === section && i.qty >= i.perVisit);
/** What "Finish visit" takes off the shelf before anybody changes it. */
export function defaultUse(b, stock) {
  return stock
    .filter((i) => i.active !== false && (i.section ? i.id === b.stockId : true))
    .map((i) => ({ stockId: i.id, name: i.name, nameAr: i.nameAr, unit: i.unit, qty: Math.max(0, Math.min(i.qty, i.perVisit)) }));
}
export const round3 = (n) => Math.round(n * 1000) / 1000;

/** Pieces of a product nobody is waiting for. null: this product is not counted. */
export function freePieces(p, orders) {
  if (p.onShelf === null || p.onShelf === undefined) return null;
  return p.onShelf - orders.filter((o) => o.productId === p.id && ['new', 'ready'].includes(o.status)).reduce((s, o) => s + o.qty, 0);
}

/* ---------- money of one visit ---------- */

export const sumItems = (items = []) => items.reduce((s, x) => s + (x.priceBaisa || 0) * (x.qty || 1), 0);
/** An offer lowers the services, never the products from the shelf. */
export function visitTotal({ items = [], sold = [], discountPct = 0 }) {
  const services = Math.round((sumItems(items) * (100 - (discountPct || 0))) / 100);
  return { services, products: sumItems(sold), total: services + sumItems(sold) };
}
/** The part of a finished visit the team member gets a share of. */
export const serviceMoney = (b) => Math.max(0, (b.totalBaisa || 0) - sumItems(b.sold));

export function dayMoney(bookings, orders, key) {
  const out = { total: 0, cash: 0, card: 0, transfer: 0, visits: 0 };
  const add = (baisa, by) => {
    out.total += baisa;
    if (by in out) out[by] += baisa;
  };
  for (const b of bookings) if (b.status === 'finished' && b.dayKey === key) { out.visits += 1; add(b.totalBaisa || 0, b.paidBy); }
  for (const o of orders) if (o.status === 'done' && o.dayKey === key) add((o.priceBaisa || 0) * o.qty, o.paidBy);
  return out;
}

/* ---------- attendance ---------- */

/** Metres between two points { latitude, longitude }. */
export function metres(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Minutes between two moments, never negative. */
export const minutesBetween = (a, b) => Math.max(0, Math.round((toDate(b) - toDate(a)) / MIN));
export const workedMinutes = (r, now = new Date()) => (r.inAt ? minutesBetween(r.inAt, r.outAt || now) : 0);

/** Start and end of the shift of a day. Hours that end at or before the start run into the next day. */
export function shiftOf(m, key, settings) {
  const h = hoursOf(m, settings);
  const zero = muscatMidnight(key).getTime();
  const start = toMin(h.from);
  const end = toMin(h.to) + (toMin(h.to) <= start ? 1440 : 0);
  return { key, start: new Date(zero + start * MIN), end: new Date(zero + end * MIN) };
}
/** The shift a moment belongs to: 00:40 still belongs to the evening before when that shift runs past midnight. */
export function shiftAt(m, at, settings) {
  const today = dayKey(at);
  const before = shiftOf(m, addDaysKey(today, -1), settings);
  return toDate(at) < before.end ? before : shiftOf(m, today, settings);
}
/** Minutes a person came after the start of the shift (up to 5 minutes is on time). */
export function lateMinutes(m, r, settings) {
  if (m?.role === 'owner') return 0; // the owner has no shift
  if (!r?.inAt || isOff(m, r.dayKey)) return 0;
  const late = minutesBetween(shiftOf(m, r.dayKey, settings).start, r.inAt);
  return toDate(r.inAt) > shiftOf(m, r.dayKey, settings).start && late > 5 ? late : 0;
}

/**
 * Extra time comes only from visits: the minutes of a finished visit after the end of the shift (the whole visit on a
 * day off). Time spent in the salon without a customer is not extra time.
 */
export function extraMinutes(b, m, settings) {
  if (b.status !== 'finished' || !b.startedAt || !b.finishedAt || !m) return 0;
  const shift = shiftAt(m, b.startedAt, settings);
  const from = isOff(m, shift.key) || toDate(b.startedAt) > shift.end ? toDate(b.startedAt) : shift.end;
  return Math.min(DEFAULTS.extraMaxMinutes, minutesBetween(from, b.finishedAt) * (toDate(b.finishedAt) > from ? 1 : 0));
}
/** Every visit with extra time: proof = what the customer answered, state = what the owner decided. */
export function extraList({ bookings, staff, passes, extras, settings }) {
  const pass = new Map(passes.map((p) => [p.id, p]));
  const done = new Map(extras.map((x) => [x.id, x]));
  return bookings
    .map((b) => {
      const minutes = extraMinutes(b, staff.find((m) => m.uid === b.staffUid), settings);
      return minutes ? { id: b.id, booking: b, minutes, answer: pass.get(b.id)?.answer || null, answerAt: pass.get(b.id)?.answerAt || null, state: done.get(b.id)?.status || (pass.get(b.id)?.answer === 'yes' ? 'waiting' : 'unproved'), decided: done.get(b.id) || null } : null;
    })
    .filter(Boolean)
    .sort((a, b) => byTime(b.booking, a.booking));
}

/* ---------- salaries ---------- */

/** One person, one month: what the salon owes. Extra time counts only when it was approved. */
export function payOf({ uid, pay, bookings, extras, payments }) {
  const p = { baseBaisa: 0, ratePct: 0, extraBaisaPerHour: 0, ...pay };
  const mine = bookings.filter((b) => b.staffUid === uid && b.status === 'finished');
  const sales = mine.reduce((s, b) => s + serviceMoney(b), 0);
  const extraMin = extras.filter((x) => x.uid === uid && x.status === 'approved').reduce((s, x) => s + x.minutes, 0);
  const kind = (k) => payments.filter((x) => x.uid === uid && x.kind === k).reduce((s, x) => s + x.amountBaisa, 0);
  const share = Math.round((sales * p.ratePct) / 100);
  const extra = Math.round((extraMin * p.extraBaisaPerHour) / 60);
  const out = { base: p.baseBaisa, sales, visits: mine.length, share, extraMin, extra, bonus: kind('bonus'), advance: kind('advance'), deduction: kind('deduction'), paid: kind('salary') };
  out.earned = out.base + share + extra + out.bonus - out.deduction;
  out.due = out.earned - out.advance - out.paid;
  return out;
}

/* ---------- offers ---------- */

export const offerRuns = (o, today = dayKey()) => o.active !== false && o.from <= today && today <= o.to;
/** Customers who said yes to offers, have a number and did not get this one yet (one that Meta could not deliver counts as not got). */
export function offerQueue(clients, sends, offerId) {
  const got = new Set(sends.filter((s) => s.offerId === offerId && s.status !== 'failed').map((s) => s.clientId));
  return clients.filter((c) => c.offersOk === true && c.phone && !got.has(c.id));
}
/** Inside the 24 hours after the customer's last message the salon may answer freely (Meta's rule). */
export const windowOpen = (chat, now = new Date()) => Boolean(chat.windowUntil) && toDate(chat.windowUntil) > now;

/* ---------- what needs a person now ---------- */

export function alerts({ bookings = [], requests = [], chats = [], stock = [], orders = [], extras = [], attendance = [], today = dayKey(), now = new Date() }) {
  const a = [];
  for (const c of chats.filter((x) => x.unread > 0).sort((x, y) => toDate(x.lastAt) - toDate(y.lastAt)).slice(0, 3)) a.push({ kind: 'chat', id: c.id, chat: c, minutes: minutesBetween(c.lastAt, now), hot: minutesBetween(c.lastAt, now) >= 10 });
  for (const r of requests.filter((x) => (x.status || 'new') === 'new').slice(0, 4)) a.push({ kind: 'request', id: r.id, request: r, hot: true });
  for (const i of stock.filter((x) => x.active !== false && x.section)) {
    if (needOf(i, bookings) > i.qty) a.push({ kind: 'short', id: i.id, item: i, need: needOf(i, bookings), booking: bookings.filter((b) => isOpen(b) && b.stockId === i.id).sort(byTime)[0], hot: true });
  }
  for (const o of orders.filter((x) => x.status === 'new')) a.push({ kind: 'order', id: o.id, order: o });
  for (const b of bookings.filter((x) => x.status === 'booked' && !x.confirmed && x.dayKey >= today).sort(byTime).slice(0, 4)) a.push({ kind: 'confirm', id: b.id, booking: b });
  for (const r of attendance.filter((x) => x.inAt && !x.outAt && x.dayKey < today)) a.push({ kind: 'noout', id: r.id, row: r });
  for (const x of extras.filter((y) => y.state === 'waiting')) a.push({ kind: 'extra', id: x.id, extra: x });
  const low = stock.filter((i) => i.active !== false && ['low', 'out'].includes(stockState(i, bookings)));
  if (low.length) a.push({ kind: 'low', id: 'low', items: low });
  return a;
}
