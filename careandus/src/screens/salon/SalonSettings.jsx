// Settings of the salon's day: where it is, when it is open, what is connected, and the sample day.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import { ChipRow, Tag } from '../../components/Chip.jsx';
import { Section } from '../../components/States.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { DEFAULTS } from '../../config/app.js';
import { geo, whereAmI } from '../../services/salon/attendance.js';
import { metaReady, metaStatus } from '../../services/salon/meta.js';
import { TimeSelect } from './TimeSelect.jsx';
import { useSalon } from '../../hooks/useSalon.jsx';
import { searchClients } from '../../services/clients.js';
import { forgetClient } from '../../services/salon/forget.js';
import { Confirm } from './parts.jsx';

/** /owner/settings#place and #meta open the page at that card. */
function useHash(id) {
  const ref = useRef(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === `#${id}`) ref.current?.scrollIntoView({ block: 'start' });
  }, [hash, id]);
  return ref;
}

export function PlaceCard({ set }) {
  const { t } = useT();
  const app = useApp();
  const snack = useSnackbar();
  const ref = useHash('place');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const s = app.settings || {};

  const here = async () => {
    setBusy(true);
    setError(null);
    try {
      const p = await whereAmI();
      const m = Math.round(p.accuracy || 0);
      if (m > 100) setError(t('settings.placeRough', { m }));
      else {
        set({ place: geo(p) });
        snack.show({ message: t('settings.placeOk', { m: Math.max(1, m) }) });
      }
    } catch (e) {
      setError(t(`salon.clock_${e.code || 'unavailable'}`));
    }
    setBusy(false);
  };

  return (
    <div ref={ref} id="place" className="scroll-mt-24">
      <Section title={t('settings.place')}>
        <div className="card p-5">
          <p className="mb-3 text-sm text-ink2">{t('settings.placeHow')}</p>
          {s.place ? (
            <a className="press mb-3 flex min-h-tap items-center gap-2 text-[15px] underline underline-offset-4" href={`https://maps.google.com/?q=${s.place.latitude},${s.place.longitude}`} target="_blank" rel="noreferrer">
              <Icon name="pin" className="text-ok" /> <span className="num" dir="ltr">{s.place.latitude.toFixed(5)}, {s.place.longitude.toFixed(5)}</span>
            </a>
          ) : null}
          <Button icon="pin" variant={s.place ? 'secondary' : 'primary'} busy={busy} disabled={busy} onClick={here}>{t(busy ? 'salon.looking' : s.place ? 'settings.placeAgain' : 'settings.placeNow')}</Button>
          {error ? <p role="alert" className="mt-3 text-sm text-risk">{error}</p> : null}
          <div className="mt-5">
            <ChipRow label={t('settings.radius')} value={s.placeRadiusM || DEFAULTS.placeRadiusM} onChange={(v) => set({ placeRadiusM: v })} options={[80, 150, 300, 500].map((n) => ({ value: n, label: t('settings.metres', { n }) }))} />
          </div>
          <div className="label mb-2">{t('settings.hours')}</div>
          <div className="mb-4 flex items-center gap-2">
            <TimeSelect label={`${t('settings.hours')} 1`} value={s.openFrom || DEFAULTS.openFrom} onChange={(openFrom) => set({ openFrom })} />
            <span aria-hidden="true" className="text-ink2">–</span>
            <TimeSelect label={`${t('settings.hours')} 2`} value={s.openTo || DEFAULTS.openTo} onChange={(openTo) => set({ openTo })} />
          </div>
          <p className="text-xs text-ink2">{t('settings.fake')}</p>
        </div>
      </Section>
    </div>
  );
}

