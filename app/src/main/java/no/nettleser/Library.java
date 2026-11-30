package no.nettleser;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Logg, nedlastinger og annonseblokkering. Alt lagres i appens egne innstillinger.
 */
public class Library {

    private final Activity activity;
    private final SharedPreferences prefs;

    public Library(Activity activity, SharedPreferences prefs) {
        this.activity = activity;
        this.prefs = prefs;
    }

    // ------------------------------------------------------------------
    // Logg
    // ------------------------------------------------------------------

    private static final int HISTORY_MAX = 1000;

    /** Legger en besøkt side øverst i loggen. Samme adresse rett etter hverandre slås sammen. */
    public void addHistory(String url, String title) {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return;
        try {
            JSONArray a = new JSONArray(prefs.getString("history", "[]"));
            long now = System.currentTimeMillis();
            if (a.length() > 0) {
                JSONObject top = a.getJSONObject(0);
                if (url.equals(top.optString("url"))) {
                    if (title != null && !title.isEmpty()) top.put("title", title);
                    top.put("t", now);
                    prefs.edit().putString("history", a.toString()).apply();
                    return;
                }
            }
            // Videresending: forrige side fikk aldri en tittel og var bare innom kort – erstatt den
            int skip = 0;
            if (a.length() > 0) {
                JSONObject top = a.getJSONObject(0);
                if (top.optString("title").isEmpty() && now - top.optLong("t") < 5000) skip = 1;
            }
            JSONArray out = new JSONArray();
            out.put(new JSONObject().put("id", Long.toString(now, 36)).put("url", url)
                    .put("title", title == null ? "" : title).put("t", now));
            for (int i = skip; i < a.length() && out.length() < HISTORY_MAX; i++) out.put(a.get(i));
            prefs.edit().putString("history", out.toString()).apply();
        } catch (JSONException ignored) { }
    }

    /** Oppdaterer tittelen på siste oppføring (tittelen kommer ofte etter at siden er lastet). */
    public void updateHistoryTitle(String url, String title) {
        if (url == null || title == null || title.isEmpty()) return;
        try {
            JSONArray a = new JSONArray(prefs.getString("history", "[]"));
            for (int i = 0; i < Math.min(10, a.length()); i++) {
                JSONObject o = a.getJSONObject(i);
                if (url.equals(o.optString("url"))) {
                    if (!title.equals(o.optString("title"))) { o.put("title", title); prefs.edit().putString("history", a.toString()).apply(); }
                    return;
                }
            }
        } catch (JSONException ignored) { }
    }

    public String getHistory() { return prefs.getString("history", "[]"); }

    public void saveHistory(String json) { prefs.edit().putString("history", json).apply(); }

    // ------------------------------------------------------------------
    // Nedlastinger
    // ------------------------------------------------------------------

    private DownloadManager dm() { return (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE); }

