// Live hair mirror, full screen: the camera with the new colour and the new hairstyle on it, frame by frame.
// Everything runs on this device; no frame is stored or sent. The parent decides what to do with the look.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useSnackbar } from './Snackbar.jsx';
import StyleRail from './StyleRail.jsx';
import { useT } from '../lib/i18n/useT.js';
import { HairMirror, labToHex, liveDrawParams, shadeLab, webgl2Available } from '../ai/hair/index.js';
import { useCamera } from '../screens/nails/hooks.js';
import { DarkChip, Spinner } from '../screens/nails/ui.jsx';
import hairstyles from '../data/hairstyles.json';

const TECHNIQUES = ['global', 'balayage', 'ombre', 'babylights', 'money-piece', 'color-melt', 'shadow-root', 'peekaboo', 'chunky-highlights', 'split-dye'];
const glass = 'bg-stage/55 text-white backdrop-blur';
const round = `press grid h-12 w-12 shrink-0 place-items-center rounded-full ${glass}`;

/**
 * @param {{shades: object[], techniques: object[]}} catalog
 * @param {object} [look]         look to start from ({shadeId, technique, wear, ...})
 * @param {'color'|'style'} [tab] what the tray shows first
 * @param {(look: {shadeId, technique, wear, cutIds}) => void} [onUse] without it the button is hidden
 * @param {() => void} onClose
 */
