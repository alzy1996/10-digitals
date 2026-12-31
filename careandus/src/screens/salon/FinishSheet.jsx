// "Finish visit": what was done, what was used, what was sold, how it was paid. One tap writes all of it at once:
// the stock goes down, the day's money and the salary go up, the customer's page and history get the work.
import { useMemo, useState } from 'react';
import Button from '../../components/Button.jsx';
import Chip, { ChipRow } from '../../components/Chip.jsx';
import Sheet from '../../components/Sheet.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT, translate } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { watchVisit } from '../../services/consultations.js';
import { finishVisit } from '../../services/salon/bookings.js';
import { PAID_BY } from '../../services/schema.js';
import { defaultUse, freePieces, money, offerRuns, omrBaisa, round3, toBaisa, visitTotal } from '../../salon/logic.js';
import { unit } from '../../salon/words.js';
import { Field, List, Stepper, TextField } from './parts.jsx';

const plain = (b) => (b % 1000 ? (b / 1000).toFixed(3) : String(b / 1000));

/** Services agreed with the mirror are ticked already, and its Done screen may have counted the visit. */
export default function FinishSheet({ booking, onClose, onDone }) {
  const app = useApp();
  const [list, loading] = useLive(booking.visitId ? (cb) => watchVisit(app.salonId, booking.visitId, cb) : null, [app.salonId, booking.visitId], null);
  if (booking.visitId && (loading || !list)) return null;
  const agreed = [...new Set((list || []).flatMap((c) => c.agreement?.priceItems || []))]
    .map((id) => (app.products || []).find((p) => p.id === id))
    .filter((p) => p && p.category !== 'retail')
    .map((p) => ({ id: p.id, name: p.name || '', nameAr: p.nameAr || '', priceBaisa: omrBaisa(p.priceOmr), qty: 1 }));
  return <Form booking={booking} before={agreed.length ? agreed : booking.items || []} counted={(list || []).some((c) => c.status === 'done')} onClose={onClose} onDone={onDone} />;
}

