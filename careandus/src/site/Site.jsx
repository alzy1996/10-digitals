// The Care & Us website: what a visitor sees at "/" before anybody signs in.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '@fontsource/playpen-sans-arabic/latin-400.css';
import '@fontsource/playpen-sans-arabic/arabic-400.css';
import './site.css';
import { calm } from './motion.js';
import { leaveSite, siteSalonId } from './salon.js';
import { liveEntry } from '../lib/sections.js';
import { useApp } from '../hooks/useApp.jsx';
import { useT } from '../lib/i18n/useT.js';
import { APP } from '../config/app.js';
import { demoMode } from '../lib/firebase.js';
import Hero from './Hero.jsx';
import Booking from './Booking.jsx';
import About from './About.jsx';
import Plane from './Plane.jsx';
import Looks from './Looks.jsx';
import Cursor from './Cursor.jsx';
import Mark from './Mark.jsx';

const NAV = [
  ['home', 'top'],
  ['nails', 'looks'],
  ['hair', 'looks'],
  ['beard', 'looks'],
  ['how', 'about'],
  ['book', 'book'],
];
/** "about" is pinned while the next sheet slides over it, so its own position says nothing: it starts where the section before it ends. */
const jump = (id) => {
  const behavior = calm() ? 'auto' : 'smooth';
  const el = document.getElementById(id);
  if (id === 'about') window.scrollTo({ top: el.previousElementSibling.getBoundingClientRect().bottom + window.scrollY - document.querySelector('.cu-head').offsetHeight, behavior });
  else el?.scrollIntoView({ behavior, block: 'start' });
};
/** The section in the middle of the screen (the last one, where two lie over each other). */
const PLACES = ['top', 'book', 'about', 'how', 'looks'];
function usePlace() {
  const [place, setPlace] = useState('top');
  useEffect(() => {
    const seen = new Set();
    const eye = new IntersectionObserver((list) => {
      for (const e of list) seen[e.isIntersecting ? 'add' : 'delete'](e.target.id);
      const now = PLACES.findLast((id) => seen.has(id));
      if (now) setPlace(now);
    }, { rootMargin: '-45% 0px -54% 0px' });
    for (const id of PLACES) eye.observe(document.getElementById(id));
    return () => eye.disconnect();
  }, []);
  return place;
}

export default function Site() {
  const { t, isAr, toggle } = useT();
  const app = useApp();
  const navigate = useNavigate();
  const [service, setService] = useState('nails');
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const page = useRef(null);
  const place = usePlace();
  const here = { top: 'home', book: 'book', about: 'how', how: 'how', looks: service }[place];
  const tone = useCallback((dark) => page.current?.toggleAttribute('data-dark', dark), []);

  useEffect(() => {
    if (!note) return undefined;
    const id = setTimeout(() => setNote(''), 6000);
    return () => clearTimeout(id);
  }, [note]);

  const open = async (which) => {
    if (busy) return;
    setBusy(true);
    try {
      const id = await siteSalonId(app.salonId);
      if (id) navigate(liveEntry(which, id));
      else setNote(t('site.not_linked'));
    } catch (e) {
      console.warn('[site] could not open the live mirror', e);
      setNote(t('site.not_linked'));
    } finally {
      setBusy(false);
    }
  };
  const staff = () => {
    leaveSite();
    navigate('/login');
  };
  const see = (which) => {
    setService(which);
    jump('looks');
  };
  const go = ([key, id]) => {
    setMenu(false);
    if (id === 'looks') setService(key);
    jump(id);
  };

  return (
    <div ref={page} className={`cu ${menu ? 'is-menu' : ''}`}>
      <p className="cu-top">{t(demoMode ? 'demo.banner' : 'site.top_line')}</p>
      <header className="cu-head">
        <a className="cu-logo" href="#top" onClick={(e) => { e.preventDefault(); jump('top'); }}>
          <Mark name="logo" />
          <span dir="ltr">{APP.name}</span>
        </a>
        <nav id="cu-nav" className="cu-nav" aria-label={t('site.nav')}>
          {NAV.map((n) => (
            <button key={n[0]} type="button" className={n[0] === here ? 'is-on' : ''} aria-current={n[0] === here ? 'true' : undefined} onClick={() => go(n)}>
              {t(`site.nav_${n[0]}`)}
            </button>
          ))}
        </nav>
        <div className="cu-tools">
          <button type="button" onClick={() => jump('looks')} aria-label={t('site.looks_label')}><Mark name="heart" /></button>
          <button type="button" onClick={toggle} aria-label={isAr ? 'English' : 'العربية'} title={isAr ? 'English' : 'العربية'}><Mark name="globe" /></button>
          <button type="button" className="is-tan" onClick={staff} aria-label={t('site.staff')} title={t('site.staff')}><Mark name="staff" /></button>
          <button type="button" className="cu-burger" aria-expanded={menu} aria-controls="cu-nav" onClick={() => setMenu((v) => !v)} aria-label={t('site.menu')}><Mark name={menu ? 'close' : 'menu'} /></button>
        </div>
      </header>

      <main>
        <Hero onTry={() => open(service)} onService={see} />
        <Booking service={service} onService={setService} />
        <About />
        <Plane onTry={() => open('nails')} onService={see} onTone={tone} />
        <Looks service={service} onService={setService} onTry={open} />
      </main>

      <footer className="cu-foot">
        <div>
          <a className="cu-logo" href="#top" onClick={(e) => { e.preventDefault(); jump('top'); }}>
            <Mark name="logo" />
            <span dir="ltr">{APP.name}</span>
          </a>
          <p>{t('site.foot_text')}</p>
        </div>
        <ul className="cu-foot-dots">
          {['nails', 'hair', 'beard'].map((id) => (
            <li key={id}>
              <button type="button" onClick={() => see(id)} aria-label={t(`site.${id}`)}><Mark name={id} /></button>
            </li>
          ))}
        </ul>
        <p className="cu-foot-end">
          <button type="button" onClick={staff}>{t('site.staff')}</button>
          <button type="button" onClick={toggle}>{isAr ? 'English' : 'العربية'}</button>
          <a href={`${import.meta.env.BASE_URL}privacy.html${isAr ? '' : '#en'}`}>{t('site.privacy')}</a>
          <span>{t('splash.footer', { studio: APP.studio })}</span>
        </p>
      </footer>

      <p className={`cu-note ${note || busy ? 'is-on' : ''}`} role="status">{busy ? t('site.opening') : note}</p>
      <Cursor />
    </div>
  );
}
