// The day, one column for each person, one row for each half hour. A tap on a free place books it.
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import { Empty } from '../../components/States.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { watchBookings } from '../../services/salon/bookings.js';
import { addDaysKey, formatTime } from '../../lib/time.js';
import { byTime, dayTimes, fitsHours, hoursOf, isDayKey, isOff, isOpen, slotTimes, toMin } from '../../salon/logic.js';
import { count } from '../../salon/words.js';
import BookingSheet from './BookingSheet.jsx';
import { dayName, StatusTag } from './parts.jsx';

const ROW = 46;
const LOOK = {
  booked: 'border-line bg-surface2',
  arrived: 'border-warn bg-surface',
  working: 'border-plum bg-plum text-onplum',
  finished: 'border-ok bg-surface',
};

export default function Calendar() {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(null);
  const { today } = salon;
  const day = isDayKey(params.get('day')) ? params.get('day') : today;
  const go = (d) => setParams(d === today ? {} : { day: d }, { replace: true });
  const near = day >= addDaysKey(today, -1) && day <= addDaysKey(today, 62);
  const [far] = useLive(near ? null : (cb) => watchBookings(app.salonId, day, day, cb), [app.salonId, near, day], []);
  const list = useMemo(() => (near ? salon.bookings.filter((b) => b.dayKey === day) : far || []).filter((b) => !['cancelled', 'noshow'].includes(b.status)).sort(byTime), [near, salon.bookings, far, day]);
  const people = useMemo(() => {
    const mine = salon.team.filter((m) => m.uid === app.me?.uid && app.role === 'stylist');
    return [...mine, ...salon.team.filter((m) => !mine.includes(m))].filter((m) => (m.sections || []).length);
  }, [salon.team, app.me, app.role]);
  const times = useMemo(() => {
    const all = new Set(dayTimes(app.settings?.openFrom, app.settings?.openTo));
    for (const m of people) for (const x of dayTimes(hoursOf(m, app.settings).from, hoursOf(m, app.settings).to)) all.add(x);
    for (const b of list) for (const x of slotTimes(b.time, b.minutes)) all.add(x);
    return [...all].sort();
  }, [people, app.settings, list]);
  const week = Array.from({ length: 7 }, (_, i) => addDaysKey(day, i - (day === today ? 0 : 1)));
  const nowMin = toMin(formatTime(salon.now, 'en'));
  const rowOf = (hm) => times.indexOf(hm);

  return (
    <OwnerLayout title={t('nav.calendar')} wide actions={<button type="button" onClick={() => setSheet({ dayKey: day >= today ? day : today })} className="press grid h-12 w-12 place-items-center rounded-full bg-plum text-onplum" aria-label={t('salon.new_booking')}><Icon name="plus" /></button>}>
      <div className="mb-4 flex items-center gap-2">
        <button type="button" onClick={() => go(addDaysKey(day, -1))} className="press grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-surface" aria-label={t('salon.day_before')}><Icon name="back" className="rtl:-scale-x-100" /></button>
        <div className="no-scrollbar flex flex-1 gap-2 overflow-x-auto">
          {week.map((d) => {
            const n = near ? salon.bookings.filter((b) => b.dayKey === d && isOpen(b)).length : 0;
            return (
              <button key={d} type="button" onClick={() => go(d)} aria-pressed={d === day} className={`press min-h-[56px] min-w-[72px] flex-1 rounded-control border px-2 text-center ${d === day ? 'border-plum bg-plum text-onplum' : 'border-line bg-surface'}`}>
                <span className="block text-[13px] opacity-80">{d === today ? t('salon.today') : dayName(d, lang, { weekday: 'short' })}</span>
                <span className="num block font-semibold">{dayName(d, lang, { day: 'numeric' })}{n ? <span className="ms-1 text-[12px] font-normal opacity-75">· {n}</span> : null}</span>
              </button>
            );
          })}
        </div>
        <button type="button" onClick={() => go(addDaysKey(day, 1))} className="press grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-surface" aria-label={t('salon.day_after')}><Icon name="back" className="ltr:-scale-x-100" /></button>
      </div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg">{dayName(day, lang, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        <span className="text-sm text-ink2">{count(lang, 'visit', list.length)}</span>
      </div>

      {!people.length ? <Empty icon="users" title={t('salon.no_team')} body={t('salon.no_team_body')} action={app.isOwner ? <Button icon="users" onClick={() => navigate('/owner/staff')}>{t('nav.staff')}</Button> : null} /> : (
        <div className="overflow-auto rounded-card border border-line bg-surface" style={{ maxHeight: 'calc(100dvh - 250px)' }} data-testid="calendar">
          <div className="relative grid" style={{ gridTemplateColumns: `58px repeat(${people.length}, minmax(${people.length > 2 ? 128 : 140}px, 1fr))`, gridTemplateRows: `56px repeat(${times.length}, ${ROW}px)`, width: 'max-content', minWidth: '100%' }}>
            <div className="sticky start-0 top-0 z-20 border-b border-line bg-surface" />
            {people.map((m, c) => (
              <div key={m.uid} className="sticky top-0 z-10 flex min-w-0 flex-col justify-center border-b border-s border-line bg-surface px-3" style={{ gridColumn: c + 2, gridRow: 1 }}>
                <span className="truncate font-medium leading-tight">{m.name}</span>
                <span className="truncate text-[12px] text-ink2">{isOff(m, day) ? t('salon.day_off') : (m.sections || []).map((s) => t(`sections.${s}`)).join(' · ')}</span>
              </div>
            ))}
            {times.map((x, r) => (
              <div key={x} className={`num sticky start-0 z-10 bg-surface pe-2 pt-1 text-end text-[13px] text-ink2 ${x.endsWith(':00') ? 'border-t border-line' : ''}`} style={{ gridColumn: 1, gridRow: r + 2 }}>{x.endsWith(':00') ? x : ''}</div>
            ))}
            {people.map((m, c) => times.map((x, r) => {
              const works = !isOff(m, day) && fitsHours(m, x, 30, app.settings);
              const past = day < today || (day === today && toMin(x) + 30 <= nowMin);
              const style = { gridColumn: c + 2, gridRow: r + 2 };
              const line = x.endsWith(':00') ? 'border-t border-line' : 'border-t border-dashed border-line/60';
              return works && !past ? (
                <button key={`${m.uid}${x}`} type="button" onClick={() => setSheet({ dayKey: day, time: x, staffUid: m.uid, section: m.sections[0] })} aria-label={`${m.name} ${x}: ${t('salon.free')}`} className={`group border-s border-s-line ${line} grid place-items-center text-ink2 active:bg-surface2`} style={style}>
                  <Icon name="plus" size={18} className="opacity-25 group-hover:opacity-100" />
                </button>
              ) : (
                <div key={`${m.uid}${x}`} className={`border-s border-s-line ${line} ${works ? '' : 'bg-bg'}`} style={works ? style : { ...style, backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 7px, var(--line) 7px 8px)', opacity: 0.5 }} />
              );
            }))}
            {list.map((b) => {
              const c = people.findIndex((m) => m.uid === b.staffUid);
              const r = rowOf(slotTimes(b.time, b.minutes)[0]);
              if (c < 0 || r < 0) return null;
              const span = Math.max(1, slotTimes(b.time, b.minutes).length);
              return (
                <button key={b.id} type="button" onClick={() => navigate(`/booking/${b.id}`)} data-testid="slot" className={`press z-[5] m-[3px] min-w-0 overflow-hidden rounded-[10px] border-2 px-2.5 text-start ${span > 1 ? 'py-1' : ''} ${LOOK[b.status] || LOOK.booked}`} style={{ gridColumn: c + 2, gridRow: `${r + 2} / span ${span}` }}>
                  <span className="block truncate text-[15px] font-semibold leading-tight">{b.clientName}</span>
                  <span className={`num block truncate text-[12px] opacity-80 ${span > 1 ? '' : 'leading-tight'}`}>{b.time} · {t(`sections.${b.section}`)}</span>
                  {span > 2 ? <span className="mt-1 block truncate text-[12px] opacity-80">{b.choice || t(`salon.st_${b.status}`)}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {list.length ? <div className="mt-3 flex flex-wrap gap-2">{['booked', 'arrived', 'working', 'finished'].map((s) => <StatusTag key={s} status={s} />)}</div> : null}
      {sheet ? <BookingSheet start={sheet} onClose={() => setSheet(null)} onDone={(code) => { setSheet(null); navigate(`/booking/${code}`); }} /> : null}
    </OwnerLayout>
  );
}
