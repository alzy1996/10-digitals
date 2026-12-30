// The door. The customer shows the barcode, the salon's phone reads it, and the moment of arrival is written down by
// the server. Without a camera the eight letters under the barcode do the same.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerLayout from '../../components/OwnerLayout.jsx';
import Button from '../../components/Button.jsx';
import CodeBoxes from '../../components/CodeBoxes.jsx';
import Icon from '../../components/Icon.jsx';
import { useT } from '../../lib/i18n/useT.js';
import { useApp } from '../../hooks/useApp.jsx';
import { useSalon } from '../../hooks/useSalon.jsx';
import { moveVisit, readCode } from '../../services/salon/bookings.js';
import { formatTime } from '../../lib/time.js';
import { isOpen } from '../../salon/logic.js';
import BookingSheet from './BookingSheet.jsx';
import { codeReader } from './reader.js';
import { dayName, StatusTag } from './parts.jsx';

export default function Scan() {
  const { t, lang } = useT();
  const app = useApp();
  const salon = useSalon();
  const navigate = useNavigate();
  const video = useRef(null);
  const [cam, setCam] = useState('off'); // off, asking, on, denied, none
  const [typed, setTyped] = useState('');
  const [hit, setHit] = useState(null); // { code } | { bad }
  const [book, setBook] = useState(null);
  const latest = useRef(salon);
  latest.current = salon;

  const found = useCallback((text) => {
    const r = readCode(text);
    if (!r) return setHit({ bad: 'salon.scan_unknown' });
    if (r.salonId && r.salonId !== app.salonId) return setHit({ bad: 'salon.scan_other' });
    const { bookings, today, requests } = latest.current;
    const b = bookings.find((x) => x.id === r.code);
    if (!b && !requests.some((x) => x.id === r.code)) return setHit({ bad: 'salon.scan_none' });
    navigator.vibrate?.(60);
    if (b?.status === 'booked' && b.dayKey === today) {
      moveVisit(app.salonId, b, 'arrived');
      return setHit({ code: r.code, now: true });
    }
    return setHit({ code: r.code });
  }, [app.salonId]);

  useEffect(() => {
    if (hit || (cam !== 'asking' && cam !== 'on')) return undefined; // the camera is off while a card is open
    let stop = false;
    let stream = null;
    let timer = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      } catch (e) {
        if (!stop) setCam(e?.name === 'NotAllowedError' ? 'denied' : 'none');
        return;
      }
      if (stop || !video.current) return stream.getTracks().forEach((x) => x.stop());
      video.current.srcObject = stream;
      await video.current.play().catch(() => {});
      const read = await codeReader();
      const look = async () => {
        if (stop) return;
        const text = video.current?.readyState >= 2 ? await read(video.current).catch(() => null) : null;
        if (text && !stop) return found(text);
        timer = setTimeout(look, 160);
      };
      look();
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((x) => x.stop());
    };
    // the camera restarts for the next customer when the card is closed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam === 'asking' || cam === 'on', Boolean(hit), found]);

  const b = hit?.code ? salon.bookings.find((x) => x.id === hit.code) : null;
  const request = hit?.code && !b ? salon.requests.find((x) => x.id === hit.code) : null;
  const again = () => {
    setHit(null);
    setTyped('');
  };

  return (
    <OwnerLayout title={t('salon.scan')}>
      <div className="mx-auto max-w-[560px]">
        {hit ? (
          <section className="card p-6 text-center" role="status" data-testid="scan-hit">
            {hit.bad ? (
              <>
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-risk text-risk"><Icon name="alert" size={30} /></span>
                <h2 className="mt-4 text-xl">{t(hit.bad)}</h2>
                <p className="mx-auto mt-1 max-w-[36ch] text-sm text-ink2">{t('salon.scan_bad_body')}</p>
              </>
            ) : b ? (
              <>
                <span className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${b.dayKey === salon.today && isOpen(b) ? 'bg-ok text-white' : 'border border-line text-clay'}`}><Icon name={b.dayKey === salon.today ? 'check' : 'calendar'} size={32} /></span>
                <h2 className="mt-4 text-[28px] leading-tight">{b.clientName}</h2>
                <p className="mt-1 text-lg">{b.arrivedAt ? t('salon.scan_arrived', { time: formatTime(b.arrivedAt, lang) }) : `${dayName(b.dayKey, lang)} · ${b.time}`}</p>
                <p className="mt-2 text-ink2">{t(`sections.${b.section}`)} · {b.staffName} · <span className="num">{b.time}</span></p>
                {b.choice ? <p className="mt-1 text-ink2">{b.choice}</p> : null}
                <p className="mt-3"><StatusTag status={b.status} /></p>
                {b.status === 'booked' && b.dayKey !== salon.today ? <p className="mt-3 text-sm text-warn">{t('salon.scan_other_day')}</p> : null}
              </>
            ) : (
              <>
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-line text-clay"><Icon name="globe" size={30} /></span>
                <h2 className="mt-4 text-[28px] leading-tight">{request?.customerName || request?.customerPhone}</h2>
                <p className="mt-2 text-ink2">{t('salon.scan_request')}</p>
              </>
            )}
            <div className="mt-6 grid gap-3">
              {b && b.status === 'arrived' ? <Button icon="scissors" onClick={() => { moveVisit(app.salonId, b, 'working'); navigate(`/booking/${b.id}`); }}>{t('salon.start')}</Button> : null}
              {b ? <Button variant={b.status === 'arrived' ? 'secondary' : 'primary'} icon="user" onClick={() => navigate(`/booking/${b.id}`)}>{t('salon.open_visit')}</Button> : null}
              {request ? <Button icon="calendar" onClick={() => setBook({ request })}>{t('salon.book')}</Button> : null}
              <Button variant="secondary" icon="qr" onClick={again}>{t('salon.scan_next')}</Button>
            </div>
          </section>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-card border border-line bg-[#141312]" style={{ aspectRatio: '1 / 1' }}>
              <video ref={video} playsInline muted className={`h-full w-full object-cover ${cam === 'on' ? '' : 'opacity-0'}`} onPlaying={() => setCam('on')} />
              {cam === 'on' ? <span aria-hidden className="pointer-events-none absolute inset-[16%] rounded-[24px] border-[3px] border-white/85" /> : (
                <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">
                  <div>
                    <Icon name="qr" size={56} className="mx-auto opacity-80" />
                    <p className="mx-auto mt-3 max-w-[30ch]">{t(cam === 'denied' ? 'salon.cam_denied' : cam === 'none' ? 'salon.cam_none' : 'salon.scan_lead')}</p>
                    <Button full={false} icon="camera" className="mt-5 !bg-white !text-[#141312]" busy={cam === 'asking'} onClick={() => setCam('asking')}>{t(cam === 'denied' || cam === 'none' ? 'common.retry' : 'salon.cam_start')}</Button>
                  </div>
                </div>
              )}
            </div>
            <p className="mb-3 mt-6 text-center text-ink2">{t('salon.scan_type')}</p>
            <CodeBoxes value={typed} length={8} autoFocus={false} onChange={setTyped} onComplete={found} label={t('salon.scan_type')} />
          </>
        )}
      </div>
      {book ? <BookingSheet start={book} onClose={() => setBook(null)} onDone={(code) => { setBook(null); navigate(`/booking/${code}`); }} /> : null}
    </OwnerLayout>
  );
}
