import { describe, expect, it } from 'vitest';
import * as L from '../../src/salon/logic.js';
import { count, duration } from '../../src/salon/words.js';

const muscat = (day, hm) => new Date(`${day}T${hm}:00+04:00`);
const D = '2026-12-30'; // a Wednesday
const settings = { openFrom: '10:00', openTo: '22:00' };
const sara = { uid: 'sara', active: true, sections: ['nails', 'hair'] };
const visit = (over = {}) => ({ id: 'AAAA2222', clientName: 'Maryam', staffUid: 'sara', section: 'nails', dayKey: D, time: '10:00', minutes: 60, status: 'booked', stockId: 'red', items: [], sold: [], ...over });

describe('numbers people type', () => {
  it('reads English and Arabic digits, refuses everything else', () => {
    expect(L.num('12.5')).toBe(12.5);
    expect(L.num('١٢٫٥')).toBe(12.5);
    expect(L.toBaisa('4,250')).toBe(4250);
    for (const x of ['', '-3', '1.2345', 'ten', '1e5', '12345678']) expect(L.num(x)).toBeNaN();
    expect(L.int('3')).toBe(3);
    expect(L.int('3.5')).toBeNaN();
  });
  it('writes money in both languages without rounding away a baisa', () => {
    expect(L.money(4500, 'en')).toBe('OMR 4.500');
    expect(L.money(12000, 'en')).toBe('OMR 12');
    expect(L.money(1234567, 'en')).toBe('OMR 1,234.567');
    expect(L.money(1234000, 'en')).toBe('OMR 1,234');
    expect(L.money(-4500, 'ar')).toBe('−4.500 ر.ع.');
    expect(L.money(0, 'en')).toBe('OMR 0');
  });
  it('sums prices exactly', () => {
    expect(L.omrBaisa(0.1) + L.omrBaisa(0.2)).toBe(300);
  });
});

describe('the calendar', () => {
  it('has half hours of the opening time, also past midnight', () => {
    expect(L.dayTimes('10:00', '12:00')).toEqual(['10:00', '10:30', '11:00', '11:30']);
    const late = L.dayTimes('20:00', '01:00');
    expect(late[0]).toBe('00:00');
    expect(late.at(-1)).toBe('23:30');
    expect(late).toHaveLength(10);
  });
  it('a visit of 90 minutes fills three rows', () => {
    expect(L.slotTimes('10:00', 90)).toEqual(['10:00', '10:30', '11:00']);
    expect(L.slotIds(visit({ minutes: 45 }))).toEqual([`sara_${D}_1000`, `sara_${D}_1030`]);
    expect(L.slotTimes('23:30', 90)).toEqual(['23:30']);
  });
  it('knows weekday, month and days off', () => {
    expect(L.weekday(D)).toBe(3);
    expect(L.monthDays('2026-02')).toEqual(['2026-02-01', '2026-02-28']);
    expect(L.addMonths('2026-12', 1)).toBe('2027-01');
    expect(L.isOff({ offDays: [3] }, D)).toBe(true);
    expect(L.isOff({ offDates: [D] }, D)).toBe(true);
    expect(L.works(sara, 'beard', D)).toBe(false);
  });
  it('offers only free times inside the hours of the person', () => {
    const free = L.freeTimes([visit()], { ...sara, workFrom: '10:00', workTo: '13:00' }, D, 60, settings);
    expect(free).toEqual(['11:00', '11:30', '12:00']);
    expect(L.freeTimes([visit({ status: 'cancelled' })], { ...sara, workTo: '11:00' }, D, 60, settings)).toEqual(['10:00']);
    expect(L.freeTimes([], sara, D, 60, settings, { after: '20:45' })).toEqual(['21:00']);
  });
  it('says why a booking cannot be saved', () => {
    const ctx = { staff: [{ ...sara, offDates: ['2026-12-31'] }], bookings: [visit()], settings, today: D };
    const ask = (o) => L.checkVisit(visit({ time: '12:00', ...o }), ctx);
    expect(ask({})).toEqual({});
    expect(ask({ time: '10:30' })).toEqual({ time: 'salon.err_taken' });
    expect(ask({ time: '21:30' })).toEqual({ time: 'salon.err_hours' });
    expect(ask({ dayKey: '2026-12-31' })).toEqual({ staffUid: 'salon.err_off' });
    expect(ask({ dayKey: '2026-12-29' })).toEqual({ dayKey: 'salon.err_day' });
    expect(ask({ section: 'beard' })).toEqual({ staffUid: 'salon.err_section' });
    expect(ask({ clientName: ' ', staffUid: '' })).toEqual({ clientName: 'salon.err_name', staffUid: 'salon.err_staff' });
    expect(L.checkVisit(visit(), { ...ctx, ignore: 'AAAA2222' })).toEqual({});
  });
  it('finds the same customer by phone, then by name without a phone', () => {
    const list = [{ id: 'a', displayName: 'Maryam', phone: '+96891111111' }, { id: 'b', displayName: 'Huda' }];
    expect(L.sameClient(list, { name: 'X', phone: '+96891111111' }).id).toBe('a');
    expect(L.sameClient(list, { name: 'huda ' }).id).toBe('b');
    expect(L.sameClient(list, { name: 'Maryam' })).toBeNull();
    expect(L.wantedTime('2027-01-05 17:30')).toEqual({ dayKey: '2027-01-05', time: '17:30' });
    expect(L.wantedTime('next week')).toEqual({ dayKey: '', time: '' });
  });
});

