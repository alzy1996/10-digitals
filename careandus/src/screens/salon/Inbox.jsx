// One inbox for WhatsApp, Instagram, Facebook and the website. The answer, the booking and the order start here.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import Chip from '../../components/Chip.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { Empty } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT, translate } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { openChat, reply, takeChat, watchMessages, writeInWhatsApp } from '../../services/salon/chats.js';
import { metaReady } from '../../services/salon/meta.js';
import { normalizeOmanPhone } from '../../reports/csv.js';
import { demoMode } from '../../lib/firebase.js';
import { formatTime, toDate } from '../../lib/time.js';
import { byTime, freeTimes, isOpen, minutesBetween, money, omrBaisa, sameClient, windowOpen, works } from '../../salon/logic.js';
import { DEFAULTS } from '../../config/app.js';
import { duration } from '../../salon/words.js';
import BookingSheet from './BookingSheet.jsx';
import { KeepSheet } from './Shop.jsx';
import { passMessage } from './Visit.jsx';
import { passUrl } from '../../services/salon/bookings.js';
import { CHANNEL_ICON, dayName, DemoTag, TextField, wishText } from './parts.jsx';

const CHANNELS = ['whatsapp', 'instagram', 'facebook', 'website'];

export default function Inbox() {
  const { chatId } = useParams();
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const navigate = useNavigate();
  const [only, setOnly] = useState('all');
  const [fresh, setFresh] = useState(false);
  const [book, setBook] = useState(null);
  const chat = salon.chats.find((c) => c.id === chatId) || null;
  const requests = salon.requests.filter((r) => ['new', 'contacted'].includes(r.status || 'new'));
  const rows = useMemo(() => [
    ...salon.chats.map((c) => ({ id: c.id, channel: c.channel, name: c.name || c.handle, text: c.lastText, mine: c.lastFrom === 'salon', at: c.lastAt, unread: c.unread || 0, row: c })),
    ...(app.isManager || app.isStaff ? requests.map((r) => ({ id: r.id, channel: 'website', name: r.customerName || r.customerPhone, text: t('salon.asks_for', { service: t(`sections.${r.section}`), time: wishText(r.preferredDate, lang) }), at: r.createdAt, unread: (r.status || 'new') === 'new' ? 1 : 0, request: r })) : []),
  ].filter((x) => only === 'all' || x.channel === only).sort((a, b) => (toDate(b.at) || 0) - (toDate(a.at) || 0)), [salon.chats, requests, only, app.isManager, app.isStaff, t, lang]);

  const ago = (at) => {
    const m = minutesBetween(at || new Date(), salon.now);
    return m < 1 ? t('salon.now') : m < 24 * 60 ? duration(lang, m) : new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', timeZone: DEFAULTS.timezone }).format(toDate(at));
  };
  const list = (
    <>
      <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto pb-1">
        <Chip selected={only === 'all'} onClick={() => setOnly('all')}>{t('common.all')}</Chip>
        {CHANNELS.map((c) => <Chip key={c} icon={CHANNEL_ICON[c]} selected={only === c} onClick={() => setOnly(c)}>{t(`salon.src_${c}`)}</Chip>)}
      </div>
      {!metaReady && !demoMode && app.isManager ? (
        <button type="button" onClick={() => navigate('/owner/settings#meta')} className="press mb-3 flex w-full items-center gap-3 rounded-control border border-warn p-4 text-start text-sm"><Icon name="info" className="text-warn" /><span className="flex-1">{t('salon.not_connected')}</span><Icon name="chevron" className="text-ink2 rtl:-scale-x-100" /></button>
      ) : null}
      {rows.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface" data-testid="chats">
          {rows.map((x) => (
            <li key={`${x.channel}${x.id}`}>
              <button type="button" onClick={() => (x.request ? setBook({ request: x.request }) : navigate(`/inbox/${x.id}`))} aria-current={x.id === chatId || undefined} className={`press flex w-full items-center gap-3 p-4 text-start ${x.id === chatId ? 'bg-surface2' : 'active:bg-surface2'}`}>
                <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface2 font-semibold text-clay">{x.name?.trim()?.[0] || '·'}<span className="absolute -bottom-1 grid h-6 w-6 place-items-center rounded-full border border-line bg-surface text-ink ltr:-right-1 rtl:-left-1"><Icon name={CHANNEL_ICON[x.channel]} size={14} /></span></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate font-medium">{x.name}</span><span className="num shrink-0 text-[12px] text-ink2">{ago(x.at)}</span></span>
                  <span className={`block truncate text-[14px] ${x.unread ? 'font-medium text-ink' : 'text-ink2'}`}>{x.mine ? `${t('salon.you')}: ` : ''}{x.text}</span>
                </span>
                {x.unread ? <span className="num grid h-6 min-w-6 place-items-center rounded-full bg-risk px-1.5 text-[13px] font-semibold text-white">{x.unread}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : <Empty icon="chat" title={t('salon.no_chats')} body={t(metaReady || demoMode ? 'salon.no_chats_body' : 'salon.no_chats_meta')} />}
    </>
  );

  return (
    <OwnerLayout title={chat ? chat.name || chat.handle : t('nav.inbox')} back={Boolean(chatId)} wide actions={!chatId ? <button type="button" onClick={() => setFresh(true)} className="press grid h-12 w-12 place-items-center rounded-full bg-plum text-onplum" aria-label={t('salon.new_message')}><Icon name="plus" /></button> : null}>
      <div className="grid grid-cols-1 gap-6 desk:grid-cols-[380px_1fr]">
        <div className={chatId ? 'hidden desk:block' : ''}>{list}</div>
        <div className={chatId ? '' : 'hidden desk:block'}>
          {chat ? <Thread key={chat.id} chat={chat} onBook={setBook} /> : <div className="card hidden h-full min-h-[420px] place-items-center desk:grid"><Empty icon="chat" title={t('salon.pick_chat')} /></div>}
        </div>
      </div>
      {fresh ? <NewMessage onClose={() => setFresh(false)} onOpen={(id) => { setFresh(false); navigate(`/inbox/${id}`); }} /> : null}
      {book ? <BookingSheet start={book} onClose={() => setBook(null)} onDone={(code) => { setBook(null); navigate(`/booking/${code}`); }} /> : null}
    </OwnerLayout>
  );
}

function Thread({ chat, onBook }) {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(false);
  const end = useRef(null);
  const [messages] = useLive((cb) => watchMessages(app.salonId, chat.id, cb), [app.salonId, chat.id], []);
  useEffect(() => {
    openChat(app.salonId, chat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id, chat.unread]);
  // braces on purpose: newer browsers return a promise here, and an effect may only return its clean-up
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages?.length]);

  const phone = chat.channel === 'whatsapp' ? chat.handle : '';
  const client = salon.clients.find((c) => c.id === chat.clientId) || (phone ? sameClient(salon.clients, { phone }) : null);
  const visit = client ? salon.bookings.filter((b) => b.clientId === client.id && isOpen(b)).sort(byTime)[0] : null;
  const open = windowOpen(chat, salon.now);
  const direct = demoMode || (metaReady && open);
  const closed = !direct && (chat.channel !== 'whatsapp' || !chat.handle?.startsWith('+')); // a customer who hides the number can only be answered here
  const l = client?.lang === 'en' || (!client && lang === 'en') ? 'en' : /[؀-ۿ]/.test((messages || []).filter((m) => m.from === 'customer').at(-1)?.text || '') ? 'ar' : lang;
  const label = (x) => (l === 'ar' ? x.nameAr || x.name : x.name || x.nameAr);

  // answers from the salon's own numbers, ready to send or to change
  const quick = useMemo(() => {
    const out = [];
    if (visit) out.push({ key: 'code', text: passMessage(visit, app.salon, `${passUrl(app.salonId, visit.id)}?lang=${l}`) });
    const free = salon.team.filter((m) => (m.sections || []).some((s) => works(m, s, salon.today))).flatMap((m) => freeTimes(salon.bookings, m, salon.today, 60, app.settings, { after: formatTime(salon.now, 'en') }));
    const times = [...new Set(free)].sort().slice(0, 6);
    out.push({ key: 'times', text: times.length ? translate(l, 'salon.qa_times', { times: times.join(' · ') }) : translate(l, 'salon.qa_full') });
    const prices = (app.products || []).filter((p) => p.active && p.category === 'service').slice(0, 10);
    if (prices.length) out.push({ key: 'prices', text: `${translate(l, 'salon.qa_prices')}\n${prices.map((p) => `- ${label(p)}: ${money(omrBaisa(p.priceOmr), l)}`).join('\n')}` });
    const p = app.settings?.place;
    if (p) out.push({ key: 'place', text: translate(l, 'salon.qa_place', { link: `https://maps.google.com/?q=${p.latitude},${p.longitude}` }) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit, salon.bookings, salon.team, salon.today, app.products, app.settings, app.salon, l]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await reply(app.salonId, chat, body, { open });
      setText('');
    } catch (e) {
      snack.show({ message: t(['closed', 'not-connected'].includes(e.code) ? `salon.send_${e.code}` : 'salon.send_failed'), tone: 'risk' });
    } finally {
      setBusy(false);
    }
  };
  let day = '';

  return (
    <section className="card flex flex-col overflow-hidden" style={{ height: 'calc(100dvh - 190px)', minHeight: 440 }}>
      <header className="flex items-center gap-2 border-b border-line p-3 ps-4">
        <Icon name={CHANNEL_ICON[chat.channel]} className="text-clay" />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{chat.name || chat.handle}</span><span className="num block truncate text-[13px] text-ink2 rtl:text-right" dir="ltr">{chat.handle}</span></span>
        <DemoTag row={chat} />
        <Button full={false} variant="secondary" className="!min-h-tap !px-4 !text-[15px]" onClick={() => takeChat(app.salonId, chat, chat.takenBy !== app.me?.uid)}>{chat.takenBy === app.me?.uid ? t('salon.mine') : chat.takenBy ? salon.staff.find((m) => m.uid === chat.takenBy)?.name || t('salon.taken') : t('salon.take')}</Button>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto bg-bg p-4" data-testid="messages">
        {(messages || []).map((m) => {
          const d = m.at ? dayName(new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULTS.timezone }).format(toDate(m.at)), lang) : '';
          const head = d !== day ? d : '';
          day = d;
          const mine = m.from === 'salon';
          return (
            <div key={m.id}>
              {head ? <p className="my-3 text-center text-[12px] text-ink2">{head}</p> : null}
              <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[82%] rounded-[16px] px-4 py-2.5 ${mine ? 'bg-plum text-onplum' : 'border border-line bg-surface'}`}>
                  <p className="whitespace-pre-line break-words text-[15px] leading-relaxed" dir="auto">{m.text}</p>
                  <p className="num mt-1 text-end text-[11px] opacity-70">{formatTime(m.at, lang)}{mine ? ` · ${t(`salon.ms_${m.status || 'sent'}`)}` : ''}</p>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <div className="border-t border-line p-3">
        <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto pb-1">
          <Button full={false} variant="secondary" icon="calendar" className="!min-h-tap shrink-0 !px-4 !text-[15px]" onClick={() => (visit ? navigate(`/booking/${visit.id}`) : onBook({ client, name: client ? '' : chat.name, phone, source: chat.channel }))}>{visit ? `${dayName(visit.dayKey, lang)} ${visit.time}` : t('salon.book')}</Button>
          <Button full={false} variant="secondary" icon="bag" className="!min-h-tap shrink-0 !px-4 !text-[15px]" onClick={() => setKeep(true)}>{t('salon.keep_one')}</Button>
          {quick.map((q) => <Chip key={q.key} className="shrink-0 !min-h-tap !px-4" onClick={() => setText(q.text)}>{t(`salon.q_${q.key}`)}</Chip>)}
        </div>
        {closed ? <p className="mb-2 rounded-control bg-surface2 p-3 text-sm text-ink2">{t(metaReady ? 'salon.send_closed' : 'salon.send_not-connected')}</p> : null}
        <div className="flex items-end gap-2">
          <textarea className="field max-h-[150px] min-h-[52px] flex-1 resize-none" rows={Math.min(5, text.split('\n').length)} dir="auto" value={text} maxLength={1000} disabled={closed} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } }} placeholder={t('salon.write')} aria-label={t('salon.write')} />
          <button type="button" disabled={!text.trim() || busy || closed} onClick={send} className="press grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full bg-plum text-onplum disabled:opacity-40" aria-label={t(direct ? 'salon.send' : 'salon.send_wa')}><Icon name={direct ? 'send' : 'whatsapp'} className="rtl:-scale-x-100" /></button>
        </div>
        {!direct && !closed ? <p className="mt-2 text-[12px] text-ink2">{t('salon.through_wa')}</p> : null}
      </div>
      {keep ? <KeepSheet start={{ name: client?.displayName || chat.name, phone: client?.phone || phone, clientId: client?.id, source: chat.channel }} onClose={() => setKeep(false)} /> : null}
    </section>
  );
}

function NewMessage({ onClose, onOpen }) {
  const { t } = useT();
  const app = useApp();
  const salon = useSalon();
  const [f, setF] = useState({ phone: '', name: '', text: '' });
  const [bad, setBad] = useState(null);
  const go = () => {
    const phone = normalizeOmanPhone(f.phone);
    if (!phone) return setBad('site.err_phone');
    const chat = salon.chats.find((c) => c.channel === 'whatsapp' && c.handle === phone);
    if (chat && !f.text.trim()) return onOpen(chat.id);
    const client = sameClient(salon.clients, { phone });
    writeInWhatsApp(app.salonId, { phone, name: client?.displayName || f.name.trim(), clientId: client?.id || null, text: f.text.trim() || t('salon.hello'), chat: chat || null });
    return onOpen(`wa_${phone.replace(/\D/g, '')}`);
  };
  return (
    <Sheet open modal onClose={onClose} title={t('salon.new_message')}>
      <TextField label={t('salon.f_phone')} inputMode="tel" dir="ltr" maxLength={16} value={f.phone} error={bad ? t(bad) : null} onChange={(v) => { setF({ ...f, phone: v }); setBad(null); }} />
      <TextField label={t('salon.f_customer')} maxLength={80} value={f.name} onChange={(v) => setF({ ...f, name: v })} />
      <TextField label={t('salon.write')} maxLength={1000} value={f.text} onChange={(v) => setF({ ...f, text: v })} />
      <Button icon="whatsapp" onClick={go}>{t('salon.send_wa')}</Button>
    </Sheet>
  );
}
