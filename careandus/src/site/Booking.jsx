import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useScene, passed, easeOut } from './motion.js';
import { dayKey, fromKey, monthGrid, todayIn, weekdayHeads } from './calendar.js';
import { bookingText, checkBooking, niceDay, openChat, TIMES } from './booking.js';
import { siteOffers, siteSalon, siteSalonId } from './salon.js';
import { sendRequest } from '../services/requests.js';
import { newCode, passUrl, showCode } from '../services/salon/bookings.js';
import { demoMode } from '../lib/firebase.js';
import { useApp } from '../hooks/useApp.jsx';
import { useT } from '../lib/i18n/useT.js';
import { DEFAULTS } from '../config/app.js';
import Mark from './Mark.jsx';

const QrCode = lazy(() => import('../components/QrCode.jsx'));

const EMPTY = { name: '', phone: '', day: '', time: '', code: '', service: 'nails', guests: '1', note: '', offers: false };

function Input({ icon, id, label, error, children }) {
  return (
    <div className={`cu-field ${error ? 'is-bad' : ''}`}>
      <label htmlFor={id}>
        <Mark name={icon} />
        <span className="cu-sr">{label}</span>
      </label>
      {children}
      {error ? <em role="alert">{error}</em> : null}
    </div>
  );
}

/** Left: the month. Right: the appointment card. A tap on a day fills the card. */
export default function Booking({ service, onService }) {
  const { t, lang, name } = useT();
  const app = useApp();
  const today = useMemo(() => todayIn(DEFAULTS.timezone), []);
  const [form, setForm] = useState(EMPTY);
  const [bad, setBad] = useState({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false); // the salon's number is on its way, then WhatsApp opens
  const [salon, setSalon] = useState(undefined); // undefined: no answer yet, null: this website belongs to no salon
  const [pass, setPass] = useState(null); // { salonId, code }: the request is stored and has a barcode
  const [offers, setOffers] = useState([]);
  const [month, setMonth] = useState(() => {
    const d = fromKey(today);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const card = useRef(null);
  const left = useRef(null);

  useEffect(() => {
    let on = true;
    siteSalon(app.salonId).then(
      (s) => on && setSalon(s),
      (err) => console.warn('[site] the salon did not answer; it is asked again when the form is sent', err),
    );
    siteOffers(app.salonId).then((list) => on && setOffers(list), () => {}); // no offers without a connection
    return () => {
      on = false;
    };
  }, [app.salonId]);

  const set = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setBad((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !(k in patch))));
    setDone(false);
  };

  useScene(card, (f) => {
    // the card floats: it climbs a little faster than the page behind it
    const p = 1 - Math.min(1, Math.max(0, (f.top - f.vh * 0.1) / (f.vh * 0.7)));
    card.current.style.transform = `translate3d(0,${(-26 * p).toFixed(1)}px,0)`;
  });
  useScene(left, (f) => {
    left.current.style.setProperty('--in', easeOut(passed(f, 0.96, 0.62)).toFixed(3));
  });

  const heads = useMemo(() => weekdayHeads(lang), [lang]);
  const weeks = useMemo(() => monthGrid(month.y, month.m, lang), [month, lang]);
  const title = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' }).format(new Date(month.y, month.m, 1));
  const num = useMemo(() => new Intl.NumberFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { useGrouping: false }), [lang]);
  const move = (n) => setMonth(({ y, m }) => ({ y: new Date(y, m + n, 1).getFullYear(), m: new Date(y, m + n, 1).getMonth() }));
  const isFirst = month.y === fromKey(today).getFullYear() && month.m === fromKey(today).getMonth();

  const submit = (e) => {
    e.preventDefault();
    if (busy) return;
    const f = { ...form, service };
    const errors = checkBooking(f, today);
    setBad(errors);
    if (Object.keys(errors).length) {
      card.current.querySelector(`#bk-${Object.keys(errors)[0]}`)?.focus();
      return;
    }
    const code = newCode();
    // the demo keeps the booking in its own sample salon: open it with the staff door and it waits in the inbox
    const answer = demoMode ? siteSalonId().then((id) => ({ id, tryAtHome: true })) : salon === undefined ? siteSalon(app.salonId) : Promise.resolve(salon);
    const note = [f.guests !== '1' ? `${t('site.f_guests')}: ${f.guests}` : '', f.code, f.note].filter(Boolean).join(' · ');
    const saved = answer
      .then(async (s) => {
        if (!s?.tryAtHome) return;
        await sendRequest(s.id, { section: service, customerName: f.name, customerPhone: f.phone, preferredDate: `${f.day} ${f.time}`, note, lang, offersOk: f.offers, code });
        setPass({ salonId: s.id, code });
      })
      .catch((err) => console.warn('[site] the request was not saved; the WhatsApp message still carries it', err));
    setBusy(true);
    // the message carries the page of the booking, so the customer finds the barcode in the chat again
    const text = (s) => [bookingText(f, t, lang), s?.tryAtHome ? `${passUrl(s.id, code)}?lang=${lang}` : ''].filter(Boolean).join('\n');
    (demoMode ? saved : openChat(salon, answer, text, saved)).finally(() => {
      setBusy(false);
      setDone(true);
    });
  };
  const msg = (k) => (bad[k] ? t(bad[k]) : null);

  return (
    <section className="cu-booking" id="book">
      <div ref={left} className="cu-month">
        <p className="cu-script">
          {t('site.month_label')} <Mark name="heartfull" />
        </p>
        <h2>{t('site.month_title')}</h2>
        <p className="cu-text">{t('site.month_text')}</p>
        <div className="cu-cal" role="group" aria-label={title}>
          <div className="cu-cal-bar">
            <button type="button" onClick={() => move(-1)} disabled={isFirst} aria-label={t('site.prev_month')}>
              <Mark name="left" className="cu-flip" />
            </button>
            <strong aria-live="polite">{title}</strong>
            <button type="button" onClick={() => move(1)} aria-label={t('site.next_month')}>
              <Mark name="chevron" className="cu-flip" />
            </button>
          </div>
          <div className="cu-cal-row is-head">
            {heads.map((h) => (
              <span key={h.full} className={h.marked ? 'is-marked' : ''} title={h.full}>
                {h.head}
              </span>
            ))}
          </div>
          {weeks.map((row) => (
            <div key={row[0].key} className="cu-cal-row">
              {row.map((d) =>
                d.out ? (
                  <span key={d.key} />
                ) : (
                  <button
                    key={d.key}
                    type="button"
                    disabled={d.key < today}
                    className={`${d.marked ? 'is-marked' : ''} ${d.key === today ? 'is-today' : ''}`}
                    aria-pressed={form.day === d.key}
                    aria-label={niceDay(d.key, lang)}
                    onClick={() => set({ day: d.key })}
                  >
                    {num.format(d.day)}
                  </button>
                ),
              )}
            </div>
          ))}
        </div>
      </div>

      <form ref={card} className="cu-card" onSubmit={submit} noValidate>
        {pass ? (
          <div className="cu-pass" role="status">
            <h2>{t('site.pass_title')}</h2>
            <p>{t('site.pass_text')}</p>
            <Suspense fallback={<span className="cu-pass-wait" />}>
              <QrCode value={passUrl(pass.salonId, pass.code)} size={232} label={t('salon.barcode')} />
            </Suspense>
            <strong dir="ltr">{showCode(pass.code)}</strong>
            <span>{niceDay(form.day, lang)} · {form.time}</span>
            <Link className="cu-book" to={`/b/${pass.salonId}/${pass.code}`}>{t('site.pass_open')}</Link>
            <button type="button" className="cu-again" onClick={() => { setPass(null); setDone(false); setForm(EMPTY); }}>{t('site.pass_again')}</button>
          </div>
        ) : (
          <>
        <h2>{t('site.card_title')}</h2>
        <p>{t('site.card_text')}</p>
        {offers.slice(0, 2).map((o) => (
          <div key={o.id} className="cu-offer">
            <b>{t('site.offers_now')}{o.discountPct ? ` · ${o.discountPct}%` : ''}</b>
            <span>{name({ en: o.title, ar: o.titleAr })}</span>
            <small>{t('salon.of_until', { day: niceDay(o.to, lang) })}</small>
          </div>
        ))}
        <Input icon="user" id="bk-name" label={t('site.f_name')} error={msg('name')}>
          <input id="bk-name" value={form.name} placeholder={t('site.f_name')} autoComplete="name" maxLength={60} onChange={(e) => set({ name: e.target.value })} />
        </Input>
        <Input icon="phone" id="bk-phone" label={t('site.f_phone')} error={msg('phone')}>
          <input id="bk-phone" value={form.phone} placeholder={t('site.f_phone')} inputMode="tel" autoComplete="tel" maxLength={16} dir={form.phone ? 'ltr' : undefined} onChange={(e) => set({ phone: e.target.value })} />
        </Input>
        <Input icon="day" id="bk-day" label={t('site.f_day')} error={msg('day')}>
          <input id="bk-day" type="date" min={today} max={dayKey(new Date(fromKey(today).getFullYear() + 1, 0, 0))} value={form.day} data-empty={!form.day} data-hint={t('site.f_day')} data-value={niceDay(form.day, lang)}
            onChange={(e) => {
              set({ day: e.target.value });
              if (e.target.value) setMonth({ y: fromKey(e.target.value).getFullYear(), m: fromKey(e.target.value).getMonth() });
            }} />
        </Input>
        <Input icon="clock" id="bk-time" label={t('site.f_time')} error={msg('time')}>
          <select id="bk-time" value={form.time} data-empty={!form.time} onChange={(e) => set({ time: e.target.value })}>
            <option value="" disabled>{t('site.f_time')}</option>
            {TIMES.map((x) => <option key={x}>{x}</option>)}
          </select>
        </Input>
        <Input icon="code" id="bk-code" label={t('site.f_code_long')}>
          <input id="bk-code" value={form.code} placeholder={t('site.f_code_long')} maxLength={12} autoCapitalize="characters" onChange={(e) => set({ code: e.target.value })} />
        </Input>
        <div className="cu-pair">
          <label>
            <b>{t('site.f_service')}</b>
            <select value={service} onChange={(e) => onService(e.target.value)}>
              {['nails', 'hair', 'beard'].map((s) => <option key={s} value={s}>{t(`site.${s}`)}</option>)}
            </select>
          </label>
          <label>
            <b>{t('site.f_guests')}</b>
            <select value={form.guests} onChange={(e) => set({ guests: e.target.value })}>
              {['1', '2', '3', '4', '5+'].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <Input icon="note" id="bk-note" label={t('site.f_note')}>
          <input id="bk-note" value={form.note} placeholder={t('site.f_note')} maxLength={200} onChange={(e) => set({ note: e.target.value })} />
        </Input>
        <label className="cu-yes">
          <input type="checkbox" checked={form.offers} onChange={(e) => set({ offers: e.target.checked })} />
          <span>{t('site.f_offers')}</span>
        </label>
        <button type="submit" className="cu-book" disabled={busy}>{t(busy ? 'site.wa_wait' : 'site.book_now')}</button>
        <p className="cu-card-foot" role="status">{done ? t('site.book_done') : ''}</p>
          </>
        )}
      </form>
    </section>
  );
}
