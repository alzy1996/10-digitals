import { forwardRef } from 'react';
import { chance } from './motion.js';

/**
 * A heading whose letters grow in one by one, in random order, as --p goes from 0 to 1.
 * Arabic letters are joined, so there whole words grow instead of single letters.
 */
const Letters = forwardRef(function Letters({ lines, as: Tag = 'h2', className = '', joined = false }, ref) {
  let n = 0;
  return (
    <Tag ref={ref} className={`cu-letters ${className}`} aria-label={lines.join(' ')}>
      {lines.map((line, l) => (
        <span key={l} className="cu-line" aria-hidden>
          {line.split(' ').map((word, w, all) => (
            <span key={w}>
              <span className="cu-word-box">
                {(joined ? [word] : [...word]).map((ch, i) => (
                  <span key={i} className="cu-ch" style={{ '--d': (chance(n++) * 0.62).toFixed(3) }}>
                    {ch}
                  </span>
                ))}
              </span>
              {w < all.length - 1 ? ' ' : null}
            </span>
          ))}
        </span>
      ))}
    </Tag>
  );
});
export default Letters;
