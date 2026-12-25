// The public website: calendar grid, booking form checks and the WhatsApp message.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/firebase.js', () => ({ db: {}, auth: { currentUser: null }, demoMode: false, usingEmulators: true, projectId: 'demo-careandus', getAppCheckToken: async () => null }));

const saved = [];
const salons = []; // the public profiles in the database
vi.mock('firebase/firestore', async (original) => ({
  ...(await original()),
  collection: () => ({}),
  query: () => ({}),
  limit: () => ({}),
  doc: () => ({}),
  setDoc: async (_ref, data) => { saved.push(data); },
  getDocsFromServer: async () => ({ docs: salons.slice(0, 2).map(({ id, ...data }) => ({ id, data: () => data })) }),
  serverTimestamp: () => 'now',
}));

const { dayKey, fromKey, monthGrid, todayIn, weekdayHeads } = await import('../../src/site/calendar.js');
const { bookingText, checkBooking, niceDay, openChat, TIMES, waLink } = await import('../../src/site/booking.js');
const { translate } = await import('../../src/lib/i18n/useT.js');
const { sendRequest } = await import('../../src/services/requests.js');
const { siteSalon, siteSalonId, visiting } = await import('../../src/site/salon.js');

const t = (lang) => (key, vars) => translate(lang, key, vars);
const form = (over = {}) => ({ name: 'Test Client', phone: '9123 4567', day: '2027-01-05', time: '17:30', code: '', service: 'nails', guests: '1', note: '', ...over });

describe('website calendar', () => {
  it('English weeks start on Sunday with Sunday marked, Arabic weeks on Saturday with Friday marked', () => {
    for (const [lang, first, marked] of [['en', 0, 0], ['ar', 6, 5]]) {
      const rows = monthGrid(2026, 11, lang);
      for (const row of rows) {
        expect(row).toHaveLength(7);
        expect(fromKey(row[0].key).getDay()).toBe(first);
        expect(row.filter((d) => d.marked).map((d) => fromKey(d.key).getDay())).toEqual([marked]);
      }
      expect(weekdayHeads(lang).map((h) => h.marked)).toEqual(rows[0].map((d) => d.marked));
    }
  });

  it('shows every day of the month once and pads with the neighbours', () => {
    for (let month = 0; month < 12; month++) {
      const days = monthGrid(2028, month, 'ar').flat();
      const own = days.filter((d) => !d.out);
      expect(own.map((d) => d.day)).toEqual(Array.from({ length: new Date(2028, month + 1, 0).getDate() }, (_, i) => i + 1));
      expect(new Set(days.map((d) => d.key)).size).toBe(days.length);
    }
  });

  it('a day key survives the round trip and today follows the salon, not the phone', () => {
    expect(dayKey(fromKey('2026-02-28'))).toBe('2026-02-28');
    const late = new Date('2026-12-24T21:30:00Z'); // 01:30 on the 25th in Muscat
    expect(todayIn('Asia/Muscat', late)).toBe('2026-12-25');
    expect(todayIn('Europe/London', late)).toBe('2026-12-24');
  });
});

