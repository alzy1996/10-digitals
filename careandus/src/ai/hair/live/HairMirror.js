// The live hair mirror: camera frame -> hair mask -> face -> picture. React only starts, stops and sets the look.
// Same rule as the nail mirror: one video frame is copied once, and that same copy is searched, measured and
// drawn. The colour and the hair on the screen always belong to the same moment, however slow the phone is.
import { linearToLab } from '../analysis/color.js';
import { beardStays, faceZones, skinStays } from '../analysis/profile.js';
import { detectVideo, getLandmarker } from '../models/landmarker.js';
import { createRenderer } from '../render/renderer.js';
import { faceLight, hairTone, partingOf, readScene, sideLight, skinOf } from '../render/scene.js';
import { createSwing, headFrom } from '../style/fit.js';
import { loadStyle } from '../style/library.js';
import { farStrand } from './farStrand.js';
import { findHair, lastLook, loadHairNet, NET } from './hairNet.js';
import { steadyMask, steadyPoints } from './steady.js';
import { faceBox, hairBox, nextView, ontoFrame, ownHairOnly, unite } from './view.js';

const SIZES = [1280, 960, 720]; // long side of the live picture; slower phones step down
const SEE = 512; // long side of the copy the face is searched in
const GRID = 320; // long side of the hair map of the whole frame
const SLOW = 60; // ms per frame that makes a phone step down
const TINY = 96;

const sheet = (options) => {
  const c = document.createElement('canvas');
  return { c, x: c.getContext('2d', { alpha: false, ...options }) };
};
const fit = ({ c }, w, h) => {
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
};

export class HairMirror {
  /** @param {{onStatus?: (s: ''|'loading'|'no_face'|'no_hair'|'tie_back') => void, onHair?: (lab: number[]) => void}} o */
  constructor(canvas, { onStatus = () => {}, onHair = () => {} } = {}) {
    this.canvas = canvas;
    this.onStatus = onStatus;
    this.onHair = onHair;
    this.renderer = createRenderer(canvas);
    this.frame = sheet();
    this.small = sheet();
    this.tiny = sheet({ willReadFrequently: true });
    this.eyes = sheet({ willReadFrequently: true });
    this.params = { tech: 0 };
    this.style = null;
    this.before = false;
    this.run = 0;
    this.last = '';
    this.level = 0;
    this.reset();
  }

  reset() {
    this.mask = null;
    this.view = null;
    this.points = null;
    this.swing = createSwing();
    this.count = 0;
    this.noFace = 0;
    this.cost = 0;
    this.time = 0;
    this.hair = null;
    this.scene = null;
    this.lit = null;
    this.spread = null;
    this.below = null; // share of the hair that hangs lower than the mouth
    this.stamp = 0;
  }

  async init() {
    this.status('loading');
    [this.net] = await Promise.all([loadHairNet(), getLandmarker('VIDEO')]);
    this.ready = true;
    this.status('');
  }

  status(s) {
    if (s === this.last) return;
    this.last = s;
    this.onStatus(s);
  }

  /** Draw parameters of the colour (render/look.js). */
  setParams(p) {
    this.params = p || { tech: 0 };
  }

  /** @param {{id:string, keep?:boolean, short?:boolean}|null} style */
  async setStyle(style) {
    this.wanted = style?.id || null;
    if (!style) {
      this.style = null;
      this.renderer.setStyle(null);
      return;
    }
    const picture = await loadStyle(style.id);
    if (this.wanted !== style.id || this.closed) return; // another one was tapped meanwhile
    this.renderer.setStyle({ ...picture, keep: Boolean(style.keep) });
    this.style = style;
  }

  setBefore(on) {
    this.before = on;
  }

