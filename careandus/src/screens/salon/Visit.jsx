// One booking: who, what, the way of the visit in moments, the customer's barcode, and the one next step.
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import QrCode from '../../components/QrCode.jsx';
import { Tag } from '../../components/Chip.jsx';
import { Empty, Section } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT, translate } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { useStartService } from '../../hooks/useStartService.js';
import { changeBooking, isBookingCode, moveVisit, passUrl, showCode, watchBooking, watchPass } from '../../services/salon/bookings.js';
import { openWhatsApp, writeInWhatsApp } from '../../services/salon/chats.js';
import { demoMode } from '../../lib/firebase.js'; // the demo lives in this one tab
import { formatDateTime, formatTime } from '../../lib/time.js';
import { extraMinutes, isOpen, minutesBetween, money, sumItems } from '../../salon/logic.js';
import { amount, duration } from '../../salon/words.js';
import BookingSheet from './BookingSheet.jsx';
import FinishSheet from './FinishSheet.jsx';
import { CHANNEL_ICON, Confirm, dayName, DemoTag, List, StatusTag, VisitLine, wishText } from './parts.jsx';

/** The message with the customer's page, in the customer's language. */
export function passMessage(b, salon, link) {
  const l = b.lang === 'en' ? 'en' : 'ar';
  const salonName = l === 'ar' ? salon?.nameAr || salon?.name : salon?.name || salon?.nameAr;
  return translate(l, 'salon.wa_pass', { name: b.clientName, salon: salonName || '', day: dayName(b.dayKey, l, { weekday: 'long', day: 'numeric', month: 'long' }), time: b.time, link });
}