describe('stock', () => {
  const red = { id: 'red', section: 'nails', unit: 'ml', qty: 10, perVisit: 4, lowAt: 12, active: true };
  const gloves = { id: 'gloves', section: null, unit: 'pc', qty: 100, perVisit: 2, lowAt: 20, active: true };
  it('counts in visits and warns before a booked colour runs out', () => {
    expect(L.visitsLeft(red)).toBe(2);
    expect(L.stockState(red, [])).toBe('low');
    expect(L.stockState({ ...red, qty: 50 }, [])).toBe('ok');
    expect(L.stockState({ ...red, qty: 3 }, [])).toBe('out');
    const three = [visit(), visit({ id: 'B' }), visit({ id: 'C' })];
    expect(L.needOf(red, three)).toBe(12);
    expect(L.stockState(red, three)).toBe('short');
    expect(L.needOf(gloves, three)).toBe(6);
  });
  it('never offers a finished colour and never takes more than there is', () => {
    expect(L.offered([{ ...red, qty: 3 }, gloves], 'nails')).toEqual([]);
    expect(L.defaultUse(visit(), [{ ...red, qty: 3 }, gloves]).map((u) => [u.stockId, u.qty])).toEqual([['red', 3], ['gloves', 2]]);
  });
  it('keeps ordered pieces away from others', () => {
    const p = { id: 'oil', onShelf: 3 };
    expect(L.freePieces(p, [{ productId: 'oil', status: 'ready', qty: 2 }, { productId: 'oil', status: 'done', qty: 1 }])).toBe(1);
    expect(L.freePieces({ id: 'x', onShelf: null }, [])).toBeNull();
  });
});

describe('money of the visit and the day', () => {
  const items = [{ priceBaisa: 12000 }, { priceBaisa: 3000 }];
  const sold = [{ priceBaisa: 4500, qty: 2 }];
  it('an offer lowers services, not products', () => {
    expect(L.visitTotal({ items, sold, discountPct: 20 })).toEqual({ services: 12000, products: 9000, total: 21000 });
  });
  it('a day adds visits and picked-up products', () => {
    const b = [visit({ status: 'finished', totalBaisa: 21000, paidBy: 'cash' }), visit({ id: 'B', status: 'booked' })];
    const o = [{ status: 'done', dayKey: D, qty: 1, priceBaisa: 4500, paidBy: 'card' }, { status: 'ready', dayKey: D, qty: 1, priceBaisa: 9 }];
    expect(L.dayMoney(b, o, D)).toEqual({ total: 25500, cash: 21000, card: 4500, transfer: 0, visits: 1 });
  });
});

describe('attendance and extra time', () => {
  it('measures the way to the salon', () => {
    const m = L.metres({ latitude: 23.6, longitude: 58.5 }, { latitude: 23.601, longitude: 58.5 });
    expect(Math.round(m)).toBe(111);
  });
  it('late counts after five minutes, never on a day off', () => {
    const r = { dayKey: D, inAt: muscat(D, '10:20') };
    expect(L.lateMinutes(sara, r, settings)).toBe(20);
    expect(L.lateMinutes(sara, { ...r, inAt: muscat(D, '10:04') }, settings)).toBe(0);
    expect(L.lateMinutes({ ...sara, offDays: [3] }, r, settings)).toBe(0);
    expect(L.workedMinutes({ inAt: muscat(D, '10:00'), outAt: muscat(D, '18:30') })).toBe(510);
  });
  const done = (from, to, over = {}) => visit({ status: 'finished', startedAt: muscat(D, from), finishedAt: muscat(D, to), ...over });
  it('comes only from visits, only the minutes after the shift', () => {
    expect(L.extraMinutes(done('20:00', '21:30'), sara, settings)).toBe(0);
    expect(L.extraMinutes(done('21:30', '22:45'), sara, settings)).toBe(45);
    expect(L.extraMinutes(done('22:15', '23:00'), sara, settings)).toBe(45);
    expect(L.extraMinutes(done('12:00', '13:00'), { ...sara, offDays: [3] }, settings)).toBe(60);
    expect(L.extraMinutes(visit(), sara, settings)).toBe(0);
  });
  it('a shift past midnight ends on the next day', () => {
    const late = { openFrom: '16:00', openTo: '01:00' };
    const b = visit({ status: 'finished', startedAt: muscat('2026-12-31', '00:30'), finishedAt: muscat('2026-12-31', '01:40') });
    expect(L.shiftAt(sara, b.startedAt, late).key).toBe(D);
    expect(L.extraMinutes(b, sara, late)).toBe(40);
  });
  it('waits for the customer, then for the owner', () => {
    const b = done('21:30', '22:45');
    const list = (passes, extras = []) => L.extraList({ bookings: [b], staff: [sara], passes, extras, settings })[0].state;
    expect(list([])).toBe('unproved');
    expect(list([{ id: b.id, answer: 'no' }])).toBe('unproved');
    expect(list([{ id: b.id, answer: 'yes' }])).toBe('waiting');
    expect(list([{ id: b.id, answer: 'yes' }], [{ id: b.id, status: 'approved' }])).toBe('approved');
  });
});

