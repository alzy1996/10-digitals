// WebGL2 hair renderer: strand-level mask, pigment colour, techniques, light, regrowth, hijab zone and the
// hairstyle layer. The same passes run on a photo and on every camera frame.
import { hexToLab, labToLinear } from '../analysis/color.js';
import { behindCheek, faceReach, headFrom, wearStyle } from '../style/fit.js';
import { anchorOf, FLOW, FLOW_SIZE, noiseSheet, SHEET, WALK } from './flow.js';
import { MATTE, SPLIT, VERT } from './glsl.js';
import { PAINT } from './paint.js';
import { forThisHair } from './techniques.js';
import { CLEAR, WEAR, WEAR_VERT } from './wear.js';
import { tipsBelow } from './zones.js';

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`shader: ${log}`);
  }
  return sh;
}

let webgl2Cached = null;
/** One-time WebGL2 check; the probe context is released at once (browsers cap live contexts). */
export function webgl2Available() {
  if (webgl2Cached !== null) return webgl2Cached;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    webgl2Cached = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webgl2Cached = false;
  }
  return webgl2Cached;
}

const IDENTITY3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const EMPTY = new Uint8Array([0, 0, 0, 0]);
const NO_STREAKS = new Uint8Array([128, 128, 128, 128]);
const DEFAULT_LAB = hexToLab('#5A3D2B');
const SPREAD = 0.85; // light-dark range of hair in soft light, in stops
// Pictures that are averaged through their mip levels are powers of two: shrinking an odd size skips its middle column on
// some phones, and that is where the person stands (the average hair colour came out black, every shade nearly white).
const MEAN = 512;
const COVER = 256;
const UNITS = { uSrc: 0, uAux1: 1, uAux2: 2, uAux3: 3, uAux4: 4, uHair: 5, uRest: 6, uMatte: 7, uStage: 8, uPlate: 9, uCover: 10, uStyle: 11, uFlow: 12, uNoise: 13, uWalk: 14 };

const dye = (lab) => labToLinear(lab).map((c) => Math.max(0, Math.min(1, c)));

