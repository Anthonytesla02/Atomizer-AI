# Atomize — Setup, GitHub Push & AI Studio Account Migration Guide

Atomize is a full-stack React + Vite + Express + Capacitor Android study studio with all built-in course files, textbook diagrams, quizzes, and OpenStax exercises included directly in this repository.

## What Is Already Included in This Repository

Everything needed to rebuild the app on a new Google AI Studio account **without starting from scratch** is committed inside the repo:

- **`src/data/chemistry2e.json`** (8.6 MB) — Full Chemistry 2e course (21 chapters, 135 topics, 466 verbatim modules, quizzes, and 1,713 OpenStax exercises).
- **`src/data/collegePhysics2e.json`** (320 KB) — College Physics 2e course (2 chapters, 14 topics, quizzes, and 146 OpenStax exercises).
- **`public/course-assets/`** (~51 MB) — All textbook figures and diagrams for both courses (no single file exceeds 10 MB, well under GitHub's 100 MB file limit).
- **`native-android/`** & **`scripts/inject-android-blocker.mjs`** — Native Daily Focus Lock blocker and Over-The-Air (`OtaUpdaterPlugin`) Android plugins.
- **`server/`** & **`server.ts`** — Express backend handling the Lesson AI Tutor, exercise grading, quiz generation, course imports, CORS for Android WebView, and Over-The-Air update serving.
- **`firebase-applet-config.json`**, **`firestore.rules`**, **`google-services.json`** — Public client configuration for Firebase Auth & Firestore (no private service account keys or secrets).

Generated OTA zip archives (`ota/bundles/*.zip`), local Playwright files, `.aistudio/`, chat screenshots (`public/assets/aistudio/`), and `.env*` secrets are excluded by `.gitignore`.

---

## Moving to a New Google AI Studio Account

### 1. Push This Repository to GitHub
Push this project as usual from AI Studio (or via `git`). Verify that `src/data/` and `public/course-assets/` are included in the repository.

### 2. Import Into the New Google AI Studio Account
- Import the GitHub repository into your new Google AI Studio account.
- All courses, verbatim modules, quizzes, exercises, and diagrams load automatically from `src/data/` and `public/course-assets/` — no re-importing or re-scraping is required.
- AI Studio automatically injects `GEMINI_API_KEY` (server-side) and `APP_URL` at runtime.

### 3. Firebase Auth & Saved Progress
You have two options:
- **Keep your existing progress & streaks (recommended):** Keep `firebase-applet-config.json` and `google-services.json` as-is. After publishing in the new AI Studio account, open **Firebase Console → Authentication → Settings → Authorized domains** and add the **new published app domain** so Google Sign-In works on web.
- **Start with a fresh Firebase project:** Re-run Firebase setup inside the new AI Studio account to replace `firebase-applet-config.json`, deploy `firestore.rules`, and update `google-services.json` for your Android APK.

### 4. Publish in the New AI Studio Account & Update the Backend URL
After you click **Publish** in the new AI Studio account, copy its new HTTPS URL (no trailing slash) and update it in two places so Android APK builds point to the new server:
1. `src/lib/apiBase.ts` (`DEFAULT_HOSTED_API_BASE`)
2. `codemagic.yaml` (`VITE_API_BASE_URL` default line)

### 5. Build the Android APK Once in Codemagic
Trigger the `atomize-android-apk` workflow in `codemagic.yaml` (no Codemagic Secret is required for `VITE_API_BASE_URL`). Install the built APK on your phone — this installs the native Over-The-Air updater and Daily Focus Lock plugins.

### 6. Publish Future Over-The-Air Updates (No Codemagic Rebuild Needed)
For any future lesson, quiz, UI, or web bug-fix update:
1. Run:
   ```bash
   npm run build:ota
   ```
   (This builds `dist/`, packages a signed-hash ZIP into `ota/bundles/`, and updates `ota/manifest.json`.)
2. Click **Publish** in Google AI Studio so the new `ota/manifest.json` and bundle ZIP go live.

Your installed Android app automatically checks `/api/ota/manifest` every 15 minutes (or immediately via **Metrics / Account → Check for Updates**), verifies the SHA-256 checksum, and installs the update over the air. On fresh imports before `npm run build:ota` has been run, `/api/ota/manifest` safely reports `available: false` instead of causing a broken 404 update prompt.

Only rebuild in Codemagic when changing **native Android Java code, app permissions, or the app icon**.

---

## Local Scripts
- `npm run dev` — Start full-stack dev server (Express + Vite on port 3000)
- `npm run build` — Build production frontend bundle (`dist/`)
- `npm run build:ota` — Build `dist/` and package an Over-The-Air update bundle
- `npm run lint` — TypeScript check (`tsc --noEmit`)
- `npm test` — Run unit tests (`src/utils/*.test.ts`)
