import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import TopBar from '../components/TopBar.jsx';
import Front from '../components/Front.jsx';
import Button from '../components/Button.jsx';
import Icon from '../components/Icon.jsx';
import { ErrorBox, Steps } from '../components/States.jsx';
import { useT } from '../lib/i18n/useT.js';
import { useSession } from '../hooks/useSession.jsx';
import { getPublicSalon } from '../services/salons.js';
import { publicCatalog } from '../services/catalog.js';
import { homeSections, homeEntry, sectionMeta } from '../lib/sections.js';

export default function S24TryAtHome() {
  const { salonId } = useParams();
  const { t, lang, name } = useT();
  const session = useSession();
  const navigate = useNavigate();
  const [salon, setSalon] = useState(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPublicSalon(salonId)
      .then((s) => setSalon(s || null))
      .catch(() => setSalon(null));
  }, [salonId]);

  const start = async () => {
    setBusy(true);
    const catalog = await publicCatalog(salonId);
    await session.start('home', { salonId, catalog, salonPublic: salon });
    navigate('/capture');
  };

  if (salon && salon.tryAtHome !== false) {
    const offered = homeSections(salon);
    const many = offered.length > 1;
    const other = lang === 'ar' ? salon.name : salon.nameAr;
    const go = (s) => (s === 'hair' ? start() : navigate(homeEntry(s, salonId)));
    return (
      <Front
        look={offered.includes('hair') || !offered.length ? 'hair' : offered[0]}
        bar={<TopBar clear back={false} />}
        eyebrow={many ? t('home.welcomeToAll') : t('home.welcomeTo')}
        title={name({ en: salon.name, ar: salon.nameAr })}
        sub={other ? <p className="mt-1 text-[#5b4139]" lang={lang === 'ar' ? 'en' : 'ar'}>{other}</p> : null}
        lead={many ? t('home.leadAll') : t('home.lead')}
      >
        {offered.includes('hair') ? (
          <button type="button" onClick={() => navigate(`/t/${salonId}/live`)} className="press card flex items-center gap-4 p-4 text-start">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-plum text-onplum"><Icon name="scissors" size={26} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold">{t('live.title')}</span>
              <span className="mt-0.5 block text-sm text-ink2">{t('live.home_note')}</span>
            </span>
            <Icon name="chevron" className="text-ink2 rtl:rotate-180" />
          </button>
        ) : null}
        {many ? (
          offered.map((s) => (
            <Button key={s} icon={sectionMeta(s).icon} variant={s === 'hair' ? 'primary' : 'secondary'} busy={s === 'hair' && busy} onClick={() => go(s)}>
              {t(`home.try.${s}`)}
            </Button>
          ))
        ) : (
          <Button icon={offered[0] && offered[0] !== 'hair' ? sectionMeta(offered[0]).icon : 'camera'} busy={busy} onClick={() => go(offered[0] || 'hair')}>{t('home.start')}</Button>
        )}
        <p className="front-promise"><Icon name="lock" size={20} className="mt-0.5" /><span><b>{t('home.promise')}</b> {t('home.promiseBody')}</span></p>
      </Front>
    );
  }

  return (
    <main className="screen mx-auto flex max-w-[640px] flex-col">
      <TopBar back={false} />
      {salon === undefined ? <Steps items={[{ key: 'l', label: t('common.loading'), state: 'doing' }]} /> : null}
      {salon === null ? <ErrorBox title={t('home.salonMissing')} body={t('home.salonMissingBody')} /> : null}
      {salon ? <ErrorBox title={t('home.tryOff')} /> : null}
    </main>
  );
}
