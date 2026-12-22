package com.atomize.studyapp.focus;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Production Android AccessibilityService that enforces:
 * 1) Toggleable 24/7 Adult Content Blocker across all major Android web browsers.
 * 2) Daily Focus Lock blocking social media apps (and browser social domains)
 *    until today's Atomize lesson test is passed with 70% or higher.
 */
public class AppBlockerAccessibilityService extends AccessibilityService {
    private static final long BOUNCE_DEBOUNCE_MS = 850L;
    private static final String[] BROWSER_URL_BAR_IDS = new String[] {
            "com.android.chrome:id/url_bar",
            "com.chrome.beta:id/url_bar",
            "com.chrome.dev:id/url_bar",
            "com.sec.android.app.sbrowser:id/location_bar_edit_text",
            "org.mozilla.firefox:id/mozac_browser_toolbar_url_view",
            "org.mozilla.focus:id/display_url",
            "com.microsoft.emmx:id/url_bar",
            "com.brave.browser:id/url_bar",
            "com.opera.browser:id/url_field",
            "com.opera.mini.native:id/url_field",
            "com.duckduckgo.mobile.android:id/omnibarTextInput",
            "com.kiwibrowser.browser:id/url_bar",
            "com.vivaldi.browser:id/url_bar",
            "com.ucmobile.intl:id/url_text",
            "com.mi.globalbrowser:id/url_bar"
    };

    private long lastBounceTimeMs = 0L;
    private String lastBouncedKey = "";

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        CharSequence pkgSeq = event.getPackageName();
        if (pkgSeq == null) return;

        String pkg = pkgSeq.toString();
        String pkgLower = pkg.toLowerCase(Locale.US);
        String selfPkg = getPackageName();

        // Never block incoming/active phone calls so emergencies always get through
        if (pkgLower.contains("incallui")
                || pkgLower.equals("com.android.phone")
                || pkgLower.equals("com.android.server.telecom")
                || pkgLower.equals("com.google.android.dialer")) {
            if (FocusOverlayManager.isShowing()) {
                FocusOverlayManager.hideMask();
            }
            return;
        }

        if (pkg.equals(selfPkg) || pkg.equals("com.android.systemui") || pkg.equals("android")) {
            return;
        }

        // Ignore background events while our uncloseable mask is already on screen
        if (FocusOverlayManager.isShowing()) {
            return;
        }

        int eventType = event.getEventType();
        if (eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
                && eventType != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
            return;
        }

        boolean isBrowser = FocusLockPrefs.MONITORED_BROWSERS.contains(pkgLower);
        String browserUrl = isBrowser ? readActiveBrowserUrl() : null;

        // 1. Toggleable Adult Content Blocker (applies 24/7 whenever enabled, independent of social unlock)
        if (isBrowser && FocusLockPrefs.isAdultBlockerEnabled(this) && browserUrl != null) {
            String adultMatch = FocusLockPrefs.matchAdultContentInText(this, browserUrl);
            if (adultMatch != null) {
                triggerBounce("Adult Site", adultMatch, "adult");
                return;
            }
        }

        // 2. Daily Focus Lock check (auto-relocks every day at local midnight)
        if (!FocusLockPrefs.isEnabled(this) || FocusLockPrefs.isUnlockedToday(this)) {
            return;
        }

        // 3. Direct social media app interception
        Set<String> blockedPackages = FocusLockPrefs.getBlockedPackages(this);
        if (blockedPackages.contains(pkgLower)) {
            String appLabel = FocusLockPrefs.getPackageLabel(this, pkgLower);
            triggerBounce(appLabel, pkgLower, "app");
            return;
        }

        // 4. Anti-bypass browser URL guard for social media domains
        if (isBrowser && FocusLockPrefs.isBrowserGuardEnabled(this) && browserUrl != null) {
            String matchedDomain = FocusLockPrefs.matchBlockedDomainInText(this, browserUrl);
            if (matchedDomain != null) {
                String appLabel = FocusLockPrefs.getDomainLabel(this, matchedDomain);
                triggerBounce(appLabel, matchedDomain, "browser");
            }
        }
    }

    private String readActiveBrowserUrl() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return null;
        try {
            for (String viewId : BROWSER_URL_BAR_IDS) {
                List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByViewId(viewId);
                if (nodes != null) {
                    for (AccessibilityNodeInfo node : nodes) {
                        if (node != null && node.getText() != null) {
                            String txt = node.getText().toString().trim();
                            if (!txt.isEmpty()) {
                                return txt;
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // Safely ignore transient window hierarchy exceptions
        } finally {
            try {
                root.recycle();
            } catch (Exception ignored) {}
        }
        return null;
    }

    private void triggerBounce(String appLabel, String target, String source) {
        long now = System.currentTimeMillis();
        String key = source + ":" + target;
        if (now - lastBounceTimeMs < BOUNCE_DEBOUNCE_MS && key.equals(lastBouncedKey)) {
            return;
        }
        lastBounceTimeMs = now;
        lastBouncedKey = key;

        FocusLockPrefs.recordBypassAttempt(this, appLabel, target, source);

        String enforcementMode = FocusLockPrefs.getEnforcementMode(this);
        boolean closeAppImmediately = "adult".equals(source)
                || FocusLockPrefs.MODE_CLOSE_AND_MASK.equals(enforcementMode);

        if (closeAppImmediately) {
            try {
                performGlobalAction(GLOBAL_ACTION_HOME);
            } catch (Exception ignored) {}
        }

        String courseId = FocusLockPrefs.getNextCourseId(this);
        String courseTitle = FocusLockPrefs.getNextCourseTitle(this);
        String lessonId = FocusLockPrefs.getNextLessonId(this);
        String lessonTitle = FocusLockPrefs.getNextLessonTitle(this);

        // Display uncloseable TYPE_ACCESSIBILITY_OVERLAY mask directly — immune to Android 10-15 BAL blocks
        FocusOverlayManager.showMask(
                this,
                true,
                appLabel,
                source,
                courseId,
                courseTitle,
                lessonId,
                lessonTitle,
                !closeAppImmediately
        );
    }

    @Override
    public void onInterrupt() {
        FocusOverlayManager.hideMask();
    }

    @Override
    public void onDestroy() {
        FocusOverlayManager.hideMask();
        super.onDestroy();
    }
}
