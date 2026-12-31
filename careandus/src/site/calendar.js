// Month grid for the website calendar. Pure functions, no libraries.
// Each language keeps its own convention, and the marked (crimson) day always ends up on the left edge:
// English weeks run Sunday to Saturday with Sunday marked, Arabic weeks run Saturday to Friday with Friday marked.
export const WEEK = { en: { first: 0, marked: 0 }, ar: { first: 6, marked: 5 } };

export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Today in the salon's time zone, whatever the visitor's phone is set to. */
export function todayIn(timeZone, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Weeks of a month: [{ key, day, out, marked }] in rows of seven, starting on the language's first weekday. */
export function monthGrid(year, month, lang) {
  const w = WEEK[lang] || WEEK.en;
  const first = new Date(year, month, 1);
  const lead = (first.getDay() - w.first + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  const rows = [];
  for (let i = 0; i < cells; i++) {
    const d = new Date(year, month, 1 - lead + i);
    if (i % 7 === 0) rows.push([]);
    rows[rows.length - 1].push({ key: dayKey(d), day: d.getDate(), out: d.getMonth() !== first.getMonth(), marked: d.getDay() === w.marked });
  }
  return rows;
}

/** One-letter (Arabic: short) weekday names in display order. */
export function weekdayHeads(lang) {
  const w = WEEK[lang] || WEEK.en;
  const f = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { weekday: lang === 'ar' ? 'short' : 'narrow' });
  const long = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { weekday: 'long' });
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2023, 0, 1 + ((w.first + i) % 7)); // 1 January 2023 is a Sunday
    return { head: f.format(d).replace(/^ال/, ''), full: long.format(d), marked: d.getDay() === w.marked };
  });
}
