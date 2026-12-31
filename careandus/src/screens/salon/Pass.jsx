// The customer's own page behind the barcode: when, with whom, show it at the door, see what was done, and say whether
// it is right. No account and no app; it opens only with the exact code.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import TopBar from '../../components/TopBar.jsx';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import QrCode from '../../components/QrCode.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useLive } from '../../hooks/useLive.js';
import { useApp } from '../../hooks/useApp.jsx';
import { demoMode } from '../../lib/firebase.js';
import { getPublicSalon } from '../../services/salons.js';
import { answerPass, isBookingCode, passUrl, showCode, watchPass } from '../../services/salon/bookings.js';
import { waLink } from '../../site/booking.js';
import { publicUrl } from '../../lib/url.js';
import { money } from '../../salon/logic.js';
import { dayName, VisitLine } from './parts.jsx';

export default function Pass() {
  const { salonId, code } = useParams();
  const { t, lang, name } = useT();
  const app = useApp();
  const ok = isBookingCode(code) && /^[A-Za-z0-9_-]{1,80}$/.test(salonId);
  const [pass, loading] = useLive(ok ? (cb) => watchPass(salonId, code, cb) : null, [salonId, code, ok], null);
  const [salon, setSalon] = useState(null);
  const [no, setNo] = useState(false);
  const [rating, setRating] = useState(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let on = true;
    if (ok) getPublicSalon(salonId).then((s) => on && setSalon(s), () => {});
    return () => {
      on = false;
    };
  }, [salonId, ok]);

  const salonName = salon ? name({ en: salon.name, ar: salon.nameAr }) : '';
  const answer = async (a) => {
    setError(false);
    try {
      await answerPass(salonId, code, { answer: a, rating, comment });
    } catch {
      setError(true);
    }
  };

  const frame = (children) => (
    <main className="front" data-theme="light">
      <div className="front-leaves" style={{ backgroundImage: `url(${publicUrl('site/leaves.webp')})` }} aria-hidden />
      <TopBar clear back={demoMode && window.history.length > 1} />
      <div className="mx-auto w-full max-w-[560px] pb-10">{children}</div>
    </main>
  );
  if (!pass) {
    return frame(loading ? <div className="mt-10 h-64 rounded-card bg-surface/60" style={{ animation: 'pulse-soft 1.2s infinite' }} aria-busy /> : (
      <section className="card mt-10 p-6 text-center">
        <Icon name="search" size={32} className="mx-auto text-clay" />
        <h1 className="!mt-3 !text-[26px]">{t('salon.pass_none')}</h1>
        <p className="mt-2 text-ink2">{t(demoMode ? 'salon.pass_none_demo' : 'salon.pass_none_body')}</p>
      </section>
    ));
  }

  const asked = pass.status === 'requested';
  const closed = ['cancelled', 'noshow'].includes(pass.status);
  const finished = pass.status === 'finished';
  const steps = [
    { key: 'asked', label: t(asked ? 'salon.p_asked' : 'salon.p_booked'), sub: asked ? t('salon.p_asked_sub') : '', done: true },
    { key: 'arrived', label: t('salon.p_arrived'), at: pass.arrivedAt },
    { key: 'started', label: pass.staffName ? t('salon.p_started', { staff: pass.staffName }) : t('salon.l_started'), at: pass.startedAt },
    { key: 'finished', label: t('salon.p_finished'), at: pass.finishedAt },
  ];
  return frame(
    <>
      <p className="front-eyebrow mt-4">{salonName}</p>
      <h1>{t(finished ? 'salon.p_thanks' : 'salon.p_hello', { name: pass.name?.split(' ')[0] || '' })}</h1>
      <p className="front-lead text-[17px]">
        {pass.dayKey ? `${dayName(pass.dayKey, lang, { weekday: 'long', day: 'numeric', month: 'long' })}${pass.time ? ` · ${pass.time}` : ''}` : ''}
        <br />{t(`sections.${pass.section}`)}{pass.staffName ? ` · ${pass.staffName}` : ''}
      </p>

      {finished ? (
        <section className="card mt-6 p-5" data-testid="pass-work">
          <h2 className="text-lg">{t('salon.what_happened')}</h2>
          <p className="mt-2 whitespace-pre-line leading-relaxed">{pass.work}</p>
          <p className="mt-3 flex justify-between gap-3 border-t border-line pt-3 font-semibold"><span>{t('salon.total')}</span><span className="num">{money(pass.totalBaisa, lang)}</span></p>
          {pass.answer ? (
            <p className="mt-4 flex items-start gap-2 rounded-control bg-surface2 p-4"><Icon name="check" className="text-ok" />{t(pass.answer === 'yes' ? 'salon.p_said_yes' : 'salon.p_said_no')}</p>
          ) : app.isStaff && !demoMode ? (
            <p className="mt-4 rounded-control bg-surface2 p-4 text-sm text-ink2">{t('salon.p_staff')}</p>
          ) : (
            <div className="mt-5 border-t border-line pt-5">
              <h2 className="text-lg">{t('salon.p_right')}</h2>
              <p className="mb-3 mt-1 text-sm text-ink2">{t('salon.p_right_sub')}</p>
              <div className="mb-4 flex gap-2" role="radiogroup" aria-label={t('salon.p_rating')}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n}/5`} onClick={() => setRating(rating === n ? null : n)} className={`press num grid h-12 flex-1 place-items-center rounded-control border font-semibold ${rating && n <= rating ? 'border-plum bg-plum text-onplum' : 'border-line bg-surface'}`}>{n}</button>
                ))}
              </div>
              {no ? (
                <>
                  <label className="label mb-1 block" htmlFor="pass-why">{t('salon.p_why')}</label>
                  <textarea id="pass-why" className="field mb-3 min-h-[80px]" maxLength={300} value={comment} onChange={(e) => setComment(e.target.value)} />
                  <Button disabled={!comment.trim()} onClick={() => answer('no')}>{t('salon.p_send')}</Button>
                  <Button variant="ghost" className="mt-2" onClick={() => setNo(false)}>{t('common.back')}</Button>
                </>
              ) : (
                <div className="grid gap-3">
                  <Button icon="check" onClick={() => answer('yes')}>{t('salon.p_yes')}</Button>
                  <Button variant="secondary" onClick={() => setNo(true)}>{t('salon.p_no')}</Button>
                </div>
              )}
              {error ? <p role="alert" className="mt-3 text-sm text-risk">{t('error.save')}</p> : null}
            </div>
          )}
        </section>
      ) : closed ? (
        <section className="card mt-6 p-5"><h2 className="text-lg">{t(`salon.st_${pass.status}`)}</h2><p className="mt-1 text-ink2">{t('salon.p_closed')}</p></section>
      ) : (
        <section className="card mt-6 p-5 text-center">
          <h2 className="text-lg">{t('salon.p_show')}</h2>
          <p className="mx-auto mt-1 max-w-[34ch] text-sm text-ink2">{t('salon.p_show_sub')}</p>
          <div className="mx-auto mt-4 w-fit rounded-card border border-line bg-white p-3"><QrCode value={passUrl(salonId, code)} size={232} label={t('salon.barcode')} /></div>
          <p className="num mt-3 font-display text-[28px] font-semibold tracking-[0.12em]" dir="ltr" data-testid="code">{showCode(code)}</p>
          {pass.choice ? <p className="mt-3 whitespace-pre-line rounded-control bg-surface2 p-3 text-sm"><span className="text-ink2">{t('salon.chosen')}: </span>{pass.choice}</p> : null}
        </section>
      )}

      {!closed ? <section className="card mt-5 p-5 pb-1"><VisitLine steps={steps} /></section> : null}
      {salon?.whatsapp ? <Button variant="secondary" icon="whatsapp" className="mt-5" onClick={() => window.open(waLink(salon.whatsapp, t('salon.p_wa', { code: showCode(code) })), '_blank', 'noopener')}>{t('salon.p_write')}</Button> : null}
      <p className="front-promise mt-5"><Icon name="lock" size={18} className="mt-0.5" />{t('salon.p_private')}</p>
    </>,
  );
}
