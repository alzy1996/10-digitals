// Counted words. Arabic changes the word with the number: 1, 2, 3 to 10, 11 and more.
const W = {
  visit: [['visit', 'visits'], ['زيارة واحدة', 'زيارتان', 'زيارات', 'زيارة']],
  booking: [['booking', 'bookings'], ['حجز واحد', 'حجزان', 'حجوزات', 'حجزاً']],
  minute: [['minute', 'minutes'], ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة']],
  hour: [['hour', 'hours'], ['ساعة', 'ساعتان', 'ساعات', 'ساعة']],
  day: [['day', 'days'], ['يوم واحد', 'يومان', 'أيام', 'يوماً']],
  customer: [['customer', 'customers'], ['عميل واحد', 'عميلان', 'عملاء', 'عميلاً']],
  piece: [['piece', 'pieces'], ['قطعة واحدة', 'قطعتان', 'قطع', 'قطعة']],
  item: [['item', 'items'], ['صنف واحد', 'صنفان', 'أصناف', 'صنفاً']],
};

export function count(lang, word, n) {
  const [en, ar] = W[word];
  if (lang !== 'ar') return `${n} ${n === 1 ? en[0] : en[1]}`;
  if (n === 1) return ar[0];
  if (n === 2) return ar[1];
  const tail = Math.abs(n) % 100;
  return `${n} ${tail > 2 && tail < 11 ? ar[2] : ar[3]}`;
}

/** 75 = "1 h 15 min", 40 = "40 min". */
export function duration(lang, minutes) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  const ar = lang === 'ar';
  return [h ? `${h} ${ar ? 'س' : 'h'}` : '', m || !h ? `${m} ${ar ? 'د' : 'min'}` : ''].filter(Boolean).join(' ');
}

const UNIT = { ml: ['ml', 'مل'], g: ['g', 'غ'], pc: ['pcs', 'قطعة'] };
export const unit = (lang, u) => UNIT[u]?.[lang === 'ar' ? 1 : 0] || '';
export const amount = (lang, qty, u) => `${Math.max(0, qty)} ${unit(lang, u)}`;
