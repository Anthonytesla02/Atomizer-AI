package com.atomize.studyapp.focus;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.widget.Button;
import android.widget.TextView;
import com.atomize.studyapp.MainActivity;
import com.atomize.studyapp.R;

/**
 * Fallback full-screen uncloseable bounce screen matching FocusOverlayManager.
 * Cannot be dismissed via Back or Home button — only "Take a Lesson" proceeds.
 */
public class BounceActivity extends Activity {
    public static final String EXTRA_APP_LABEL = "extra_app_label";
    public static final String EXTRA_SOURCE = "extra_source";
    public static final String EXTRA_COURSE_ID = "extra_course_id";
    public static final String EXTRA_COURSE_TITLE = "extra_course_title";
    public static final String EXTRA_LESSON_ID = "extra_lesson_id";
    public static final String EXTRA_NEXT_LESSON = "extra_next_lesson";
    public static final String EXTRA_OPEN_STUDY = "open_study_from_bounce";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#0F172A"));
            window.setNavigationBarColor(Color.parseColor("#0F172A"));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                window.getDecorView().setSystemUiVisibility(0);
            }
        }

        setContentView(R.layout.activity_bounce);
        renderIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        renderIntent(intent);
    }

    private void renderIntent(Intent intent) {
        String appLabel = intent != null ? intent.getStringExtra(EXTRA_APP_LABEL) : null;
        String source = intent != null ? intent.getStringExtra(EXTRA_SOURCE) : "app";
        String courseId = intent != null ? intent.getStringExtra(EXTRA_COURSE_ID) : null;
        String courseTitle = intent != null ? intent.getStringExtra(EXTRA_COURSE_TITLE) : null;
        String lessonId = intent != null ? intent.getStringExtra(EXTRA_LESSON_ID) : null;
        String nextLesson = intent != null ? intent.getStringExtra(EXTRA_NEXT_LESSON) : null;

        if (appLabel == null || appLabel.trim().isEmpty()) {
            appLabel = "adult".equalsIgnoreCase(source) ? "Adult content" : "This app";
        }
        if (courseId == null || courseId.trim().isEmpty()) {
            courseId = FocusLockPrefs.getNextCourseId(this);
        }
        if (courseTitle == null || courseTitle.trim().isEmpty()) {
            courseTitle = FocusLockPrefs.getNextCourseTitle(this);
        }
        if (lessonId == null || lessonId.trim().isEmpty()) {
            lessonId = FocusLockPrefs.getNextLessonId(this);
        }
        if (nextLesson == null || nextLesson.trim().isEmpty()) {
            nextLesson = FocusLockPrefs.getNextLessonTitle(this);
        }

        final String finalCourseId = courseId;
        final String finalLessonId = lessonId;

        String motivationLine = FocusLockPrefs.nextBounceMessage(this, appLabel, source);

        TextView kickerView = findViewById(R.id.bounce_kicker);
        TextView titleView = findViewById(R.id.bounce_title);
        TextView quoteView = findViewById(R.id.bounce_quote);
        TextView bodyView = findViewById(R.id.bounce_body);
        TextView courseView = findViewById(R.id.bounce_course_name);
        TextView lessonView = findViewById(R.id.bounce_lesson_name);
        Button studyBtn = findViewById(R.id.bounce_study_button);

        boolean isAdult = "adult".equalsIgnoreCase(source);
        boolean fromBrowser = "browser".equalsIgnoreCase(source);

        kickerView.setText(isAdult ? "Adult Content Blocker" : "Daily Focus Lock");
        titleView.setText(
                isAdult
                        ? "Explicit content blocked"
                        : fromBrowser
                                ? appLabel + " in browser is locked until you study"
                                : appLabel + " is locked until you study"
        );
        quoteView.setText("\"" + motivationLine + "\"");
        bodyView.setText(
                isAdult
                        ? "Explicit websites and searches are blocked across your browsers. Tap below to close this tab and return to today's lesson."
                        : "You cannot dismiss this screen until you study. Complete today's lesson and pass its quiz with 70% or higher to unlock your social apps until midnight."
        );
        courseView.setText(courseTitle.toUpperCase());
        lessonView.setText(nextLesson);

        studyBtn.setOnClickListener(v -> {
            FocusLockPrefs.markPendingStudyLaunch(this, finalCourseId, finalLessonId);
            Intent launchAtomize = new Intent(this, MainActivity.class);
            launchAtomize.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            launchAtomize.putExtra(EXTRA_OPEN_STUDY, true);
            launchAtomize.putExtra(EXTRA_COURSE_ID, finalCourseId);
            launchAtomize.putExtra(EXTRA_LESSON_ID, finalLessonId);
            startActivity(launchAtomize);
            finish();
        });
    }

    @Override
    public void onBackPressed() {
        // Intentionally blocked: user must tap "Take a Lesson"
    }
}
