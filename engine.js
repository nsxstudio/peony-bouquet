'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('gl');
  const body = document.body;

  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: false
  });
  if (!gl) {
    body.textContent = 'This page needs WebGL2. Please open it in a recent Chrome or Safari.';
    return;
  }

  const scene = window.BOUQUET_SCENE;
  const params = new URLSearchParams(location.search);
  const cleanName = (s) => (s || '').replace(/[^A-Za-z .'-]/g, '').slice(0, 18);

  const state = {
    to: cleanName(params.get('to')),
    theme: scene.themes[params.get('theme')] ? params.get('theme') : 'peony',
    code: params.get('code') === '1'
  };

  // ---- Shaders ----
  const VERTEX_SHADER = `#version 300 es
  layout(location=0) in vec2 corner;
  layout(location=1) in vec3 pos;
  layout(location=2) in vec3 uVec;
  layout(location=3) in vec3 vVec;
  layout(location=4) in vec3 baseCol;
  layout(location=5) in vec3 meta; // x: glyph index, y: born time, z: mode

  uniform mat4 vp;
  uniform vec3 eye;
  uniform vec3 tint[8];
  uniform vec3 hotCol;
  uniform float clock;
  uniform float wind;
  uniform float farDist;

  out vec2 uv;
  out vec3 col;
  out float glow;

  void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }

  void main() {
    int mode = int(meta.z + 0.5);
    float born = meta.y;
    float jitter = 0.20 * fract(float(gl_InstanceID) * 0.6180339887) * step(1.0, born);
    float age = clock - born - jitter;
    if (age <= 0.0) { cull(); return; }

    float grow = clamp(age / 0.35, 0.0, 1.0);
    grow *= 2.0 - grow;

    // Gentle sway on flowers, stems, and loose petals
    vec3 p = pos;
    if (mode != 2 && mode != 3) {
      float swayMask = clamp((p.y + 2.2) * 0.35, 0.0, 1.0);
      float ph = clock * 1.4 + p.x * 0.9 + p.z * 0.7;
      p.x += (sin(ph) * 0.032 + wind * 0.045) * swayMask;
      p.z += cos(ph * 0.85) * 0.020 * swayMask;
    }

    vec3 worldPos = p + (uVec * corner.x + vVec * corner.y) * grow * 1.04;
    vec3 normal = normalize(cross(uVec, vVec) + 1e-9);
    vec3 viewDir = normalize(eye - worldPos);
    float facing = dot(normal, viewDir);

    float s = corner.x * 0.5 + 0.5;
    if (facing < 0.0) {
      s = 1.0 - s;
      normal = -normal;
    }

    float lambert = dot(normal, normalize(vec3(-0.45, 0.80, 0.55)));
    col = baseCol * tint[mode];

    // Hot glow on newly written letters
    glow = exp(-age / 0.50);
    float peak = clamp(max(col.r, max(col.g, col.b)), 0.2, 1.0);
    col = mix(col, hotCol * peak, 0.85 * glow) * (1.0 + 2.1 * exp(-age / 0.40));

    // Final upward wave of light near the end of the 15s loop
    float crest = -3.4 + 6.2 * (clock - 11.9) / 2.3;
    float wave = 1.0 + 1.8 * exp(-pow((worldPos.y - crest) / 0.38, 2.0));
    col *= wave;

    // Soft studio lighting + rim + distance fog
    float light = 0.26 + 0.92 * max(lambert, 0.0) + 0.22 * max(-lambert, 0.0)
                + 0.30 * abs(facing) + 0.55 * pow(1.0 - abs(facing), 3.0);
    col *= light * (1.0 - 0.38 * smoothstep(farDist + 0.5, farDist + 7.5, length(eye - worldPos)));

    uv = (vec2(mod(meta.x, 16.0), floor(meta.x / 16.0)) + vec2(s, 0.5 - corner.y * 0.5)) / vec2(16.0, 6.0);
    gl_Position = vp * vec4(worldPos, 1.0);
  }`;

  const FRAGMENT_SHADER = `#version 300 es
  precision highp float;
  uniform sampler2D atlas;
  in vec2 uv;
  in vec3 col;
  in float glow;
  layout(location=0) out vec4 outColor;
  layout(location=1) out vec4 outEmit;

  void main() {
    float tall = 1.0 / max(fwidth(uv.y * 6.0), 1e-5);
    float fill = 0.025 + 0.405 * clamp(1.0 - (tall - 7.0) / 26.0, 0.0, 1.0);
    float ink = texture(atlas, uv).a;
    vec3 lit = col * mix(fill, 1.0, ink);
    outColor = vec4(lit * 0.5, 1.0);
    outEmit  = vec4(lit * (0.28 + glow) * ink, 1.0);
  }`;

  const QUAD_VS = `#version 300 es
  out vec2 q;
  void main() {
    q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
    gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const BLUR_FS = `#version 300 es
  precision highp float;
  uniform sampler2D tex;
  uniform vec2 step_;
  in vec2 q;
  out vec4 o;
  void main() {
    o = texture(tex, q) * 0.227;
    for (int i = 1; i < 5; i++) {
      float w = i == 1 ? 0.195 : i == 2 ? 0.122 : i == 3 ? 0.054 : 0.016;
      o += (texture(tex, q + step_ * float(i)) + texture(tex, q - step_ * float(i))) * w;
    }
  }`;

  const POST_FS = `#version 300 es
  precision highp float;
  uniform sampler2D tex, tight, mid, haze, words;
  uniform vec3 dim, pale;
  uniform float clock, aspect;
  in vec2 q;
  out vec4 o;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f *= f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
  float drift(vec2 p) { return noise(p) * 0.68 + noise(p * 2.3 + 11.0) * 0.32; }

  vec3 smoke(vec2 p, float t) {
    vec3 light = vec3(0.0);
    float up = 0.030 * t - p.y;
    for (int i = 0; i < 2; i++) {
      float k = float(i), sc = k < 0.5 ? 0.5 : 0.66;
      float wx = noise(vec2(0.55 * p.x + 0.01 * t, 0.5 * up + 0.3 * k) * 5.0) - 0.5;
      float wy = noise(vec2(0.55 * p.x + 0.2, 0.5 * up - 0.012 * t) * 5.0 + 9.0) - 0.5;
      float f = drift(vec2(sc * p.x + 0.3 * wx, 0.62 * sc * up + 0.28 * wy) * 6.5 + k * 17.0);
      f = clamp((f - 0.5) * 1.7 + 0.55, 0.0, 1.0);
      float body = clamp((f - 0.45) / 0.35, 0.0, 1.0) * (1.0 - 0.7 * clamp((f - 0.75) / 0.35, 0.0, 1.0));
      float rim  = exp(-pow((f - 0.52) / 0.09, 2.0));
      float fold = exp(-pow((f - 0.85) / 0.08, 2.0));
      light += (k < 0.5 ? 0.85 : 0.38) * (dim * 0.55 * body + pale * (0.85 * rim + 0.55 * fold));
    }
    // Flip Y (1.0 - p.y) so the 2D canvas text reads right-side-up and left-to-right
    vec2 w = vec2(p.x, 1.0 - p.y) * 1.55 + vec2(0.0, 0.012 * t);
    // Subtle text visibility so the bouquet remains the main focus
    return light * (0.10 + 0.52 * texture(words, w).a + 0.20 * textureLod(words, w, 4.0).a);
  }

  void main() {
    vec2 p = vec2(q.x * aspect, q.y);
    vec4 base = texture(tex, q);
    vec3 sky = vec3(0.0);

    if (base.a < 0.99) {
      sky = smoke(p, clock);
      if (clock > 13.5) {
        sky = mix(sky, smoke(p, clock - 15.0), smoothstep(13.5, 15.0, clock));
      }
      for (int i = 0; i < 22; i++) {
        float k = float(i);
        vec2 d = p - vec2(hash(vec2(k, 1.0)) * aspect, hash(vec2(k, 2.0)) + sin(clock * 0.4189 + k) * 0.015);
        float tw = pow(0.5 + 0.5 * sin(clock * 2.0944 + k * 7.0), 2.0);
        vec2 a = abs(d) * 540.0;
        sky += (pale * 0.5 + 0.5) * tw * (
          exp(-a.x / 8.0 - pow(a.y / 1.7, 2.0)) +
          exp(-a.y / 8.0 - pow(a.x / 1.7, 2.0)) +
          0.7 * exp(-dot(a, a) / 9.0)
        );
      }
    }

    vec3 img = base.rgb * 2.0
             + texture(tight, q).rgb * 0.72
             + texture(mid, q).rgb * 0.62
             + texture(haze, q).rgb * 0.52;
    float peak = max(max(img.r, img.g), max(img.b, 1e-4));
    img *= (1.0 - exp(-1.6 * peak)) / peak;
    img += (1.0 - img) * 0.35 * clamp((peak - 1.5) / 3.0, 0.0, 1.0);
    img += (1.0 - img) * clamp(sky, 0.0, 1.0) * 0.68 * (1.0 - base.a);
    img = mix(img, smoothstep(0.0, 1.0, img), 0.30);

    vec2 v = q * 2.0 - 1.0;
    img *= 1.0 - 0.30 * pow(dot(v, v) * 0.5, 1.5);
    o = vec4(img, 1.0);
  }`;

  function compileProgram(vsSrc, fsSrc) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vsSrc], [gl.FRAGMENT_SHADER, fsSrc]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(s));
      }
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const cache = {};
    return { p, u: (name) => cache[name] ??= gl.getUniformLocation(p, name) };
  }

  const mainProg = compileProgram(VERTEX_SHADER, FRAGMENT_SHADER);
  const blurProg = compileProgram(QUAD_VS, BLUR_FS);
  const postProg = compileProgram(QUAD_VS, POST_FS);

  function createTarget(w, h, count, withDepth) {
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const tex = [...Array(count)].map((_, i) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      return t;
    });
    let depth = null;
    if (withDepth) {
      depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    return { fb, tex, w, h, depth };
  }

  const bindTex = (unit, t) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
  };

  let scenePass = null;
  let blurLevels = [];

  function resize(w, h) {
    gl.activeTexture(gl.TEXTURE7);
    for (const t of [scenePass, ...blurLevels.flat()]) {
      if (!t) continue;
      t.tex.forEach((x) => gl.deleteTexture(x));
      gl.deleteFramebuffer(t.fb);
      if (t.depth) gl.deleteRenderbuffer(t.depth);
    }
    canvas.width = w;
    canvas.height = h;
    scenePass = createTarget(w, h, 2, true);
    blurLevels = [4, 8, 16].map((d) => [0, 1].map(() => createTarget(Math.max(1, (w / d) | 0), Math.max(1, (h / d) | 0), 1, false)));
  }

  // ---- Font Atlas ----
  const atlasCanvas = document.createElement('canvas');
  atlasCanvas.width = 2048;
  atlasCanvas.height = 768;
  const aCtx = atlasCanvas.getContext('2d');
  aCtx.font = 'bold 108px monospace';
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.fillStyle = '#fff';
  for (let i = 0; i < 96; i++) {
    const ch = i === 95 ? '♥' : String.fromCharCode(32 + i);
    aCtx.fillText(ch, (i % 16) * 128 + 64, ((i / 16) | 0) * 128 + 68);
  }
  const atlasTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

  // ---- Instanced Letter Batch ----
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  let phrase = '';

  class LetterBatch {
    constructor(maxInstances) {
      this.data = new Float32Array(maxInstances * 15);
      this.n = 0;
      this.t = 0;
      this.max = maxInstances;

      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      for (let i = 1; i <= 5; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 60, (i - 1) * 12);
        gl.vertexAttribDivisor(i, 1);
      }
    }

    glyphIndex(ch) {
      return ch === '♥' ? 95 : ch.charCodeAt(0) - 32;
    }

    letter(pos, uVec, vVec, col, born = -9, mode = 0) {
      if (this.n >= this.max) return;
      let ch;
      do { ch = this.glyphIndex(phrase[this.t++ % phrase.length]); } while (!ch);
      const d = this.data;
      const o = this.n++ * 15;
      d.set(pos, o);
      d.set(uVec, o + 3);
      d.set(vVec, o + 6);
      d.set(col, o + 9);
      d[o + 12] = ch;
      d[o + 13] = born;
      d[o + 14] = mode;
    }

    put(x, y, z, ux, uy, uz, vx, vy, vz, r, g, b, mode = 4) {
      if (this.n >= this.max) return;
      let ch;
      do { ch = this.glyphIndex(phrase[this.t++ % phrase.length]); } while (!ch);
      const d = this.data;
      const o = this.n++ * 15;
      d[o] = x; d[o + 1] = y; d[o + 2] = z;
      d[o + 3] = ux; d[o + 4] = uy; d[o + 5] = uz;
      d[o + 6] = vx; d[o + 7] = vy; d[o + 8] = vz;
      d[o + 9] = r; d[o + 10] = g; d[o + 11] = b;
      d[o + 12] = ch; d[o + 13] = -9; d[o + 14] = mode;
    }

    upload() {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * 15);
    }

    draw() {
      if (!this.n) return;
      gl.bindVertexArray(this.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    }
  }

  const stillBatch = new LetterBatch(110000);
  const liveBatch = new LetterBatch(4000);
  const wordsTex = gl.createTexture();

  function updatePhraseTexture() {
    phrase = 'I love you ' + (state.to.trim() ? state.to.trim() + ' ' : '');
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const ctx = c.getContext('2d');
    ctx.scale(2, 2);
    ctx.font = 'bold 17px monospace';
    ctx.fillStyle = '#fff';
    const step = 512 / Math.max(1, Math.round(512 / ctx.measureText(phrase).width));
    for (let j = 0; j < 22; j++) {
      for (let i = -1; i * step < 512; i++) {
        ctx.fillText(phrase, i * step + ((j * 41) % step), (j * 512) / 22 + 17, step);
      }
    }
    bindTex(1, wordsTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function swapPhraseLive() {
    updatePhraseTexture();
    let k = 0;
    for (let i = 0; i < stillBatch.n; i++) {
      let ch;
      do { ch = stillBatch.glyphIndex(phrase[k++ % phrase.length]); } while (!ch);
      stillBatch.data[i * 15 + 12] = ch;
    }
    stillBatch.upload();
  }

  // ---- Camera Interpolation & Projection ----
  function samplePath(keys, t) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const a = keys[i], b = keys[i + 1];
    const h = b[0] - a[0], s = (t - a[0]) / h;
    return a.slice(1).map((v, n) => {
      const c = n + 1;
      const gap = (j) => keys[j + 1][0] - keys[j][0];
      const rise = (j) => (keys[j + 1][c] - keys[j][c]) / gap(j);
      const edge = (h0, h1, l, r) => {
        const m = ((2 * h0 + h1) * l - h0 * r) / (h0 + h1);
        return m * l <= 0 ? 0 : l * r < 0 && Math.abs(m) > 3 * Math.abs(l) ? 3 * l : m;
      };
      const slope = (j) => {
        const lastIdx = keys.length - 1;
        if (j === 0) return edge(gap(0), gap(1), rise(0), rise(1));
        if (j === lastIdx) return edge(gap(lastIdx - 1), gap(lastIdx - 2), rise(lastIdx - 1), rise(lastIdx - 2));
        const l = rise(j - 1), r = rise(j);
        const u = 2 * gap(j) + gap(j - 1), w = gap(j) + 2 * gap(j - 1);
        return l * r > 0 ? (u + w) / (u / l + w / r) : 0;
      };
      return (2 * s ** 3 - 3 * s * s + 1) * v
           + (s ** 3 - 2 * s * s + s) * h * slope(i)
           + (-2 * s ** 3 + 3 * s * s) * b[c]
           + (s ** 3 - s * s) * h * slope(i + 1);
    });
  }

  function viewProj(eye, target, aspect) {
    const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
    const z = norm(eye.map((v, i) => v - target[i]));
    const x = norm([z[2], 0, -z[0]]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const f = 2.2 * Math.min(1, aspect * 1.5);
    const rows = [x, y, z].map((a) => [...a, -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2])]);
    const R = [
      rows[0].map((v) => (v * f) / aspect),
      rows[1].map((v) => v * f),
      rows[2].map((v, i) => -v * 1.002 - (i === 3 ? 0.1 : 0)),
      rows[2].map((v) => -v)
    ];
    return new Float32Array([0, 1, 2, 3].flatMap((c) => R.map((r) => r[c])));
  }

  // ---- Touch & Pointer Controls ----
  let yaw = 0, pitch = 0, zoom = 1, wind = 0, auto = true, touched = 0;
  const pointers = new Map();

  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (body.classList.contains('hidden')) {
      body.classList.add('peek');
      setTimeout(() => body.classList.remove('peek'), 2500);
    }
  };

  canvas.onpointermove = (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev[0];
    const dy = e.clientY - prev[1];
    if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
      const was = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
      const nowDist = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      if (nowDist > 0) zoom = Math.min(2.4, Math.max(0.45, (zoom * was) / nowDist));
    } else {
      yaw -= dx * 0.007;
      pitch = Math.min(0.85, Math.max(-0.55, pitch + dy * 0.005));
      wind = Math.max(-4, Math.min(4, wind + dx * 0.03));
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    touched = performance.now();
  };

  canvas.onpointerup = canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = Math.min(2.4, Math.max(0.45, zoom * Math.exp(e.deltaY * 0.001)));
    touched = performance.now();
  }, { passive: false });

  // ---- UI & Code Panel ----
  function showCode() {
    const raw = (scene.init + '\n\n' + scene.update)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;');
    $('code').innerHTML = raw.replace(
      /\b(const|let|for|if|else|return|of|function)\b|\b(\d*\.?\d+)\b/g,
      (m, kw) => (kw ? `<b>${m}</b>` : `<i>${m}</i>`)
    );
  }

  function buildShareUrl() {
    const p = new URLSearchParams({ theme: state.theme, code: state.code ? '1' : '0' });
    if (state.to.trim()) p.set('to', state.to.trim());
    return location.href.split('?')[0] + '?' + p;
  }

  function refreshUI() {
    const box = $('themes');
    box.innerHTML = '';
    for (const [id, info] of Object.entries(scene.themes)) {
      const btn = document.createElement('button');
      btn.textContent = info.label;
      btn.className = state.theme === id ? 'on' : '';
      btn.onclick = () => { state.theme = id; refreshUI(); };
      box.append(btn);
    }
    body.classList.toggle('code', state.code);
    $('codeBtn').className = state.code ? 'on' : '';
  }

  function toast(msg) {
    $('toast').textContent = msg;
    $('toast').classList.add('on');
    setTimeout(() => $('toast').classList.remove('on'), 2200);
  }

  let typingTimer;
  $('name').value = state.to;
  $('name').oninput = (e) => {
    state.to = e.target.value = cleanName(e.target.value);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(swapPhraseLive, 150);
  };

  $('share').onclick = async () => {
    const link = buildShareUrl();
    let copied = true;
    try { await navigator.clipboard.writeText(link); } catch { copied = false; }
    if (navigator.share) { try { await navigator.share({ url: link }); } catch {} }
    if (copied) toast('Link Copied!');
    else if (!navigator.share) prompt('Copy this link', link);
  };

  $('codeBtn').onclick = () => { state.code = !state.code; refreshUI(); };
  $('auto').onclick = () => { auto = !auto; $('auto').className = auto ? 'on' : ''; };
  $('hide').onclick = () => body.classList.add('hidden');
  $('pill').onclick = () => body.classList.remove('recipient', 'hidden', 'peek');
  if (state.to) body.classList.add('recipient');

  // ---- Main Render Loop ----
  let T = 0, camT = 0, lastNow = performance.now(), scrubbing = false, saving = false;
  const scrubBar = $('scrub');
  const setScrub = (e) => {
    const r = scrubBar.getBoundingClientRect();
    T = camT = Math.min(14.999, Math.max(0, ((e.clientX - r.left) / r.width) * 15));
  };
  scrubBar.onpointerdown = (e) => { scrubBar.setPointerCapture(e.pointerId); scrubbing = true; setScrub(e); };
  scrubBar.onpointermove = (e) => { if (scrubbing) setScrub(e); };
  scrubBar.onpointerup = scrubBar.onpointercancel = () => { scrubbing = false; };

  function renderFrame(W, H, now, dt) {
    if (!scenePass || canvas.width !== W || canvas.height !== H) resize(W, H);

    liveBatch.n = liveBatch.t = 0;
    const look = scene.update(liveBatch, T, state.theme);
    liveBatch.upload();

    if (!saving && auto && !pointers.size && now - touched > 2000) {
      const k = Math.exp(-dt);
      yaw *= k;
      pitch *= k;
      zoom = 1 + (zoom - 1) * k;
    }
    wind *= Math.exp(-dt * 2);

    let [az, el, logD, ...target] = samplePath(scene.getCamera(camT, auto), camT);
    az += yaw;
    el = Math.min(1.4, Math.max(-0.2, el + pitch));
    const dist = Math.exp(logD) * zoom;
    const eye = [
      target[0] + Math.sin(az) * Math.cos(el) * dist,
      target[1] + Math.sin(el) * dist,
      target[2] + Math.cos(az) * Math.cos(el) * dist
    ];

    // Pass 1: 3D Instanced Letters
    gl.bindFramebuffer(gl.FRAMEBUFFER, scenePass.fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    gl.useProgram(mainProg.p);
    bindTex(0, atlasTex);
    gl.uniform1i(mainProg.u('atlas'), 0);
    gl.uniformMatrix4fv(mainProg.u('vp'), false, viewProj(eye, target, W / H));
    gl.uniform3fv(mainProg.u('eye'), eye);
    gl.uniform3fv(mainProg.u('tint'), look.tint);
    gl.uniform3fv(mainProg.u('hotCol'), look.hot);
    gl.uniform1f(mainProg.u('clock'), look.time);
    gl.uniform1f(mainProg.u('wind'), wind);
    gl.uniform1f(mainProg.u('farDist'), dist);

    stillBatch.draw();
    liveBatch.draw();

    // Pass 2: 3-Level Bloom Blur
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(blurProg.p);
    gl.uniform1i(blurProg.u('tex'), 0);
    let srcTex = scenePass.tex[1];
    for (const [a, b] of blurLevels) {
      for (const [out, src, sx, sy] of [[a, srcTex, 1 / a.w, 0], [b, a.tex[0], 0, 1 / a.h]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb);
        gl.viewport(0, 0, out.w, out.h);
        bindTex(0, src);
        gl.uniform2f(blurProg.u('step_'), sx * 0.8, sy * 0.8);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      srcTex = b.tex[0];
    }

    // Pass 3: Composite + Smoke + Sparkles
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(postProg.p);
    [
      ['tex', scenePass.tex[0]],
      ['tight', blurLevels[0][1].tex[0]],
      ['mid', blurLevels[1][1].tex[0]],
      ['haze', blurLevels[2][1].tex[0]],
      ['words', wordsTex]
    ].forEach(([name, tex], i) => {
      bindTex(i + 1, tex);
      gl.uniform1i(postProg.u(name), i + 1);
    });
    gl.uniform3fv(postProg.u('dim'), look.dim);
    gl.uniform3fv(postProg.u('pale'), look.pale);
    gl.uniform1f(postProg.u('clock'), T);
    gl.uniform1f(postProg.u('aspect'), W / H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function updateProgress() {
    $('fill').style.width = (T / 15) * 100 + '%';
    if (state.code) {
      const c = $('code');
      c.scrollTop = (T / 15) * (c.scrollHeight - c.clientHeight);
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    if (!saving) {
      if (!scrubbing) T = (T + dt) % 15;
      if (auto) camT = T;
      const dpr = Math.min(devicePixelRatio || 1, 1.25);
      renderFrame(Math.max(1, (canvas.clientWidth * dpr) | 0), Math.max(1, (canvas.clientHeight * dpr) | 0), now, dt);
      updateProgress();
    }
    requestAnimationFrame(loop);
  }

  // ---- 1080x1920 MP4 Export ----
  function parseCodeLines(ctx) {
    ctx.font = '18px monospace';
    return (scene.init + '\n\n' + scene.update)
      .split('\n')
      .flatMap((line) => line.match(/.{1,62}/g) || [''])
      .map((line) => {
        let left = 18;
        return line.split(/(\b(?:const|let|for|if|else|return|of|function)\b|\b\d*\.?\d+\b)/).map((text) => {
          const part = {
            text,
            left,
            color: /^(const|let|for|if|else|return|of|function)$/.test(text)
              ? '#ff7fa8'
              : /^\d*\.?\d+$/.test(text)
                ? '#ffd28a'
                : '#d8c2cb'
          };
          left += ctx.measureText(text).width;
          return part;
        });
      });
  }

  function composeExportFrame(ctx, H, lines) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 1080, 1920);
    ctx.drawImage(canvas, 0, 0, 1080, H);
    ctx.save();
    ctx.scale(1.5, 1.5);
    ctx.font = 'italic 700 30px system-ui, sans-serif';
    ctx.letterSpacing = '4px';
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.fillText('NSX', 696, H / 1.5 - 24);
    ctx.letterSpacing = '0px';
    if (!lines) return ctx.restore();

    ctx.fillStyle = '#0a0609';
    ctx.fillRect(0, 832, 720, 448);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 834, 720, 446);
    ctx.clip();
    ctx.font = '18px monospace';
    ctx.textAlign = 'left';
    const top = 862 - (T / 15) * Math.max(0, lines.length * 28 - 420);
    for (let i = Math.max(0, ((820 - top) / 28) | 0); i < lines.length && top + i * 28 < 1300; i++) {
      for (const part of lines[i]) {
        ctx.fillStyle = part.color;
        ctx.fillText(part.text, part.left, top + i * 28);
      }
    }
    ctx.restore();
    ctx.fillStyle = '#4a1d2a';
    ctx.fillRect(0, 832, 720, 2);
    ctx.restore();
  }

  function downloadBlob(blob, ext) {
    const name = state.to.trim().replace(/\s+/g, '-');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'peony-bouquet' + (name ? '-' + name : '') + ext;
    body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  function muxMP4(samples, description) {
    const join = (parts) => {
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      return out;
    };
    const u32 = (...v) => { const d = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((n, i) => d.setUint32(i * 4, n >>> 0)); return new Uint8Array(d.buffer); };
    const u16 = (...v) => new Uint8Array(v.flatMap((n) => [(n >> 8) & 255, n & 255]));
    const str = (t) => new TextEncoder().encode(t);
    const box = (type, ...parts) => { const data = join(parts); return join([u32(data.length + 8), str(type), data]); };
    const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);

    const count = samples.length, length = count * 1000;
    const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824);
    const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
    const shifts = samples.flatMap((s, i) => [1, Math.round(s.time * 0.03) - i * 1000]);
    const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
    const avc1 = box('avc1', u16(0, 0, 0, 1), new Uint8Array(16), u16(1080, 1920), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 65535), box('avcC', description));
    const moov = (offset) => box('moov',
      full('mvhd', 0, u32(0, 0, 30000, length, 65536), u16(256, 0), u32(0, 0), matrix, u32(0, 0, 0, 0, 0, 0, 2)),
      box('trak',
        full('tkhd', 7, u32(0, 0, 1, 0, length, 0, 0), u16(0, 0, 0, 0), matrix, u32(1080 * 65536, 1920 * 65536)),
        box('mdia',
          full('mdhd', 0, u32(0, 0, 30000, length), u16(0x55c4, 0)),
          full('hdlr', 0, u32(0), str('vide'), u32(0, 0, 0), str('Video\0')),
          box('minf',
            full('vmhd', 1, u32(0, 0)),
            box('dinf', full('dref', 0, u32(1), full('url ', 1))),
            box('stbl',
              full('stsd', 0, u32(1), avc1),
              full('stts', 0, u32(1, count, 1000)),
              full('ctts', 0x01000000, u32(count, ...shifts)),
              full('stss', 0, u32(keys.length, ...keys)),
              full('stsc', 0, u32(1, 1, count, 1)),
              full('stsz', 0, u32(0, count, ...samples.map((s) => s.data.length))),
              full('stco', 0, u32(1, offset)))))));
    const head = moov(ftyp.length + moov(0).length + 8);
    const total = samples.reduce((n, s) => n + s.data.length, 8);
    return new Blob([ftyp, head, u32(total), str('mdat'), ...samples.map((s) => s.data)], { type: 'video/mp4' });
  }

  async function exportVideo() {
    const button = $('save');
    const base = { width: 1080, height: 1920, framerate: 30, bitrate: 16_000_000, latencyMode: 'quality', avc: { format: 'avc' } };
    button.disabled = true;
    let config;
    search: for (const extra of [{ bitrateMode: 'constant' }, {}]) {
      for (const codec of ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a']) {
        const candidate = { ...base, ...extra, codec };
        try { if ((await VideoEncoder.isConfigSupported(candidate)).supported) { config = candidate; break search; } } catch {}
      }
    }
    if (!config) { button.disabled = false; return recordLive(); }

    clearTimeout(typingTimer);
    swapPhraseLive();
    const out = document.createElement('canvas');
    out.width = 1080;
    out.height = 1920;
    const ctx = out.getContext('2d');
    const showCodePanel = state.code;
    const H = showCodePanel ? 1248 : 1920;
    const lines = showCodePanel && parseCodeLines(ctx);
    const saved = { T, camT, yaw, pitch, zoom };
    const samples = [];
    let encoder, description, failure;

    saving = true;
    body.classList.add('saving');
    try {
      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (meta?.decoderConfig?.description) {
            const d = meta.decoderConfig.description;
            description = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
          }
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          samples.push({ data, key: chunk.type === 'key', time: chunk.timestamp });
        },
        error: (e) => { failure = e; }
      });
      encoder.configure(config);
      for (let i = 0; i < 450; i++) {
        if (failure) throw failure;
        T = camT = i / 30;
        yaw = pitch = wind = 0;
        zoom = 1;
        renderFrame(1080, H, performance.now(), 1 / 30);
        composeExportFrame(ctx, H, lines);
        const frame = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / 30), duration: Math.round(1e6 / 30) });
        encoder.encode(frame, { keyFrame: i % 15 === 0 });
        frame.close();
        button.textContent = ((i / 4.5) | 0) + '%';
        updateProgress();
        do { await new Promise((r) => setTimeout(r, 0)); } while (encoder.encodeQueueSize > 4 && !failure);
      }
      await encoder.flush();
      if (failure || samples.length !== 450 || !description) throw failure || new Error('Incomplete video');
      const file = muxMP4(samples, description);
      downloadBlob(file, '.mp4');
      toast(`Saved ${(file.size / 1048576).toFixed(1)} MB`);
      button.textContent = '100%';
    } catch (err) {
      console.error(err);
      toast('Could not save the video');
    }

    if (encoder && encoder.state !== 'closed') encoder.close();
    ({ T, camT, yaw, pitch, zoom } = saved);
    saving = false;
    lastNow = performance.now();
    body.classList.remove('saving');
    button.textContent = 'Save';
    button.disabled = false;
  }

  function recordLive() {
    if (saving) return;
    const type = window.MediaRecorder && [
      'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'
    ].find((m) => MediaRecorder.isTypeSupported(m));
    const out = document.createElement('canvas');
    out.width = 1080;
    out.height = 1920;
    if (!type || !out.captureStream) return toast('This browser cannot save video');

    clearTimeout(typingTimer);
    swapPhraseLive();
    const ctx = out.getContext('2d');
    const stream = out.captureStream(30);
    const track = stream.getVideoTracks()[0];
    const chunks = [];
    const showCodePanel = state.code;
    const H = showCodePanel ? 1248 : 1920;
    const lines = showCodePanel && parseCodeLines(ctx);
    const saved = { T, camT, yaw, pitch, zoom };
    let recorder, cancelled = false, start;

    const onHide = () => { if (document.hidden) cancelled = true; };
    const cleanup = () => {
      ({ T, camT, yaw, pitch, zoom } = saved);
      saving = false;
      lastNow = performance.now();
      document.removeEventListener('visibilitychange', onHide);
      stream.getTracks().forEach((t) => t.stop());
      body.classList.remove('saving');
      $('save').textContent = 'Save';
      $('save').disabled = false;
    };

    const paint = (i) => {
      T = camT = i / 30;
      yaw = pitch = wind = 0;
      zoom = 1;
      renderFrame(1080, H, performance.now(), 1 / 30);
      composeExportFrame(ctx, H, lines);
      updateProgress();
      track.requestFrame?.();
    };

    const tick = () => {
      if (cancelled) return recorder.stop();
      const i = ((performance.now() - start) * 0.03) | 0;
      if (i >= 450) return recorder.stop();
      paint(i);
      $('save').textContent = ((i / 4.5) | 0) + '%';
      setTimeout(tick, Math.max(0, start + (i + 1) / 0.03 - performance.now()));
    };

    try {
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16_000_000 });
      saving = true;
      body.classList.add('saving');
      $('save').disabled = true;
      document.addEventListener('visibilitychange', onHide);
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        cleanup();
        if (cancelled) return toast('Saving stopped. Keep this tab open.');
        downloadBlob(new Blob(chunks, { type }), type.includes('mp4') ? '.mp4' : '.webm');
      };
      paint(0);
      recorder.start(250);
      start = performance.now();
      tick();
    } catch {
      cleanup();
      toast('Could not start recording');
    }
  }

  $('save').onclick = () => (window.VideoEncoder ? exportVideo() : recordLive());

  // ---- Boot ----
  refreshUI();
  updatePhraseTexture();
  scene.init(stillBatch);
  stillBatch.upload();
  showCode();
  requestAnimationFrame(loop);
})();
