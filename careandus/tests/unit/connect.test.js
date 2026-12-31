// Small things between the parts: barcodes, the stock file, offers that Meta could not deliver, and the owner's day.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/firebase.js', () => ({ db: null, auth: { currentUser: null }, demoMode: false, usingEmulators: false, projectId: 'x' }));
const { readCode } = await import('../../src/services/salon/bookings.js');
const { validateStock } = await import('../../src/reports/csv.js');
const L = await import('../../src/salon/logic.js');
const { auditWords } = await import('../../src/salon/audit.js');
const schema = await import('../../src/services/schema.js');
const en = JSON.parse(readFileSync('src/lib/i18n/en.json', 'utf8'));

describe('the barcode', () => {
  it('reads the link in the code, a typed code, and nothing else', () => {
    expect(readCode('https://careandus-19cf3.web.app/b/salon-1/DM56WMCK')).toEqual({ salonId: 'salon-1', code: 'DM56WMCK' });
    expect(readCode('https://careandus-19cf3.web.app/b/salon-1/DM56WMCK?lang=ar')).toEqual({ salonId: 'salon-1', code: 'DM56WMCK' });
    expect(readCode(' dm56 wmck ')).toEqual({ salonId: null, code: 'DM56WMCK' });
    for (const x of ['', null, 'DM56WMC', 'DM56WMC0', 'https://example.com/b/salon-1/DM56WMCKX', '6291041500213']) expect(readCode(x), String(x)).toBeNull();
  });
});

describe('the stock file', () => {
  const head = 'name,nameAr,service,unit,qty,perVisit,lowAt,hex\n';
  it('the template in the app is valid', () => {
    const r = validateStock(readFileSync('public/templates/stock-template.csv', 'utf8'));
    expect(r.error).toBeUndefined();
    expect(r.invalid).toEqual([]);
  });
  it('says for each line what is wrong and keeps the good ones', () => {
    const r = validateStock(`${head}Classic red,أحمر,nails,ml,120,4,20,#B3203F\n,,nails,ml,1,1,1,\nTowel,,spa,pc,1,1,1,\nGel,,nails,cup,1,1,1,\nOil,,hair,ml,-5,1,1,\nMask,,hair,g,5,0,1,\nWax,,,g,5,1,1,red`);
    expect(r.valid).toEqual([{ name: 'Classic red', nameAr: 'أحمر', service: 'nails', section: 'nails', unit: 'ml', qty: 120, perVisit: 4, lowAt: 20, hex: '#B3203F' }]);
    expect(r.invalid.map((x) => x.reasons)).toEqual([['csv.err.name'], ['csv.err.section'], ['csv.err.unit'], ['csv.err.number'], ['csv.err.number'], ['csv.err.hex']]);
  });
  it('a file with other columns is refused as a whole', () => {
    expect(validateStock('product,amount\nx,1')).toMatchObject({ error: 'header', valid: [] });
  });
});

it('an offer that Meta could not deliver is offered again by hand, a delivered one never', () => {
  const clients = ['a', 'b', 'c'].map((id) => ({ id, phone: '+96890000000', offersOk: true }));
  const sends = [{ offerId: 'o', clientId: 'a', status: 'failed' }, { offerId: 'o', clientId: 'b', status: 'sent' }];
  expect(L.offerQueue(clients, sends, 'o').map((c) => c.id)).toEqual(['a', 'c']);
});

it('the owner is never late', () => {
  const r = { dayKey: '2026-12-30', inAt: new Date('2026-12-30T12:00:00+04:00') };
  const settings = { openFrom: '10:00', openTo: '22:00' };
  expect(L.lateMinutes({ uid: 'x', role: 'stylist' }, r, settings)).toBe(120);
  expect(L.lateMinutes({ uid: 'x', role: 'owner' }, r, settings)).toBe(0);
});

it('every action in the change log has plain words', () => {
  const files = readdirSync('src', { recursive: true }).filter((f) => /\.jsx?$/.test(f)).map((f) => readFileSync(`src/${f}`, 'utf8'));
  const actions = files.flatMap((s) => [...s.matchAll(/logAudit\([\w.]+,\s*'([\w.]+)'/g)].map((m) => m[1]));
  expect(actions.length).toBeGreaterThan(30);
  const lists = { booking: schema.BOOKING_STATUS, order: schema.ORDER_STATUS, stock: schema.MOVE_REASONS, payment: schema.PAYMENT_KINDS, extra: schema.EXTRA_STATUS };
  for (const [thing, verbs] of Object.entries(lists)) actions.push(...verbs.map((v) => `${thing}.${v}`));
  expect(actions.filter((a) => auditWords(a).some((k) => !en[k]))).toEqual([]);
});