  start(video) {
    this.stop();
    this.reset();
    const run = (this.run += 1);
    let seen = -1;
    const loop = async () => {
      if (run !== this.run) return;
      if (this.ready && video.readyState >= 2 && video.videoWidth && video.currentTime !== seen) {
        seen = video.currentTime;
        try {
          await this.step(video, video.videoWidth, video.videoHeight, performance.now());
        } catch (e) {
          console.warn('[hair mirror] frame skipped', e);
        }
      }
      if (run === this.run) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.run += 1;
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.closed = true;
    this.stop();
    this.renderer.dispose();
  }

  /** One picture of the live stream. Everything below works on the same copy of it. */
  async step(source, sw, sh, now) {
    const began = performance.now();
    const k = Math.min(1, SIZES[this.level] / Math.max(sw, sh));
    const W = Math.round(sw * k);
    const H = Math.round(sh * k);
    fit(this.frame, W, H);
    this.frame.x.drawImage(source, 0, 0, W, H);
    const s = Math.min(1, SEE / Math.max(W, H));
    const w = Math.round(W * s);
    const h = Math.round(H * s);
    fit(this.small, w, h);
    this.small.x.drawImage(this.frame.c, 0, 0, w, h);

    // the face finder wants a clock that only runs forward
    this.stamp = Math.max(this.stamp + 1, Math.round(now));
    const wantFace = this.style || this.params.tech > 0 || this.count % 12 === 0; // foils and front locks sit on the head
    if (wantFace) {
      const face = await detectVideo(this.small.c, this.stamp);
      if (face) {
        this.points = steadyPoints(face.landmarks.map((p) => [p.x * W, p.y * H]), this.points && this.size === W ? this.points : null);
        this.noFace = 0;
      } else {
        this.noFace += 1;
        if (this.noFace > 4) this.points = null;
      }
      this.size = W;
    }
    if (this.closed) return;
    const zones = this.findHair(W, H);
    const seconds = this.time ? (now - this.time) / 1000 : 0.033;
    this.time = now;

    const r = this.renderer;
    r.setSource(this.frame.c, W, H);
    if (this.mask) r.setMask(this.mask.conf, this.mask.width, this.mask.height, zones);
    if (this.count % 8 === 0) this.look(W, H);
    if (this.points) {
      const head = headFrom(this.points);
      r.setFace(this.points, { head, swing: this.style ? this.swing(head, seconds) : 0 });
    } else r.setFace(null);
    r.setScene({ parting: partingOf(this.points) });
    r.draw(this.before ? { tech: 0, style: false, light: this.params.light } : { ...this.params, natural: this.hair, cropped: this.below !== null && this.below < 0.03, hijab: false, showMask: 0 });
    this.report();
    this.count += 1;

    // a slow phone gets a smaller picture, never a late one
    this.cost += (performance.now() - began - this.cost) * 0.08;
    if (this.count > 40 && this.cost > SLOW && this.level < SIZES.length - 1) {
      this.level += 1;
      this.count = 0;
      this.cost = 0;
    }
  }

  /** Looks closely at the place where the hair is, and keeps the new colour off the ears, the brows and the lashes. */
  findHair(W, H) {
    // the first look is at the whole frame: the face alone does not tell how long the hair is
    this.view = nextView(this.mask && unite(hairBox(this.mask, W, H), this.points && faceBox(this.points)), this.view, W, H);
    const seen = findHair(this.net, this.frame.c, this.view);
    if (!seen) return null;
    if (this.points) farStrand(seen, lastLook, this.view, this.points);
    const k = GRID / Math.max(W, H);
    const grid = { w: Math.round(W * k), h: Math.round(H * k) };
    const conf = ontoFrame(seen.hair, NET, this.view, W, H, grid);
    const pts = this.points?.map((p) => [p[0] * k, p[1] * k]);
    if (pts) beardStays(ownHairOnly(conf, pts, grid.w, grid.h), pts, grid.w, grid.h);
    const zones = pts && faceZones(ontoFrame(seen.face, NET, this.view, W, H, grid), pts, grid.w, grid.h, conf);
    if (zones) skinStays(conf, zones);
    this.mask = { width: grid.w, height: grid.h, conf: steadyMask(conf, this.mask?.conf) };
    return zones;
  }

  /** Reads the light of the room, the own hair and the skin from tiny copies of the frame. */
  look(W, H) {
    const ease = (old, now, k) => (old ? old.map((v, i) => v + (now[i] - v) * k) : now);
    const w = TINY;
    const h = Math.max(8, Math.round((TINY * H) / W));
    fit(this.tiny, w, h);
    this.tiny.x.drawImage(this.small.c, 0, 0, w, h);
    const { data } = this.tiny.x.getImageData(0, 0, w, h);
    const face = this.face(W, H);
    if (face?.light) this.lit = { cast: ease(this.lit?.cast, face.light.cast, 0.3), level: ease(this.lit && [this.lit.level], [face.light.level], 0.3)[0] };
    this.scene = ease(this.scene, readScene(data, w, h, this.lit), 0.3);
    if (face) this.side = ease(this.side && [this.side], [face.side], 0.3)[0];

    const m = this.mask;
    const at = (x, y) => m.conf[Math.min(m.height - 1, Math.floor(((y + 0.5) / h) * m.height)) * m.width + Math.min(m.width - 1, Math.floor(((x + 0.5) / w) * m.width))];
    const tone = m && hairTone(data, w, h, at);
    this.share = tone?.share || 0;
    if (tone) {
      this.hair = ease(this.hair, linearToLab(tone.color), 0.2);
      this.spread = ease(this.spread && [this.spread], [tone.spread], 0.2)[0];
      this.onHair(this.hair);
    }
    this.low = 0;
    if (tone && this.points) {
      const chin = Math.round((this.points[152][1] / H + 0.12) * h);
      for (let y = Math.max(0, chin); y < h; y += 1) for (let x = 0; x < w; x += 1) if (at(x, y) > 0.9) this.low += 1 / (w * h);
      // which part of the hair hangs lower than the mouth: next to nothing with a short cut
      let hangs = 0;
      for (let y = Math.max(0, Math.round((this.points[13][1] / H) * h)); y < h; y += 1) for (let x = 0; x < w; x += 1) if (at(x, y) > 0.6) hangs += 1 / (w * h);
      [this.below] = ease(this.below === null ? null : [this.below], [hangs / Math.max(tone.share, 1e-3)], 0.3);
    }
    this.renderer.setScene({ light: this.scene, side: this.side, skinColor: face?.skin, spread: this.spread, parting: partingOf(this.points) });
  }

  /** The face in full sharpness: the skin and the white of the eyes show the light of the room. */
  face(W, H) {
    const p = this.points;
    if (!p) return null;
    const x0 = Math.max(0, Math.floor(Math.min(p[234][0], p[454][0])));
    const x1 = Math.min(W, Math.ceil(Math.max(p[234][0], p[454][0])));
    const y0 = Math.max(0, Math.floor(Math.min(p[10][1], p[33][1], p[263][1])));
    const y1 = Math.min(H, Math.ceil(Math.max(p[205][1], p[425][1]) + (x1 - x0) * 0.05));
    if (x1 - x0 < 60 || y1 - y0 < 30) return null;
    const s = Math.min(1, 320 / (x1 - x0));
    const w = Math.round((x1 - x0) * s);
    const h = Math.round((y1 - y0) * s);
    fit(this.eyes, w, h);
    this.eyes.x.drawImage(this.frame.c, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
    const { data } = this.eyes.x.getImageData(0, 0, w, h);
    const pts = p.map((q) => [(q[0] - x0) * s, (q[1] - y0) * s]);
    return { light: faceLight(data, w, h, pts), side: sideLight(data, w, h, pts), skin: skinOf(data, w, h, pts) };
  }

  report() {
    if (this.style && !this.points) this.status(this.noFace > 12 ? 'no_face' : this.last);
    else if (this.style?.short && this.low > 0.035) this.status('tie_back');
    else if (!this.style && this.params.tech > 0 && this.count > 20 && this.share < 0.004) this.status('no_hair');
    else this.status('');
  }

  /** A still of what the mirror shows, turned the way people see themselves. Stays in memory. */
  still(mirrored = true) {
    const out = sheet();
    fit(out, this.canvas.width, this.canvas.height);
    if (mirrored) {
      out.x.translate(out.c.width, 0);
      out.x.scale(-1, 1);
    }
    out.x.drawImage(this.canvas, 0, 0);
    return out.c;
  }
}
