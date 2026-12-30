// "Load a sample day": a whole salon day to look at and to practise with. Every row carries demo: true (rows without
// that field are found again through the ones that have it), so one button takes all of it away. Names, prices and
// amounts are examples and the phone numbers belong to nobody (+968 0000 00xx). Everything is placed around "now",
// so there is always a visit running, somebody waiting and somebody expected.
import { doc, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';
import { db, demoMode } from '../../lib/firebase.js';
import { clean, committed, created, newId, uid } from '../base.js';
import { newCode } from './bookings.js';
import { addDaysKey, dayKey, formatTime, muscatMidnight } from '../../lib/time.js';
import { monthOf, omrBaisa, slotIds, toHm, toMin } from '../../salon/logic.js';

const MIN = 60000;
const TEAM = [
  { key: 'noor', ar: 'نور', en: 'Noor', sections: ['nails'], base: 180, pct: 10, hour: 3 },
  { key: 'salma', ar: 'سلمى', en: 'Salma', sections: ['nails', 'hair'], base: 160, pct: 12, hour: 3 },
  { key: 'huda', ar: 'هدى', en: 'Huda', sections: ['hair'], base: 220, pct: 10, hour: 4 },
  { key: 'yousuf', ar: 'يوسف', en: 'Yousuf', sections: ['beard'], base: 200, pct: 15, hour: 3 },
];
const SERVICES = [
  { key: 'gel', section: 'nails', category: 'service', ar: 'أظافر جل', en: 'Gel nails', price: 12 },
  { key: 'mani', section: 'nails', category: 'service', ar: 'مانيكير', en: 'Manicure', price: 6 },
  { key: 'colour', section: 'hair', category: 'service', ar: 'صبغة شعر', en: 'Hair colour', price: 35 },
  { key: 'cut', section: 'hair', category: 'service', ar: 'قص شعر', en: 'Haircut', price: 10 },
  { key: 'mask', section: 'hair', category: 'treatment', ar: 'علاج للشعر', en: 'Hair treatment', price: 8 },
  { key: 'beard', section: 'beard', category: 'service', ar: 'تشذيب اللحية', en: 'Beard trim', price: 5 },
  { key: 'oil', section: 'nails', category: 'retail', ar: 'زيت للأظافر', en: 'Nail oil', price: 4.5, onShelf: 6, hex: '#d9a86c' },
  { key: 'serum', section: 'hair', category: 'retail', ar: 'سيروم للشعر', en: 'Hair serum', price: 9, onShelf: 2, hex: '#c98f5a' },
  { key: 'balm', section: 'beard', category: 'retail', ar: 'بلسم للحية', en: 'Beard balm', price: 6, onShelf: 5, hex: '#6b4a32' },
];
const STOCK = [
  { key: 'red', section: 'nails', ar: 'أحمر كلاسيكي', en: 'Classic red', hex: '#a81c2a', unit: 'ml', qty: 11, perVisit: 1.5, lowAt: 5, fullAt: 30 },
  { key: 'milk', section: 'nails', ar: 'أبيض حليبي', en: 'Milky white', hex: '#efe6df', unit: 'ml', qty: 4, perVisit: 1.5, lowAt: 5, fullAt: 30 },
  { key: 'plum', section: 'nails', ar: 'بنفسجي داكن', en: 'Deep plum', hex: '#4d1f3a', unit: 'ml', qty: 22, perVisit: 1.5, lowAt: 5, fullAt: 30 },
  { key: 'caramel', section: 'hair', ar: 'كراميل', en: 'Caramel', hex: '#a8713d', unit: 'g', qty: 70, perVisit: 60, lowAt: 120, fullAt: 480 },
  { key: 'espresso', section: 'hair', ar: 'بني غامق', en: 'Dark brown', hex: '#3a2519', unit: 'g', qty: 360, perVisit: 60, lowAt: 120, fullAt: 480 },
  { key: 'beardbrown', section: 'beard', ar: 'بني للحية', en: 'Beard brown', hex: '#4a3122', unit: 'g', qty: 90, perVisit: 10, lowAt: 30, fullAt: 150 },
  { key: 'gloves', section: null, ar: 'قفازات', en: 'Gloves', unit: 'pc', qty: 84, perVisit: 2, lowAt: 20, fullAt: 200 },
  { key: 'towels', section: null, ar: 'مناشف ورقية', en: 'Paper towels', unit: 'pc', qty: 140, perVisit: 3, lowAt: 60, fullAt: 300 },
];
const CLIENTS = [
  { key: 'maryam', ar: 'مريم', en: 'Maryam', offers: true },
  { key: 'aisha', ar: 'عائشة', en: 'Aisha', offers: true },
  { key: 'reem', ar: 'ريم', en: 'Reem', offers: true },
  { key: 'sara', ar: 'سارة', en: 'Sara' },
  { key: 'layla', ar: 'ليلى', en: 'Layla', offers: true },
  { key: 'fatma', ar: 'فاطمة', en: 'Fatma' },
  { key: 'khalid', ar: 'خالد', en: 'Khalid', offers: true },
  { key: 'omar', ar: 'عمر', en: 'Omar' },
];

/** Half an hour steps from the half hour we are in: 0 = now, -3 = one and a half hours ago. */
const TODAY = [
  { at: -5, who: 'noor', client: 'aisha', section: 'nails', minutes: 60, items: ['gel'], stock: 'red', status: 'finished', paidBy: 'card', sold: 'oil', answer: 'yes', rating: 5 },
  { at: -1, who: 'noor', client: 'reem', section: 'nails', minutes: 90, items: ['gel'], stock: 'milk', status: 'working', source: 'instagram' },
  { at: 3, who: 'noor', client: 'layla', section: 'nails', minutes: 60, items: ['mani'], stock: 'red', status: 'booked', source: 'website' },
  { at: 0, who: 'salma', client: 'maryam', section: 'nails', minutes: 60, items: ['gel'], stock: 'milk', status: 'arrived', source: 'whatsapp' },
  { at: 4, who: 'salma', client: 'sara', section: 'nails', minutes: 60, items: ['gel'], stock: 'milk', status: 'booked', source: 'whatsapp', confirmed: true },
  { at: -5, who: 'huda', client: 'fatma', section: 'hair', minutes: 90, items: ['cut', 'mask'], status: 'finished', paidBy: 'cash' },
  { at: 1, who: 'huda', client: 'sara', section: 'hair', minutes: 120, items: ['colour'], stock: 'caramel', status: 'booked', source: 'phone', confirmed: true },
  { at: 6, who: 'huda', client: 'aisha', section: 'hair', minutes: 90, items: ['colour'], stock: 'caramel', status: 'booked', source: 'instagram' },
  { at: 2, who: 'yousuf', client: 'khalid', section: 'beard', minutes: 30, items: ['beard'], stock: 'beardbrown', status: 'booked', source: 'facebook', confirmed: true },
];

const run = async (jobs, size = 60) => {
  for (let i = 0; i < jobs.length; i += size) {
    const batch = writeBatch(db);
    jobs.slice(i, i + size).forEach(([ref, data]) => batch.set(ref, clean(data)));
    await committed(batch.commit(), 'sample');
  }
};

/** sections: the services of the salon that are on, for example ['hair', 'nails']. lang: the language of the names. */
export async function loadSampleDay(salonId, sections, lang = 'ar') {
  const now = new Date();
  const today = dayKey(now);
  const base = Math.floor(toMin(formatTime(now, 'en')) / 30) * 30;
  const open = Math.max(0, base - 180);
  const close = Math.min(1380, base + 360);
  const at = (kind, id) => doc(db, 'salons', salonId, kind, id);
  const pass = (id) => doc(db, 'publicSalons', salonId, 'passes', id);
  const moment = (key, min) => Timestamp.fromDate(new Date(Math.min(now.getTime(), muscatMidnight(key).getTime() + min * MIN)));
  const demo = { demo: true };
  const word = (x) => (lang === 'en' ? x.en : x.ar);
  const ids = {};
  const idOf = (key, prefix) => (ids[key] ||= newId(prefix));
  const team = TEAM.filter((m) => m.sections.some((s) => sections.includes(s))).map((m) => ({ ...m, uid: idOf(m.key, 'demo'), name: word(m) }));
  const by = Object.fromEntries([...SERVICES, ...CLIENTS, ...STOCK].map((x) => [x.key, x]));
  const phone = (key) => `+9680000${String(CLIENTS.findIndex((c) => c.key === key) + 1).padStart(4, '0')}`;
  const item = (key) => ({ id: idOf(key, 'p'), name: by[key].en, nameAr: by[key].ar, priceBaisa: omrBaisa(by[key].price), qty: 1 });

  await run([
    ...team.map((m) => [at('staff', m.uid), { uid: m.uid, name: m.name, email: '', role: 'stylist', active: true, sections: m.sections.filter((s) => sections.includes(s)), workFrom: toHm(m.key === 'yousuf' ? Math.max(0, base - 30) : open), workTo: toHm(close), offDays: [], offDates: [], ...demo, ...created() }]),
    ...SERVICES.filter((s) => sections.includes(s.section)).map((s) => [at('products', idOf(s.key, 'p')), { name: s.en, nameAr: s.ar, category: s.category, section: s.section, priceOmr: s.price, active: true, onShelf: s.onShelf ?? null, hex: s.hex ?? null, ...demo, ...created() }]),
    ...STOCK.filter((s) => !s.section || sections.includes(s.section)).map((s) => [at('stock', idOf(s.key, 'i')), { name: s.en, nameAr: s.ar, section: s.section, unit: s.unit, hex: s.hex ?? null, qty: s.qty, perVisit: s.perVisit, lowAt: s.lowAt, fullAt: s.fullAt, active: true, ...demo, ...created() }]),
    ...CLIENTS.map((c) => [at('clients', idOf(c.key, 'c')), { displayName: word(c), phone: phone(c.key), visits: 2, ...(c.offers ? { offersOk: true } : {}), ...demo, ...created() }]),
  ]);

  // visits: today as planned above, and the days before for salaries and extra time
  const plan = TODAY.map((v) => ({ ...v, day: today, start: base + v.at * 30 }));
  const people = ['maryam', 'aisha', 'reem', 'sara', 'layla', 'fatma', 'khalid', 'omar'];
  for (let d = 1; d <= 12; d += 1) {
    const day = addDaysKey(today, -d);
    team.forEach((m, i) => {
      if ((d + i) % 6 === 0) return; // a free day now and then
      const section = m.sections[0];
      const items = { nails: ['gel'], hair: d % 2 ? ['colour'] : ['cut', 'mask'], beard: ['beard'] }[section];
      const minutes = section === 'beard' ? 30 : 60;
      [60, 180].forEach((from, n) => plan.push({ day, start: open + from, who: m.key, client: people[(d * 3 + i + n * 5) % (section === 'beard' ? 2 : 6) + (section === 'beard' ? 6 : 0)], section, minutes, items, status: 'finished', paidBy: ['cash', 'card', 'transfer'][(d + n) % 3], answer: (d + n) % 2 ? 'yes' : null }));
    });
  }
  // extra time: one the customer confirmed (waits for the owner), one not confirmed yet, one approved
  const late = [
    { d: 1, who: 'noor', client: 'maryam', section: 'nails', items: ['gel'], minutes: 60, over: 45, answer: 'yes' },
    { d: 2, who: 'huda', client: 'layla', section: 'hair', items: ['colour'], minutes: 90, over: 70, answer: null },
    { d: 3, who: 'salma', client: 'reem', section: 'nails', items: ['gel'], minutes: 60, over: 30, answer: 'yes', state: 'approved' },
  ];
  for (const x of late) plan.push({ ...x, day: addDaysKey(today, -x.d), start: close - 30, status: 'finished', paidBy: 'card', end: close + x.over });

  const bookings = [];
  const passes = [];
  const slots = [];
  const extras = [];
  for (const v of plan) {
    const m = team.find((x) => x.key === v.who);
    if (!m || !sections.includes(v.section) || v.start < 0 || v.start + v.minutes > 1440) continue;
    const code = newCode();
    const items = v.items.map(item);
    const sold = v.sold ? [item(v.sold)] : [];
    const colour = v.stock ? by[v.stock] : null;
    const done = v.status === 'finished';
    const began = v.start + (v.end ? 0 : 6);
    const end = v.end || v.start + v.minutes - 5;
    const moments = {
      ...(v.status !== 'booked' ? { arrivedAt: moment(v.day, v.status === 'arrived' ? base - 4 : v.start - 3) } : {}),
      ...(['working', 'finished'].includes(v.status) ? { startedAt: moment(v.day, began) } : {}),
      ...(done ? { finishedAt: moment(v.day, end) } : {}),
    };
    const totalBaisa = [...items, ...sold].reduce((s, x) => s + x.priceBaisa, 0);
    const work = [...items.map((x) => (lang === 'en' ? x.name : x.nameAr)), colour ? word(colour) : null, ...sold.map((x) => (lang === 'en' ? x.name : x.nameAr))].filter(Boolean).join(' · ');
    const b = {
      clientId: idOf(v.client, 'c'), clientName: word(by[v.client]), clientPhone: phone(v.client), lang,
      section: v.section, items, staffUid: m.uid, staffName: m.name, dayKey: v.day, time: toHm(v.start), minutes: v.minutes,
      status: v.status, confirmed: v.confirmed === true || v.status !== 'booked', source: v.source || 'whatsapp', note: '',
      choice: colour ? word(colour) : '', stockId: v.stock ? idOf(v.stock, 'i') : null, visitId: null, offerId: null, ...moments,
      ...(done ? { finishedBy: uid(), work, used: colour ? [{ stockId: idOf(v.stock, 'i'), name: colour.en, nameAr: colour.ar, unit: colour.unit, qty: colour.perVisit }] : [], sold, totalBaisa, paidBy: v.paidBy } : {}),
      ...demo, ...created(),
    };
    bookings.push([at('bookings', code), b]);
    passes.push([pass(code), {
      name: b.clientName, section: b.section, dayKey: b.dayKey, time: b.time, status: b.status, lang, choice: b.choice, staffName: b.staffName, ...moments,
      ...(done ? { work, totalBaisa } : {}),
      ...(done && v.answer ? { answer: v.answer, answerAt: moment(v.day, end + 4), answerBy: 'public', ...(v.rating ? { rating: v.rating } : {}) } : {}),
      ...demo, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }]);
    if (v.day === today) for (const s of slotIds(b)) slots.push([at('slots', s), { bookingId: code, at: serverTimestamp(), by: uid() }]);
    if (v.state) extras.push([at('extras', code), { uid: m.uid, dayKey: v.day, minutes: v.over, status: v.state, ...demo, at: serverTimestamp(), by: uid() }]);
  }
  await run([...bookings, ...passes]);
  await run([...slots, ...extras], 8); // the rules look at another document for each of these

  // attendance: who was here, who came late, who is missing now
  const sign = demoMode ? { fixedBy: null } : { fixedBy: uid(), fixNote: lang === 'en' ? 'Sample' : 'مثال' };
  const days = [];
  for (let d = 0; d <= 12; d += 1) {
    const key = addDaysKey(today, -d);
    team.forEach((m, i) => {
      if ((d && (d + i) % 6 === 0) || (!d && m.key === 'yousuf')) return;
      const inMin = open + (d === 0 && m.key === 'salma' ? 24 : (i * 7 + d * 5) % 9 === 0 ? 18 : -4 + (i % 3));
      const over = late.find((x) => x.d === d && x.who === m.key)?.over || 0;
      days.push([at('attendance', `${m.uid}_${key}_1`), { uid: m.uid, name: m.name, dayKey: key, inAt: moment(key, Math.max(0, inMin)), inPlace: null, outAt: d ? moment(key, close + over + 2) : null, outPlace: null, ...sign, ...demo, ...created() }]);
    });
  }
  const month = monthOf(today);
  const order = (key, client, status, source) => [at('orders', newId('o')), { clientId: idOf(client, 'c'), clientName: word(by[client]), clientPhone: phone(client), productId: idOf(key, 'p'), name: by[key].en, nameAr: by[key].ar, qty: 1, priceBaisa: omrBaisa(by[key].price), status, source, dayKey: today, ...demo, ...created() }];
  await run([
    ...days,
    ...team.map((m) => [at('pay', m.uid), { uid: m.uid, baseBaisa: omrBaisa(m.base), ratePct: m.pct, extraBaisaPerHour: omrBaisa(m.hour), updatedAt: serverTimestamp(), updatedBy: uid() }]),
    ...team.slice(0, 1).map((m) => [at('payments', newId('y')), { uid: m.uid, month, kind: 'advance', amountBaisa: 20000, note: '', ...demo, at: serverTimestamp(), by: uid() }]),
    ...(sections.includes('nails') ? [order('oil', 'maryam', 'new', 'whatsapp')] : []),
    ...(sections.includes('hair') ? [order('serum', 'fatma', 'ready', 'instagram')] : []),
  ]);

  // conversations from every place, and one offer
  const talk = (id, channel, client, handle, ago, lines) => {
    const last = lines.at(-1);
    const unread = last.from === 'customer' ? lines.length - 1 - lines.findLastIndex((x) => x.from === 'salon') : 0;
    const when = (n) => Timestamp.fromDate(new Date(now.getTime() - (ago + (lines.length - 1 - n) * 2) * MIN));
    return [
      [at('chats', id), { channel, clientId: client ? idOf(client, 'c') : null, name: client ? word(by[client]) : handle, handle, lastText: last.text, lastFrom: last.from, lastAt: when(lines.length - 1), unread, windowUntil: Timestamp.fromDate(new Date(now.getTime() + 20 * 60 * MIN)), ...demo, ...created() }],
      ...lines.map((x, n) => [doc(db, 'salons', salonId, 'chats', id, 'messages', newId('m')), { from: x.from, text: x.text, kind: 'text', ...(x.from === 'salon' ? { status: 'read' } : {}), ...demo, at: when(n), ...(x.from === 'salon' ? { by: uid() } : {}) }]),
    ];
  };
  const say = (ar, en, from = 'customer') => ({ from, text: lang === 'en' ? en : ar });
  await run([
    ...talk(`wa_${phone('reem').slice(1)}`, 'whatsapp', 'reem', phone('reem'), 38, [say('شكراً! وصلت للتو', 'Thank you! I just arrived')]),
    ...talk(`wa_${phone('maryam').slice(1)}`, 'whatsapp', 'maryam', phone('maryam'), 7, [say('السلام عليكم', 'Hello'), say('هل عندكم زيت للأظافر؟ أريد واحداً', 'Do you have nail oil? I would like one')]),
    ...talk('ig_sample_sara', 'instagram', 'sara', 'sara.sample', 12, [say('كم سعر صبغة الشعر؟', 'How much is hair colour?')]),
    ...talk('fb_sample_khalid', 'facebook', 'khalid', 'Khalid Sample', 95, [say('هل يوجد موعد لتشذيب اللحية اليوم؟', 'Is there a time for a beard trim today?'), say('نعم، حجزناه لك. نراك اليوم.', 'Yes, we booked it for you. See you today.', 'salon'), say('ممتاز', 'Great')]),
  ]);
  const offerId = newId('f');
  const section = sections.includes('nails') ? 'nails' : sections[0];
  const offer = { title: '20% off this week', titleAr: 'خصم 20% هذا الأسبوع', text: 'Book your visit and get 20% off.', textAr: 'احجزي موعدك واحصلي على خصم 20%.', section, discountPct: 20, from: today, to: addDaysKey(today, 6) };
  await run([
    // in a real salon the sample offer stays switched off and never reaches the website
    [at('offers', offerId), { ...offer, active: demoMode, ...demo, ...created() }],
    ...(demoMode ? [[doc(db, 'publicSalons', salonId, 'offers', offerId), { ...offer, updatedAt: serverTimestamp(), updatedBy: uid() }]] : []),
  ]);
  if (demoMode) {
    // the demo has no website visitors: one booking request waits in the inbox
    const id = newCode();
    await run([
      [at('requests', id), { section: 'hair', params: {}, customerName: word(by.omar), customerPhone: phone('omar'), note: '', preferredDate: `${addDaysKey(today, 1)} 17:00`, status: 'new', lang, createdAt: serverTimestamp(), createdBy: 'public' }],
      [pass(id), { name: word(by.omar), section: 'hair', dayKey: addDaysKey(today, 1), time: '17:00', status: 'requested', lang, choice: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }],
    ]);
  }
}
