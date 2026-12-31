// "I am here": clocking in and out. The phone asks where it is; the database measures the way to the salon again and
// writes the time itself, so neither can be typed.
import { useState } from 'react';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import { useSnackbar } from '../../components/Snackbar.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useLive } from '../../hooks/useLive.js';
import { useSalon } from '../../hooks/useSalon.jsx';
import { useNavigate } from 'react-router-dom';
import { clockIn, clockOut, watchMyAttendance } from '../../services/salon/attendance.js';
import { demoMode } from '../../lib/firebase.js';
import { formatTime } from '../../lib/time.js';
import { workedMinutes } from '../../salon/logic.js';
import { duration } from '../../salon/words.js';

export function useMyClock() {
  const app = useApp();
  const { today } = useSalon();
  const [rows] = useLive(app.isStaff ? (cb) => watchMyAttendance(app.salonId, cb) : null, [app.salonId, app.isStaff], []);
  const day = (rows || []).filter((r) => r.dayKey === today);
  // a shift that runs past midnight is still open from yesterday
  const open = (rows || []).find((r) => !r.outAt && Date.now() - (r.inAt?.toMillis?.() || Date.now()) < 18 * 3600e3) || null;
  return { rows: rows || [], day, open };
}

export default function ClockCard() {
  const { t, lang } = useT();
  const app = useApp();
  const { now } = useSalon();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const { rows, day, open } = useMyClock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const noPlace = !demoMode && !app.settings?.place;
  const total = day.reduce((s, r) => s + workedMinutes(r, now), 0);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      if (open) await clockOut(app.salonId, open, app.settings);
      else await clockIn(app.salonId, app.me, app.settings, rows);
      snack.show({ message: t(open ? 'salon.out_ok' : 'salon.in_ok'), tone: 'ok' });
    } catch (e) {
      const known = ['far', 'denied', 'unavailable', 'timeout', 'no-place', 'three', 'permission-denied'];
      setError({ key: known.includes(e.code) ? e.code : 'unavailable', metres: e.metres });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-4" aria-label={t('salon.my_time')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`grid h-11 w-11 place-items-center rounded-full ${open ? 'bg-ok text-white' : 'bg-surface2 text-clay'}`}><Icon name={open ? 'check' : 'pin'} /></span>
        <div className="min-w-[150px] flex-1">
          <p className="font-medium">{open ? t('salon.in_since', { time: formatTime(open.inAt, lang) }) : day.length ? t('salon.out_since', { time: formatTime(day[0].outAt, lang) }) : t('salon.not_in')}</p>
          <p className="text-sm text-ink2">{total ? t('salon.worked_today', { time: duration(lang, total) }) : t('salon.in_hint')}</p>
        </div>
        {noPlace ? (
          app.isOwner ? <Button full={false} variant="secondary" icon="pin" onClick={() => navigate('/owner/settings#place')}>{t('salon.set_place')}</Button> : null
        ) : (
          <Button full={false} variant={open ? 'secondary' : 'primary'} busy={busy} disabled={busy} icon={open ? 'logout' : 'check'} className="!min-h-[56px]" onClick={go}>{t(busy ? 'salon.looking' : open ? 'salon.clock_out' : 'salon.clock_in')}</Button>
        )}
      </div>
      {noPlace ? <p className="mt-3 text-sm text-warn">{t(app.isOwner ? 'salon.no_place_owner' : 'salon.no_place')}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-risk">{t(`salon.clock_${error.key}`, { m: error.metres || '' })}</p> : null}
    </section>
  );
}
