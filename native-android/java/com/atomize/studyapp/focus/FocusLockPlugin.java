package com.atomize.studyapp.focus;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.accessibility.AccessibilityManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;

@CapacitorPlugin(name = "FocusLock")
public class FocusLockPlugin extends Plugin {

    @PluginMethod
    public void syncState(PluginCall call) {
        Context ctx = getContext();
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        boolean browserGuardEnabled = Boolean.TRUE.equals(call.getBoolean("browserGuardEnabled", true));
        boolean strictModeEnabled = Boolean.TRUE.equals(call.getBoolean("strictModeEnabled", true));
        boolean adultBlockerEnabled = Boolean.TRUE.equals(call.getBoolean("adultBlockerEnabled", true));
        String unlockedDateKey = call.getString("unlockedDateKey", "");
        Integer lastScoreObj = call.getInt("lastPassedScorePct", -1);
        int lastScore = lastScoreObj != null ? lastScoreObj : -1;
        String nextLessonTitle = call.getString("nextLessonTitle", "your current lesson");

        List<String> blockedPackages = new ArrayList<>();
        JSArray pkgArr = call.getArray("blockedPackages");
        if (pkgArr != null) {
            for (int i = 0; i < pkgArr.length(); i++) {
                String p = pkgArr.optString(i, "");
                if (!p.isEmpty()) blockedPackages.add(p);
            }
        }

        List<String> blockedDomains = new ArrayList<>();
        JSArray domArr = call.getArray("blockedDomains");
        if (domArr != null) {
            for (int i = 0; i < domArr.length(); i++) {
                String d = domArr.optString(i, "");
                if (!d.isEmpty()) blockedDomains.add(d);
            }
        }

        List<String> adultBlockedDomains = new ArrayList<>();
        JSArray adultArr = call.getArray("adultBlockedDomains");
        if (adultArr != null) {
            for (int i = 0; i < adultArr.length(); i++) {
                String ad = adultArr.optString(i, "");
                if (!ad.isEmpty()) adultBlockedDomains.add(ad);
            }
        }

        Map<String, String> pkgLabels = jsonObjectToMap(call.getObject("appLabelsByPackage"));
        Map<String, String> domLabels = jsonObjectToMap(call.getObject("appLabelsByDomain"));

        FocusLockPrefs.saveSyncState(
                ctx,
                enabled,
                browserGuardEnabled,
                strictModeEnabled,
                adultBlockerEnabled,
                unlockedDateKey,
                lastScore,
                nextLessonTitle,
                blockedPackages,
                blockedDomains,
                adultBlockedDomains,
                pkgLabels,
                domLabels
        );

        JSObject ret = new JSObject();
        ret.put("synced", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("accessibilityEnabled", isAccessibilityServiceEnabled(ctx));
        ret.put("batteryOptimizationIgnored", isBatteryOptimizationIgnored(ctx));
        ret.put("overlayAllowed", canDrawOverlays(ctx));
        ret.put("installedPackages", getInstalledBlockedPackages(ctx));
        ret.put("pendingBounceApp", FocusLockPrefs.getPendingBounceApp(ctx));
        ret.put("pendingBounceSource", FocusLockPrefs.getPendingBounceSource(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void getBypassLogs(PluginCall call) {
        Context ctx = getContext();
        JSONArray logs = FocusLockPrefs.getBypassLogsJson(ctx);
        JSObject ret = new JSObject();
        ret.put("events", logs);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearPendingBounce(PluginCall call) {
        FocusLockPrefs.clearPendingBounce(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {}
        }
        Intent fallback = new Intent(Settings.ACTION_SETTINGS);
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(fallback);
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void testNativeBounce(PluginCall call) {
        Context ctx = getContext();
        String appLabel = call.getString("appLabel", "Instagram");
        String source = call.getString("source", "app");
        String nextLesson = call.getString("nextLessonTitle", FocusLockPrefs.getNextLessonTitle(ctx));
        Intent bounceIntent = new Intent(ctx, BounceActivity.class);
        bounceIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        bounceIntent.putExtra(BounceActivity.EXTRA_APP_LABEL, appLabel);
        bounceIntent.putExtra(BounceActivity.EXTRA_SOURCE, source);
        bounceIntent.putExtra(BounceActivity.EXTRA_NEXT_LESSON, nextLesson);
        ctx.startActivity(bounceIntent);
        call.resolve();
    }

    private boolean isAccessibilityServiceEnabled(Context ctx) {
        AccessibilityManager am = (AccessibilityManager) ctx.getSystemService(Context.ACCESSIBILITY_SERVICE);
        if (am == null) return false;
        List<AccessibilityServiceInfo> enabled = am.getEnabledAccessibilityServiceList(
                AccessibilityServiceInfo.FEEDBACK_GENERIC
        );
        String targetPkg = ctx.getPackageName();
        String targetCls = AppBlockerAccessibilityService.class.getName();
        for (AccessibilityServiceInfo info : enabled) {
            String id = info.getId();
            if (id != null && id.contains(targetPkg) && id.contains("AppBlockerAccessibilityService")) {
                return true;
            }
            if (info.getResolveInfo() != null && info.getResolveInfo().serviceInfo != null) {
                if (targetCls.equals(info.getResolveInfo().serviceInfo.name)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean isBatteryOptimizationIgnored(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
    }

    private boolean canDrawOverlays(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return Settings.canDrawOverlays(ctx);
    }

    private JSArray getInstalledBlockedPackages(Context ctx) {
        JSArray arr = new JSArray();
        PackageManager pm = ctx.getPackageManager();
        for (String pkg : FocusLockPrefs.getAllKnownPackages(ctx)) {
            try {
                pm.getPackageInfo(pkg, 0);
                arr.put(pkg);
            } catch (PackageManager.NameNotFoundException ignored) {}
        }
        return arr;
    }

    private Map<String, String> jsonObjectToMap(JSObject obj) {
        Map<String, String> map = new HashMap<>();
        if (obj == null) return map;
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            map.put(k, obj.optString(k, ""));
        }
        return map;
    }
}
