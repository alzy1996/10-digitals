// The hero layer stack, drawn in one WebGL2 canvas (transparent where the page background shows):
//   liquid behind the hand  >  hand photo  >  polish  >  liquid shadow on the skin  >  liquid in front
// The hand is a photo cut-out with a depth map, so it turns a little in 3D with the pointer and the scroll.
// The liquid is a Blender animation packed in one small video: shade | coverage | coverage in front of the hand.
// It is neutral chrome in the file and gets the colour of the chosen polish here.
const VERT = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 outc;
uniform vec2 uSize; uniform vec4 uBox, uNailBox, uFlowBox;
uniform sampler2D uHand, uInfo, uOld, uNew, uFlow;
uniform vec2 uTilt; uniform float uMirror, uBlur, uCoat, uFlowOn, uFade;
uniform vec3 uTint;

vec2 toHand(vec2 px){ vec2 h = (px - uBox.xy) / uBox.zw; if (uMirror > 0.5) h.x = 1.0 - h.x; return h; }
float inside(vec2 q){ vec2 s = step(vec2(0.0), q) * step(q, vec2(1.0)); return s.x * s.y; }
vec4 grab(sampler2D t, vec2 q, float r){
  if (r < 0.6) return textureLod(t, q, 0.0) * inside(q);
  float lod = max(0.0, log2(r) - 1.0); vec2 px = r / vec2(textureSize(t, 0)); vec4 c = vec4(0.0);
  for (int i = 0; i < 14; i++) { float a = float(i) * 2.39996, d = sqrt((float(i) + 0.5) / 14.0); vec2 o = q + vec2(cos(a), sin(a)) * d * px; c += textureLod(t, o, lod) * inside(o); }
  return c / 14.0;
}
vec3 flow(vec2 h){
  vec2 q = (h - uFlowBox.xy) / uFlowBox.zw;
  if (inside(q) < 0.5) return vec3(0.0);
  q.y = clamp(q.y, 0.004, 0.996) / 3.0; float third = 1.0 / 3.0;
  return vec3(texture(uFlow, q).r, texture(uFlow, q + vec2(0.0, third)).r, texture(uFlow, q + vec2(0.0, 2.0 * third)).r);
}
vec3 liquid(float s){
  float k = smoothstep(0.03, 0.97, s);
  vec3 c = uTint * (0.10 + 1.18 * k); return mix(c, vec3(1.0), smoothstep(0.80, 1.0, k) * 0.85);
}
void main(){
  vec2 px = uv * uSize; vec2 h = toHand(px);
  // depth parallax: two steps are enough for the few pixels the hand moves
  vec2 t = uTilt * vec2(uMirror > 0.5 ? -1.0 : 1.0, 1.0); vec2 q = h;
  for (int i = 0; i < 2; i++) { float z = texture(uInfo, clamp(q, 0.0, 1.0)).r; q = h - t * (z - 0.45); }
  float r = uBlur * float(textureSize(uHand, 0).x) / uBox.z;
  vec4 hand = grab(uHand, q, r);
  vec2 nq = (q - uNailBox.xy) / uNailBox.zw; float nr = r;
  vec4 a = grab(uOld, nq, nr), b = grab(uNew, nq, nr);
  float when = texture(uInfo, clamp(q, 0.0, 1.0)).g; vec4 polish = mix(a, b, smoothstep(when, when + 0.05, uCoat * 1.06));
  vec4 c = hand; c = polish * hand.a + c * (1.0 - polish.a);
  if (uFlowOn > 0.5) {
    vec3 f = flow(h); float edge = smoothstep(0.35, 0.8, f.y), front = smoothstep(0.35, 0.8, f.z);
    // on a phone the picture starts below the words: there the stream comes out of the light instead of being cut
    float born = uBox.y > 0.0 ? smoothstep(0.0, 0.17, (h.y - uFlowBox.y) / uFlowBox.w) : 1.0; edge *= born; front *= born;
    // a soft shadow of the liquid on the skin: the light comes from the upper left, like in the photo
    float shade = 0.0;
    for (int i = 0; i < 14; i++) { float a = float(i) * 2.39996, d = 0.020 * sqrt((float(i) + 0.5) / 14.0); shade += flow(h - vec2(0.013, 0.026) + vec2(cos(a), sin(a)) * d).z; }
    // skin in the shade is warmer, never grey
    c.rgb *= mix(vec3(1.0), vec3(0.74, 0.53, 0.47), smoothstep(0.0, 1.0, shade / 14.0) * 0.8 * born * hand.a); vec3 l = liquid(f.x);
    c = c + vec4(l * edge, edge) * (1.0 - c.a);
    c = mix(c, vec4(l, 1.0), front);
  }
  outc = c * uFade;
}`;

function program(gl) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  return p;
}

const picture = (src) =>
  new Promise((resolve, reject) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`could not load ${src}`));
    im.src = src;
  });

export class HeroScene {
  /** @param meta { nailBox, flowBox } rectangles in hand coordinates (0..1), from public/site/hero.json */
  constructor(canvas, meta, url) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('webgl2 not available');
    this.gl = gl;
    this.canvas = canvas;
    this.meta = meta;
    this.url = url;
    this.prog = program(gl);
    this.u = {};
    for (let i = 0; i < gl.getProgramParameter(this.prog, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(this.prog, i).name;
      this.u[n] = gl.getUniformLocation(this.prog, n);
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.tex = { hand: this.texture(), info: this.texture(), flow: this.texture() };
    this.none = this.texture();
    this.shades = new Map();
    this.shade = null;
    this.before = null;
    this.coat = 1;
    this.tint = [0.8, 0.6, 0.57];
    this.flowReady = false;
    this.box = [0, 0, 1, 1];
    this.mirror = false;
  }

  texture() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  fill(tex, src, mip) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    if (mip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
  }

  /** @param bare start with unpainted nails; the first pour then paints them */
  async load(handFile, shade, bare = false) {
    const [hand, info] = await Promise.all([picture(this.url(handFile)), picture(this.url('hand-info.webp')), this.want(shade.id)]);
    if (this.dead) return;
    this.fill(this.tex.hand, hand, true);
    this.fill(this.tex.info, info, false);
    this.tint = shade.tint;
    this.shade = this.shades.get(shade.id);
    this.before = bare ? this.none : this.shade;
    this.coat = bare ? 0 : 1;
  }

  async want(id) {
    if (!this.shades.has(id)) {
      const im = await picture(this.url(`nails-${id}.webp`));
      if (this.dead) return;
      const t = this.texture();
      this.fill(t, im, true);
      this.shades.set(id, t);
    }
  }

  /** Start painting a new shade over the current one; call with coat 0..1 as the liquid passes. */
  async paint(shade) {
    await this.want(shade.id);
    if (this.dead) return;
    if (this.coat > 0.5) this.before = this.shade;
    this.shade = this.shades.get(shade.id);
    this.tint = shade.tint;
    this.coat = 0;
  }

  frame(video) {
    if (video.readyState < 2) return false;
    this.fill(this.tex.flow, video, false);
    this.flowReady = true;
    return true;
  }

  resize(w, h, dpr) {
    const W = Math.max(1, Math.round(w * dpr));
    const H = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    this.w = w;
    this.h = h;
  }

  draw({ box, tilt = [0, 0], blur = 0, flow = false, fade = 1, mirror = false }) {
    const gl = this.gl;
    if (!this.shade || gl.isContextLost()) return;
    const u = this.u;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    [this.tex.hand, this.tex.info, this.before, this.shade, this.tex.flow].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    gl.uniform1i(u.uHand, 0);
    gl.uniform1i(u.uInfo, 1);
    gl.uniform1i(u.uOld, 2);
    gl.uniform1i(u.uNew, 3);
    gl.uniform1i(u.uFlow, 4);
    gl.uniform2f(u.uSize, this.w, this.h);
    gl.uniform4fv(u.uBox, box);
    gl.uniform4fv(u.uNailBox, this.meta.nailBox);
    gl.uniform4fv(u.uFlowBox, this.meta.flowBox);
    gl.uniform2fv(u.uTilt, tilt);
    gl.uniform1f(u.uMirror, mirror ? 1 : 0);
    gl.uniform1f(u.uBlur, blur);
    gl.uniform1f(u.uCoat, this.coat);
    gl.uniform1f(u.uFlowOn, flow && this.flowReady ? 1 : 0);
    gl.uniform1f(u.uFade, fade);
    gl.uniform3fv(u.uTint, this.tint);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    this.dead = true;
    if (!this.canvas.isConnected) this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
