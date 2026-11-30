// =========================================================
// Nio Browser – glassbaren og sidene. Snakker med Android via window.Native
// (se MainActivity.java). Android sender tilstand med window.__state({...}).
// =========================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const noop = () => {};
  const Native = window.Native || new Proxy({}, { get: () => noop }); // reserve ved testing på PC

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
    bookmarked: false, isHome: true, tabs: [], current: 0, bookmarks: [], version: '' };

  const isHomeUrl = (url) => /^https?:\/\/nio\.home(\/|$)/.test(url || '');

  // Det som vises i baren: søkeordet, eller bare nettstedet (porsche.com)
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
  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

  window.__state = function (s) {
    const wasHome = state.isHome;
    state = Object.assign(state, s);
    $('backBtn').disabled = !state.canBack;
    $('fwdBtn').disabled = !state.canForward;
    $('field').classList.toggle('is-loading', !!state.loading);
    $('progress').style.transform = `scaleX(${state.loading ? Math.max(0.08, state.progress / 100) : 1})`;
    const text = displayUrl(state.url);
    $('fieldText').textContent = text || 'Søk eller skriv adresse';
    $('fieldText').classList.toggle('is-placeholder', !text);
    $('tabNum').textContent = state.tabs.length > 99 ? '∞' : String(state.tabs.length || 1);
    if (state.version) $('versionText').textContent = 'Nio Browser ' + state.version;
    body.classList.toggle('is-home', !!state.isHome);
    if (state.isHome) setCompact(false);
    else if (body.classList.contains('compact')) sizeCompact();
    if (wasHome !== state.isHome) trackRegions(600);
    if (openPage === 'tabsPage') renderTabs();
    if (openPage === 'bookmarksPage') renderBookmarks();
  };

  // ---------- Svart eller hvit tekst etter fargen under baren ----------
  window.__tone = function (tone) {
    body.classList.toggle('tone-dark', tone === 'dark');
    body.classList.toggle('tone-light', tone !== 'dark');
  };

  // ---------- Liten bar når du blar nedover ----------
  function sizeCompact() {
    const m = $('measure');
    m.textContent = $('fieldText').textContent;
    const w = Math.min(window.innerWidth - 20, Math.max(150, m.offsetWidth + 56));
    document.documentElement.style.setProperty('--bar-w', w + 'px');
  }
  function setCompact(on) {
    if (on && (state.isHome || openPage || menuOpen)) on = false;
    if (body.classList.contains('compact') === on) return;
    if (on) sizeCompact(); else document.documentElement.style.removeProperty('--bar-w');
    body.classList.toggle('compact', on);
    trackRegions(650);
  }
  window.__scrollMode = function (compact) { setCompact(!!compact); };

  // ---------- Trykk-animasjon ----------
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn || btn.disabled) return;
    btn.classList.add('is-pressed');
    btn._downAt = performance.now();
  });
  const release = () => {
    document.querySelectorAll('.btn.is-pressed').forEach((btn) => {
      const wait = Math.max(0, 120 - (performance.now() - (btn._downAt || 0)));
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
  $('field').addEventListener('click', () => {
    if (body.classList.contains('compact')) { setCompact(false); return; } // første trykk: hele baren fram
    openSearch(state.url && !isHomeUrl(state.url) ? state.url : '');
  });
  $('newTabBtn').addEventListener('click', () => { closeAll(); Native.newTab(); });
  $('addBookmarkBtn').addEventListener('click', () => {
    if (!state.url || isHomeUrl(state.url)) { toast('Åpne en nettside først'); return; }
    if (state.bookmarked) { toast('Siden er allerede lagret'); return; }
    Native.toggleBookmark();
    toast('Lagt til i bokmerker');
  });
  $('settingsClose').addEventListener('click', () => closePage());
  $('checkUpdateBtn').addEventListener('click', () => { toast('Sjekker …'); Native.checkUpdate(); });
  document.querySelectorAll('.menu__item').forEach((item) => {
    item.addEventListener('click', () => {
      const act = item.dataset.act;
      closeMenu();
      if (act === 'newTab') Native.newTab();
      if (act === 'reload') Native.reload();
      if (act === 'share') Native.share();
      if (act === 'settings') openPageById('settingsPage');
    });
  });

  // ---------- Menyen (vokser fram inni baren) ----------
  const scrim = $('scrim');
  let menuOpen = false;
  function openMenu() {
    closePage();
    setCompact(false);
    menuOpen = true;
    scrim.hidden = false;
    body.classList.add('menu-open');
    requestAnimationFrame(() => scrim.classList.add('is-open'));
    trackRegions(400);
  }
  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    body.classList.remove('menu-open');
    scrim.classList.remove('is-open');
    setTimeout(() => { if (!menuOpen) { scrim.hidden = true; reportRegions(); } }, 220);
    trackRegions(400);
  }
  function toggleMenu() { if (menuOpen) closeMenu(); else openMenu(); }
  scrim.addEventListener('pointerdown', closeMenu);

  // ---------- Helsider ----------
  let openPage = null;
  function openPageById(id) {
    closeMenu();
    setCompact(false);
    document.querySelectorAll('[data-page]').forEach((p) => {
      if (p.id !== id) { p.classList.remove('is-open'); p.hidden = true; }
    });
    const p = $(id);
    openPage = id;
    if (id === 'tabsPage') renderTabs();
    if (id === 'bookmarksPage') renderBookmarks();
    body.classList.toggle('searching', id === 'searchPage');
    p.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('is-open')));
    trackRegions(600);
  }
  function closePage() {
    if (!openPage) return;
    const p = $(openPage);
    if (openPage === 'searchPage') $('searchInput').blur();
    p.classList.remove('is-open');
    openPage = null;
    body.classList.remove('searching');
    setTimeout(() => { if (!openPage) { p.hidden = true; reportRegions(); } }, 300);
    trackRegions(500);
  }
  function togglePage(id) { if (openPage === id) closePage(); else openPageById(id); }
  function closeAll() { closeMenu(); closePage(); }
  window.__openSettings = () => openPageById('settingsPage');
  window.__closeSheets = function () { const was = !!(openPage || menuOpen); closeAll(); return was; };

  // ---------- Søkesiden ----------
  const input = $('searchInput');
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('recent') || '[]'); } catch (e) { recent = []; }

  function openSearch(prefill) {
    openPageById('searchPage');
    input.value = prefill || '';
    updateSearch();
    setTimeout(() => {
      input.focus();
      if (input.value) input.select();
      Native.showKeyboard();
    }, 60);
  }
  window.__openSearch = () => openSearch('');

  function closeSearch() { closePage(); }
  $('searchCancel').addEventListener('click', closeSearch);
  $('searchClear').addEventListener('click', () => { input.value = ''; updateSearch(); input.focus(); });

  function go(text) {
    text = text.trim();
    if (!text) return;
    recent = [text].concat(recent.filter((r) => r !== text)).slice(0, 12);
    localStorage.setItem('recent', JSON.stringify(recent));
    closeSearch();
    Native.navigate(text);
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(input.value); });

  let suggestTimer = 0;
  function updateSearch() {
    const v = input.value.trim();
    $('searchClear').hidden = !input.value;
    if (!v) {
      $('suggestCard').hidden = true;
      $('recentCard').hidden = false;
      renderRecent();
    } else {
      $('recentCard').hidden = true;
      $('suggestCard').hidden = false;
      renderSuggestions(v, lastSuggest.q === v ? lastSuggest.list : []);
      clearTimeout(suggestTimer);
      suggestTimer = setTimeout(() => Native.suggest(v), 120);
    }
  }
  input.addEventListener('input', updateSearch);

  function chip(text, highlight) {
    const c = document.createElement('button');
    c.className = 'chip';
    const span = document.createElement('span');
    if (highlight && text.toLowerCase().startsWith(highlight.toLowerCase())) {
      const b = document.createElement('b');
      b.textContent = text.slice(0, highlight.length);
      span.append(b, document.createTextNode(text.slice(highlight.length)));
    } else {
      span.textContent = text;
    }
    c.appendChild(span);
    c.addEventListener('click', () => go(text));
    return c;
  }
  function renderRecent() {
    const list = $('recentList');
    list.textContent = '';
    if (!recent.length) {
      list.innerHTML = '<span class="none">Ingen nylige søk</span>';
      return;
    }
    recent.forEach((r) => list.appendChild(chip(r)));
  }
  $('clearRecent').addEventListener('click', () => { recent = []; localStorage.removeItem('recent'); renderRecent(); });

  let lastSuggest = { q: '', list: [] };
  function renderSuggestions(q, list) {
    const box = $('suggestList');
    box.textContent = '';
    const items = [q].concat(list.filter((s) => s.toLowerCase() !== q.toLowerCase())).slice(0, 8);
    items.forEach((s) => box.appendChild(chip(s, q)));
  }
  window.__suggestions = function (q, list) {
    lastSuggest = { q, list: list || [] };
    if (input.value.trim() === q) renderSuggestions(q, lastSuggest.list);
  };

  // ---------- Faner og bokmerker ----------
  function badgeColor(host) {
    let h = 0;
    for (const c of host) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h}, 65%, 60%)`;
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
      card.style.transitionDelay = Math.min(i, 8) * 25 + 'ms';
      card.innerHTML = `<div class="card__top"><span class="badge"></span><button class="x" aria-label="Lukk fane">${xIcon}</button></div>
        <div class="card__title"></div><div class="card__url"></div>`;
      const badge = card.querySelector('.badge');
      badge.textContent = (host[0] || 'N').toUpperCase();
      badge.style.setProperty('--badge', home ? 'linear-gradient(135deg,#b9a7ff,#ffb8d9)' : badgeColor(host));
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
      card.style.transitionDelay = Math.min(i, 10) * 20 + 'ms';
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
  window.__toast = toast;

  // ---------- Oppdatering ----------
  const upd = $('updateBox');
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

  // ---------- Områder til Android ----------
  // hit  = hvor trykk skal gå til baren (resten går til nettsiden under)
  // blur = glassflater (x, y, bredde, høyde, radius, [egen blur]) som glass.js legger inn i nettsiden
  function rectOf(el) {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0];
  }
  const full = () => [0, 0, window.innerWidth, window.innerHeight, 0, 30];
  let lastJson = '';
  function reportRegions() {
    let blur, hit;
    if (openPage) {
      blur = [full()]; hit = [full()];
    } else {
      const bar = rectOf($('bar'));
      blur = [bar]; hit = [bar];
      if (menuOpen) hit = [full()];
      if (!upd.hidden) { blur.push(rectOf(upd)); hit.push(rectOf(upd)); }
    }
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

  reportRegions();
  Native.ready();
})();
