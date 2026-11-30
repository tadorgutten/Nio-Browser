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
    isHome: true, tabs: [], current: 0, version: '' };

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

  let media = [];
  window.__state = function (s) {
    const wasHome = state.isHome;
    state = Object.assign(state, s);
    // Forhåndsbilder og ikoner kommer bare når de har endret seg
    if (s.media) media = s.media;
    state.tabs.forEach((t, i) => { const m = media[i] || {}; t.thumb = m.thumb || ''; t.icon = m.icon || ''; });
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
    if (wasHome !== state.isHome) trackRegions(420);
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
    trackRegions(440);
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
    $('bookmarkLabel').textContent = isBookmarked(state.url) ? 'Fjern bokmerke' : 'Legg til bokmerke';
    $('adblockSwitch').classList.toggle('is-on', !!Native.getAdblock());
    menuPop.hidden = false; scrim.hidden = false;
    requestAnimationFrame(() => { menuPop.classList.add('is-open'); scrim.classList.add('is-open'); });
    trackRegions(220);
  }
  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    menuPop.classList.remove('is-open'); scrim.classList.remove('is-open');
    setTimeout(() => { if (!menuOpen) { menuPop.hidden = true; scrim.hidden = true; reportRegions(); } }, 200);
    trackRegions(200);
  }
  function toggleMenu() { if (menuOpen) closeMenu(); else openMenu(); }
  scrim.addEventListener('pointerdown', closeMenu);
  menuPop.querySelectorAll('.pop__item').forEach((item) => {
    item.addEventListener('click', () => {
      const act = item.dataset.act;
      closeMenu();
      if (act === 'home') Native.home();
      if (act === 'bookmarks') openPageById('bookmarksPage');
      if (act === 'history') openPageById('historyPage');
      if (act === 'downloads') openPageById('downloadsPage');
      if (act === 'adblock') { const on = !Native.getAdblock(); Native.setAdblock(on); toast(on ? 'Annonseblokkering er på' : 'Annonseblokkering er av'); }
      if (act === 'share') Native.share();
      if (act === 'bookmark') toggleCurrentBookmark();
      if (act === 'settings') openPageById('settingsPage');
    });
  });

  // ---------- Helsider ----------
  let openPage = null;
  function openPageById(id) {
    // Fra hjemmesiden: baren glir over i menyen nederst på siden
    const fromBar = state.isHome && !openPage ? $('bar').getBoundingClientRect() : null;
    closeMenu();
    setCompact(false);
    document.querySelectorAll('[data-page]').forEach((p) => {
      if (p.id !== id) { p.classList.remove('is-open'); p.hidden = true; }
    });
    const p = $(id);
    openPage = id;
    if (id === 'bookmarksPage') renderBookmarks();
    if (lists[id]) lists[id].open();
    if (id === 'settingsPage') renderSettings();
    body.classList.toggle('searching', id === 'searchPage');
    body.classList.toggle('tabs-open', id === 'tabsPage');
    body.classList.add('page-open');
    if (fromBar && pillOf(id)) instantBar();
    p.hidden = false;
    if (fromBar && pillOf(id)) morphBg(pillOf(id), fromBar, 380);
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('is-open')));
    trackRegions(250);
  }
  function closePage() {
    if (!openPage) return;
    const p = $(openPage);
    if (openPage === 'searchPage') $('searchInput').blur();
    if (openPage === 'tabsPage') resetTabsPage();
    if (openPage === 'bookmarksPage') resetBookmarksPage();
    if (lists[openPage]) lists[openPage].reset();
    // Tilbake til hjemmesiden: menyen nederst glir over i baren
    const pill = state.isHome ? pillOf(openPage) : null;
    const fromPill = pill ? pill.getBoundingClientRect() : null;
    if (fromPill) { instantBar(); p.classList.add('no-anim-foot'); }
    p.classList.remove('is-open');
    openPage = null;
    body.classList.remove('searching', 'tabs-open', 'page-open');
    if (fromPill) morphBg($('bar'), fromPill, 380);
    setTimeout(() => { p.classList.remove('no-anim-foot'); if (!openPage) { p.hidden = true; reportRegions(); } }, 300);
    trackRegions(250);
  }
  function togglePage(id) { if (openPage === id) closePage(); else openPageById(id); }
  function closeAll() { closeMenu(); closePage(); }
  window.__openSettings = () => openPageById('settingsPage');
  window.__closeSheets = function () {
    if (openPage === 'tabsPage' && (tabsMenuOpen || confirmOpen || selecting)) { closeTabsOverlays(); exitSelect(); return true; }
    if (openPage === 'bookmarksPage') { bmBack(); return true; }
    if (lists[openPage]) { lists[openPage].back(); return true; }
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
      x.classList.toggle('is-gone', state.tabs.length < 2);   // minst én fane må være åpen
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

  // ---------- Bokmerker (mapper, velg, sorter, flytt, rediger, del, slett) ----------
  // Lagres i Android som { items: [{ id, type: 'bm'|'folder', title, url, icon, parent, added }], sort }
  let bm = { items: [], sort: 'custom' };
  try { bm = JSON.parse(Native.getBookmarks() || '{}'); } catch (e) { /* tom */ }
  bm.items = Array.isArray(bm.items) ? bm.items : [];
  bm.sort = bm.sort || 'custom';
  function saveBm() { Native.saveBookmarks(JSON.stringify(bm)); }
  const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const byId = (id) => bm.items.find((x) => x.id === id);
  const folderIcon = '<svg viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>';
  const folderPickedIcon = '<svg viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M9 13l2.5 2.5L15.5 11"/></svg>';
  const plusIcon = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';

  function isBookmarked(url) { return !!url && bm.items.some((x) => x.type === 'bm' && x.url === url); }
  function toggleCurrentBookmark() {
    if (!state.url || isHomeUrl(state.url)) return;
    if (isBookmarked(state.url)) {
      bm.items = bm.items.filter((x) => !(x.type === 'bm' && x.url === state.url));
      toast('Fjernet fra bokmerker');
    } else {
      const tab = state.tabs[state.current] || {};
      bm.items.push({ id: newId(), type: 'bm', title: state.title || hostOf(state.url), url: state.url,
        icon: tab.icon || '', parent: null, added: Date.now() });
      toast('Lagt til i bokmerker');
    }
    saveBm();
  }

  let bmFolder = null, bmFilter = '', bmSelecting = false, bmSel = new Set();
  function childrenOf(parent) {
    const list = bm.items.filter((x) => (x.parent || null) === parent);
    const name = (x) => (x.title || '').toLocaleLowerCase('no');
    const s = bm.sort;
    if (s === 'new') list.sort((a, b) => (b.added || 0) - (a.added || 0));
    if (s === 'old') list.sort((a, b) => (a.added || 0) - (b.added || 0));
    if (s === 'az') list.sort((a, b) => name(a).localeCompare(name(b), 'no'));
    if (s === 'za') list.sort((a, b) => name(b).localeCompare(name(a), 'no'));
    // Mapper øverst, som hos Samsung
    return list.filter((x) => x.type === 'folder').concat(list.filter((x) => x.type !== 'folder'));
  }
  function descendants(id) {
    const out = new Set([id]);
    let grew = true;
    while (grew) { grew = false; bm.items.forEach((x) => { if (x.parent && out.has(x.parent) && !out.has(x.id)) { out.add(x.id); grew = true; } }); }
    return out;
  }
  function pathOf(id) { const p = []; let f = id ? byId(id) : null; while (f) { p.unshift(f); f = f.parent ? byId(f.parent) : null; } return p; }
  function iconEl(x) {
    const ic = document.createElement('span');
    ic.className = 'bmrow__icon';
    if (x.type === 'folder') { ic.innerHTML = folderIcon; return ic; }
    if (x.icon) { const img = document.createElement('img'); img.src = x.icon; img.alt = ''; ic.appendChild(img); return ic; }
    const host = hostOf(x.url);
    ic.classList.add('is-letter');
    ic.style.background = badgeColor(host);
    ic.textContent = ((x.title || host || '?').trim()[0] || '?').toUpperCase();
    return ic;
  }
  function matches(x, f) { return (x.title || '').toLowerCase().includes(f) || (x.url || '').toLowerCase().includes(f); }

  function renderBookmarks() {
    const list = $('bookmarkList');
    list.textContent = '';
    if (bmFolder && !byId(bmFolder)) bmFolder = null;

    // Sti: Bokmerker > Mappe > Undermappe
    if (bmFolder && !bmFilter) {
      const crumb = document.createElement('div');
      crumb.className = 'group crumbs';
      [{ id: null, title: 'Bokmerker' }].concat(pathOf(bmFolder)).forEach((f, i, arr) => {
        if (i) { const sep = document.createElement('span'); sep.className = 'crumbs__sep'; sep.textContent = '›'; crumb.appendChild(sep); }
        const c = document.createElement('button');
        c.textContent = f.title;
        if (i === arr.length - 1) c.className = 'is-here';
        else c.addEventListener('click', () => { if (!bmSelecting) { bmFolder = f.id; renderBookmarks(); } });
        crumb.appendChild(c);
      });
      list.appendChild(crumb);
    }

    const f = bmFilter.toLowerCase();
    const items = f ? bm.items.filter((x) => matches(x, f)) : childrenOf(bmFolder);
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'group empty';
      empty.textContent = f ? 'Ingen treff' : bmFolder ? 'Mappen er tom' : 'Ingen bokmerker ennå. Lagre siden du er på med ⋮ › Legg til bokmerke.';
      list.appendChild(empty);
    } else {
      const group = document.createElement('div');
      group.className = 'group';
      items.forEach((x) => {
        const row = document.createElement('button');
        row.className = 'bmrow' + (bmSel.has(x.id) ? ' is-checked' : '');
        const check = document.createElement('span'); check.className = 'check';
        const title = document.createElement('span'); title.className = 'bmrow__title'; title.textContent = x.title || hostOf(x.url) || 'Uten navn';
        row.append(check, iconEl(x), title);
        onPress(row, () => {
          if (bmSelecting) { toggleBm(x.id); return; }
          if (x.type === 'folder') { bmFolder = x.id; bmFilter = ''; $('bmFilter').value = ''; $('bmSearch').hidden = true; renderBookmarks(); return; }
          closePage();
          Native.openUrl(x.url);
        }, () => {
          // Hold inne: velg dette elementet
          if (!bmSelecting) enterBmSelect();
          bmSel.add(x.id);
          renderBookmarks();
        });
        group.appendChild(row);
      });
      list.appendChild(group);
    }
    if (bmSelecting) updateBmSelectUi();
  }

  // Trykk og hold inne
  function onPress(el, tap, hold) {
    let timer = 0, held = false, sx = 0, sy = 0;
    el.addEventListener('pointerdown', (e) => {
      held = false; sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => { held = true; if (navigator.vibrate) navigator.vibrate(12); hold(); }, 480);
    });
    el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 10) clearTimeout(timer); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => el.addEventListener(t, () => clearTimeout(timer)));
    el.addEventListener('click', (e) => { if (held) { held = false; e.preventDefault(); return; } tap(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ----- Velg (Rediger) -----
  function visibleBmIds() {
    const f = bmFilter.toLowerCase();
    return (f ? bm.items.filter((x) => matches(x, f)) : childrenOf(bmFolder)).map((x) => x.id);
  }
  function enterBmSelect() {
    closeBmPops();
    bmSelecting = true; bmSel.clear();
    body.classList.add('bm-selecting');
    $('bmHead').hidden = true; $('bmSelectHead').hidden = false;
    renderBookmarks();
  }
  function exitBmSelect() {
    if (!bmSelecting) return;
    bmSelecting = false; bmSel.clear();
    body.classList.remove('bm-selecting');
    $('bmHead').hidden = false; $('bmSelectHead').hidden = true;
    const bar = $('bmActions');
    bar.classList.remove('is-open'); setTimeout(() => { if (!bmSelecting) bar.hidden = true; }, 250);
    renderBookmarks();
  }
  function toggleBm(id) { if (bmSel.has(id)) bmSel.delete(id); else bmSel.add(id); renderBookmarks(); }
  $('bmSelectCancel').addEventListener('click', exitBmSelect);
  $('bmSelectAll').addEventListener('click', () => {
    const ids = visibleBmIds();
    if (ids.length && ids.every((id) => bmSel.has(id))) bmSel.clear(); else ids.forEach((id) => bmSel.add(id));
    renderBookmarks();
  });

  const actIcons = {
    move: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M10 13.5h5M13 11l2.5 2.5L13 16"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4.5 19.5l1-4L15.8 5.2a2 2 0 0 1 2.9 0l.1.1a2 2 0 0 1 0 2.9L8.5 18.5z"/><path d="M13.5 7.5l3 3"/></svg>',
    share: '<svg viewBox="0 0 24 24"><circle cx="17.5" cy="6" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/><path d="M8.7 10.8l6.6-3.6M8.7 13.2l6.6 3.6"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10.5 10v6M13.5 10v6"/></svg>',
  };
  function updateBmSelectUi() {
    $('bmSelectCount').textContent = bmSel.size + ' ble valgt';
    const ids = visibleBmIds();
    $('bmSelectAll').querySelector('.check').classList.toggle('is-checked', ids.length > 0 && ids.every((id) => bmSel.has(id)));
    const bar = $('bmActions');
    const sel = [...bmSel].map(byId).filter(Boolean);
    if (!sel.length) {
      bar.classList.remove('is-open');
      setTimeout(() => { if (!bmSel.size) bar.hidden = true; }, 250);
      return;
    }
    const folders = sel.filter((x) => x.type === 'folder'), marks = sel.filter((x) => x.type !== 'folder');
    const acts = [];
    if (!marks.length) {                       // bare mapper
      if (folders.length === 1) acts.push(['rename', 'Endre navn', actIcons.edit]);
      else acts.push(['move', 'Flytt', actIcons.move]);
      acts.push(['del', 'Slett', actIcons.del]);
    } else if (!folders.length) {              // bare bokmerker
      acts.push(['move', 'Flytt', actIcons.move]);
      if (marks.length === 1) acts.push(['edit', 'Rediger', actIcons.edit]);
      acts.push(['share', 'Del', actIcons.share], ['del', 'Slett', actIcons.del]);
    } else {
      acts.push(['move', 'Flytt', actIcons.move], ['del', 'Slett', actIcons.del]);
    }
    const key = acts.map((a) => a[0]).join();
    const inner = bar.querySelector('.lg__content');
    if (bar.dataset.key !== key) {
      bar.dataset.key = key;
      inner.textContent = '';
      acts.forEach(([act, label, icon]) => {
        const b = document.createElement('button');
        b.className = 'sel-act';
        b.innerHTML = icon + '<span></span>';
        b.querySelector('span').textContent = label;
        b.addEventListener('click', () => bmAction(act));
        inner.appendChild(b);
      });
    }
    bar.hidden = false;
    requestAnimationFrame(() => bar.classList.add('is-open'));
  }

  function bmAction(act) {
    const sel = [...bmSel].map(byId).filter(Boolean);
    if (!sel.length) return;
    if (act === 'del') {
      const text = sel.length === 1
        ? 'Vil du slette «' + (sel[0].title || 'Uten navn') + '»?' + (sel[0].type === 'folder' ? ' Alt i mappen slettes også.' : '')
        : 'Vil du slette ' + sel.length + ' elementer?';
      ask(text, 'Slett', () => {
        const gone = new Set();
        sel.forEach((x) => descendants(x.id).forEach((id) => gone.add(id)));
        bm.items = bm.items.filter((x) => !gone.has(x.id));
        saveBm();
        exitBmSelect();
        toast(sel.length === 1 ? 'Slettet' : sel.length + ' elementer slettet');
      });
    }
    if (act === 'rename') {
      const f = sel[0];
      dialog('Endre mappenavn', f.title, 'Endre navn', true, (name) => { f.title = name; saveBm(); exitBmSelect(); });
    }
    if (act === 'share') {
      Native.shareText(sel.map((x) => (x.title ? x.title + ' ' : '') + x.url).join('\n'));
    }
    if (act === 'move') {
      const block = new Set();
      sel.filter((x) => x.type === 'folder').forEach((x) => descendants(x.id).forEach((id) => block.add(id)));
      openPick(sel[0].parent || null, block, (target) => {
        sel.forEach((x) => { x.parent = target; });
        saveBm();
        exitBmSelect();
        toast('Flyttet til ' + (target ? byId(target).title : 'Bokmerker'));
      });
    }
    if (act === 'edit') openEdit(sel[0]);
  }

  // ----- Menyen (⋮) og sortering -----
  function placePop(pop, btn) {
    const r = btn.getBoundingClientRect();
    // Knapp til høyre: menyen åpnes mot venstre fra høyre kant
    const right = r.left + r.width / 2 > window.innerWidth / 2;
    pop.style.left = right ? 'auto' : Math.max(12, r.left - 6) + 'px';
    pop.style.right = right ? Math.max(12, window.innerWidth - r.right - 6) + 'px' : 'auto';
    pop.style.transformOrigin = right ? '88% 100%' : '12% 100%';
    pop.style.bottom = window.innerHeight - r.top + 14 + 'px';
  }
  function showPop(pop) { pop.hidden = false; requestAnimationFrame(() => pop.classList.add('is-open')); }
  function hidePop(pop) { pop.classList.remove('is-open'); setTimeout(() => { if (!pop.classList.contains('is-open')) pop.hidden = true; }, 200); }
  function closeBmPops() { hidePop($('bmMenu')); hidePop($('bmSortMenu')); }
  const bmPopOpen = () => $('bmMenu').classList.contains('is-open') || $('bmSortMenu').classList.contains('is-open');
  $('bmMoreBtn').addEventListener('click', () => {
    if (bmPopOpen()) { closeBmPops(); return; }
    placePop($('bmMenu'), $('bmMoreBtn'));
    showPop($('bmMenu'));
  });
  $('bookmarkList').addEventListener('pointerdown', () => { if (bmPopOpen()) closeBmPops(); });
  $('bmMenu').querySelectorAll('.pop__item').forEach((item) => item.addEventListener('click', () => {
    const act = item.dataset.bm;
    hidePop($('bmMenu'));
    if (act === 'edit') enterBmSelect();
    if (act === 'sort') {
      $('bmSortMenu').querySelectorAll('.pop__item').forEach((o) => o.classList.toggle('is-on', o.dataset.sort === bm.sort));
      placePop($('bmSortMenu'), $('bmMoreBtn'));
      setTimeout(() => showPop($('bmSortMenu')), 120);
    }
    if (act === 'folder') createFolder(bmFolder, () => renderBookmarks());
  }));
  $('bmSortMenu').querySelectorAll('.pop__item').forEach((item) => item.addEventListener('click', () => {
    bm.sort = item.dataset.sort;
    saveBm();
    hidePop($('bmSortMenu'));
    renderBookmarks();
  }));

  function createFolder(parent, done) {
    let n = 1;
    const names = new Set(bm.items.filter((x) => x.type === 'folder').map((x) => x.title));
    while (names.has('Mappe ' + n)) n++;
    dialog('Opprett mappe', 'Mappe ' + n, 'Opprett', false, (name) => {
      const f = { id: newId(), type: 'folder', title: name, parent: parent || null, added: Date.now() };
      bm.items.push(f);
      saveBm();
      done(f.id);
    });
  }

  // ----- Søk -----
  $('bmSearchBtn').addEventListener('click', () => {
    const s = $('bmSearch');
    s.hidden = !s.hidden;
    if (!s.hidden) setTimeout(() => { $('bmFilter').focus(); Native.showKeyboard(); }, 50);
    else { bmFilter = ''; $('bmFilter').value = ''; renderBookmarks(); }
  });
  $('bmFilter').addEventListener('input', (e) => { bmFilter = e.target.value.trim(); renderBookmarks(); });

  // ----- Velg posisjon -----
  let pickTarget = null, pickBlock = new Set(), pickDone = null;
  function openPick(start, block, done) {
    pickTarget = start; pickBlock = block; pickDone = done;
    renderPick();
    openSub('pickPage');
  }
  function renderPick() {
    const list = $('pickList');
    list.textContent = '';
    const row = (html, title, depth, cls, onClick) => {
      const r = document.createElement('button');
      r.className = 'bmrow ' + (cls || '');
      r.style.paddingLeft = 16 + depth * 26 + 'px';
      r.innerHTML = '<span class="bmrow__icon">' + html + '</span><span class="bmrow__title"></span>';
      r.querySelector('.bmrow__title').textContent = title;
      r.addEventListener('click', onClick);
      list.appendChild(r);
    };
    const addRow = (id, title, depth) => {
      const on = pickTarget === id;
      row(on ? folderPickedIcon : folderIcon, title, depth, on ? 'is-picked' : '', () => { pickTarget = id; renderPick(); });
      if (on) row(plusIcon, 'Opprett undermappe', depth + 1, 'is-add', () => createFolder(id, (nid) => { pickTarget = nid; renderPick(); }));
    };
    const walk = (parent, depth) => {
      bm.items.filter((x) => x.type === 'folder' && (x.parent || null) === parent && !pickBlock.has(x.id))
        .sort((a, b) => (a.title || '').localeCompare(b.title || '', 'no'))
        .forEach((f) => { addRow(f.id, f.title, depth); walk(f.id, depth + 1); });
    };
    addRow(null, 'Bokmerker', 0);
    walk(null, 1);
  }
  $('pickCancel').addEventListener('click', () => closeSub('pickPage'));
  $('pickOk').addEventListener('click', () => { const d = pickDone; closeSub('pickPage'); if (d) d(pickTarget); });

  // ----- Rediger bokmerke -----
  let editing = null, editParent = null;
  function openEdit(x) {
    editing = x; editParent = x.parent || null;
    $('editTitle').value = x.title || '';
    $('editUrl').value = x.url || '';
    showEditFolder();
    openSub('editPage');
    setTimeout(() => { $('editTitle').focus(); $('editTitle').select(); Native.showKeyboard(); }, 300);
  }
  function showEditFolder() {
    const b = $('editFolder');
    b.querySelector('.bmrow__icon').innerHTML = folderIcon;
    b.querySelector('.bmrow__title').textContent = editParent ? (byId(editParent) || {}).title || 'Bokmerker' : 'Bokmerker';
  }
  $('editFolder').addEventListener('click', () => {
    $('editTitle').blur(); $('editUrl').blur();
    openPick(editParent, new Set(), (t) => { editParent = t; showEditFolder(); });
  });
  $('editCancel').addEventListener('click', () => closeSub('editPage'));
  $('editSave').addEventListener('click', () => {
    const url = $('editUrl').value.trim();
    if (!url) { toast('Skriv inn en nettadresse'); return; }
    editing.title = $('editTitle').value.trim() || hostOf(url) || url;
    editing.url = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : 'https://' + url;
    editing.parent = editParent;
    saveBm();
    closeSub('editPage');
    exitBmSelect();
    toast('Bokmerket er lagret');
  });

  // ----- Undersider (legger seg over bokmerkene) -----
  const subStack = [];
  function openSub(id) {
    const p = $(id);
    if (!subStack.includes(id)) subStack.push(id);
    body.classList.add('sub-open');
    p.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('is-open')));
  }
  function closeSub(id) {
    const p = $(id);
    const i = subStack.indexOf(id);
    if (i >= 0) subStack.splice(i, 1);
    if (!subStack.length) body.classList.remove('sub-open');
    if (id === 'pickPage') pickDone = null;
    if (document.activeElement) document.activeElement.blur();
    p.classList.remove('is-open');
    setTimeout(() => { if (!p.classList.contains('is-open')) p.hidden = true; }, 300);
  }

  // ----- Felles dialoger -----
  let dlgOk = null, askOk = null;
  function openDialog(el) { el.hidden = false; body.classList.add('dialog-open'); requestAnimationFrame(() => el.classList.add('is-open')); trackRegions(300); }
  function closeDialog(el) {
    el.classList.remove('is-open');
    if (el.id === 'dlg') $('dlgInput').blur();
    setTimeout(() => {
      el.hidden = true;
      if ($('dlg').hidden && $('ask').hidden) body.classList.remove('dialog-open');
      reportRegions();
    }, 220);
  }
  const dialogOpen = () => $('dlg').classList.contains('is-open') || $('ask').classList.contains('is-open');
  function closeDialogs() { if (!$('dlg').hidden) closeDialog($('dlg')); if (!$('ask').hidden) closeDialog($('ask')); }
  function dialog(title, value, okLabel, needChange, onOk) {
    $('dlgTitle').textContent = title;
    $('dlgYes').textContent = okLabel;
    const inp = $('dlgInput');
    inp.value = value || '';
    const check = () => { const v = inp.value.trim(); $('dlgYes').disabled = !v || (needChange && v === value); };
    inp.oninput = check;
    check();
    dlgOk = onOk;
    openDialog($('dlg'));
    setTimeout(() => { inp.focus(); inp.select(); Native.showKeyboard(); }, 60);
  }
  $('dlgNo').addEventListener('click', () => closeDialog($('dlg')));
  $('dlgYes').addEventListener('click', () => {
    const v = $('dlgInput').value.trim();
    if (!v) return;
    const f = dlgOk; closeDialog($('dlg')); if (f) f(v);
  });
  $('dlgInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('dlgYes').disabled) $('dlgYes').click(); });
  function ask(text, okLabel, onOk) {
    $('askText').textContent = text;
    $('askYes').textContent = okLabel;
    askOk = onOk;
    openDialog($('ask'));
  }
  $('askNo').addEventListener('click', () => closeDialog($('ask')));
  $('askYes').addEventListener('click', () => { const f = askOk; closeDialog($('ask')); if (f) f(); });
  ['dlg', 'ask'].forEach((id) => $(id).addEventListener('pointerdown', (e) => { if (e.target === $(id)) closeDialog($(id)); }));

  $('bmBack').addEventListener('click', () => bmBack());
  // Tilbake på bokmerkesiden: lukk det øverste først, så opp en mappe, så lukk siden
  function bmBack() {
    if (dialogOpen()) { closeDialogs(); return; }
    if (bmPopOpen()) { closeBmPops(); return; }
    if (subStack.length) { closeSub(subStack[subStack.length - 1]); return; }
    if (bmSelecting) { exitBmSelect(); return; }
    if (!$('bmSearch').hidden) { $('bmSearchBtn').click(); return; }
    if (bmFolder) { const f = byId(bmFolder); bmFolder = (f && f.parent) || null; renderBookmarks(); return; }
    closePage();
  }
  function resetBookmarksPage() {
    closeDialogs(); closeBmPops();
    subStack.slice().forEach(closeSub);
    exitBmSelect();
    bmFilter = ''; $('bmFilter').value = ''; $('bmSearch').hidden = true;
    bmFolder = null;
  }
  window.__openBookmarks = () => openPageById('bookmarksPage');

  // ---------- Lister: Logg og Nedlastinger (samme oppsett som bokmerker) ----------
  const SVG = {
    back: '<svg viewBox="0 0 24 24"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20"/></svg>',
    dots: '<svg viewBox="0 0 24 24" class="dots"><circle cx="12" cy="5.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18.5" r="1.6"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10.5 10v6M13.5 10v6"/></svg>',
  };
  const lists = {};
  const dayLabel = (t) => {
    const d = new Date(t), now = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((start(now) - start(d)) / 86400000);
    if (diff === 0) return 'I dag';
    if (diff === 1) return 'I går';
    return d.toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  };
  const clock = (t) => new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' });

  function makeListPage(cfg) {
    const p = document.createElement('section');
    p.className = 'page page--light page--bm page--list';
    p.id = cfg.id;
    p.dataset.page = '';
    p.hidden = true;
    p.innerHTML =
      '<header class="tabs-head lp-head"><button class="icon-plain lp-back" aria-label="Tilbake">' + SVG.back + '</button><h1></h1></header>' +
      '<header class="tabs-head tabs-head--select lp-selhead" hidden><button class="selall lp-all"><span class="check"></span><small>Alle</small></button>' +
      '<h1 class="lp-count">0 ble valgt</h1><button class="text-btn lp-cancel">Avbryt</button></header>' +
      '<div class="lg tab-search lp-search" hidden>' + SVG.search + '<input class="lp-filter" type="text" autocomplete="off"></div>' +
      '<div class="list bmlist lp-list"></div>' +
      '<div class="tabs-foot lp-foot"><nav class="lg tabs-pill">' +
      '<button class="btn lp-searchbtn" aria-label="Søk">' + SVG.search + '</button>' +
      '<button class="btn lp-more" aria-label="Mer">' + SVG.dots + '</button></nav></div>' +
      '<nav class="lg select-bar select-bar--wide lp-actions" hidden><button class="sel-act lp-del">' + SVG.del + '<span>Slett</span></button></nav>' +
      '<div class="lg pop pop--foot lp-menu" hidden></div>';
    p.querySelector('h1').textContent = cfg.title;
    p.querySelector('.lp-filter').placeholder = cfg.placeholder;
    cfg.menu.forEach(([act, label]) => {
      const b = document.createElement('button');
      b.className = 'pop__item'; b.dataset.act = act; b.textContent = label;
      p.querySelector('.lp-menu').appendChild(b);
    });
    $('bookmarksPage').after(p);
    p.querySelectorAll('.lg').forEach(glassify);
    const q = (c) => p.querySelector(c);

    let items = [], filter = '', selecting = false;
    const sel = new Set();
    let timer = 0;

    function visible() {
      const f = filter.toLowerCase();
      return f ? items.filter((x) => cfg.text(x).toLowerCase().includes(f)) : items;
    }
    function render() {
      const list = q('.lp-list');
      list.textContent = '';
      const vis = visible();
      if (!vis.length) {
        const e = document.createElement('div');
        e.className = 'group empty';
        e.textContent = filter ? 'Ingen treff' : cfg.empty;
        list.appendChild(e);
      }
      let group = null, label = '';
      vis.forEach((x) => {
        const l = dayLabel(x.t);
        if (l !== label) {
          label = l;
          const h = document.createElement('div'); h.className = 'group-label'; h.textContent = l;
          group = document.createElement('div'); group.className = 'group';
          list.append(h, group);
        }
        const row = document.createElement('button');
        row.className = 'bmrow bmrow--two' + (sel.has(String(x.id)) ? ' is-checked' : '');
        const check = document.createElement('span'); check.className = 'check';
        const text = document.createElement('span'); text.className = 'bmrow__text';
        const t1 = document.createElement('span'); t1.className = 'bmrow__title'; t1.textContent = cfg.line1(x);
        const t2 = document.createElement('span'); t2.className = 'bmrow__sub'; t2.textContent = cfg.line2(x);
        text.append(t1, t2);
        const meta = document.createElement('span'); meta.className = 'bmrow__meta'; meta.textContent = cfg.meta(x);
        row.append(check, cfg.icon(x), text, meta);
        onPress(row, () => {
          if (selecting) { toggle(String(x.id)); return; }
          cfg.open(x);
        }, () => { if (!selecting) enterSelect(); sel.add(String(x.id)); render(); });
        group.appendChild(row);
      });
      if (selecting) updateSel();
    }
    function load() { items = cfg.load(); render(); }
    function toggle(id) { if (sel.has(id)) sel.delete(id); else sel.add(id); render(); }
    function enterSelect() {
      hidePop(q('.lp-menu'));
      selecting = true; sel.clear();
      p.classList.add('is-selecting');
      q('.lp-head').hidden = true; q('.lp-selhead').hidden = false;
      render();
    }
    function exitSelect() {
      if (!selecting) return;
      selecting = false; sel.clear();
      p.classList.remove('is-selecting');
      q('.lp-head').hidden = false; q('.lp-selhead').hidden = true;
      const bar = q('.lp-actions');
      bar.classList.remove('is-open'); setTimeout(() => { if (!selecting) bar.hidden = true; }, 250);
      render();
    }
    function updateSel() {
      q('.lp-count').textContent = sel.size + ' ble valgt';
      const ids = visible().map((x) => String(x.id));
      q('.lp-all .check').classList.toggle('is-checked', ids.length > 0 && ids.every((id) => sel.has(id)));
      const bar = q('.lp-actions');
      if (!sel.size) { bar.classList.remove('is-open'); setTimeout(() => { if (!sel.size) bar.hidden = true; }, 250); return; }
      bar.hidden = false;
      requestAnimationFrame(() => bar.classList.add('is-open'));
    }
    q('.lp-cancel').addEventListener('click', exitSelect);
    q('.lp-all').addEventListener('click', () => {
      const ids = visible().map((x) => String(x.id));
      if (ids.length && ids.every((id) => sel.has(id))) sel.clear(); else ids.forEach((id) => sel.add(id));
      render();
    });
    q('.lp-del').addEventListener('click', () => {
      const chosen = items.filter((x) => sel.has(String(x.id)));
      if (!chosen.length) return;
      ask(cfg.askDelete(chosen), 'Slett', () => {
        cfg.remove(chosen);
        exitSelect();
        load();
        toast(chosen.length === 1 ? 'Slettet' : chosen.length + ' elementer slettet');
      });
    });
    const menu = q('.lp-menu');
    const menuOpen = () => menu.classList.contains('is-open');
    q('.lp-more').addEventListener('click', () => {
      if (menuOpen()) { hidePop(menu); return; }
      placePop(menu, q('.lp-more'));
      showPop(menu);
    });
    q('.lp-list').addEventListener('pointerdown', () => { if (menuOpen()) hidePop(menu); });
    menu.querySelectorAll('.pop__item').forEach((b) => b.addEventListener('click', () => {
      hidePop(menu);
      if (b.dataset.act === 'select') { if (items.length) enterSelect(); else toast(cfg.empty); }
      else cfg.menuAct(b.dataset.act, load);
    }));
    q('.lp-searchbtn').addEventListener('click', () => {
      const s = q('.lp-search');
      s.hidden = !s.hidden;
      if (!s.hidden) setTimeout(() => { q('.lp-filter').focus(); Native.showKeyboard(); }, 50);
      else { filter = ''; q('.lp-filter').value = ''; render(); }
    });
    q('.lp-filter').addEventListener('input', (e) => { filter = e.target.value.trim(); render(); });
    q('.lp-back').addEventListener('click', () => back());

    function back() {
      if (dialogOpen()) { closeDialogs(); return; }
      if (menuOpen()) { hidePop(menu); return; }
      if (selecting) { exitSelect(); return; }
      if (!q('.lp-search').hidden) { q('.lp-searchbtn').click(); return; }
      closePage();
    }
    function reset() {
      clearInterval(timer); timer = 0;
      closeDialogs(); hidePop(menu); exitSelect();
      filter = ''; q('.lp-filter').value = ''; q('.lp-search').hidden = true;
    }
    function open() {
      load();
      clearInterval(timer);
      // Nedlastinger som pågår: oppdater listen hvert sekund
      if (cfg.live) timer = setInterval(() => { if (openPage === cfg.id && !selecting && items.some((x) => x.status === 'running')) load(); }, 1000);
    }
    lists[cfg.id] = { open, back, reset };
  }

  // ----- Logg -----
  const parse = (s, d) => { try { return JSON.parse(s) || d; } catch (e) { return d; } };
  makeListPage({
    id: 'historyPage', title: 'Logg', placeholder: 'Søk i logg', empty: 'Loggen er tom',
    menu: [['select', 'Slett'], ['clear', 'Tøm logg']],
    load: () => parse(Native.getHistory(), []),
    text: (x) => (x.title || '') + ' ' + (x.url || ''),
    line1: (x) => x.title || hostOf(x.url) || x.url,
    line2: (x) => hostOf(x.url),
    meta: (x) => clock(x.t),
    icon: (x) => iconEl({ title: x.title, url: x.url }),
    open: (x) => { closePage(); Native.openUrl(x.url); },
    askDelete: (c) => c.length === 1 ? 'Vil du slette «' + (c[0].title || hostOf(c[0].url)) + '» fra loggen?' : 'Vil du slette ' + c.length + ' elementer fra loggen?',
    remove: (c) => {
      const gone = new Set(c.map((x) => x.id));
      Native.saveHistory(JSON.stringify(parse(Native.getHistory(), []).filter((x) => !gone.has(x.id))));
    },
    menuAct: (act, reload) => {
      if (act === 'clear') ask('Vil du tømme hele loggen?', 'Tøm', () => { Native.saveHistory('[]'); reload(); toast('Loggen er tømt'); });
    },
  });

  // ----- Nedlastinger -----
  const fileSize = (b) => b < 0 ? '' : b < 1024 * 1024 ? (b / 1024).toFixed(1).replace('.', ',') + 'KB' : (b / 1048576).toFixed(1).replace('.', ',') + 'MB';
  const extColors = { pdf: '#e0463c', apk: '#3ddc84', jpg: '#f0a030', jpeg: '#f0a030', png: '#f0a030', webp: '#f0a030', gif: '#f0a030',
    mp4: '#7c5cf0', webm: '#7c5cf0', mov: '#7c5cf0', mp3: '#e0508c', zip: '#8d6e63', doc: '#2b6fe0', docx: '#2b6fe0', xls: '#1f9d55', xlsx: '#1f9d55' };
  makeListPage({
    id: 'downloadsPage', title: 'Nedlastinger', placeholder: 'Søk i nedlastinger', empty: 'Ingen nedlastinger ennå',
    menu: [['select', 'Slett filer']], live: true,
    load: () => parse(Native.getDownloads(), []),
    text: (x) => (x.name || '') + ' ' + (x.host || ''),
    line1: (x) => x.name,
    line2: (x) => x.status === 'running' ? 'Laster ned ' + (x.size > 0 ? Math.round(x.got / x.size * 100) + ' %' : '…')
      : x.status === 'failed' ? 'Nedlastingen feilet' : (x.host || ''),
    meta: (x) => x.status === 'done' ? fileSize(x.size) : '',
    icon: (x) => {
      const ext = ((x.name || '').split('.').pop() || '').toLowerCase();
      const ic = document.createElement('span');
      ic.className = 'bmrow__icon is-letter is-ext';
      ic.style.background = extColors[ext] || '#8e8e93';
      ic.textContent = ext.slice(0, 4).toUpperCase() || 'FIL';
      return ic;
    },
    open: (x) => { if (x.status === 'done') Native.openDownload(String(x.id)); else toast(x.status === 'failed' ? 'Nedlastingen feilet' : 'Laster fortsatt ned'); },
    askDelete: (c) => c.length === 1 ? 'Vil du slette «' + c[0].name + '»? Filen slettes fra telefonen.' : 'Vil du slette ' + c.length + ' filer? De slettes fra telefonen.',
    remove: (c) => Native.deleteDownloads(JSON.stringify(c.map((x) => x.id))),
    menuAct: () => {},
  });

  // ----- Overgang mellom hjemmebaren og menyen nederst på sidene -----
  // Bakgrunnen glir fra den ene formen til den andre, knappene tones inn.
  function morphBg(el, from, ms) {
    if (!el || !from || !from.width) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dx = from.left + from.width / 2 - (r.left + r.width / 2), dy = from.top + from.height / 2 - (r.top + r.height / 2);
    const tf = `translate(${dx}px, ${dy}px) scale(${from.width / r.width}, ${from.height / r.height})`;
    el.querySelectorAll(':scope > .lg__tint, :scope > .lg__shine').forEach((l) =>
      l.animate([{ transform: tf }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(0.25, 1, 0.4, 1)' }));
    const c = el.querySelector(':scope > .lg__content');
    if (c) c.animate([{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1 }], { duration: ms });
  }
  const pillOf = (id) => id && $(id) && $(id).querySelector('.tabs-foot .tabs-pill');
  function instantBar() { body.classList.add('bar-instant'); setTimeout(() => body.classList.remove('bar-instant'), 80); }

  // ---------- Innstillinger: bakgrunn og tekststørrelse ----------
  function setBgClass(id) { body.classList.toggle('bg-dark', !!(window.nioBg && window.nioBg(id).dark)); }
  function renderSettings() {
    const cur = Native.getHomeBg() || 'pastell';
    const grid = $('bgGrid');
    grid.textContent = '';
    (window.NIO_BGS || []).forEach((b) => {
      const el = document.createElement('button');
      el.className = 'bg-swatch' + (b.id === cur ? ' is-on' : '');
      const img = document.createElement('span'); img.className = 'bg-swatch__img'; img.style.background = b.css;
      const name = document.createElement('span'); name.textContent = b.name;
      el.append(img, name);
      el.addEventListener('click', () => { Native.setHomeBg(b.id, !!b.dark); setBgClass(b.id); renderSettings(); });
      grid.appendChild(el);
    });
    const z = Native.getTextZoom() || 100;
    $('zoomSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', +x.dataset.z === z));
  }
  $('zoomSeg').querySelectorAll('button').forEach((x) => x.addEventListener('click', () => { Native.setTextZoom(+x.dataset.z); renderSettings(); }));
  setBgClass(Native.getHomeBg && Native.getHomeBg());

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
    trackRegions(450);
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
  // Hvor havner elementet når animasjonen er ferdig? Måles på en usynlig kopi uten animasjon.
  function finalRectOf(el, extraClass) {
    const c = el.cloneNode(true);
    c.removeAttribute('id');
    c.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    c.hidden = false;
    c.classList.add('no-anim');
    if (extraClass) c.classList.add(extraClass);
    c.style.visibility = 'hidden';
    c.style.pointerEvents = 'none';
    el.parentNode.appendChild(c);
    const r = rectOf(c);
    c.remove();
    return r;
  }
  const full = () => [0, 0, window.innerWidth, window.innerHeight, 0, 30];
  let lastKey = '';
  // anim > 0: send sluttposisjonen én gang, så animerer glasset i nettsiden seg selv dit
  function reportRegions(anim) {
    const R = anim ? finalRectOf : rectOf;
    let blur, hit;
    if (openPage) {
      const page = $(openPage);
      // Søkesiden er flytende glass; de andre sidene er lyse med bare blur (ingen forvrengning)
      blur = [page.classList.contains('page--light') ? [0, 0, window.innerWidth, window.innerHeight, 0, 24, 1] : full()];
      hit = [full()];
    } else {
      const bar = R($('bar'));
      // Hjemmesiden: hvit bar med bare blur (r[6] = ingen forvrengning)
      const soft = (r) => (state.isHome ? r.concat([14, 1]) : r);
      blur = [soft(bar)]; hit = [bar];
      if (menuOpen) { blur.push(soft(anim ? finalRectOf(menuPop, 'is-open') : rectOf(menuPop))); hit = [full()]; }
      if (!upd.hidden) { const u = anim ? finalRectOf(upd, 'is-open') : rectOf(upd); blur.push(u); hit.push(u); }
    }
    const key = JSON.stringify({ hit, blur, vw: window.innerWidth, sheet: !!(openPage || menuOpen) });
    if (key === lastKey) return;
    lastKey = key;
    Native.setRegions(key.slice(0, -1) + ',"anim":' + (anim || 0) + '}');
  }
  let settleTimer = 0, animUntil = 0;
  function trackRegions(ms) {
    animUntil = performance.now() + ms;
    reportRegions(ms);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => reportRegions(0), ms + 40);   // rett opp til slutt, uten animasjon
  }
  window.addEventListener('resize', () => trackRegions(250));
  new ResizeObserver(() => { if (performance.now() > animUntil) trackRegions(450); }).observe($('bar'));

  // Tegn menyen én gang usynlig ved oppstart, så første trykk på ⋮ ikke hakker
  setTimeout(() => {
    if (menuOpen) return;
    menuPop.style.visibility = 'hidden';
    menuPop.hidden = false;
    menuPop.classList.add('is-open', 'no-anim');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (menuOpen) { menuPop.style.visibility = ''; menuPop.classList.remove('no-anim'); return; }
      menuPop.classList.remove('is-open', 'no-anim');
      menuPop.hidden = true;
      menuPop.style.visibility = '';
    }));
  }, 1200);

  reportRegions();
  Native.ready();
})();
