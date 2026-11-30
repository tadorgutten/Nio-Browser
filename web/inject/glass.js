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
  // anim > 0: gli selv til de nye målene på anim ms (i stedet for at baren sender mål hvert bilde).
  // Forvrengningen er av mens glasset endrer størrelse – den er dyr å regne ut på nytt for hver størrelse.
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
    for (var n = root.firstChild; n; n = n.nextSibling) if (n.nodeName === 'DIV') kids.push(n);
    for (var i = 0; i < c.rects.length; i++) {
      var r = c.rects[i];
      var el = kids[i];
      var isNew = !el;
      if (isNew) {
        // Faste egenskaper settes én gang; bare posisjon og størrelse endres senere
        el = doc.createElement('div');
        css(el, {
          position: 'fixed', display: 'block', left: '0', top: '0', margin: '0', padding: '0', border: '0',
          overflow: 'hidden', isolation: 'isolate', background: 'transparent', 'box-shadow': 'none',
          opacity: anim ? '0' : '1', 'pointer-events': 'none', 'will-change': 'transform', transition: 'none',
        });
        root.appendChild(el);
      }
      var blur = (r[5] || c.blur) * k;
      var bf = 'blur(' + blur + 'px) saturate(' + c.saturate + '%)';
      var flt = c.distortion > 0 && !r[6] ? 'url(#' + FILTER + ')' : 'none';   // r[6]: bare blur, ingen forvrengning
      var w = (r[2] * k) + 'px', h = (r[3] * k) + 'px', rad = (r[4] * k) + 'px';
      var tr = 'translate3d(' + (ox + r[0] * k) + 'px,' + (oy + (r[1] - c.offsetY) * k) + 'px,0)';
      var last = el.__nio || (el.__nio = {});
      var moves = !isNew && (last.w !== w || last.h !== h || last.tr !== tr || last.rad !== rad);

      if (anim && moves) {
        el.style.setProperty('transition', 'width ' + anim + 'ms ' + EASE + ', height ' + anim + 'ms ' + EASE +
          ', transform ' + anim + 'ms ' + EASE + ', border-radius ' + anim + 'ms ' + EASE, 'important');
        last.anim = true;
      } else if (!anim && last.anim && moves) {   // ny plassering uten animasjon: hopp dit
        el.style.setProperty('transition', 'none', 'important');
        last.anim = false;
      }
      // Bare skriv det som faktisk er endret
      if (last.w !== w) { el.style.setProperty('width', w, 'important'); last.w = w; }
      if (last.h !== h) { el.style.setProperty('height', h, 'important'); last.h = h; }
      if (last.rad !== rad) { el.style.setProperty('border-radius', rad, 'important'); last.rad = rad; }
      if (last.tr !== tr) { el.style.setProperty('transform', tr, 'important'); last.tr = tr; }
      if (last.bf !== bf) { el.style.setProperty('-webkit-backdrop-filter', bf, 'important'); el.style.setProperty('backdrop-filter', bf, 'important'); last.bf = bf; }

      // Forvrengning: av under bevegelse, på igjen når glasset står stille.
      // Ingen endring i mål: la en pågående animasjon gjøre seg ferdig.
      if (!anim && !moves && !isNew && el.__nioT) continue;
      clearTimeout(el.__nioT); el.__nioT = 0;
      var want = (anim && (moves || isNew)) ? 'none' : flt;
      if (last.flt !== want) { el.style.setProperty('filter', want, 'important'); last.flt = want; }
      if (want !== flt) {
        el.__nioT = setTimeout((function (e, f2) { return function () {
          e.__nioT = 0;
          e.style.setProperty('transition', 'none', 'important'); e.__nio.anim = false;
          e.style.setProperty('filter', f2, 'important'); e.__nio.flt = f2;
        }; })(el, flt), anim + 30);
      }
      if (isNew && anim) {
        void el.offsetWidth;                      // start fra usynlig og ton inn
        el.style.setProperty('transition', 'opacity ' + anim + 'ms ease', 'important');
        el.style.setProperty('opacity', '1', 'important');
        last.anim = true;
      }
    }
    for (var j = c.rects.length; j < kids.length; j++) kids[j].remove();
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
