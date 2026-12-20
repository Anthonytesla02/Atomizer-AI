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
        if (pkg.equals(selfPkg) || pkg.equals("com.android.systemui") || pkg.equals("android")) {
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

        if (FocusLockPrefs.isStrictModeEnabled(this) || "adult".equals(source)) {
            try {
                performGlobalAction(GLOBAL_ACTION_HOME);
            } catch (Exception ignored) {}
        }

        Intent bounceIntent = new Intent(this, BounceActivity.class);
        bounceIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
        );
        bounceIntent.putExtra(BounceActivity.EXTRA_APP_LABEL, appLabel);
        bounceIntent.putExtra(BounceActivity.EXTRA_SOURCE, source);
        bounceIntent.putExtra(BounceActivity.EXTRA_NEXT_LESSON, FocusLockPrefs.getNextLessonTitle(this));
        startActivity(bounceIntent);
    }

    @Override
    public void onInterrupt() {
        // Required override
    }
}
