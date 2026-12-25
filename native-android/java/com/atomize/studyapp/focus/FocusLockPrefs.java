package com.atomize.studyapp.focus;

import android.content.Context;
import android.content.SharedPreferences;
import java.net.URLDecoder;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shared state, rotating tough-love bounce motivation, social media app guard,
 * and toggleable adult content blocker shared across FocusLockPlugin,
 * AppBlockerAccessibilityService, and BounceActivity.
 */
public final class FocusLockPrefs {
    private static final String PREFS_NAME = "atomize_focus_lock_prefs";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_BROWSER_GUARD = "browser_guard_enabled";
    private static final String KEY_STRICT_MODE = "strict_mode_enabled";
    private static final String KEY_ENFORCEMENT_MODE = "enforcement_mode";
    private static final String KEY_ADULT_BLOCKER = "adult_blocker_enabled";
    private static final String KEY_UNLOCKED_DATE = "unlocked_date_key";
    private static final String KEY_LAST_SCORE = "last_passed_score_pct";
    private static final String KEY_NEXT_COURSE_ID = "next_course_id";
    private static final String KEY_NEXT_COURSE_TITLE = "next_course_title";
    private static final String KEY_NEXT_LESSON_ID = "next_lesson_id";
    private static final String KEY_NEXT_LESSON = "next_lesson_title";
    private static final String KEY_BLOCKED_PACKAGES = "blocked_packages_json";
    private static final String KEY_BLOCKED_DOMAINS = "blocked_domains_json";
    private static final String KEY_ADULT_DOMAINS = "adult_domains_json";
    private static final String KEY_PKG_LABELS = "pkg_labels_json";
    private static final String KEY_DOMAIN_LABELS = "domain_labels_json";
    private static final String KEY_BYPASS_LOGS = "bypass_logs_json";
    private static final String KEY_PENDING_BOUNCE_APP = "pending_bounce_app";
    private static final String KEY_PENDING_BOUNCE_SOURCE = "pending_bounce_source";
    private static final String KEY_PENDING_STUDY_LAUNCH = "pending_study_launch";
    private static final String KEY_PENDING_STUDY_COURSE_ID = "pending_study_course_id";
    private static final String KEY_PENDING_STUDY_LESSON_ID = "pending_study_lesson_id";
    private static final String KEY_LAST_MSG_IDX = "last_bounce_msg_idx";
    private static final String KEY_LAST_ADULT_MSG_IDX = "last_adult_bounce_msg_idx";
    public static final String MODE_CLOSE_AND_MASK = "close_and_mask";
    public static final String MODE_MASK_OVER_APP = "mask_over_app";
    private static final int PASS_THRESHOLD_PCT = 70;
    private static final int MAX_LOG_ENTRIES = 80;
    private static final java.util.Random RANDOM = new java.util.Random();

    private static final String[] TOUGH_LOVE_MESSAGES = new String[] {
            "Someone out there is already becoming a pharmacist while you are begging to open {app}. You are not serious.",
            "Your competition is finishing their textbook right now. You are trying to scroll {app}.",
            "You refuse to suffer through one study hour, yet you are ready to sacrifice your future for {app}.",
            "Someone with half your talent is passing you right now simply because they refused to open {app}.",
            "In six months you will hate yourself for choosing {app} over this lesson. Fix it now.",
            "Nobody is coming to rescue your grades or career while you binge {app}.",
            "You claim you want to succeed, yet {app} owns your attention. Prove yourself wrong.",
            "Comfort is quietly destroying your potential. Finish the lesson before you touch {app}.",
            "People who do not deserve your seat are taking it because you keep picking {app}.",
            "Stop pretending you are too tired. You had energy for {app} — use it to learn.",
            "Every time you land on this screen, someone hungrier just pulled ahead of you.",
            "One quiz at 70% stands between you and {app}. If you cannot earn it, you do not deserve the break.",
            "You do not need motivation. You need backbone. Close {app} and do the work.",
            "Your future self is watching you dodge the work for {app}. Stop embarrassing them.",
            "Average people scroll {app} first and complain about results later. Pick your side.",
            "Nobody respects how many hours you wasted on {app}. They respect who mastered the craft.",
            "Excuses feel great for ten minutes and bitter for ten years. Pass the test.",
            "The people you envy are doing the exact chapter you are trying to avoid right now.",
            "Every tap on {app} is a vote against the life you claim you want.",
            "Be angry at this screen — then turn that spite into a 100% score.",
            "If {app} can beat your ambition today, what chance do you have tomorrow?",
            "Stop feeding your distractions and starving your goals. Open the lesson."
    };

