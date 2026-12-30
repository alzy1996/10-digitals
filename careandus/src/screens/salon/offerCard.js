// The picture of an offer, drawn on the phone in the look of the website: 1080 x 1350, both languages on one card.
// It goes to WhatsApp, Instagram, Snapchat, TikTok or any other app through the phone's own share window.
import { publicUrl } from '../../lib/url.js';

const W = 1080;
const H = 1350;
const load = (src) => new Promise((ok) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => ok(null);
  img.src = src;
});

/** Words into lines that fit; the font of ctx is set already. */
export function wrap(ctx, text, max, lines = 3) {
  const out = [];
  let line = '';
  for (const word of String(text || '').trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  if (out.length > lines) out.splice(lines - 1, out.length, `${out[lines - 1]} …`);
  return out;
}

function block(ctx, text, { font, size, min, max, lines, x, y, lead, align, dir }) {
  let s = size;
  let rows = [];
  ctx.direction = dir;
  ctx.textAlign = align;
  for (; s >= min; s -= 4) {
    ctx.font = font.replace('$', String(s));
    rows = wrap(ctx, text, max, 99);
    if (rows.length <= lines && rows.every((r) => ctx.measureText(r).width <= max)) break;
  }
  rows = rows.slice(0, lines);
  rows.forEach((r, i) => ctx.fillText(r, x, y + i * s * lead));
  return y + rows.length * s * lead;
}

/** offer: { title, titleAr, text, textAr, discountPct, from, to }. until: { en, ar } written out. */
export async function offerCard(offer, { salonEn, salonAr, until, phone }) {
  const EN = '600 $px "League Spartan", "Readex Pro", sans-serif';
  const AR = '600 $px "Readex Pro", sans-serif';
  await Promise.all([document.fonts?.load(EN.replace('$', '80')), document.fonts?.load(AR.replace('$', '80'), 'عرض')].map((p) => p?.catch(() => null)));
  const [hand, leaves] = await Promise.all([load(publicUrl('site/hand-done.webp')), load(publicUrl('site/leaves.webp'))]);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#e6cfc6');
  bg.addColorStop(0.52, '#dcc1b8');
  bg.addColorStop(1, '#cfaea3');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  if (leaves) {
    ctx.globalAlpha = 0.16;
    const s = Math.max(W / leaves.width, H / leaves.height) * 1.1;
    ctx.drawImage(leaves, (W - leaves.width * s) / 2, (H - leaves.height * s) / 2, leaves.width * s, leaves.height * s);
    ctx.globalAlpha = 1;
  }
  if (hand && (!offer.section || offer.section === 'nails')) {
    const s = 620 / hand.width;
    ctx.drawImage(hand, W - 610, H - hand.height * s - 20, hand.width * s, hand.height * s);
  }
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#7b5636';
  block(ctx, salonEn, { font: EN, size: 40, min: 28, max: 440, lines: 1, x: 72, y: 74, lead: 1.2, align: 'left', dir: 'ltr' });
  block(ctx, salonAr, { font: AR, size: 38, min: 28, max: 440, lines: 1, x: W - 72, y: 70, lead: 1.2, align: 'right', dir: 'rtl' });
  ctx.fillStyle = '#141312';
  let y = 170;
  if (offer.discountPct) {
    ctx.font = '700 260px "League Spartan", sans-serif';
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(`${offer.discountPct}%`, 60, y);
    y += 270;
  }
  if (offer.titleAr) y = block(ctx, offer.titleAr, { font: AR, size: 84, min: 48, max: W - 144, lines: 2, x: W - 72, y, lead: 1.34, align: 'right', dir: 'rtl' }) + 14;
  if (offer.title) y = block(ctx, offer.title, { font: EN, size: 80, min: 44, max: W - 144, lines: 2, x: 72, y, lead: 1.08, align: 'left', dir: 'ltr' }) + 26;
  ctx.fillStyle = '#5b4139';
  if (offer.textAr) y = block(ctx, offer.textAr, { font: AR.replace('600', '400'), size: 38, min: 28, max: W - 144, lines: 3, x: W - 72, y, lead: 1.5, align: 'right', dir: 'rtl' }) + 12;
  if (offer.text) block(ctx, offer.text, { font: EN.replace('600', '400'), size: 38, min: 28, max: W - 144, lines: 3, x: 72, y, lead: 1.3, align: 'left', dir: 'ltr' });
  // until when, and how to book, on a card at the bottom
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.roundRect(56, H - 232, phone ? 520 : 460, 176, 28);
  ctx.fill();
  ctx.fillStyle = '#141312';
  block(ctx, until.ar, { font: AR, size: 34, min: 24, max: 400, lines: 1, x: phone ? 540 : 480, y: H - 206, lead: 1.4, align: 'right', dir: 'rtl' });
  block(ctx, until.en, { font: EN, size: 32, min: 24, max: 400, lines: 1, x: 88, y: H - 152, lead: 1.2, align: 'left', dir: 'ltr' });
  if (phone) {
    ctx.fillStyle = '#7b5636';
    block(ctx, `WhatsApp ${phone}`, { font: EN, size: 30, min: 22, max: 440, lines: 1, x: 88, y: H - 106, lead: 1.2, align: 'left', dir: 'ltr' });
  }
  return new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
}
