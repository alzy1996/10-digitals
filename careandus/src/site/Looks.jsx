import { useEffect, useRef, useState } from 'react';
import { calm, easeOut, passed, useScene } from './motion.js';
import { SLIDES } from './looks.js';
import { useT } from '../lib/i18n/useT.js';
import { publicUrl } from '../lib/url.js';
import Mark from './Mark.jsx';

const media = (f) => publicUrl(`site/${f}`);
const MOVE_MS = 1150;

/** One slide's picture: scenery and cut-out. A new colour comes in over the old picture, then replaces it. */
function Picture({ slide, look, state, dir }) {
  const { t } = useT();
  const tone = slide.looks[look];
  const file = tone.own ? `cut-${slide.id}.webp` : `cut-${slide.id}-${tone.id}.webp`;
  const [under, setUnder] = useState(file);
  const [ready, setReady] = useState('');
  return (
    <div className={`cu-pic is-${state}`} data-dir={dir} aria-hidden={state === 'out'}>
      <div className="cu-panel">
        <img src={media(`panel-${slide.id}.webp`)} alt="" loading="lazy" decoding="async" />
      </div>
      <div className={`cu-cut is-${slide.id}`}>
        <div>
          {(file === under ? [under] : [under, file]).map((f) => (
            <img
              key={f}
              className={f === under ? '' : `cu-colour ${ready === f ? 'is-ready' : ''}`}
              src={media(f)}
              alt={state === 'out' || f !== file ? '' : t(`site.cut_${slide.id}`)}
              loading={f === under ? 'lazy' : 'eager'}
              decoding="async"
              onLoad={() => (f !== under && calm() ? setUnder(f) : setReady(f))}
              onAnimationEnd={() => f === file && setUnder(f)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Looks({ service, onService, onTry }) {
  const { t, lang } = useT();
  const root = useRef(null);
  const at = Math.max(0, SLIDES.findIndex((s) => s.id === service));
  const [shown, setShown] = useState({ at, from: null, dir: 1 });
  const [quick, setQuick] = useState(false);
  const [tab, setTab] = useState('how');
  const [look, setLook] = useState({ nails: 0, hair: 0, beard: 0 });
  const [pressed, setPressed] = useState('');
  const touch = useRef(null);

  // the parent owns the service; a change plays the slide move
  if (shown.at !== at) {
    const n = SLIDES.length;
    setShown({ at, from: shown.at, dir: (at - shown.at + n) % n === 1 ? 1 : -1 });
  }
  useEffect(() => {
    if (shown.from === null) return undefined;
    const id = setTimeout(() => setShown((s) => ({ ...s, from: null })), calm() ? 0 : MOVE_MS);
    return () => clearTimeout(id);
  }, [shown.from, shown.at]);

  useScene(root, (f) => {
    root.current.style.setProperty('--open', (calm() ? 1 : easeOut(passed(f, 0.8, 0.25))).toFixed(3));
    root.current.style.setProperty('--px', f.pointer.x.toFixed(3));
    root.current.style.setProperty('--py', f.pointer.y.toFixed(3));
  });

  const go = (n) => {
    setPressed(n > 0 ? 'next' : 'prev');
    setTimeout(() => setPressed(''), 520);
    onService(SLIDES[(at + n + SLIDES.length) % SLIDES.length].id);
  };
  const slide = SLIDES[at];
  const old = shown.from === null ? null : SLIDES[shown.from];
  const digits = new Intl.NumberFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { minimumIntegerDigits: 2 });

  return (
    <section
      ref={root}
      className={`cu-looks is-${slide.id} ${quick ? 'is-quick' : ''}`}
      id="looks"
      aria-roledescription="carousel"
      aria-label={t('site.looks_label')}
      onKeyDown={(e) => {
        if (e.target.closest('input,select,textarea')) return;
        const fwd = lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
        if (e.key === fwd) go(1);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') go(-1);
        else if (e.key === 'Escape') setQuick(false);
      }}
      onTouchStart={(e) => (touch.current = [e.touches[0].clientX, e.touches[0].clientY])}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const dx = e.changedTouches[0].clientX - touch.current[0];
        const dy = e.changedTouches[0].clientY - touch.current[1];
        touch.current = null;
        if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.6) go((dx < 0) === (lang !== 'ar') ? 1 : -1);
      }}
    >
      <div className="cu-frame">
        <aside className="cu-side">
          <button type="button" className="cu-back" onClick={() => setQuick(false)} tabIndex={quick ? 0 : -1}>
            <i /> {t('site.back')}
          </button>
          <p>{t(`site.${slide.id}`)}</p>
          <ul>
            {slide.looks.map((l, i) => (
              <li key={l.id}>
                <button type="button" aria-pressed={look[slide.id] === i} onClick={() => setLook((v) => ({ ...v, [slide.id]: i }))}>
                  <i style={{ background: l.dot }} />
                  <span>{t(slide.id === 'nails' ? `site.shade_${l.id}` : `site.tone_${l.id}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="cu-stage">
          {old ? <Picture key={`${old.id}-out`} slide={old} look={look[old.id]} state="out" dir={shown.dir} /> : null}
          <Picture key={slide.id} slide={slide} look={look[slide.id]} state={old ? 'in' : 'still'} dir={shown.dir} />
        </div>

        <div className="cu-info" key={`${slide.id}-info`} data-dir={shown.dir} aria-live="polite">
          <div className="cu-clip"><p className="cu-crumb"><b>{t('site.crumb')}</b> / {t(`site.${slide.id}`)}</p></div>
          <div className="cu-clip"><h2>{t(`site.${slide.id}_title_1`)} <span>{t(`site.${slide.id}_title_2`)}</span></h2></div>
          <div className="cu-clip"><p className="cu-fact">{t(`site.${slide.id}_fact`)}</p></div>
          {quick ? (
            <div className="cu-quick">
              <p className="cu-options">{slide.options.map((o) => <span key={o}>{t(`site.opt_${o}`)}</span>)}</p>
              <div className="cu-buttons">
                <button type="button" className="is-dark" onClick={() => onTry(slide.id)}>{t('site.try_live')}</button>
                <a className="is-tan" href="#book">{t('site.book_visit')}</a>
              </div>
              <div className="cu-tabs" role="tablist">
                {['how', 'real', 'private'].map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(`site.tab_${k}`)}</button>
                ))}
              </div>
              <p className="cu-text" role="tabpanel">{t(tab === 'private' ? 'site.tab_private_text' : `site.${slide.id}_${tab}`)}</p>
            </div>
          ) : (
            <>
              <div className="cu-clip"><p className="cu-text">{t(`site.${slide.id}_text`)}</p></div>
              <div className="cu-clip"><button type="button" className="cu-outline" onClick={() => setQuick(true)}>{t('site.quick_view')}</button></div>
            </>
          )}
        </div>

        <div className="cu-count">
          <button type="button" className={pressed === 'next' ? 'is-hit' : ''} onClick={() => go(1)} aria-label={t('site.next')}><Mark name="chevron" className="cu-flip" /></button>
          <i />
          <button type="button" className={pressed === 'prev' ? 'is-hit' : ''} onClick={() => go(-1)} aria-label={t('site.prev')}><Mark name="left" className="cu-flip" /></button>
          <span className="num">{digits.format(at + 1)} / {digits.format(SLIDES.length)}</span>
        </div>
      </div>
    </section>
  );
}
