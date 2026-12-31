import { useT } from '../lib/i18n/useT.js';
import { Tag } from './Chip.jsx';

/** `under` = the picture before `src`: the new one is drawn over it from the top. */
export default function LookCard({ src, under, title, subtitle, reasons = [], score, onClick, selected, badge }) {
  const { name } = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className={`press card group block w-full overflow-hidden text-start ${selected ? 'outline outline-2 outline-plum' : ''}`}
    >
      <div className="relative aspect-[4/5] w-full bg-surface2">
        {under ? <img src={under} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} /> : null}
        {src ? <img key={src} src={src} alt="" className={`relative h-full w-full object-cover ${under ? 'draw-down' : ''}`} draggable={false} /> : null}
        {score !== undefined ? (
          <span className="num absolute bottom-3 rounded-full bg-plum px-3 py-1 text-xs font-semibold text-onplum ltr:right-3 rtl:left-3">{Math.round(score)}</span>
        ) : null}
      </div>
      <div className="p-4">
        {badge ? <div className="mb-1 text-[13px] font-semibold text-warn">{badge}</div> : null}
        <div className="font-display text-lg leading-tight">{typeof title === 'string' ? title : name(title)}</div>
        {subtitle ? <div className="mt-0.5 text-sm text-ink2">{subtitle}</div> : null}
        {reasons.length ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {reasons.slice(0, 3).map((r) => (
              <Tag key={r.key}>{name(r.text)}</Tag>
            ))}
          </div>
        ) : null}
      </div>
    </button>
  );
}
