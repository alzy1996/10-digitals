import { useRef } from 'react';
import { LOOK_CODE_ALPHABET } from '../services/schema.js';

/** Large boxes for a code: six for a Look Code, eight for a booking. Typing is filtered to the code alphabet (no 0, O, 1, I). */
export default function CodeBoxes({ value, onChange, onComplete, label, length = 6, autoFocus = true }) {
  const ref = useRef(null);
  const chars = value.padEnd(length, ' ').slice(0, length).split('');
  const handle = (raw) => {
    const clean = raw
      .toUpperCase()
      .split('')
      .filter((c) => LOOK_CODE_ALPHABET.includes(c))
      .join('')
      .slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  };
  return (
    <div className="relative" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        value={value}
        onChange={(e) => handle(e.target.value)}
        aria-label={label}
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="one-time-code"
        autoCorrect="off"
        spellCheck={false}
        className="absolute inset-0 opacity-0"
        maxLength={12}
        autoFocus={autoFocus}
      />
      <div className={`flex justify-center ${length > 6 ? 'gap-1' : 'gap-2'}`} dir="ltr">
        {chars.map((c, i) => (
          <span
            key={i}
            className={`num grid h-16 place-items-center rounded-control border text-[28px] font-semibold tablet:h-20 ${length > 6 ? 'w-9 !text-[22px] tablet:w-14 tablet:!text-[28px]' : 'w-12 tablet:w-16'} ${
              i === value.length ? 'border-plum' : 'border-line'
            } bg-surface`}
          >
            {c.trim()}
          </span>
        ))}
      </div>
    </div>
  );
}