export default function Visit() {
  const { code } = useParams();
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const startService = useStartService();
  const [sheet, setSheet] = useState(null);
  const ok = isBookingCode(code);
  const [doc, loading] = useLive(ok && app.isStaff ? (cb) => watchBooking(app.salonId, code, cb) : null, [app.salonId, app.isStaff, code], null);
  const [pass] = useLive(ok && app.isStaff ? (cb) => watchPass(app.salonId, code, cb) : null, [app.salonId, app.isStaff, code], null);
  const b = doc || salon.bookings.find((x) => x.id === code) || null;
  const request = !b ? salon.requests.find((r) => r.id === code) : null;
  const member = salon.staff.find((m) => m.uid === b?.staffUid);
  const extra = useMemo(() => (b?.status === 'finished' && member ? extraMinutes(b, member, app.settings) : 0), [b, member, app.settings]);
  const label = (x) => name({ en: x?.name, ar: x?.nameAr });

  if (!b) {
    return (
      <OwnerLayout title={t('salon.visit')} back>
        {loading ? <div className="h-40 rounded-card bg-surface2" style={{ animation: 'pulse-soft 1.2s infinite' }} aria-busy /> : request ? (
          <Empty icon="globe" title={t('salon.n_request', { name: request.customerName || request.customerPhone, service: t(`sections.${request.section}`) })} body={wishText(request.preferredDate, lang)} action={<Button icon="calendar" onClick={() => setSheet('request')}>{t('salon.book')}</Button>} />
        ) : (
          <Empty icon="search" title={t('salon.no_such')} body={t('salon.no_such_body')} action={<Button variant="secondary" icon="qr" onClick={() => navigate('/scan')}>{t('salon.scan')}</Button>} />
        )}
        {sheet === 'request' ? <BookingSheet start={{ request }} onClose={() => setSheet(null)} onDone={() => setSheet(null)} /> : null}
      </OwnerLayout>
    );
  }

  const link = passUrl(app.salonId, b.id);
  const colour = salon.stock.find((i) => i.id === b.stockId);
  const open = isOpen(b);
  const client = salon.clients.find((c) => c.id === b.clientId) || null;
  const steps = [
    { key: 'booked', label: t('salon.st_booked'), sub: `${t(`salon.src_${b.source}`)}${b.createdAt ? ` · ${formatDateTime(b.createdAt, lang)}` : ''}`, done: true },
    { key: 'arrived', label: t('salon.l_arrived'), sub: t('salon.l_wanted', { time: b.time }), at: b.arrivedAt },
    { key: 'working', label: t('salon.l_started'), sub: b.arrivedAt && b.startedAt ? t('salon.l_waited', { time: duration(lang, minutesBetween(b.arrivedAt, b.startedAt)) }) : '', at: b.startedAt },
    { key: 'finished', label: t('salon.l_finished'), sub: b.startedAt && b.finishedAt ? t('salon.l_took', { time: duration(lang, minutesBetween(b.startedAt, b.finishedAt)) }) : '', at: b.finishedAt },
    { key: 'answer', label: pass?.answer === 'no' ? t('salon.l_no') : t('salon.l_yes'), sub: pass?.comment || '', at: pass?.answerAt },
  ];
  const next = { booked: ['arrived', 'salon.arrive', 'user', 'salon.arrived_ok'], arrived: ['working', 'salon.start', 'scissors', 'salon.started_ok'] }[b.status];
  const go = () => {
    if (b.status === 'working') return setSheet('finish');
    moveVisit(app.salonId, b, next[0]);
    return snack.show({ message: t(next[3], { name: b.clientName }) });
  };
  const close = (status) => {
    moveVisit(app.salonId, b, status);
    setSheet(null);
    snack.show({ message: t('common.saved') });
  };
  const sendPass = () => {
    const text = passMessage(b, app.salon, `${link}?lang=${b.lang === 'en' ? 'en' : 'ar'}`);
    if (b.clientPhone) writeInWhatsApp(app.salonId, { phone: b.clientPhone, name: b.clientName, clientId: b.clientId, text, kind: 'pass', refId: b.id, chat: salon.chats.find((c) => c.channel === 'whatsapp' && c.handle === b.clientPhone) || null });
    else openWhatsApp('', text);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      snack.show({ message: t('common.copied') });
    } catch {
      snack.show({ message: link });
    }
  };

  return (
    <OwnerLayout title={t('salon.visit')} back>
      <div className="grid grid-cols-1 gap-x-6 desk:grid-cols-[1.3fr_1fr]">
        <div className="min-w-0">
          <section className="card mb-5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[26px] leading-tight">{b.clientName}</h2>
                <p className="mt-1 text-ink2">{dayName(b.dayKey, lang)} · <span className="num">{b.time}</span> · {duration(lang, b.minutes)}</p>
              </div>
              <span className="flex items-center gap-2"><DemoTag row={b} /><StatusTag status={b.status} /></span>
            </div>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[15px]">
              <dt className="text-ink2">{t('salon.f_service')}</dt>
              <dd>{t(`sections.${b.section}`)}{b.items?.length ? ` · ${b.items.map(label).join(' · ')}` : ''}</dd>
              <dt className="text-ink2">{t('salon.f_staff')}</dt>
              <dd>{b.staffName}</dd>
              {b.choice ? <><dt className="text-ink2">{t('salon.chosen')}</dt><dd>{b.choice}</dd></> : null}
              {colour ? <><dt className="text-ink2">{t('salon.f_colour')}</dt><dd className="flex items-center gap-2"><span className="h-5 w-5 rounded-full border border-line" style={{ background: colour.hex || 'var(--surface-2)' }} />{label(colour)}</dd></> : null}
              {b.note ? <><dt className="text-ink2">{t('salon.f_note')}</dt><dd className="whitespace-pre-line">{b.note}</dd></> : null}
              {open && b.items?.length ? <><dt className="text-ink2">{t('salon.expected')}</dt><dd className="num">{money(sumItems(b.items), lang)}</dd></> : null}
            </dl>
            {open ? (
              <div className="mt-5 grid gap-3">
                <Button icon={b.status === 'working' ? 'check' : next[2]} onClick={go}>{t(b.status === 'working' ? 'salon.finish' : next[1])}</Button>
                <Button variant="secondary" icon="camera" onClick={() => startService(b, client)}>{t(b.visitId ? 'salon.mirror_again' : 'salon.mirror')}</Button>
                <div className="flex flex-wrap gap-2">
                  <Button full={false} variant="ghost" icon="calendar" onClick={() => setSheet('change')}>{t('salon.change')}</Button>
                  {!b.confirmed && b.status === 'booked' ? <Button full={false} variant="ghost" icon="check" onClick={() => { changeBooking(app.salonId, b, { confirmed: true }); snack.show({ message: t('common.saved') }); }}>{t('salon.confirmed')}</Button> : null}
                  {b.status === 'booked' ? <Button full={false} variant="ghost" icon="close" className="!text-risk" onClick={() => setSheet('close')}>{t('salon.cancel_or_not')}</Button> : null}
                </div>
              </div>
            ) : null}
            {b.visitId ? <Button variant="ghost" icon="list" className="mt-2" onClick={() => navigate(`/visit/${b.visitId}`)}>{t('salon.card')}</Button> : null}
          </section>

          {b.status === 'finished' ? (
            <Section title={t('salon.what_happened')}>
              <div className="card p-5">
                <p className="whitespace-pre-line leading-relaxed">{b.work}</p>
                <List className="mt-4">
                  {(b.items || []).map((x) => <li key={x.id} className="flex justify-between gap-3 px-4 py-2.5"><span>{label(x)}</span><span className="num">{money(x.priceBaisa, lang)}</span></li>)}
                  {(b.sold || []).map((x) => <li key={x.productId} className="flex justify-between gap-3 px-4 py-2.5"><span>{label(x)}{x.qty > 1 ? ` × ${x.qty}` : ''}</span><span className="num">{money(x.priceBaisa * x.qty, lang)}</span></li>)}
                  <li className="flex justify-between gap-3 bg-surface2 px-4 py-3 font-semibold"><span>{t('salon.total')}{b.paidBy ? ` · ${t(`salon.pay_${b.paidBy}`)}` : ''}</span><span className="num">{money(b.totalBaisa, lang)}</span></li>
                </List>
                {(b.used || []).length ? <p className="mt-3 text-sm text-ink2">{t('salon.used')}: {b.used.map((u) => `${label(u)} ${amount(lang, u.qty, u.unit)}`).join(' · ')}</p> : null}
                {extra ? <p className="mt-3"><Tag tone={pass?.answer === 'yes' ? 'ok' : 'warn'} icon="clock">{t(pass?.answer === 'yes' ? 'salon.extra_proved' : 'salon.extra_unproved', { time: duration(lang, extra) })}</Tag></p> : null}
              </div>
            </Section>
          ) : null}

          <Section title={t('salon.way')}><div className="card p-5 pb-1"><VisitLine steps={['cancelled', 'noshow'].includes(b.status) ? [steps[0], { key: b.status, label: t(`salon.st_${b.status}`), at: b.updatedAt }] : steps} /></div></Section>
        </div>

        <div className="min-w-0">
          <section className="card mb-5 p-5 text-center" aria-label={t('salon.barcode')}>
            <h2 className="text-lg">{t('salon.barcode')}</h2>
            <p className="mx-auto mt-1 max-w-[34ch] text-sm text-ink2">{t('salon.barcode_hint')}</p>
            <div className="mx-auto mt-4 w-fit rounded-card border border-line bg-white p-3"><QrCode value={link} size={196} label={t('salon.barcode')} /></div>
            <p className="num mt-3 font-display text-[26px] font-semibold tracking-[0.12em]" dir="ltr" data-testid="code">{showCode(b.id)}</p>
            <div className="mt-4 grid gap-2">
              <Button icon="whatsapp" onClick={sendPass}>{t('salon.send_pass')}</Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" icon="share" onClick={copy}>{t('salon.copy_link')}</Button>
                <Button variant="secondary" icon="eye" onClick={() => (demoMode ? navigate(`/b/${app.salonId}/${b.id}`) : window.open(link, '_blank', 'noopener'))}>{t('salon.see_page')}</Button>
              </div>
            </div>
          </section>
          <section className="card p-5">
            <div className="flex items-center gap-3">
              <Icon name={CHANNEL_ICON[b.source] || 'user'} className="text-clay" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{b.clientName}</p>
                <p className="num text-sm text-ink2 rtl:text-right" dir="ltr">{b.clientPhone || '—'}</p>
              </div>
              {b.clientPhone ? <a href={`tel:${b.clientPhone}`} className="press grid h-11 w-11 place-items-center rounded-full border border-line" aria-label={t('salon.call')}><Icon name="phone" /></a> : null}
            </div>
            {client ? <p className="mt-3 text-sm text-ink2">{client.lastVisitAt ? t('salon.been', { n: client.visits || 1, time: formatDateTime(client.lastVisitAt, lang) }) : t('salon.first_time')}</p> : null}
            {b.finishedAt ? <p className="mt-1 text-sm text-ink2">{t('salon.l_finished')} <span className="num">{formatTime(b.finishedAt, lang)}</span></p> : null}
          </section>
        </div>
      </div>

      {sheet === 'change' ? <BookingSheet start={{ booking: b }} onClose={() => setSheet(null)} onDone={() => setSheet(null)} /> : null}
      {sheet === 'finish' ? <FinishSheet booking={b} onClose={() => setSheet(null)} onDone={() => setSheet(null)} /> : null}
      {sheet === 'close' ? (
        <CloseSheet name={b.clientName} onClose={() => setSheet(null)} onPick={close} />
      ) : null}
    </OwnerLayout>
  );
}

function CloseSheet({ name, onClose, onPick }) {
  const { t } = useT();
  return (
    <Confirm title={t('salon.close_title', { name })} body={t('salon.close_body')} onClose={onClose}>
      <Button variant="danger" icon="close" onClick={() => onPick('cancelled')}>{t('salon.do_cancel')}</Button>
      <Button variant="danger" icon="user" onClick={() => onPick('noshow')}>{t('salon.do_noshow')}</Button>
    </Confirm>
  );
}
