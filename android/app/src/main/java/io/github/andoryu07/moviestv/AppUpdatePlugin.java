package io.github.andoryu07.moviestv;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Updates the app from its GitHub releases (js/updates.js decides when).
 *
 * The APK is downloaded, checked against the release's SHA-256, checked to be
 * a newer version of this very app, and handed to Android's package
 * installer, which only accepts it when it's signed with the same key.
 * Before Android 12 the phone asks for confirmation every time; later versions
 * let an app update itself without asking, once it's allowed to install apps.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final String ACTION_STATUS = "io.github.andoryu07.moviestv.UPDATE_STATUS";
    /** Away this long before a waiting update installs (which closes the app). */
    private static final long IDLE_MS = 20_000;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable installNow = () -> worker.execute(() -> commit(apk()));
    /** Set when a phone wants confirmation for an update meant to be silent. */
    private static final String ASKS = "asks";

    private boolean installWhenIdle = false;
    private boolean visible = true;
    private BroadcastReceiver receiver;

    @Override
    public void load() {
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                onStatus(intent);
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(ACTION_STATUS), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(receiver);
        worker.shutdown();
    }

    @Override
    protected void handleOnStop() {
        visible = false;
        if (installWhenIdle) main.postDelayed(installNow, IDLE_MS);
    }

    @Override
    protected void handleOnStart() {
        visible = true;
        main.removeCallbacks(installNow);
    }

    private File apk() {
        return new File(getContext().getCacheDir(), "update.apk");
    }

    @PluginMethod
    public void info(PluginCall call) {
        try {
            Context context = getContext();
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            ConnectivityManager network = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            JSObject out = new JSObject();
            out.put("version", info.versionName);
            out.put("allowed", context.getPackageManager().canRequestPackageInstalls());
            out.put("silent", isSilent());
            out.put("metered", network == null || network.isActiveNetworkMetered());
            call.resolve(out);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject(e.getMessage(), e);
        }
    }

    /**
     * Can updates install without asking? An app may update itself silently
     * from Android 12 on, once it's allowed to install apps, unless this phone
     * turned out to ask anyway.
     */
    private boolean isSilent() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getContext().getPackageManager().canRequestPackageInstalls()
            && !prefs().getBoolean(ASKS, false);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("updates", Context.MODE_PRIVATE);
    }

    /** Download { url, sha256 } and check it. Sends "progress" events with { percent }. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        if (sha256 == null || !sha256.matches("[0-9a-fA-F]{64}")) {
            call.reject("The release has no checksum");
            return;
        }
        worker.execute(() -> {
            File file = apk();
            try {
                if (!file.exists() || !sha256.equalsIgnoreCase(hash(file))) fetch(url, file);
                if (!sha256.equalsIgnoreCase(hash(file))) throw new IOException("The download is damaged, please try again");
                checkIsNewer(file);
                call.resolve();
            } catch (Exception e) {
                file.delete();
                call.reject(e.getMessage(), e);
            }
        });
    }

    private void fetch(String url, File target) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(20_000);
        connection.setReadTimeout(30_000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Download failed (" + connection.getResponseCode() + ")");
            long total = connection.getContentLengthLong();
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                long done = 0;
                int last = -1;
                int n;
                while ((n = in.read(buffer)) > 0) {
                    out.write(buffer, 0, n);
                    done += n;
                    int percent = total > 0 ? (int) (done * 100 / total) : 0;
                    if (percent != last) {
                        last = percent;
                        notifyListeners("progress", new JSObject().put("percent", percent));
                    }
                }
            }
        } finally {
            connection.disconnect();
        }
    }

    private static String hash(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(buffer)) > 0) digest.update(buffer, 0, n);
        }
        StringBuilder out = new StringBuilder();
        for (byte b : digest.digest()) out.append(String.format(Locale.ROOT, "%02x", b));
        return out.toString();
    }

    private void checkIsNewer(File file) throws Exception {
        PackageManager packages = getContext().getPackageManager();
        PackageInfo update = packages.getPackageArchiveInfo(file.getPath(), 0);
        PackageInfo current = packages.getPackageInfo(getContext().getPackageName(), 0);
        if (update == null || !current.packageName.equals(update.packageName)) throw new IOException("This isn't a Watchlistd update");
        if (PackageInfoCompat.getLongVersionCode(update) <= PackageInfoCompat.getLongVersionCode(current)) {
            throw new IOException("This version is already installed");
        }
    }

    /** Install the downloaded update now, or (whenIdle) once the app has been left for a moment. */
    @PluginMethod
    public void install(PluginCall call) {
        if (!apk().exists()) {
            call.reject("Nothing downloaded");
            return;
        }
        if (Boolean.TRUE.equals(call.getBoolean("whenIdle", false))) installWhenIdle = true;
        else worker.execute(() -> commit(apk()));
        call.resolve();
    }

    /** Android's "Install unknown apps" switch for this app. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
        call.resolve();
    }

    private void commit(File file) {
        installWhenIdle = false;
        PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(getContext().getPackageName());
        params.setSize(file.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int id = -1;
        try {
            id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = new FileInputStream(file); OutputStream out = session.openWrite("update", 0, file.length())) {
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
                    session.fsync(out);
                }
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
                Intent status = new Intent(ACTION_STATUS).setPackage(getContext().getPackageName());
                session.commit(PendingIntent.getBroadcast(getContext(), id, status, flags).getIntentSender());
            }
        } catch (Exception e) {
            if (id >= 0) {
                try { installer.abandonSession(id); } catch (RuntimeException ignored) { /* already gone */ }
            }
            failed(e.getMessage());
        }
    }

    private void onStatus(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_SUCCESS) return; // the app is restarted by then
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            if (!visible) { // can't ask from the background: offer it in the app next time
                prefs().edit().putBoolean(ASKS, true).apply();
                try {
                    getContext().getPackageManager().getPackageInstaller().abandonSession(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1));
                } catch (RuntimeException ignored) { /* already gone */ }
                return;
            }
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null && getActivity() != null) getActivity().startActivity(confirm);
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            failed("cancelled");
        } else {
            failed(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        }
    }

    private void failed(String message) {
        notifyListeners("failed", new JSObject().put("message", message == null ? "Android refused the update" : message));
    }
}
