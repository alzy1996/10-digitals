import { useRef, useState } from 'react';
import { useScene, passed, easeOut, clamp } from './motion.js';
import { useT } from '../lib/i18n/useT.js';
import { publicUrl } from '../lib/url.js';
import { waLink } from './booking.js';
import Mark from './Mark.jsx';

const media = (f) => publicUrl(`site/${f}`);

/** Round photo with the hand coming out of the circle (two layers), and the two promises of the salon. */
export default function About() {
  const { t } = useT();
  const root = useRef(null);
  const [copied, setCopied] = useState(false);
  useScene(root, (f) => {
    const s = root.current.style;
    s.setProperty('--in', easeOut(passed(f, 0.95, 0.5)).toFixed(3));
    s.setProperty('--drift', clamp((f.top + f.height / 2 - f.vh / 2) / f.vh, -1, 1).toFixed(3));
    s.setProperty('--px', f.pointer.x.toFixed(3));
    s.setProperty('--py', f.pointer.y.toFixed(3));
    // stays in place while the dark sheet rises over it
    s.setProperty('--stick', `${Math.min(0, f.vh - f.height)}px`);
  });
  const share = async () => {
    const data = { title: 'Care & Us', text: t('site.share_text'), url: window.location.href };
    if (navigator.share) await navigator.share(data).catch(() => {});
    else copy();
  };
  const copy = async () => {
    await navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };
  return (
    <section ref={root} className="cu-about" id="about">
      <div className="cu-round">
        <div className="cu-round-disc">
          <img src={media('round-back.webp')} alt="" loading="lazy" decoding="async" />
        </div>
        <img className="cu-round-front" src={media('round-front.webp')} alt={t('site.round_alt')} loading="lazy" decoding="async" />
      </div>
      <div className="cu-about-copy">
        <p className="cu-script">
          {t('site.about_label')} <Mark name="heartfull" />
        </p>
        <h2>{t('site.about_title')}</h2>
        <p className="cu-text">{t('site.about_text')}</p>
        <ul className="cu-two">
          <li>
            <img src={media('dot-private.webp')} alt="" loading="lazy" decoding="async" />
            <div>
              <b>{t('site.private_title')}</b>
              <span>{t('site.private_text')}</span>
            </div>
          </li>
          <li>
            <img src={media('dot-agreed.webp')} alt="" loading="lazy" decoding="async" />
            <div>
              <b>{t('site.agreed_title')}</b>
              <span>{t('site.agreed_text')}</span>
            </div>
          </li>
        </ul>
        <div className="cu-round-links">
          <a href={waLink('', `${t('site.share_text')} ${typeof window === 'undefined' ? '' : window.location.href}`)} target="_blank" rel="noopener noreferrer" aria-label={t('site.share_wa')}>
            <Mark name="chat" />
          </a>
          <button type="button" onClick={share} aria-label={t('site.share')}>
            <Mark name="share" />
          </button>
          <button type="button" onClick={copy} aria-label={t('site.copy_link')}>
            <Mark name="link" />
          </button>
          <span role="status">{copied ? t('site.copied') : ''}</span>
        </div>
      </div>
    </section>
  );
}
