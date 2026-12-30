// One window for a new booking and for changing one: who, what, with whom, when. Only free times are offered.
import { useMemo, useState } from 'react';
import Button from '../../components/Button.jsx';
import Chip, { ChipRow } from '../../components/Chip.jsx';
import Sheet from '../../components/Sheet.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useSalon } from '../../hooks/useSalon.jsx';
import { sectionsOn } from '../../services/salons.js';
import { searchClients } from '../../services/clients.js';
import { changeBooking, createBooking } from '../../services/salon/bookings.js';
import { setOffersOk } from '../../services/salon/offers.js';
import { normalizeOmanPhone } from '../../reports/csv.js';
import { addDaysKey, dayKey, formatTime } from '../../lib/time.js';
import { DEFAULTS, SECTION_LIST } from '../../config/app.js';
import { checkVisit, freeTimes, isOff, money, offered, omrBaisa, sameClient, STEP, sumItems, toHm, toMin, wantedTime, works } from '../../salon/logic.js';
import { duration } from '../../salon/words.js';
import { dayName, Field, TextField, wishText } from './parts.jsx';

const SOURCES = ['phone', 'whatsapp', 'instagram', 'facebook', 'walkin'];
const LENGTHS = [30, 45, 60, 90, 120, 150, 180];
const nowHm = () => formatTime(new Date(), 'en');
/** The half hour we are in, for somebody who is served right now. */
const thisHalf = () => toHm(Math.floor(toMin(nowHm()) / STEP) * STEP);

