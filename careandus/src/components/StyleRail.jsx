// Row of hairstyle pictures. "None" gives the own hair back. The pictures show people who do not exist.
import { useT } from '../lib/i18n/useT.js';
import { publicUrl } from '../lib/url.js';
import hairstyles from '../data/hairstyles.json';

/** @param {{value: string|null, onPick: (id: string|null) => void, dark?: boolean, group?: string}} p */
export default function StyleRail({ value, onPick, dark = false, group }) {
  const { t, name } = useT();
  const ring = (on) => (on ? (dark ? 'border-white' : 'border-plum') : 'border-transparent');
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onPick(null)}
        className={`press grid h-[104px] w-[78px] shrink-0 place-items-center rounded-control border-2 px-1 text-center text-[12px] font-semibold ${ring(!value)} ${dark ? 'bg-white/10 text-white' : 'bg-surface2 text-ink'}`}
      >
        {t('live.own_style')}
      </button>
      {hairstyles
        .filter((s) => !group || s.group === group)
        .map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={value === s.id}
            aria-label={name(s.name)}
            onClick={() => onPick(s.id)}
            className={`press relative h-[104px] w-[78px] shrink-0 overflow-hidden rounded-control border-2 ${ring(value === s.id)}`}
          >
            <img src={publicUrl(`hair/${s.id}-pick.webp`)} alt="" loading="lazy" className="h-full w-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-1 pb-1 pt-4 text-[11px] font-semibold text-white">{name(s.name)}</span>
          </button>
        ))}
    </div>
  );
}
