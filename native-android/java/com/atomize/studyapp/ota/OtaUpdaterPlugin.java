package com.atomize.studyapp.ota;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Self-hosted Over-The-Air (OTA) web bundle updater for Atomize.
 *
 * Security & reliability guarantees:
 * - Only downloads HTTPS URLs (or localhost/127.0.0.1 for local debug).
 * - Verifies SHA-256 digest before extracting or activating any bundle.
 * - Rejects zip-slip archive entries escaping the target bundle directory.
 * - Stores bundles privately under context.getFilesDir()/ota_bundles/.
 * - Enforces minNativeVersion compatibility against APK versionCode.
 * - Arms a safe-boot rollback counter: if a newly applied bundle fails to
 *   call confirmBundleReady() twice, MainActivity reverts to built-in assets.
 */
@CapacitorPlugin(name = "OtaUpdater")
public class OtaUpdaterPlugin extends Plugin {
    private static final String TAG = "AtomizeOTA";
    private static final String PREFS_NAME = "atomize_ota_prefs";
    private static final String KEY_ACTIVE_PATH = "active_bundle_path";
    private static final String KEY_ACTIVE_VERSION = "active_bundle_version";
    private static final String KEY_ACTIVE_BUILD_ID = "active_bundle_build_id";
    private static final String KEY_PENDING_VERIFY = "pending_verify";
    private static final String KEY_BOOT_ATTEMPTS = "boot_attempts";
    private static final String BUNDLES_ROOT_DIR = "ota_bundles";
    private static final long MAX_BUNDLE_BYTES = 180L * 1024L * 1024L;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 60000;
    private static final Pattern SAFE_VERSION_RE = Pattern.compile("^[a-zA-Z0-9._-]{1,48}$");
    private static final Pattern SHA256_RE = Pattern.compile("^[a-fA-F0-9]{64}$");

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    /**
     * Called from MainActivity on startup to apply a verified OTA bundle path
     * if one exists and has not repeatedly crashed before confirming readiness.
     */
    public static void applySavedBundleOnStartup(Context ctx, Bridge bridge) {
        if (ctx == null || bridge == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activePath = prefs.getString(KEY_ACTIVE_PATH, "");
        if (activePath == null || activePath.isEmpty()) return;

        File bundleDir = new File(activePath);
        File indexFile = new File(bundleDir, "index.html");
        File rootDir = new File(ctx.getFilesDir(), BUNDLES_ROOT_DIR);

        try {
            String canonicalRoot = rootDir.getCanonicalPath() + File.separator;
            String canonicalBundle = bundleDir.getCanonicalPath();
            if (!canonicalBundle.startsWith(canonicalRoot) || !indexFile.exists()) {
                Log.w(TAG, "Saved OTA bundle missing or invalid; reverting to built-in.");
                clearActiveBundle(prefs);
                return;
            }
        } catch (Exception e) {
            clearActiveBundle(prefs);
            return;
        }

        boolean pendingVerify = prefs.getBoolean(KEY_PENDING_VERIFY, false);
        if (pendingVerify) {
            int attempts = prefs.getInt(KEY_BOOT_ATTEMPTS, 0) + 1;
            if (attempts > 2) {
                Log.w(TAG, "New OTA bundle failed to confirm readiness; rolling back to built-in.");
                clearActiveBundle(prefs);
                return;
            }
            prefs.edit().putInt(KEY_BOOT_ATTEMPTS, attempts).apply();
        }

        Log.i(TAG, "Booting OTA web bundle from " + activePath);
        bridge.setServerBasePath(activePath);
    }

    private static void clearActiveBundle(SharedPreferences prefs) {
        prefs.edit()
                .remove(KEY_ACTIVE_PATH)
                .remove(KEY_ACTIVE_VERSION)
                .remove(KEY_ACTIVE_BUILD_ID)
                .putBoolean(KEY_PENDING_VERIFY, false)
                .putInt(KEY_BOOT_ATTEMPTS, 0)
                .apply();
    }

    @PluginMethod
    public void getCurrentBundle(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activePath = prefs.getString(KEY_ACTIVE_PATH, "");
        boolean isOta = activePath != null && !activePath.isEmpty() && new File(activePath, "index.html").exists();

        JSObject ret = new JSObject();
        ret.put("source", isOta ? "ota" : "builtin");
        ret.put("version", isOta ? prefs.getString(KEY_ACTIVE_VERSION, "") : getNativeVersionName(ctx));
        ret.put("buildId", isOta ? prefs.getString(KEY_ACTIVE_BUILD_ID, "") : "builtin");
        ret.put("nativeVersionCode", getNativeVersionCode(ctx));
        ret.put("nativeVersionName", getNativeVersionName(ctx));
        ret.put("pendingVerification", prefs.getBoolean(KEY_PENDING_VERIFY, false));
        call.resolve(ret);
    }

    @PluginMethod
    public void confirmBundleReady(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activePath = prefs.getString(KEY_ACTIVE_PATH, "");
        prefs.edit()
                .putBoolean(KEY_PENDING_VERIFY, false)
                .putInt(KEY_BOOT_ATTEMPTS, 0)
                .apply();

        // Clean up superseded bundle directories to keep app storage slim
        if (activePath != null && !activePath.isEmpty()) {
            executor.execute(() -> pruneOldBundles(ctx, activePath));
        }

        JSObject ret = new JSObject();
        ret.put("confirmed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void rollbackToBuiltin(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        clearActiveBundle(prefs);
        executor.execute(() -> pruneOldBundles(ctx, ""));

        Bridge bridge = getBridge();
        if (bridge != null) {
            new Handler(Looper.getMainLooper()).post(() -> {
                bridge.setServerAssetPath("public");
                if (bridge.getWebView() != null) {
                    bridge.getWebView().reload();
                }
            });
        }
        JSObject ret = new JSObject();
        ret.put("rolledBack", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndApplyBundle(PluginCall call) {
        String version = call.getString("version", "");
        String buildId = call.getString("buildId", "");
        String bundleUrl = call.getString("bundleUrl", "");
        String expectedSha = call.getString("sha256", "");
        Integer minNativeObj = call.getInt("minNativeVersion", 1);
        int minNativeVersion = minNativeObj != null ? minNativeObj : 1;

        if (version == null || !SAFE_VERSION_RE.matcher(version).matches()) {
            call.reject("Invalid OTA version identifier.");
            return;
        }
        if (buildId == null || !SAFE_VERSION_RE.matcher(buildId).matches()) {
            call.reject("Invalid OTA build identifier.");
            return;
        }
        if (expectedSha == null || !SHA256_RE.matcher(expectedSha).matches()) {
            call.reject("Invalid SHA-256 checksum in OTA manifest.");
            return;
        }
        if (!isAllowedUrl(bundleUrl)) {
            call.reject("OTA bundle URL must use HTTPS.");
            return;
        }

        Context ctx = getContext();
        int currentNativeCode = getNativeVersionCode(ctx);
        if (minNativeVersion > Math.max(currentNativeCode, 1)) {
            call.reject("This update requires installing a newer APK version first.");
            return;
        }

        executor.execute(() -> {
            File tmpZip = new File(ctx.getCacheDir(), "ota-download-" + buildId + ".zip");
            File bundlesRoot = new File(ctx.getFilesDir(), BUNDLES_ROOT_DIR);
            File stagingDir = new File(bundlesRoot, ".staging-" + buildId);
            File targetDir = new File(bundlesRoot, version + "-" + buildId);

            try {
                if (!bundlesRoot.exists() && !bundlesRoot.mkdirs()) {
                    throw new IllegalStateException("Could not create OTA bundle storage directory.");
                }

                // 1. Download zip over HTTPS and compute streaming SHA-256
                String actualSha = downloadWithSha256(bundleUrl, tmpZip);
                if (!actualSha.equalsIgnoreCase(expectedSha)) {
                    throw new SecurityException("Bundle integrity check failed (SHA-256 mismatch).");
                }

                // 2. Extract safely into staging directory with zip-slip protection
                deleteRecursive(stagingDir);
                if (!stagingDir.mkdirs()) {
                    throw new IllegalStateException("Could not create OTA staging directory.");
                }
                extractZipSafely(tmpZip, stagingDir);

                File stagedIndex = new File(stagingDir, "index.html");
                if (!stagedIndex.exists()) {
                    throw new IllegalStateException("Downloaded update archive is missing index.html.");
                }

                // 3. Move staging directory atomically into final versioned directory
                deleteRecursive(targetDir);
                if (!stagingDir.renameTo(targetDir)) {
                    throw new IllegalStateException("Could not finalize extracted OTA bundle.");
                }

                // 4. Record active OTA bundle with pending safe-boot verification
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit()
                        .putString(KEY_ACTIVE_PATH, targetDir.getAbsolutePath())
                        .putString(KEY_ACTIVE_VERSION, version)
                        .putString(KEY_ACTIVE_BUILD_ID, buildId)
                        .putBoolean(KEY_PENDING_VERIFY, true)
                        .putInt(KEY_BOOT_ATTEMPTS, 0)
                        .apply();

                JSObject ret = new JSObject();
                ret.put("applied", true);
                ret.put("version", version);
                ret.put("buildId", buildId);
                call.resolve(ret);

                // 5. Switch Capacitor WebView to the new local bundle cleanly on main thread
                Bridge bridge = getBridge();
                if (bridge != null) {
                    String newPath = targetDir.getAbsolutePath();
                    new Handler(Looper.getMainLooper()).postDelayed(() -> {
                        bridge.setServerBasePath(newPath);
                        if (bridge.getWebView() != null) {
                            bridge.getWebView().reload();
                        }
                    }, 350);
                }
            } catch (Exception e) {
                Log.e(TAG, "OTA update failed", e);
                deleteRecursive(stagingDir);
                call.reject(e.getMessage() != null ? e.getMessage() : "OTA update failed.");
            } finally {
                if (tmpZip.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpZip.delete();
                }
            }
        });
    }

    private boolean isAllowedUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            URL url = new URL(rawUrl);
            String proto = url.getProtocol().toLowerCase();
            String host = url.getHost().toLowerCase();
            if ("https".equals(proto)) return true;
            return "http".equals(proto) && ("localhost".equals(host) || "127.0.0.1".equals(host));
        } catch (Exception e) {
            return false;
        }
    }

    private String downloadWithSha256(String urlString, File destFile) throws Exception {
        URL url = new URL(urlString);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
        conn.setReadTimeout(READ_TIMEOUT_MS);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestMethod("GET");

        try {
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new IllegalStateException("Server returned HTTP " + status + " while downloading update.");
            }
            long contentLength = conn.getContentLengthLong();
            if (contentLength > MAX_BUNDLE_BYTES) {
                throw new IllegalStateException("Update bundle exceeds maximum allowed size.");
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long totalRead = 0;
            byte[] buffer = new byte[16384];
            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(destFile)) {
                int read;
                while ((read = in.read(buffer)) != -1) {
                    totalRead += read;
                    if (totalRead > MAX_BUNDLE_BYTES) {
                        throw new IllegalStateException("Update bundle exceeded size limit while downloading.");
                    }
                    digest.update(buffer, 0, read);
                    out.write(buffer, 0, read);
                }
            }

            byte[] hash = digest.digest();
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } finally {
            conn.disconnect();
        }
    }

    private void extractZipSafely(File zipFile, File targetDir) throws Exception {
        String canonicalTarget = targetDir.getCanonicalPath() + File.separator;
        byte[] buffer = new byte[16384];
        long totalExtracted = 0;

        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String entryName = entry.getName();
                if (entryName == null || entryName.isEmpty() || entryName.contains("\0")) {
                    throw new SecurityException("Invalid entry inside OTA archive.");
                }
                File outFile = new File(targetDir, entryName);
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalTarget)) {
                    throw new SecurityException("Blocked unsafe path in OTA archive: " + entryName);
                }

