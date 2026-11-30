package no.nettleser;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Nettleseren.
 *
 *  ┌──────────────────────────────┐
 *  │ OverlayWebView (bar.html)    │  glassbaren: tint, glans, knapper, ark
 *  │   + glass.js (inni siden)    │  stil 4-glasset: blur + forvrengning bak baren
 *  │ tabContainer → WebView       │  selve nettsiden (én per fane)
 *  └──────────────────────────────┘
 */
public class MainActivity extends Activity {

    /** Hjemmesiden ligger i appen (web/home) og serveres på denne adressen. */
    private static final String HOME = "https://nio.home/";
    private static final String HOME_HOST = "nio.home";
    private static final String PREFS = "nettleser";

    private FrameLayout root, tabContainer;
    private String glassJs = "";                 // web/inject/glass.js
    private JSONArray glassRects = new JSONArray(); // glassflatene fra baren (CSS-px)
    private int glassAnim = 0;
    private String pendingUpdateName = null;
    private Library lib;
    private float swipeX, swipeY;
    private boolean swipeDone;                      // ms: glasset animerer seg selv til nye mål (én gang)
    private int uiWidthCss = 0;
    private SharedPreferences settings;
    private UpdateManager updater;
    private boolean resumed = false;
    private long startedAt = 0, lastUpdateCheck = 0;

    /** Ekstra info per fane: låst, forhåndsbilde og ikon. */
    private static class TabInfo { boolean locked; String thumb = ""; String icon = ""; }
    private final java.util.Map<WebView, TabInfo> info = new java.util.HashMap<>();
    private TabInfo info(WebView w) { TabInfo t = info.get(w); if (t == null) { t = new TabInfo(); info.put(w, t); } return t; }

    private void toastUi(String text) {
        if (uiReady) ui.evaluateJavascript("window.__toast && __toast(" + JSONObject.quote(text) + ")", null);
    }
    private OverlayWebView ui;

    private final List<WebView> tabs = new ArrayList<>();
    private int current = -1;

    private boolean uiReady = false, sheetOpen = false;
    private int progress = 100;
    private boolean loading = false;
    private float density;
    private int navInset = 0, imeInset = 0, statusInset = 0;

    // ---------------------------------------------------------------------

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        density = getResources().getDisplayMetrics().density;
        boolean night = isNight();

        Window window = getWindow();
        window.setDecorFitsSystemWindows(false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) window.setNavigationBarContrastEnforced(false);

        root = new FrameLayout(this);
        root.setBackgroundColor(night ? Color.BLACK : Color.WHITE);