    /** Laster ned en fil til Nedlastinger-mappen. Svarer med filnavnet, eller null hvis det ikke går. */
    public String download(String url, String userAgent, String contentDisposition, String mime) {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return null;
        String name = URLUtil.guessFileName(url, contentDisposition, mime);
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            if (mime != null && !mime.isEmpty()) r.setMimeType(mime);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            if (userAgent != null) r.addRequestHeader("User-Agent", userAgent);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            long id = dm().enqueue(r);
            JSONArray a = new JSONArray(prefs.getString("downloads", "[]"));
            JSONArray out = new JSONArray();
            out.put(new JSONObject().put("id", id).put("name", name).put("host", Uri.parse(url).getHost())
                    .put("mime", mime == null ? "" : mime).put("t", System.currentTimeMillis()));
            for (int i = 0; i < a.length(); i++) out.put(a.get(i));
            prefs.edit().putString("downloads", out.toString()).apply();
            return name;
        } catch (Exception e) {
            return null;
        }
    }

    /** Alle nedlastinger med størrelse og status. Filer som er slettet utenfor appen fjernes. */
    public String getDownloads() {
        try {
            JSONArray a = new JSONArray(prefs.getString("downloads", "[]"));
            if (a.length() == 0) return "[]";
            long[] ids = new long[a.length()];
            for (int i = 0; i < a.length(); i++) ids[i] = a.getJSONObject(i).getLong("id");
            JSONObject info = new JSONObject();
            try (Cursor c = dm().query(new DownloadManager.Query().setFilterById(ids))) {
                while (c != null && c.moveToNext()) {
                    long id = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                    int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    long size = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                    long got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                    String status = st == DownloadManager.STATUS_SUCCESSFUL ? "done"
                            : st == DownloadManager.STATUS_FAILED ? "failed" : "running";
                    info.put(Long.toString(id), new JSONObject().put("status", status).put("size", size).put("got", got));
                }
            }
            JSONArray out = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                JSONObject s = info.optJSONObject(Long.toString(o.getLong("id")));
                if (s == null) continue;   // borte fra systemet
                o.put("status", s.getString("status")).put("size", s.getLong("size")).put("got", s.getLong("got"));
                out.put(o);
            }
            if (out.length() != a.length()) {
                // Lagre uten de som forsvant (uten status-feltene)
                JSONArray keep = new JSONArray();
                for (int i = 0; i < out.length(); i++) {
                    JSONObject o = new JSONObject(out.getJSONObject(i).toString());
                    o.remove("status"); o.remove("size"); o.remove("got");
                    keep.put(o);
                }
                prefs.edit().putString("downloads", keep.toString()).apply();
            }
            return out.toString();
        } catch (Exception e) {
            return "[]";
        }
    }

    public boolean openDownload(long id) {
        try {
            Uri uri = dm().getUriForDownloadedFile(id);
            if (uri == null) return false;
            String mime = dm().getMimeTypeForDownloadedFile(id);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime != null ? mime : "*/*")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(Intent.createChooser(i, null));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Sletter filene og fjerner dem fra listen. */
    public void deleteDownloads(String jsonIds) {
        try {
            JSONArray ids = new JSONArray(jsonIds);
            Set<Long> gone = new HashSet<>();
            long[] arr = new long[ids.length()];
            for (int i = 0; i < ids.length(); i++) { arr[i] = ids.getLong(i); gone.add(arr[i]); }
            if (arr.length > 0) dm().remove(arr);
            JSONArray a = new JSONArray(prefs.getString("downloads", "[]"));
            JSONArray out = new JSONArray();
            for (int i = 0; i < a.length(); i++) if (!gone.contains(a.getJSONObject(i).getLong("id"))) out.put(a.get(i));
            prefs.edit().putString("downloads", out.toString()).apply();
        } catch (Exception ignored) { }
    }

    // ------------------------------------------------------------------
    // Annonseblokkering
    // ------------------------------------------------------------------

    /** Kjente annonse- og sporingstjenester. Blokkeres også alle underdomener. */
    private static final Set<String> AD_HOSTS = new HashSet<>(Arrays.asList(
            "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
            "pagead2.googlesyndication.com", "googletagservices.com", "imasdk.googleapis.com",
            "google-analytics.com", "googletagmanager.com", "adnxs.com", "adsrvr.org", "amazon-adsystem.com",
            "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "rubiconproject.com", "pubmatic.com",
            "openx.net", "casalemedia.com", "smartadserver.com", "adform.net", "adformdsp.net", "teads.tv",
            "moatads.com", "scorecardresearch.com", "quantserve.com", "quantcount.com", "media.net",
            "yieldmo.com", "sharethrough.com", "33across.com", "indexww.com", "bidswitch.net", "contextweb.com",
            "advertising.com", "adroll.com", "zemanta.com", "revcontent.com", "mgid.com", "propellerads.com",
            "popads.net", "popcash.net", "exoclick.com", "juicyads.com", "trafficjunky.net", "adsterra.com",
            "hotjar.com", "mouseflow.com", "crazyegg.com", "branch.io", "app-measurement.com",
            "facebook.net", "connect.facebook.net", "ads.linkedin.com", "ads-twitter.com", "ads.yahoo.com",
            "adtech.de", "serving-sys.com", "flashtalking.com", "eyeota.net", "bluekai.com", "demdex.net",
            "everesttech.net", "omtrdc.net", "krxd.net", "tapad.com", "lijit.com", "sovrn.com", "gumgum.com",
            "adkernel.com", "improvedigital.com", "360yield.com", "emxdgt.com", "smilewanted.com",
            "adtelligent.com", "lkqd.net", "springserve.com", "spotxchange.com", "spotx.tv", "unrulymedia.com",
            "inmobi.com", "applovin.com", "unityads.unity3d.com", "chartboost.com", "vungle.com",
            "adcolony.com", "mopub.com", "admob.com", "doubleverify.com", "adsafeprotected.com"));

    public boolean adblockOn() { return prefs.getBoolean("adblock", true); }

    public void setAdblock(boolean on) { prefs.edit().putBoolean("adblock", on).apply(); }

    /** Svarer med et tomt svar hvis forespørselen går til en annonsetjeneste (og blokkering er på). */
    public WebResourceResponse block(Uri u, boolean mainFrame) {
        if (mainFrame || !adblockOn()) return null;
        String host = u.getHost();
        if (host == null) return null;
        host = host.toLowerCase();
        while (true) {
            if (AD_HOSTS.contains(host)) {
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
            int dot = host.indexOf('.');
            if (dot < 0 || host.indexOf('.', dot + 1) < 0) return null;
            host = host.substring(dot + 1);
        }
    }
}
