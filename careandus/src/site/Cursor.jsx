import { useEffect, useRef } from 'react';
import { calm } from './motion.js';

/** Mouse only: a small ring with a dot that follows the pointer and stretches into a capsule while the page scrolls. */
export default function Cursor() {
  const ring = useRef(null);
  useEffect(() => {
    if (calm() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined;
    const el = ring.current;
    let x = -100;
    let y = -100;
    let tx = x;
    let ty = y;
    let pull = 0;
    let lastY = window.scrollY;
    let raf = 0;
    const step = () => {
      raf = 0;
      x += (tx - x) * 0.2;
      y += (ty - y) * 0.2;
      pull *= 0.88;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      el.style.setProperty('--pull', pull.toFixed(3));
      if (Math.abs(tx - x) + Math.abs(ty - y) > 0.2 || pull > 0.01) raf = requestAnimationFrame(step);
    };
    const go = () => (raf = raf || requestAnimationFrame(step));
    const move = (e) => {
      if (e.pointerType === 'touch') return;
      if (tx < 0) [x, y] = [e.clientX, e.clientY];
      [tx, ty] = [e.clientX, e.clientY];
      el.classList.add('is-on');
      el.classList.toggle('is-link', Boolean(e.target.closest?.('a,button,input,select')));
      go();
    };
    const scroll = () => {
      pull = Math.min(1, pull + Math.abs(window.scrollY - lastY) / 260);
      lastY = window.scrollY;
      go();
    };
    const leave = () => el.classList.remove('is-on');
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('scroll', scroll, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('scroll', scroll);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);
  return <div ref={ring} className="cu-cursor" aria-hidden><i /></div>;
}
