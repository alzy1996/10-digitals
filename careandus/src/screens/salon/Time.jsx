// Attendance: "I am here", who is in the salon now, corrections with a reason, and extra time that customers confirmed.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import { ChipRow, Tag } from '../../components/Chip.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { Section } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { passUrl, watchBookings, watchPasses } from '../../services/salon/bookings.js';
import { fixAttendance, removeAttendance, watchAttendance } from '../../services/salon/attendance.js';
import { decideExtra, undoExtra, watchExtras } from '../../services/salon/pay.js';
import { writeInWhatsApp } from '../../services/salon/chats.js';
import { downloadCsv } from '../../reports/csv.js';
import { addDaysKey, formatTime, muscatMidnight, toDate } from '../../lib/time.js';
import { addMonths, extraList, hoursOf, isHm, isOff, lateMinutes, minutesBetween, monthDays, monthOf, toMin, workedMinutes } from '../../salon/logic.js';
import { duration } from '../../salon/words.js';
import { passMessage } from './Visit.jsx';
import ClockCard, { useMyClock } from './ClockCard.jsx';
import { dayName, DemoTag, Face, Figure, List, monthName, TextField } from './parts.jsx';

/** Months to choose from: this one and the five before. */
export function MonthPick({ month, onChange }) {
  const { lang } = useT();
  const { today } = useSalon();
  const all = Array.from({ length: 6 }, (_, i) => addMonths(monthOf(today), -i));
  return (
    <select className="field !w-auto" value={month} onChange={(e) => onChange(e.target.value)} aria-label={monthName(month, lang)}>
      {all.map((m) => <option key={m} value={m}>{monthName(m, lang)}</option>)}
    </select>
  );
}

