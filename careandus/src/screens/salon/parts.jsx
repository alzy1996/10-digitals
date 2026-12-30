// Small pieces the salon screens share.
import { useId } from 'react';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import Sheet from '../../components/Sheet.jsx';
import { Tag } from '../../components/Chip.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { formatTime } from '../../lib/time.js';
import { fromKey } from '../../site/calendar.js';
import { STATE_ORDER, wantedTime } from '../../salon/logic.js';

export const List = ({ children, className = '', ...rest }) => <ul className={`divide-y divide-line overflow-hidden rounded-card border border-line bg-surface ${className}`} {...rest}>{children}</ul>;

/** The first letter of a name in a circle. */
export const Face = ({ name, hex }) => (
  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 font-semibold text-clay" style={hex ? { background: hex } : undefined}>
    {hex ? null : name?.trim()?.[0] || '·'}
  </span>
);

/** A figure at the top of a screen. With `onClick` it leads to its list. */
export function Figure({ label, value, sub, tone, onClick }) {
  const colour = { ok: 'text-ok', warn: 'text-warn', risk: 'text-risk' }[tone] || 'text-ink';
  const Box = onClick ? 'button' : 'div';
  return (
    <Box {...(onClick ? { type: 'button', onClick } : {})} className={`card min-w-0 p-4 text-start ${onClick ? 'press active:bg-surface2' : ''}`}>
      <span className="block text-[13px] leading-snug text-ink2">{label}</span>
      <span className={`num mt-1 block font-display leading-tight ${String(value).length > 6 ? 'whitespace-nowrap text-[clamp(17px,5.4vw,26px)] desk:text-[24px]' : 'text-[26px]'} ${colour}`}>{value}</span>
      {sub ? <span className="mt-0.5 block text-xs text-ink2">{sub}</span> : null}
    </Box>
  );
}

export function Field({ label, error, hint, children, className = '' }) {
  const id = useId();
  return (
    <div className={`mb-4 min-w-0 ${className}`}>
      <label className="label mb-1 block" htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <p role="alert" className="mt-1 text-sm text-risk">{error}</p> : hint ? <p className="mt-1 text-xs text-ink2">{hint}</p> : null}
    </div>
  );
}
/** One labelled text input. `num`: a number (Latin or Arabic digits). */
export function TextField({ label, value, onChange, error, hint, num = false, className, ...rest }) {
  return (
    <Field label={label} error={error} hint={hint} className={className}>
      {(id) => <input id={id} className={`field ${num ? 'num' : ''} ${error ? '!border-risk' : ''}`} value={value ?? ''} aria-invalid={Boolean(error) || undefined} onChange={(e) => onChange(e.target.value)} {...(num ? { inputMode: 'decimal', dir: 'ltr' } : {})} {...rest} />}
    </Field>
  );
}

/** Minus, number, plus. */
export function Stepper({ value, onChange, step = 1, min = 0, max = 1e6, label, unit }) {
  const { t } = useT();
  const set = (v) => onChange(Math.round(Math.max(min, Math.min(max, v)) * 1000) / 1000);
  const b = 'press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface disabled:opacity-40';
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <button type="button" className={b} disabled={value <= min} onClick={() => set(value - step)} aria-label={t('salon.less')}><Icon name="minus" size={20} /></button>
      <output className="num min-w-[52px] text-center font-semibold">{value}{unit ? <span className="ms-1 text-[13px] font-normal text-ink2">{unit}</span> : null}</output>
      <button type="button" className={b} disabled={value >= max} onClick={() => set(value + step)} aria-label={t('salon.more')}><Icon name="plus" size={20} /></button>
    </div>
  );
}

const STATUS_TONE = { requested: 'warn', booked: 'neutral', arrived: 'warn', working: 'plum', finished: 'ok', cancelled: 'risk', noshow: 'risk' };
export function StatusTag({ status }) {
  const { t } = useT();
  return <Tag tone={STATUS_TONE[status]}>{t(`salon.st_${status}`)}</Tag>;
}
export function StockTag({ state }) {
  const { t } = useT();
  return <Tag tone={{ short: 'risk', out: 'risk', low: 'warn', ok: 'ok' }[state]}>{t(`salon.stock_${state}`)}</Tag>;
}
export const byState = (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state];

export const CHANNEL_ICON = { whatsapp: 'whatsapp', instagram: 'instagram', facebook: 'facebook', website: 'globe', home: 'home', phone: 'phone', walkin: 'user' };

/** The visit as a line of moments: asked, booked, arrived, started, finished. */
export function VisitLine({ steps }) {
  const { lang } = useT();
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <li key={s.key} className="flex gap-3">
          <span className="flex flex-col items-center">
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border ${s.at || s.done ? 'border-ok bg-ok text-white' : 'border-line bg-surface text-ink2'}`}>{s.at || s.done ? <Icon name="check" size={16} /> : null}</span>
            {i < steps.length - 1 ? <span className={`w-px flex-1 ${steps[i + 1].at || steps[i + 1].done ? 'bg-ok' : 'bg-line'}`} style={{ minHeight: 18 }} /> : null}
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 pb-4">
            <span className={s.at || s.done ? 'font-medium' : 'text-ink2'}>{s.label}{s.sub ? <span className="block text-[13px] font-normal text-ink2">{s.sub}</span> : null}</span>
            <span className="num text-[15px] text-ink2">{s.at ? formatTime(s.at, lang) : ''}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

const fmt = (lang, o) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', o);
/** "Wed 30 December" of a day key. */
export const dayName = (key, lang, o = { weekday: 'short', day: 'numeric', month: 'long' }) => (key ? fmt(lang, o).format(fromKey(key)) : '');
/** The time somebody asked for on the website, in words; their own text when it is not a day and a time. */
export function wishText(preferred, lang) {
  const w = wantedTime(preferred);
  return w.dayKey ? `${dayName(w.dayKey, lang)} · ${w.time}` : preferred || '';
}
export const monthName = (month, lang) => fmt(lang, { month: 'long', year: 'numeric' }).format(fromKey(`${month}-01`));

/** Sample rows say so in a real salon. In the demo build the line on top of every page says it. */
export function DemoTag({ row }) {
  const { t } = useT();
  return row?.demo && import.meta.env.MODE !== 'pages' ? <Tag>{t('common.demo')}</Tag> : null;
}

/** A question before something that cannot be taken back. */
export function Confirm({ title, body, children, onClose }) {
  const { t } = useT();
  return (
    <Sheet open modal onClose={onClose} title={title}>
      {body ? <p className="mb-4 text-ink2">{body}</p> : null}
      <div className="grid gap-3">
        {children}
        <Button variant="secondary" onClick={onClose}>{t('common.back')}</Button>
      </div>
    </Sheet>
  );
}
