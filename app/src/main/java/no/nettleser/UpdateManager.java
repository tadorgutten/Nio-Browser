package no.nettleser;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.function.Consumer;

/**
 * Sjekker GitHub-repoet for nye versjoner av Nio Browser og installerer dem.
 *
 * GitHub bygger appen for hver endring og legger den ut som en "release" med
 * navnet v<versjonsnummer> og filen NioBrowser.apk. Appen sammenligner tallet
 * med sitt eget, og ved oppdatering lastes filen ned og Android spør deg om
 * du vil installere.
 */
public class UpdateManager {

    public interface Listener {
        void onUpdateAvailable(int version, String name);
        void onStatus(String text);
    }

    private static final String ACTION_DONE = "no.nettleser.INSTALL_DONE";

    private final Activity activity;
    private final Listener listener;
    private String apkUrl = null;
    private int latest = 0;

    public UpdateManager(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    public static int currentVersion() {
        return BuildConfig.VERSION_CODE;
    }

    /** Spør GitHub om siste versjon. silent = ikke si noe hvis appen er oppdatert. */
    public void check(boolean silent) {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(
                        "https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest").openConnection();
                c.setRequestProperty("Accept", "application/vnd.github+json");
                c.setRequestProperty("User-Agent", "NioBrowser");
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                if (c.getResponseCode() != 200) {
                    if (!silent) post(() -> listener.onStatus("Fant ingen versjoner på GitHub ennå"));
                    return;
                }
                String body = new String(c.getInputStream().readAllBytes(), "UTF-8");
                JSONObject rel = new JSONObject(body);
                String tag = rel.optString("tag_name", "v0");
                String digits = tag.replaceAll("[^0-9]", "");
                int version = digits.isEmpty() ? 0 : Integer.parseInt(digits);
                String url = null;
                JSONArray assets = rel.optJSONArray("assets");
                if (assets != null) for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.getJSONObject(i);
                    if (a.optString("name").endsWith(".apk")) { url = a.optString("browser_download_url"); break; }
                }
                if (url != null && version > currentVersion()) {
                    apkUrl = url;
                    latest = version;
                    String name = rel.optString("name", tag);
                    post(() -> listener.onUpdateAvailable(version, name));
                } else if (!silent) {
                    post(() -> listener.onStatus("Du har den nyeste versjonen"));
                }
            } catch (Exception e) {
                if (!silent) post(() -> listener.onStatus("Kunne ikke sjekke etter oppdatering"));
            }
        }).start();
    }

    /** Laster ned den nye versjonen og lar Android installere den. */
    public void install() {
        if (apkUrl == null) return;
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            // Første gang: Android må få lov til at Nio Browser installerer oppdateringer
            listener.onStatus("Tillat «Installer ukjente apper» for Nio Browser, og trykk Oppdater igjen");
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())));
            return;
        }
        listener.onStatus("Laster ned oppdatering …");
        String url = apkUrl;
        new Thread(() -> {
            try {
                PackageInstaller pi = activity.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                int id = pi.createSession(params);
                try (PackageInstaller.Session session = pi.openSession(id)) {
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("User-Agent", "NioBrowser");
                    try (InputStream in = c.getInputStream();
                         OutputStream out = session.openWrite("NioBrowser.apk", 0, -1)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        session.fsync(out);
                    }
                    Intent done = new Intent(ACTION_DONE).setPackage(activity.getPackageName());
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT |
                            (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    PendingIntent pending = PendingIntent.getBroadcast(activity, id, done, flags);
                    post(this::listenForResult);
                    session.commit(pending.getIntentSender());
                }
            } catch (Exception e) {
                post(() -> listener.onStatus("Oppdateringen feilet: " + e.getMessage()));
            }
        }).start();
    }

    private boolean listening = false;

    private void listenForResult() {
        if (listening) return;
        listening = true;
        BroadcastReceiver r = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    // Android viser "Vil du oppdatere denne appen?" – du trykker Oppdater
                    @SuppressWarnings("deprecation") Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (confirm != null) {
                        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(confirm);
                    }
                } else if (status != PackageInstaller.STATUS_SUCCESS) {
                    String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                    listener.onStatus("Oppdateringen feilet" + (msg != null ? ": " + msg : ""));
                }
            }
        };
        IntentFilter f = new IntentFilter(ACTION_DONE);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED);
        else activity.registerReceiver(r, f);
    }

    public int latestVersion() { return latest; }

    private void post(Runnable r) { activity.runOnUiThread(r); }
}
