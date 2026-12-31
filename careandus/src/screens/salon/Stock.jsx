// Colours and supplies, counted in visits. The quantity goes down by itself when a visit is finished.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import Chip, { ChipRow } from '../../components/Chip.jsx';
import CsvImport from '../../components/CsvImport.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { Empty, Section } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { sectionsOn } from '../../services/salons.js';
import { STOCK_UNITS } from '../../services/schema.js';
import { openWhatsApp } from '../../services/salon/chats.js';
import { addStock, hideStock, importStock, saveStock, watchMoves } from '../../services/salon/stock.js';
import { watchPolishes } from '../../services/sections/nails.js';
import { validateStock } from '../../reports/csv.js';
import { publicUrl } from '../../lib/url.js';
import { formatDateTime } from '../../lib/time.js';
import { needOf, num, round3, stockState, visitsLeft } from '../../salon/logic.js';
import { amount, count, unit } from '../../salon/words.js';
import { byState, Confirm, DemoTag, Field, Figure, List, Stepper, StockTag, TextField } from './parts.jsx';

const NEW = { name: '', nameAr: '', section: null, unit: 'ml', hex: null, qty: '', perVisit: '', lowAt: '', active: true };
/** How much to order: up to the full shelf, or to three times the warning level. */
const toOrder = (i, need) => round3(Math.max(0, (i.fullAt || i.lowAt * 3) + need - i.qty));