describe('website booking', () => {
  it('accepts a complete form and names every field that is wrong', () => {
    expect(checkBooking(form(), '2027-01-05')).toEqual({});
    expect(Object.keys(checkBooking(form({ name: ' ', phone: '123', day: '2027-01-04', time: '03:10' }), '2027-01-05'))).toEqual(['name', 'phone', 'day', 'time']);
    for (const key of Object.values(checkBooking(form({ name: '', phone: '', day: '', time: '' }), '2027-01-05'))) {
      for (const lang of ['ar', 'en']) expect(t(lang)(key)).not.toBe(key);
    }
  });

  it('offers half hours from 09:00 to 21:00', () => {
    expect([TIMES[0], TIMES[1], TIMES.at(-1)]).toEqual(['09:00', '09:30', '21:00']);
  });

  it('writes the message in the visitor’s language, with Latin digits, and leaves empty lines out', () => {
    for (const lang of ['ar', 'en']) {
      const text = bookingText(form({ code: 'k7m2', note: 'Left hand first' }), t(lang), lang);
      expect(text).toContain('Test Client');
      expect(text).toContain('K7M2');
      expect(text).toContain('17:30');
      expect(text).not.toMatch(/site\./);
      expect(text).not.toMatch(/[٠-٩]/);
      expect(bookingText(form(), t(lang), lang).split('\n')).toHaveLength(text.split('\n').length - 2);
    }
    expect(niceDay('2027-01-05', 'en')).toContain('5');
    expect(niceDay('', 'en')).toBe('');
  });

  it('builds a WhatsApp link with digits only; without a number WhatsApp asks for the contact', () => {
    expect(waLink('+968 9123-4567', 'a & b')).toBe('https://wa.me/96891234567?text=a%20%26%20b');
    expect(waLink('', 'x')).toBe('https://wa.me/?text=x');
  });

  it('opens WhatsApp in the tap itself, also while the salon has not answered yet', async () => {
    const open = [];
    const page = { assign: vi.fn() };
    const chat = { opener: 'site', location: { replace: vi.fn() }, document: { head: {}, body: { style: {}, textContent: '' } } };
    const browser = { open: (...a) => { open.push(a); return a[0] ? null : chat; }, location: page };
    vi.stubGlobal('window', browser);
    try {
      openChat({ whatsapp: '+96891234567' }, null, 'x');
      expect(open).toEqual([['https://wa.me/96891234567?text=x', '_blank', 'noopener']]);
      open.length = 0;
      const late = openChat(undefined, Promise.resolve({ whatsapp: '+96891234567' }), 'x', 'Opening WhatsApp');
      expect(open).toEqual([['', '_blank']]); // at once, the address follows
      expect(chat.document.body.textContent).toBe('Opening WhatsApp');
      await late;
      expect(chat.location.replace).toHaveBeenCalledWith('https://wa.me/96891234567?text=x');
      expect(chat.opener).toBe(null);
      await openChat(undefined, Promise.reject(new Error('offline')), 'x');
      expect(chat.location.replace).toHaveBeenLastCalledWith('https://wa.me/?text=x');
      await openChat(undefined, new Promise(() => {}), 'x', '', 5); // no answer at all: not longer than that
      expect(chat.location.replace).toHaveBeenCalledTimes(3);
      browser.open = () => null; // a browser inside another app
      await openChat(undefined, Promise.resolve({ whatsapp: '+96891234567' }), 'x');
      expect(page.assign).toHaveBeenCalledWith('https://wa.me/96891234567?text=x');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a booking without a look is saved for every service; a half-filled look is still refused', async () => {
    for (const section of ['hair', 'nails', 'beard']) {
      saved.length = 0;
      await sendRequest('s1', { section, customerName: 'Test Client', customerPhone: '9123 4567', preferredDate: '2027-01-05 17:30', lang: 'en' });
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ section, params: {}, customerPhone: '+96891234567', status: 'new', createdBy: 'public' });
    }
    await expect(sendRequest('s1', { section: 'nails', params: { shape: 'almond' }, customerName: 'Test Client' })).rejects.toThrow('nail-design-base');
  });
});

describe('website and salon', () => {
  it('belongs to the only salon there is, never to a guessed one, and signs no visitor in outside the demo', async () => {
    expect(await siteSalonId()).toBe('');
    expect(await siteSalon()).toBe(null);
    salons.push({ id: 's1', name: 'One', whatsapp: '+96891234567', tryAtHome: true });
    expect(await siteSalonId()).toBe('s1');
    expect(await siteSalon()).toMatchObject({ id: 's1', whatsapp: '+96891234567' });
    salons.push({ id: 's2', name: 'Two' });
    expect(await siteSalonId()).toBe('');
    expect(await siteSalon()).toBe(null);
    expect(await siteSalonId('s2')).toBe('s2'); // the salon this device works for
    vi.stubEnv('VITE_SITE_SALON', 's1');
    expect(await siteSalonId('s2')).toBe('s1'); // the setting wins
    vi.unstubAllEnvs();
    salons.length = 0;
    expect(visiting()).toBe(false);
  });
});
