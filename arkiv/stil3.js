// =========================================================
// Stil 3 – lydreaktivt vann
// Samme shader og vannsimulering som originalen, men skrevet i ren WebGL2
// (uten three.js og Tweakpane), så alt ligger i appen og ikke må lastes ned.
// =========================================================
(function () {
  const $ = (id) => document.getElementById(id);

  const canvas = $('gl');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    $('nogl').hidden = false;
    $('nogl').textContent = 'WebGL2 er ikke tilgjengelig på denne enheten.';
    return;
  }

  // ---------- Lyd ----------
  let isPlaying = false;
  let audioContext = null, analyser = null, dataArray = null, source = null;
  const audioLevels = { bassLevel: 0, midLevel: 0, trebleLevel: 0, overallLevel: 0 };

  const audio = new Audio();
  audio.crossOrigin = 'anonymous';
  audio.src = 'https://assets.codepen.io/7558/xor-is-epic-1446.mp3';
  audio.preload = 'auto';
  audio.volume = 1.0;
  audio.addEventListener('ended', () => { if (isPlaying) { audio.currentTime = 0; audio.play(); } });
  audio.load();

  function initAudioAnalysis() {
    try {
      if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.8;
        dataArray = new Uint8Array(analyser.frequencyBinCount);
        source = audioContext.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(audioContext.destination);
      }
      if (audioContext.state === 'suspended') audioContext.resume();
    } catch (e) {
      analyser = null; dataArray = null;
    }
  }

  // ---------- Vann ----------
  const waterSettings = {
    resolution: 256, damping: 0.913, tension: 0.02,
    rippleStrength: 0.2, mouseIntensity: 1.2, clickIntensity: 3.0,
    rippleRadius: 8, splatForce: 50000, splatThickness: 0.1,
    vorticityInfluence: 0.2, swirlIntensity: 0.2, pressure: 0.3,
    velocityDissipation: 0.08, densityDissipation: 1.0, displacementScale: 0.01,
  };
  const resolution = waterSettings.resolution;
  const waterBuffers = {
    current: new Float32Array(resolution * resolution),
    previous: new Float32Array(resolution * resolution),
    velocity: new Float32Array(resolution * resolution * 2),
    vorticity: new Float32Array(resolution * resolution),
    pressure: new Float32Array(resolution * resolution),
  };

  const colorPresets = {
    'Electric Blue': { color1: [0.0, 0.5, 1.0], color2: [0.0, 0.8, 1.0], color3: [0.2, 0.3, 1.0], background: [0.0, 0.05, 0.1] },
    'Neon Pink': { color1: [1.0, 0.0, 0.5], color2: [1.0, 0.3, 0.7], color3: [0.9, 0.1, 0.6], background: [0.1, 0.0, 0.05] },
    'Cyber Green': { color1: [0.0, 1.0, 0.3], color2: [0.2, 0.9, 0.1], color3: [0.0, 0.8, 0.2], background: [0.0, 0.1, 0.02] },
    'Golden Hour': { color1: [1.0, 0.7, 0.2], color2: [1.0, 0.9, 0.3], color3: [0.9, 0.6, 0.1], background: [0.1, 0.05, 0.0] },
    'Deep Purple': { color1: [0.6, 0.2, 1.0], color2: [0.8, 0.4, 0.9], color3: [0.4, 0.1, 0.7], background: [0.05, 0.0, 0.1] },
    'Ice White': { color1: [1.0, 1.0, 1.0], color2: [0.9, 0.95, 1.0], color3: [0.8, 0.9, 1.0], background: [0.02, 0.02, 0.05] },
    'Pure Monochrome': { color1: [1.0, 1.0, 1.0], color2: [1.0, 1.0, 1.0], color3: [1.0, 1.0, 1.0], background: [0.0, 0.0, 0.0] },
  };

  const settings = {
    preset: 'Ice White', animationSpeed: 1.3, waterStrength: 0.55,
    mouseIntensity: 1.2, clickIntensity: 3.0, rippleStrength: 0.5,
    damping: 0.913, showText: true, audioVolume: 1.0,
    impactForce: 50000, rippleSize: 0.1, swirlingMotion: 0.2,
    spiralIntensity: 0.2, fluidPressure: 0.3, motionDecay: 0.08,
    rippleDecay: 1.0, waveHeight: 0.01, audioReactivity: 1.0,
    bassResponse: 1.0, midResponse: 1.0, trebleResponse: 1.0,
  };

  // Verdiene shaderen bruker (tilsvarer material.uniforms i originalen)
  const U = {
    u_time: 0, u_speed: 1.3,
    u_color1: [1, 1, 1], u_color2: [0.9, 0.95, 1], u_color3: [0.8, 0.9, 1], u_background: [0.02, 0.02, 0.05],
    u_waterStrength: 0.55, u_ripple_time: -10, u_ripple_position: [0.5, 0.5], u_ripple_strength: 0.5,
    u_showText: true, u_isMonochrome: false,
    u_audioLow: 0, u_audioMid: 0, u_audioHigh: 0, u_audioOverall: 0, u_audioReactivity: 1,
  };

  // ---------- Shadere ----------
  const vertexShader = `#version 300 es
    in vec2 aPos;
    void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const fragmentShader = `#version 300 es
    precision highp float;
    uniform float u_time;
    uniform vec2 u_resolution;
    uniform float u_dpr;
    uniform vec3 u_color1;
    uniform vec3 u_color2;
    uniform vec3 u_color3;
    uniform vec3 u_background;
    uniform float u_speed;
    uniform sampler2D u_waterTexture;
    uniform float u_waterStrength;
    uniform float u_ripple_time;
    uniform vec2 u_ripple_position;
    uniform float u_ripple_strength;
    uniform sampler2D u_textTexture;
    uniform bool u_showText;
    uniform bool u_isMonochrome;
    uniform float u_audioLow;
    uniform float u_audioMid;
    uniform float u_audioHigh;
    uniform float u_audioOverall;
    uniform float u_audioReactivity;
    out vec4 outColor;

    void main() {
      vec2 r = u_resolution;
      vec2 FC = gl_FragCoord.xy;
      vec2 uv = vec2(FC.x / r.x, 1.0 - FC.y / r.y);
      vec2 screenP = (FC.xy * 2.0 - r) / r.y;

      vec2 wCoord = vec2(FC.x / r.x, FC.y / r.y);
      float waterHeight = texture(u_waterTexture, wCoord).r;
      float waterInfluence = clamp(waterHeight * u_waterStrength, -0.5, 0.5);

      float baseRadius = 0.9;
      float audioPulse = u_audioOverall * u_audioReactivity * 0.1;
      float waterPulse = waterInfluence * 0.3;
      float circleRadius = baseRadius + audioPulse + waterPulse;

      float distFromCenter = length(screenP);
      float inCircle = smoothstep(circleRadius + 0.1, circleRadius - 0.1, distFromCenter);

      vec4 o = vec4(0.0);

      if (inCircle > 0.0) {
        vec2 p = screenP * 1.1;

        float rippleTime = u_time - u_ripple_time;
        vec2 ripplePos = u_ripple_position * r;
        float rippleDist = distance(FC.xy, ripplePos);

        float clickRipple = 0.0;
        if (rippleTime < 3.0 && rippleTime > 0.0) {
          float rippleRadius = rippleTime * 150.0 * u_dpr;
          float rippleWidth = 30.0 * u_dpr;
          float rippleDecay = 1.0 - rippleTime / 3.0;
          clickRipple = exp(-abs(rippleDist - rippleRadius) / rippleWidth) * rippleDecay * u_ripple_strength;
        }

        float totalWaterInfluence = clamp((waterInfluence + clickRipple * 0.1) * u_waterStrength, -0.8, 0.8);
        float audioInfluence = (u_audioLow * 0.3 + u_audioMid * 0.4 + u_audioHigh * 0.3) * u_audioReactivity;

        float angle = length(p) * 4.0 + audioInfluence * 2.0;
        mat2 R = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
        p *= R;

        float l = length(p) - 0.7 + totalWaterInfluence * 0.5 + audioInfluence * 0.2;
        float t = u_time * u_speed + totalWaterInfluence * 2.0 + audioInfluence * 1.5;
        float enhancedY = p.y + totalWaterInfluence * 0.3 + audioInfluence * 0.2;

        float pattern1 = 0.5 + 0.5 * tanh(0.1 / max(l / 0.1, -l) - sin(l + enhancedY * max(1.0, -l / 0.1) + t));
        float pattern2 = 0.5 + 0.5 * tanh(0.1 / max(l / 0.1, -l) - sin(l + enhancedY * max(1.0, -l / 0.1) + t + 1.0));
        float pattern3 = 0.5 + 0.5 * tanh(0.1 / max(l / 0.1, -l) - sin(l + enhancedY * max(1.0, -l / 0.1) + t + 2.0));

        float intensity = 1.0 + totalWaterInfluence * 0.5 + audioInfluence * 0.3;

        if (u_isMonochrome) {
          float mono = (pattern1 + pattern2 + pattern3) / 3.0 * intensity;
          o = vec4(mono, mono, mono, inCircle);
        } else {
          o.r = pattern1 * u_color1.r * intensity;
          o.g = pattern2 * u_color2.g * intensity;
          o.b = pattern3 * u_color3.b * intensity;
          o.a = inCircle;
        }
      }

      vec3 bgColor = u_isMonochrome ? vec3(0.0) : u_background;
      vec3 finalColor = mix(bgColor, o.rgb, o.a);

      if (u_showText) {
        vec2 waterCoords = vec2(FC.x / r.x, FC.y / r.y);
        float stepSize = 1.0 / r.x;
        vec2 waterGrad = clamp(vec2(
          texture(u_waterTexture, vec2(waterCoords.x + stepSize, waterCoords.y)).r -
          texture(u_waterTexture, vec2(waterCoords.x - stepSize, waterCoords.y)).r,
          texture(u_waterTexture, vec2(waterCoords.x, waterCoords.y + stepSize)).r -
          texture(u_waterTexture, vec2(waterCoords.x, waterCoords.y - stepSize)).r
        ) * u_waterStrength, -0.1, 0.1);

        vec2 textDistortedUV = uv + waterGrad * 0.15;
        vec4 textColor = texture(u_textTexture, textDistortedUV);

        if (u_isMonochrome) {
          float textLum = dot(textColor.rgb, vec3(0.299, 0.587, 0.114));
          textColor = vec4(textLum, textLum, textLum, textColor.a);
        }
        finalColor = mix(finalColor, textColor.rgb, textColor.a);
      }

      outColor = vec4(finalColor, 1.0);
    }`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      $('nogl').hidden = false;
      $('nogl').textContent = 'Shader-feil: ' + gl.getShaderInfoLog(s);
    }
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertexShader));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragmentShader));
  gl.bindAttribLocation(prog, 0, 'aPos');
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const loc = {};
  for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(prog, i).name;
    loc[name] = gl.getUniformLocation(prog, name);
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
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

  // Vannteksturen (én float-kanal). R16F kan filtreres på alle WebGL2-mobiler.
  const waterTex = makeTex();
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, resolution, resolution, 0, gl.RED, gl.FLOAT, waterBuffers.current);

  const textTex = makeTex();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  // ---------- Tekst ----------
  function createTextTexture() {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = width * dpr;
    c.height = height * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const scale = Math.max(0.4, Math.min(1.2, width / 1920));
    const paragraphSize = Math.max(16, Math.min(28, 22 * scale));
    const paragraphText =
      "Love is the one thing we're capable of perceiving that transcends\ndimensions of time and space. Through the tesseract, we glimpse\nthe fourth dimension where past, present, and future converge.\nWe are not bound by linear time—we are its architects.";

    ctx.font = `400 ${paragraphSize}px "GT Standard", Arial, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // På en smal mobilskjerm brytes linjene på nytt så teksten får plass
    const maxW = width * 0.88;
    let lines = paragraphText.split('\n');
    if (lines.some((l) => ctx.measureText(l).width > maxW)) {
      const words = paragraphText.replace(/\n/g, ' ').split(' ');
      lines = [];
      let line = '';
      for (const w of words) {
        const test = line ? line + ' ' + w : w;
        if (line && ctx.measureText(test).width > maxW) { lines.push(line); line = w; } else line = test;
      }
      if (line) lines.push(line);
    }

    const lineHeight = paragraphSize * 1.3;
    const totalTextHeight = lines.length * lineHeight;
    const startY = height / 2 - totalTextHeight / 2 + lineHeight / 2;
    lines.forEach((line, i) => ctx.fillText(line, width / 2, startY + i * lineHeight));
    return c;
  }

  function setupTextTexture() {
    const upload = () => {
      gl.bindTexture(gl.TEXTURE_2D, textTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, createTextTexture());
    };
    upload(); // med reserveskrift med en gang
    Promise.all([
      document.fonts.load('bold 80px "GT Standard"'),
      document.fonts.load('400 24px "GT Standard"'),
    ]).then(() => setTimeout(upload, 100)).catch(() => setTimeout(upload, 1000));
  }

  // ---------- Lydanalyse ----------
  function updateAudioAnalysis() {
    if (!(analyser && dataArray && isPlaying)) return;
    analyser.getByteFrequencyData(dataArray);
    const bassEnd = Math.floor(dataArray.length * 0.1);
    const midEnd = Math.floor(dataArray.length * 0.5);
    let bass = 0, mid = 0, treble = 0;
    for (let i = 0; i < bassEnd; i++) bass += dataArray[i];
    bass = (bass / bassEnd / 255) * settings.bassResponse;
    for (let i = bassEnd; i < midEnd; i++) mid += dataArray[i];
    mid = (mid / (midEnd - bassEnd) / 255) * settings.midResponse;
    for (let i = midEnd; i < dataArray.length; i++) treble += dataArray[i];
    treble = (treble / (dataArray.length - midEnd) / 255) * settings.trebleResponse;
    const overall = (bass + mid + treble) / 3;
    audioLevels.bassLevel = bass;
    audioLevels.midLevel = mid;
    audioLevels.trebleLevel = treble;
    audioLevels.overallLevel = overall;
    const s = 0.8;
    U.u_audioLow = U.u_audioLow * s + bass * (1 - s);
    U.u_audioMid = U.u_audioMid * s + mid * (1 - s);
    U.u_audioHigh = U.u_audioHigh * s + treble * (1 - s);
    U.u_audioOverall = U.u_audioOverall * s + overall * (1 - s);
  }

  // ---------- Vannsimulering (samme som originalen) ----------
  function updateWaterSimulation() {
    const { current, previous, velocity, vorticity } = waterBuffers;
    const { damping } = waterSettings;
    const safeTension = Math.min(waterSettings.tension, 0.05);
    const velocityDissipation = settings.motionDecay;
    const densityDissipation = settings.rippleDecay;
    const vorticityInfluence = Math.min(Math.max(settings.swirlingMotion, 0.0), 0.5);

    for (let i = 0; i < resolution * resolution * 2; i++) velocity[i] *= 1.0 - velocityDissipation;

    for (let i = 1; i < resolution - 1; i++) {
      for (let j = 1; j < resolution - 1; j++) {
        const index = i * resolution + j;
        vorticity[index] = (velocity[(index + 1) * 2 + 1] - velocity[(index - 1) * 2 + 1] -
          (velocity[(index + resolution) * 2] - velocity[(index - resolution) * 2])) * 0.5;
      }
    }

    if (vorticityInfluence > 0.001) {
      for (let i = 1; i < resolution - 1; i++) {
        for (let j = 1; j < resolution - 1; j++) {
          const index = i * resolution + j;
          const velIndex = index * 2;
          const gradX = (Math.abs(vorticity[index + 1]) - Math.abs(vorticity[index - 1])) * 0.5;
          const gradY = (Math.abs(vorticity[index + resolution]) - Math.abs(vorticity[index - resolution])) * 0.5;
          const length = Math.sqrt(gradX * gradX + gradY * gradY) + 1e-5;
          const safeVorticity = Math.max(-1.0, Math.min(1.0, vorticity[index]));
          velocity[velIndex] += Math.max(-0.1, Math.min(0.1, (gradY / length) * safeVorticity * vorticityInfluence * 0.1));
          velocity[velIndex + 1] += Math.max(-0.1, Math.min(0.1, (-gradX / length) * safeVorticity * vorticityInfluence * 0.1));
        }
      }
    }

    for (let i = 1; i < resolution - 1; i++) {
      for (let j = 1; j < resolution - 1; j++) {
        const index = i * resolution + j;
        const velIndex = index * 2;
        let v = (previous[index - resolution] + previous[index + resolution] + previous[index - 1] + previous[index + 1]) / 2 - current[index];
        v = v * damping + previous[index] * (1 - damping);
        v += (0 - previous[index]) * safeTension;
        const vx = velocity[velIndex], vy = velocity[velIndex + 1];
        v += Math.min(Math.sqrt(vx * vx + vy * vy) * settings.waveHeight, 0.1);
        v *= 1.0 - densityDissipation * 0.01;
        current[index] = Math.max(-2.0, Math.min(2.0, v));
      }
    }

    for (let i = 0; i < resolution; i++) {
      current[i] = 0; current[(resolution - 1) * resolution + i] = 0;
      velocity[i * 2] = 0; velocity[i * 2 + 1] = 0;
      velocity[((resolution - 1) * resolution + i) * 2] = 0; velocity[((resolution - 1) * resolution + i) * 2 + 1] = 0;
      current[i * resolution] = 0; current[i * resolution + (resolution - 1)] = 0;
      velocity[i * resolution * 2] = 0; velocity[i * resolution * 2 + 1] = 0;
      velocity[(i * resolution + (resolution - 1)) * 2] = 0; velocity[(i * resolution + (resolution - 1)) * 2 + 1] = 0;
    }

    [waterBuffers.current, waterBuffers.previous] = [waterBuffers.previous, waterBuffers.current];
    gl.bindTexture(gl.TEXTURE_2D, waterTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, resolution, resolution, gl.RED, gl.FLOAT, waterBuffers.current);
  }

  function addRipple(x, y, strength = 1.0) {
    const { rippleRadius } = waterSettings;
    const texX = Math.floor((x / window.innerWidth) * resolution);
    const texY = Math.floor((1.0 - y / window.innerHeight) * resolution);
    const radius = Math.max(rippleRadius, Math.floor(settings.rippleSize * resolution));
    const rippleStrength = strength * (settings.impactForce / 100000);
    const radiusSquared = radius * radius;
    for (let i = -radius; i <= radius; i++) {
      for (let j = -radius; j <= radius; j++) {
        const distSq = i * i + j * j;
        if (distSq > radiusSquared) continue;
        const posX = texX + i, posY = texY + j;
        if (posX < 0 || posX >= resolution || posY < 0 || posY >= resolution) continue;
        const index = posY * resolution + posX;
        const velIndex = index * 2;
        const dist = Math.sqrt(distSq);
        const falloff = 1.0 - dist / radius;
        const rippleValue = Math.cos((dist / radius) * Math.PI * 0.5) * rippleStrength * falloff;
        waterBuffers.previous[index] += rippleValue;
        const angle = Math.atan2(j, i);
        const vs = rippleValue * settings.spiralIntensity;
        waterBuffers.velocity[velIndex] += Math.cos(angle) * vs;
        waterBuffers.velocity[velIndex + 1] += Math.sin(angle) * vs;
        const sa = angle + Math.PI * 0.5;
        const ss = Math.min(vs * 0.3, 0.1);
        waterBuffers.velocity[velIndex] += Math.cos(sa) * ss;
        waterBuffers.velocity[velIndex + 1] += Math.sin(sa) * ss;
      }
    }
  }

  // ---------- Berøring ----------
  const startTime = performance.now();
  const elapsed = () => (performance.now() - startTime) / 1000;
  const lastPos = { x: 0, y: 0 };
  let throttle = 0;
  const isUI = (el) => !!(el && el.closest && el.closest('button, .panel, a, select, input'));

  window.addEventListener('touchstart', (e) => {
    if (isUI(e.target)) return;
    e.preventDefault();
    const t = e.touches[0];
    addRipple(t.clientX, t.clientY, waterSettings.clickIntensity);
    U.u_ripple_position = [t.clientX / window.innerWidth, 1.0 - t.clientY / window.innerHeight];
    U.u_ripple_time = elapsed();
    lastPos.x = t.clientX; lastPos.y = t.clientY;
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    if (isUI(e.target)) return;
    e.preventDefault();
    const t = e.touches[0];
    const now = performance.now();
    if (now - throttle < 8) return;
    throttle = now;
    const dx = t.clientX - lastPos.x, dy = t.clientY - lastPos.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > 1) {
      const velocityInfluence = Math.min(distance / 8 / 10, 2.0);
      const fluidIntensity = Math.min(distance / 20, 1.0) * velocityInfluence * waterSettings.mouseIntensity;
      addRipple(t.clientX + (Math.random() - 0.5) * 3, t.clientY + (Math.random() - 0.5) * 3, fluidIntensity * (Math.random() * 0.3 + 0.7));
      lastPos.x = t.clientX; lastPos.y = t.clientY;
    }
  }, { passive: false });

  // Mus (når siden åpnes på PC)
  window.addEventListener('mousemove', (e) => {
    const now = performance.now();
    if (now - throttle < 8) return;
    throttle = now;
    const dx = e.clientX - lastPos.x, dy = e.clientY - lastPos.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > 1) {
      const velocityInfluence = Math.min(distance / 8 / 10, 2.0);
      const fluidIntensity = Math.min(distance / 20, 1.0) * velocityInfluence * waterSettings.mouseIntensity;
      addRipple(e.clientX + (Math.random() - 0.5) * 3, e.clientY + (Math.random() - 0.5) * 3, fluidIntensity * (Math.random() * 0.3 + 0.7));
      lastPos.x = e.clientX; lastPos.y = e.clientY;
    }
  });
  window.addEventListener('mousedown', (e) => {
    if (isUI(e.target)) return;
    addRipple(e.clientX, e.clientY, waterSettings.clickIntensity);
    U.u_ripple_position = [e.clientX / window.innerWidth, 1.0 - e.clientY / window.innerHeight];
    U.u_ripple_time = elapsed();
  });

  // ---------- Innstillingspanel ----------
  const panel = $('panel');
  const hint = $('helpHint');
  function togglePanel(show) {
    panel.hidden = !show;
    hint.classList.toggle('hidden', show);
  }
  hint.addEventListener('click', () => togglePanel(true));
  $('closePanel').addEventListener('click', () => togglePanel(false));
  document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'h') togglePanel(panel.hidden); });

  function applyPreset(name) {
    const p = colorPresets[name];
    U.u_color1 = p.color1; U.u_color2 = p.color2; U.u_color3 = p.color3; U.u_background = p.background;
    U.u_isMonochrome = name === 'Pure Monochrome';
  }
  const presetSel = $('preset');
  Object.keys(colorPresets).forEach((k) => presetSel.add(new Option(k, k, false, k === settings.preset)));
  presetSel.addEventListener('change', () => { settings.preset = presetSel.value; applyPreset(presetSel.value); });

  const onChange = {
    animationSpeed: (v) => (U.u_speed = v),
    audioReactivity: (v) => (U.u_audioReactivity = v),
    waterStrength: (v) => { U.u_waterStrength = v; waterSettings.rippleStrength = v; },
    rippleStrength: (v) => (U.u_ripple_strength = v),
    mouseIntensity: (v) => (waterSettings.mouseIntensity = v),
    clickIntensity: (v) => (waterSettings.clickIntensity = v),
    audioVolume: (v) => (audio.volume = v),
  };
  document.querySelectorAll('input[data-key]').forEach((inp) => {
    const key = inp.dataset.key;
    const out = document.querySelector(`[data-out="${key}"]`);
    inp.value = settings[key];
    out.textContent = (+settings[key]).toFixed(2);
    inp.addEventListener('input', () => {
      const v = parseFloat(inp.value);
      settings[key] = v;
      out.textContent = v.toFixed(2);
      if (onChange[key]) onChange[key](v);
    });
  });
  $('showText').addEventListener('change', (e) => { settings.showText = e.target.checked; U.u_showText = e.target.checked; });

  const meters = [['mBass', 'bassLevel'], ['mMid', 'midLevel'], ['mTreble', 'trebleLevel'], ['mOverall', 'overallLevel']]
    .map(([id, key]) => [$(id), key]);

  // ---------- Play-knapp ----------
  const audioBtn = $('audioBtn');
  audioBtn.addEventListener('click', () => {
    if (!isPlaying) {
      initAudioAnalysis();
      audio.play().then(() => {
        isPlaying = true;
        audioBtn.textContent = '[ stop ]';
      }).catch(() => {
        audioBtn.textContent = '[ audio failed ]';
      });
    } else {
      audio.pause();
      audio.currentTime = 0;
      isPlaying = false;
      audioBtn.textContent = '[ play ]';
    }
  });

  // ---------- Størrelse ----------
  let dpr = 1;
  function onResize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    setupTextTexture();
  }
  window.addEventListener('resize', onResize);

  // ---------- Animasjon ----------
  let fpsFrames = 0, fpsLast = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    U.u_time = elapsed();
    updateAudioAnalysis();
    updateWaterSimulation();

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
    gl.uniform1f(loc.u_time, U.u_time);
    gl.uniform2f(loc.u_resolution, canvas.width, canvas.height);
    gl.uniform1f(loc.u_dpr, dpr);
    gl.uniform3fv(loc.u_color1, U.u_color1);
    gl.uniform3fv(loc.u_color2, U.u_color2);
    gl.uniform3fv(loc.u_color3, U.u_color3);
    gl.uniform3fv(loc.u_background, U.u_background);
    gl.uniform1f(loc.u_speed, U.u_speed);
    gl.uniform1f(loc.u_waterStrength, U.u_waterStrength);
    gl.uniform1f(loc.u_ripple_time, U.u_ripple_time);
    gl.uniform2fv(loc.u_ripple_position, U.u_ripple_position);
    gl.uniform1f(loc.u_ripple_strength, U.u_ripple_strength);
    gl.uniform1i(loc.u_showText, U.u_showText ? 1 : 0);
    gl.uniform1i(loc.u_isMonochrome, U.u_isMonochrome ? 1 : 0);
    gl.uniform1f(loc.u_audioLow, U.u_audioLow);
    gl.uniform1f(loc.u_audioMid, U.u_audioMid);
    gl.uniform1f(loc.u_audioHigh, U.u_audioHigh);
    gl.uniform1f(loc.u_audioOverall, U.u_audioOverall);
    gl.uniform1f(loc.u_audioReactivity, U.u_audioReactivity);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, waterTex);
    gl.uniform1i(loc.u_waterTexture, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, textTex);
    gl.uniform1i(loc.u_textTexture, 1);
    gl.activeTexture(gl.TEXTURE0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!panel.hidden) {
      for (const [el, key] of meters) el.style.width = Math.min(1, audioLevels[key]) * 100 + '%';
      fpsFrames++;
      if (now - fpsLast >= 500) {
        $('fps').textContent = Math.round((fpsFrames * 1000) / (now - fpsLast));
        fpsFrames = 0; fpsLast = now;
      }
    }
  }

  onResize();
  applyPreset(settings.preset);
  U.u_ripple_strength = settings.rippleStrength;
  U.u_waterStrength = settings.waterStrength;
  U.u_speed = settings.animationSpeed;
  U.u_audioReactivity = settings.audioReactivity;
  requestAnimationFrame(animate);

  setTimeout(() => addRipple(window.innerWidth / 2, window.innerHeight / 2, 1.5), 500);
})();
