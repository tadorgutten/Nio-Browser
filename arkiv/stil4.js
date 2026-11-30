// =========================================================
// Stil 4 – Liquid Glass UI, skrevet om fra React til vanlig JavaScript,
// pluss en sveipbar meny nederst med fjær-animasjon (Apple-aktig).
// =========================================================
(function () {
  const $ = (id) => document.getElementById(id);

  // ---------- Glassflate: legger til effekt-, tint- og glanslag ----------
  function glassify(el) {
    if (el.querySelector(':scope > .lg__effect')) return el;
    const content = document.createElement('div');
    content.className = 'lg__content' + (el.dataset.content ? ' ' + el.dataset.content : '');
    while (el.firstChild) content.appendChild(el.firstChild);
    for (const cls of ['lg__effect', 'lg__tint', 'lg__shine']) {
      const d = document.createElement('div');
      d.className = cls;
      d.setAttribute('aria-hidden', 'true');
      el.appendChild(d);
    }
    el.appendChild(content);
    return el;
  }
  function makeGlass(tag, className, contentClass) {
    const el = document.createElement(tag);
    el.className = 'lg ' + className;
    if (contentClass) el.dataset.content = contentClass;
    glassify(el);
    return [el, el.querySelector('.lg__content')];
  }
  document.querySelectorAll('.lg').forEach(glassify);

  // ---------- Vanlig meny ----------
  document.querySelectorAll('.lgMenu__item').forEach((b) => {
    b.addEventListener('click', () => {
      b.parentElement.querySelectorAll('.lgMenu__item').forEach((x) => x.classList.remove('is-active'));
      b.classList.add('is-active');
    });
  });

  // ---------- Switcher med glidende pille ----------
  (function switcher() {
    const root = $('switcher');
    const toggle = root.querySelector('.lgSwitcher__toggle');
    const options = [...root.querySelectorAll('.lgSwitcher__option')];
    let selected = 0;
    function update() {
      const rootRect = root.getBoundingClientRect();
      const btnRect = options[selected].getBoundingClientRect();
      root.style.setProperty('--lg-switcher-x', Math.max(0, Math.round(btnRect.left - rootRect.left)) + 'px');
      root.style.setProperty('--lg-switcher-w', Math.max(0, Math.round(btnRect.width)) + 'px');
    }
    function bump() {
      toggle.classList.remove('lgSwitcher__toggle--bump');
      void toggle.offsetWidth;
      toggle.classList.add('lgSwitcher__toggle--bump');
    }
    options.forEach((opt, i) => opt.addEventListener('click', () => {
      root.dataset.lgDir = i > selected ? 'right' : i < selected ? 'left' : 'none';
      options[selected].classList.remove('lgSwitcher__option--selected');
      selected = i;
      opt.classList.add('lgSwitcher__option--selected');
      update();
      bump();
    }));
    window.addEventListener('resize', update);
    requestAnimationFrame(update);
  })();

  // ---------- Utvidbar boks ----------
  (function expandable() {
    const box = $('expand');
    const text = box.querySelector('.lgExpand__text');
    const btn = box.querySelector('.lgExpand__toggle');
    const lines = 5;
    let expanded = false, collapsedH = 0, expandedH = 0;
    function measure() {
      const cs = getComputedStyle(text);
      let lh = parseFloat(cs.lineHeight);
      if (!Number.isFinite(lh)) lh = parseFloat(cs.fontSize) * 1.45;
      collapsedH = Math.round(lh * lines);
      expandedH = Math.max(collapsedH, text.scrollHeight);
      const expandable = expandedH > collapsedH + 4;
      btn.hidden = !expandable;
      text.style.height = (expanded ? expandedH : collapsedH) + 'px';
    }
    btn.addEventListener('click', () => {
      expanded = !expanded;
      btn.textContent = expanded ? 'Show less' : 'Read more';
      measure();
    });
    window.addEventListener('resize', measure);
    measure();
  })();

  // ---------- Popup-boks ----------
  (function popup() {
    const preview = $('popup');
    const title = preview.querySelector('.lgPopup__title').textContent;
    const bodyHTML = preview.querySelector('.lgPopup__text').innerHTML;
    let overlay = null, closing = 0;

    function open() {
      if (overlay) return;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      const from = preview.getBoundingClientRect();

      overlay = document.createElement('div');
      overlay.className = 'lgPopupOverlay';
      overlay.dataset.lgState = 'opening';
      const [modal, content] = makeGlass('section', 'lg--card lgPopupModal', 'lgPopupModal__content');
      modal.setAttribute('role', 'dialog');
      content.innerHTML = `<button type="button" class="lgPopupModal__close" aria-label="Close">×</button>
        <div class="lgPopupModal__title"></div><div class="lgPopupModal__body"></div>`;
      content.querySelector('.lgPopupModal__title').textContent = title;
      content.querySelector('.lgPopupModal__body').innerHTML = bodyHTML;
      overlay.appendChild(modal);
      document.body.appendChild(overlay);
      document.body.style.overflow = 'hidden';
      preview.dataset.lgHidden = 'true';

      const to = modal.getBoundingClientRect();
      modal.style.setProperty('--lg-popup-from-x', Math.max(0, Math.round(from.left - to.left)) + 'px');
      modal.style.setProperty('--lg-popup-from-y', Math.max(0, Math.round(from.top - to.top)) + 'px');
      modal.style.setProperty('--lg-popup-from-sx', to.width ? from.width / to.width : 1);
      modal.style.setProperty('--lg-popup-from-sy', to.height ? from.height / to.height : 1);
      void modal.offsetWidth;
      requestAnimationFrame(() => { overlay.dataset.lgState = 'open'; });

      content.querySelector('.lgPopupModal__close').addEventListener('click', close);
      overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
    }
    function close() {
      if (!overlay || overlay.dataset.lgState === 'closing') return;
      overlay.dataset.lgState = 'closing';
      const el = overlay;
      clearTimeout(closing);
      closing = setTimeout(() => {
        el.remove();
        overlay = null;
        preview.dataset.lgHidden = 'false';
        document.body.style.overflow = '';
      }, 420);
    }
    preview.querySelector('.lgPopup__open').addEventListener('click', open);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  })();

  // ---------- Kort ----------
  function makeCard(title, body) {
    const [card, content] = makeGlass('article', 'lg--card lgCards__card', 'lgCard');
    content.innerHTML = '<header><div class="lgCard__title"></div></header><div class="lgCard__body"></div>';
    content.querySelector('.lgCard__title').textContent = title;
    content.querySelector('.lgCard__body').textContent = body;
    return card;
  }

  const carousel = $('carousel');
  for (let i = 1; i <= 12; i++) carousel.appendChild(makeCard(`Static card ${i}`, 'Liquid Glass card'));

  // Dynamiske lister med "split"-animasjon
  document.querySelectorAll('.dyn').forEach((host) => {
    const direction = host.dataset.direction;
    const horizontal = direction === 'left-to-right' || direction === 'right-to-left';
    const insertAtStart = direction === 'bottom-to-top' || direction === 'right-to-left';
    const dirClass = { 'top-to-bottom': 'lgCards--down', 'bottom-to-top': 'lgCards--up', 'left-to-right': 'lgCards--right', 'right-to-left': 'lgCards--left' }[direction];

    const section = document.createElement('section');
    section.className = `lgCards ${horizontal ? 'lgCards--row' : 'lgCards--col'} ${dirClass}`;
    const toolbar = document.createElement('div');
    toolbar.className = 'lgCards__toolbar';
    const [btn, btnContent] = makeGlass('button', 'lg--button lgButton--sm', '');
    btn.type = 'button';
    btn.style.setProperty('--lg-fg', 'white');
    btnContent.textContent = 'Add card';
    toolbar.appendChild(btn);
    const container = document.createElement('div');
    container.className = 'lgCards__listContainer ' + (horizontal ? 'demoListXContainer' : 'demoListYContainer');
    const list = document.createElement('div');
    list.className = 'lgCards__list';
    container.appendChild(list);
    section.append(toolbar, container);
    host.appendChild(section);

    let count = 1;
    list.appendChild(makeCard('Card 1', 'Click “Add card” to add more.'));

    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      count++;
      const card = makeCard(`Card ${count}`, 'Liquid Glass card');
      card.classList.add('lgCard--splitNewPrep');
      if (insertAtStart) list.prepend(card); else list.appendChild(card);
      btn.disabled = true;

      container.scrollTo({
        top: insertAtStart || horizontal ? 0 : container.scrollHeight,
        left: horizontal && !insertAtStart ? container.scrollWidth : 0,
        behavior: 'smooth',
      });

      requestAnimationFrame(() => {
        card.classList.remove('lgCard--splitNewPrep');
        card.classList.add('lgCard--splitNew');
        setTimeout(() => {
          card.classList.remove('lgCard--splitNew');
          btn.disabled = false;
        }, 580);
      });
    });
  });

  // ---------- Toppbar og innstillinger ----------
  const settings = $('settings');
  const toggleSettings = (show) => { settings.hidden = show === undefined ? !settings.hidden : !show; };
  $('settingsBtn').addEventListener('click', () => toggleSettings());
  $('optDistort').addEventListener('change', (e) => document.body.classList.toggle('distort', e.target.checked));
  $('optDist').addEventListener('input', (e) => {
    $('lgDisp').setAttribute('scale', e.target.value);
    $('distVal').textContent = e.target.value;
  });
  $('optBlur').addEventListener('input', (e) => {
    document.documentElement.style.setProperty('--blur-k', e.target.value);
    $('blurVal').textContent = (+e.target.value).toFixed(2).replace(/0$/, '') + '×';
  });
  $('optTint').addEventListener('input', (e) => {
    document.documentElement.style.setProperty('--tint-k', e.target.value);
    $('tintVal').textContent = (+e.target.value).toFixed(2).replace(/0$/, '') + '×';
  });
  $('optMotifs').addEventListener('change', (e) => document.body.classList.toggle('no-motifs', !e.target.checked));

  const search = document.querySelector('.search-input');
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') search.blur(); });

  // FPS-måler (bare når panelet er åpent)
  let fpsN = 0, fpsT = performance.now();
  (function fpsLoop(now) {
    if (!settings.hidden) {
      fpsN++;
      if (now - fpsT >= 500) { $('fps').textContent = Math.round((fpsN * 1000) / (now - fpsT)); fpsN = 0; fpsT = now; }
    } else { fpsN = 0; fpsT = now; }
    requestAnimationFrame(fpsLoop);
  })(performance.now());

  // =========================================================
  // Sveipbar meny nederst – samme fysikk som GlassTabBar i Flutter-pakken
  // liquid_glass_widgets (brukt i din gamle app liquid_glass_3):
  //  - Fingeren ned: pillen "blåses opp" (thickness) og blir klart glass.
  //  - Dra: pillen følger fingeren med en rask fjær (150 ms), med gummistrikk
  //    i kantene. Den klemmes sammen i fartsretningen og blir høyere (gelé).
  //  - Slipp: raskt sveip (> 0,5 barbredder/s) går til neste fane, ellers
  //    nærmeste. Fjæra tilbake er 350 ms med litt sprett.
  //  - Trykk: pillen går rett dit du trykket.
  //  - Ikonene inne i pillen får aktiv farge (klippes etter pillens form).
  //  - Hele baren gynger litt (maks 0,75 px) ved raske sveip.
  // =========================================================
  (function tabbar() {
    const bar = $('tabbar');
    const track = $('tabtrack');
    const pill = $('pill');
    const tabs = [...track.querySelectorAll('.tab')];
    const n = tabs.length;

    // Kopi av fanene med aktiv farge, som vises bare inne i pillen
    const activeLayer = document.createElement('div');
    activeLayer.className = 'tabbar__active';
    activeLayer.setAttribute('aria-hidden', 'true');
    tabs.forEach((t) => {
      const c = t.cloneNode(true);
      c.removeAttribute('data-target');
      activeLayer.appendChild(c);
    });
    track.appendChild(activeLayer);

    // Flutter: SpringDescription.withDurationAndBounce(duration, bounce)
    const springOf = (ms, bounce) => {
      const d = ms / 1000;
      return { k: Math.pow((2 * Math.PI) / d, 2), c: (4 * Math.PI * (1 - bounce)) / d };
    };
    const SPRING_ACTIVE = springOf(150, 0.14);   // GlassSpring.interactive()
    const SPRING_RELEASE = springOf(350, 0.15);  // GlassSpring.snappy(350 ms)
    const SPRING_THICK = springOf(300, 0.15);    // GlassSpring.snappy(300 ms)
    const SPRING_SWAY = springOf(250, 0);        // GlassSpring.smooth(250 ms)

    const EXPAND_X = 12, EXPAND_Y = 8, PAD = 4;  // indicatorExpansion og padding
    const MAX_SWAY = 0.75, SWAY_SCALE = 0.08, SWAY_THRESHOLD = 4;

    const alignFor = (i) => (n === 1 ? 0 : (i / (n - 1)) * 2 - 1);

    let index = 0;
    let align = alignFor(0), alignV = 0, alignTarget = align;   // -1 .. 1
    let thick = 0, thickV = 0;
    let sway = 0, swayV = 0, swayTarget = 0;
    let isDown = false, isDragging = false;
    let raf = 0, last = 0;

    function rubberBand(value, resistance = 0.4, maxOverdrag = 0.3) {
      if (value < 0) return -Math.min(-value * resistance, maxOverdrag);
      if (value > 1) return 1 + Math.min((value - 1) * resistance, maxOverdrag);
      return value;
    }
    function alignFromClientX(clientX) {
      const r = track.getBoundingClientRect();
      const indicatorWidth = 1 / n;
      const raw = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      const normalized = (raw - indicatorWidth / 2) / (1 - indicatorWidth);
      return rubberBand(normalized) * 2 - 1;
    }
    function indexFromClientX(clientX) {
      const r = track.getBoundingClientRect();
      return Math.max(0, Math.min(n - 1, Math.floor(((clientX - r.left) / r.width) * n)));
    }

    function springStep(x, v, target, s, dt) {
      const a = s.k * (target - x) - s.c * v;
      v += a * dt;
      return [x + v * dt, v];
    }

    function start() {
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
    }

    function step(now) {
      raf = 0;
      let dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;

      // Små delsteg gjør den stive 150 ms-fjæra stabil
      const sub = 4;
      dt /= sub;
      const thickTarget = isDown || isDragging || Math.abs(align - alignFor(index)) > 0.05 ? 1 : 0;
      for (let i = 0; i < sub; i++) {
        [align, alignV] = springStep(align, alignV, alignTarget, isDragging ? SPRING_ACTIVE : SPRING_RELEASE, dt);
        [thick, thickV] = springStep(thick, thickV, thickTarget, SPRING_THICK, dt);
        [sway, swayV] = springStep(sway, swayV, swayTarget, SPRING_SWAY, dt);
      }
      const t = Math.max(0, Math.min(1.2, thick));

      // Pillens rektangel (som JellyClipper)
      const W = track.clientWidth, H = track.clientHeight;
      const tabW = W / n;
      const left = ((align + 1) / 2) * (W - tabW);
      let x0 = left + PAD - EXPAND_X * t;
      let x1 = left + tabW - PAD + EXPAND_X * t;
      let y0 = PAD - EXPAND_Y * t;
      let y1 = H - PAD + EXPAND_Y * t;

      // Gelé: klem i fartsretningen, strekk på tvers (buildJellyTransform)
      const speed = Math.abs(alignV);
      const f = Math.min(speed / 10, 1) * 0.8;
      const sx = 1 - f * 0.5;
      const sy = 1 + f * 0.3;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const hw = ((x1 - x0) / 2) * sx, hh = ((y1 - y0) / 2) * sy;
      x0 = cx - hw; x1 = cx + hw; y0 = cy - hh; y1 = cy + hh;
      const radius = Math.min(hw, hh);

      pill.style.width = x1 - x0 + 'px';
      pill.style.height = y1 - y0 + 'px';
      pill.style.transform = `translate(${x0}px, ${y0}px)`;
      pill.style.setProperty('--t', Math.min(1, t).toFixed(3));
      pill.classList.toggle('is-lifted', t > 0.05);

      activeLayer.style.clipPath =
        `inset(${y0}px ${W - x1}px ${H - y1}px ${x0}px round ${radius}px)`;

      bar.style.transform = sway ? `translateX(${sway}px)` : '';

      const settled =
        Math.abs(align - alignTarget) < 0.0005 && Math.abs(alignV) < 0.005 &&
        Math.abs(thick - thickTarget) < 0.002 && Math.abs(thickV) < 0.01 &&
        Math.abs(sway - swayTarget) < 0.01 && !isDown && !isDragging;
      if (settled) {
        align = alignTarget; alignV = 0; thick = thickTarget; thickV = 0; sway = swayTarget; swayV = 0;
      }
      if (!settled) raf = requestAnimationFrame(step);
    }

    function notifyTabChanged(i) {
      index = i;
      alignTarget = alignFor(i);
      const target = tabs[i].dataset.target;
      if (target === 'settings') { toggleSettings(true); return; }
      toggleSettings(false);
      const el = $(target);
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' });
    }

    // --- berøring ---
    const DRAG_SLOP = 10;
    let pointerId = null, startX = 0, lastX = 0, samples = [];

    function fingerVelocity() {
      // px/s fra de siste ~80 ms, som Flutter sin VelocityTracker
      const now = performance.now();
      const recent = samples.filter((s) => now - s.t < 80);
      if (recent.length < 2) return 0;
      const a = recent[0], b = recent[recent.length - 1];
      return ((b.x - a.x) / Math.max(1, b.t - a.t)) * 1000;
    }

    bar.addEventListener('pointerdown', (e) => {
      if (pointerId !== null) return;
      pointerId = e.pointerId;
      bar.setPointerCapture(pointerId);
      startX = lastX = e.clientX;
      samples = [{ x: e.clientX, t: performance.now() }];
      isDown = true;
      isDragging = false;
      // onTapDown: hopp rett til fanen du trykker på
      start();
    });

    bar.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId) return;
      samples.push({ x: e.clientX, t: performance.now() });
      if (samples.length > 12) samples.shift();
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      if (!isDragging && Math.abs(e.clientX - startX) > DRAG_SLOP) isDragging = true;
      if (isDragging) {
        alignTarget = alignFromClientX(e.clientX);
        swayTarget = Math.abs(dx) > SWAY_THRESHOLD ? Math.max(-MAX_SWAY, Math.min(MAX_SWAY, dx * SWAY_SCALE)) : 0;
        start();
      }
    });

    function finish(e, cancelled) {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      swayTarget = 0;
      if (isDragging) {
        const relX = (align + 1) / 2;
        const positionIndex = Math.max(0, Math.min(n - 1, Math.round(relX * (n - 1))));
        let target = positionIndex;
        if (!cancelled) {
          const velX = fingerVelocity() / track.clientWidth;
          if (velX > 0.5 && positionIndex < n - 1) target = positionIndex + 1;
          else if (velX < -0.5 && positionIndex > 0) target = positionIndex - 1;
        }
        isDragging = false;
        isDown = false;
        notifyTabChanged(target);
      } else {
        isDown = false;
        if (!cancelled) notifyTabChanged(indexFromClientX(e.clientX));
        else alignTarget = alignFor(index);
      }
      start();
    }
    bar.addEventListener('pointerup', (e) => finish(e, false));
    bar.addEventListener('pointercancel', (e) => finish(e, true));

    window.addEventListener('resize', start);
    requestAnimationFrame(() => { align = alignTarget = alignFor(0); start(); });
  })();
})();
