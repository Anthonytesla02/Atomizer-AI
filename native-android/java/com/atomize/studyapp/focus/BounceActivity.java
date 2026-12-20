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
 * Full-screen native bounce page displaying a fresh, rotating tough-love motivation
 * message on every single interception.
 */
public class BounceActivity extends Activity {
    public static final String EXTRA_APP_LABEL = "extra_app_label";
    public static final String EXTRA_SOURCE = "extra_source";
    public static final String EXTRA_NEXT_LESSON = "extra_next_lesson";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#F7F8FA"));
            window.setNavigationBarColor(Color.parseColor("#F7F8FA"));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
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
        String nextLesson = intent != null ? intent.getStringExtra(EXTRA_NEXT_LESSON) : null;

        if (appLabel == null || appLabel.trim().isEmpty()) {
            appLabel = "adult".equalsIgnoreCase(source) ? "Adult content" : "This app";
        }
        if (nextLesson == null || nextLesson.trim().isEmpty()) {
            nextLesson = FocusLockPrefs.getNextLessonTitle(this);
        }

        String motivationLine = FocusLockPrefs.nextBounceMessage(this, appLabel, source);

        TextView kickerView = findViewById(R.id.bounce_kicker);
        TextView titleView = findViewById(R.id.bounce_title);
        TextView quoteView = findViewById(R.id.bounce_quote);
        TextView bodyView = findViewById(R.id.bounce_body);
        TextView lessonView = findViewById(R.id.bounce_lesson_name);
        Button studyBtn = findViewById(R.id.bounce_study_button);
        Button homeBtn = findViewById(R.id.bounce_home_button);

        boolean isAdult = "adult".equalsIgnoreCase(source);
        boolean fromBrowser = "browser".equalsIgnoreCase(source);

        kickerView.setText(isAdult ? "Adult Content Blocker" : "Daily Focus Lock");
        titleView.setText(
                isAdult
                        ? "Explicit site blocked"
                        : fromBrowser
                                ? appLabel + " in browser is locked for today"
                                : appLabel + " is locked for today"
        );
        quoteView.setText("\"" + motivationLine + "\"");
        bodyView.setText(
                isAdult
                        ? "Explicit content is blocked across your device browsers. You can manage this protection inside Atomize Focus Lock settings."
                        : "Finish your current lesson and pass the topic test with 70% or higher. Once you pass, all blocked social apps unlock automatically until midnight."
        );
        lessonView.setText("Next lesson: " + nextLesson);

        studyBtn.setOnClickListener(v -> {
            Intent launchAtomize = new Intent(this, MainActivity.class);
            launchAtomize.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launchAtomize.putExtra("open_study_from_bounce", true);
            startActivity(launchAtomize);
            finish();
        });

        homeBtn.setOnClickListener(v -> goHome());
    }

    @Override
    public void onBackPressed() {
        goHome();
    }

    private void goHome() {
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(home);
        finish();
    }
}
