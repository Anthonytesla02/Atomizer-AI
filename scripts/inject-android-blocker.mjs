import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidAppDir = path.join(root, 'android', 'app', 'src', 'main');
const srcNativeDir = path.join(root, 'native-android');

if (!fs.existsSync(androidAppDir)) {
  console.error('Expected android/app/src/main to exist. Run "npx cap add android" first.');
  process.exit(1);
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// 1. Copy native Java classes and Android XML resources
copyDirRecursive(path.join(srcNativeDir, 'java'), path.join(androidAppDir, 'java'));
copyDirRecursive(path.join(srcNativeDir, 'res'), path.join(androidAppDir, 'res'));

// 2. Patch MainActivity.java to register FocusLockPlugin cleanly before super.onCreate
const mainActivityPath = path.join(
  androidAppDir,
  'java',
  'com',
  'atomize',
  'studyapp',
  'MainActivity.java'
);

if (fs.existsSync(mainActivityPath)) {
  const mainActivitySource = `package com.atomize.studyapp;

import android.content.Intent;
import android.os.Bundle;
import com.atomize.studyapp.focus.BounceActivity;
import com.atomize.studyapp.focus.FocusLockPlugin;
import com.atomize.studyapp.focus.FocusLockPrefs;
import com.atomize.studyapp.focus.FocusOverlayManager;
import com.atomize.studyapp.ota.OtaUpdaterPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FocusLockPlugin.class);
        registerPlugin(OtaUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        OtaUpdaterPlugin.applySavedBundleOnStartup(this, getBridge());
        handleBounceIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleBounceIntent(intent);
    }

    private void handleBounceIntent(Intent intent) {
        if (intent == null) return;
        if (intent.getBooleanExtra(BounceActivity.EXTRA_OPEN_STUDY, false)) {
            FocusOverlayManager.hideMask();
            String courseId = intent.getStringExtra(BounceActivity.EXTRA_COURSE_ID);
            String lessonId = intent.getStringExtra(BounceActivity.EXTRA_LESSON_ID);
            FocusLockPrefs.markPendingStudyLaunch(this, courseId, lessonId);
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivitySource, 'utf8');
} else {
  console.warn('Warning: MainActivity.java not found at expected path:', mainActivityPath);
}

// 3. Patch AndroidManifest.xml idempotently
const manifestPath = path.join(androidAppDir, 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error('Expected AndroidManifest.xml at:', manifestPath);
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

const permissionsBlock = `
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <queries>
        <package android:name="com.instagram.android" />
        <package android:name="com.instagram.lite" />
        <package android:name="com.instagram.barcelona" />
        <package android:name="com.zhiliaoapp.musically" />
        <package android:name="com.ss.android.ugc.trill" />
        <package android:name="com.zhiliaoapp.musically.go" />
        <package android:name="com.google.android.youtube" />
        <package android:name="com.google.android.apps.youtube.music" />
        <package android:name="com.facebook.katana" />
        <package android:name="com.facebook.lite" />
        <package android:name="com.twitter.android" />
        <package android:name="com.snapchat.android" />
        <package android:name="com.reddit.frontpage" />
        <package android:name="tv.twitch.android.app" />
        <package android:name="com.pinterest" />
        <package android:name="com.discord" />
        <package android:name="org.telegram.messenger" />
    </queries>
`;

if (!manifest.includes('REQUEST_IGNORE_BATTERY_OPTIMIZATIONS')) {
  manifest = manifest.replace('<application', `${permissionsBlock}\n    <application`);
}

if (/android:allowBackup="false"/.test(manifest)) {
  manifest = manifest.replace('android:allowBackup="false"', 'android:allowBackup="true"');
} else if (!manifest.includes('android:allowBackup=')) {
  manifest = manifest.replace('<application', '<application android:allowBackup="true"');
}

const componentsBlock = `
        <activity
            android:name="com.atomize.studyapp.focus.BounceActivity"
            android:excludeFromRecents="true"
            android:exported="false"
            android:launchMode="singleTask"
            android:noHistory="true"
            android:theme="@android:style/Theme.Material.Light.NoActionBar" />

        <service
            android:name="com.atomize.studyapp.focus.AppBlockerAccessibilityService"
            android:exported="false"
            android:label="@string/focus_lock_service_label"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/focus_lock_accessibility_config" />
        </service>
`;

if (!manifest.includes('AppBlockerAccessibilityService')) {
  manifest = manifest.replace('</application>', `${componentsBlock}\n    </application>`);
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Successfully injected Atomize Daily Focus Lock native Android blocker.');