        // Nettsidene. Trykk her lukker tastaturet/arkene i baren.
        tabContainer = new FrameLayout(this) {
            @Override
            public boolean dispatchTouchEvent(MotionEvent e) {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    if (uiReady) ui.evaluateJavascript("document.activeElement && document.activeElement.blur()", null);
                    swipeX = e.getX(); swipeY = e.getY(); swipeDone = false;
                }
                // Dra opp/ned på siden: baren blir liten/stor selv om siden ikke kan blas
                if (e.getActionMasked() == MotionEvent.ACTION_MOVE && !swipeDone && !onHome()) {
                    float dy = e.getY() - swipeY, dx = e.getX() - swipeX;
                    float slop = 24 * density;
                    if (Math.abs(dy) > slop && Math.abs(dy) > Math.abs(dx) * 1.5f) {
                        swipeDone = true;
                        setCompact(dy < 0);
                    }
                }
                return super.dispatchTouchEvent(e);
            }
        };
        root.addView(tabContainer, new FrameLayout.LayoutParams(-1, -1));

        settings = getSharedPreferences("settings", Context.MODE_PRIVATE);
        glassJs = readAsset("inject/glass.js");
        lib = new Library(this, prefs());

        ui = new OverlayWebView(this);
        setupUi(ui);
        root.addView(ui, new FrameLayout.LayoutParams(-1, -1));

        root.setOnApplyWindowInsetsListener((v, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            statusInset = bars.top;
            navInset = bars.bottom;
            imeInset = Math.max(0, ime.bottom);
            applyInsets();
            return insets;
        });

        setContentView(root);

        // Mørke ikoner i statuslinjen i lys modus (må gjøres etter setContentView)
        WindowInsetsController ic = window.getInsetsController();
        if (ic != null) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            ic.setSystemBarsAppearance(night ? 0 : light, light);
        }

        restoreTabs();

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        // Lenke åpnet fra en annen app
        handleIntent(getIntent());

        // Oppdatering fra GitHub: lastes ned i bakgrunnen, og du får et varsel med "Oppdater".
        // Den installeres bare når du selv trykker (ellers spør Android/Play Protect av seg selv).
        startedAt = System.currentTimeMillis();
        updater = new UpdateManager(this, new UpdateManager.Listener() {
            @Override public void onReady(int version) { onNeedsConfirm(updater.releaseName()); }
            @Override public void onNeedsConfirm(String name) {
                pendingUpdateName = name;
                if (uiReady) ui.evaluateJavascript("window.__updateAvailable && __updateAvailable(" + JSONObject.quote(name) + ")", null);
            }
            @Override public void onStatus(String text) { toastUi(text); }
        });
        root.postDelayed(() -> updater.checkAndDownload(), 1500);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            newTab(intent.getData().toString());
        }
    }

    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private static boolean isHomeUrl(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        return HOME_HOST.equals(u.getHost());
    }

    private boolean onHome() {
        WebView w = web();
        return w == null || w.getUrl() == null || isHomeUrl(w.getUrl());
    }

    /** Gir hjemmesiden beskjed om hvor statuslinjen og baren er. */
    private void pushHomeInsets(WebView w) {
        if (w == null || !isHomeUrl(w.getUrl())) return;
        int top = Math.round(statusInset / density);
        w.evaluateJavascript("document.documentElement.style.setProperty('--inset-top','" + top + "px')", null);
    }

    private void applyInsets() {
        FrameLayout.LayoutParams tp = (FrameLayout.LayoutParams) tabContainer.getLayoutParams();
        // Hjemmesiden går helt opp bak statuslinjen; vanlige nettsider starter under den
        tp.topMargin = onHome() ? 0 : statusInset;
        tp.bottomMargin = imeInset;
        tabContainer.setLayoutParams(tp);

        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) ui.getLayoutParams();
        lp.bottomMargin = imeInset;
        ui.setLayoutParams(lp);
        int cssBottom = Math.round((imeInset > 0 ? 0 : navInset) / density);
        int cssTop = Math.round(statusInset / density);
        if (uiReady) ui.evaluateJavascript(
                "document.documentElement.style.setProperty('--inset-bottom','" + cssBottom + "px');" +
                "document.documentElement.style.setProperty('--inset-top','" + cssTop + "px')", null);
        pushHomeInsets(web());
        pushGlass(web());
        updateBarIcons();
    }

    /** Mørke ikoner i statuslinjen i lys modus og på den lyse hjemmesiden. */
    private void updateBarIcons() {
        WindowInsetsController ic = getWindow().getInsetsController();
        if (ic == null) return;
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        boolean darkHome = onHome() && prefs().getBoolean("homeBgDark", false);
        ic.setSystemBarsAppearance(darkHome ? 0 : (!isNight() || onHome()) ? light : 0, light);
    }

    // ---------------------------------------------------------------------
    // Glassbaren
    // ---------------------------------------------------------------------

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void setupUi(OverlayWebView w) {
        w.setBackgroundColor(Color.TRANSPARENT);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(true);
        s.setDomStorageEnabled(true);
        // Bare baren (vår egen lokale side) får snakke med Android – aldri nettsidene.
        w.addJavascriptInterface(new Bridge(), "Native");
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // baren skal aldri navigere bort
            }
        });
        w.loadUrl("file:///android_asset/bar.html");
    }

    private class Bridge {
        @JavascriptInterface public void ready() { runOnUiThread(() -> { uiReady = true; lastMediaSig = ""; applyInsets(); pushState();
            if (pendingUpdateName != null) ui.evaluateJavascript("window.__updateAvailable && __updateAvailable(" + JSONObject.quote(pendingUpdateName) + ")", null); }); }
        @JavascriptInterface public void navigate(String text) { runOnUiThread(() -> load(toUrl(text))); }
        @JavascriptInterface public void openUrl(String url) { runOnUiThread(() -> load(url)); }
        @JavascriptInterface public void back() { runOnUiThread(() -> { WebView w = web(); if (w != null && w.canGoBack()) w.goBack(); }); }
        @JavascriptInterface public void forward() { runOnUiThread(() -> { WebView w = web(); if (w != null && w.canGoForward()) w.goForward(); }); }
        @JavascriptInterface public void home() { runOnUiThread(() -> load(HOME)); }
        @JavascriptInterface public void reload() { runOnUiThread(() -> { WebView w = web(); if (w != null) w.reload(); }); }
        @JavascriptInterface public void stop() { runOnUiThread(() -> { WebView w = web(); if (w != null) w.stopLoading(); }); }
        @JavascriptInterface public String getBookmarks() { return bookmarksJson(); }
        @JavascriptInterface public String getHistory() { return lib.getHistory(); }
        @JavascriptInterface public String getHomeBg() { return prefs().getString("homeBg", "pastell"); }
        @JavascriptInterface public void setHomeBg(String id, boolean dark) {
            prefs().edit().putString("homeBg", id).putBoolean("homeBgDark", dark).apply();
            runOnUiThread(() -> { for (WebView t : tabs) if (isHomeUrl(t.getUrl())) t.evaluateJavascript("window.__nioRefresh && __nioRefresh()", null); updateBarIcons(); });
        }
        @JavascriptInterface public int getTextZoom() { return prefs().getInt("textZoom", 100); }
        @JavascriptInterface public void setTextZoom(int z) {
            prefs().edit().putInt("textZoom", z).apply();
            runOnUiThread(() -> { for (WebView t : tabs) t.getSettings().setTextZoom(z); });
        }
        @JavascriptInterface public void saveHistory(String json) { lib.saveHistory(json); }
        @JavascriptInterface public String getDownloads() { return lib.getDownloads(); }
        @JavascriptInterface public void openDownload(String id) { runOnUiThread(() -> { if (!lib.openDownload(Long.parseLong(id))) toastUi("Kan ikke åpne filen"); }); }
        @JavascriptInterface public void deleteDownloads(String json) { lib.deleteDownloads(json); }
        @JavascriptInterface public boolean getAdblock() { return lib.adblockOn(); }
        @JavascriptInterface public void setAdblock(boolean on) { lib.setAdblock(on); runOnUiThread(() -> { WebView w = web(); if (w != null && !isHomeUrl(w.getUrl())) w.reload(); }); }
        @JavascriptInterface public void saveBookmarks(String json) { runOnUiThread(() -> MainActivity.this.saveBookmarks(json)); }
        @JavascriptInterface public void shareText(String text) { runOnUiThread(() -> MainActivity.this.shareText(text)); }
        @JavascriptInterface public void newTab() { runOnUiThread(() -> MainActivity.this.newTab(HOME)); }
        @JavascriptInterface public void switchTab(int i) { runOnUiThread(() -> showTab(i)); }
        @JavascriptInterface public void closeTab(int i) { runOnUiThread(() -> MainActivity.this.closeTab(i)); }
        @JavascriptInterface public void share() { runOnUiThread(MainActivity.this::share); }
        @JavascriptInterface public void setRegions(String json) { runOnUiThread(() -> applyRegions(json)); }
        @JavascriptInterface public void installUpdate() { runOnUiThread(() -> { if (!updater.showPendingConfirm()) updater.install(true); }); }
        @JavascriptInterface public void copy(String text) {
            runOnUiThread(() -> {
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(android.content.ClipData.newPlainText("Adresse", text));
            });
        }
        @JavascriptInterface public void captureThumb() { runOnUiThread(() -> { MainActivity.this.captureThumb(web()); pushState(); }); }
        @JavascriptInterface public void setLocked(String indexes, boolean locked) {
            runOnUiThread(() -> { for (int i : parseIdx(indexes)) if (i < tabs.size()) info(tabs.get(i)).locked = locked; saveTabs(); pushState(); });
        }
        @JavascriptInterface public void closeTabs(String indexes) { runOnUiThread(() -> closeTabsAt(parseIdx(indexes), false)); }
        @JavascriptInterface public void closeAllTabs() {
            runOnUiThread(() -> { int[] all = new int[tabs.size()]; for (int i = 0; i < all.length; i++) all[i] = i; closeTabsAt(all, false); });
        }
        @JavascriptInterface public void suggest(String q) { fetchSuggestions(q); }
        @JavascriptInterface public void showKeyboard() {
            runOnUiThread(() -> {
                ui.requestFocus();
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                imm.showSoftInput(ui, InputMethodManager.SHOW_IMPLICIT);
            });
        }
    }

    private void applyRegions(String json) {
        try {
            JSONObject o = new JSONObject(json);
            ui.setHitRects(toPx(o.getJSONArray("hit")));
            glassRects = o.getJSONArray("blur");
            glassAnim = o.optInt("anim", 0);
            uiWidthCss = o.optInt("vw", uiWidthCss);
            pushGlass(web());
            sheetOpen = o.optBoolean("sheet", false);
        } catch (JSONException ignored) { }
    }

    private float[][] toPx(JSONArray a) throws JSONException {
        float[][] out = new float[a.length()][];
        for (int i = 0; i < a.length(); i++) {
            JSONArray r = a.getJSONArray(i);
            out[i] = new float[]{
                    (float) r.getDouble(0) * density, (float) r.getDouble(1) * density,
                    (float) r.getDouble(2) * density, (float) r.getDouble(3) * density,
                    (float) r.optDouble(4, 0) * density};
        }
        return out;
    }

    // ---------------------------------------------------------------------
    // Glasset (stil 4) inni nettsiden
    // ---------------------------------------------------------------------

    /** Glasset er alltid "Klart": blur 6, forvrengning 190, metning 110 %, tint 30 %. */
    private static final double GLASS_BLUR = 6, GLASS_DISTORTION = 190, GLASS_SATURATE = 110;

    /** Legger stil 4-glasset inn i nettsiden, akkurat under glassflatene i baren. */
    private void pushGlass(WebView w) {
        if (w == null || glassJs.isEmpty() || uiWidthCss <= 0) return;
        try {
            JSONObject cfg = new JSONObject();
            cfg.put("rects", glassRects);
            cfg.put("vw", uiWidthCss);
            cfg.put("offsetY", (onHome() ? 0 : statusInset) / density);
            cfg.put("blur", GLASS_BLUR);
            cfg.put("distortion", GLASS_DISTORTION);
            cfg.put("saturate", GLASS_SATURATE);
            cfg.put("anim", glassAnim);
            glassAnim = 0;
            String c = cfg.toString();
            w.evaluateJavascript("window.__nioGlassSet ? __nioGlassSet(" + c + ") : 0", v -> {
                if (!"1".equals(v)) w.evaluateJavascript(glassJs + "(" + c + ");", null);
            });
        } catch (JSONException ignored) { }
    }

    // ---------------------------------------------------------------------
    // Scrolling og farge under baren
    // ---------------------------------------------------------------------

    private boolean compact = false;
    private int scrollAcc = 0;
    private String tone = "";

    private void setCompact(boolean on) {
        if (on == compact) return;
        compact = on;
        scrollAcc = 0;
        if (uiReady) ui.evaluateJavascript("window.__scrollMode && __scrollMode(" + on + ")", null);
    }

    /** Blar du ned: liten bar med bare adressen. Blar du opp: hele baren. */
    private void onPageScroll(int y, int dy) {
        int slop = Math.round(10 * density);
        if (y <= slop) { setCompact(false); }
        else {
            if ((dy > 0) != (scrollAcc > 0)) scrollAcc = 0;
            scrollAcc += dy;
            if (scrollAcc > 3 * slop) setCompact(true);
            else if (scrollAcc < -3 * slop) setCompact(false);
        }
        probeTone(140);
    }

    private final Runnable toneProbe = this::runToneProbe;

    /** Sjekk (litt forsinket) om det er lyst eller mørkt under baren. */
    private void probeTone(long delayMs) {
        root.removeCallbacks(toneProbe);
        root.postDelayed(toneProbe, delayMs);
    }

    private void runToneProbe() {
        WebView w = web();
        if (w == null || !uiReady) return;
        w.evaluateJavascript("window.__nioTone ? __nioTone() : -1", value -> {
            double lum;
            try { lum = Double.parseDouble(value); } catch (Exception e) { return; }
            if (lum < 0) return; // bilde eller ukjent: behold fargen vi har
            // Litt "treghet" så den ikke blinker frem og tilbake rundt grensen
            String t = tone.equals("dark") ? (lum > 0.6 ? "light" : "dark") : (lum < 0.45 ? "dark" : "light");
            if (!t.equals(tone)) {
                tone = t;
                ui.evaluateJavascript("window.__tone && __tone('" + t + "')", null);
            }
        });
    }

    /** Søkeforslag fra Google mens du skriver. */
    private void fetchSuggestions(String q) {
        new Thread(() -> {
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(
                        "https://suggestqueries.google.com/complete/search?client=firefox&hl=no&q="
                                + URLEncoder.encode(q, StandardCharsets.UTF_8)).openConnection();
                c.setConnectTimeout(4000);
                c.setReadTimeout(4000);
                String body = new String(c.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
                JSONArray list = new JSONArray(body).getJSONArray(1);
                String js = "window.__suggestions && __suggestions(" + JSONObject.quote(q) + "," + list + ")";
                runOnUiThread(() -> { if (uiReady) ui.evaluateJavascript(js, null); });
            } catch (Exception ignored) { }
        }).start();
    }

    private String readAsset(String name) {
        try (java.io.InputStream in = getAssets().open(name)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8").trim();
        } catch (IOException e) {
            return "";
        }
    }

    private boolean statePosted = false;
    private String lastMediaSig = "";

    /** Sender tilstanden til baren – høyst én gang per bilde (frame). */
    private void pushState() {
        if (!uiReady || statePosted) return;
        statePosted = true;
        root.postOnAnimation(() -> { statePosted = false; pushStateNow(); });
    }

    private void pushStateNow() {
        if (!uiReady) return;
        WebView w = web();
        try {
            JSONObject s = new JSONObject();
            String url = w != null && w.getUrl() != null ? w.getUrl() : "";
            s.put("url", url);
            s.put("title", w != null && w.getTitle() != null ? w.getTitle() : "");
            s.put("canBack", w != null && w.canGoBack());
            s.put("canForward", w != null && w.canGoForward());
            s.put("progress", progress);
            s.put("loading", loading);
            s.put("isHome", onHome());
            s.put("version", BuildConfig.VERSION_NAME);
            JSONArray t = new JSONArray();
            StringBuilder sig = new StringBuilder();
            for (WebView tw : tabs) {
                JSONObject o = new JSONObject();
                o.put("title", tw.getTitle() != null ? tw.getTitle() : "");
                o.put("url", tw.getUrl() != null ? tw.getUrl() : "");
                TabInfo ti = info(tw);
                o.put("locked", ti.locked);
                t.put(o);
                sig.append(System.identityHashCode(ti)).append(':').append(ti.thumb.hashCode()).append(':').append(ti.icon.hashCode()).append(';');
            }
            s.put("tabs", t);
            // Forhåndsbilder og ikoner er store: send dem bare når de har endret seg
            if (!sig.toString().equals(lastMediaSig)) {
                lastMediaSig = sig.toString();
                JSONArray media = new JSONArray();
                for (WebView tw : tabs) {
                    TabInfo ti = info(tw);
                    media.put(new JSONObject().put("thumb", ti.thumb).put("icon", ti.icon));
                }
                s.put("media", media);
            }
            s.put("current", current);
            ui.evaluateJavascript("window.__state && window.__state(" + s + ")", null);
        } catch (JSONException ignored) { }
    }

    // ---------------------------------------------------------------------
    // Faner
    // ---------------------------------------------------------------------

    private WebView web() {
        return current >= 0 && current < tabs.size() ? tabs.get(current) : null;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView createWebView() {
        WebView w = new WebView(this);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(prefs().getInt("textZoom", 100));   // ikke telefonens skriftstørrelse (den gjorde f.eks. Google for stor)
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setAllowFileAccess(false);

        // Ingen "strekk"-effekt når man drar forbi toppen/bunnen
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setOnScrollChangeListener((v, x, y, ox, oy) -> {
            if (v != web()) return;
            onPageScroll(y, y - oy);
        });

        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                if (HOME_HOST.equals(uri.getHost()) && "/settings".equals(uri.getPath())) {
                    if (uiReady) ui.evaluateJavascript("window.__openSettings && __openSettings()", null);
                    return true;
                }
                if (HOME_HOST.equals(uri.getHost()) && "/bookmarks".equals(uri.getPath())) {
                    if (uiReady) ui.evaluateJavascript("window.__openBookmarks && __openBookmarks()", null);
                    return true;
                }
                if (HOME_HOST.equals(uri.getHost()) && "/search".equals(uri.getPath())) {
                    if (uiReady) ui.evaluateJavascript("window.__openSearch && __openSearch()", null);
                    return true;
                }
                if (scheme.equals("http") || scheme.equals("https")) return false;
                if (request.hasGesture()) {
                    openExternal(uri.toString(), view);
                } else if (uri.toString().startsWith("intent:")) {
                    // Siden prøvde å åpne en app av seg selv: bruk nettversjonen i stedet, hvis den finnes
                    try {
                        String fb = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url");
                        if (fb != null && (fb.startsWith("https://") || fb.startsWith("http://"))) view.loadUrl(fb);
                    } catch (java.net.URISyntaxException ignored) { }
                }
                return true;
            }

            /** Hjemmesiden (https://nio.home/...) hentes fra appens egne filer, ikke fra nettet. */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!HOME_HOST.equals(u.getHost())) return lib.block(u, request.isForMainFrame());
                String path = u.getPath() == null ? "/" : u.getPath();
                if (path.equals("/prefs.json")) {
                    String p = "{\"bg\":" + JSONObject.quote(prefs().getString("homeBg", "pastell")) + "}";
                    return new WebResourceResponse("application/json", "utf-8", new ByteArrayInputStream(p.getBytes(StandardCharsets.UTF_8)));
                }
                if (path.equals("/bookmarks.json")) {
                    return new WebResourceResponse("application/json", "utf-8",
                            new ByteArrayInputStream(bookmarksJson().getBytes(StandardCharsets.UTF_8)));
                }
                if (path.equals("/") || path.isEmpty()) path = "/home.html";
                else if (!path.contains(".")) path = path + ".html";
                if (path.contains("..")) return null;
                String mime = path.endsWith(".css") ? "text/css"
                        : path.endsWith(".js") ? "application/javascript"
                        : path.endsWith(".svg") ? "image/svg+xml"
                        : path.endsWith(".png") ? "image/png"
                        : path.endsWith(".jpg") || path.endsWith(".jpeg") ? "image/jpeg"
                        : path.endsWith(".webp") ? "image/webp" : "text/html";
                try {
                    return new WebResourceResponse(mime, "utf-8", getAssets().open("home" + path));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                            new ByteArrayInputStream("Fant ikke siden".getBytes(StandardCharsets.UTF_8)));
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                if (view == web()) { loading = true; progress = 5; setCompact(false); applyInsets(); pushState(); }
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                pushHomeInsets(view);
                pushGlass(view);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pushHomeInsets(view);
                if (view == web()) { loading = false; progress = 100; applyInsets(); pushState(); }
                pushGlass(view);
                probeTone(150);
                saveTabs();
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                if (!isHomeUrl(url)) lib.addHistory(url, view.getTitle());
                if (view == web()) { applyInsets(); pushState(); }
                pushGlass(view);
            }
        });

        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (view != web()) return;
                progress = newProgress;
                loading = newProgress < 100;
                pushState();
                if (newProgress > 30) pushGlass(view);
            }

            @Override
            public void onReceivedTitle(WebView view, String title) {
                lib.updateHistoryTitle(view.getUrl(), title);
                pushState();
            }

            @Override
            public void onReceivedIcon(WebView view, Bitmap icon) {
                info(view).icon = toDataUrl(Bitmap.createScaledBitmap(icon, 48, 48, true), Bitmap.CompressFormat.PNG, 100);
                pushState();
            }
        });

        w.setDownloadListener((url, ua, cd, mime, len) -> {
            String name = lib.download(url, ua, cd, mime);
            if (name != null) toastUi("Laster ned " + name);
            else openExternal(url, w);
        });
        return w;
    }

    private void newTab(String url) {
        WebView w = createWebView();
        tabs.add(w);
        showTab(tabs.size() - 1);
        w.loadUrl(url);
        saveTabs();
    }

    private void showTab(int i) {
        if (i < 0 || i >= tabs.size()) return;
        WebView old = web();
        if (old != null) { captureThumb(old); old.onPause(); tabContainer.removeView(old); }
        current = i;
        WebView w = tabs.get(i);
        tabContainer.addView(w, new FrameLayout.LayoutParams(-1, -1));
        w.onResume();
        pushGlass(w);
        setCompact(false);
        applyInsets();
        probeTone(300);
        loading = w.getProgress() < 100;
        progress = w.getProgress();
        pushState();
        saveTabs();
    }

    private void closeTab(int i) {
        if (i < 0 || i >= tabs.size()) return;
        WebView w = tabs.get(i);
        boolean wasCurrent = i == current;
        if (wasCurrent) { tabContainer.removeView(w); current = -1; }
        tabs.remove(i);
        info.remove(w);
        w.destroy();
        if (tabs.isEmpty()) { newTab(HOME); return; }
        if (wasCurrent) showTab(Math.min(i, tabs.size() - 1));
        else { if (i < current) current--; pushState(); saveTabs(); }
    }

    /** Lukker flere faner. Låste faner lukkes ikke (med mindre force). */
    private void closeTabsAt(int[] idx, boolean force) {
        java.util.List<WebView> toClose = new ArrayList<>();
        for (int i : idx) if (i >= 0 && i < tabs.size() && (force || !info(tabs.get(i)).locked)) toClose.add(tabs.get(i));
        if (toClose.isEmpty()) { pushState(); return; }
        WebView cur = web();
        boolean curClosed = toClose.contains(cur);
        if (curClosed) { tabContainer.removeView(cur); current = -1; }
        for (WebView w : toClose) { tabs.remove(w); info.remove(w); w.destroy(); }
        if (tabs.isEmpty()) { newTab(HOME); return; }
        if (curClosed) showTab(0); else { current = tabs.indexOf(cur); pushState(); saveTabs(); }
    }

    private static int[] parseIdx(String json) {
        try {
            JSONArray a = new JSONArray(json);
            int[] r = new int[a.length()];
            for (int i = 0; i < r.length; i++) r[i] = a.getInt(i);
            return r;
        } catch (JSONException e) { return new int[0]; }
    }

    /** Lite bilde av fanen til fanesiden. */
    private void captureThumb(WebView w) {
        if (w == null || w.getWidth() == 0 || w.getHeight() == 0) return;
        try {
            float k = 0.25f;
            Bitmap b = Bitmap.createBitmap(Math.round(w.getWidth() * k), Math.round(w.getHeight() * k), Bitmap.Config.ARGB_8888);
            android.graphics.Canvas c = new android.graphics.Canvas(b);
            c.scale(k, k);
            c.translate(-w.getScrollX(), -w.getScrollY());
            w.draw(c);
            // Komprimeringen tar tid: gjør den i bakgrunnen så appen ikke hakker
            TabInfo ti = info(w);
            new Thread(() -> {
                String url = toDataUrl(b, Bitmap.CompressFormat.JPEG, 60);
                b.recycle();
                runOnUiThread(() -> { ti.thumb = url; pushState(); });
            }).start();
        } catch (Throwable ignored) { }
    }

    private static String toDataUrl(Bitmap b, Bitmap.CompressFormat fmt, int q) {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        b.compress(fmt, q, o);
        return "data:image/" + (fmt == Bitmap.CompressFormat.PNG ? "png" : "jpeg") + ";base64,"
                + android.util.Base64.encodeToString(o.toByteArray(), android.util.Base64.NO_WRAP);
    }

    private void load(String url) {
        WebView w = web();
        if (w == null) { newTab(url); return; }
        w.loadUrl(url);
    }

    /** Gjør det som er skrevet i adressefeltet om til en adresse eller et Google-søk. */
    private static String toUrl(String text) {
        String t = text.trim();
        if (t.matches("^[a-zA-Z][a-zA-Z0-9+.-]*://.*")) return t;
        boolean looksLikeHost = !t.contains(" ") && (t.matches("^[^/]+\\.[a-zA-Z]{2,}(/.*)?$") || t.startsWith("localhost"));
        if (looksLikeHost) return "https://" + t;
        return "https://www.google.com/search?q=" + URLEncoder.encode(t, StandardCharsets.UTF_8);
    }

    private void openExternal(String url, WebView from) {
        try {
            Intent intent = url.startsWith("intent:")
                    ? Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                    : new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.setComponent(null);
            intent.setSelector(null);
            startActivity(intent);
        } catch (ActivityNotFoundException | java.net.URISyntaxException e) {
            if (url.startsWith("intent:")) {
                try {
                    String fallback = Intent.parseUri(url, Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url");
                    if (fallback != null && from != null) from.loadUrl(fallback);
                } catch (java.net.URISyntaxException ignored) { }
            }
        }
    }

    private void share() {
        WebView w = web();
        if (w == null || w.getUrl() == null) return;
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, w.getUrl());
        send.putExtra(Intent.EXTRA_SUBJECT, w.getTitle());
        startActivity(Intent.createChooser(send, null));
    }

    // ---------------------------------------------------------------------
    // Bokmerker og lagring
    // ---------------------------------------------------------------------

    /** Bokmerker og mapper: {items:[{id,type:"bm"|"folder",title,url,icon,parent,added}], sort}. Eies av bar.js. */
    private String bookmarksJson() {
        String json = prefs().getString("bm2", null);
        if (json != null) return json;
        // Gamle bokmerker (bare tittel og adresse) flyttes over
        JSONObject root = new JSONObject();
        try {
            JSONArray items = new JSONArray();
            JSONArray old = new JSONArray(prefs().getString("bookmarks", "[]"));
            long now = System.currentTimeMillis();
            for (int i = 0; i < old.length(); i++) {
                JSONArray b = old.getJSONArray(i);
                items.put(new JSONObject().put("id", "old" + i).put("type", "bm").put("title", b.getString(0))
                        .put("url", b.getString(1)).put("added", now - i));
            }
            root.put("items", items).put("sort", "custom");
        } catch (JSONException ignored) { }
        return root.toString();
    }

    private void saveBookmarks(String json) {
        prefs().edit().putString("bm2", json).apply();
        // Hjemmesiden viser bokmerkene som snarveier: oppdater den
        for (WebView w : tabs) if (isHomeUrl(w.getUrl())) w.evaluateJavascript("window.__nioRefresh && __nioRefresh()", null);
    }

    private void shareText(String text) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text);
        startActivity(Intent.createChooser(send, null));
    }

    private SharedPreferences prefs() { return getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private void saveTabs() {
        JSONArray a = new JSONArray();
        JSONArray locked = new JSONArray();
        for (int i = 0; i < tabs.size(); i++) {
            WebView w = tabs.get(i);
            a.put(w.getUrl() != null ? w.getUrl() : HOME);
            if (info(w).locked) locked.put(i);
        }
        prefs().edit().putString("tabs", a.toString()).putString("locked", locked.toString()).putInt("current", current).apply();
    }

    /** Henter fanene fra forrige gang, men åpner alltid på hjemmesiden. */
    private void restoreTabs() {
        int homeIndex = -1;
        try {
            JSONArray a = new JSONArray(prefs().getString("tabs", "[]"));
            for (int i = 0; i < a.length(); i++) {
                String url = a.getString(i);
                WebView w = createWebView();
                tabs.add(w);
                w.loadUrl(url);
                if (homeIndex < 0 && isHomeUrl(url)) homeIndex = i;
            }
            for (int i : parseIdx(prefs().getString("locked", "[]"))) if (i < tabs.size()) info(tabs.get(i)).locked = true;
        } catch (JSONException ignored) { }
        if (homeIndex >= 0) showTab(homeIndex);
        else newTab(HOME);
    }

    // ---------------------------------------------------------------------
    // Tilbake-knappen
    // ---------------------------------------------------------------------

    private void handleBack() {
        if (sheetOpen) { ui.evaluateJavascript("window.__closeSheets && __closeSheets()", null); return; }
        if (imeInset > 0) {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            imm.hideSoftInputFromWindow(root.getWindowToken(), 0);
            ui.evaluateJavascript("document.activeElement && document.activeElement.blur()", null);
            return;
        }
        WebView w = web();
        if (w != null && w.canGoBack()) { w.goBack(); return; }
        if (tabs.size() > 1) { closeTab(current); return; }
        finish();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        handleBack(); // Android 11–12 (nyere bruker OnBackInvokedCallback)
    }

    @Override
    protected void onStop() {
        super.onStop();
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        saveTabs();
        WebView w = web();
        if (w != null) w.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (updater != null) {
            if (System.currentTimeMillis() - lastUpdateCheck > 10 * 60 * 1000) {
                lastUpdateCheck = System.currentTimeMillis();
                root.postDelayed(() -> updater.checkAndDownload(), 1500);
            }
        }
        WebView w = web();
        if (w != null) w.onResume();
    }

    @Override
    protected void onDestroy() {
        for (WebView w : tabs) w.destroy();
        ui.destroy();
        super.onDestroy();
    }
}