    private static final String[] ADULT_BOUNCE_MESSAGES = new String[] {
            "A few minutes of cheap dopamine will not build your future. Shut it down and get back to work.",
            "You are trading your focus, drive, and self-respect for pixels. Prove you are stronger than an urge.",
            "Real discipline shows up when nobody is watching. Close this tab and open your lesson.",
            "Stop letting impulses hijack your schedule. You are supposed to be in control — act like it.",
            "Nothing worth having ever came from sneaking onto adult sites. Lock in and earn your future.",
            "Every time you give in here, you train yourself to be weak. Break the cycle right now.",
            "Your ambition deserves better than this. Channel that energy into mastering your course.",
            "Do not throw away your mental clarity for something you will regret five minutes later."
    };

    private static final String[] ADULT_EXPLICIT_TLDS = new String[] {
            ".xxx", ".adult", ".porn", ".sex", ".sexy"
    };

    private static final String[] ADULT_HOST_KEYWORDS = new String[] {
            "pornhub", "xvideos", "xnxx", "xhamster", "redtube", "youporn",
            "hentai", "onlyfans", "chaturbate", "stripchat", "spankbang",
            "rule34", "camsoda", "jerkmate", "brazzers", "livejasmin",
            "myfreecams", "bongacams", "redgifs", "eporner", "porntrex"
    };

    private static final Pattern ADULT_QUERY_PATTERN = Pattern.compile(
            "\\b(porn|porno|pornography|xxx|hentai|nsfw|nudes?|sex\\s+video|sex\\s+clips?|camgirl|blowjob|handjob|xnxx|xvideos|pornhub|onlyfans)\\b",
            Pattern.CASE_INSENSITIVE
    );

    public static final Set<String> DEFAULT_PACKAGES = new HashSet<>(Arrays.asList(
            "com.instagram.android",
            "com.instagram.lite",
            "com.instagram.barcelona",
            "com.zhiliaoapp.musically",
            "com.ss.android.ugc.trill",
            "com.zhiliaoapp.musically.go",
            "com.google.android.youtube",
            "com.google.android.apps.youtube.music",
            "app.revanced.android.youtube",
            "com.vanced.android.youtube",
            "com.facebook.katana",
            "com.facebook.lite",
            "com.facebook.wakizashi",
            "com.twitter.android",
            "com.twitter.android.lite",
            "com.snapchat.android",
            "com.reddit.frontpage",
            "tv.twitch.android.app",
            "com.pinterest",
            "com.pinterest.twa",
            "com.discord",
            "org.telegram.messenger",
            "org.telegram.plus"
    ));

    public static final Set<String> DEFAULT_DOMAINS = new HashSet<>(Arrays.asList(
            "instagram.com", "instagr.am", "tiktok.com", "vm.tiktok.com",
            "youtube.com", "youtu.be", "m.youtube.com", "facebook.com",
            "fb.com", "fb.watch", "m.facebook.com", "x.com", "twitter.com",
            "mobile.twitter.com", "snapchat.com", "reddit.com", "old.reddit.com",
            "threads.net", "threads.com", "twitch.tv", "pinterest.com",
            "pin.it", "discord.com", "discord.gg", "t.me", "web.telegram.org"
    ));

    public static final Set<String> DEFAULT_ADULT_DOMAINS = new HashSet<>(Arrays.asList(
            "pornhub.com", "xvideos.com", "xvideos2.com", "xnxx.com", "xhamster.com",
            "redtube.com", "youporn.com", "spankbang.com", "eporner.com", "brazzers.com",
            "onlyfans.com", "fansly.com", "chaturbate.com", "stripchat.com", "cam4.com",
            "bongacams.com", "livejasmin.com", "myfreecams.com", "camsoda.com", "jerkmate.com",
            "imlive.com", "streamate.com", "flirt4free.com", "rule34.xxx", "e621.net",
            "nhentai.net", "hanime.tv", "hentaihaven.xxx", "txxx.com", "hclips.com",
            "missav.com", "javhd.com", "vjav.com", "tube8.com", "beeg.com",
            "motherless.com", "efukt.com", "daftsex.com", "hqporner.com", "sxyprn.com",
            "youjizz.com", "tnaflix.com", "drtuber.com", "sunporno.com", "nuvid.com",
            "cliphunter.com", "porntrex.com", "pornone.com", "fuq.com", "4tube.com",
            "empflix.com", "gotporn.com", "ixxx.com", "anyporn.com", "thisvid.com",
            "literotica.com", "sex.com", "xxx.com", "porn.com", "porngo.com",
            "ok.xxx", "upornia.com", "xbabe.com", "fapello.com", "coomer.su",
            "kemono.su", "simpcity.su", "erome.com", "redgifs.com", "imagefap.com",
            "xbooru.com", "gelbooru.com", "danbooru.donmai.us", "manyvids.com", "clips4sale.com",
            "iwantclips.com", "loyalfans.com", "fancentro.com", "sheer.com", "slutload.com",
            "camwhores.tv", "bunkr.sk", "bunkr.si", "bunkr.cr"
    ));