export default function Stock() {
  const { t, lang, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const snack = useSnackbar();
  const [params, setParams] = useSearchParams();
  const [show, setShow] = useState('all');
  const [edit, setEdit] = useState(null);
  const [add, setAdd] = useState(null);
  const [gone, setGone] = useState(null);
  const sections = sectionsOn(app.salon?.sections || { hair: true });
  const label = (i) => name({ en: i?.name, ar: i?.nameAr });
  const items = useMemo(() => salon.stock.filter((i) => i.active !== false).map((i) => ({ ...i, state: stockState(i, salon.bookings), need: needOf(i, salon.bookings), left: visitsLeft(i) })).sort((a, b) => byState(a, b) || a.left - b.left), [salon.stock, salon.bookings]);
  const list = items.filter((i) => show === 'all' || (show === 'supply' ? !i.section : i.section === show));
  const short = items.filter((i) => i.state !== 'ok');
  const [moves] = useLive(app.isStaff ? (cb) => watchMoves(app.salonId, cb, 12) : null, [app.salonId, app.isStaff], []);
  const [polishes] = useLive(app.isManager && sections.includes('nails') ? (cb) => watchPolishes(app.salonId, cb) : null, [app.salonId, app.isManager], []);
  const missing = (polishes || []).filter((p) => p.active !== false && !p.hidden && !salon.stock.some((i) => i.id === p.id));

  const orderText = [`${t('salon.order_list')} · ${name({ en: app.salon?.name, ar: app.salon?.nameAr })}`, ...short.map((i) => `- ${label(i)}: ${amount(lang, toOrder(i, i.need), i.unit)}`)].join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(orderText);
      snack.show({ message: t('common.copied') });
    } catch {
      openWhatsApp('', orderText);
    }
  };

  return (
    <OwnerLayout title={t('nav.stock')} actions={app.isManager ? <button type="button" onClick={() => setEdit({ ...NEW, section: sections[0] })} className="press grid h-12 w-12 place-items-center rounded-full bg-plum text-onplum" aria-label={t('salon.new_item')}><Icon name="plus" /></button> : null}>
      <div className="mb-5 grid grid-cols-3 gap-3">
        <Figure label={t('salon.s_items')} value={items.length} />
        <Figure label={t('salon.s_low')} value={short.length} tone={short.length ? 'warn' : 'ok'} />
        <Figure label={t('salon.s_short')} value={items.filter((i) => i.state === 'short').length} tone={items.some((i) => i.state === 'short') ? 'risk' : 'ok'} />
      </div>
      {short.length ? (
        <button type="button" onClick={() => setParams({ show: 'order' })} className="press card mb-5 flex w-full items-center gap-3 border-warn p-4 text-start">
          <Icon name="list" className="text-warn" />
          <span className="min-w-0 flex-1"><span className="block font-medium">{t('salon.order_list')}</span><span className="block truncate text-sm text-ink2">{short.map(label).join(' · ')}</span></span>
          <Icon name="chevron" className="text-ink2 rtl:-scale-x-100" />
        </button>
      ) : null}
      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1">
        <Chip selected={show === 'all'} onClick={() => setShow('all')}>{t('common.all')}</Chip>
        {sections.map((s) => <Chip key={s} selected={show === s} onClick={() => setShow(s)}>{t(`sections.${s}`)}</Chip>)}
        <Chip selected={show === 'supply'} onClick={() => setShow('supply')}>{t('salon.supplies')}</Chip>
      </div>

      {list.length ? (
        <ul className="mb-8 grid grid-cols-1 gap-3 tablet:grid-cols-2 desk:grid-cols-3" data-testid="stock">
          {list.map((i) => (
            <li key={i.id} className={`card flex flex-col gap-3 p-4 ${i.state === 'short' || i.state === 'out' ? '!border-risk' : i.state === 'low' ? '!border-warn' : ''}`}>
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line text-clay" style={{ background: i.hex || 'var(--surface-2)' }}>{i.hex ? null : <Icon name="box" size={22} />}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{label(i)}</span><span className="block text-[13px] text-ink2">{i.section ? t(`sections.${i.section}`) : t('salon.supplies')}</span></span>
                <StockTag state={i.state} />
              </div>
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="num font-display text-[24px] leading-tight">{count(lang, 'visit', i.left)}</div>
                  <div className="text-[13px] text-ink2">{amount(lang, i.qty, i.unit)} · {t('salon.per_visit', { n: amount(lang, i.perVisit, i.unit) })}</div>
                </div>
                <div className="flex gap-1">
                  <DemoTag row={i} />
                  {app.isManager ? <button type="button" onClick={() => setEdit({ ...i, before: i.qty })} className="press grid h-11 w-11 place-items-center rounded-full border border-line" aria-label={`${t('salon.edit')}: ${label(i)}`}><Icon name="settings" size={20} /></button> : null}
                  <button type="button" onClick={() => setAdd({ item: i, qty: i.fullAt ? Math.max(1, round3(i.fullAt - i.qty)) : i.unit === 'pc' ? 10 : 15, reason: 'added' })} className="press grid h-11 w-11 place-items-center rounded-full bg-plum text-onplum" aria-label={`${t('salon.add_stock')}: ${label(i)}`}><Icon name="plus" size={20} /></button>
                </div>
              </div>
              {i.state === 'short' ? <p className="text-sm text-risk">{t('salon.booked_need', { need: amount(lang, i.need, i.unit) })}</p> : null}
            </li>
          ))}
        </ul>
      ) : <Empty icon="box" title={t('salon.no_stock')} body={t('salon.no_stock_body')} action={app.isManager ? <Button icon="plus" onClick={() => setEdit({ ...NEW, section: sections[0] })}>{t('salon.new_item')}</Button> : null} />}

      {missing.length ? (
        <section className="card mb-6 flex flex-wrap items-center gap-3 p-4">
          <Icon name="swatch" className="text-clay" />
          <span className="min-w-[200px] flex-1">{t('salon.polishes_missing', { items: count(lang, 'item', missing.length) })}</span>
          <Button full={false} variant="secondary" onClick={() => { importStock(app.salonId, missing.map((p) => ({ id: p.id, name: p.name || '', nameAr: p.nameAr || '', section: 'nails', unit: 'ml', hex: p.hex, qty: 0, perVisit: 1, lowAt: 5 }))); snack.show({ message: t('common.saved') }); }}>{t('salon.polishes_take')}</Button>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-x-6 desk:grid-cols-2">
        <Section title={t('salon.moves')}>
          {(moves || []).length ? (
            <List>
              {moves.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <span className={`num w-[84px] shrink-0 font-semibold ${m.delta < 0 ? '' : 'text-ok'} rtl:text-right`} dir="ltr">{m.delta > 0 ? '+' : '−'}{Math.abs(m.delta)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{label(salon.stock.find((i) => i.id === m.stockId))}</span><span className="block text-[13px] text-ink2">{t(`salon.m_${m.reason}`)} · {salon.staff.find((p) => p.uid === m.by)?.name || ''}</span></span>
                  <span className="num text-[13px] text-ink2">{formatDateTime(m.at, lang)}</span>
                </li>
              ))}
            </List>
          ) : <p className="card p-4 text-sm text-ink2">{t('salon.no_moves')}</p>}
        </Section>
        {app.isManager ? (
          <CsvImport title={t('salon.import_stock')} template={publicUrl('templates/stock-template.csv')} columns={['name', 'nameAr', 'service', 'unit', 'qty', 'perVisit', 'lowAt']} note={t('salon.import_stock_note')} validate={validateStock} onImport={(rows) => { importStock(app.salonId, rows); snack.show({ message: t('csv.imported', { n: rows.length }) }); }} />
        ) : null}
      </div>

      {edit ? <ItemSheet item={edit} sections={sections} onClose={() => setEdit(null)} onHide={() => { setGone(edit); setEdit(null); }} /> : null}
      {gone ? <Confirm title={t('salon.hide_title', { item: label(gone) })} body={t('salon.hide_body')} onClose={() => setGone(null)}><Button variant="danger" icon="trash" onClick={() => { hideStock(app.salonId, gone); setGone(null); snack.show({ message: t('common.saved') }); }}>{t('common.remove')}</Button></Confirm> : null}
      <Sheet open={Boolean(add)} modal onClose={() => setAdd(null)} title={add ? label(add.item) : ''}>
        {add ? (
          <>
            <ChipRow value={add.reason} onChange={(reason) => setAdd({ ...add, reason })} options={[{ value: 'added', label: t('salon.m_added') }, { value: 'waste', label: t('salon.m_waste') }]} />
            <div className="mb-5 flex justify-center"><Stepper label={t('salon.f_qty')} value={add.qty} step={add.item.unit === 'pc' ? 1 : 5} min={add.item.unit === 'pc' ? 1 : 0.5} max={add.reason === 'waste' ? Math.max(0.5, add.item.qty) : 100000} unit={unit(lang, add.item.unit)} onChange={(qty) => setAdd({ ...add, qty })} /></div>
            <p className="mb-4 text-center text-ink2">{t('salon.then_have', { n: amount(lang, round3(add.item.qty + (add.reason === 'waste' ? -add.qty : add.qty)), add.item.unit) })}</p>
            <Button icon="check" onClick={() => { addStock(app.salonId, add.item, add.reason === 'waste' ? -Math.min(add.qty, add.item.qty) : add.qty, add.reason); setAdd(null); snack.show({ message: t('common.saved') }); }}>{t('common.save')}</Button>
          </>
        ) : null}
      </Sheet>
      <Sheet open={params.get('show') === 'order' && short.length > 0} modal onClose={() => setParams({})} title={t('salon.order_list')}>
        <List className="mb-4 max-h-[50vh] overflow-y-auto">
          {short.map((i) => <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-3"><span>{label(i)}</span><span className="num font-semibold">{amount(lang, toOrder(i, i.need), i.unit)}</span></li>)}
        </List>
        <div className="grid gap-3">
          <Button icon="whatsapp" onClick={() => openWhatsApp('', orderText)}>{t('salon.send_supplier')}</Button>
          <Button variant="secondary" icon="list" onClick={copy}>{t('common.copy')}</Button>
        </div>
      </Sheet>
    </OwnerLayout>
  );
}

function ItemSheet({ item, sections, onClose, onHide }) {
  const { t, lang } = useT();
  const app = useApp();
  const snack = useSnackbar();
  const [f, setF] = useState({ ...item, qty: String(item.qty ?? ''), perVisit: String(item.perVisit ?? ''), lowAt: String(item.lowAt ?? '') });
  const [bad, setBad] = useState({});
  const set = (patch) => {
    setF((c) => ({ ...c, ...patch }));
    setBad((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !(k in patch))));
  };
  const save = () => {
    const errors = {};
    if (!f.name.trim() && !f.nameAr.trim()) errors.name = 'salon.err_item_name';
    for (const k of ['qty', 'perVisit', 'lowAt']) if (Number.isNaN(num(f[k]))) errors[k] = 'salon.err_number';
    if (!errors.perVisit && num(f.perVisit) <= 0) errors.perVisit = 'salon.err_per_visit';
    setBad(errors);
    if (Object.keys(errors).length) return;
    saveStock(app.salonId, { ...f, name: f.name.trim(), nameAr: f.nameAr.trim(), qty: num(f.qty), perVisit: num(f.perVisit), lowAt: num(f.lowAt), before: item.before });
    snack.show({ message: t('common.saved') });
    onClose();
  };
  const err = (k) => (bad[k] ? t(bad[k]) : null);
  const u = unit(lang, f.unit);
  return (
    <Sheet open modal onClose={onClose} title={t(item.id ? 'salon.edit' : 'salon.new_item')}>
      <div className="max-h-[74vh] overflow-y-auto pb-2">
        <div className="grid grid-cols-1 gap-x-3 tablet:grid-cols-2">
          <TextField label={t('products.nameAr')} dir="rtl" maxLength={80} value={f.nameAr} error={err('name')} onChange={(v) => set({ nameAr: v, name: f.name })} />
          <TextField label={t('products.nameEn')} dir="ltr" maxLength={80} value={f.name} onChange={(v) => set({ name: v })} />
        </div>
        <ChipRow label={t('salon.used_for')} value={f.section || null} onChange={(v) => set({ section: v })} options={[...sections.map((s) => ({ value: s, label: t(`sections.${s}`) })), { value: null, label: t('salon.every_visit') }]} />
        {f.section ? (
          <Field label={t('salon.f_colour')}>
            {(id) => (
              <span className="flex items-center gap-3">
                <input id={id} type="color" className="h-12 w-16 rounded-control border border-line bg-surface p-1" value={f.hex || '#b3202c'} onChange={(e) => set({ hex: e.target.value })} />
                {f.hex ? <button type="button" className="press min-h-tap px-2 font-semibold" onClick={() => set({ hex: null })}>{t('salon.no_colour')}</button> : <span className="text-sm text-ink2">{t('salon.colour_hint')}</span>}
              </span>
            )}
          </Field>
        ) : null}
        <ChipRow label={t('salon.f_unit')} value={f.unit} onChange={(v) => set({ unit: v })} options={STOCK_UNITS.map((x) => ({ value: x, label: unit(lang, x) }))} />
        <div className="grid grid-cols-3 gap-3">
          <TextField num label={`${t('salon.f_have')} (${u})`} value={f.qty} error={err('qty')} onChange={(v) => set({ qty: v })} />
          <TextField num label={`${t('salon.f_per')} (${u})`} value={f.perVisit} error={err('perVisit')} onChange={(v) => set({ perVisit: v })} />
          <TextField num label={`${t('salon.f_low')} (${u})`} value={f.lowAt} error={err('lowAt')} onChange={(v) => set({ lowAt: v })} />
        </div>
        <Button icon="check" onClick={save}>{t('common.save')}</Button>
        {item.id ? <Button variant="ghost" icon="trash" className="mt-2 !text-risk" onClick={onHide}>{t('common.remove')}</Button> : null}
      </div>
    </Sheet>
  );
}
