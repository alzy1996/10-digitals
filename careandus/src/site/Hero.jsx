import { useCallback, useEffect, useRef, useState } from 'react';
import { calm, clamp, ease, easeOut, useScene, wake } from './motion.js';
import { HeroScene } from './heroScene.js';
import { HERO_SHADES } from './shades.js';
import Letters from './Letters.jsx';
import Mark from './Mark.jsx';
import { publicUrl } from '../lib/url.js';
import { useT } from '../lib/i18n/useT.js';

const media = (f) => publicUrl(`site/${f}`);
const FOCUS_MS = 1500;
const DPR_MAX = 2;

/** Hand, polish and liquid: real layers at different depths, moved by the pointer, the scroll and the shade buttons. */
export default function Hero({ onTry, onService }) {
  const { t, isAr } = useT();
  const root = useRef(null);
  const canvas = useRef(null);
  const box = useRef(null);
  const title = useRef(null);
  const word = useRef(null);
  const video = useRef(null);
  const scene = useRef(null);
  const live = useRef({ t0: 0, born: 0, run: false, mirror: isAr });
  const [ready, setReady] = useState(false);
  const [shade, setShade] = useState(0);
  const [plain, setPlain] = useState(calm); // no motion or no WebGL2: one picture with the polish already on

  useEffect(() => {
    live.current.mirror = isAr;
    wake();
  }, [isAr]);

  useEffect(() => {
    let gone = false;
    const state = live.current;
    (async () => {
      try {
        const meta = await fetch(media('hero.json')).then((r) => r.json());
        if (gone) return;
        const small = window.innerWidth * Math.min(DPR_MAX, window.devicePixelRatio || 1) < 1100;
        const s = new HeroScene(canvas.current, meta, media);
        scene.current = s;
        await s.load(small ? 'hand-s.webp' : 'hand.webp', HERO_SHADES[0], !calm());
        if (gone) return;
        state.born = performance.now();
        setReady(true);
        wake();
      } catch (e) {
        setPlain(true);
        console.warn('[site] the layered hero is not available, the still picture stays', e);
      }
    })();
    return () => {
      gone = true;
      scene.current?.dispose();
      scene.current = null;
      state.born = 0;
    };
  }, []);

  const pour = useCallback(async (i) => {
    const s = scene.current;
    setShade(i);
    if (!s) return;
    await s.paint(HERO_SHADES[i]).catch(() => {});
    const v = video.current;
    const st = live.current;
    if (calm() || !v) {
      s.coat = 1;
      wake();
      return;
    }
    st.run = true;
    st.clock = performance.now();
    try {
      v.currentTime = 0;
      await v.play();
    } catch {
      st.run = 'plain'; // the browser refused to play: the colour still sweeps over the nails
    }
    wake();
  }, []);

  // first visit: the liquid runs once as soon as the hand is in focus
  useEffect(() => {
    if (!ready || calm()) return undefined;
    const id = setTimeout(() => pour(0), 650);
    return () => clearTimeout(id);
  }, [ready, pour]);

  useScene(root, (f) => {
    const st = live.current;
    const out = clamp(-f.top / (f.height * 0.85));
    const born = st.born ? clamp((f.now - st.born) / FOCUS_MS) : 0; // the pictures
    st.t0 = st.t0 || f.now;
    const type = calm() ? 1 : clamp((f.now - st.t0 - 120) / FOCUS_MS); // the words never wait for the pictures
    if (title.current) title.current.style.setProperty('--p', (type * 1.05 - ease(clamp((out - 0.12) / 0.75))).toFixed(3));
    if (word.current) {
      const intro = calm() ? 1 : clamp((f.now - st.t0) / 2600);
      word.current.style.transform = `translate3d(${(isAr ? 1 : -1) * (out * 34 + easeOut(intro) * 12 - 8)}%,0,0)`;
      word.current.style.opacity = (Math.max(Math.sin(intro * Math.PI) * 0.5, clamp(out * 1.6) * 0.3) * (1 - clamp(out * 1.2 - 0.4))).toFixed(3);
    }
    const s = scene.current;
    if (s && st.born && box.current) {
      const c = canvas.current;
      s.resize(c.offsetWidth, c.offsetHeight, Math.min(DPR_MAX, window.devicePixelRatio || 1));
      const b = box.current;
      const zoom = 1 + (1 - easeOut(born)) * 0.07 + ease(out) * 0.16;
      const w = b.offsetWidth * zoom;
      const h = b.offsetHeight * zoom;
      const x = b.offsetLeft - (w - b.offsetWidth) * (st.mirror ? 0.75 : 0.25);
      const top = b.offsetTop - (h - b.offsetHeight) * 0.4 + out * f.height * 0.16;
      const v = video.current;
      if (st.run) {
        const len = v?.duration || 2.6;
        const at = st.run === 'plain' ? (f.now - st.clock) / 1000 : v.currentTime;
        s.coat = clamp(at / len);
        if (st.run !== 'plain') s.frame(v);
        if (at >= len - 0.04 || v?.ended || f.now - st.clock > 9000) {
          st.run = false;
          s.coat = 1;
        }
      }
      const breathe = calm() ? 0 : Math.sin(f.now / 2600) * 0.12;
      s.draw({
        box: [x, top, w, h],
        mirror: st.mirror,
        blur: ((1 - easeOut(born)) * 26 + ease(clamp(out * 1.35)) * 20) * (f.vw < 1024 ? 0.6 : 1),
        tilt: [(f.pointer.x * 0.7 + breathe) * 0.022, f.pointer.y * 0.012 + out * 0.03],
        flow: st.run === true,
        fade: easeOut(clamp(born * 2.2)),
      });
    }
    // the hand breathes while it can be seen; scrolled away it is blurred, and the booking form below needs the time
    return type < 1 || f.now - st.t0 < 2700 || (st.born && born < 1) || Boolean(st.run) || (!calm() && Boolean(s) && out < 0.5);
  });

  return (
    <section ref={root} className="cu-hero" id="top">
      <div ref={word} className="cu-word" aria-hidden>
        Care &amp; Us
      </div>
      <div ref={box} className="cu-hand-box">
        <img className={ready ? 'is-gone' : ''} src={media(plain ? 'hand-done.webp' : 'hand-still.webp')} alt="" width="900" height="900" {...{ fetchpriority: 'high' }} decoding="async" />
      </div>
      <canvas ref={canvas} className="cu-hero-canvas" aria-hidden />
      <video ref={video} className="cu-offstage" src={media('liquid.mp4')} muted playsInline preload="auto" aria-hidden tabIndex={-1} />
      <div className="cu-leaves" aria-hidden />

      <div className="cu-hero-copy">
        <Letters ref={title} as="h1" lines={[t('site.hero_1'), t('site.hero_2')]} joined={isAr} />
        <p>{t('site.hero_text')}</p>
        <button type="button" className="cu-cta" onClick={onTry}>
          <Mark name="ring" />
          <span>{t('site.try_live')}</span>
          <Mark name="chevron" className="cu-flip" />
        </button>
        <div className="cu-hero-row">
          <ul className="cu-trio">
            {['nails', 'hair', 'beard'].map((id) => (
              <li key={id}>
                <button type="button" onClick={() => onService(id)}>
                  <Mark name={id} />
                  <span>{t(`site.${id}`)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="cu-shades" role="group" aria-label={t('site.tap_shade')}>
            {HERO_SHADES.map((s, i) => (
              <button key={s.id} type="button" aria-pressed={i === shade} aria-label={t(`site.shade_${s.id}`)} title={t(`site.shade_${s.id}`)} onClick={() => pour(i)}>
                <i style={{ background: s.dot }} />
              </button>
            ))}
            <span aria-hidden>{t('site.tap_shade')}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