const CHANNELS = [['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['facebook', 'Facebook']];

export function MetaCard() {
  const { t } = useT();
  const app = useApp();
  const snack = useSnackbar();
  const ref = useHash('meta');
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    setBusy(true);
    try {
      setState(await metaStatus(app.salonId));
    } catch (e) {
      setState({ error: e.message });
    }
    setBusy(false);
  }, [app.salonId]);
  useEffect(() => {
    if (metaReady) check();
  }, [check]);

  return (
    <div ref={ref} id="meta" className="scroll-mt-24">
      <Section title={t('settings.meta')}>
        <div className="card p-5">
          <ul className="mb-4 divide-y divide-line">
            {CHANNELS.map(([key, label]) => {
              const on = state?.[key] === 'on';
              return (
                <li key={key} className="flex min-h-[56px] items-center gap-3">
                  <Icon name={key} className={on ? 'text-ok' : 'text-ink2'} />
                  <span className="flex-1">{label}{state?.[key] && !['on', 'off'].includes(state[key]) ? <span className="block text-xs text-risk" dir="ltr">{state[key]}</span> : null}</span>
                  <Tag tone={on ? 'ok' : undefined}>{t(on ? 'settings.metaOn' : 'settings.metaOff')}</Tag>
                </li>
              );
            })}
          </ul>
          <div className="mb-4 flex min-h-[56px] items-center gap-3 rounded-control bg-surface2 px-4">
            <span className="min-w-0 flex-1"><span className="block text-xs text-ink2">{t('settings.salonId')}</span><span className="block truncate text-sm rtl:text-right" dir="ltr">{app.salonId}</span></span>
            <button type="button" className="press grid h-11 w-11 place-items-center rounded-full text-ink2" aria-label={`${t('common.copy')}: ${t('settings.salonId')}`} onClick={async () => { try { await navigator.clipboard.writeText(app.salonId); snack.show({ message: t('common.copied') }); } catch { /* it can be read and typed */ } }}><Icon name="share" size={20} /></button>
          </div>
          {state?.error ? <p role="alert" className="mb-3 text-sm text-risk" dir="ltr">{state.error}</p> : null}
          <p className="text-sm text-ink2">{t('settings.metaNow')}</p>
          <p className="mt-2 text-sm text-ink2">{t('settings.metaThen')}</p>
          {metaReady ? <Button className="mt-4" variant="secondary" icon="refresh" busy={busy} disabled={busy} onClick={check}>{t('settings.metaCheck')}</Button> : null}
        </div>
      </Section>
    </div>
  );
}

/** A customer asked for it: everything about this person goes away, for good. */
export function ForgetCard() {
  const { t } = useT();
  const app = useApp();
  const { clients } = useSalon();
  const snack = useSnackbar();
  const [q, setQ] = useState('');
  const [who, setWho] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await forgetClient(app.salonId, who);
      snack.show({ message: t('settings.forgetDone') });
      setQ('');
    } catch (e) {
      console.warn('[forget]', e);
      snack.show({ message: t('settings.forgetFailed'), tone: 'risk' });
    }
    setBusy(false);
    setWho(null);
  };

  return (
    <Section title={t('settings.forget')}>
      <div className="card p-5">
        <p className="mb-3 text-sm text-ink2">{t('settings.forgetBody')}</p>
        <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('salon.search_customer')} aria-label={t('salon.search_customer')} />
        {q.trim() ? (
          <ul className="mt-3 divide-y divide-line">
            {searchClients(clients, q).slice(0, 5).map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.displayName}</span><span className="num block text-[13px] text-ink2 rtl:text-right" dir="ltr">{c.phone}</span></span>
                <button type="button" onClick={() => setWho(c)} className="press grid min-h-tap min-w-tap place-items-center rounded-full text-risk" aria-label={`${t('common.delete')}: ${c.displayName}`}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {who ? (
        <Confirm title={t('settings.forgetAsk', { name: who.displayName })} body={t('settings.forgetWhat')} onClose={() => (busy ? null : setWho(null))}>
          <Button variant="danger" icon="trash" busy={busy} disabled={busy} onClick={run}>{t('settings.forgetYes')}</Button>
        </Confirm>
      ) : null}
    </Section>
  );
}
