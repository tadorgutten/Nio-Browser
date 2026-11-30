// =========================================================
// Nio Browser – glassbaren. Snakker med Android via window.Native
// (se MainActivity.java). Android sender tilstand med window.__state({...}).
// =========================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const Native = window.Native || {
    // Reserve når siden åpnes i en vanlig nettleser (for testing på PC)
    navigate() {}, back() {}, forward() {}, home() {}, reload() {}, stop() {},
    toggleBookmark() {}, openUrl() {}, removeBookmark() {}, newTab() {},
    switchTab() {}, closeTab() {}, share() {}, setRegions() {}, ready() {},
    setSetting() {}, resetSettings() {}, checkUpdate() {}, installUpdate() {},
  };

  // ---------- Glasslag ----------
  function glassify(el) {
    const content = document.createElement('div');
    content.className = 'lg__content';
    while (el.firstChild) content.appendChild(el.firstChild);
    ['lg__tint', 'lg__shine'].forEach((c) => {
      const d = document.createElement('div');
      d.className = c;
      el.appendChild(d);
    });
    el.appendChild(content);
    return content;
  }
  document.querySelectorAll('.lg').forEach(glassify);

  // ---------- Tilstand fra Android ----------
  let state = { url: '', title: '', canBack: false, canForward: false, progress: 100, loading: false,
    bookmarked: false, isHome: true, tabs: [], current: 0, bookmarks: [] };
  const field = $('field');
  const address = $('address');

  const isHomeUrl = (url) => /^https?:\/\/nio\.home(\/|$)/.test(url || '');

  // Det som vises i feltet når du ikke skriver: søkeordet, eller bare nettstedet
  function displayUrl(url) {
    if (!url || isHomeUrl(url)) return '';
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return url;
      if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/search') {
        const q = u.searchParams.get('q');
        if (q) return q;
      }
      return u.hostname.replace(/^www\./, '');
    } catch (e) { return url; }
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function updateColorMode() {
    document.body.classList.toggle('on-color', !!state.isHome);
  }

  window.__state = function (s) {
    state = Object.assign(state, s);
    $('backBtn').disabled = !state.canBack;
    $('fwdBtn').disabled = !state.canForward;
    field.classList.toggle('is-loading', !!state.loading);
    $('progress').style.transform = `scaleX(${state.loading ? Math.max(0.08, state.progress / 100) : 1})`;
    if (document.activeElement !== address) address.value = displayUrl(state.url);
    updateColorMode();
    if (state.settings) applySettings(state.settings);
    if (state.version) $('versionText').textContent = 'Nio Browser ' + state.version;
    if (openPage === 'tabsPage') renderTabs();
    if (openPage === 'bookmarksPage') renderBookmarks();
  };

  // ---------- Adressefelt ----------
  // Trykk: hele adressen kommer fram, markert. Enter: søk eller gå til siden.
  address.addEventListener('focus', () => {
    closeAll();
    address.value = state.url && !isHomeUrl(state.url) ? state.url : '';
    setTimeout(() => address.select(), 0);
  });
  address.addEventListener('blur', () => { address.value = displayUrl(state.url); });
  address.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const text = address.value.trim();
      if (text) Native.navigate(text);
      address.blur();
    }
  });

  // ---------- Trykk-animasjon ----------
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn || btn.disabled) return;
    btn.classList.add('is-pressed');
    btn._downAt = performance.now();
  });
  const release = () => {
    document.querySelectorAll('.btn.is-pressed').forEach((btn) => {
      const wait = Math.max(0, 150 - (performance.now() - (btn._downAt || 0)));
      setTimeout(() => btn.classList.remove('is-pressed'), wait);
    });
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);

  // ---------- Knapper ----------
  $('backBtn').addEventListener('click', () => { closeAll(); Native.back(); });
  $('fwdBtn').addEventListener('click', () => { closeAll(); Native.forward(); });
  $('homeBtn').addEventListener('click', () => { closeAll(); Native.home(); });
  $('bookmarkBtn').addEventListener('click', () => togglePage('bookmarksPage'));
  $('tabsBtn').addEventListener('click', () => togglePage('tabsPage'));
  $('moreBtn').addEventListener('click', () => toggleMenu());
  $('newTabBtn').addEventListener('click', () => { closeAll(); Native.newTab(); });
  $('addBookmarkBtn').addEventListener('click', () => {
    if (!state.url || isHomeUrl(state.url)) { toast('Åpne en nettside først'); return; }
    if (state.bookmarked) { toast('Siden er allerede lagret'); return; }
    Native.toggleBookmark();
    toast('Lagt til i bokmerker');
  });
  document.querySelectorAll('.menu__item').forEach((item) => {
    item.addEventListener('click', () => {
      const act = item.dataset.act;
      closeAll();
      if (act === 'newTab') Native.newTab();
      if (act === 'reload') Native.reload();
      if (act === 'share') Native.share();
      if (act === 'settings') { openPageById('settingsPage'); return; }
    });
  });

  // ---------- Helsider (faner, bokmerker) og meny ----------
  const scrim = $('scrim');
  const menu = $('menuSheet');
  let openPage = null, menuOpen = false;

  function openPageById(id) {
    closeMenu();
    document.querySelectorAll('[data-page]').forEach((p) => {
      if (p.id !== id) { p.classList.remove('is-open'); p.hidden = true; }
    });
    const p = $(id);
    openPage = id;
    if (id === 'tabsPage') renderTabs();
    else if (id === 'bookmarksPage') renderBookmarks();
    p.hidden = false;
    document.body.classList.add('page-open');
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('is-open')));
    trackRegions(700);
  }
  function closePage() {
    if (!openPage) return;
    const p = $(openPage);
    p.classList.remove('is-open');
    openPage = null;
    setTimeout(() => { if (!openPage) { p.hidden = true; reportRegions(); } }, 260);
    trackRegions(300);
  }
  function togglePage(id) { if (openPage === id) closePage(); else openPageById(id); }

  function openMenu() {
    closePage();
    menu.style.bottom = window.innerHeight - $('bar').getBoundingClientRect().top + 10 + 'px';
    menu.hidden = false; scrim.hidden = false;
    requestAnimationFrame(() => { menu.classList.add('is-open'); scrim.classList.add('is-open'); });
    menuOpen = true;
    trackRegions(600);
  }
  function closeMenu() {
    if (!menuOpen) return;
    menu.classList.remove('is-open'); scrim.classList.remove('is-open');
    menuOpen = false;
    setTimeout(() => { if (!menuOpen) { menu.hidden = true; scrim.hidden = true; reportRegions(); } }, 300);
    trackRegions(320);
  }
  function toggleMenu() { if (menuOpen) closeMenu(); else openMenu(); }
  function closeAll() { closeMenu(); closePage(); }
  scrim.addEventListener('pointerdown', closeMenu);
  window.__openSettings = function () { openPageById('settingsPage'); };
  window.__closeSheets = function () { const was = !!(openPage || menuOpen); closeAll(); return was; };

  // Farge på merket til hver fane, ut fra nettstedet
  function badgeColor(host) {
    let h = 0;
    for (const c of host) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h}, 70%, 55%)`;
  }
  const xIcon = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function renderTabs() {
    const grid = $('tabGrid');
    grid.textContent = '';
    state.tabs.forEach((t, i) => {
      const home = isHomeUrl(t.url);
      const host = home ? 'Nio Browser' : hostOf(t.url);
      const card = document.createElement('div');
      card.className = 'lg card tabcard' + (i === state.current ? ' is-current' : '');
      card.style.transitionDelay = Math.min(i, 8) * 30 + 'ms';
      card.innerHTML = `<div class="card__top"><span class="badge"></span><button class="x" aria-label="Lukk fane">${xIcon}</button></div>
        <div class="card__title"></div><div class="card__url"></div>`;
      const badge = card.querySelector('.badge');
      badge.textContent = (host[0] || 'N').toUpperCase();
      badge.style.setProperty('--badge', home ? 'linear-gradient(135deg,#5b8def,#c58ae6)' : badgeColor(host));
      card.querySelector('.card__title').textContent = home ? 'Hjemmeside' : (t.title || host || 'Ny fane');
      card.querySelector('.card__url').textContent = host;
      glassify(card);
      card.addEventListener('click', () => { closePage(); Native.switchTab(i); });
      card.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); Native.closeTab(i); });
      grid.appendChild(card);
    });
  }

  function renderBookmarks() {
    const list = $('bookmarkList');
    list.textContent = '';
    if (!state.bookmarks.length) {
      const empty = document.createElement('div');
      empty.className = 'lg empty card';
      empty.textContent = 'Ingen bokmerker ennå. Trykk på + oppe til høyre for å lagre siden du er på.';
      glassify(empty);
      list.appendChild(empty);
      return;
    }
    state.bookmarks.forEach((b, i) => {
      const host = hostOf(b.url);
      const card = document.createElement('div');
      card.className = 'lg card rowcard';
      card.style.transitionDelay = Math.min(i, 10) * 25 + 'ms';
      card.innerHTML = `<span class="badge"></span><div class="card__text"><div class="card__title"></div><div class="card__url"></div></div>
        <button class="x" aria-label="Fjern bokmerke">${xIcon}</button>`;
      const badge = card.querySelector('.badge');
      badge.textContent = (host[0] || '?').toUpperCase();
      badge.style.setProperty('--badge', badgeColor(host));
      card.querySelector('.card__title').textContent = b.title || host;
      card.querySelector('.card__url').textContent = host;
      glassify(card);
      card.addEventListener('click', () => { closePage(); Native.openUrl(b.url); });
      card.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); Native.removeBookmark(b.url); });
      list.appendChild(card);
    });
  }

  // ---------- Toast ----------
  let toastTimer = 0;
  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.style.bottom = window.innerHeight - $('bar').getBoundingClientRect().top + 14 + 'px';
    t.hidden = false;
    requestAnimationFrame(() => t.classList.add('is-on'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('is-on'); setTimeout(() => (t.hidden = true), 250); }, 1600);
  }

  // ---------- Områder til Android ----------
  // hit  = hvor trykk skal gå til baren (resten går til nettsiden under)
  // blur = hvor Android skal tegne blur av nettsiden (x, y, bredde, høyde, radius)
  function rectOf(el) {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0];
  }
  const full = () => [0, 0, window.innerWidth, window.innerHeight, 0, 26];
  let lastJson = '';
  function reportRegions() {
    const bar = rectOf($('bar'));
    let blur = [bar], hit = [bar];
    if (openPage) { blur = [full()]; hit = [full()]; }
    else if (menuOpen) { blur = [bar, rectOf(menu)]; hit = [full()]; }
    if (!upd.hidden && !openPage) { blur.push(rectOf(upd)); if (!menuOpen) hit.push(rectOf(upd)); }
    const json = JSON.stringify({ hit, blur, vw: window.innerWidth, sheet: !!(openPage || menuOpen) });
    if (json !== lastJson) { lastJson = json; Native.setRegions(json); }
  }
  let trackUntil = 0, tracking = false;
  function trackRegions(ms) {
    trackUntil = Math.max(trackUntil, performance.now() + ms);
    if (tracking) return;
    tracking = true;
    (function loop() {
      reportRegions();
      if (performance.now() < trackUntil) requestAnimationFrame(loop);
      else tracking = false;
    })();
  }
  window.addEventListener('resize', () => trackRegions(400));
  new ResizeObserver(() => trackRegions(100)).observe($('bar'));

  // ---------- Innstillinger (glass-stil) ----------
  let settings = { style: 'liquid', blur: 8, distortion: 150, tint: 1 };
  function applySettings(s) {
    settings = s;
    document.documentElement.style.setProperty('--tint-k', s.tint);
    document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('is-on', b.dataset.style === s.style));
    const set = (id, v, txt) => { if (document.activeElement !== $(id)) $(id).value = v; $(id + 'Val').textContent = txt; };
    set('setBlur', s.blur, Math.round(s.blur) + ' px');
    set('setDist', s.distortion, Math.round(s.distortion));
    set('setTint', Math.round(s.tint * 100), Math.round(s.tint * 100) + ' %');
  }
  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    // Ny stil: start fra stilens standardverdier
    Native.setSetting('blur', ''); Native.setSetting('distortion', ''); Native.setSetting('tint', '');
    Native.setSetting('style', b.dataset.style);
  }));
  const slider = (id, key, toValue) => $(id).addEventListener('input', (e) => {
    const v = toValue(+e.target.value);
    applySettings(Object.assign({}, settings, { [key]: v }));
    Native.setSetting(key, String(v));
  });
  slider('setBlur', 'blur', (v) => v);
  slider('setDist', 'distortion', (v) => v);
  slider('setTint', 'tint', (v) => v / 100);
  $('resetSettings').addEventListener('click', () => Native.resetSettings());
  $('checkUpdateBtn').addEventListener('click', () => { toast('Sjekker …'); Native.checkUpdate(); });

  // ---------- Oppdatering ----------
  const upd = $('updateBox');
  window.__toast = toast;
  window.__updateAvailable = function (name) {
    $('updateName').textContent = name || '';
    upd.style.bottom = window.innerHeight - $('bar').getBoundingClientRect().top + 10 + 'px';
    upd.hidden = false;
    requestAnimationFrame(() => upd.classList.add('is-open'));
    trackRegions(600);
  };
  function hideUpdate() { upd.classList.remove('is-open'); setTimeout(() => { upd.hidden = true; reportRegions(); }, 300); trackRegions(350); }
  $('updateBtn').addEventListener('click', () => { hideUpdate(); Native.installUpdate(); });
  $('updateX').addEventListener('click', hideUpdate);
  $('settingsClose').addEventListener('click', () => closePage());

  updateColorMode();
  reportRegions();
  Native.ready();
})();
