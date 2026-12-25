package com.atomize.studyapp.focus;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import com.atomize.studyapp.MainActivity;
import com.atomize.studyapp.R;

/**
 * Displays an uncloseable full-screen native mask overlay using WindowManager.
 * Prefers TYPE_ACCESSIBILITY_OVERLAY when invoked from AppBlockerAccessibilityService
 * so Android 10-15 Background Activity Launch restrictions can never block the mask.
 */
public final class FocusOverlayManager {
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static View currentOverlayView = null;
    private static WindowManager currentWindowManager = null;

    private FocusOverlayManager() {}

    public static boolean isShowing() {
        return currentOverlayView != null;
    }

    public static void showMask(
            Context serviceOrAppContext,
            boolean fromAccessibilityService,
            String appLabel,
            String source,
            String courseId,
            String courseTitle,
            String lessonId,
            String lessonTitle,
            boolean closeAppOnStudyTap
    ) {
        MAIN_HANDLER.post(() -> {
            hideMaskInternal();

            boolean isAdult = "adult".equalsIgnoreCase(source);
            boolean fromBrowser = "browser".equalsIgnoreCase(source);
            String safeApp = (appLabel != null && !appLabel.trim().isEmpty())
                    ? appLabel.trim()
                    : (isAdult ? "Adult content" : "This app");
            String safeCourseId = (courseId != null && !courseId.trim().isEmpty())
                    ? courseId.trim()
                    : FocusLockPrefs.getNextCourseId(serviceOrAppContext);
            String safeCourse = (courseTitle != null && !courseTitle.trim().isEmpty())
                    ? courseTitle.trim()
                    : FocusLockPrefs.getNextCourseTitle(serviceOrAppContext);
            String safeLessonId = (lessonId != null && !lessonId.trim().isEmpty())
                    ? lessonId.trim()
                    : FocusLockPrefs.getNextLessonId(serviceOrAppContext);
            String safeLesson = (lessonTitle != null && !lessonTitle.trim().isEmpty())
                    ? lessonTitle.trim()
                    : FocusLockPrefs.getNextLessonTitle(serviceOrAppContext);

            int windowType;
            if (fromAccessibilityService && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                windowType = WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY;
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!Settings.canDrawOverlays(serviceOrAppContext)) {
                    fallbackLaunchBounceActivity(
                            serviceOrAppContext, safeApp, source, safeCourseId, safeCourse, safeLessonId, safeLesson
                    );
                    return;
                }
                windowType = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
            } else {
                //noinspection deprecation
                windowType = WindowManager.LayoutParams.TYPE_SYSTEM_ERROR;
            }

            try {
                WindowManager wm = (WindowManager) serviceOrAppContext.getSystemService(Context.WINDOW_SERVICE);
                if (wm == null) {
                    fallbackLaunchBounceActivity(
                            serviceOrAppContext, safeApp, source, safeCourseId, safeCourse, safeLessonId, safeLesson
                    );
                    return;
                }

                LayoutInflater inflater = LayoutInflater.from(serviceOrAppContext);
                View root = inflater.inflate(R.layout.overlay_bounce_mask, null);

                String motivationLine = FocusLockPrefs.nextBounceMessage(serviceOrAppContext, safeApp, source);

                TextView kickerView = root.findViewById(R.id.overlay_kicker);
                TextView titleView = root.findViewById(R.id.overlay_title);
                TextView quoteView = root.findViewById(R.id.overlay_quote);
                TextView bodyView = root.findViewById(R.id.overlay_body);
                TextView courseView = root.findViewById(R.id.overlay_course_name);
                TextView lessonView = root.findViewById(R.id.overlay_lesson_name);
                Button studyBtn = root.findViewById(R.id.overlay_study_button);

                kickerView.setText(isAdult ? "Adult Content Blocker" : "Daily Focus Lock");
                titleView.setText(
                        isAdult
                                ? "Explicit content blocked"
                                : fromBrowser
                                        ? safeApp + " in browser is locked until you study"
                                        : safeApp + " is locked until you study"
                );
                quoteView.setText("\"" + motivationLine + "\"");
                bodyView.setText(
                        isAdult
                                ? "Explicit websites and searches are blocked across your browsers. Tap below to close this tab and return to today's lesson."
                                : "You cannot dismiss this screen until you study. Complete today's lesson and pass its quiz with 70% or higher to unlock your social apps until midnight."
                );
                courseView.setText(safeCourse.toUpperCase());
                lessonView.setText(safeLesson);

                // Block Back key so the mask stays uncloseable until Take a Lesson is pressed
                root.setOnKeyListener((v, keyCode, event) ->
                        keyCode == KeyEvent.KEYCODE_BACK
                                || keyCode == KeyEvent.KEYCODE_ESCAPE
                );

                studyBtn.setOnClickListener(v -> {
                    FocusLockPrefs.markPendingStudyLaunch(serviceOrAppContext, safeCourseId, safeLessonId);
                    hideMaskInternal();

                    if (closeAppOnStudyTap && serviceOrAppContext instanceof AccessibilityService) {
                        try {
                            ((AccessibilityService) serviceOrAppContext).performGlobalAction(
                                    AccessibilityService.GLOBAL_ACTION_HOME
                            );
                        } catch (Exception ignored) {}
                    }

                    long launchDelayMs = (closeAppOnStudyTap && serviceOrAppContext instanceof AccessibilityService)
                            ? 120L
                            : 0L;

                    MAIN_HANDLER.postDelayed(() -> {
                        Intent launch = new Intent(serviceOrAppContext, MainActivity.class);
                        launch.addFlags(
                                Intent.FLAG_ACTIVITY_NEW_TASK
                                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                        );
                        launch.putExtra(BounceActivity.EXTRA_OPEN_STUDY, true);
                        launch.putExtra(BounceActivity.EXTRA_COURSE_ID, safeCourseId != null ? safeCourseId : "");
                        launch.putExtra(BounceActivity.EXTRA_LESSON_ID, safeLessonId != null ? safeLessonId : "");
                        try {
                            serviceOrAppContext.startActivity(launch);
                        } catch (Exception ignored) {}
                    }, launchDelayMs);
                });

                int flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                        | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;

                WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                        WindowManager.LayoutParams.MATCH_PARENT,
                        WindowManager.LayoutParams.MATCH_PARENT,
                        windowType,
                        flags,
                        PixelFormat.TRANSLUCENT
                );
                params.gravity = Gravity.CENTER;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    params.layoutInDisplayCutoutMode =
                            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                }

                wm.addView(root, params);
                root.requestFocus();
                currentOverlayView = root;
                currentWindowManager = wm;
            } catch (Exception ignored) {
                fallbackLaunchBounceActivity(
                        serviceOrAppContext, appLabel, source, courseId, courseTitle, lessonId, lessonTitle
                );
            }
        });
    }

    public static void hideMask() {
        MAIN_HANDLER.post(FocusOverlayManager::hideMaskInternal);
    }

    private static void hideMaskInternal() {
        if (currentOverlayView != null && currentWindowManager != null) {
            try {
                currentWindowManager.removeViewImmediate(currentOverlayView);
            } catch (Exception ignored) {
                try {
                    currentWindowManager.removeView(currentOverlayView);
                } catch (Exception alsoIgnored) {}
            }
        }
        currentOverlayView = null;
        currentWindowManager = null;
    }

    private static void fallbackLaunchBounceActivity(
            Context ctx,
            String appLabel,
            String source,
            String courseId,
            String courseTitle,
            String lessonId,
            String lessonTitle
    ) {
        try {
            Intent bounceIntent = new Intent(ctx, BounceActivity.class);
            bounceIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
            );
            bounceIntent.putExtra(BounceActivity.EXTRA_APP_LABEL, appLabel);
            bounceIntent.putExtra(BounceActivity.EXTRA_SOURCE, source);
            bounceIntent.putExtra(BounceActivity.EXTRA_COURSE_ID, courseId != null ? courseId : "");
            bounceIntent.putExtra(BounceActivity.EXTRA_COURSE_TITLE, courseTitle != null ? courseTitle : "");
            bounceIntent.putExtra(BounceActivity.EXTRA_LESSON_ID, lessonId != null ? lessonId : "");
            bounceIntent.putExtra(BounceActivity.EXTRA_NEXT_LESSON, lessonTitle != null ? lessonTitle : "");
            ctx.startActivity(bounceIntent);
        } catch (Exception ignored) {}
    }
}
