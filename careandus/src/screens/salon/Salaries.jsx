// Salaries (owner only): the month adds itself up from visits, approved extra time, bonuses, deductions and advances.
import { useMemo, useRef, useState } from 'react';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import { ChipRow, Tag } from '../../components/Chip.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { watchBookings } from '../../services/salon/bookings.js';
import { watchAttendance } from '../../services/salon/attendance.js';
import { addPayment, deletePayment, savePay, watchExtras, watchPay, watchPayments } from '../../services/salon/pay.js';
import { PAYMENT_KINDS } from '../../services/schema.js';
import { agreementPdf, downloadBlob } from '../../reports/agreementCardPdf.js';
import { downloadCsv } from '../../reports/csv.js';
import { formatDateTime } from '../../lib/time.js';
import { money, monthDays, monthOf, num, payOf, toBaisa, workedMinutes } from '../../salon/logic.js';
import { count, duration } from '../../salon/words.js';
import { DemoTag, Face, Figure, List, monthName, TextField } from './parts.jsx';
import { MonthPick } from './Time.jsx';

const omr = (b) => (b ? String(b / 1000) : '');

export default function Salaries() {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const [month, setMonth] = useState(monthOf(salon.today));
  const [open, setOpen] = useState(null);
  const [from, to] = monthDays(month);
  const on = app.isOwner;
  const [bookings] = useLive(on ? (cb) => watchBookings(app.salonId, from, to, cb) : null, [app.salonId, on, month], []);
  const [extras] = useLive(on ? (cb) => watchExtras(app.salonId, from, to, cb) : null, [app.salonId, on, month], []);
  const [payments] = useLive(on ? (cb) => watchPayments(app.salonId, month, cb) : null, [app.salonId, on, month], []);
  const [pay] = useLive(on ? (cb) => watchPay(app.salonId, cb) : null, [app.salonId, on], []);
  const [days] = useLive(on ? (cb) => watchAttendance(app.salonId, from, to, cb) : null, [app.salonId, on, month], []);
  const people = useMemo(() => {
    const paid = new Set((payments || []).map((p) => p.uid));
    return salon.staff.filter((m) => (m.active && (m.role !== 'owner' || (bookings || []).some((b) => b.staffUid === m.uid))) || paid.has(m.uid)).map((m) => {
      const p = (pay || []).find((x) => x.uid === m.uid) || null;
      return { ...m, pay: p, sum: payOf({ uid: m.uid, pay: p, bookings: bookings || [], extras: extras || [], payments: payments || [] }), minutes: (days || []).filter((r) => r.uid === m.uid && r.outAt).reduce((s, r) => s + workedMinutes(r), 0) };
    });
  }, [salon.staff, pay, bookings, extras, payments, days]);
  const all = (k) => people.reduce((s, m) => s + m.sum[k], 0);
  const csv = () => downloadCsv(`salaries-${month}.csv`, ['name', 'visits', 'sales', 'base', 'share', 'extra_minutes', 'extra', 'bonus', 'deduction', 'advance', 'paid', 'due'], people.map((m) => ({ name: m.name, visits: m.sum.visits, extra_minutes: m.sum.extraMin, ...Object.fromEntries(['sales', 'base', 'share', 'extra', 'bonus', 'deduction', 'advance', 'paid', 'due'].map((k) => [k, (m.sum[k] / 1000).toFixed(3)])) })));
  const person = people.find((m) => m.uid === open);

  return (
    <OwnerLayout title={t('nav.salaries')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <MonthPick month={month} onChange={setMonth} />
        <Button full={false} variant="secondary" icon="download" onClick={csv}>CSV</Button>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 desk:grid-cols-4">
        <Figure label={t('salon.y_sales')} value={money(all('sales'), lang)} sub={count(lang, 'visit', all('visits'))} />
        <Figure label={t('salon.y_earned')} value={money(all('earned'), lang)} />
        <Figure label={t('salon.y_paid')} value={money(all('paid') + all('advance'), lang)} />
        <Figure label={t('salon.y_due')} value={money(all('due'), lang)} tone={all('due') > 0 ? 'warn' : 'ok'} />
      </div>
      <List data-testid="salaries">
        {people.map((m) => (
          <li key={m.uid}>
            <button type="button" onClick={() => setOpen(m.uid)} className="press flex w-full items-center gap-3 p-4 text-start active:bg-surface2">
              <Face name={m.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.name}</span>
                <span className="block text-[13px] text-ink2">{m.pay ? t('salon.y_line', { base: money(m.sum.base, lang), share: money(m.sum.share, lang), extra: money(m.sum.extra, lang) }) : t('salon.y_not_set')}</span>
              </span>
              <DemoTag row={m} />
              {m.sum.due <= 0 && m.sum.paid > 0 ? <Tag tone="ok">{t('salon.y_all_paid')}</Tag> : <span className="num font-display text-lg">{money(m.sum.due, lang)}</span>}
              <Icon name="chevron" className="text-ink2 rtl:-scale-x-100" />
            </button>
          </li>
        ))}
      </List>
      <p className="mt-3 flex items-start gap-2 text-sm text-ink2"><Icon name="lock" size={18} />{t('salon.y_private')}</p>
      {person ? <PersonSheet key={person.uid} m={person} month={month} payments={(payments || []).filter((p) => p.uid === person.uid)} onClose={() => setOpen(null)} /> : null}
    </OwnerLayout>
  );
}

function PersonSheet({ m, month, payments, onClose }) {
  const { t, lang, name } = useT();
  const app = useApp();
  const snack = useSnackbar();
  const slip = useRef(null);
  const [tab, setTab] = useState(m.pay ? 'sum' : 'set');
  const [rate, setRate] = useState({ base: omr(m.pay?.baseBaisa), pct: String(m.pay?.ratePct ?? ''), extra: omr(m.pay?.extraBaisaPerHour) });
  const [line, setLine] = useState({ kind: 'salary', amount: '', note: '' });
  const [bad, setBad] = useState({});
  const s = m.sum;
  const err = (k) => (bad[k] ? t(bad[k]) : null);

  const saveRates = () => {
    const [base, pct, extra] = [toBaisa(rate.base || '0'), num(rate.pct || '0'), toBaisa(rate.extra || '0')];
    const errors = {};
    if (Number.isNaN(base)) errors.base = 'salon.err_money';
    if (Number.isNaN(pct) || pct > 100) errors.pct = 'salon.err_pct';
    if (Number.isNaN(extra)) errors.extra = 'salon.err_money';
    setBad(errors);
    if (Object.keys(errors).length) return;
    savePay(app.salonId, m.uid, { baseBaisa: base, ratePct: pct, extraBaisaPerHour: extra }, m.pay || {});
    snack.show({ message: t('common.saved') });
    setTab('sum');
  };
  const pay = () => {
    const amountBaisa = toBaisa(line.amount);
    if (!(amountBaisa > 0)) return setBad({ amount: 'salon.err_money' });
    addPayment(app.salonId, { staffUid: m.uid, month, kind: line.kind, amountBaisa, note: line.note });
    setLine({ kind: line.kind, amount: '', note: '' });
    setBad({});
    return snack.show({ message: t('common.saved') });
  };
  const pdf = async () => {
    const { blob, filename } = await agreementPdf(slip.current, `payslip-${month}.pdf`);
    downloadBlob(blob, filename);
  };
  const row = (label, value, sign = '') => <li className="flex justify-between gap-3 py-2.5"><span>{label}</span><span className="num" dir="auto">{sign}{money(value, lang)}</span></li>;

  return (
    <Sheet open modal onClose={onClose} title={m.name}>
      <div className="max-h-[74vh] overflow-y-auto pb-2">
        <ChipRow value={tab} onChange={(v) => { setTab(v); setBad({}); }} options={[{ value: 'sum', label: t('salon.y_month') }, { value: 'pay', label: t('salon.y_add') }, { value: 'set', label: t('salon.y_set') }]} />
        {tab === 'sum' ? (
          <>
            <div ref={slip} className="rounded-card bg-surface p-1">
              <p className="text-sm text-ink2">{name({ en: app.salon?.name, ar: app.salon?.nameAr })} · {monthName(month, lang)}</p>
              <p className="mb-2 font-display text-lg">{m.name}</p>
              <ul className="divide-y divide-line text-[15px]">
                {row(t('salon.y_base'), s.base)}
                {row(t('salon.y_share', { pct: m.pay?.ratePct || 0, visits: count(lang, 'visit', s.visits), sales: money(s.sales, lang) }), s.share)}
                {row(t('salon.y_extra', { time: duration(lang, s.extraMin) }), s.extra)}
                {s.bonus ? row(t('salon.pk_bonus'), s.bonus) : null}
                {s.deduction ? row(t('salon.pk_deduction'), s.deduction, '−') : null}
                <li className="flex justify-between gap-3 py-2.5 font-semibold"><span>{t('salon.y_earned')}</span><span className="num">{money(s.earned, lang)}</span></li>
                {s.advance ? row(t('salon.pk_advance'), s.advance, '−') : null}
                {s.paid ? row(t('salon.pk_salary'), s.paid, '−') : null}
                <li className="flex justify-between gap-3 py-3 font-display text-lg"><span>{t('salon.y_due')}</span><span className="num">{money(s.due, lang)}</span></li>
              </ul>
              {m.minutes ? <p className="text-[13px] text-ink2">{t('salon.y_hours', { time: duration(lang, m.minutes) })}</p> : null}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Button variant="secondary" icon="print" onClick={pdf}>{t('salon.y_slip')}</Button>
              <Button icon="wallet" className="!min-h-btn2" disabled={s.due <= 0} onClick={() => { setLine({ kind: 'salary', amount: omr(s.due), note: '' }); setTab('pay'); }}>{t('salon.y_pay')}</Button>
            </div>
          </>
        ) : tab === 'pay' ? (
          <>
            <ChipRow label={t('salon.y_kind')} value={line.kind} onChange={(kind) => setLine({ ...line, kind })} options={PAYMENT_KINDS.map((k) => ({ value: k, label: t(`salon.pk_${k}`) }))} />
            <TextField num label={t('salon.y_amount')} value={line.amount} error={err('amount')} onChange={(v) => setLine({ ...line, amount: v })} />
            <TextField label={t('salon.f_note')} maxLength={200} value={line.note} onChange={(v) => setLine({ ...line, note: v })} />
            <Button icon="check" onClick={pay}>{t('common.save')}</Button>
            {payments.length ? (
              <List className="mt-5">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1 text-[15px]">{t(`salon.pk_${p.kind}`)}{p.note ? ` · ${p.note}` : ''}<span className="num block text-[13px] text-ink2">{formatDateTime(p.at, lang)}</span></span>
                    <span className="num font-semibold">{money(p.amountBaisa, lang)}</span>
                    <button type="button" onClick={() => deletePayment(app.salonId, p)} className="press grid h-11 w-11 place-items-center rounded-full text-risk" aria-label={t('common.delete')}><Icon name="trash" size={20} /></button>
                  </li>
                ))}
              </List>
            ) : null}
          </>
        ) : (
          <>
            <TextField num label={t('salon.y_f_base')} value={rate.base} error={err('base')} onChange={(v) => setRate({ ...rate, base: v })} placeholder="0" />
            <TextField num label={t('salon.y_f_pct')} hint={t('salon.y_f_pct_hint')} value={rate.pct} error={err('pct')} onChange={(v) => setRate({ ...rate, pct: v })} placeholder="0" />
            <TextField num label={t('salon.y_f_extra')} hint={t('salon.y_f_extra_hint')} value={rate.extra} error={err('extra')} onChange={(v) => setRate({ ...rate, extra: v })} placeholder="0" />
            <Button icon="check" onClick={saveRates}>{t('common.save')}</Button>
          </>
        )}
      </div>
    </Sheet>
  );
}
