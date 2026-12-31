// Offers: written once in both languages, then one tap for the website, WhatsApp, Instagram, Facebook and every other
// app on the phone. WhatsApp reaches only customers who said yes, and nobody twice.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import { ChipRow, Tag } from '../../components/Chip.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { Empty, Section } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT, translate } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { sectionsOn } from '../../services/salons.js';
import { searchClients } from '../../services/clients.js';
import { markSent, saveOffer, setOffersOk, watchSends } from '../../services/salon/offers.js';
import { writeInWhatsApp } from '../../services/salon/chats.js';
import { metaOffer, metaPost, metaReady } from '../../services/salon/meta.js';
import { downloadBlob, shareFile } from '../../reports/agreementCardPdf.js';
import { addDaysKey } from '../../lib/time.js';
import { appUrl } from '../../lib/url.js';
import { isDayKey, num, offerQueue, offerRuns } from '../../salon/logic.js';
import { count } from '../../salon/words.js';
import { offerCard } from './offerCard.js';
import { dayName, DemoTag, Field, List, TextField } from './parts.jsx';

const long = { weekday: 'long', day: 'numeric', month: 'long' };

/** The words of an offer in one language, with the salon's name, the last day and the way to book. */
/** What Meta answers when the offer cannot go out at all. */
const META_WHY = ['token', 'payment', 'template', 'locked', 'network', 'offer-over'];

export function offerText(o, salon, l) {
  const pick = (en, ar) => (l === 'ar' ? ar || en : en || ar) || '';
  return [
    `${pick(salon?.name, salon?.nameAr)} · ${pick(o.title, o.titleAr)}`,
    pick(o.text, o.textAr),
    o.discountPct ? translate(l, 'salon.wa_offer_pct', { n: o.discountPct }) : '',
    translate(l, 'salon.wa_offer_until', { day: dayName(o.to, l, long) }),
    translate(l, 'salon.wa_offer_book', { link: appUrl('/') }),
  ].filter(Boolean).join('\n');
}

