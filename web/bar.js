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
  const isGoogleSearch = (url) => { try { const u = new URL(url); return /(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/search'; } catch (e) { return false; } };
  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

  // Det som vises i baren: bare nettstedet (porsche.com, google.com …)
  function displayUrl(url) {
    if (!url || isHomeUrl(url)) return '';
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return url;
      return u.hostname.replace(/^www\./, '');
    } catch (e) { return url; }
  }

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
    const n = state.tabs.length > 99 ? '∞' : String(state.tabs.length || 1);
    document.querySelectorAll('.tabNum').forEach((t) => (t.textContent = n));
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
    const w = Math.min(window.innerWidth - 20, Math.max(140, m.offsetWidth + 52));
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
      const wait = Math.max(0, 180 - (performance.now() - (btn._downAt || 0)));
      setTimeout(() => btn.classList.remove('is-pressed'), wait);
    });
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);

  // ---------- Knapper i baren ----------
  $('backBtn').addEventListener('click', () => { closeAll(); Native.back(); });
  $('fwdBtn').addEventListener('click', () => { closeAll(); Native.forward(); });
  $('homeBtn').addEventListener('click', () => { closeAll(); Native.home(); });
  $('bookmarkBtn').addEventListener('click', () => togglePage('bookmarksPage'));
  $('tabsBtn').addEventListener('click', () => openTabs());
  $('moreBtn').addEventListener('click', () => toggleMenu());
  $('field').addEventListener('click', () => {
    if (body.classList.contains('compact')) { setCompact(false); return; } // første trykk: hele baren fram
    // Vanlig Google-søk: tomt felt. Nettside: hele adressen, markert, med kopier-knapp.
    if (!state.url || isHomeUrl(state.url) || isGoogleSearch(state.url)) openSearch('', false);
    else openSearch(state.url, true);
  });
  $('addBookmarkBtn').addEventListener('click', () => {
    if (!state.url || isHomeUrl(state.url)) { toast('Åpne en nettside først'); return; }
    if (state.bookmarked) { toast('Siden er allerede lagret'); return; }
    Native.toggleBookmark();
    toast('Lagt til i bokmerker');
  });
  $('settingsClose').addEventListener('click', () => closePage());

  // ---------- Meny (tre prikker): liten meny til høyre ----------
  const scrim = $('scrim');
  const menuPop = $('menuPop');
  let menuOpen = false;
  function openMenu() {
    closePage();
    setCompact(false);
    menuOpen = true;
    menuPop.style.bottom = window.innerHeight - $('bar').getBoundingClientRect().top + 8 + 'px';
    menuPop.hidden = false; scrim.hidden = false;
    requestAnimationFrame(() => { menuPop.classList.add('is-open'); scrim.classList.add('is-open'); });
    trackRegions(300);
  }
  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    menuPop.classList.remove('is-open'); scrim.classList.remove('is-open');
    setTimeout(() => { if (!menuOpen) { menuPop.hidden = true; scrim.hidden = true; reportRegions(); } }, 200);
    trackRegions(250);
  }
  function toggleMenu() { if (menuOpen) closeMenu(); else openMenu(); }
  scrim.addEventListener('pointerdown', closeMenu);
  menuPop.querySelectorAll('.pop__item').forEach((item) => {
    item.addEventListener('click', () => {
      const act = item.dataset.act;
      closeMenu();
      if (act === 'newTab') Native.newTab();
      if (act === 'reload') Native.reload();
      if (act === 'share') Native.share();
      if (act === 'settings') openPageById('settingsPage');
    });
  });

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
    if (id === 'bookmarksPage') renderBookmarks();
    body.classList.toggle('searching', id === 'searchPage');
    body.classList.toggle('tabs-open', id === 'tabsPage');
    p.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('is-open')));
    trackRegions(600);
  }
  function closePage() {
    if (!openPage) return;
    const p = $(openPage);
    if (openPage === 'searchPage') $('searchInput').blur();
    if (openPage === 'tabsPage') resetTabsPage();
    p.classList.remove('is-open');
    openPage = null;
    body.classList.remove('searching', 'tabs-open');
    setTimeout(() => { if (!openPage) { p.hidden = true; reportRegions(); } }, 300);
    trackRegions(500);
  }
  function togglePage(id) { if (openPage === id) closePage(); else openPageById(id); }
  function closeAll() { closeMenu(); closePage(); }
  window.__openSettings = () => openPageById('settingsPage');
  window.__closeSheets = function () {
    if (openPage === 'tabsPage' && (tabsMenuOpen || confirmOpen || selecting)) { closeTabsOverlays(); exitSelect(); return true; }
    const was = !!(openPage || menuOpen); closeAll(); return was;
  };

  // ---------- Søkesiden ----------
  const input = $('searchInput');
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('recent') || '[]'); } catch (e) { recent = []; }
  let prefilledUrl = '';

  function openSearch(prefill, withCopy) {
    openPageById('searchPage');
    input.value = prefill || '';
    prefilledUrl = withCopy ? input.value : '';
    updateSearch();
    setTimeout(() => {
      input.focus();
      if (input.value) input.select();
      Native.showKeyboard();
    }, 60);
  }
  window.__openSearch = () => openSearch('', false);

  $('searchClear').addEventListener('click', () => { input.value = ''; prefilledUrl = ''; updateSearch(); input.focus(); });
  $('searchCopy').addEventListener('click', () => { Native.copy(input.value); toast('Adressen er kopiert'); });

  function go(text) {
    text = text.trim();
    if (!text) return;
    if (text !== prefilledUrl) {
      recent = [text].concat(recent.filter((r) => r !== text)).slice(0, 12);
      localStorage.setItem('recent', JSON.stringify(recent));
    }
    closePage();
    Native.navigate(text);
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(input.value); });

  let suggestTimer = 0;
  let lastSuggest = { q: '', list: [] };
  function updateSearch() {
    const v = input.value.trim();
    $('searchClear').hidden = !input.value;
    $('searchCopy').hidden = !(prefilledUrl && input.value === prefilledUrl);
    if (!v || (prefilledUrl && input.value === prefilledUrl)) {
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
    if (!recent.length) { list.innerHTML = '<span class="none">Ingen nylige søk</span>'; return; }
    recent.forEach((r) => list.appendChild(chip(r)));
  }
  $('clearRecent').addEventListener('click', () => { recent = []; localStorage.removeItem('recent'); renderRecent(); });

  function renderSuggestions(q, list) {
    const box = $('suggestList');
    box.textContent = '';
    [q].concat(list.filter((s) => s.toLowerCase() !== q.toLowerCase())).slice(0, 8).forEach((s) => box.appendChild(chip(s, q)));
  }
  window.__suggestions = function (q, list) {
    lastSuggest = { q, list: list || [] };
    if (input.value.trim() === q) renderSuggestions(q, lastSuggest.list);
  };

  // ---------- Fanesiden ----------
  let selecting = false, selected = new Set(), unlockedOnce = new Set(), tabsMenuOpen = false, confirmOpen = false, filter = '';
  const xIcon = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const lockIcon = '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';

  function badgeColor(host) {
    let h = 0;
    for (const c of host) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h}, 65%, 60%)`;
  }

  function openTabs() {
    Native.captureThumb();          // nytt bilde av fanen du er på
    openPageById('tabsPage');
    renderTabs();
  }
  function resetTabsPage() {
    closeTabsOverlays();
    exitSelect();
    filter = ''; $('tabFilter').value = ''; $('tabSearch').hidden = true;
    unlockedOnce.clear();
  }

  function renderTabs() {
    const list = $('tabList');
    list.textContent = '';
    const f = filter.toLowerCase();
    state.tabs.forEach((t, i) => {
      const home = isHomeUrl(t.url);
      const host = home ? 'Nio Browser' : hostOf(t.url);
      const title = home ? 'Ny fane' : (t.title || host || 'Ny fane');
      if (f && !(title.toLowerCase().includes(f) || host.toLowerCase().includes(f))) return;

      const row = document.createElement('div');
      row.className = 'lg card tabrow' + (i === state.current ? ' is-current' : '') + (selected.has(i) ? ' is-checked' : '');
      row.innerHTML = `<span class="check"></span><div class="thumb"></div>
        <div class="tabrow__text"><div class="tabrow__title"></div><div class="tabrow__url"></div></div>
        <button class="tabx" aria-label="Lukk fane"></button>`;
      if (t.thumb) { const img = document.createElement('img'); img.src = t.thumb; img.alt = ''; row.querySelector('.thumb').appendChild(img); }
      const titleEl = row.querySelector('.tabrow__title');
      if (t.icon) { const ic = document.createElement('img'); ic.src = t.icon; ic.alt = ''; titleEl.appendChild(ic); }
      else { const fav = document.createElement('span'); fav.className = 'fav'; fav.textContent = (host[0] || 'N').toUpperCase(); fav.style.setProperty('--badge', home ? 'linear-gradient(135deg,#ffb38a,#ff8fab)' : badgeColor(host)); titleEl.appendChild(fav); }
      const tt = document.createElement('span'); tt.textContent = title; titleEl.appendChild(tt);
      row.querySelector('.tabrow__url').textContent = home ? '' : host;

      // Låst fane: lås-ikon i stedet for X. Ett trykk på låsen viser X, X lukker.
      const x = row.querySelector('.tabx');
      const showLock = t.locked && !unlockedOnce.has(i);
      x.innerHTML = showLock ? lockIcon : xIcon;
      x.classList.toggle('is-locked', showLock);
      x.addEventListener('click', (e) => {
        e.stopPropagation();
        if (showLock) { unlockedOnce.add(i); renderTabs(); return; }
        Native.closeTab(i);
      });

      glassify(row);
      row.addEventListener('click', () => {
        if (selecting) { toggleSelected(i); return; }
        closePage();
        Native.switchTab(i);
      });
      list.appendChild(row);
    });
    if (selecting) updateSelectUi();
  }

  $('tabsBack').addEventListener('click', () => closePage());
  $('tabsHome').addEventListener('click', () => closePage());
  $('newTabBtn').addEventListener('click', () => { closePage(); Native.newTab(); });
  $('tabsSearchBtn').addEventListener('click', () => {
    const s = $('tabSearch');
    s.hidden = !s.hidden;
    if (!s.hidden) setTimeout(() => { $('tabFilter').focus(); Native.showKeyboard(); }, 50);
    else { filter = ''; $('tabFilter').value = ''; renderTabs(); }
  });
  $('tabFilter').addEventListener('input', (e) => { filter = e.target.value.trim(); renderTabs(); });

  // Meny på fanesiden
  const tabsMenu = $('tabsMenu');
  function closeTabsOverlays() {
    tabsMenuOpen = false; confirmOpen = false;
    body.classList.remove("confirming");
    [tabsMenu, $('confirmBox')].forEach((el) => { el.classList.remove('is-open'); setTimeout(() => { if (!el.classList.contains('is-open')) el.hidden = true; }, 220); });
  }
  $('tabsMoreBtn').addEventListener('click', () => {
    if (tabsMenuOpen) { closeTabsOverlays(); return; }
    tabsMenuOpen = true;
    tabsMenu.hidden = false;
    requestAnimationFrame(() => tabsMenu.classList.add('is-open'));
  });
  $('tabList').addEventListener('pointerdown', () => { if (tabsMenuOpen) closeTabsOverlays(); });

  // Lukk alle faner (med bekreftelse)
  $('closeAllBtn').addEventListener('click', () => {
    closeTabsOverlays();
    setTimeout(() => {
      confirmOpen = true;
      body.classList.add("confirming");
      const c = $('confirmBox');
      c.hidden = false;
      requestAnimationFrame(() => c.classList.add('is-open'));
    }, 120);
  });
  $('confirmNo').addEventListener('click', closeTabsOverlays);
  $('confirmYes').addEventListener('click', () => { closeTabsOverlays(); Native.closeAllTabs(); });

  // Velg faner
  $('selectTabsBtn').addEventListener('click', () => { closeTabsOverlays(); enterSelect(); });
  function enterSelect() {
    selecting = true; selected.clear();
    body.classList.add('selecting');
    $('tabsHead').hidden = true; $('selectHead').hidden = false;
    renderTabs();
  }
  function exitSelect() {
    if (!selecting) return;
    selecting = false; selected.clear();
    body.classList.remove('selecting');
    $('tabsHead').hidden = false; $('selectHead').hidden = true;
    const bar = $('selectBar');
    bar.classList.remove('is-open'); setTimeout(() => { if (!selecting) bar.hidden = true; }, 250);
    renderTabs();
  }
  function toggleSelected(i) {
    if (selected.has(i)) selected.delete(i); else selected.add(i);
    renderTabs();
  }
  function updateSelectUi() {
    $('selectCount').textContent = selected.size + ' ble valgt';
    $('selectAll').querySelector('.check').classList.toggle('is-checked', selected.size === state.tabs.length && selected.size > 0);
    // Menyen nederst vises bare når noe er valgt
    const bar = $('selectBar');
    if (selected.size > 0) {
      bar.hidden = false;
      requestAnimationFrame(() => bar.classList.add('is-open'));
    } else {
      bar.classList.remove('is-open');
      setTimeout(() => { if (!selected.size) bar.hidden = true; }, 250);
    }
    const allLocked = selected.size > 0 && [...selected].every((i) => state.tabs[i] && state.tabs[i].locked);
    $('lockLabel').textContent = allLocked ? 'Lås opp' : 'Lås';
  }
  $('selectCancel').addEventListener('click', exitSelect);
  $('selectAll').addEventListener('click', () => {
    if (selected.size === state.tabs.length) selected.clear();
    else state.tabs.forEach((_, i) => selected.add(i));
    renderTabs();
  });
  $('lockBtn').addEventListener('click', () => {
    const idx = [...selected];
    const allLocked = idx.every((i) => state.tabs[i] && state.tabs[i].locked);
    Native.setLocked(JSON.stringify(idx), !allLocked);
    toast(allLocked ? 'Fanene er låst opp' : 'Fanene er låst');
    exitSelect();
  });
  $('closeSelBtn').addEventListener('click', () => {
    const idx = [...selected];
    if (idx.some((i) => state.tabs[i] && state.tabs[i].locked)) toast('Låste faner ble ikke lukket');
    Native.closeTabs(JSON.stringify(idx));
    exitSelect();
  });

  // ---------- Bokmerker ----------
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
    const barTop = openPage ? window.innerHeight - 90 : $('bar').getBoundingClientRect().top;
    t.style.bottom = window.innerHeight - barTop + 14 + 'px';
    t.hidden = false;
    requestAnimationFrame(() => t.classList.add('is-on'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('is-on'); setTimeout(() => (t.hidden = true), 250); }, 1700);
  }
  window.__toast = toast;

  // ---------- Oppdatering som trenger bekreftelse ----------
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
      if (menuOpen) { blur.push(rectOf(menuPop)); hit = [full()]; }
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