                if (entry.isDirectory()) {
                    if (!outFile.exists() && !outFile.mkdirs()) {
                        throw new IllegalStateException("Could not create directory: " + entryName);
                    }
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        throw new IllegalStateException("Could not create parent directory: " + entryName);
                    }
                    try (FileOutputStream out = new FileOutputStream(outFile)) {
                        int len;
                        while ((len = zis.read(buffer)) != -1) {
                            totalExtracted += len;
                            if (totalExtracted > MAX_BUNDLE_BYTES * 3L) {
                                throw new IllegalStateException("Extracted OTA bundle exceeded safety limit.");
                            }
                            out.write(buffer, 0, len);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private void pruneOldBundles(Context ctx, String keepPath) {
        File root = new File(ctx.getFilesDir(), BUNDLES_ROOT_DIR);
        File[] children = root.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (keepPath != null && !keepPath.isEmpty() && child.getAbsolutePath().equals(keepPath)) {
                continue;
            }
            deleteRecursive(child);
        }
    }

    private void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
    }

    private int getNativeVersionCode(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) info.getLongVersionCode();
            }
            //noinspection deprecation
            return info.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 1;
        }
    }

    private String getNativeVersionName(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.1.0";
        } catch (PackageManager.NameNotFoundException e) {
            return "1.1.0";
        }
    }
}