export default function LiveMirror({ catalog, look = {}, swatchesById, tab: firstTab = 'color', onUse, onClose }) {
  const { t, name } = useT();
  const snack = useSnackbar();
  const cam = useCamera();
  const canvasRef = useRef(null);
  const mirrorRef = useRef(null);
  const [engine, setEngine] = useState(() => (webgl2Available() ? 'loading' : 'error')); // loading | ready | error
  const [status, setStatus] = useState('loading');
  const [tab, setTab] = useState(firstTab);
  const [shadeId, setShadeId] = useState(look.shadeId || null);
  const [technique, setTechnique] = useState(look.technique || 'global');
  const [wear, setWear] = useState(look.wear || null);
  const [group, setGroup] = useState(() => hairstyles.find((s) => s.id === look.wear)?.group || 'women');
  const [before, setBefore] = useState(false);
  const [natural, setNatural] = useState(null);
  const { start, stop, videoRef } = cam;

  // ---------------------------------------------------------------- engine
  useEffect(() => {
    if (!webgl2Available()) return undefined;
    let mirror = null;
    let alive = true;
    // on the next tick: a StrictMode remount would otherwise get a canvas whose graphics context was just released
    const timer = setTimeout(() => {
      try {
        mirror = new HairMirror(canvasRef.current, {
          onStatus: (s) => alive && setStatus(s),
          onHair: (lab) => alive && setNatural((old) => (old && Math.hypot(old[0] - lab[0], old[1] - lab[1], old[2] - lab[2]) < 3 ? old : lab)),
        });
      } catch (e) {
        console.warn('[hair mirror]', e);
        setEngine('error');
        return;
      }
      mirrorRef.current = mirror;
      mirror
        .init()
        .then(() => alive && setEngine('ready'))
        .catch((e) => {
          console.warn('[hair mirror]', e);
          if (alive) setEngine('error');
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
      mirror?.dispose();
      mirrorRef.current = null;
    };
  }, []);

  useEffect(() => {
    start('user');
    return stop;
    // the camera opens once, with the screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (engine === 'ready' && cam.state === 'live') mirrorRef.current?.start(videoRef.current);
  }, [engine, cam.state, cam.facing, videoRef]);

  const params = useMemo(
    () => liveDrawParams({ look: { shadeId, technique, techniqueParams: technique === look.technique ? look.techniqueParams : null, shade2Id: look.shade2Id, finish: look.finish }, catalog, natural, swatchesById }),
    [shadeId, technique, look.technique, look.techniqueParams, look.shade2Id, look.finish, catalog, natural, swatchesById],
  );
  useEffect(() => {
    mirrorRef.current?.setParams(params);
  }, [params, engine]);
  useEffect(() => {
    mirrorRef.current?.setBefore(before);
  }, [before]);
  useEffect(() => {
    const style = hairstyles.find((s) => s.id === wear) || null;
    mirrorRef.current?.setStyle(style).catch((e) => {
      console.warn('[hair mirror] hairstyle', e);
      snack.show({ message: t('error.generic'), tone: 'risk' });
      setWear(null);
    });
  }, [wear, engine, snack, t]);

  // ---------------------------------------------------------------- actions
  const save = useCallback(async () => {
    const c = mirrorRef.current?.still(cam.mirrored);
    const blob = c && (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'care-and-us-look.jpg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    snack.show({ message: t('live.saved') });
  }, [cam.mirrored, snack, t]);

  const use = () => {
    const style = hairstyles.find((s) => s.id === wear);
    onUse({ shadeId, technique, wear, cutIds: style?.cuts || [] });
  };
  const hold = (on) => () => setBefore(on);
  const shade = catalog.shades.find((s) => s.id === shadeId);
  const style = hairstyles.find((s) => s.id === wear);
  const blocked = cam.state === 'denied' || cam.state === 'error' || cam.state === 'unsupported';
  const waiting = !blocked && engine !== 'error' && (engine === 'loading' || cam.state !== 'live');
  const hint = !waiting && ['no_face', 'no_hair', 'tie_back'].includes(status) ? t(`live.${status}`) : null;
  const techniques = TECHNIQUES.map((id) => catalog.techniques.find((x) => x.id === id)).filter(Boolean);
  const groups = [...new Set(hairstyles.map((s) => s.group))];

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-stage text-white" role="dialog" aria-modal="true" aria-label={t('live.title')} data-testid="live-hair">
      {/* never display:none: iOS then stops delivering camera frames */}
      <video ref={videoRef} className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0" playsInline muted aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${waiting || blocked ? 'opacity-0' : ''}`}
        style={cam.mirrored ? { transform: 'scaleX(-1)' } : undefined}
        aria-hidden="true"
      />

      <header className="absolute inset-x-0 top-0 z-20 flex items-center gap-2 px-3 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" className={round} onClick={onClose} aria-label={t('common.close')}><Icon name="close" /></button>
        <p className="min-w-0 flex-1 truncate text-center font-display text-[18px] drop-shadow">{t('live.title')}</p>
        <button type="button" className={round} onClick={cam.flip} aria-label={t('live.flip')} disabled={cam.state !== 'live'}><Icon name="flip" size={22} /></button>
      </header>

      {hint ? (
        <p className="pointer-events-none absolute inset-x-0 top-[76px] z-20 flex justify-center px-6" role="status">
          <span className={`flex items-center gap-2 rounded-full px-4 py-2 text-[14px] font-semibold ${glass}`}><Icon name="info" size={18} />{hint}</span>
        </p>
      ) : null}

      {waiting ? (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 px-8 text-center">
          <Spinner size={34} />
          <p className="text-[16px] font-semibold">{t('live.loading')}</p>
          <p className="flex items-center gap-1 text-[13px] text-white/60"><Icon name="lock" size={14} />{t('live.private')}</p>
        </div>
      ) : null}
      {blocked || engine === 'error' ? (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 px-8 text-center">
          <Icon name="camera" size={34} />
          <p className="max-w-sm text-[16px]">{t(engine === 'error' ? 'error.webglBody' : cam.state === 'denied' ? 'live.denied' : 'live.error')}</p>
          {engine === 'error' ? null : <button type="button" className="press min-h-btn2 rounded-control bg-cream px-6 font-semibold text-stage" onClick={() => start('user')}>{t('live.again')}</button>}
        </div>
      ) : null}

      {!waiting && !blocked && engine === 'ready' ? (
        <div className="absolute inset-x-0 bottom-0 z-20">
          <div className="mx-auto flex max-w-3xl items-end justify-between px-4 pb-3">
            <button type="button" className={`press flex h-12 items-center gap-2 rounded-full px-4 text-[14px] font-semibold ${before ? 'bg-cream text-stage' : glass}`} onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerLeave={hold(false)} onPointerCancel={hold(false)} onContextMenu={(e) => e.preventDefault()}>
              <Icon name="eye" size={20} />{t('live.before')}
            </button>
            <button type="button" className={round} onClick={save} aria-label={t('live.save')}><Icon name="download" size={22} /></button>
          </div>
          <div className="mx-auto max-w-3xl rounded-t-card bg-stage/80 px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 backdrop-blur tablet:mb-3 tablet:rounded-card">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-[15px] font-bold" aria-live="polite">
                {tab === 'style' ? (style ? name(style.name) : t('live.own_style')) : shade ? name(shade.name) : t('live.own_color')}
              </p>
              <div className="flex shrink-0 gap-1" role="tablist">
                {[['style', 'scissors'], ['color', 'drop']].map(([k, icon]) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`press flex h-12 items-center gap-2 rounded-full px-4 text-[14px] font-bold ${tab === k ? 'bg-cream text-stage' : 'bg-white/10 text-white/80'}`}>
                    <Icon name={icon} size={18} />{t(`live.tab_${k}`)}
                  </button>
                ))}
              </div>
            </div>

            {tab === 'style' ? (
              <>
                {groups.length > 1 ? (
                  <div className="mb-3 flex gap-2">
                    {groups.map((g) => <DarkChip key={g} on={group === g} onClick={() => setGroup(g)}>{t(`live.${g}`)}</DarkChip>)}
                  </div>
                ) : null}
                <StyleRail dark group={group} value={wear} onPick={setWear} />
              </>
            ) : (
              <>
                <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
                  {techniques.map((x) => <DarkChip key={x.id} on={technique === x.id} onClick={() => setTechnique(x.id)}>{name(x.name)}</DarkChip>)}
                </div>
                <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
                  <button type="button" aria-pressed={!shadeId} onClick={() => setShadeId(null)} className={`press grid h-14 min-w-[56px] shrink-0 place-items-center rounded-full border-2 bg-white/10 px-3 text-[12px] font-semibold ${shadeId ? 'border-transparent' : 'border-white'}`}>{t('live.own_color')}</button>
                  {catalog.shades.map((s) => {
                    const hex = labToHex(shadeLab(s, swatchesById));
                    return (
                      <button key={s.id} type="button" aria-pressed={shadeId === s.id} aria-label={name(s.name)} title={name(s.name)} onClick={() => setShadeId(s.id)} className={`press h-14 w-14 shrink-0 rounded-full border-2 p-[3px] ${shadeId === s.id ? 'border-white' : 'border-transparent'}`}>
                        <span className="block h-full w-full rounded-full" style={{ background: `radial-gradient(circle at 34% 28%, color-mix(in srgb, ${hex} 62%, white), ${hex} 46%, color-mix(in srgb, ${hex} 74%, black))` }} />
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {onUse ? (
              <button type="button" className="press mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-control bg-cream text-[17px] font-semibold text-stage disabled:opacity-40" onClick={use} disabled={!shadeId && !wear}>
                <Icon name="check" />{t('live.use')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