describe('salary', () => {
  it('base + share + approved extra + bonus - deduction - paid before', () => {
    const p = L.payOf({
      uid: 'sara',
      pay: { baseBaisa: 200000, ratePct: 10, extraBaisaPerHour: 2000 },
      bookings: [visit({ status: 'finished', totalBaisa: 21000, sold: [{ priceBaisa: 9000 }] }), visit({ status: 'finished', totalBaisa: 8000 }), visit({ status: 'finished', staffUid: 'nora', totalBaisa: 99000 })],
      extras: [{ uid: 'sara', status: 'approved', minutes: 45 }, { uid: 'sara', status: 'refused', minutes: 300 }],
      payments: [{ uid: 'sara', kind: 'advance', amountBaisa: 50000 }, { uid: 'sara', kind: 'bonus', amountBaisa: 5000 }, { uid: 'nora', kind: 'advance', amountBaisa: 1 }],
    });
    expect(p).toMatchObject({ visits: 2, sales: 20000, share: 2000, extraMin: 45, extra: 1500, earned: 208500, due: 158500 });
  });
  it('is zero for a person without anything', () => {
    expect(L.payOf({ uid: 'x', pay: null, bookings: [], extras: [], payments: [] }).due).toBe(0);
  });
});

describe('offers and alerts', () => {
  it('an offer runs from its first to its last day', () => {
    const o = { from: '2026-12-30', to: '2027-01-02', active: true };
    expect(['2026-12-29', '2026-12-30', '2027-01-02', '2027-01-03'].map((d) => L.offerRuns(o, d))).toEqual([false, true, true, false]);
  });
  it('goes to people who said yes, have a number and did not get it', () => {
    const clients = [{ id: 'a', phone: '+1', offersOk: true }, { id: 'b', phone: '+2', offersOk: true }, { id: 'c', phone: '+3' }, { id: 'd', offersOk: true }];
    expect(L.offerQueue(clients, [{ offerId: 'f', clientId: 'b' }], 'f').map((c) => c.id)).toEqual(['a']);
  });
  it('lists what needs a person, the waiting customer first', () => {
    const now = muscat(D, '12:00');
    const a = L.alerts({
      today: D, now,
      chats: [{ id: 'wa_1', unread: 2, lastAt: muscat(D, '11:40') }],
      requests: [{ id: 'R', status: 'new' }],
      // the red one is not enough for the booked visit (its own line), the wipes are just low
      stock: [{ id: 'red', section: 'nails', qty: 3, perVisit: 4, lowAt: 8, active: true }, { id: 'wipes', section: null, qty: 9, perVisit: 1, lowAt: 10, active: true }],
      bookings: [visit()],
      attendance: [{ id: 'x', dayKey: '2026-12-29', inAt: muscat('2026-12-29', '10:00') }],
      extras: [{ id: 'E', state: 'waiting' }, { id: 'F', state: 'unproved' }],
    });
    expect(a.map((x) => x.kind)).toEqual(['chat', 'request', 'short', 'confirm', 'noout', 'extra', 'low']);
    expect(a[0]).toMatchObject({ minutes: 20, hot: true });
  });
});

describe('counted words', () => {
  it('Arabic changes with the number', () => {
    expect([1, 2, 5, 11, 103].map((n) => count('ar', 'visit', n))).toEqual(['زيارة واحدة', 'زيارتان', '5 زيارات', '11 زيارة', '103 زيارات']);
    expect(count('en', 'visit', 1)).toBe('1 visit');
    expect(duration('en', 75)).toBe('1 h 15 min');
    expect(duration('ar', 40)).toBe('40 د');
  });
});
