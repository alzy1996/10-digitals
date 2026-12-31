import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import TopBar from '../components/TopBar.jsx';
import Front from '../components/Front.jsx';
import Button from '../components/Button.jsx';
import Icon from '../components/Icon.jsx';
import { useT } from '../lib/i18n/useT.js';
import { useApp } from '../hooks/useApp.jsx';
import { APP } from '../config/app.js';
import { getSalonSummaries } from '../services/salons.js';

export default function S01Splash() {
  const { t, lang, name } = useT();
  const app = useApp();
  const navigate = useNavigate();
  const [salons, setSalons] = useState(null);

  useEffect(() => {
    if (!app.staffUser || app.userDoc === undefined) return;
    if (app.userDoc === null) {
      setSalons([]);
      return;
    }
    getSalonSummaries(app.userDoc.salonIds || []).then(setSalons);
  }, [app.staffUser, app.userDoc]);

  useEffect(() => {
    if (app.isStaff && app.salonId && salons && salons.length === 1) navigate('/today', { replace: true });
  }, [app.isStaff, app.salonId, salons, navigate]);

  const signedIn = Boolean(app.staffUser);
  return (
    <Front
      look="hair"
      bar={<TopBar clear back={false} />}
      eyebrow={t('splash.eyebrow')}
      title={lang === 'ar' ? APP.nameAr : APP.name}
      sub={<p className="mt-1 text-[#5b4139]" lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? APP.name : APP.nameAr}</p>}
      lead={t('splash.promise')}
    >
      {!signedIn ? (
        <>
          <Button icon="user" onClick={() => navigate('/login')}>
            {t('splash.staffSignIn')}
          </Button>
          <p className="text-sm text-[#5b4139]">{t('splash.customerHint')}</p>
        </>
      ) : salons === null ? (
        <div className="h-16 animate-pulse rounded-control bg-surface2" />
      ) : salons.length ? (
        <>
          <p className="label">{t('splash.pickSalon')}</p>
          {salons.map((s) => (
            <Button
              key={s.id}
              variant={s.id === app.salonId ? 'primary' : 'secondary'}
              iconEnd="chevron"
              onClick={() => {
                app.setSalonId(s.id);
                navigate('/today');
              }}
            >
              {name({ en: s.name, ar: s.nameAr })}
            </Button>
          ))}
          <Button variant="ghost" icon="plus" onClick={() => navigate('/create-salon')}>
            {t('splash.createAnother')}
          </Button>
        </>
      ) : (
        <>
          <Button icon="plus" onClick={() => navigate('/create-salon')}>
            {t('splash.createSalon')}
          </Button>
          <p className="text-sm text-[#5b4139]">{t('splash.inviteHint')}</p>
        </>
      )}
      <p className="front-promise">
        <Icon name="lock" size={18} className="mt-0.5" />
        {t('splash.private')}
      </p>
      <p className="text-xs text-[#5b4139]">{t('splash.footer', { studio: APP.studio })}</p>
    </Front>
  );
}
