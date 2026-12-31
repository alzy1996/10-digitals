// The customer's live hair mirror: opens straight on the camera, no photo and no sign-in needed.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import TopBar from '../components/TopBar.jsx';
import LiveMirror from '../components/LiveMirror.jsx';
import { ErrorBox, Steps } from '../components/States.jsx';
import { useT } from '../lib/i18n/useT.js';
import { useSession } from '../hooks/useSession.jsx';
import { getPublicSalon } from '../services/salons.js';
import { publicCatalog } from '../services/catalog.js';
import { homeSections } from '../lib/sections.js';

export default function S26LiveHair() {
  const { salonId } = useParams();
  const { t } = useT();
  const session = useSession();
  const navigate = useNavigate();
  const [place, setPlace] = useState(undefined); // undefined = loading, null = not available

  useEffect(() => {
    let alive = true;
    (async () => {
      const salon = await getPublicSalon(salonId);
      if (!salon || salon.tryAtHome === false || !homeSections(salon).includes('hair')) return null;
      return { salon, catalog: await publicCatalog(salonId) };
    })()
      .catch(() => null)
      .then((x) => alive && setPlace(x));
    return () => {
      alive = false;
    };
  }, [salonId]);

  if (place) {
    const use = async ({ shadeId, technique, wear, cutIds }) => {
      const cutId = cutIds.find((id) => place.catalog.cuts.some((c) => c.id === id && !c.hidden)) || null;
      await session.start('home', { salonId, catalog: place.catalog, salonPublic: place.salon, look: { shadeId, technique, wear, cutId } });
      navigate('/capture');
    };
    return <LiveMirror catalog={place.catalog} onUse={use} onClose={() => navigate(`/t/${salonId}`)} />;
  }
  return (
    <main className="screen mx-auto flex max-w-[640px] flex-col">
      <TopBar back={false} />
      {place === undefined ? <Steps items={[{ key: 'l', label: t('common.loading'), state: 'doing' }]} /> : <ErrorBox title={t('home.salonMissing')} body={t('home.salonMissingBody')} />}
    </main>
  );
}
