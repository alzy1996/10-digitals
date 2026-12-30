// The first screen of the day: four figures, what needs somebody now, today's visits, who did what.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import { Empty, Section } from '../../components/States.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { changeBooking, moveVisit, watchPasses } from '../../services/salon/bookings.js';
import { watchAttendance } from '../../services/salon/attendance.js';
import { watchExtras } from '../../services/salon/pay.js';
import { setOrder } from '../../services/salon/orders.js';
import { addDaysKey, formatTime } from '../../lib/time.js';
import { alerts, byTime, dayMoney, extraList, isOpen, money, stockState } from '../../salon/logic.js';
import { amount, count, duration } from '../../salon/words.js';
import BookingSheet from './BookingSheet.jsx';
import FinishSheet from './FinishSheet.jsx';
import ClockCard from './ClockCard.jsx';
import { dayName, DemoTag, Face, Figure, List, StatusTag, wishText } from './parts.jsx';

export default function Today() {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const { today, now } = salon;
  const week = addDaysKey(today, -6);
  const [sheet, setSheet] = useState(null); // { book } | { finish }
  const [attendance] = useLive(app.isManager ? (cb) => watchAttendance(app.salonId, week, today, cb) : null, [app.salonId, app.isManager, today], []);
  const [passes] = useLive(app.isStaff ? (cb) => watchPasses(app.salonId, week, today, cb) : null, [app.salonId, app.isStaff, today], []);
  const [extras] = useLive(app.isManager ? (cb) => watchExtras(app.salonId, week, today, cb) : null, [app.salonId, app.isManager, today], []);
  const mine = !app.isManager;
  const label = (x) => name({ en: x.name, ar: x.nameAr });

  const visits = useMemo(() => salon.bookings.filter((b) => b.dayKey === today && !['cancelled', 'noshow'].includes(b.status)).sort(byTime), [salon.bookings, today]);
  const left = visits.filter(isOpen).length;
  const cash = dayMoney(salon.bookings, salon.orders, today);
  const low = salon.stock.filter((i) => i.active !== false && stockState(i, salon.bookings) !== 'ok').length;
  const extra = useMemo(() => (app.isManager ? extraList({ bookings: salon.bookings, staff: salon.staff, passes: passes || [], extras: extras || [], settings: app.settings }) : []), [app.isManager, app.settings, salon.bookings, salon.staff, passes, extras]);
  const needs = useMemo(() => alerts({ ...salon, requests: app.isManager ? salon.requests : [], extras: extra, attendance: attendance || [], today, now }), [salon, app.isManager, extra, attendance, today, now]);
  const hour = Number(formatTime(now, 'en').slice(0, 2));
  const hello = hour < 12 ? 'salon.morning' : hour < 17 ? 'salon.afternoon' : 'salon.evening';

  const next = { booked: ['arrived', 'salon.arrive'], arrived: ['working', 'salon.start'] };
  const act = (b) => {
    if (b.status === 'working') return setSheet({ finish: b });
    moveVisit(app.salonId, b, next[b.status][0]);
    return snack.show({ message: t(b.status === 'booked' ? 'salon.arrived_ok' : 'salon.started_ok', { name: b.clientName }) });
  };

  const line = {
    chat: (a) => ({ icon: 'chat', text: t('salon.n_chat', { name: a.chat.name || a.chat.handle, time: duration(lang, a.minutes) }), sub: a.chat.lastText, go: t('salon.answer'), act: () => navigate(`/inbox/${a.id}`) }),
    request: (a) => ({ icon: 'globe', text: t('salon.n_request', { name: a.request.customerName || a.request.customerPhone, service: t(`sections.${a.request.section}`) }), sub: wishText(a.request.preferredDate, lang), go: t('salon.book'), act: () => setSheet({ book: { request: a.request } }) }),
    short: (a) => ({ icon: 'alert', text: t('salon.n_short', { item: label(a.item), need: amount(lang, a.need, a.item.unit), have: amount(lang, a.item.qty, a.item.unit) }), sub: a.booking ? `${a.booking.clientName} · ${dayName(a.booking.dayKey, lang)} ${a.booking.time}` : '', go: t('nav.stock'), act: () => navigate('/stock') }),
    order: (a) => ({ icon: 'bag', text: t('salon.n_order', { name: a.order.clientName, item: label(a.order) }), go: t('salon.is_ready'), act: () => { setOrder(app.salonId, a.order, 'ready'); snack.show({ message: t('salon.ready_ok') }); } }),
    confirm: (a) => ({ icon: 'calendar', text: t('salon.n_confirm', { name: a.booking.clientName }), sub: `${dayName(a.booking.dayKey, lang)} ${a.booking.time} · ${a.booking.staffName}`, go: t('salon.confirmed'), act: () => { changeBooking(app.salonId, a.booking, { confirmed: true }); snack.show({ message: t('common.saved') }); }, open: () => navigate(`/booking/${a.id}`) }),
    noout: (a) => ({ icon: 'clock', text: t('salon.n_noout', { name: a.row.name, day: dayName(a.row.dayKey, lang) }), go: t('salon.fix'), act: () => navigate('/time') }),
    extra: (a) => ({ icon: 'clock', text: t('salon.n_extra', { name: a.extra.booking.staffName, time: duration(lang, a.extra.minutes) }), sub: t('salon.customer_yes', { name: a.extra.booking.clientName }), go: t('salon.decide'), act: () => navigate('/time') }),
    low: (a) => ({ icon: 'box', text: t('salon.n_low', { items: count(lang, 'item', a.items.length) }), sub: a.items.slice(0, 4).map(label).join(' · '), go: t('salon.order_list'), act: () => navigate('/stock?show=order') }),
  };

  const did = useMemo(() => {
    const out = [];
    const isToday = (x) => x?.toDate && x.toDate() >= new Date(now.getTime() - 24 * 3600e3);
    const add = (at, text, icon) => isToday(at) && out.push({ at: at.toDate(), text, icon });
    for (const b of salon.bookings.filter((x) => x.dayKey === today)) {
      add(b.arrivedAt, t('salon.d_arrived', { name: b.clientName }), 'user');
      add(b.startedAt, t('salon.d_started', { staff: b.staffName, name: b.clientName }), 'scissors');
      add(b.finishedAt, t('salon.d_finished', { staff: b.staffName, name: b.clientName }), 'check');
    }
    for (const p of passes || []) if (p.answer && p.dayKey === today) add(p.answerAt, t(p.answer === 'yes' ? 'salon.d_yes' : 'salon.d_no', { name: p.name }), p.answer === 'yes' ? 'check' : 'alert');
    for (const r of (attendance || []).filter((x) => x.dayKey === today)) {
      add(r.inAt, t('salon.d_in', { name: r.name }), 'pin');
      add(r.outAt, t('salon.d_out', { name: r.name }), 'logout');
    }
    for (const o of salon.orders.filter((x) => x.dayKey === today && x.status === 'done')) add(o.updatedAt, t('salon.d_order', { name: o.clientName, item: label(o) }), 'bag');
    return out.sort((a, b) => b.at - a.at).slice(0, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salon.bookings, salon.orders, passes, attendance, today, now, lang]);

  return (
    <OwnerLayout title={t('nav.today')}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[15px] text-ink2">{dayName(today, lang, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h2 className="text-[28px]">{t(hello, { name: app.me?.name?.split(' ')[0] || '' })}</h2>
        </div>
        <div className="flex w-full gap-2 tablet:w-auto">
          <Button icon="qr" className="tablet:!w-auto" onClick={() => navigate('/scan')}>{t('salon.scan')}</Button>
          <Button variant="secondary" icon="plus" className="!min-h-btn tablet:!w-auto" onClick={() => setSheet({ book: {} })}>{t('salon.new_booking')}</Button>
        </div>
      </div>

      {!app.isOwner || !app.settings?.place ? <div className="mb-5"><ClockCard /></div> : null}

      <div className="mb-7 grid grid-cols-2 gap-3 desk:grid-cols-4">
        <Figure label={t('salon.k_wait')} value={salon.unread + (app.isManager ? salon.newRequests : 0)} tone={salon.unread ? 'risk' : null} onClick={() => navigate('/inbox')} />
        <Figure label={t('salon.k_visits')} value={left} sub={t('salon.k_visits_of', { n: count(lang, 'visit', visits.length) })} onClick={() => navigate('/calendar')} />
        <Figure label={t('salon.k_low')} value={low} tone={low ? 'warn' : null} onClick={() => navigate('/stock')} />
        {mine ? (
          <Figure label={t('salon.k_mine')} value={visits.filter((b) => b.staffUid === app.me?.uid && b.status === 'finished').length} sub={t('salon.k_mine_left', { n: visits.filter((b) => b.staffUid === app.me?.uid && isOpen(b)).length })} />
        ) : (
          <Figure label={t('salon.k_money')} value={money(cash.total, lang)} sub={t('salon.k_money_sub', { cash: money(cash.cash, lang), card: money(cash.card + cash.transfer, lang) })} />
        )}
      </div>

      <div className="grid grid-cols-1 gap-x-6 desk:grid-cols-[1.25fr_1fr]">
        <div className="min-w-0">
          <Section title={t('salon.needs_you')}>
            {needs.length ? (
              <List data-testid="needs">
                {needs.map((a) => {
                  const l = line[a.kind](a);
                  return (
                    <li key={`${a.kind}-${a.id}`} className="flex items-center gap-3 p-3 ps-4">
                      <Icon name={l.icon} className={a.hot ? 'text-risk' : 'text-clay'} />
                      <button type="button" onClick={l.open || l.act} className="min-w-0 flex-1 py-1 text-start">
                        <span className="block font-medium leading-snug">{l.text}</span>
                        {l.sub ? <span className="line-clamp-1 text-[13px] text-ink2">{l.sub}</span> : null}
                      </button>
                      <Button full={false} variant="secondary" className="!min-h-tap !px-4 text-[15px]" onClick={l.act}>{l.go}</Button>
                    </li>
                  );
                })}
              </List>
            ) : (
              <div className="card flex items-center gap-3 p-4"><Icon name="check" className="text-ok" /><span>{t('salon.all_done')}</span></div>
            )}
          </Section>

          <Section title={t('salon.visits_today')}>
            {visits.length ? (
              <List data-testid="visits">
                {visits.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 ps-4">
                    <button type="button" onClick={() => navigate(`/booking/${b.id}`)} className="press flex min-w-0 flex-1 basis-[210px] items-center gap-3 text-start">
                      <span className="num w-12 shrink-0 font-display text-[17px] font-semibold">{b.time}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{b.clientName}</span>
                        <span className="block truncate text-[13px] text-ink2">{t(`sections.${b.section}`)} · {b.staffName}{b.choice ? ` · ${b.choice}` : ''}</span>
                      </span>
                    </button>
                    <span className="flex items-center gap-2">
                      <DemoTag row={b} />
                      <StatusTag status={b.status} />
                      {isOpen(b) ? <Button full={false} variant={b.status === 'working' ? 'primary' : 'secondary'} className="!min-h-tap !px-4 !text-[15px]" onClick={() => act(b)}>{t(b.status === 'working' ? 'salon.finish' : next[b.status][1])}</Button> : <span className="num text-[15px] font-semibold">{app.isManager ? money(b.totalBaisa, lang) : ''}</span>}
                    </span>
                  </li>
                ))}
              </List>
            ) : (
              <Empty icon="calendar" title={t('salon.no_visits')} body={t('salon.no_visits_body')} action={<Button variant="secondary" icon="plus" onClick={() => setSheet({ book: {} })}>{t('salon.new_booking')}</Button>} />
            )}
          </Section>
        </div>

        <Section title={t('salon.who_did')}>
          {did.length ? (
            <List>
              {did.map((d) => (
                <li key={`${d.at.getTime()}${d.text}`} className="flex items-center gap-3 px-4 py-3">
                  <Face name={d.text} />
                  <span className="min-w-0 flex-1 text-[15px] leading-snug">{d.text}</span>
                  <span className="num text-[13px] text-ink2">{formatTime(d.at, lang)}</span>
                </li>
              ))}
            </List>
          ) : (
            <p className="card p-4 text-sm text-ink2">{t('salon.nothing_yet')}</p>
          )}
        </Section>
      </div>

      {sheet?.book ? <BookingSheet start={sheet.book} onClose={() => setSheet(null)} onDone={(code) => { setSheet(null); navigate(`/booking/${code}`); }} /> : null}
      {sheet?.finish ? <FinishSheet booking={sheet.finish} onClose={() => setSheet(null)} onDone={() => { setSheet(null); navigate(`/booking/${sheet.finish.id}`); }} /> : null}
    </OwnerLayout>
  );
}