export default function Offers() {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const [form, setForm] = useState(null);
  const [send, setSend] = useState(null);
  const [people, setPeople] = useState(false);
  const [sends] = useLive(app.isStaff ? (cb) => watchSends(app.salonId, cb) : null, [app.salonId, app.isStaff], []);
  const sections = sectionsOn(app.salon?.sections || { hair: true });
  const { today } = salon;
  const list = [...salon.offers].sort((a, b) => Number(offerRuns(b)) - Number(offerRuns(a)) || (a.from < b.from ? 1 : -1));
  const yes = salon.clients.filter((c) => c.offersOk === true && c.phone).length;
  const state = (o) => (!o.active ? 'off' : o.to < today ? 'over' : o.from > today ? 'soon' : 'on');
  const fresh = () => setForm({ title: '', titleAr: '', text: '', textAr: '', section: null, discountPct: '', from: today, to: addDaysKey(today, 6), active: true });
  const current = send ? salon.offers.find((o) => o.id === send) : null;

  return (
    <OwnerLayout title={t('nav.offers')} actions={app.isManager ? <button type="button" onClick={fresh} className="press grid h-12 w-12 place-items-center rounded-full bg-plum text-onplum" aria-label={t('salon.new_offer')}><Icon name="plus" /></button> : null}>
      <section className="card mb-6 flex flex-wrap items-center gap-3 p-4">
        <Icon name="users" className="text-clay" />
        <div className="min-w-[200px] flex-1"><p className="font-medium">{t('salon.of_people', { n: count(lang, 'customer', yes) })}</p><p className="text-sm text-ink2">{t('salon.of_people_sub')}</p></div>
        <Button full={false} variant="secondary" onClick={() => setPeople(true)}>{t('salon.of_choose')}</Button>
      </section>
      <Section title={t('nav.offers')}>
        {list.length ? (
          <ul className="grid grid-cols-1 gap-3 desk:grid-cols-2" data-testid="offers">
            {list.map((o) => {
              const s = state(o);
              const got = (sends || []).filter((x) => x.offerId === o.id && x.status !== 'failed').length;
              return (
                <li key={o.id} className="card p-5">
                  <div className="flex items-start gap-3">
                    {o.discountPct ? <span className="num font-display text-[34px] leading-none">{o.discountPct}%</span> : null}
                    <div className="min-w-0 flex-1"><p className="font-display text-lg leading-snug">{name({ en: o.title, ar: o.titleAr })}</p><p className="mt-0.5 text-sm text-ink2">{o.section ? `${t(`sections.${o.section}`)} · ` : ''}{t('salon.of_until', { day: dayName(o.to, lang) })}</p></div>
                    <DemoTag row={o} />
                    <Tag tone={{ on: 'ok', soon: 'warn', over: 'neutral', off: 'neutral' }[s]}>{t(`salon.of_${s}`)}</Tag>
                  </div>
                  {o.text || o.textAr ? <p className="mt-3 whitespace-pre-line text-[15px]">{name({ en: o.text, ar: o.textAr })}</p> : null}
                  <p className="mt-3 text-[13px] text-ink2">{t('salon.of_sent', { n: count(lang, 'customer', got) })}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {['on', 'soon'].includes(s) ? <Button full={false} icon="send" className="!min-h-btn2 !text-[16px]" onClick={() => setSend(o.id)}>{t('salon.of_send')}</Button> : null}
                    {app.isManager ? <Button full={false} variant="secondary" onClick={() => setForm({ ...o, discountPct: o.discountPct ? String(o.discountPct) : '' })}>{t('salon.edit')}</Button> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty icon="megaphone" title={t('salon.no_offers')} body={t('salon.no_offers_body')} action={app.isManager ? <Button icon="plus" onClick={fresh}>{t('salon.new_offer')}</Button> : null} />}
      </Section>
      {form ? <OfferForm offer={form} sections={sections} onClose={() => setForm(null)} onSaved={(id, isNew) => { setForm(null); if (isNew) setSend(id); }} /> : null}
      {current ? <SendSheet offer={current} sends={sends || []} onPeople={() => { setSend(null); setPeople(true); }} onClose={() => setSend(null)} /> : null}
      {people ? <PeopleSheet onClose={() => setPeople(false)} /> : null}
    </OwnerLayout>
  );
}

function OfferForm({ offer, sections, onClose, onSaved }) {
  const { t } = useT();
  const app = useApp();
  const snack = useSnackbar();
  const [f, setF] = useState(offer);
  const [bad, setBad] = useState({});
  const set = (p) => {
    setF((c) => ({ ...c, ...p }));
    setBad((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !(k in p))));
  };
  const save = () => {
    const pct = f.discountPct === '' ? null : num(f.discountPct);
    const errors = {};
    if (!f.title.trim() && !f.titleAr.trim()) errors.titleAr = 'salon.err_title';
    if (pct !== null && (!Number.isInteger(pct) || pct < 1 || pct > 100)) errors.discountPct = 'salon.err_pct';
    if (!isDayKey(f.from)) errors.from = 'salon.err_day';
    if (!isDayKey(f.to) || f.to < f.from) errors.to = 'salon.err_until';
    setBad(errors);
    if (Object.keys(errors).length) return;
    const id = saveOffer(app.salonId, { ...f, title: f.title.trim(), titleAr: f.titleAr.trim(), text: f.text?.trim() || '', textAr: f.textAr?.trim() || '', discountPct: pct });
    snack.show({ message: t('common.saved') });
    onSaved(id, !offer.id);
  };
  const err = (k) => (bad[k] ? t(bad[k]) : null);
  return (
    <Sheet open modal onClose={onClose} title={t(offer.id ? 'salon.edit' : 'salon.new_offer')}>
      <div className="max-h-[74vh] overflow-y-auto pb-2">
        <TextField label={t('salon.of_title_ar')} dir="rtl" maxLength={80} value={f.titleAr} error={err('titleAr')} onChange={(v) => set({ titleAr: v })} />
        <TextField label={t('salon.of_title_en')} dir="ltr" maxLength={80} value={f.title} onChange={(v) => set({ title: v, titleAr: f.titleAr })} />
        <Field label={t('salon.of_text_ar')}>{(id) => <textarea id={id} dir="rtl" className="field min-h-[72px]" maxLength={400} value={f.textAr || ''} onChange={(e) => set({ textAr: e.target.value })} />}</Field>
        <Field label={t('salon.of_text_en')}>{(id) => <textarea id={id} dir="ltr" className="field min-h-[72px]" maxLength={400} value={f.text || ''} onChange={(e) => set({ text: e.target.value })} />}</Field>
        {sections.length > 1 ? <ChipRow label={t('salon.f_service')} value={f.section || null} onChange={(v) => set({ section: v })} options={[{ value: null, label: t('common.all') }, ...sections.map((s) => ({ value: s, label: t(`sections.${s}`) }))]} /> : null}
        <TextField num label={t('salon.of_pct')} hint={t('salon.of_pct_hint')} value={f.discountPct ?? ''} error={err('discountPct')} onChange={(v) => set({ discountPct: v })} />
        <div className="grid grid-cols-2 gap-3">
          <TextField type="date" label={t('salon.of_from')} value={f.from} error={err('from')} onChange={(v) => set({ from: v })} />
          <TextField type="date" label={t('salon.of_to')} value={f.to} error={err('to')} onChange={(v) => set({ to: v })} />
        </div>
        <ChipRow value={f.active} onChange={(v) => set({ active: v })} options={[{ value: true, label: t('salon.of_active') }, { value: false, label: t('salon.of_off') }]} />
        <Button icon="check" onClick={save}>{t('common.save')}</Button>
      </div>
    </Sheet>
  );
}

function SendSheet({ offer, sends, onPeople, onClose }) {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const [picture, setPicture] = useState(null);
  const [busy, setBusy] = useState(null);
  const url = useRef(null);
  const queue = useMemo(() => offerQueue(salon.clients, sends, offer.id), [salon.clients, sends, offer.id]);
  const next = queue[0];
  const text = offerText(offer, app.salon, lang);
  const both = `${offerText(offer, app.salon, 'ar')}\n\n${offerText(offer, app.salon, 'en')}`;

  useEffect(() => {
    let on = true;
    offerCard(offer, { salonEn: app.salon?.name || '', salonAr: app.salon?.nameAr || '', phone: app.salon?.whatsapp || '', until: { en: translate('en', 'salon.of_until', { day: dayName(offer.to, 'en') }), ar: translate('ar', 'salon.of_until', { day: dayName(offer.to, 'ar') }) } }).then((blob) => {
      if (!on || !blob) return;
      url.current = URL.createObjectURL(blob);
      setPicture({ blob, url: url.current });
    }).catch((e) => console.warn('[offers] the picture could not be drawn', e));
    return () => {
      on = false;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = null;
    };
  }, [offer, app.salon]);

  const one = () => {
    const l = next.lang === 'en' ? 'en' : next.lang === 'ar' ? 'ar' : lang;
    markSent(app.salonId, offer.id, next.id);
    writeInWhatsApp(app.salonId, { phone: next.phone, name: next.displayName, clientId: next.id, kind: 'offer', refId: offer.id, text: offerText(offer, app.salon, l), chat: salon.chats.find((c) => c.channel === 'whatsapp' && c.handle === next.phone) || null });
  };
  const everywhere = async () => {
    setBusy('meta');
    const bad = [];
    try {
      const card = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(picture.blob); });
      const p = await metaPost(app.salonId, offer.id, card, both);
      for (const k of ['facebook', 'instagram']) if (p[k] && p[k] !== 'ok') bad.push(`${k}: ${p[k]}`);
      let left = 1;
      while (left > 0) {
        const r = await metaOffer(app.salonId, offer.id);
        if (r.failed) bad.push(t('salon.of_failed', { n: r.failed }));
        if (!r.sent && r.left) break;
        left = r.left;
      }
    } catch (e) {
      bad.push(META_WHY.includes(e.code) ? t(`salon.meta_${e.code}`) : e.message);
    } finally {
      setBusy(null);
    }
    snack.show(bad.length ? { message: bad.join(' · ').slice(0, 160), tone: 'risk', duration: 9000 } : { message: t('salon.of_all_sent') });
  };
  const share = async () => {
    if (!picture) return;
    try {
      await navigator.clipboard.writeText(both);
      snack.show({ message: t('salon.of_text_copied') });
    } catch { /* the share window carries the text too */ }
    const done = await shareFile(picture.blob, `offer-${offer.id}.jpg`, both);
    if (!done) downloadBlob(picture.blob, `offer-${offer.id}.jpg`);
  };

  return (
    <Sheet open modal onClose={onClose} title={t('salon.of_send')}>
      <div className="max-h-[76vh] overflow-y-auto pb-2">
        <div className="mb-5 grid grid-cols-[128px_1fr] gap-4">
          {picture ? <img src={picture.url} alt={text} className="w-full rounded-control border border-line" /> : <div className="aspect-[4/5] rounded-control bg-surface2" style={{ animation: 'pulse-soft 1.2s infinite' }} />}
          <p className="max-h-[170px] overflow-y-auto whitespace-pre-line text-[14px] leading-relaxed">{text}</p>
        </div>
        {metaReady ? <Button icon="send" busy={busy === 'meta'} disabled={!picture || Boolean(busy)} onClick={everywhere} className="mb-2">{t('salon.of_everywhere')}</Button> : null}
        {metaReady ? <p className="mb-5 text-sm text-ink2">{t('salon.of_paid', { n: count(lang, 'customer', queue.length) })}</p> : null}
        <List className="mb-4">
          <li className="p-4">
            <div className="mb-3 flex items-center gap-3"><Icon name="whatsapp" className="text-clay" /><span className="flex-1"><span className="block font-medium">WhatsApp</span><span className="block text-[13px] text-ink2">{queue.length ? t('salon.of_left', { n: count(lang, 'customer', queue.length) }) : t('salon.of_nobody')}</span></span></div>
            {next ? <Button variant={metaReady ? 'secondary' : 'primary'} icon="whatsapp" onClick={one}>{t('salon.of_next', { name: next.displayName })}</Button> : <Button variant="secondary" icon="users" onClick={onPeople}>{t('salon.of_choose')}</Button>}
          </li>
          <li className="p-4">
            <div className="mb-3 flex items-center gap-3"><Icon name="instagram" className="text-clay" /><span className="flex-1"><span className="block font-medium">{t('salon.of_social')}</span><span className="block text-[13px] text-ink2">{t('salon.of_social_sub')}</span></span></div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" icon="share" disabled={!picture} onClick={share}>{t('salon.of_share')}</Button>
              <Button variant="secondary" icon="download" disabled={!picture} onClick={() => downloadBlob(picture.blob, `offer-${offer.id}.jpg`)}>{t('salon.of_picture')}</Button>
            </div>
          </li>
          <li className="flex items-center gap-3 p-4"><Icon name="globe" className="text-clay" /><span className="flex-1"><span className="block font-medium">{t('salon.of_site')}</span><span className="block text-[13px] text-ink2">{t(offerRuns(offer) ? 'salon.of_site_on' : 'salon.of_site_soon')}</span></span><Icon name="check" className="text-ok" /></li>
        </List>
        {!metaReady && app.isManager ? <MetaHint /> : null}
      </div>
    </Sheet>
  );
}

function MetaHint() {
  const { t } = useT();
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/owner/settings#meta')} className="press flex w-full items-center gap-3 rounded-control bg-surface2 p-4 text-start text-sm">
      <Icon name="info" className="text-clay" />
      <span className="flex-1">{t('salon.of_meta_hint')}</span>
      <Icon name="chevron" className="text-ink2 rtl:-scale-x-100" />
    </button>
  );
}

function PeopleSheet({ onClose }) {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const [q, setQ] = useState('');
  const list = (q ? searchClients(salon.clients, q) : salon.clients).filter((c) => c.phone).slice(0, 60);
  const ask = (c) => writeInWhatsApp(app.salonId, { phone: c.phone, name: c.displayName, clientId: c.id, text: translate(lang, 'salon.wa_ask_offers', { name: c.displayName, salon: (lang === 'ar' ? app.salon?.nameAr || app.salon?.name : app.salon?.name || app.salon?.nameAr) || '' }), chat: salon.chats.find((x) => x.channel === 'whatsapp' && x.handle === c.phone) || null });
  return (
    <Sheet open modal onClose={onClose} title={t('salon.of_choose')}>
      <p className="mb-3 text-sm text-ink2">{t('salon.of_rule')}</p>
      <input className="field mb-3" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('salon.search_customer')} aria-label={t('salon.search_customer')} />
      <List className="max-h-[52vh] overflow-y-auto">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2 pe-2 ps-4">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.displayName}</span><span className="num block text-[13px] text-ink2 rtl:text-right" dir="ltr">{c.phone}</span></span>
            {!c.offersOk ? <button type="button" onClick={() => ask(c)} className="press grid h-11 w-11 place-items-center rounded-full border border-line" aria-label={`${t('salon.of_ask')}: ${c.displayName}`}><Icon name="whatsapp" size={20} /></button> : null}
            <button type="button" role="switch" aria-checked={c.offersOk === true} onClick={() => setOffersOk(app.salonId, c, c.offersOk !== true)} className={`press min-h-[44px] min-w-[84px] rounded-full border px-4 text-[15px] font-medium ${c.offersOk ? 'border-plum bg-plum text-onplum' : 'border-line bg-surface'}`}>{t(c.offersOk ? 'common.yes' : 'common.no')}</button>
          </li>
        ))}
        {!list.length ? <li className="p-4 text-ink2">{t('salon.no_phones')}</li> : null}
      </List>
    </Sheet>
  );
}