/**
 * @param {HTMLCanvasElement} canvas
 */
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
  if (!gl || gl.isContextLost()) throw new Error('webgl2-unavailable');

  const programs = {};
  function program(name, vert, frag) {
    if (programs[name]) return programs[name];
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vert));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, frag));
    [['aPos', 0], ['aPx', 0], ['aTex', 1], ['aPlace', 2]].forEach(([a, i]) => gl.bindAttribLocation(prog, i, a));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(prog)}`);
    const u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i += 1) {
      const info = gl.getActiveUniform(prog, i);
      u[info.name] = gl.getUniformLocation(prog, info.name);
    }
    gl.useProgram(prog);
    for (const [k, unit] of Object.entries(UNITS)) if (u[k]) gl.uniform1i(u[k], unit);
    programs[name] = { prog, u };
    return programs[name];
  }

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const textures = {};
  function bind(name) {
    gl.activeTexture(gl.TEXTURE0 + UNITS[name]);
    if (!textures[name]) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, name === 'uAux3' ? NO_STREAKS : EMPTY);
      textures[name] = t;
    } else gl.bindTexture(gl.TEXTURE_2D, textures[name]);
    return textures[name];
  }
  Object.keys(UNITS).forEach(bind);

  // render targets; half floats where the phone can draw into them, so faint weights keep their colour
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  let precise = null;
  function preciseTargets() {
    if (precise !== null) return precise;
    const t = gl.createTexture();
    const f = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    precise = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (gl.getError() !== gl.NO_ERROR) precise = false;
    gl.deleteFramebuffer(f);
    gl.deleteTexture(t);
    return precise;
  }
  const targets = {};
  function target(name, w, h, mips, fine = mips) {
    const known = targets[name];
    if (known && known.w === w && known.h === h) return known;
    const half = fine && name !== 'uCover' && preciseTargets();
    bind(name);
    if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (mips) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    targets[name] = { w, h, fbo: known?.fbo || gl.createFramebuffer() };
    return targets[name];
  }
  function drawInto(fbo, names, w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    names.forEach((n, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, textures[n], 0));
    gl.drawBuffers(names.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.viewport(0, 0, w, h);
  }
  // A texture may not be read while it is drawn into: park its unit on a 1x1 texture first.
  const blank = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, blank);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, EMPTY);
  function park(names) {
    for (const n of names) {
      gl.activeTexture(gl.TEXTURE0 + UNITS[n]);
      gl.bindTexture(gl.TEXTURE_2D, blank);
    }
  }
  /** rows: 1 = into a texture, -1 = onto the screen */
  function fullscreen(u, rows) {
    gl.uniform1f(u.uRows, rows);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  let size = { w: 1, h: 1 };
  let auxSize = { w: 1, h: 1 };
  let dirty = true;
  let span = [0, 0];
  let hairTall = 0.6;
  let tips = 0;
  let style = null;
  let face = null;
  let hasPlate = false;
  let scene = [1, 1, 1];
  let side = 0;
  let skin = [0.45, 0.28, 0.2];
  let spread = SPREAD;
  let top = [0, 0, 0, 0];
  let fray = [0, 0];
  let curls = 0;
  let flowing = 0; // frames whose strand direction is known

  function setSource(source, w, h) {
    bind('uSrc');
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (source instanceof Uint8Array || source instanceof Uint8ClampedArray) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(source.buffer, source.byteOffset, source.byteLength));
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    size = { w, h };
    dirty = true;
    hasPlate = false;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function setAux(name, data, w, h) {
    bind(name);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (name === 'uAux1') {
      auxSize = { w, h };
      dirty = true;
    }
  }

  function setAuxAll(aux) {
    span = [0, 0];
    tips = 0;
    flowing = 0;
    hairTall = aux.hairTall || 0.6;
    setAux('uAux1', aux.aux1, aux.width, aux.height);
    if (aux.aux2) setAux('uAux2', aux.aux2, aux.width, aux.height);
    if (aux.aux3) setAux('uAux3', aux.aux3, aux.width, aux.height);
    if (aux.aux4) setAux('uAux4', aux.aux4, aux.width, aux.height);
    fray = aux.fray || [0, 0];
    curls = aux.curl || 0;
    setScene({ light: aux.light || [1, 1, 1], side: aux.side || 0, skinColor: aux.skinColor, spread: aux.hairSpread || SPREAD, parting: aux.parting });
  }

  let bytes = null;
  let faceBytes = null;
  /**
   * Live mode: the hair confidence of this frame (0..1 per pixel, any size).
   * @param {ReturnType<import('../analysis/profile.js').faceZones>} [zones] what stays undyed on the face, same size
   */
  function setMask(conf, w, h, zones) {
    if (!bytes || bytes.length !== w * h * 4) {
      bytes = new Uint8Array(w * h * 4).fill(153);
      faceBytes = new Uint8Array(w * h * 4);
    }
    let first = h;
    let last = 0;
    for (let y = 0; y < h; y += 1) {
      let row = 0;
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const v = conf[i];
        bytes[i * 4] = v * 255;
        faceBytes[i * 4] = zones ? Math.max(zones.ear[i], zones.line[i]) * 255 : 0;
        faceBytes[i * 4 + 1] = zones ? zones.skin[i] * 255 : 0;
        if (v > 0.5) row += 1;
      }
      if (row > 2) {
        if (y < first) first = y;
        last = y;
      }
    }
    const next = last > first ? [first / h, (last + 1) / h] : [0.1, 0.9];
    span = span[1] > span[0] ? [span[0] + (next[0] - span[0]) * 0.4, span[1] + (next[1] - span[1]) * 0.4] : next;
    hairTall = span[1] - span[0];
    const deep = tipsBelow(conf, w, h, top, size.w, size.h);
    tips = tips && deep ? tips + (deep - tips) * 0.4 : deep || tips;
    setAux('uAux1', bytes, w, h);
    setAux('uAux2', faceBytes, w, h);
  }

  /** @param {{id:string, image:TexImageSource, mesh:object, keep?:boolean, range:number}|null} next */
  function setStyle(next) {
    if (style?.id === next?.id) return;
    if (style?.vao) {
      gl.deleteVertexArray(style.vao);
      style.buffers.forEach((b) => gl.deleteBuffer(b));
    }
    style = null;
    if (!next) return;
    bind('uStyle');
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, next.image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const make = (data, loc, n, usage) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
      return b;
    };
    const xy = new Float32Array(next.mesh.count * 2);
    const b0 = make(xy, 0, 2, gl.DYNAMIC_DRAW);
    const b1 = make(next.mesh.uv, 1, 2, gl.STATIC_DRAW);
    const b2 = make(next.mesh.place, 2, 2, gl.STATIC_DRAW);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, next.mesh.index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    style = { ...next, vao, xy, xyBuf: b0, buffers: [b0, b1, b2, ib] };
  }

  /** Where the face is in this picture (468+ landmarks in px), and how far the hair tips lag behind (cm). */
  function setFace(pts, { head = pts && headFrom(pts), swing = 0 } = {}) {
    face = pts ? { head, swing, reach: faceReach(pts), behind: behindCheek(head) } : null;
  }

  /** The same photo without the hair (from the inpainting model); only for photos. */
  function setPlate(data, w, h) {
    bind('uPlate');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    hasPlate = true;
  }

  /** Brightness/tint of the light, the side it comes from (stops per cm), the skin colour (linear RGB), the light-dark range of the own hair (stops) and the parting. */
  function setScene({ light, side: lean, skinColor, spread: s, parting }) {
    if (light) scene = light;
    if (lean !== undefined) side = lean;
    if (skinColor) skin = skinColor;
    if (s) spread = s;
    top = parting || [0, 0, 0, 0];
  }

  /** Mask passes: only when the picture or its mask changed. */
  function prepare() {
    const a = target('uHair', MEAN, MEAN, true);
    target('uRest', MEAN, MEAN, true);
    target('uMatte', size.w, size.h, false);
    const split = program('split', VERT, SPLIT);
    Object.keys(UNITS).forEach(bind);
    park(['uHair', 'uRest']);
    gl.useProgram(split.prog);
    // uncertain border: about one mask pixel for the live mask, a few photo pixels for the refined one
    const reach = auxSize.w < size.w * 0.7 ? 0.75 / auxSize.w : 2.5 / size.w;
    gl.uniform2f(split.u.uReach, reach, (reach * size.w) / size.h);
    drawInto(a.fbo, ['uHair', 'uRest'], MEAN, MEAN);
    fullscreen(split.u, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const n of ['uHair', 'uRest']) {
      bind(n);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    const matte = program('matte', VERT, MATTE);
    park(['uMatte']);
    gl.useProgram(matte.prog);
    gl.uniform3fv(matte.u.uSkin, skin);
    gl.uniform4fv(matte.u.uTop, top);
    gl.uniform3f(matte.u.uFray, fray[0] / size.w, fray[0] / size.h, fray[1]);
    gl.uniform1f(matte.u.uCurls, curls);
    drawInto(targets.uMatte.fbo, ['uMatte'], size.w, size.h);
    fullscreen(matte.u, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind('uMatte');
    dirty = false;
  }

  /** Live mode: finds out which way the hair runs in this frame and draws noise out along it. */
  function strands() {
    if (!targets.uFlow) {
      bind('uNoise');
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SHEET, SHEET, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseSheet());
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    }
    const { head, cm } = anchorOf(top, span, size);
    const flow = target('uFlow', FLOW_SIZE, FLOW_SIZE, true);
    const half = [Math.ceil(size.w / 2), Math.ceil(size.h / 2)];
    const near = target('uWalk', ...half, false, true);
    const far = target('uAux3', ...half, false);
    const f = program('flow', VERT, FLOW);
    const w = program('walk', VERT, WALK);
    Object.keys(UNITS).forEach(bind);

    park(['uFlow']);
    gl.useProgram(f.prog);
    const step = Math.max(1, 0.05 * cm);
    gl.uniform2f(f.u.uStep, step / size.w, step / size.h);
    drawInto(flow.fbo, ['uFlow'], FLOW_SIZE, FLOW_SIZE);
    // averaged over a few frames: the direction is calm, and it turns slowly anyway
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, flowing ? 0.35 : 1);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    fullscreen(f.u, 1);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind('uFlow');
    gl.generateMipmap(gl.TEXTURE_2D);
    flowing += 1;

    park(['uWalk', 'uAux3']);
    gl.useProgram(w.prog);
    gl.uniform2f(w.u.uSize, size.w, size.h);
    gl.uniform4fv(w.u.uHead, head);
    gl.uniform1f(w.u.uCm, cm);
    gl.uniform1f(w.u.uNoiseLod, Math.max(0, Math.log2((2 * SHEET) / 16 / cm)));
    gl.uniform1f(w.u.uOwnLod, Math.max(1, Math.log2((0.9 * cm * MEAN) / size.h)));
    gl.uniform1f(w.u.uLong, 0);
    drawInto(near.fbo, ['uWalk'], ...half);
    fullscreen(w.u, 1);
    bind('uWalk');
    gl.uniform1f(w.u.uLong, 1);
    drawInto(far.fbo, ['uAux3'], ...half);
    fullscreen(w.u, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind('uAux3');
  }

  function lookUniforms(u, p) {
    gl.uniform1i(u.uTech, p.tech ?? 0);
    gl.uniform1f(u.uStart, p.start ?? 0);
    gl.uniform1f(u.uDensity, p.density ?? 1);
    gl.uniform1f(u.uSoftness, p.softness ?? 0.3);
    const first = p.target || DEFAULT_LAB;
    gl.uniform3fv(u.uDye, dye(first));
    gl.uniform3fv(u.uDye2, dye(p.target2 || first));
    gl.uniform3fv(u.uDye3, dye(p.target3 || first));
    gl.uniform3fv(u.uDyeEnds, dye(p.foilEnds || first));
    gl.uniform1f(u.uKeepOwn, p.keepOwn ? 1 : 0);
    gl.uniform1f(u.uMaxCm, p.maxCm ?? 40);
    gl.uniform1f(u.uRegrowthCm, p.regrowthCm ?? 0);
    gl.uniform1f(u.uRegrowthSoft, p.regrowthSoft ?? 0.2);
    gl.uniform1f(u.uFinishSpec, p.finish?.spec ?? 1);
    gl.uniform1f(u.uFinishTight, p.finish?.tight ?? 1);
    gl.uniform3fv(u.uFinishTint, p.finish?.tint || [1, 1, 1]);
    gl.uniform1f(u.uLightSpec, p.light?.spec ?? 1);
    gl.uniform1f(u.uAmount, p.amount ?? 1);
    gl.uniform3fv(u.uScene, scene);
    lightUniforms(u, p);
  }
  function lightUniforms(u, p) {
    gl.uniformMatrix3fv(u.uLight, false, p.light?.matrix || IDENTITY3);
    gl.uniform1f(u.uContrast, p.light?.contrast ?? 1);
  }

  function paint(look, toScreen) {
    const p = forThisHair(look);
    const { prog, u } = program('paint', VERT, PAINT);
    gl.useProgram(prog);
    lookUniforms(u, p);
    gl.uniform1f(u.uVolume, Math.log2(Math.max(4, 0.09 * hairTall * MEAN)));
    gl.uniform2f(u.uSpan, span[0], span[1]);
    gl.uniform1f(u.uTips, tips || 40);
    gl.uniform1f(u.uCm, face ? face.head.pxPerCm : 0);
    if (face) gl.uniform1fv(u['uReach[0]'], face.reach);
    gl.uniform3fv(u.uSkin, skin);
    gl.uniform4fv(u.uTop, top);
    // black hair hides its range in the shadows, hard light doubles it: bring both back to what a shade card shows
    // (on cropped black hair only the skin that shines through makes a difference, that is no light)
    const seeThrough = p.cropped ? 1 - Math.max(0, Math.min(1, ((p.natural?.[0] ?? 0) - 14) / 12)) : 0;
    gl.uniform1f(u.uThin, seeThrough);
    gl.uniform1f(u.uEven, Math.max(0.6, Math.min(1.7, SPREAD / Math.max(0.2, spread))) * (1 - 0.5 * seeThrough));
    gl.uniform1f(u.uHijab, p.hijab ? 1 : 0);
    gl.uniform1f(u.uShowMask, p.showMask ?? 0);
    gl.uniform1f(u.uDisplay, toScreen ? 1 : 0);
    fullscreen(u, toScreen ? -1 : 1);
  }

  function wear(p) {
    const { mesh } = style;
    wearStyle(mesh, face.head, { out: style.xy, swing: face.swing });
    gl.bindBuffer(gl.ARRAY_BUFFER, style.xyBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, style.xy);
    const w = program('wear', WEAR_VERT, WEAR);
    const far = face.behind;
    /** light > 0: the layer behind the far cheek, moved in by the share `deep` */
    const mesher = (flip, coverOnly, light = 0, deep = 0) => {
      gl.useProgram(w.prog);
      gl.uniform2f(w.u.uSize, size.w, size.h);
      gl.uniform1f(w.u.uFlip, flip);
      gl.uniform1f(w.u.uCoverOnly, coverOnly);
      gl.uniform1f(w.u.uBehind, light);
      gl.uniform2f(w.u.uMove, light ? far.x * deep : 0, light ? far.y * deep : 0);
      gl.bindVertexArray(style.vao);
      gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0);
    };
    // where the new hair will be, small and with mip levels, for its soft shadow
    const cover = target('uCover', COVER, COVER, true);
    park(['uCover']);
    drawInto(cover.fbo, ['uCover'], COVER, COVER);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    mesher(-1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind('uCover');
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.viewport(0, 0, size.w, size.h);
    const c = program('clear', VERT, CLEAR);
    gl.useProgram(c.prog);
    const { head } = face;
    const z = -2;
    const tx = head.mx[2] * z + head.mx[3];
    const ty = head.my[2] * z + head.my[3];
    const [a, b, d, e] = head.inv;
    const toHead = [a, d, 0, b, e, 0, -(a * tx + b * ty), -(d * tx + e * ty), 1];
    gl.uniformMatrix3fv(c.u.uToHead, false, toHead);
    gl.uniform2f(c.u.uSize, size.w, size.h);
    gl.uniform1f(c.u.uHasPlate, hasPlate ? 1 : 0);
    gl.uniform1f(c.u.uKeep, style.keep ? 1 : 0);
    gl.uniform3fv(c.u.uSkin, skin);
    gl.uniform1f(c.u.uShade, head.pxPerCm * 0.7);
    lightUniforms(c.u, p);
    fullscreen(c.u, -1);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    gl.useProgram(w.prog);
    lookUniforms(w.u, p);
    gl.uniform1f(w.u.uRange, style.range);
    gl.uniform1f(w.u.uEven, style.even);
    gl.uniform2f(w.u.uSide, style.side || 0, side);
    // the own colour is an average, the picture counts from its median
    gl.uniform3fv(w.u.uOwn, dye(p.natural || DEFAULT_LAB).map((c, i) => Math.min(1, c / scene[i] / 2 ** style.mean)));
    gl.uniformMatrix3fv(w.u.uToHead, false, toHead);
    gl.uniform1f(w.u.uCm, head.pxPerCm);
    gl.uniform1fv(w.u['uReach[0]'], face.reach);
    gl.uniform1f(w.u.uHijab, p.hijab ? 1 : 0);
    if (far) {
      gl.uniform1f(w.u.uFar, far.far);
      gl.uniform3fv(w.u.uSkin, skin);
      // from the deepest layer to the one next to the hair in front, so thin sides leave no gap either
      for (const [light, deep] of [[0.3, 1], [0.4, 0.66], [0.55, 0.33]]) mesher(1, 0, light, deep);
    }
    mesher(1, 0);
    gl.disable(gl.BLEND);
  }

  /**
   * @param {object} p see techniques.js / lightSwitch.js / finishes.js; p.style = false hides the hairstyle layer
   */
  function draw(p) {
    if (dirty) prepare();
    const withStyle = Boolean(style && face && p.style !== false);
    if (span[1] > span[0] && p.tech > 0 && !(withStyle && !style.keep)) strands();
    Object.keys(UNITS).forEach(bind);
    if (!withStyle) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, size.w, size.h);
      paint(p, true);
      return;
    }
    const stage = target('uStage', size.w, size.h, false);
    park(['uStage']);
    drawInto(stage.fbo, ['uStage'], size.w, size.h);
    // own hair that goes away needs no new colour first; only the sides that stay do
    paint(style.keep ? p : { ...p, tech: 0, hijab: false }, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind('uStage');
    wear(p);
  }

  function readPixels() {
    const out = new Uint8Array(size.w * size.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, size.w, size.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    // WebGL rows are bottom-up
    const row = size.w * 4;
    const flipped = new Uint8ClampedArray(out.length);
    for (let y = 0; y < size.h; y += 1) flipped.set(out.subarray((size.h - 1 - y) * row, (size.h - y) * row), y * row);
    return { width: size.w, height: size.h, data: flipped };
  }

  function dispose() {
    setStyle(null);
    Object.values(textures).forEach((t) => gl.deleteTexture(t));
    gl.deleteTexture(blank);
    Object.values(targets).forEach((t) => gl.deleteFramebuffer(t.fbo));
    Object.values(programs).forEach((x) => gl.deleteProgram(x.prog));
    gl.deleteBuffer(quadBuf);
    gl.deleteVertexArray(quad);
    // release the context only once the canvas has really left the page (a remount reuses it)
    setTimeout(() => {
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
    }, 0);
  }

  return { gl, setSource, setAux, setAuxAll, setMask, setStyle, setFace, setPlate, setScene, draw, readPixels, dispose, get size() { return size; } };
}
