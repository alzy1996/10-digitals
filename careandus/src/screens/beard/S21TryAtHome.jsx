import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from './lib/i18n.js';
import { usePublicShop } from './state/shop.jsx';
import { useSession } from './state/session.js';
import { copyText } from './reports/share.js';
import { APP } from './lib/config.js';
import Front from '../../components/Front.jsx';
import Logo from '../../components/Logo.jsx';
import TopBar from '../../components/TopBar.jsx';
import Button from './ui/Button.jsx';
import Icon from './ui/Icon.jsx';
import IconButton from './ui/IconButton.jsx';
import ScreenFrame from './ui/ScreenFrame.jsx';
import Skeleton from './ui/Skeleton.jsx';
import { useSession as useSharedSession } from '../../hooks/useSession.jsx';
import { useSnackbar } from './ui/snackbar.js';
import LangSwitch from './home/LangSwitch.jsx';
import { lastCode } from './home/codeCache.js';
import { longDate, shopNames, spelled } from './home/text.js';

const STEPS = Object.freeze([
  { icon: 'camera', title: 'home.step1.title', body: 'home.step1.body' },
  { icon: 'beard', title: 'home.step2.title', body: 'home.step2.body' },
  { icon: 'qr', title: 'home.step3.title', body: 'home.step3.body' },
]);

/**
 * The customer will tap Start next: load the face models in the background now, so the
 * camera is ready sooner. Skipped when the phone asks to save data (the capture screen
 * loads them on demand); a failure here is harmless for the same reason.
 */
function useWarmModels() {
  useEffect(() => {
    const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
    if (conn && conn.saveData) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      import('../../ai/beard/index.js')
        .then((ai) => {
          if (cancelled) return null;
          const s = ai.modelStatus();
          if (s.landmarker === 'ready' && s.segmenter !== 'idle' && s.segmenter !== 'loading') return null;
          return ai.loadModels({ segmenter: true });
        })
        .catch((err) => console.warn('Try at home: model warm-up did not finish; the capture screen loads them', err));
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
}

/** The code made earlier in this visit, still valid: shown again after the session was wiped. */
function LastCode({ entry }) {
  const { t, lang } = useT();
  const { show } = useSnackbar();
  const copy = async () => {
    const ok = await copyText(entry.code);
    show({ message: ok ? t('beard.home.copied') : t('beard.home.copyFailed', { code: entry.code }) });
  };
  return (
    <section aria-labelledby="home-last" className="rounded-card border border-plum bg-surface p-4">
      <h2 id="home-last" className="!font-sans text-sm font-semibold text-ink2">
        {t('beard.home.last.title')}
      </h2>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p dir="ltr" className="font-mono text-[32px] font-semibold leading-none tracking-[0.25em] text-ink">
          <span className="sr-only">{spelled(entry.code)}</span>
          <span aria-hidden="true">{entry.code}</span>
        </p>
        <IconButton icon="copy" label={t('beard.home.copy')} tone="bordered" onClick={copy} />
      </div>
      <p className="num mt-2 text-sm text-ink2">{t('beard.home.last.until', { date: longDate(entry.expiresAt, lang) })}</p>
    </section>
  );
}

/** Defensive: the route wrapper already shows this before the screen renders. */
function NotActive() {
  const { t } = useT();
  return (
    <ScreenFrame title={t('beard.shop.public.inactive.title')} topBar={false}>
      <div className="flex min-h-full flex-col gap-10">
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <LangSwitch />
        </div>
        <section className="rounded-card border border-line bg-surface p-6" aria-live="polite">
          <Icon name="link" size={32} className="text-plum" />
          <h1 className="mt-4 text-xl">{t('beard.shop.public.inactive.title')}</h1>
          <p className="mt-3 text-ink2">{t('beard.shop.public.inactive.body')}</p>
        </section>
      </div>
    </ScreenFrame>
  );
}

/**
 * S21 Try at home landing (/try/:shopId). The customer arrives from the shop's QR code or
 * Instagram bio, sees the shop's name, the promise that the photo stays on the phone and
 * three steps, then taps Start (capture in home mode). Nothing here needs sign-in.
 */
export default function S21TryAtHome() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const { shopId, info, loading } = usePublicShop();
  const { path, hasData, wipe } = useSession();
  const shared = useSharedSession();
  const { dismiss } = useSnackbar();
  const [leaving, setLeaving] = useState(false);
  useWarmModels();

  if (loading) {
    return (
      <ScreenFrame title={t('beard.home.title')} topBar={false}>
        <div role="status" aria-busy="true" className="flex flex-col gap-4 pt-8">
          <span className="sr-only">{t('beard.common.loading')}</span>
          <Skeleton className="h-10 w-1/2" />
          <Skeleton rounded="card" className="h-40 w-full" />
          <Skeleton rounded="card" className="h-56 w-full" />
        </div>
      </ScreenFrame>
    );
  }
  if (!info || info.tryAtHome !== true) return <NotActive />;

  const names = shopNames(info, lang);
  const last = lastCode(shopId);

  const start = async () => {
    if (leaving) return;
    setLeaving(true);
    if (hasData) {
      // A look from before (back button, or "Start over" still showing Undo): a new try starts clean.
      dismiss();
      Promise.resolve(wipe('manual')).catch((err) => console.warn('Try at home: the old session was not fully cleared', err));
    }
    // The customer's own session (home mode): the shared idle wipe and privacy rules apply.
    await shared.start('home', { salonId: shopId, section: 'beard' });
    navigate(path('capture'));
  };

  return (
    <Front
      look="beard"
      bar={<TopBar clear onBack={() => navigate('/')} />}
      eyebrow={t('beard.home.title')}
      title={<bdi>{names.main || APP.name}</bdi>}
      sub={names.other ? <p lang={names.otherLang} className="mt-1 text-[#5b4139]"><bdi>{names.other}</bdi></p> : null}
      lead={t('beard.home.lead')}
    >
      <Button icon="camera" loading={leaving} onClick={start}>
        {t('beard.home.start')}
      </Button>
      {last ? <LastCode entry={last} /> : null}
      <section aria-labelledby="home-steps">
        <h2 id="home-steps" className="sr-only">{t('beard.home.steps.title')}</h2>
        <ol className="overflow-hidden rounded-card border border-line bg-surface">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex items-start gap-4 border-line p-4 [&:not(:first-child)]:border-t">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface2 text-plum">
                <Icon name={s.icon} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="flex items-baseline gap-2 text-lg leading-snug text-ink">
                  <span className="num font-display text-clay">{i + 1}</span>
                  <span>{t(s.title)}</span>
                </h3>
                <p className="mt-1 text-sm text-ink2">{t(s.body)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <p className="front-promise">
        <Icon name="lock" size={20} className="mt-0.5" />
        <span><b>{t('beard.home.promise')}</b> {t('beard.home.private')} {t('beard.home.noSignup')}</span>
      </p>
    </Front>
  );
}
