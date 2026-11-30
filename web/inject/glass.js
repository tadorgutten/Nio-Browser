// =========================================================
// Nio Browser – glasslaget som legges INN i hver nettside.
//
// Dette er "lg__effect"-laget fra stil 4 (Liquid Glass UI): backdrop-filter
// blur + SVG-forvrengning (feTurbulence + feDisplacementMap). Det må ligge i
// selve nettsiden for at backdrop-filter skal se innholdet under seg.
// Tint, glans og knapper tegnes av baren (bar.html) som ligger oppå.
//
// Android kaller: (denne funksjonen)({ rects, vw, offsetY, blur, distortion, saturate })
// =========================================================
(function (cfg) {
  var ID = '__nio_glass';
  var FILTER = '__nio_glass_distortion';
  var NS = 'http://www.w3.org/2000/svg';
  var doc = document;
  if (!doc.documentElement) return;

  function css(el, props) {
    for (var k in props) el.style.setProperty(k, props[k], 'important');
  }
  function svgEl(tag, attrs, parent) {
    var e = doc.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  var root = doc.getElementById(ID);
  if (!root || root.parentNode !== doc.documentElement) {
    if (root) root.remove();
    root = doc.createElement('div');
    root.id = ID;
    root.setAttribute('aria-hidden', 'true');
    css(root, {
      position: 'fixed', left: '0', top: '0', width: '0', height: '0',
      margin: '0', padding: '0', border: '0', 'pointer-events': 'none',
      'z-index': '2147483647', display: 'block', overflow: 'visible',
      transform: 'none', filter: 'none', opacity: '1', visibility: 'visible',
    });

    // Samme SVG-filter som i stil 4 (LiquidGlassFilter)
    var svg = svgEl('svg', { width: '0', height: '0', 'aria-hidden': 'true' }, root);
    css(svg, { position: 'absolute', width: '0', height: '0', overflow: 'hidden' });
    var f = svgEl('filter', { id: FILTER, x: '0%', y: '0%', width: '100%', height: '100%', filterUnits: 'objectBoundingBox' }, svg);
    svgEl('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.01 0.01', numOctaves: '1', seed: '5', result: 'turbulence' }, f);
    // (Lys-effekten fra stil 4 ble aldri brukt i sluttbildet, så den er fjernet – samme utseende, mye mindre arbeid)
    svgEl('feGaussianBlur', { in: 'turbulence', stdDeviation: '3', result: 'softMap' }, f);
    svgEl('feDisplacementMap', { id: FILTER + '_map', in: 'SourceGraphic', in2: 'softMap', scale: '150', xChannelSelector: 'R', yChannelSelector: 'G' }, f);

    doc.documentElement.appendChild(root);

    var vv = window.visualViewport;
    var relayout = function () { if (window.__nioGlassLayout) window.__nioGlassLayout(); };
    if (vv) { vv.addEventListener('resize', relayout); vv.addEventListener('scroll', relayout); }
    window.addEventListener('resize', relayout);
  }

  var EASE = 'cubic-bezier(0.25, 1, 0.4, 1)';   // samme kurve som baren (--ease-soft)
  window.__nioGlassCfg = cfg;

  function makeEl() {
    // Faste egenskaper settes én gang; etterpå endres bare det som faktisk endrer seg
    var el = doc.createElement('div');
    css(el, {
      position: 'fixed', display: 'block', left: '0', top: '0', margin: '0', padding: '0', border: '0',
      overflow: 'hidden', isolation: 'isolate', background: 'transparent', 'box-shadow': 'none',
      opacity: '1', 'pointer-events': 'none', 'will-change': 'transform', transition: 'none',
    });
    el.__nio = {};
    return el;
  }
  function set(el, k, v) {
    if (el.__nio[k] === v) return;
    el.__nio[k] = v;
    el.style.setProperty(k, v, 'important');
    if (k === 'backdrop-filter') el.style.setProperty('-webkit-backdrop-filter', v, 'important');
  }
  // Glasset er en fast flate (boksen B). Formen som vises (S) lages med clip-path, så når baren
  // blir større eller mindre klippes bare flaten – glasset og forvrengningen regnes ikke ut på nytt
  // for en ny størrelse, og det er glass hele veien.
  function place(el, B) {
    set(el, 'width', B.w + 'px'); set(el, 'height', B.h + 'px');
    set(el, 'transform', 'translate3d(' + B.x + 'px,' + B.y + 'px,0)');
    el.__nio.B = B;
  }
  // Samme kurve som baren: cubic-bezier(0.25, 1, 0.4, 1)
  function ease(t) {
    var lo = 0, hi = 1, x1 = 0.25, y1 = 1, x2 = 0.4, y2 = 1, u = t;
    for (var i = 0; i < 20; i++) {
      u = (lo + hi) / 2;
      var x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
      if (x < t) lo = u; else hi = u;
    }
    return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  }
  // Klippet animeres her, bilde for bilde. (En CSS-animasjon av clip-path sendes til skjermkortet,
  // og der ignoreres klippet på glass med blur – da vises hele flaten som en firkant underveis.)
  function tweenClip(el, B, a, b, ms) {
    var t0 = performance.now(), id = {};
    el.__nioA = id;
    function step(now) {
      if (el.__nioA !== id) return;
      var t = Math.min(1, (now - t0) / ms), k = ease(t);
      var s = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k, r: a.r + (b.r - a.r) * k };
      el.style.setProperty('clip-path', inset(B, s), 'important');
      if (t < 1) requestAnimationFrame(step); else { el.__nioA = null; el.__nio['clip-path'] = inset(B, b); }
    }
    requestAnimationFrame(step);
  }
  function inset(B, s) {
    return 'inset(' + (s.y - B.y) + 'px ' + (B.x + B.w - s.x - s.w) + 'px ' + (B.y + B.h - s.y - s.h) + 'px ' + (s.x - B.x) + 'px round ' + s.r + 'px)';
  }
  function contains(B, s) { return B && s.x >= B.x - 0.5 && s.y >= B.y - 0.5 && s.x + s.w <= B.x + B.w + 0.5 && s.y + s.h <= B.y + B.h + 0.5; }
  function same(a, b) { return a && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.r === b.r; }

  window.__nioGlassLayout = function (anim) {
    var c = window.__nioGlassCfg;
    if (!c) return;
    anim = anim | 0;
    var vv = window.visualViewport;
    var vvW = vv ? vv.width : window.innerWidth;
    var k = c.vw > 0 ? vvW / c.vw : 1;           // CSS-piksler i siden per piksel i baren
    var ox = vv ? vv.offsetLeft : 0, oy = vv ? vv.offsetTop : 0;

    var map = doc.getElementById(FILTER + '_map');
    var sc = String(c.distortion * k);
    if (map && map.getAttribute('scale') !== sc) map.setAttribute('scale', sc);

    var kids = [];
    for (var n = root.firstChild; n; n = n.nextSibling) if (n.nodeName === 'DIV' && !n.__gone) kids.push(n);
    for (var i = 0; i < c.rects.length; i++) {
      var r = c.rects[i];
      var s = { x: ox + r[0] * k, y: oy + (r[1] - c.offsetY) * k, w: r[2] * k, h: r[3] * k, r: r[4] * k };
      var el = kids[i], isNew = !el;
      if (isNew) { el = makeEl(); root.appendChild(el); }
      set(el, 'backdrop-filter', 'blur(' + ((r[5] || c.blur) * k) + 'px) saturate(' + c.saturate + '%)');
      set(el, 'filter', c.distortion > 0 && !r[6] ? 'url(#' + FILTER + ')' : 'none');   // r[6]: bare blur
      var last = el.__nio, old = last.S;
      if (same(old, s)) continue;
      last.S = s;
      el.__nioA = null;

      if (isNew || !anim || !old) {
        // Ingen animasjon: flaten er nøyaktig formen
        if (!contains(last.B, s) || !anim) place(el, { x: s.x, y: s.y, w: s.w, h: s.h });
        set(el, 'clip-path', inset(last.B, s));
        if (isNew && anim) { try { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: anim }); } catch (e) {} }
        continue;
      }
      // Med animasjon: flaten må dekke både gammel og ny form, så klippes den fra den ene til den andre
      if (!contains(last.B, s)) {
        var U = { x: Math.min(old.x, s.x), y: Math.min(old.y, s.y) };
        U.w = Math.max(old.x + old.w, s.x + s.w) - U.x; U.h = Math.max(old.y + old.h, s.y + s.h) - U.y;
        place(el, U);
      }
      el.style.setProperty('clip-path', inset(last.B, old), 'important');
      el.__nio['clip-path'] = '';
      tweenClip(el, last.B, old, s, anim);
    }
    for (var j = c.rects.length; j < kids.length; j++) {
      var gone = kids[j];
      if (!anim) { gone.remove(); continue; }
      gone.__gone = true;
      try { gone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: anim, fill: 'forwards' }); } catch (e) {}
      setTimeout((function (g) { return function () { g.remove(); }; })(gone), anim + 50);
    }
  };
  // Raske oppdateringer fra Android uten å sende hele denne filen på nytt.
  // Svarer 0 hvis glasset er borte (ny side), så Android legger det inn igjen.
  window.__nioGlassSet = function (c2) {
    if (!doc.getElementById(ID)) return 0;
    window.__nioGlassCfg = c2;
    window.__nioGlassLayout(c2.anim);
    return 1;
  };
  window.__nioGlassLayout(cfg.anim);

  // ---------- Hvor lyst er det under baren? ----------
  // Ser på bakgrunnsfargen til elementene der baren ligger. Svarer med et tall
  // fra 0 (svart) til 1 (hvitt), eller -1 hvis det ikke går å avgjøre (f.eks. et bilde).
  window.__nioTone = function () {
    var c = window.__nioGlassCfg;
    if (!c || !c.rects.length) return -1;
    var r = c.rects[0];
    var vv = window.visualViewport;
    var k = c.vw > 0 ? (vv ? vv.width : window.innerWidth) / c.vw : 1;
    var y = (r[1] + r[3] / 2 - c.offsetY) * k;
    var xs = [0.2, 0.5, 0.8];
    var total = 0, n = 0;
    function parse(col) {
      var m = /rgba?\(([^)]+)\)/.exec(col || '');
      if (!m) return null;
      var p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    function lum(c) { return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; }
    for (var i = 0; i < xs.length; i++) {
      var x = (r[0] + r[2] * xs[i]) * k;
      var els = doc.elementsFromPoint(x, y);
      var found = -1;
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        if (el === root || root.contains(el)) continue;
        var tag = el.tagName;
        if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'IFRAME') { found = -2; break; }
        var col = parse(getComputedStyle(el).backgroundColor);
        if (col && col.a > 0.5) { found = lum(col); break; }
      }
      if (found === -1) {
        var bc = parse(getComputedStyle(doc.body || doc.documentElement).backgroundColor);
        var hc = parse(getComputedStyle(doc.documentElement).backgroundColor);
        var pick = bc && bc.a > 0.5 ? bc : hc && hc.a > 0.5 ? hc : null;
        // Ingen farge satt: nettleseren tegner hvitt (eller mørkt i mørk modus)
        found = pick ? lum(pick) : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches &&
          getComputedStyle(doc.documentElement).colorScheme.indexOf('dark') >= 0 ? 0.1 : 1);
      }
      if (found >= 0) { total += found; n++; }
    }
    return n ? total / n : -1;
  };
})
