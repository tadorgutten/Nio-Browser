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

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Holder Nio Browser oppdatert automatisk fra GitHub.
 *
 * GitHub bygger appen for hver endring og legger den ut som "v<versjonsnummer>"
 * med filen NioBrowser.apk. Når appen starter, ser den etter en nyere versjon,
 * laster den ned i bakgrunnen og installerer den uten å spørre (Android 12+
 * tillater det når appen selv installerte forrige versjon). Første gang, eller
 * hvis Android likevel vil ha bekreftelse, viser appen en "Oppdater"-knapp.
 */
public class UpdateManager {

    public interface Listener {
        /** Ny versjon er lastet ned og klar til å installeres. */
        void onReady(int version);
        /** Android vil at du bekrefter oppdateringen (vis en knapp). */
        void onNeedsConfirm(String name);
        void onStatus(String text);
    }

    private static final String ACTION_DONE = "no.nettleser.INSTALL_DONE";

    private final Activity activity;
    private final Listener listener;
    private File apkFile = null;
    private String releaseName = "";
    private int readyVersion = 0;
    private boolean busy = false;
    private boolean installing = false;
    private Intent pendingConfirm = null;

    public UpdateManager(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
        registerResultReceiver();
    }

    public String releaseName() { return releaseName; }

    public boolean isReady() { return apkFile != null && readyVersion > BuildConfig.VERSION_CODE; }

    /** Se etter ny versjon, og last den ned i bakgrunnen hvis den finnes. */
    public void checkAndDownload() {
        if (busy || isReady()) return;
        busy = true;
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(
                        "https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest").openConnection();
                c.setRequestProperty("Accept", "application/vnd.github+json");
                c.setRequestProperty("User-Agent", "NioBrowser");
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                if (c.getResponseCode() != 200) return;
                JSONObject rel = new JSONObject(new String(c.getInputStream().readAllBytes(), "UTF-8"));
                String digits = rel.optString("tag_name", "").replaceAll("[^0-9]", "");
                int version = digits.isEmpty() ? 0 : Integer.parseInt(digits);
                if (version <= BuildConfig.VERSION_CODE) return;
                String url = null;
                JSONArray assets = rel.optJSONArray("assets");
                if (assets != null) for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.getJSONObject(i);
                    if (a.optString("name").endsWith(".apk")) { url = a.optString("browser_download_url"); break; }
                }
                if (url == null) return;

                // Last ned til en fil først, så selve installasjonen går raskt
                File out = new File(activity.getCacheDir(), "update-" + version + ".apk");
                if (!out.exists() || out.length() == 0) {
                    File tmp = new File(activity.getCacheDir(), "update.tmp");
                    HttpURLConnection d = (HttpURLConnection) new URL(url).openConnection();
                    d.setInstanceFollowRedirects(true);
                    d.setRequestProperty("User-Agent", "NioBrowser");
                    try (InputStream in = d.getInputStream(); OutputStream o = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                    }
                    if (!tmp.renameTo(out)) return;
                }
                apkFile = out;
                readyVersion = version;
                releaseName = rel.optString("name", "v" + version);
                activity.runOnUiThread(() -> listener.onReady(version));
            } catch (Exception ignored) {
            } finally {
                busy = false;
            }
        }).start();
    }

    /** Installer den nedlastede versjonen. Appen lukkes og den nye versjonen er klar neste gang den åpnes. */
    public void install(boolean inForeground) {
        if (!isReady()) return;
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            // Android trenger tillatelse først. Åpne innstillingen bare når du selv har trykket Oppdater.
            if (inForeground) {
                listener.onStatus("Tillat «Installer ukjente apper» for Nio Browser, og trykk Oppdater igjen");
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
            } else {
                listener.onNeedsConfirm(releaseName);
            }
            return;
        }
        if (installing) return;
        installing = true;
        File file = apkFile;
        new Thread(() -> {
            try {
                PackageInstaller pi = activity.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                if (Build.VERSION.SDK_INT >= 31) {
                    // Oppdater uten å spørre (når appen selv installerte forrige versjon)
                    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                }
                int id = pi.createSession(params);
                try (PackageInstaller.Session session = pi.openSession(id)) {
                    // Skriv og lukk filen ferdig før commit (å lukke den to ganger ga "EBADF")
                    try (InputStream in = new FileInputStream(file);
                         OutputStream out = session.openWrite("NioBrowser.apk", 0, file.length())) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        session.fsync(out);
                    }
                    Intent done = new Intent(ACTION_DONE).setPackage(activity.getPackageName());
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    session.commit(PendingIntent.getBroadcast(activity, id, done, flags).getIntentSender());
                }
            } catch (Exception e) {
                if (inForeground) activity.runOnUiThread(() -> listener.onStatus("Oppdateringen feilet: " + e.getMessage()));
            } finally {
                installing = false;
            }
        }).start();
    }

    /** Viser Androids "Vil du oppdatere?"-vindu hvis det venter (kalles når appen er synlig). */
    public boolean showPendingConfirm() {
        if (pendingConfirm == null) return false;
        Intent i = pendingConfirm;
        pendingConfirm = null;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(i);
        return true;
    }

    private void registerResultReceiver() {
        BroadcastReceiver r = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    @SuppressWarnings("deprecation") Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                    pendingConfirm = confirm;
                    showPendingConfirm();   // du trykket selv Oppdater, så vis Androids bekreftelse med en gang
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
}