/** start: what is known already: { booking } to change one, { request }, { client }, { dayKey, time, staffUid }, { source }. */
export default function BookingSheet({ start, onClose, onDone }) {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const old = start.booking || null;
  const request = start.request || null;
  const sections = sectionsOn(app.salon?.sections || { hair: true });
  const today = dayKey();
  const first = useMemo(() => {
    const wish = wantedTime(request?.preferredDate);
    const c = start.client || null;
    const section = old?.section || request?.section || start.section || sections[0];
    return {
      clientId: c?.id || old?.clientId || null,
      clientName: old?.clientName || request?.customerName || c?.displayName || start.name || '',
      phone: old?.clientPhone || request?.customerPhone || c?.phone || start.phone || '',
      lang: old?.lang || request?.lang || lang,
      section,
      staffUid: old?.staffUid || start.staffUid || (app.role === 'stylist' && (app.me?.sections || []).includes(section) ? app.me.uid : ''),
      dayKey: old?.dayKey || (wish.dayKey >= today ? wish.dayKey : '') || start.dayKey || today,
      time: old?.time || wish.time || start.time || '',
      minutes: old?.minutes || DEFAULTS.visitMinutes[section],
      items: old?.items || [],
      stockId: old?.stockId || null,
      source: old?.source || (request ? 'website' : start.source || 'phone'),
      note: old?.note ?? request?.note ?? '',
      here: false,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [f, setF] = useState(first);
  const [bad, setBad] = useState({});
  const set = (patch) => {
    setF((cur) => ({ ...cur, ...patch }));
    setBad((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !(k in patch) && !(k === 'time' && 'here' in patch))));
  };

  const people = salon.team.filter((m) => (m.sections || []).includes(f.section));
  const member = salon.team.find((m) => m.uid === f.staffUid);
  const days = useMemo(() => {
    const list = Array.from({ length: 14 }, (_, i) => addDaysKey(today, i));
    return list.includes(f.dayKey) || !f.dayKey ? list : [...list, f.dayKey].sort();
  }, [today, f.dayKey]);
  const ignore = old?.id || null;
  const times = member && works(member, f.section, f.dayKey)
    ? freeTimes(salon.bookings, member, f.dayKey, f.minutes, app.settings, { ignore, after: f.dayKey === today ? toHm(Math.max(0, toMin(nowHm()) - STEP)) : null })
    : [];
  const services = (app.products || []).filter((p) => p.active && p.category !== 'retail' && (!p.section || p.section === f.section));
  const colours = offered(salon.stock, f.section);
  const known = f.clientId || old ? [] : searchClients(salon.clients, f.clientName).filter(() => f.clientName.trim().length > 1).slice(0, 4);

  const toggleItem = (p) => {
    const has = f.items.some((x) => x.id === p.id);
    set({ items: has ? f.items.filter((x) => x.id !== p.id) : [...f.items, { id: p.id, name: p.name || '', nameAr: p.nameAr || '', priceBaisa: omrBaisa(p.priceOmr), qty: 1 }] });
  };

  const save = () => {
    const phone = f.phone.trim() ? normalizeOmanPhone(f.phone) : null;
    const time = f.here ? thisHalf() : f.time;
    const visit = { ...f, time, dayKey: f.here ? today : f.dayKey, clientPhone: phone || null, phoneBad: phone === undefined };
    const errors = checkVisit(visit, { staff: salon.team, bookings: salon.bookings, settings: app.settings, today: old ? (old.dayKey < today ? old.dayKey : today) : today, ignore });
    if (f.here && errors.time === 'salon.err_hours') delete errors.time; // she is sitting there already
    setBad(errors);
    if (Object.keys(errors).length) return;
    const colour = salon.stock.find((i) => i.id === f.stockId);
    const extra = { staffName: member.name || '', choice: colour ? name({ en: colour.name, ar: colour.nameAr }) : old?.choice || '' };
    if (old) {
      const next = { section: visit.section, staffUid: visit.staffUid, staffName: extra.staffName, dayKey: visit.dayKey, time, minutes: visit.minutes, items: visit.items, stockId: visit.stockId, choice: extra.choice, note: visit.note.trim(), clientPhone: visit.clientPhone };
      changeBooking(app.salonId, old, Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(old[k] ?? null))));
      snack.show({ message: t('common.saved') });
      onDone?.(old.id);
      return;
    }
    const client = salon.clients.find((c) => c.id === f.clientId) || sameClient(salon.clients, { name: f.clientName, phone });
    const code = createBooking(app.salonId, { ...visit, ...extra, confirmed: !request }, { client, request });
    if (request?.offersOk && client && !client.offersOk) setOffersOk(app.salonId, client, true);
    snack.show({ message: t('salon.booked') });
    onDone?.(code);
  };

  const err = (k) => (bad[k] ? t(bad[k]) : null);
  return (
    <Sheet open modal onClose={onClose} title={t(old ? 'salon.change_booking' : 'salon.new_booking')}>
      <div className="max-h-[74vh] overflow-y-auto pb-2">
        <TextField label={t('salon.f_customer')} value={f.clientName} error={err('clientName')} maxLength={80} disabled={Boolean(old)} autoComplete="off" onChange={(v) => set({ clientName: v, clientId: null })} />
        {known.length ? (
          <div className="-mt-2 mb-4 flex flex-wrap gap-2">
            {known.map((c) => (
              <Chip key={c.id} icon="user" onClick={() => set({ clientId: c.id, clientName: c.displayName, phone: c.phone || f.phone })}>{c.displayName}</Chip>
            ))}
          </div>
        ) : null}
        <TextField label={t('salon.f_phone')} value={f.phone} error={err('clientPhone')} hint={t('salon.f_phone_hint')} inputMode="tel" dir="ltr" maxLength={16} onChange={(v) => set({ phone: v })} />
        {sections.length > 1 ? (
          <ChipRow label={t('salon.f_service')} value={f.section} onChange={(v) => set({ section: v, items: [], stockId: null, minutes: DEFAULTS.visitMinutes[v], staffUid: (member?.sections || []).includes(v) ? f.staffUid : '', time: '' })} options={SECTION_LIST.filter((s) => sections.includes(s.id)).map((s) => ({ value: s.id, label: name(s.name), icon: s.icon }))} />
        ) : null}
        {services.length ? (
          <fieldset className="mb-5 min-w-0">
            <legend className="label mb-2">{t('salon.f_items')}{f.items.length ? ` · ${money(sumItems(f.items), lang)}` : ''}</legend>
            <div className="flex flex-wrap gap-2">
              {services.map((p) => (
                <Chip key={p.id} selected={f.items.some((x) => x.id === p.id)} onClick={() => toggleItem(p)}>
                  {name({ en: p.name, ar: p.nameAr })} <span className="num text-[13px] opacity-75">{money(omrBaisa(p.priceOmr), lang)}</span>
                </Chip>
              ))}
            </div>
          </fieldset>
        ) : null}
        {colours.length ? (
          <fieldset className="mb-5 min-w-0">
            <legend className="label mb-2">{t('salon.f_colour')}</legend>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {colours.map((i) => (
                <Chip key={i.id} selected={f.stockId === i.id} onClick={() => set({ stockId: f.stockId === i.id ? null : i.id })}>
                  <span className="h-5 w-5 rounded-full border border-line" style={{ background: i.hex || 'var(--surface-2)' }} />
                  {name({ en: i.name, ar: i.nameAr })}
                </Chip>
              ))}
            </div>
          </fieldset>
        ) : null}
        <fieldset className="mb-5 min-w-0">
          <legend className="label mb-2">{t('salon.f_staff')}</legend>
          <div className="flex flex-wrap gap-2">
            {people.map((m) => {
              const off = isOff(m, f.dayKey);
              return <Chip key={m.uid} selected={f.staffUid === m.uid} onClick={() => set({ staffUid: m.uid, time: f.time })} className={off ? 'opacity-55' : ''}>{m.name}{off ? ` · ${t('salon.day_off')}` : ''}</Chip>;
            })}
            {!people.length ? <p className="text-sm text-ink2">{t('salon.nobody_does')}</p> : null}
          </div>
          {err('staffUid') ? <p role="alert" className="mt-2 text-sm text-risk">{err('staffUid')}</p> : null}
        </fieldset>
        {!old && f.dayKey === today ? (
          <div className="mb-5"><Chip icon="user" selected={f.here} onClick={() => set({ here: !f.here })}>{t('salon.here_now')}</Chip></div>
        ) : null}
        <ChipRow label={t('salon.f_minutes')} value={f.minutes} onChange={(v) => set({ minutes: v, time: f.time })} options={[...new Set([...LENGTHS, f.minutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: duration(lang, m) }))} />
        {!f.here ? (
          <>
            <fieldset className="mb-5 min-w-0">
              <legend className="label mb-2">{t('salon.f_day')}</legend>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {days.map((d) => (
                  <Chip key={d} selected={f.dayKey === d} onClick={() => set({ dayKey: d, time: f.time, here: false })}>{d === today ? t('salon.today') : dayName(d, lang)}</Chip>
                ))}
              </div>
              {err('dayKey') ? <p role="alert" className="mt-2 text-sm text-risk">{err('dayKey')}</p> : null}
            </fieldset>
            <fieldset className="mb-5 min-w-0">
              <legend className="label mb-2">{t('salon.f_time')}</legend>
              {request?.preferredDate ? <p className="mb-2 text-sm text-ink2">{t('salon.wanted')}: <span className="num">{wishText(request.preferredDate, lang)}</span></p> : null}
              {!member ? <p className="text-sm text-ink2">{t('salon.pick_staff_first')}</p> : (
                <div className="flex flex-wrap gap-2">
                  {[...new Set([...(old && f.dayKey === old.dayKey && f.staffUid === old.staffUid ? [old.time] : []), ...times])].sort().map((x) => <Chip key={x} selected={f.time === x} onClick={() => set({ time: x })} className="num !px-4">{x}</Chip>)}
                  {!times.length ? <p className="text-sm text-ink2">{t(isOff(member, f.dayKey) ? 'salon.err_off' : 'salon.no_times')}</p> : null}
                </div>
              )}
              {err('time') ? <p role="alert" className="mt-2 text-sm text-risk">{err('time')}</p> : null}
            </fieldset>
          </>
        ) : null}
        {!old && !request ? <ChipRow label={t('salon.f_source')} value={f.source} onChange={(v) => set({ source: v })} options={SOURCES.map((s) => ({ value: s, label: t(`salon.src_${s}`) }))} /> : null}
        <Field label={t('salon.f_note')}>
          {(id) => <textarea id={id} className="field min-h-[72px]" maxLength={300} value={f.note} onChange={(e) => set({ note: e.target.value })} />}
        </Field>
        <Button icon="check" onClick={save}>{t(old ? 'common.save' : f.here ? 'salon.start_now' : 'salon.book')}</Button>
      </div>
    </Sheet>
  );
}
