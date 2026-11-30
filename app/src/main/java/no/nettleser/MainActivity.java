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
    private int uiWidthCss = 0;
    private SharedPreferences settings;
    private UpdateManager updater;
    private OverlayWebView ui;

    private final List<WebView> tabs = new ArrayList<>();
    private int current = -1;
    private final List<String[]> bookmarks = new ArrayList<>(); // {title, url}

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
                }
                return super.dispatchTouchEvent(e);
            }
        };
        root.addView(tabContainer, new FrameLayout.LayoutParams(-1, -1));

        settings = getSharedPreferences("settings", Context.MODE_PRIVATE);
        glassJs = readAsset("inject/glass.js");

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

        loadBookmarks();
        restoreTabs();

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        // Lenke åpnet fra en annen app
        handleIntent(getIntent());

        // Se etter ny versjon på GitHub litt etter oppstart
        updater = new UpdateManager(this, new UpdateManager.Listener() {
            @Override public void onUpdateAvailable(int version, String name) {
                if (uiReady) ui.evaluateJavascript("window.__updateAvailable && __updateAvailable(" + JSONObject.quote(name) + ")", null);
            }
            @Override public void onStatus(String text) {
                if (uiReady) ui.evaluateJavascript("window.__toast && __toast(" + JSONObject.quote(text) + ")", null);
            }
        });
        root.postDelayed(() -> updater.check(true), 4000);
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
        @JavascriptInterface public void ready() { runOnUiThread(() -> { uiReady = true; applyInsets(); pushState(); }); }
        @JavascriptInterface public void navigate(String text) { runOnUiThread(() -> load(toUrl(text))); }
        @JavascriptInterface public void openUrl(String url) { runOnUiThread(() -> load(url)); }
        @JavascriptInterface public void back() { runOnUiThread(() -> { WebView w = web(); if (w != null && w.canGoBack()) w.goBack(); }); }
        @JavascriptInterface public void forward() { runOnUiThread(() -> { WebView w = web(); if (w != null && w.canGoForward()) w.goForward(); }); }
        @JavascriptInterface public void home() { runOnUiThread(() -> load(HOME)); }
        @JavascriptInterface public void reload() { runOnUiThread(() -> { WebView w = web(); if (w != null) w.reload(); }); }
        @JavascriptInterface public void stop() { runOnUiThread(() -> { WebView w = web(); if (w != null) w.stopLoading(); }); }
        @JavascriptInterface public void toggleBookmark() { runOnUiThread(MainActivity.this::toggleBookmark); }
        @JavascriptInterface public void removeBookmark(String url) { runOnUiThread(() -> { removeBookmarkUrl(url); pushState(); }); }
        @JavascriptInterface public void newTab() { runOnUiThread(() -> MainActivity.this.newTab(HOME)); }
        @JavascriptInterface public void switchTab(int i) { runOnUiThread(() -> showTab(i)); }
        @JavascriptInterface public void closeTab(int i) { runOnUiThread(() -> MainActivity.this.closeTab(i)); }
        @JavascriptInterface public void share() { runOnUiThread(MainActivity.this::share); }
        @JavascriptInterface public void setRegions(String json) { runOnUiThread(() -> applyRegions(json)); }
        @JavascriptInterface public void checkUpdate() { runOnUiThread(() -> updater.check(false)); }
        @JavascriptInterface public void installUpdate() { runOnUiThread(() -> updater.install()); }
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
            w.evaluateJavascript(glassJs + "(" + cfg + ");", null);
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

    private void pushState() {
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
            s.put("bookmarked", indexOfBookmark(url) >= 0);
            s.put("isHome", onHome());
            s.put("version", BuildConfig.VERSION_NAME);
            JSONArray t = new JSONArray();
            for (WebView tw : tabs) {
                JSONObject o = new JSONObject();
                o.put("title", tw.getTitle() != null ? tw.getTitle() : "");
                o.put("url", tw.getUrl() != null ? tw.getUrl() : "");
                t.put(o);
            }
            s.put("tabs", t);
            s.put("current", current);
            JSONArray b = new JSONArray();
            for (String[] bm : bookmarks) {
                JSONObject o = new JSONObject();
                o.put("title", bm[0]);
                o.put("url", bm[1]);
                b.put(o);
            }
            s.put("bookmarks", b);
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
                if (HOME_HOST.equals(uri.getHost()) && "/search".equals(uri.getPath())) {
                    if (uiReady) ui.evaluateJavascript("window.__openSearch && __openSearch()", null);
                    return true;
                }
                if (scheme.equals("http") || scheme.equals("https")) return false;
                openExternal(uri.toString(), view);
                return true;
            }

            /** Hjemmesiden (https://nio.home/...) hentes fra appens egne filer, ikke fra nettet. */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!HOME_HOST.equals(u.getHost())) return null;
                String path = u.getPath() == null ? "/" : u.getPath();
                if (path.equals("/") || path.isEmpty()) path = "/home.html";
                else if (!path.contains(".")) path = path + ".html";
                if (path.contains("..")) return null;
                String mime = path.endsWith(".css") ? "text/css"
                        : path.endsWith(".js") ? "application/javascript"
                        : path.endsWith(".svg") ? "image/svg+xml"
                        : path.endsWith(".png") ? "image/png" : "text/html";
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
                pushState();
            }
        });

        w.setDownloadListener((url, ua, cd, mime, len) -> openExternal(url, w));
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
        if (old != null) { old.onPause(); tabContainer.removeView(old); }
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
        w.destroy();
        if (tabs.isEmpty()) { newTab(HOME); return; }
        if (wasCurrent) showTab(Math.min(i, tabs.size() - 1));
        else { if (i < current) current--; pushState(); saveTabs(); }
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

    private int indexOfBookmark(String url) {
        for (int i = 0; i < bookmarks.size(); i++) if (bookmarks.get(i)[1].equals(url)) return i;
        return -1;
    }

    private void toggleBookmark() {
        WebView w = web();
        if (w == null || w.getUrl() == null) return;
        String url = w.getUrl();
        int i = indexOfBookmark(url);
        if (i >= 0) bookmarks.remove(i);
        else bookmarks.add(0, new String[]{w.getTitle() != null ? w.getTitle() : url, url});
        saveBookmarks();
        pushState();
    }

    private void removeBookmarkUrl(String url) {
        int i = indexOfBookmark(url);
        if (i >= 0) { bookmarks.remove(i); saveBookmarks(); }
    }

    private SharedPreferences prefs() { return getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private void saveBookmarks() {
        JSONArray a = new JSONArray();
        for (String[] b : bookmarks) a.put(new JSONArray().put(b[0]).put(b[1]));
        prefs().edit().putString("bookmarks", a.toString()).apply();
    }

    private void loadBookmarks() {
        try {
            JSONArray a = new JSONArray(prefs().getString("bookmarks", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONArray b = a.getJSONArray(i);
                bookmarks.add(new String[]{b.getString(0), b.getString(1)});
            }
        } catch (JSONException ignored) { }
    }

    private void saveTabs() {
        JSONArray a = new JSONArray();
        for (WebView w : tabs) a.put(w.getUrl() != null ? w.getUrl() : HOME);
        prefs().edit().putString("tabs", a.toString()).putInt("current", current).apply();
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
    protected void onPause() {
        super.onPause();
        saveTabs();
        WebView w = web();
        if (w != null) w.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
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
