// What the salon sells: the shelf, and the pieces kept for a customer from "keep one for me" to paid.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import Chip, { ChipRow, Tag } from '../../components/Chip.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { Empty, Section } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT, translate } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useSalon } from '../../hooks/useSalon.jsx';
import { searchClients } from '../../services/clients.js';
import { PAID_BY } from '../../services/schema.js';
import { createOrder, setOrder } from '../../services/salon/orders.js';
import { writeInWhatsApp } from '../../services/salon/chats.js';
import { normalizeOmanPhone } from '../../reports/csv.js';
import { freePieces, money, omrBaisa, sameClient } from '../../salon/logic.js';
import { count } from '../../salon/words.js';
import { dayName, DemoTag, List, Stepper, TextField } from './parts.jsx';

const TONE = { new: 'warn', ready: 'plum', done: 'ok', cancelled: 'risk' };

export default function Shop() {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const [keep, setKeep] = useState(null); // product
  const [pay, setPay] = useState(null); // order
  const label = (x) => name({ en: x?.name, ar: x?.nameAr });
  const shelf = (app.products || []).filter((p) => p.active && p.category === 'retail');
  const open = salon.orders.filter((o) => ['new', 'ready'].includes(o.status));
  const closed = salon.orders.filter((o) => !['new', 'ready'].includes(o.status)).slice(0, 12);

  const ready = (o) => {
    setOrder(app.salonId, o, 'ready');
    if (!o.clientPhone) return snack.show({ message: t('salon.ready_ok') });
    const chat = salon.chats.find((c) => c.channel === 'whatsapp' && c.handle === o.clientPhone) || null;
    const l = salon.clients.find((c) => c.id === o.clientId)?.lang === 'en' ? 'en' : lang;
    return writeInWhatsApp(app.salonId, { phone: o.clientPhone, name: o.clientName, clientId: o.clientId, kind: 'order', refId: o.id, chat, text: translate(l, 'salon.wa_ready', { name: o.clientName, item: l === 'ar' ? o.nameAr || o.name : o.name || o.nameAr, price: money(o.priceBaisa * o.qty, l) }) });
  };

  return (
    <OwnerLayout title={t('nav.shop')}>
      <div className="grid grid-cols-1 gap-x-6 desk:grid-cols-[1fr_1.1fr]">
        <Section title={t('salon.orders')}>
          {open.length ? (
            <List data-testid="orders">
              {open.map((o) => (
                <li key={o.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <span className="min-w-0 flex-1"><span className="block font-medium">{o.clientName}</span><span className="block text-sm text-ink2">{label(o)}{o.qty > 1 ? ` × ${o.qty}` : ''} · {money(o.priceBaisa * o.qty, lang)}</span></span>
                    <DemoTag row={o} />
                    <Tag tone={TONE[o.status]}>{t(`salon.o_${o.status}`)}</Tag>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {o.status === 'new' ? <Button full={false} icon={o.clientPhone ? 'whatsapp' : 'check'} className="!min-h-tap !text-[15px]" onClick={() => ready(o)}>{t(o.clientPhone ? 'salon.ready_send' : 'salon.is_ready')}</Button> : null}
                    <Button full={false} variant={o.status === 'ready' ? 'primary' : 'secondary'} icon="wallet" className="!min-h-tap !text-[15px]" onClick={() => setPay({ order: o, paidBy: null })}>{t('salon.picked_up')}</Button>
                    <Button full={false} variant="ghost" className="!text-risk" onClick={() => { setOrder(app.salonId, o, 'cancelled'); snack.show({ message: t('common.saved') }); }}>{t('salon.do_cancel_order')}</Button>
                  </div>
                </li>
              ))}
            </List>
          ) : <p className="card p-4 text-ink2">{t('salon.no_orders')}</p>}
          {closed.length ? (
            <details className="mt-4">
              <summary className="press flex min-h-tap cursor-pointer items-center font-semibold">{t('salon.older_orders')}</summary>
              <List className="mt-2">{closed.map((o) => <li key={o.id} className="flex items-center gap-3 px-4 py-3 text-[15px]"><span className="min-w-0 flex-1">{o.clientName} · {label(o)}<span className="block text-[13px] text-ink2">{dayName(o.dayKey, lang)}</span></span><Tag tone={TONE[o.status]}>{t(`salon.o_${o.status}`)}</Tag></li>)}</List>
            </details>
          ) : null}
        </Section>
        <Section title={t('salon.shelf')} aside={app.isManager ? <Button full={false} variant="ghost" icon="plus" onClick={() => navigate('/owner/products')}>{t('nav.products')}</Button> : null}>
          {shelf.length ? (
            <ul className="grid grid-cols-1 gap-3 tablet:grid-cols-2">
              {shelf.map((p) => {
                const free = freePieces(p, salon.orders);
                return (
                  <li key={p.id} className="card flex flex-col gap-3 p-4">
                    <div className="flex items-center gap-3">
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-control border border-line text-clay" style={{ background: p.hex || 'var(--surface-2)' }}>{p.hex ? null : <Icon name="bag" size={22} />}</span>
                      <span className="min-w-0 flex-1"><span className="block font-medium leading-snug">{label(p)}</span><span className="num block text-sm text-ink2">{money(omrBaisa(p.priceOmr), lang)}</span></span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[15px] ${free !== null && free < 1 ? 'text-risk' : free !== null && free < 3 ? 'text-warn' : 'text-ink2'}`}>{free === null ? t('salon.not_counted') : free < 1 ? t('salon.none_left') : t('salon.free_pieces', { n: count(lang, 'piece', free) })}</span>
                      <Button full={false} variant="secondary" className="!min-h-tap !px-4 !text-[15px]" disabled={free !== null && free < 1} onClick={() => setKeep(p)}>{t('salon.keep_one')}</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <Empty icon="bag" title={t('salon.no_shelf')} body={t('salon.no_shelf_body')} action={app.isManager ? <Button icon="plus" onClick={() => navigate('/owner/products')}>{t('products.add')}</Button> : null} />}
        </Section>
      </div>
      {keep ? <KeepSheet product={keep} onClose={() => setKeep(null)} /> : null}
      <Sheet open={Boolean(pay)} modal onClose={() => setPay(null)} title={pay ? `${pay.order.clientName} · ${money(pay.order.priceBaisa * pay.order.qty, lang)}` : ''}>
        {pay ? (
          <>
            <ChipRow label={t('salon.paid_by')} value={pay.paidBy} onChange={(paidBy) => setPay({ ...pay, paidBy })} options={PAID_BY.map((p) => ({ value: p, label: t(`salon.pay_${p}`) }))} />
            <Button icon="check" disabled={!pay.paidBy} onClick={() => { setOrder(app.salonId, pay.order, 'done', { paidBy: pay.paidBy, counted: typeof (app.products || []).find((p) => p.id === pay.order.productId)?.onShelf === 'number' }); setPay(null); snack.show({ message: t('salon.sold_ok') }); }}>{t('salon.picked_up')}</Button>
          </>
        ) : null}
      </Sheet>
    </OwnerLayout>
  );
}

/** Also opened from a conversation: start = { name, phone, clientId, source }. */
export function KeepSheet({ product = null, start = {}, onClose }) {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const [f, setF] = useState({ product, qty: 1, name: start.name || '', phone: start.phone || '', clientId: start.clientId || null });
  const [bad, setBad] = useState({});
  const label = (x) => name({ en: x?.name, ar: x?.nameAr });
  const shelf = (app.products || []).filter((p) => p.active && p.category === 'retail' && (freePieces(p, salon.orders) ?? 1) > 0);
  const known = f.clientId ? [] : searchClients(salon.clients, f.name).filter(() => f.name.trim().length > 1).slice(0, 4);
  const max = f.product ? freePieces(f.product, salon.orders) ?? 99 : 99;
  const save = () => {
    const phone = f.phone.trim() ? normalizeOmanPhone(f.phone) : null;
    const errors = {};
    if (!f.name.trim()) errors.name = 'salon.err_name';
    if (phone === undefined) errors.phone = 'site.err_phone';
    if (!f.product) errors.product = 'salon.err_product';
    setBad(errors);
    if (Object.keys(errors).length) return;
    const c = salon.clients.find((x) => x.id === f.clientId) || sameClient(salon.clients, { name: f.name, phone });
    createOrder(app.salonId, { product: f.product, qty: Math.min(f.qty, max), client: { id: c?.id || null, displayName: c?.displayName || f.name.trim(), phone: phone || c?.phone || null }, source: start.source || 'walkin' });
    snack.show({ message: t('salon.kept_ok') });
    onClose();
  };
  return (
    <Sheet open modal onClose={onClose} title={product ? label(product) : t('salon.keep_one')}>
      <div className="max-h-[70vh] overflow-y-auto pb-2">
        {!product ? (
          <div className="mb-4 flex flex-wrap gap-2">
            {shelf.map((p) => <Chip key={p.id} selected={f.product?.id === p.id} onClick={() => setF({ ...f, product: p })}>{label(p)} <span className="num text-[13px] opacity-75">{money(omrBaisa(p.priceOmr), lang)}</span></Chip>)}
            {!shelf.length ? <p className="text-ink2">{t('salon.no_shelf')}</p> : null}
            {bad.product ? <p role="alert" className="w-full text-sm text-risk">{t(bad.product)}</p> : null}
          </div>
        ) : null}
        <TextField label={t('salon.f_customer')} value={f.name} error={bad.name ? t(bad.name) : null} maxLength={80} autoComplete="off" onChange={(v) => setF({ ...f, name: v, clientId: null })} />
        {known.length ? <div className="-mt-2 mb-4 flex flex-wrap gap-2">{known.map((c) => <Chip key={c.id} icon="user" onClick={() => setF({ ...f, clientId: c.id, name: c.displayName, phone: c.phone || f.phone })}>{c.displayName}</Chip>)}</div> : null}
        <TextField label={t('salon.f_phone')} value={f.phone} error={bad.phone ? t(bad.phone) : null} hint={t('salon.f_phone_hint')} inputMode="tel" dir="ltr" maxLength={16} onChange={(v) => setF({ ...f, phone: v })} />
        <div className="mb-5 flex items-center justify-between"><span className="label">{t('salon.f_qty')}</span><Stepper label={t('salon.f_qty')} value={f.qty} min={1} max={max} onChange={(qty) => setF({ ...f, qty })} /></div>
        <Button icon="check" onClick={save}>{t('salon.keep_for')}</Button>
      </div>
    </Sheet>
  );
}