function Form({ booking, before, counted, onClose, onDone }) {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const [items, setItems] = useState(before);
  const [stockId, setStockId] = useState(booking.stockId || null);
  const [used, setUsed] = useState(() => defaultUse(booking, salon.stock));
  const [sold, setSold] = useState([]);
  const running = salon.offers.filter((o) => offerRuns(o) && (!o.section || o.section === booking.section));
  const [offerId, setOfferId] = useState(booking.offerId || null);
  const [paidBy, setPaidBy] = useState(null);
  const [typed, setTyped] = useState(null); // a total typed by hand wins over the sum
  const [note, setNote] = useState('');
  const [bad, setBad] = useState({});
  const [sent, setSent] = useState(false);

  const products = (app.products || []).filter((p) => p.active);
  const services = products.filter((p) => p.category !== 'retail' && (!p.section || p.section === booking.section));
  const retail = products.filter((p) => p.category === 'retail');
  const offer = running.find((o) => o.id === offerId);
  const sum = useMemo(() => visitTotal({ items, sold, discountPct: offer?.discountPct || 0 }), [items, sold, offer]);
  const total = typed === null ? sum.total : toBaisa(typed);
  const label = (p) => name({ en: p.name, ar: p.nameAr });
  const colours = salon.stock.filter((i) => i.active !== false && i.section === booking.section && (i.qty > 0 || i.id === booking.stockId));

  const toggle = (list, setList, p) => {
    setTyped(null);
    setList(list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : [...list, { id: p.id, name: p.name || '', nameAr: p.nameAr || '', priceBaisa: omrBaisa(p.priceOmr), qty: 1 }]);
  };
  const pickColour = (id) => {
    const next = stockId === id ? null : id;
    setStockId(next);
    const keep = used.filter((u) => !salon.stock.find((i) => i.id === u.stockId)?.section);
    setUsed([...defaultUse({ ...booking, stockId: next }, salon.stock.filter((i) => i.id === next)), ...keep]);
  };

  const save = () => {
    const errors = {};
    if (!items.length && !note.trim()) errors.items = 'salon.err_work';
    if (Number.isNaN(total)) errors.total = 'salon.err_money';
    if (!paidBy && total > 0) errors.paidBy = 'salon.err_paid';
    setBad(errors);
    if (Object.keys(errors).length || sent) return;
    setSent(true);
    const l = booking.lang === 'en' ? 'en' : 'ar'; // the customer reads it in her language
    const say = (p) => (l === 'ar' ? p.nameAr || p.name : p.name || p.nameAr);
    const colour = salon.stock.find((i) => i.id === stockId);
    const work = [...items.map(say), colour ? `${translate(l, 'salon.f_colour')}: ${say(colour)}` : booking.choice, ...sold.map((p) => `${say(p)}${p.qty > 1 ? ` × ${p.qty}` : ''}`), note.trim()].filter(Boolean).join(' · ').slice(0, 600);
    finishVisit(app.salonId, booking, {
      items,
      used: used.map((u) => ({ stockId: u.stockId, name: u.name || '', nameAr: u.nameAr || '', unit: u.unit, qty: u.qty })),
      sold: sold.map((p) => ({ productId: p.id, name: p.name, nameAr: p.nameAr, priceBaisa: p.priceBaisa, qty: p.qty, counted: freePieces(products.find((x) => x.id === p.id) || {}, []) !== null })),
      totalBaisa: total,
      paidBy: paidBy || 'cash',
      work,
      stockId,
      offerId,
      counted,
    });
    snack.show({ message: t('salon.finished_ok') });
    onDone();
  };

  return (
    <Sheet open modal onClose={onClose} title={t('salon.finish_for', { name: booking.clientName })}>
      <div className="max-h-[74vh] overflow-y-auto pb-2">
        <fieldset className="mb-5 min-w-0">
          <legend className="label mb-2">{t('salon.what_done')}</legend>
          <div className="flex flex-wrap gap-2">
            {services.map((p) => (
              <Chip key={p.id} selected={items.some((x) => x.id === p.id)} onClick={() => toggle(items, setItems, p)}>{label(p)} <span className="num text-[13px] opacity-75">{money(omrBaisa(p.priceOmr), lang)}</span></Chip>
            ))}
          </div>
          {!services.length ? <p className="text-sm text-ink2">{t('salon.no_services')}</p> : null}
          {bad.items ? <p role="alert" className="mt-2 text-sm text-risk">{t(bad.items)}</p> : null}
        </fieldset>
        <Field label={t('salon.f_work')} hint={t('salon.f_work_hint')}>
          {(id) => <textarea id={id} className="field min-h-[64px]" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>

        {colours.length ? (
          <fieldset className="mb-4 min-w-0">
            <legend className="label mb-2">{t('salon.f_colour')}</legend>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {colours.map((i) => (
                <Chip key={i.id} selected={stockId === i.id} onClick={() => pickColour(i.id)}><span className="h-5 w-5 rounded-full border border-line" style={{ background: i.hex || 'var(--surface-2)' }} />{label(i)}</Chip>
              ))}
            </div>
          </fieldset>
        ) : null}
        {used.length ? (
          <div className="mb-5">
            <div className="label mb-2">{t('salon.used')}</div>
            <List>
              {used.map((u) => {
                const item = salon.stock.find((i) => i.id === u.stockId);
                return (
                  <li key={u.stockId} className="flex items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1 text-[15px]">{label(u)}</span>
                    <Stepper label={label(u)} value={u.qty} unit={unit(lang, u.unit)} step={u.unit === 'pc' ? 1 : 0.5} max={round3(Math.max(0, item?.qty || 0))} onChange={(qty) => setUsed(used.map((x) => (x.stockId === u.stockId ? { ...x, qty } : x)))} />
                  </li>
                );
              })}
            </List>
          </div>
        ) : null}

        {retail.length ? (
          <fieldset className="mb-5 min-w-0">
            <legend className="label mb-2">{t('salon.sold')}</legend>
            <div className="flex flex-wrap gap-2">
              {retail.map((p) => {
                const free = freePieces(p, salon.orders);
                return <Chip key={p.id} selected={sold.some((x) => x.id === p.id)} disabled={free !== null && free < 1} className="disabled:opacity-45" onClick={() => toggle(sold, setSold, p)}>{label(p)} <span className="num text-[13px] opacity-75">{money(omrBaisa(p.priceOmr), lang)}</span></Chip>;
              })}
            </div>
            {sold.map((p) => (
              <div key={p.id} className="mt-2 flex items-center justify-between gap-3 text-[15px]">
                <span>{label(p)}</span>
                <Stepper label={label(p)} value={p.qty} min={1} max={freePieces(products.find((x) => x.id === p.id) || {}, salon.orders) ?? 99} onChange={(qty) => { setTyped(null); setSold(sold.map((x) => (x.id === p.id ? { ...x, qty } : x))); }} />
              </div>
            ))}
          </fieldset>
        ) : null}

        {running.length ? (
          <ChipRow label={t('salon.offer')} value={offerId} onChange={(v) => { setTyped(null); setOfferId(v); }} options={[{ value: null, label: t('salon.no_offer') }, ...running.map((o) => ({ value: o.id, label: `${name({ en: o.title, ar: o.titleAr })}${o.discountPct ? ` · ${o.discountPct}%` : ''}` }))]} />
        ) : null}
        <TextField label={t('salon.total')} num value={typed === null ? plain(sum.total) : typed} error={bad.total ? t(bad.total) : null} hint={typed === null ? t('salon.total_hint') : t('salon.total_typed', { sum: money(sum.total, lang) })} onChange={setTyped} />
        <ChipRow label={t('salon.paid_by')} value={paidBy} onChange={(v) => { setPaidBy(v); setBad((b) => ({ ...b, paidBy: null })); }} options={PAID_BY.map((p) => ({ value: p, label: t(`salon.pay_${p}`) }))} />
        {bad.paidBy ? <p role="alert" className="-mt-3 mb-4 text-sm text-risk">{t(bad.paidBy)}</p> : null}
        <Button icon="check" busy={sent} onClick={save}>{t('salon.finish')}{Number.isNaN(total) ? '' : ` · ${money(total, lang)}`}</Button>
      </div>
    </Sheet>
  );
}
