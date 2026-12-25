import { useRef } from 'react';
import { useScene, passed, ease, easeOut, calm } from './motion.js';
import { useT } from '../lib/i18n/useT.js';
import { publicUrl } from '../lib/url.js';
import Letters from './Letters.jsx';

const CARDS = ['nails', 'hair', 'beard'];
const RISE = [0.55, 0.95, 0.75];

/** The dark sheet: comes up tilted in perspective, lies down flat, then the letters and the three pictures arrive. */
export default function Plane({ onTry, onService, onTone }) {
  const { t, isAr } = useT();
  const root = useRef(null);
  const sheet = useRef(null);
  useScene(root, (f) => {
    const still = calm();
    const p = still ? 1 : ease(passed(f, 1, 0.1));
    const s = sheet.current.style;
    s.transform = p < 1 ? `perspective(1500px) rotateX(${(-(1 - p) * 56).toFixed(2)}deg)` : 'none';
    s.setProperty('--p', (still ? 1.1 : passed(f, 0.42, -0.06) * 1.08).toFixed(3));
    s.setProperty('--fade', (still ? 1 : easeOut(passed(f, 0.3, 0))).toFixed(3));
    CARDS.forEach((_, i) => s.setProperty(`--c${i}`, `${still ? 0 : ((1 - easeOut(passed(f, 0.75, -0.12))) * RISE[i] * f.vh + (f.top / f.vh) * 26 * (i - 1)).toFixed(1)}px`));
    onTone(f.top < 60 && f.top + f.height > 60);
  });
  return (
    <section ref={root} className="cu-plane" id="how">
      <div ref={sheet} className="cu-sheet">
        <div className="cu-leaves is-dark" aria-hidden />
        <div className="cu-plane-copy">
          <Letters lines={[t('site.plane_1'), t('site.plane_2')]} joined={isAr} />
          <p>{t('site.plane_text')}</p>
          <button type="button" className="cu-pill" onClick={onTry}>
            {t('site.plane_button')}
          </button>
        </div>
        <div className="cu-cards">
          {CARDS.map((id) => (
            <button key={id} type="button" className={`cu-shot is-${id}`} onClick={() => onService(id)}>
              <img src={publicUrl(`site/shot-${id}.webp`)} alt={t(`site.shot_${id}`)} loading="lazy" decoding="async" />
              <span>{t(`site.${id}`)}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
