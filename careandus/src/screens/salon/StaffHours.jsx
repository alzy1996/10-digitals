// Working hours and days off of one person. A day off is refused while visits are booked on it.
import { useState } from 'react';
import Chip from '../../components/Chip.jsx';
import Icon from '../../components/Icon.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useSalon } from '../../hooks/useSalon.jsx';
import { hoursOf, isOpen, weekday } from '../../salon/logic.js';
import { addDaysKey } from '../../lib/time.js';
import { dayName } from './parts.jsx';
import { TimeSelect } from './TimeSelect.jsx';

export default function StaffHours({ member, onChange }) {
  const { t, lang } = useT();
  const app = useApp();
  const { bookings, today } = useSalon();
  const snack = useSnackbar();
  const [date, setDate] = useState('');
  const h = hoursOf(member, app.settings);
  const days = member.offDays || [];
  const dates = (member.offDates || []).filter((d) => d >= today).sort();
  const booked = (test) => bookings.some((b) => b.staffUid === member.uid && b.dayKey >= today && isOpen(b) && test(b.dayKey));
  const refuse = () => snack.show({ message: t('staff.offTaken', { name: member.name }), tone: 'risk' });

  const toggleDay = (n) => {
    if (days.includes(n)) onChange({ offDays: days.filter((x) => x !== n) });
    else if (booked((key) => weekday(key) === n)) refuse();
    else onChange({ offDays: [...days, n].sort() });
  };
  const addDate = () => {
    if (!date || date < today || dates.includes(date)) return;
    if (booked((key) => key === date)) return refuse();
    onChange({ offDates: [...dates, date].sort().slice(0, 120) });
    setDate('');
  };
  // seven days in a row starting today give the seven names
  const week = Array.from({ length: 7 }, (_, i) => addDaysKey(today, i)).map((key) => ({ n: weekday(key), key })).sort((a, b) => a.n - b.n);

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="label mb-2">{t('staff.hours')}</div>
      <div className="mb-4 flex items-center gap-2">
        <TimeSelect label={`${t('staff.hours')} 1`} value={h.from} onChange={(workFrom) => onChange({ workFrom, workTo: h.to })} />
        <span aria-hidden="true" className="text-ink2">–</span>
        <TimeSelect label={`${t('staff.hours')} 2`} value={h.to} onChange={(workTo) => onChange({ workTo, workFrom: h.from })} />
      </div>
      <div className="label mb-2">{t('staff.offDays')}</div>
      <div className="mb-4 flex flex-wrap gap-2">
        {week.map((d) => <Chip key={d.n} selected={days.includes(d.n)} aria-pressed={days.includes(d.n)} onClick={() => toggleDay(d.n)}>{dayName(d.key, lang, { weekday: 'short' })}</Chip>)}
      </div>
      <label className="label mb-2 block" htmlFor={`off-${member.uid}`}>{t('staff.offDates')}</label>
      <div className="flex flex-wrap items-center gap-2">
        <input id={`off-${member.uid}`} type="date" className="field !w-auto" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
        <Chip icon="plus" disabled={!date} onClick={addDate}>{t('staff.addOff')}</Chip>
        {dates.map((d) => (
          <button key={d} type="button" className="press inline-flex min-h-tap items-center gap-2 rounded-full bg-surface2 px-4 text-[15px]" aria-label={`${t('common.remove')} ${dayName(d, lang)}`} onClick={() => onChange({ offDates: dates.filter((x) => x !== d) })}>
            {dayName(d, lang)} <Icon name="close" size={16} />
          </button>
        ))}
      </div>
    </div>
  );
}
