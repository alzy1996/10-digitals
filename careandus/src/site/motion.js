// One animation loop for the whole website. Layers follow a slightly smoothed scroll position, so they
// glide; the page itself scrolls natively (no scroll hijacking: keyboard, search and screen readers work).
import { useEffect, useRef } from 'react';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const scenes = new Set();
const pointer = { x: 0, y: 0 };
const aim = { x: 0, y: 0 };
let raf = 0;
let y = 0;
let last = 0;
let watcher = null;

function measure(s) {
  const el = s.ref.current;
  if (!el) return;
  // offset* values ignore the transforms the scenes set themselves
  let top = 0;
  for (let n = el; n; n = n.offsetParent) top += n.offsetTop;
  s.top = top;
  s.height = el.offsetHeight;
}

function frame(now) {
  raf = 0;
  const dt = Math.min(64, now - last || 16);
  last = now;
  const still = calm();
  const k = still ? 1 : 1 - Math.exp(-dt / 85);
  const target = window.scrollY;
  const before = y;
  y = Math.abs(target - y) < 0.25 ? target : y + (target - y) * k;
  for (const a of ['x', 'y']) pointer[a] = still ? 0 : pointer[a] + (aim[a] - pointer[a]) * (1 - Math.exp(-dt / 180));
  const vh = window.innerHeight;
  let again = y !== target || (!still && Math.abs(aim.x - pointer.x) + Math.abs(aim.y - pointer.y) > 0.002);
  for (const s of scenes) {
    if (!s.ref.current) continue; // the page is being left
    const near = s.top - y < vh * 1.25 && s.top + s.height - y > -vh * 0.25;
    if (!near && !s.near) continue;
    s.near = near;
    if (s.fn({ y, vh, vw: window.innerWidth, top: s.top - y, height: s.height, near, speed: (y - before) / dt, pointer, now, dt }) && near) again = true;
  }
  if (again) wake();
}

/** Ask for one more frame (scroll, pointer, a running animation). */
export function wake() {
  if (!raf) {
    if (performance.now() - last > 100) last = performance.now() - 16;
    raf = requestAnimationFrame(frame);
  }
}

function remeasure() {
  for (const s of scenes) measure(s);
  wake();
}

function onPointer(e) {
  if (e.pointerType === 'touch') return;
  aim.x = (e.clientX / window.innerWidth) * 2 - 1;
  aim.y = (e.clientY / window.innerHeight) * 2 - 1;
  wake();
}

function start() {
  y = window.scrollY;
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('resize', remeasure);
  watcher = new ResizeObserver(remeasure);
  watcher.observe(document.body);
}

function stop() {
  window.removeEventListener('scroll', wake);
  window.removeEventListener('pointermove', onPointer);
  window.removeEventListener('resize', remeasure);
  watcher?.disconnect();
  cancelAnimationFrame(raf);
  raf = 0;
}

/**
 * Runs `fn` on every frame in which the page moved while the element is on (or near) the screen.
 * fn({ top, height, vh, vw, y, speed, pointer, now, dt }) -> return true to keep the loop running.
 */
export function useScene(ref, fn) {
  const live = useRef(fn);
  useEffect(() => {
    live.current = fn;
  });
  useEffect(() => {
    const s = { ref, fn: (f) => live.current(f), top: 0, height: 0, near: true };
    if (!scenes.size) start();
    scenes.add(s);
    measure(s);
    wake();
    return () => {
      scenes.delete(s);
      if (!scenes.size) stop();
    };
  }, [ref]);
}

/** 0 while the element's top is below `from` (share of the screen height), 1 once it is above `to`. */
export const passed = (f, from, to) => clamp((f.vh * from - f.top) / (f.vh * (from - to)));

/** Repeatable "random" number for letter i (same letters appear in the same order each time). */
export const chance = (i) => {
  const v = Math.sin((i + 1) * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