    public static final Set<String> MONITORED_BROWSERS = new HashSet<>(Arrays.asList(
            "com.android.chrome",
            "com.chrome.beta",
            "com.chrome.dev",
            "org.mozilla.firefox",
            "org.mozilla.focus",
            "com.sec.android.app.sbrowser",
            "com.microsoft.emmx",
            "com.brave.browser",
            "com.opera.browser",
            "com.opera.mini.native",
            "com.duckduckgo.mobile.android",
            "com.kiwibrowser.browser",
            "com.vivaldi.browser",
            "com.ucmobile.intl",
            "com.mi.globalbrowser"
    ));

    private FocusLockPrefs() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static String todayDateKey() {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        return fmt.format(new Date());
    }

    public static boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, true);
    }

    public static boolean isBrowserGuardEnabled(Context context) {
        return prefs(context).getBoolean(KEY_BROWSER_GUARD, true);
    }

    public static boolean isStrictModeEnabled(Context context) {
        return prefs(context).getBoolean(KEY_STRICT_MODE, true);
    }

    public static boolean isAdultBlockerEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ADULT_BLOCKER, true);
    }

    public static boolean isUnlockedToday(Context context) {
        if (!isEnabled(context)) return true;
        SharedPreferences p = prefs(context);
        String unlockedDate = p.getString(KEY_UNLOCKED_DATE, "");
        int lastScore = p.getInt(KEY_LAST_SCORE, -1);
        return todayDateKey().equals(unlockedDate) && lastScore >= PASS_THRESHOLD_PCT;
    }

    public static String getEnforcementMode(Context context) {
        String mode = prefs(context).getString(KEY_ENFORCEMENT_MODE, MODE_CLOSE_AND_MASK);
        return MODE_MASK_OVER_APP.equals(mode) ? MODE_MASK_OVER_APP : MODE_CLOSE_AND_MASK;
    }

    public static String getNextCourseId(Context context) {
        String val = prefs(context).getString(KEY_NEXT_COURSE_ID, "");
        return val != null ? val.trim() : "";
    }

    public static String getNextCourseTitle(Context context) {
        String val = prefs(context).getString(KEY_NEXT_COURSE_TITLE, "");
        return (val != null && !val.trim().isEmpty()) ? val.trim() : "Today's Lesson";
    }

    public static String getNextLessonId(Context context) {
        String val = prefs(context).getString(KEY_NEXT_LESSON_ID, "");
        return val != null ? val.trim() : "";
    }

    public static String getNextLessonTitle(Context context) {
        String val = prefs(context).getString(KEY_NEXT_LESSON, "");
        return (val != null && !val.trim().isEmpty()) ? val.trim() : "your current lesson";
    }

    public static String nextBounceMessage(Context context, String appLabel, String source) {
        SharedPreferences p = prefs(context);
        boolean isAdult = "adult".equalsIgnoreCase(source);
        String[] pool = isAdult ? ADULT_BOUNCE_MESSAGES : TOUGH_LOVE_MESSAGES;
        String key = isAdult ? KEY_LAST_ADULT_MSG_IDX : KEY_LAST_MSG_IDX;
        int lastIdx = p.getInt(key, -1);
        int nextIdx;
        if (pool.length <= 1) {
            nextIdx = 0;
        } else {
            nextIdx = RANDOM.nextInt(pool.length - 1);
            if (nextIdx >= lastIdx && lastIdx >= 0) {
                nextIdx += 1;
            }
        }
        p.edit().putInt(key, nextIdx).apply();
        String safeLabel = (appLabel != null && !appLabel.trim().isEmpty()) ? appLabel.trim() : "this app";
        return pool[nextIdx].replace("{app}", safeLabel);
    }

    public static void saveSyncState(
            Context context,
            boolean enabled,
            boolean browserGuardEnabled,
            boolean strictModeEnabled,
            String enforcementMode,
            boolean adultBlockerEnabled,
            String unlockedDateKey,
            int lastPassedScorePct,
            String nextCourseId,
            String nextCourseTitle,
            String nextLessonId,
            String nextLessonTitle,
            List<String> blockedPackages,
            List<String> blockedDomains,
            List<String> adultBlockedDomains,
            Map<String, String> pkgLabels,
            Map<String, String> domainLabels
    ) {
        JSONArray pkgArr = new JSONArray();
        for (String pkg : blockedPackages) {
            if (pkg != null && !pkg.trim().isEmpty()) {
                pkgArr.put(pkg.trim().toLowerCase(Locale.US));
            }
        }
        JSONArray domArr = new JSONArray();
        for (String dom : blockedDomains) {
            if (dom != null && !dom.trim().isEmpty()) {
                domArr.put(dom.trim().toLowerCase(Locale.US));
            }
        }
        JSONArray adultDomArr = new JSONArray();
        for (String ad : adultBlockedDomains) {
            if (ad != null && !ad.trim().isEmpty()) {
                adultDomArr.put(ad.trim().toLowerCase(Locale.US));
            }
        }
        JSONObject pkgLabelObj = new JSONObject();
        for (Map.Entry<String, String> entry : pkgLabels.entrySet()) {
            try {
                pkgLabelObj.put(entry.getKey().toLowerCase(Locale.US), entry.getValue());
            } catch (Exception ignored) {}
        }
        JSONObject domLabelObj = new JSONObject();
        for (Map.Entry<String, String> entry : domainLabels.entrySet()) {
            try {
                domLabelObj.put(entry.getKey().toLowerCase(Locale.US), entry.getValue());
            } catch (Exception ignored) {}
        }

        String safeMode = MODE_MASK_OVER_APP.equals(enforcementMode)
                ? MODE_MASK_OVER_APP
                : MODE_CLOSE_AND_MASK;

        SharedPreferences.Editor editor = prefs(context).edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putBoolean(KEY_BROWSER_GUARD, browserGuardEnabled)
                .putBoolean(KEY_STRICT_MODE, strictModeEnabled)
                .putString(KEY_ENFORCEMENT_MODE, safeMode)
                .putBoolean(KEY_ADULT_BLOCKER, adultBlockerEnabled)
                .putString(KEY_UNLOCKED_DATE, unlockedDateKey != null ? unlockedDateKey : "")
                .putInt(KEY_LAST_SCORE, lastPassedScorePct)
                .putString(KEY_BLOCKED_PACKAGES, pkgArr.toString())
                .putString(KEY_BLOCKED_DOMAINS, domArr.toString())
                .putString(KEY_ADULT_DOMAINS, adultDomArr.toString())
                .putString(KEY_PKG_LABELS, pkgLabelObj.toString())
                .putString(KEY_DOMAIN_LABELS, domLabelObj.toString());

        if (nextCourseId != null && !nextCourseId.trim().isEmpty()) {
            editor.putString(KEY_NEXT_COURSE_ID, nextCourseId.trim());
            if (nextCourseTitle != null && !nextCourseTitle.trim().isEmpty()) {
                editor.putString(KEY_NEXT_COURSE_TITLE, nextCourseTitle.trim());
            }
        }
        if (nextLessonId != null && !nextLessonId.trim().isEmpty()) {
            editor.putString(KEY_NEXT_LESSON_ID, nextLessonId.trim());
            if (nextLessonTitle != null && !nextLessonTitle.trim().isEmpty()) {
                editor.putString(KEY_NEXT_LESSON, nextLessonTitle.trim());
            }
        }

        editor.apply();
    }

    public static Set<String> getBlockedPackages(Context context) {
        String raw = prefs(context).getString(KEY_BLOCKED_PACKAGES, null);
        if (raw == null) return new HashSet<>(DEFAULT_PACKAGES);
        Set<String> result = new HashSet<>();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                result.add(arr.optString(i, "").toLowerCase(Locale.US));
            }
        } catch (Exception ignored) {
            return new HashSet<>(DEFAULT_PACKAGES);
        }
        return result;
    }

    public static Set<String> getBlockedDomains(Context context) {
        String raw = prefs(context).getString(KEY_BLOCKED_DOMAINS, null);
        if (raw == null) return new HashSet<>(DEFAULT_DOMAINS);
        Set<String> result = new HashSet<>();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                result.add(arr.optString(i, "").toLowerCase(Locale.US));
            }
        } catch (Exception ignored) {
            return new HashSet<>(DEFAULT_DOMAINS);
        }
        return result;
    }

    public static Set<String> getAdultDomains(Context context) {
        Set<String> combined = new HashSet<>(DEFAULT_ADULT_DOMAINS);
        String raw = prefs(context).getString(KEY_ADULT_DOMAINS, null);
        if (raw != null) {
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    String val = arr.optString(i, "").toLowerCase(Locale.US);
                    if (!val.isEmpty()) combined.add(val);
                }
            } catch (Exception ignored) {}
        }
        return combined;
    }

    public static String getPackageLabel(Context context, String pkg) {
        String lower = pkg.toLowerCase(Locale.US);
        String raw = prefs(context).getString(KEY_PKG_LABELS, null);
        if (raw != null) {
            try {
                JSONObject obj = new JSONObject(raw);
                if (obj.has(lower)) {
                    String label = obj.optString(lower, "");
                    if (!label.isEmpty()) return label;
                }
            } catch (Exception ignored) {}
        }
        return fallbackLabelForTarget(lower);
    }

    public static String getDomainLabel(Context context, String domain) {
        String lower = domain.toLowerCase(Locale.US);
        String raw = prefs(context).getString(KEY_DOMAIN_LABELS, null);
        if (raw != null) {
            try {
                JSONObject obj = new JSONObject(raw);
                Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    if (lower.equals(k) || lower.endsWith("." + k)) {
                        String label = obj.optString(k, "");
                        if (!label.isEmpty()) return label;
                    }
                }
            } catch (Exception ignored) {}
        }
        return fallbackLabelForTarget(lower);
    }

    private static String fallbackLabelForTarget(String lower) {
        if (lower.contains("instagram") || lower.contains("instagr.am")) return "Instagram";
        if (lower.contains("tiktok") || lower.contains("musically") || lower.contains("ugc.trill")) return "TikTok";
        if (lower.contains("youtube") || lower.contains("youtu.be")) return "YouTube";
        if (lower.contains("facebook") || lower.contains("fb.com") || lower.contains("fb.watch")) return "Facebook";
        if (lower.contains("twitter") || lower.equals("x.com") || lower.endsWith(".x.com")) return "X (Twitter)";
        if (lower.contains("snapchat")) return "Snapchat";
        if (lower.contains("reddit")) return "Reddit";
        if (lower.contains("threads") || lower.contains("barcelona")) return "Threads";
        if (lower.contains("twitch")) return "Twitch";
        if (lower.contains("pinterest") || lower.contains("pin.it")) return "Pinterest";
        if (lower.contains("discord")) return "Discord";
        if (lower.contains("telegram") || lower.equals("t.me")) return "Telegram";
        return "Distracting App";
    }

    private static String extractHost(String rawText) {
        String normalized = rawText.trim().toLowerCase(Locale.US);
        try {
            normalized = URLDecoder.decode(normalized, "UTF-8");
        } catch (Exception ignored) {}
        if (normalized.startsWith("http://")) normalized = normalized.substring(7);
        if (normalized.startsWith("https://")) normalized = normalized.substring(8);
        if (normalized.startsWith("www.")) normalized = normalized.substring(4);
        int slash = normalized.indexOf('/');
        if (slash > 0) normalized = normalized.substring(0, slash);
        int query = normalized.indexOf('?');
        if (query > 0) normalized = normalized.substring(0, query);
        int colon = normalized.indexOf(':');
        if (colon > 0) normalized = normalized.substring(0, colon);
        return normalized.trim();
    }

    public static String matchBlockedDomainInText(Context context, String rawText) {
        if (rawText == null || rawText.trim().isEmpty()) return null;
        String host = extractHost(rawText);
        Set<String> domains = getBlockedDomains(context);
        for (String domain : domains) {
            String d = domain.toLowerCase(Locale.US);
            if (host.equals(d) || host.endsWith("." + d)) {
                return d;
            }
        }
        return null;
    }

    public static String matchAdultContentInText(Context context, String rawText) {
        if (rawText == null || rawText.trim().isEmpty()) return null;
        String lower = rawText.trim().toLowerCase(Locale.US);
        try {
            lower = URLDecoder.decode(lower, "UTF-8");
        } catch (Exception ignored) {}

        String host = extractHost(lower);
        if (!host.isEmpty()) {
            for (String tld : ADULT_EXPLICIT_TLDS) {
                if (host.endsWith(tld)) {
                    return host;
                }
            }
            for (String domain : getAdultDomains(context)) {
                String d = domain.toLowerCase(Locale.US);
                if (host.equals(d) || host.endsWith("." + d)) {
                    return d;
                }
            }
            for (String kw : ADULT_HOST_KEYWORDS) {
                if (host.contains(kw)) {
                    return host;
                }
            }
        }

        if (lower.contains("q=") || lower.contains("query=") || lower.contains("p=") || lower.contains("/search")) {
            Matcher matcher = ADULT_QUERY_PATTERN.matcher(lower);
            if (matcher.find()) {
                return "search:" + matcher.group(1).toLowerCase(Locale.US);
            }
        }
        return null;
    }

    public static void recordBypassAttempt(Context context, String appLabel, String target, String source) {
        try {
            JSONArray existing = new JSONArray(prefs(context).getString(KEY_BYPASS_LOGS, "[]"));
            JSONObject evt = new JSONObject();
            String nowIso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).format(new Date());
            evt.put("id", "native-" + System.currentTimeMillis());
            evt.put("appLabel", appLabel);
            evt.put("target", target);
            evt.put("source", source);
            evt.put("timestamp", nowIso);

            JSONArray next = new JSONArray();
            next.put(evt);
            for (int i = 0; i < existing.length() && i < MAX_LOG_ENTRIES - 1; i++) {
                next.put(existing.get(i));
            }
            prefs(context).edit()
                    .putString(KEY_BYPASS_LOGS, next.toString())
                    .putString(KEY_PENDING_BOUNCE_APP, appLabel)
                    .putString(KEY_PENDING_BOUNCE_SOURCE, source)
                    .apply();
        } catch (Exception ignored) {}
    }

    public static JSONArray getBypassLogsJson(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY_BYPASS_LOGS, "[]"));
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    public static String getPendingBounceApp(Context context) {
        return prefs(context).getString(KEY_PENDING_BOUNCE_APP, null);
    }

    public static String getPendingBounceSource(Context context) {
        return prefs(context).getString(KEY_PENDING_BOUNCE_SOURCE, null);
    }

    public static void clearPendingBounce(Context context) {
        prefs(context).edit()
                .remove(KEY_PENDING_BOUNCE_APP)
                .remove(KEY_PENDING_BOUNCE_SOURCE)
                .apply();
    }

    public static void markPendingStudyLaunch(Context context, String courseId, String lessonId) {
        prefs(context).edit()
                .putBoolean(KEY_PENDING_STUDY_LAUNCH, true)
                .putString(KEY_PENDING_STUDY_COURSE_ID, courseId != null ? courseId : "")
                .putString(KEY_PENDING_STUDY_LESSON_ID, lessonId != null ? lessonId : "")
                .apply();
    }

    public static boolean isPendingStudyLaunch(Context context) {
        return prefs(context).getBoolean(KEY_PENDING_STUDY_LAUNCH, false);
    }

    public static String getPendingStudyCourseId(Context context) {
        String val = prefs(context).getString(KEY_PENDING_STUDY_COURSE_ID, "");
        return val != null ? val : "";
    }

    public static String getPendingStudyLessonId(Context context) {
        String val = prefs(context).getString(KEY_PENDING_STUDY_LESSON_ID, "");
        return val != null ? val : "";
    }

    public static void clearPendingStudyLaunch(Context context) {
        prefs(context).edit()
                .remove(KEY_PENDING_STUDY_LAUNCH)
                .remove(KEY_PENDING_STUDY_COURSE_ID)
                .remove(KEY_PENDING_STUDY_LESSON_ID)
                .apply();
    }

    public static List<String> getAllKnownPackages(Context context) {
        Set<String> all = new HashSet<>(DEFAULT_PACKAGES);
        all.addAll(getBlockedPackages(context));
        return new ArrayList<>(all);
    }
}