export default function Time() {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const { today, now } = salon;
  const [month, setMonth] = useState(monthOf(today));
  const [from, last] = monthDays(month);
  const to = last > today ? today : last;
  const [fix, setFix] = useState(null);
  const boss = app.isManager;
  const [all] = useLive(boss ? (cb) => watchAttendance(app.salonId, addDaysKey(from, -1), last, cb) : null, [app.salonId, boss, month], []);
  const [nowRows] = useLive(boss ? (cb) => watchAttendance(app.salonId, addDaysKey(today, -1), today, cb) : null, [app.salonId, boss, today], []);
  const [bookings] = useLive(app.isStaff ? (cb) => watchBookings(app.salonId, from, last, cb) : null, [app.salonId, app.isStaff, month], []);
  const [passes] = useLive(app.isStaff ? (cb) => watchPasses(app.salonId, from, last, cb) : null, [app.salonId, app.isStaff, month], []);
  const [extras] = useLive(app.isStaff ? (cb) => watchExtras(app.salonId, from, last, cb) : null, [app.salonId, app.isStaff, month], []);
  const mine = useMyClock();
  const rows = (boss ? all || [] : mine.rows).filter((r) => r.dayKey >= from && r.dayKey <= last);
  const extra = useMemo(() => extraList({ bookings: bookings || [], staff: salon.staff, passes: passes || [], extras: extras || [], settings: app.settings }).filter((x) => boss || x.booking.staffUid === app.me?.uid), [bookings, salon.staff, passes, extras, app.settings, boss, app.me]);

  const stateNow = (m) => {
    const list = (nowRows || []).filter((r) => r.uid === m.uid);
    const open = list.find((r) => !r.outAt && toDate(r.inAt) > new Date(now.getTime() - 18 * 3600e3));
    const day = list.filter((r) => r.dayKey === today).sort((a, b) => toDate(a.inAt) - toDate(b.inAt));
    const late = day[0] ? lateMinutes(m, day[0], app.settings) : 0;
    if (open) return { key: 'in', tone: 'ok', text: t('salon.in_since', { time: formatTime(open.inAt, lang) }), late, row: open };
    if (day.length) return { key: 'out', tone: 'neutral', text: t('salon.out_since', { time: formatTime(day.at(-1).outAt, lang) }), late, row: day.at(-1) };
    if (isOff(m, today)) return { key: 'off', tone: 'neutral', text: t('salon.day_off') };
    const start = toMin(hoursOf(m, app.settings).from);
    const missing = toMin(formatTime(now, 'en')) - start;
    return missing > 5 ? { key: 'missing', tone: 'risk', text: t('salon.not_here', { time: duration(lang, missing) }) } : { key: 'soon', tone: 'neutral', text: t('salon.starts', { time: hoursOf(m, app.settings).from }) };
  };
  const total = (uid) => {
    const list = rows.filter((r) => r.uid === uid);
    const m = salon.staff.find((x) => x.uid === uid);
    const first = Object.values(Object.fromEntries([...list].sort((a, b) => toDate(b.inAt) - toDate(a.inAt)).map((r) => [r.dayKey, r])));
    return { days: new Set(list.map((r) => r.dayKey)).size, minutes: list.reduce((s, r) => s + (r.outAt ? workedMinutes(r) : r.dayKey === today ? workedMinutes(r, now) : 0), 0), late: first.filter((r) => m && lateMinutes(m, r, app.settings)).length, open: list.filter((r) => !r.outAt && r.dayKey < today).length };
  };
  const ask = (x) => {
    const b = x.booking;
    const text = passMessage(b, app.salon, `${passUrl(app.salonId, b.id)}?lang=${b.lang === 'en' ? 'en' : 'ar'}`);
    writeInWhatsApp(app.salonId, { phone: b.clientPhone, name: b.clientName, clientId: b.clientId, text, kind: 'pass', refId: b.id, chat: salon.chats.find((c) => c.channel === 'whatsapp' && c.handle === b.clientPhone) || null });
  };
  const csv = () => downloadCsv(`attendance-${month}.csv`, ['day', 'name', 'in', 'out', 'hours', 'late_minutes', 'corrected', 'reason'], [...rows].sort((a, b) => (a.dayKey + a.name < b.dayKey + b.name ? -1 : 1)).map((r) => ({ day: r.dayKey, name: r.name, in: formatTime(r.inAt, 'en'), out: formatTime(r.outAt, 'en'), hours: r.outAt ? (workedMinutes(r) / 60).toFixed(2) : '', late_minutes: lateMinutes(salon.staff.find((m) => m.uid === r.uid) || {}, r, app.settings), corrected: r.fixedBy ? 'yes' : '', reason: r.fixNote || '' })));
  const me = total(app.me?.uid);

  return (
    <OwnerLayout title={t('nav.time')}>
      <div className="mb-6"><ClockCard /></div>

      {boss ? (
        <Section title={t('salon.now_here')}>
          <ul className="grid grid-cols-1 gap-3 tablet:grid-cols-2 desk:grid-cols-3" data-testid="board">
            {/* the owner has no shift: shown only on a day with a clock-in */}
            {salon.team.filter((m) => m.role !== 'owner' || (nowRows || []).some((r) => r.uid === m.uid && r.dayKey === today)).map((m) => {
              const s = stateNow(m);
              return (
                <li key={m.uid} className="card flex items-center gap-3 p-4">
                  <Face name={m.name} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.name}</span><span className={`block text-[13px] ${s.tone === 'risk' ? 'text-risk' : 'text-ink2'}`}>{s.text}{s.late ? ` · ${t('salon.late', { time: duration(lang, s.late) })}` : ''}</span></span>
                  <Tag tone={s.tone}>{t(`salon.a_${s.key}`)}</Tag>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <MonthPick month={month} onChange={setMonth} />
        <div className="flex flex-wrap gap-2">
          {boss ? <Button full={false} variant="secondary" icon="plus" onClick={() => setFix({})}>{t('salon.add_day')}</Button> : null}
          <Button full={false} variant="secondary" icon="download" disabled={!rows.length} onClick={csv}>CSV</Button>
        </div>
      </div>
      {!boss ? (
        <div className="mb-6 grid grid-cols-3 gap-3">
          <Figure label={t('salon.t_days')} value={me.days} />
          <Figure label={t('salon.t_hours')} value={(me.minutes / 60).toFixed(1)} />
          <Figure label={t('salon.t_late')} value={me.late} tone={me.late ? 'warn' : 'ok'} />
        </div>
      ) : null}

      <Section title={t('salon.extra_time')}>
        <p className="mb-3 max-w-[64ch] text-sm text-ink2">{t('salon.extra_rule')}</p>
        {extra.length ? (
          <List data-testid="extras">
            {extra.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 p-4">
                <button type="button" onClick={() => navigate(`/booking/${x.id}`)} className="min-w-[210px] flex-1 text-start">
                  <span className="block font-medium">{x.booking.staffName} · {duration(lang, x.minutes)}</span>
                  <span className="block text-[13px] text-ink2">{dayName(x.booking.dayKey, lang)} · {x.booking.clientName} · {x.answer === 'yes' ? t('salon.customer_yes', { name: x.booking.clientName }) : x.answer === 'no' ? t('salon.customer_no') : t('salon.customer_none')}</span>
                </button>
                <DemoTag row={x.booking} />
                {x.state === 'waiting' && boss && (x.booking.staffUid !== app.me?.uid || app.isOwner) ? (
                  <span className="flex gap-2">
                    <Button full={false} icon="check" className="!min-h-tap !text-[15px]" onClick={() => { decideExtra(app.salonId, x, 'approved'); snack.show({ message: t('salon.x_approved_ok') }); }}>{t('salon.approve')}</Button>
                    <Button full={false} variant="secondary" className="!min-h-tap !text-[15px]" onClick={() => { decideExtra(app.salonId, x, 'refused'); snack.show({ message: t('common.saved') }); }}>{t('salon.refuse')}</Button>
                  </span>
                ) : x.state === 'unproved' && !x.answer && x.booking.clientPhone ? (
                  <Button full={false} variant="secondary" icon="whatsapp" className="!min-h-tap !text-[15px]" onClick={() => ask(x)}>{t('salon.ask_customer')}</Button>
                ) : (
                  <span className="flex items-center gap-1">
                    <Tag tone={{ approved: 'ok', refused: 'risk', waiting: 'warn', unproved: 'warn' }[x.state]}>{t(`salon.x_${x.state}`)}</Tag>
                    {x.decided && app.isOwner ? <button type="button" onClick={() => undoExtra(app.salonId, x)} className="press grid h-11 w-11 place-items-center rounded-full" aria-label={t('common.undo')}><Icon name="undo" size={20} /></button> : null}
                  </span>
                )}
              </li>
            ))}
          </List>
        ) : <p className="card p-4 text-ink2">{t('salon.no_extra')}</p>}
      </Section>

      <div className="grid grid-cols-1 gap-x-6 desk:grid-cols-[1fr_1.3fr]">
        {boss ? (
          <Section title={t('salon.month_total')}>
            <List>
              {salon.team.map((m) => {
                const s = total(m.uid);
                return (
                  <li key={m.uid} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.name}</span><span className="block text-[13px] text-ink2">{t('salon.t_line', { days: s.days, late: s.late })}{s.open ? <span className="text-risk"> · {t('salon.t_open', { n: s.open })}</span> : null}</span></span>
                    <span className="num font-display text-lg">{duration(lang, s.minutes)}</span>
                  </li>
                );
              })}
            </List>
          </Section>
        ) : null}
        <Section title={t('salon.days')}>
          {rows.length ? (
            <List data-testid="days">
              {[...rows].sort((a, b) => toDate(b.inAt) - toDate(a.inAt)).slice(0, 60).map((r) => {
                const m = salon.staff.find((x) => x.uid === r.uid);
                const late = m ? lateMinutes(m, r, app.settings) : 0;
                const missing = !r.outAt && r.dayKey < today;
                return (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{boss ? `${r.name} · ` : ''}{dayName(r.dayKey, lang)}</span>
                      <span className="num block text-[13px] text-ink2">{formatTime(r.inAt, lang)} – {r.outAt ? formatTime(r.outAt, lang) : missing ? <span className="text-risk">{t('salon.no_out')}</span> : t('salon.a_in')}{late ? <span className="text-warn"> · {t('salon.late', { time: duration(lang, late) })}</span> : null}{r.fixedBy ? ` · ${t('salon.fixed', { note: r.fixNote })}` : ''}</span>
                    </span>
                    <span className="num text-[15px]">{r.outAt ? duration(lang, workedMinutes(r)) : ''}</span>
                    {boss && (r.uid !== app.me?.uid || app.isOwner) ? <button type="button" onClick={() => setFix({ row: r })} className="press grid h-11 w-11 place-items-center rounded-full border border-line" aria-label={`${t('salon.fix')}: ${r.name} ${r.dayKey}`}><Icon name="settings" size={18} /></button> : null}
                  </li>
                );
              })}
            </List>
          ) : <p className="card p-4 text-ink2">{t('salon.no_days')}</p>}
        </Section>
      </div>
      {fix ? <FixSheet row={fix.row || null} rows={all || []} lastDay={to} onClose={() => setFix(null)} /> : null}
    </OwnerLayout>
  );
}

const at = (day, hm) => new Date(muscatMidnight(day).getTime() + toMin(hm) * 60000);

function FixSheet({ row, rows, lastDay, onClose }) {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const people = salon.team.filter((m) => m.uid !== app.me?.uid || app.isOwner);
  const [f, setF] = useState({ uid: row?.uid || people[0]?.uid || '', day: row?.dayKey || lastDay, from: row ? formatTime(row.inAt, 'en') : hoursOf(people[0], app.settings).from, to: row?.outAt ? formatTime(row.outAt, 'en') : '', note: '' });
  const [bad, setBad] = useState({});
  const set = (p) => {
    setF({ ...f, ...p });
    setBad({});
  };
  const save = () => {
    const errors = {};
    if (!isHm(f.from)) errors.from = 'salon.err_hm';
    if (f.to && !isHm(f.to)) errors.to = 'salon.err_hm';
    if (f.note.trim().length < 2) errors.note = 'salon.err_reason';
    const inAt = isHm(f.from) ? at(f.day, f.from) : null;
    let outAt = isHm(f.to) ? at(f.day, f.to) : null;
    if (outAt && inAt && outAt <= inAt) outAt = new Date(outAt.getTime() + 24 * 3600e3); // a shift past midnight
    if (inAt && inAt > new Date()) errors.from = 'salon.err_future';
    if (outAt && outAt > new Date()) errors.to = 'salon.err_future';
    if (outAt && inAt && minutesBetween(inAt, outAt) > 18 * 60) errors.to = 'salon.err_long';
    const part = row ? null : [1, 2, 3].find((n) => !rows.some((r) => r.id === `${f.uid}_${f.day}_${n}`));
    if (!row && !part) errors.day = 'salon.clock_three';
    setBad(errors);
    if (Object.keys(errors).length) return;
    fixAttendance(app.salonId, { row, member: salon.staff.find((m) => m.uid === f.uid), day: f.day, inAt, outAt, note: f.note, part });
    snack.show({ message: t('common.saved') });
    onClose();
  };
  const err = (k) => (bad[k] ? t(bad[k]) : null);
  return (
    <Sheet open modal onClose={onClose} title={row ? `${row.name} · ${dayName(row.dayKey, lang)}` : t('salon.add_day')}>
      {!row ? (
        <>
          <ChipRow label={t('salon.f_staff')} value={f.uid} onChange={(uid) => set({ uid })} options={people.map((m) => ({ value: m.uid, label: m.name }))} />
          <TextField label={t('salon.f_day')} type="date" max={salon.today} value={f.day} error={err('day')} onChange={(v) => set({ day: v || f.day })} />
        </>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <TextField label={t('salon.a_in')} type="time" value={f.from} error={err('from')} onChange={(v) => set({ from: v })} />
        <TextField label={t('salon.a_out')} type="time" value={f.to} error={err('to')} onChange={(v) => set({ to: v })} />
      </div>
      <TextField label={t('salon.f_reason')} hint={t('salon.f_reason_hint')} maxLength={200} value={f.note} error={err('note')} onChange={(v) => set({ note: v })} />
      <Button icon="check" onClick={save}>{t('common.save')}</Button>
      {row && app.isOwner ? <Button variant="ghost" icon="trash" className="mt-2 !text-risk" onClick={() => { removeAttendance(app.salonId, row); onClose(); }}>{t('common.delete')}</Button> : null}
    </Sheet>
  );
}
