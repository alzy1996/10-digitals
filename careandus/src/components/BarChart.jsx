// Small horizontal bar chart drawn on a canvas (prints well and rasterizes in html2canvas).
import { useEffect, useRef, useState } from 'react';

/** `width` is the maximum; on phones the chart shrinks to its container. */
export default function BarChart({ rows, width: maxWidth = 520, rowH = 30, color = '#5B2A4D', label }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(maxWidth);
  useEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.min(maxWidth, Math.floor(e.contentRect.width)))));
    ro.observe(parent);
    return () => ro.disconnect();
  }, [maxWidth]);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = 2;
    const font = '13px "IBM Plex Sans Arabic", system-ui, sans-serif';
    const ctx = c.getContext('2d');
    ctx.font = font;
    // names that do not fit next to the bars get their own line above them
    const beside = Math.min(220, width * 0.45);
    const above = rows.some((r) => ctx.measureText(r.label).width > beside - 10);
    const labelW = above ? 0 : beside;
    const nameH = above ? 20 : 0;
    const step = rowH + nameH;
    const h = Math.max(1, rows.length) * step + 8;
    c.width = width * dpr;
    c.height = h * dpr;
    c.style.width = `${width}px`;
    c.style.height = `${h}px`;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, h);
    const max = Math.max(1, ...rows.map((r) => r.value));
    ctx.font = font;
    ctx.textBaseline = 'middle';
    const rtl = document.documentElement.dir === 'rtl';
    ctx.textAlign = rtl ? 'right' : 'left';
    rows.forEach((r, i) => {
      const y = i * step + 4;
      const bar = y + nameH;
      const barW = ((width - labelW - 40) * r.value) / max;
      ctx.fillStyle = '#6B6166';
      let text = r.label;
      while (text.length > 4 && ctx.measureText(text).width > (above ? width : labelW - 10)) text = `${text.slice(0, -2).trimEnd()}…`;
      ctx.fillText(text, rtl ? width : 0, above ? y + nameH / 2 + 2 : bar + rowH / 2 - 2);
      ctx.fillStyle = color;
      const x = rtl ? width - labelW - barW : labelW;
      ctx.fillRect(x, bar + 6, barW, rowH - 16);
      ctx.fillStyle = '#1D1A1C';
      ctx.fillText(String(r.value), rtl ? x - 6 : x + barW + 6, bar + rowH / 2 - 2);
    });
  }, [rows, width, rowH, color]);
  return <canvas ref={ref} role="img" aria-label={label} className="block max-w-full" />;
}
