// =========================================================
// Stil 2 – WebGL-glass
//
// Slik virker det:
//  1. Hver <section> i #feed tegnes én gang til et bilde (Canvas 2D) og
//     lastes opp til GPU-en. Bare de som er nær skjermen holdes i minnet.
//  2. Hver frame settes de synlige bildene sammen til én scene (pass 1).
//  3. Shaderen fra stil 2 legger glass oppå scenen der elementene med
//     klassen "glass" er (pass 2).
//  Det tegnes bare når noe endrer seg (scrolling, dra, innstillinger),
//  så appen bruker ingen kraft når du ikke rører den.
// =========================================================
(function () {
  const $ = (id) => document.getElementById(id);

  // ---------- Innstillinger ----------
  const opt = { lens: 1, blur: 4, quality: 4, tone: 'original' };
  const TINTS = {
    original: [0, 0, 0, 0],
    light: [1, 1, 1, 0.28],
    dark: [0.06, 0.06, 0.09, 0.45],
  };

  document.querySelectorAll('.glass-item').forEach((item) => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.glass-item').forEach((i) => i.classList.remove('glass-item--active'));
      item.classList.add('glass-item--active');
    });
  });

  $('settingsBtn').addEventListener('click', () => { $('settings').hidden = !$('settings').hidden; kick(); });
  $('optLens').addEventListener('change', (e) => { opt.lens = e.target.checked ? 1 : 0; kick(); });
  $('optPlayer').addEventListener('change', (e) => { $('player').classList.toggle('is-hidden', !e.target.checked); kick(); });
  $('optBubble').addEventListener('change', (e) => { $('bubble').hidden = !e.target.checked; kick(); });
  $('optTone').addEventListener('change', (e) => {
    opt.tone = e.target.value;
    document.body.className = 'tone-' + opt.tone;
    kick();
  });
  $('optQuality').addEventListener('change', (e) => { opt.quality = +e.target.value; kick(); });
  $('optBlur').addEventListener('input', (e) => { opt.blur = +e.target.value; $('blurVal').textContent = e.target.value; kick(); });

  const input = document.querySelector('.search-input');
  $('searchBtn').addEventListener('click', () => input.focus());
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });

  // FPS-måler (teller bare når panelet er åpent)
  let fpsFrames = 0, fpsLast = performance.now();
  function countFrame(now) {
    if ($('settings').hidden) return;
    fpsFrames++;
    if (now - fpsLast >= 500) {
      $('fps').textContent = Math.round((fpsFrames * 1000) / (now - fpsLast));
      fpsFrames = 0; fpsLast = now;
    }
  }

  // ---------- WebGL-oppsett ----------
  const canvas = $('gl');
  const gl = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: false, powerPreference: 'high-performance',
  });
  if (!gl) {
    $('nogl').hidden = false;
    $('feed').style.opacity = 1;
    return;
  }

  const VS_SCENE = `
    attribute vec2 aPos;
    uniform vec4 uRect;   // x, y, bredde, høyde i CSS-piksler (y nedover)
    uniform vec2 uView;   // skjermstørrelse i CSS-piksler
    varying vec2 vUv;
    void main() {
      vec2 px = uRect.xy + aPos * uRect.zw;
      gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);
      vUv = vec2(aPos.x, 1.0 - aPos.y);
    }`;
  const FS_SCENE = `
    precision mediump float;
    uniform sampler2D uTex;
    varying vec2 vUv;
    void main() { gl_FragColor = texture2D(uTex, vUv); }`;

  const VS_FULL = `
    attribute vec2 aPos;
    void main() { gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }`;

  // Shaderen fra stil 2, utvidet så den kan tegne flere glassformer
  // (avrundede rektangler) i stedet for bare én firkant rundt musen.
  const MAX_BOXES = 8;
  const FS_GLASS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif

    uniform vec2 iResolution;
    uniform sampler2D iChannel0;      // scenen (alt innholdet)
    uniform vec4 uBox[${MAX_BOXES}];  // senter x, senter y, halv bredde, halv høyde (piksler, y opp)
    uniform float uRad[${MAX_BOXES}]; // hjørneradius
    uniform int uCount;
    uniform float uLens;              // 0 = av, 1 = på
    uniform float uSampleOffset;      // blur-avstand
    uniform float uRange;             // 1, 2 eller 4 (kvalitet)
    uniform vec4 uTint;               // rgb + styrke
    uniform float uScale;             // devicePixelRatio

    const float LENS_MULTIPLIER = 0.5;
    const float MASK_STRENGTH_1 = 8.0;
    const float MASK_STRENGTH_2 = 16.0;
    const float MASK_STRENGTH_3 = 2.0;
    const float MASK_THRESHOLD_1 = 0.95;
    const float MASK_THRESHOLD_2 = 0.9;
    const float MASK_THRESHOLD_3 = 1.5;
    const float GRADIENT_RANGE = 0.2;
    const float GRADIENT_OFFSET = 0.1;
    const float GRADIENT_EXTREME = -1000.0;
    const float LIGHTING_INTENSITY = 0.3;

    float sdBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + r;
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }

    void main() {
      vec2 fragCoord = gl_FragCoord.xy;
      vec2 uv = fragCoord / iResolution.xy;
      vec4 base = texture2D(iChannel0, uv);

      // Finn nærmeste glassform
      float best = 1e9;
      vec4 B = vec4(0.0);
      float R = 0.0;
      for (int i = 0; i < ${MAX_BOXES}; i++) {
        if (i >= uCount) break;
        vec4 b = uBox[i];
        float m = min(b.z, b.w);
        float s = sdBox(fragCoord - b.xy, b.zw, uRad[i]) / m;
        if (s < best) { best = s; B = b; R = uRad[i]; }
      }

      if (best >= 0.0) {
        // Utenfor glasset: en svak skygge rundt kanten
        float dist = best * min(B.z, B.w);
        float shadow = 0.22 * (1.0 - smoothstep(0.0, 14.0 * uScale, dist));
        gl_FragColor = vec4(base.rgb * (1.0 - shadow), 1.0);
        return;
      }

      vec2 p = fragCoord - B.xy;
      float m = min(B.z, B.w);
      // 0 midt i glasset, 1 ved kanten – samme kurve (^6) som originalen
      float t = max(1.0 + best, 0.0);
      float roundedBox = pow(t, 6.0);

      float rb1 = clamp((1.0 - roundedBox) * MASK_STRENGTH_1, 0.0, 1.0);
      float rb2 = clamp((MASK_THRESHOLD_1 - roundedBox * 0.95) * MASK_STRENGTH_2, 0.0, 1.0) -
                  clamp((MASK_THRESHOLD_2 - roundedBox * 0.95) * MASK_STRENGTH_2, 0.0, 1.0);
      float rb3 = clamp((MASK_THRESHOLD_3 - roundedBox * 1.1) * MASK_STRENGTH_3, 0.0, 1.0) -
                  clamp((1.0 - roundedBox * 1.1) * MASK_STRENGTH_3, 0.0, 1.0);

      float transition = smoothstep(0.0, 1.0, rb1 + rb2);
      if (transition <= 0.0) { gl_FragColor = base; return; }

      // Retning inn mot midten (normalen til formen)
      vec2 e = vec2(1.0, 0.0);
      vec2 n = vec2(sdBox(p + e.xy, B.zw, R) - sdBox(p - e.xy, B.zw, R),
                    sdBox(p + e.yx, B.zw, R) - sdBox(p - e.yx, B.zw, R));
      n = length(n) > 0.0 ? normalize(n) : vec2(0.0);

      // Linse: kantene henter bilde litt lenger inn => lyset "bøyes"
      vec2 lensPx = fragCoord - n * m * roundedBox * LENS_MULTIPLIER * uLens;
      vec2 lens = lensPx / iResolution.xy;

      vec4 color = vec4(0.0);
      float total = 0.0;
      float stepPx = uSampleOffset * (4.0 / uRange);
      for (float x = -4.0; x <= 4.0; x++) {
        for (float y = -4.0; y <= 4.0; y++) {
          if (abs(x) > uRange || abs(y) > uRange) continue;
          vec2 offset = vec2(x, y) * stepPx / iResolution.xy;
          color += texture2D(iChannel0, offset + lens);
          total += 1.0;
        }
      }
      color /= total;
      color.rgb = mix(color.rgb, uTint.rgb, uTint.a);

      float my = p.y / B.w * GRADIENT_RANGE;
      float gradient = clamp((clamp(my, 0.0, GRADIENT_RANGE) + GRADIENT_OFFSET) / 2.0, 0.0, 1.0) +
        clamp((clamp(-my, GRADIENT_EXTREME, GRADIENT_RANGE) * rb3 + GRADIENT_OFFSET) / 2.0, 0.0, 1.0);
      vec4 lighting = clamp(color + vec4(rb1) * gradient + vec4(rb2) * LIGHTING_INTENSITY, 0.0, 1.0);

      gl_FragColor = vec4(mix(base, lighting, transition).rgb, 1.0);
    }`;

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(s));
      $('nogl').hidden = false;
      $('nogl').textContent = 'Shader-feil: ' + gl.getShaderInfoLog(s);
    }
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }
  const scene = program(VS_SCENE, FS_SCENE);
  const glass = program(VS_FULL, FS_GLASS);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function makeTex() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // Scene-bufferet som glasset leser fra
  const fbo = gl.createFramebuffer();
  const fboTex = makeTex();
  let dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    layout();
  }

  // ---------- Tegning av motivene (Canvas 2D) ----------
  const images = {};
  function getImg(url) {
    if (!images[url]) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        sections.forEach((s) => { if (s.el.dataset.img === url) dropTex(s); });
        kick();
      };
      img.src = url;
      images[url] = img;
    }
    return images[url];
  }

  function radial(c, cx, cy, rx, ry, rgb, a, stop) {
    c.save();
    c.translate(cx, cy);
    c.scale(1, ry / rx);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(stop, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(-rx * 2, -rx * 2, rx * 4, rx * 4);
    c.restore();
  }
  function bands(c, w, h, angle, size, colors) {
    const L = Math.hypot(w, h);
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(angle);
    let i = 0;
    for (let x = -L; x < L; x += size, i++) {
      c.fillStyle = colors[i % colors.length];
      c.fillRect(x, -L, size + 0.6, L * 2);
    }
    c.restore();
  }
  function disc(c, x, y, r, color) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = color; c.fill(); }
  function ring(c, x, y, r, lw, color) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.lineWidth = lw; c.strokeStyle = color; c.stroke(); }

  const MOTIFS = {
    aurora(c, w, h) {
      c.fillStyle = '#07101f'; c.fillRect(0, 0, w, h);
      radial(c, 0.6 * w, 0.9 * h, 0.7 * w, 0.6 * h, '0,194,255', 0.67, 0.7);
      radial(c, 0.8 * w, 0.2 * h, 0.5 * w, 0.6 * h, '122,92,255', 0.8, 0.7);
      radial(c, 0.2 * w, 0.3 * h, 0.6 * w, 0.5 * h, '0,255,163', 0.67, 0.7);
    },
    stripesDiag(c, w, h) { bands(c, w, h, Math.PI / 4, 28, ['#ff3b6b', '#ffd60a', '#0a84ff']); },
    stripesThin(c, w, h) { bands(c, w, h, -Math.PI / 4, 6, ['#111', '#fff']); },
    stripesH(c, w, h) {
      const cols = ['#30d158', '#0b3d1f', '#e8ffe9'];
      for (let y = h, i = 0; y > -22; y -= 22, i++) { c.fillStyle = cols[i % 3]; c.fillRect(0, y - 22, w, 22.6); }
    },
    circles(c, w, h) {
      const cols = ['#bf5af2', '#ffffff', '#ff9f0a'];
      const n = Math.ceil(Math.hypot(w / 2, h / 2) / 18);
      for (let k = n; k >= 1; k--) disc(c, w / 2, h / 2, k * 18, cols[(k - 1) % 3]);
    },
    dots(c, w, h) {
      c.fillStyle = '#14213d'; c.fillRect(0, 0, w, h);
      for (let y = 0; y <= h + 36; y += 36) for (let x = 0; x <= w + 36; x += 36) {
        disc(c, x, y, 9.5, '#ff3b6b');
        disc(c, x + 18, y + 18, 9.5, '#ffd60a');
      }
    },
    conic(c, w, h) {
      const g = c.createConicGradient(-Math.PI / 2, w / 2, h / 2);
      ['red', 'orange', 'yellow', 'lime', 'cyan', 'blue', 'magenta', 'red'].forEach((col, i) => g.addColorStop(i / 7, col));
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    },
    checker(c, w, h) {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#000';
      for (let y = 0, j = 0; y < h; y += 30, j++) for (let x = 0, i = 0; x < w; x += 30, i++) if ((i + j) % 2 === 1) c.fillRect(x, y, 30, 30);
    },
    blobs(c, w, h) {
      c.fillStyle = '#f2f2f7'; c.fillRect(0, 0, w, h);
      disc(c, 0.9 * w, 0.85 * h, 40, '#34c759');
      disc(c, 0.4 * w, 0.8 * h, 70, '#ffcc00');
      disc(c, 0.75 * w, 0.35 * h, 90, '#5ac8fa');
      disc(c, 0.15 * w, 0.25 * h, 60, '#ff2d55');
    },
    waves(c, w, h) {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#002147'); g.addColorStop(1, '#0a3d91');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#0a84ff'; c.lineWidth = 10;
      for (let y = 0; y < h; y += 40) for (let x = 0; x < w; x += 60) {
        c.beginPath(); c.arc(x + 30, y, 25.5, 0, Math.PI); c.stroke();
      }
    },
    zigzag(c, w, h) {
      c.fillStyle = '#3a0ca3'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#ff9f0a'; c.lineWidth = 14; c.lineJoin = 'miter';
      for (let y = 10; y < h + 40; y += 44) {
        c.beginPath();
        for (let x = -30, k = 0; x <= w + 30; x += 30, k++) c.lineTo(x, y + (k % 2 ? 22 : 0));
        c.stroke();
      }
    },
    sunset(c, w, h) {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#2b1055'); g.addColorStop(0.5, '#d53369'); g.addColorStop(1, '#fbb03b');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    },
    rings(c, w, h) {
      c.fillStyle = '#1c1c1e'; c.fillRect(0, 0, w, h);
      ring(c, 0.85 * w, 0.2 * h, 19, 6, '#30d158');
      ring(c, 0.45 * w, 0.85 * h, 23.5, 5, '#ffd60a');
      ring(c, 0.7 * w, 0.6 * h, 55.5, 9, '#ff3b6b');
      ring(c, 0.2 * w, 0.3 * h, 33.5, 5, '#fff');
    },
    gridLines(c, w, h) {
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#0f766e'); g.addColorStop(1, '#134e4a');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,0.33)';
      for (let x = 0; x < w; x += 24) c.fillRect(x, 0, 1, h);
      for (let y = 0; y < h; y += 24) c.fillRect(0, y, w, 1);
    },
    neon(c, w, h) {
      c.fillStyle = '#05010d'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#faff00'; c.fillRect(0, h * 0.68, w, h * 0.02);
      c.fillStyle = '#ff00e6'; c.fillRect(w * 0.46, 0, w * 0.02, h);
      c.fillStyle = '#00fff0'; c.fillRect(w * 0.70, 0, w * 0.02, h);
    },
    white(c, w, h) { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); },
    black(c, w, h) { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); },
    photo(c, w, h, el) {
      c.fillStyle = '#333'; c.fillRect(0, 0, w, h);
      const img = getImg(el.dataset.img);
      if (img.complete && img.naturalWidth) {
        const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
        const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
        c.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
      }
    },
  };

  const isTransparent = (col) => col === 'transparent' || /rgba\(.*,\s*0\)$/.test(col);
  function rrect(c, x, y, w, h, r) {
    c.beginPath();
    c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  }

  // Tegner tekst for et element på samme sted som i HTML-layouten
  function drawText(c, el, ox, oy) {
    let text = '';
    el.childNodes.forEach((n) => { if (n.nodeType === 3) text += n.textContent; });
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight), pt = parseFloat(cs.paddingTop);
    const fs = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === 'normal' ? fs * 1.2 : parseFloat(cs.lineHeight);
    const maxW = r.width - pl - pr + 1;
    c.font = `${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
    c.fillStyle = cs.color;
    c.textBaseline = 'middle';
    const center = cs.textAlign === 'center';
    c.textAlign = center ? 'center' : 'left';
    const x = r.left - ox + (center ? r.width / 2 : pl);
    let y = r.top - oy + pt + lh / 2;
    if (cs.textShadow !== 'none') { c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 8; c.shadowOffsetY = 1; }
    const words = text.split(' ');
    let line = '';
    for (const wd of words) {
      const test = line ? line + ' ' + wd : wd;
      if (line && c.measureText(test).width > maxW) { c.fillText(line, x, y); y += lh; line = wd; }
      else line = test;
    }
    if (line) c.fillText(line, x, y);
    c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
  }

  function paintSection(c, s) {
    const el = s.el, w = s.w, h = s.h;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    c.save();
    if (radius) { rrect(c, 0, 0, w, h, radius); c.clip(); }
    const motif = MOTIFS[el.dataset.m];
    if (motif) motif(c, w, h, el);
    else if (!isTransparent(cs.backgroundColor)) { c.fillStyle = cs.backgroundColor; c.fillRect(0, 0, w, h); }
    c.restore();

    drawText(c, el, r.left, r.top);
    el.querySelectorAll('*').forEach((child) => {
      const ccs = getComputedStyle(child);
      const cr = child.getBoundingClientRect();
      if (!isTransparent(ccs.backgroundColor)) {
        c.fillStyle = ccs.backgroundColor;
        rrect(c, cr.left - r.left, cr.top - r.top, cr.width, cr.height, parseFloat(ccs.borderTopLeftRadius) || 0);
        c.fill();
      }
      drawText(c, child, r.left, r.top);
    });
  }

  // ---------- Seksjoner og teksturer ----------
  let sections = [];
  const off = document.createElement('canvas');
  const octx = off.getContext('2d');

  function layout() {
    const sy = window.scrollY;
    const els = [...document.querySelectorAll('#feed > section')];
    sections = els.map((el) => {
      const r = el.getBoundingClientRect();
      let s = sections.find((o) => o.el === el);
      if (!s) s = { el, tex: null };
      if (s.tex && (Math.abs(s.w - r.width) > 0.5 || Math.abs(s.h - r.height) > 0.5)) dropTex(s);
      s.top = r.top + sy; s.left = r.left; s.w = r.width; s.h = r.height;
      return s;
    });
    kick();
  }

  function dropTex(s) { if (s.tex) { gl.deleteTexture(s.tex); s.tex = null; } }

  function buildTex(s) {
    off.width = Math.max(1, Math.ceil(s.w * dpr));
    off.height = Math.max(1, Math.ceil(s.h * dpr));
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, s.w, s.h);
    paintSection(octx, s);
    s.tex = makeTex();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off);
  }

  // ---------- Glassformer fra HTML ----------
  const glassEls = [...document.querySelectorAll('.glass')];
  const boxData = new Float32Array(MAX_BOXES * 4);
  const radData = new Float32Array(MAX_BOXES);
  function collectBoxes() {
    const H = canvas.height;
    let n = 0;
    for (const el of glassEls) {
      if (n >= MAX_BOXES) break;
      if (el.getClientRects().length === 0) continue; // skjult
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const hw = (r.width / 2) * dpr, hh = (r.height / 2) * dpr;
      boxData[n * 4] = (r.left + r.width / 2) * dpr;
      boxData[n * 4 + 1] = H - (r.top + r.height / 2) * dpr;
      boxData[n * 4 + 2] = hw;
      boxData[n * 4 + 3] = hh;
      radData[n] = Math.min(parseFloat(el.dataset.r || '999') * dpr, hw, hh);
      n++;
    }
    return n;
  }

  // ---------- Tegning ----------
  let raf = 0, keepUntil = 0;
  function kick(ms = 450) {
    keepUntil = Math.max(keepUntil, performance.now() + ms);
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    countFrame(now);
    const W = canvas.width, H = canvas.height;
    const vw = innerWidth, vh = innerHeight, sy = window.scrollY;

    // Lag teksturer for det som er synlig (og litt foran), fjern det som er langt unna
    let prefetched = 0;
    for (const s of sections) {
      const y = s.top - sy;
      const visible = y < vh && y + s.h > 0;
      const near = y < vh * 2.5 && y + s.h > -vh * 1.5;
      const far = y > vh * 5 || y + s.h < -vh * 4;
      if (!s.tex && (visible || (near && prefetched++ < 1))) buildTex(s);
      else if (s.tex && far) dropTex(s);
    }

    // Pass 1: sett sammen scenen
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(13 / 255, 13 / 255, 18 / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(scene.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(scene.u.uView, vw, vh);
    gl.uniform1i(scene.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const s of sections) {
      const y = s.top - sy;
      if (!s.tex || y >= vh || y + s.h <= 0) continue;
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.uniform4f(scene.u.uRect, s.left, y, s.w, s.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);

    // Pass 2: glasset
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(glass.p);
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    const n = collectBoxes();
    const u = glass.u;
    gl.uniform2f(u.iResolution, W, H);
    gl.uniform1i(u.iChannel0, 0);
    gl.uniform4fv(u.uBox, boxData);
    gl.uniform1fv(u.uRad, radData);
    gl.uniform1i(u.uCount, n);
    gl.uniform1f(u.uLens, opt.lens);
    gl.uniform1f(u.uSampleOffset, (opt.blur / 8) * dpr);
    gl.uniform1f(u.uRange, opt.quality);
    gl.uniform4fv(u.uTint, TINTS[opt.tone]);
    gl.uniform1f(u.uScale, dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (performance.now() < keepUntil) raf = requestAnimationFrame(frame);
  }

  // ---------- Hendelser ----------
  window.addEventListener('scroll', () => kick(), { passive: true });
  window.addEventListener('resize', resize);
  window.addEventListener('pointerdown', () => kick(800), { passive: true });
  window.addEventListener('pointerup', () => kick(800), { passive: true });
  new ResizeObserver(() => layout()).observe($('feed'));

  // Dra glassboblen med fingeren
  const bubble = $('bubble');
  let drag = null;
  bubble.addEventListener('pointerdown', (e) => {
    const r = bubble.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    bubble.setPointerCapture(e.pointerId);
  });
  bubble.addEventListener('pointermove', (e) => {
    if (!drag) return;
    bubble.style.left = e.clientX - drag.dx + 'px';
    bubble.style.top = e.clientY - drag.dy + 'px';
    kick(300);
  });
  bubble.addEventListener('pointerup', () => { drag = null; });
  bubble.addEventListener('pointercancel', () => { drag = null; });

  resize();
})();
