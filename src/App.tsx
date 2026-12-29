/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BarChart3, BookOpen, Cloud, LogIn, PlusSquare, Shield, User as UserIcon, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import defaultCourseRaw from './data/chemistry2e.json';
import physicsCourseRaw from './data/collegePhysics2e.json';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthModal } from './components/AuthModal';
import { BounceScreenModal } from './components/BounceScreenModal';
import { CloudSyncCard, type CloudSyncState } from './components/CloudSyncCard';
import { CourseLibrary } from './components/CourseLibrary';
import { CoursePortal } from './components/CoursePortal';
import { ContributionHeatmap } from './components/ContributionHeatmap';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingTutorAvatar } from './components/FloatingTutorAvatar';
import { FocusLockView } from './components/FocusLockView';
import { LessonReader } from './components/LessonReader';
import { OtaUpdateBanner, OtaUpdatePanel } from './components/OtaUpdateSection';
import { TopicQuizModal } from './components/TopicQuizModal';
import { APP_BUILD_ID, APP_VERSION } from './lib/appVersion';
import {
  deleteCourseFromFirestore,
  ensureDefaultCourseInFirestore,
  fetchCourseLessonsFromFirestore,
  fetchUserAppState,
  fetchUserCoursesFromFirestore,
  fetchUserProgressMap,
  saveCourseBundleToFirestore,
  saveUserAppState,
  saveUserProgressToFirestore,
  syncUserProfile,
  upgradeDefaultCourseIfNeeded,
} from './lib/courseStore';
import {
  auth,
  clearUserActivity,
  readUserLastActive,
  recordUserActivity,
  signOutAccount,
} from './lib/firebase';
import {
  clearNativePendingBounce,
  clearNativePendingStudyLaunch,
  fetchNativeBypassLogs,
  fetchNativeFocusStatus,
  loadFocusLockState,
  openNativeAccessibilitySettings,
  openNativeOverlaySettings,
  requestNativeBatteryExemption,
  saveFocusLockState,
  syncFocusLockToNative,
  triggerNativeBouncePreview,
} from './lib/focusLockBridge';
import {
  type ActiveBundleSummary,
  applyOtaUpdate,
  checkForOtaUpdate,
  confirmOtaBundleReady,
  getActiveBundleInfo,
  rollbackOtaToBuiltin,
  shouldRunAutoOtaCheck,
} from './lib/otaUpdater';
import type { OtaCheckResult, OtaManifest } from './utils/otaLogic';
import {
  clearProgressSyncPending,
  hasUnsyncedProgressChanges,
  loadPendingProgressSyncIds,
  loadUserProgressCache,
  markProgressSyncPending,
  saveUserProgressCache,
} from './utils/progressCache';
import {
  applyDailyStudyUnlock,
  type BlockedAppEntry,
  computeFocusLockStatus,
  createDefaultFocusLockState,
  type FocusLockNativeStatus,
  type FocusLockState,
  pickNextBounceMessage,
  selectDailyStudyTarget,
} from './utils/focusLock';
import {
  buildBackupEnvelope,
  mergeAttemptHistory,
  mergeFocusLockStates,
  mergeProgressMaps,
  parseAndValidateBackupEnvelope,
} from './utils/cloudSync';
import {
  clearCourseSessionArtifacts,
  loadSavedQuizAttempt,
  loadSavedStudySession,
  pickNewerQuizAttempt,
  resolveRestoredLessonIndex,
  type SavedStudySession,
  saveSavedStudySession,
} from './utils/sessionPersistence';
import {
  computeLearningMetrics,
  INACTIVITY_TIMEOUT_DAYS,
  isSessionExpired,
  type StudyAttemptEvent,
} from './utils/studyLogic';
import {
  computeContributionHeatmap,
} from './utils/contributionStreak';
import type {
  CourseProgress,
  CourseRecord,
  ExerciseSubmissionRecord,
  FullCourseBundle,
  LessonData,
  LessonModule,
  LessonQuizResult,
  SavedQuizAttempt,
} from './types/course';

const DEFAULT_CHEM_BUNDLE = defaultCourseRaw as FullCourseBundle;
const DEFAULT_PHYSICS_BUNDLE = physicsCourseRaw as FullCourseBundle;
const DEFAULT_BUNDLES: FullCourseBundle[] = [DEFAULT_CHEM_BUNDLE, DEFAULT_PHYSICS_BUNDLE];
const DEFAULT_BUNDLE_IDS = new Set(DEFAULT_BUNDLES.map((b) => b.course.id));
const GUEST_STORAGE_KEY = 'atomize_guest_state_v1';
const LEGACY_SAMPLE_DISMISSED_KEY = 'atomize_sample_dismissed_v1';
const DISMISSED_SAMPLES_KEY = 'atomize_dismissed_samples_v1';
const ATTEMPT_HISTORY_KEY_PREFIX = 'atomize_study_events_v1_';

function loadDismissedDefaultIds(): Set<string> {
  const dismissed = new Set<string>();
  try {
    const raw = localStorage.getItem(DISMISSED_SAMPLES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string') dismissed.add(id);
        }
      }
    }
    if (localStorage.getItem(LEGACY_SAMPLE_DISMISSED_KEY) === '1') {
      dismissed.add(DEFAULT_CHEM_BUNDLE.course.id);
    }
  } catch {
    // ignore storage errors
  }
  return dismissed;
}

function addDismissedDefaultId(courseId: string) {
  try {
    const dismissed = loadDismissedDefaultIds();
    dismissed.add(courseId);
    localStorage.setItem(DISMISSED_SAMPLES_KEY, JSON.stringify(Array.from(dismissed)));
  } catch {
    // ignore storage errors
  }
}

function saveDismissedDefaultIds(ids: string[]) {
  try {
    localStorage.setItem(DISMISSED_SAMPLES_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore storage errors
  }
}

type ActiveView = 'library' | 'portal' | 'focus' | 'analytics' | 'reader';

function loadAttemptHistory(scopeId: string): StudyAttemptEvent[] {
  try {
    const raw = localStorage.getItem(`${ATTEMPT_HISTORY_KEY_PREFIX}${scopeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StudyAttemptEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAttemptHistory(scopeId: string, events: StudyAttemptEvent[]) {
  try {
    localStorage.setItem(
      `${ATTEMPT_HISTORY_KEY_PREFIX}${scopeId}`,
      JSON.stringify(events.slice(0, 200))
    );
  } catch {
    // ignore storage errors
  }
}

function mergeBundledExercises(courseId: string, lessons: LessonData[]): LessonData[] {
  const matchedBundle = DEFAULT_BUNDLES.find(
    (b) => courseId === b.course.id || courseId.startsWith(`${b.course.id}-`)
  );
  if (!matchedBundle) return lessons;
  return lessons.map((lesson, idx) => {
    const bundled =
      matchedBundle.lessons.find((bl) => bl.id === lesson.id) ||
      matchedBundle.lessons[lesson.order ?? idx];
    if (!bundled) return lesson;
    const next: LessonData = { ...lesson };
    let changed = false;
    if ((!lesson.exercises || lesson.exercises.length === 0) && bundled.exercises && bundled.exercises.length > 0) {
      next.exercises = bundled.exercises;
      changed = true;
    }
    // Always hydrate verbatim textbook modules when the local edition is newer
    if (
      bundled.modules &&
      bundled.modules.length > 0 &&
      (!lesson.modules || lesson.modules.length === 0 || (lesson.contentVersion || 0) < (bundled.contentVersion || 2))
    ) {
      next.modules = bundled.modules;
      next.rawText = bundled.rawText;
      next.learningObjectives = bundled.learningObjectives;
      next.estimatedMinutes = Math.max(lesson.estimatedMinutes || 5, bundled.estimatedMinutes || 5);
      next.contentVersion = bundled.contentVersion || 2;
      changed = true;
    }
    return changed ? next : lesson;
  });
}

function loadGuestState(): {
  extraCourses: FullCourseBundle[];
  progressMap: Record<string, CourseProgress>;
} {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return { extraCourses: [], progressMap: {} };
    const parsed = JSON.parse(raw) as {
      extraCourses?: FullCourseBundle[];
      progressMap?: Record<string, CourseProgress>;
    };
    return {
      extraCourses: parsed.extraCourses || [],
      progressMap: parsed.progressMap || {},
    };
  } catch {
    return { extraCourses: [], progressMap: {} };
  }
}

function saveGuestState(extraCourses: FullCourseBundle[], progressMap: Record<string, CourseProgress>) {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify({ extraCourses, progressMap }));
  } catch {
    // ignore storage quota errors
  }
}

function StudyApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [view, setView] = useState<ActiveView>('library');
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [courses, setCourses] = useState<CourseRecord[]>(() =>
    DEFAULT_BUNDLES.map((b) => b.course)
  );
  const [lessonsByCourse, setLessonsByCourse] = useState<Record<string, LessonData[]>>(() => {
    const initial: Record<string, LessonData[]> = {};
    for (const b of DEFAULT_BUNDLES) {
      initial[b.course.id] = b.lessons;
    }
    return initial;
  });
  const [progressMap, setProgressMap] = useState<Record<string, CourseProgress>>({});
  const [extraGuestCourses, setExtraGuestCourses] = useState<FullCourseBundle[]>([]);
  const [attemptHistory, setAttemptHistory] = useState<StudyAttemptEvent[]>(() =>
    loadAttemptHistory('guest')
  );

  const [activeCourseId, setActiveCourseId] = useState<string>(DEFAULT_CHEM_BUNDLE.course.id);
  const [loadingActiveLessons, setLoadingActiveLessons] = useState(false);
  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [activeModuleIndex, setActiveModuleIndex] = useState(0);
  const [quizLesson, setQuizLesson] = useState<LessonData | null>(null);
  const [quizModule, setQuizModule] = useState<{
    lesson: LessonData;
    module: LessonModule;
    modIndex: number;
  } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [dismissedDefaultIds, setDismissedDefaultIds] = useState<string[]>(() =>
    Array.from(loadDismissedDefaultIds())
  );
  const [syncState, setSyncState] = useState<CloudSyncState>('guest');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [focusLockState, setFocusLockState] = useState<FocusLockState>(() =>
    loadFocusLockState('guest')
  );
  const [nativeFocusStatus, setNativeFocusStatus] = useState<FocusLockNativeStatus>({
    isNativeAndroid: false,
    accessibilityEnabled: false,
    batteryOptimizationIgnored: false,
    overlayAllowed: false,
    installedPackages: [],
    pendingBounceApp: null,
    pendingBounceSource: null,
  });
  const [bouncePreview, setBouncePreview] = useState<{
    appLabel: string;
    source: 'app' | 'browser' | 'adult';
    message: string;
    isPreview: boolean;
  } | null>(null);
  const [otaBundleInfo, setOtaBundleInfo] = useState<ActiveBundleSummary>({
    source: Capacitor.isNativePlatform() ? 'builtin' : 'web',
    version: APP_VERSION,
    buildId: APP_BUILD_ID,
    nativeVersionCode: 1,
  });
  const [otaCheckResult, setOtaCheckResult] = useState<OtaCheckResult | null>(null);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaInstalling, setOtaInstalling] = useState(false);
  const [otaFeedback, setOtaFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [otaBannerDismissed, setOtaBannerDismissed] = useState(false);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const lastActivityWriteRef = useRef<number>(0);
  const restoredScopeRef = useRef<string | null>(null);
  const progressMapRef = useRef<Record<string, CourseProgress>>({});
  const userRef = useRef<User | null>(null);
  const extraGuestCoursesRef = useRef<FullCourseBundle[]>([]);
  const lastSavedSessionRef = useRef<SavedStudySession | null>(null);
  const lastSyncedFingerprintRef = useRef<string>('');
  const syncTimerRef = useRef<number | null>(null);
  const latestAppStateRef = useRef<{
    attemptHistory: StudyAttemptEvent[];
    focusLockState: FocusLockState;
    lastSession: SavedStudySession | null;
    dismissedDefaultIds: string[];
  }>({
    attemptHistory: [],
    focusLockState: createDefaultFocusLockState(),
    lastSession: null,
    dismissedDefaultIds: [],
  });

  useEffect(() => {
    progressMapRef.current = progressMap;
  }, [progressMap]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    extraGuestCoursesRef.current = extraGuestCourses;
  }, [extraGuestCourses]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  // Confirm healthy boot to native OTA safe-boot guard & run throttled update check
  useEffect(() => {
    let active = true;
    void confirmOtaBundleReady();
    void getActiveBundleInfo().then((info) => {
      if (active) setOtaBundleInfo(info);
    });
    if (shouldRunAutoOtaCheck()) {
      void checkForOtaUpdate().then((res) => {
        if (!active) return;
        if (res.status !== 'error') {
          setOtaCheckResult(res);
        }
      });
    }
    return () => {
      active = false;
    };
  }, []);

  // Auth readiness gate, remember-me inactivity enforcement & Firestore hydration
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        const lastActiveMs = readUserLastActive(nextUser.uid);
        if (isSessionExpired(lastActiveMs, Date.now())) {
          clearUserActivity(nextUser.uid);
          setAuthError(
            `You were signed out after ${INACTIVITY_TIMEOUT_DAYS} days of inactivity. Sign in again to sync your progress.`
          );
          await signOutAccount(nextUser.uid);
          return;
        }
        recordUserActivity(nextUser.uid);
        lastActivityWriteRef.current = Date.now();
        setAuthError(null);
      }

      setUser(nextUser);
      setAuthReady(true);
      const scopeId = nextUser?.uid || 'guest';
      setAttemptHistory(loadAttemptHistory(scopeId));
      setFocusLockState(loadFocusLockState(scopeId));

      const params = new URLSearchParams(window.location.search);
      const isAutostart = params.get('autostart') === '1';
      const savedSession = !isAutostart ? loadSavedStudySession(scopeId) : null;

      if (nextUser) {
        setLoadingCourses(true);
        setSyncState(navigator.onLine ? 'syncing' : 'offline');
        setSyncError(null);

        // Immediately hydrate durable local progress cache + guest data BEFORE any network call
        // so offline launches or transient Firestore errors never reset the user to Lesson 1.
        const cachedUserProgress = loadUserProgressCache(nextUser.uid);
        const guest = loadGuestState();
        const localDismissed = Array.from(loadDismissedDefaultIds());
        const localCombinedProgress = mergeProgressMaps(cachedUserProgress, guest.progressMap);
        const guestAttempts = loadAttemptHistory('guest');
        const scopedAttempts = loadAttemptHistory(nextUser.uid);
        const localCombinedAttempts = mergeAttemptHistory(scopedAttempts, guestAttempts);
        const localFocus = loadFocusLockState(nextUser.uid);
        const guestFocus = loadFocusLockState('guest');
        const localHasFocusData =
          localFocus.unlockedDayKeys.length > 0 ||
          localFocus.bypassEvents.length > 0 ||
          Boolean(localFocus.lastPassedAt);
        const candidateLocalFocus = localHasFocusData ? localFocus : guestFocus;

        const applyOfflineFallback = () => {
          const dismissedSet = new Set(localDismissed);
          const activeDefaults = DEFAULT_BUNDLES.filter((b) => !dismissedSet.has(b.course.id));
          const fallbackCourses: CourseRecord[] = [];
          const fallbackLessons: Record<string, LessonData[]> = {};
          for (const b of activeDefaults) {
            const scopedId = `${b.course.id}-${nextUser.uid.slice(0, 12)}`;
            const useId = localCombinedProgress[scopedId] ? scopedId : b.course.id;
            fallbackCourses.push({ ...b.course, id: useId, ownerId: nextUser.uid });
            fallbackLessons[useId] = b.lessons;
          }
          for (const g of guest.extraCourses) {
            fallbackCourses.push(g.course);
            fallbackLessons[g.course.id] = g.lessons;
          }
          const mostRecent = [...fallbackCourses].sort((a, b) => {
            const aTime = Date.parse(localCombinedProgress[a.id]?.updatedAt || '') || 0;
            const bTime = Date.parse(localCombinedProgress[b.id]?.updatedAt || '') || 0;
            return bTime - aTime;
          })[0];
          let targetCourseId =
            (localCombinedProgress[mostRecent?.id || '']?.updatedAt
              ? mostRecent?.id
              : fallbackCourses[0]?.id) || '';
          if (
            savedSession?.courseId &&
            fallbackCourses.some((c) => c.id === savedSession.courseId)
          ) {
            targetCourseId = savedSession.courseId;
          }
          const targetLessons = fallbackLessons[targetCourseId] || [];
          const prog = localCombinedProgress[targetCourseId];
          const targetIdx = resolveRestoredLessonIndex({
            savedLessonId:
              savedSession?.courseId === targetCourseId
                ? savedSession.lessonId || prog?.currentLessonId
                : prog?.currentLessonId,
            savedLessonIndex:
              savedSession?.courseId === targetCourseId ? savedSession.lessonIndex : undefined,
            lessons: targetLessons,
            completedLessonIds: prog?.completedLessonIds || [],
          });
          const restoredLesson = targetLessons[targetIdx];
          const targetMod = restoredLesson?.modules?.length
            ? Math.max(
                0,
                Math.min(
                  prog?.modulePositions?.[restoredLesson.id] ?? 0,
                  restoredLesson.modules.length - 1
                )
              )
            : 0;

          progressMapRef.current = localCombinedProgress;
          saveUserProgressCache(nextUser.uid, localCombinedProgress);
          setAttemptHistory(localCombinedAttempts);
          setFocusLockState(candidateLocalFocus);
          setCourses(fallbackCourses);
          setLessonsByCourse((prev) => ({ ...prev, ...fallbackLessons }));
          setProgressMap(localCombinedProgress);
          setActiveCourseId(targetCourseId);
          setActiveLessonIndex(targetIdx);
          setActiveModuleIndex(targetMod);
          if (!isAutostart && savedSession) {
            lastSavedSessionRef.current = savedSession;
            setView(savedSession.view);
          }
        };

        try {
          // Do not let a transient profile update failure wipe or block course hydration
          await syncUserProfile(nextUser).catch((err) => {
            console.warn('Profile sync skipped:', err);
          });
          const [cloudCourses, cloudProgress, cloudAppState] = await Promise.all([
            fetchUserCoursesFromFirestore(nextUser.uid),
            fetchUserProgressMap(nextUser.uid),
            fetchUserAppState(nextUser.uid).catch(() => null),
          ]);

          // Merge any local/guest study history, Focus Lock state, and dismissed defaults
          const mergedDismissed = Array.from(
            new Set([...localDismissed, ...(cloudAppState?.dismissedDefaultCourseIds || [])])
          ).slice(0, 20);
          saveDismissedDefaultIds(mergedDismissed);
          setDismissedDefaultIds(mergedDismissed);
          const dismissedSet = new Set(mergedDismissed);

          const mergedAttempts = mergeAttemptHistory(
            localCombinedAttempts,
            cloudAppState?.attemptHistory || []
          );
          saveAttemptHistory(nextUser.uid, mergedAttempts);
          setAttemptHistory(mergedAttempts);
          if (guestAttempts.length > 0) {
            saveAttemptHistory('guest', []);
          }

          const mergedFocus = mergeFocusLockStates(
            candidateLocalFocus,
            cloudAppState?.focusLockState
          );
          saveFocusLockState(nextUser.uid, mergedFocus);
          setFocusLockState(mergedFocus);

          let finalCourses = [...cloudCourses];
          const newLessons: Record<string, LessonData[]> = {};

          // Automatically migrate any guest-uploaded custom courses into the cloud account
          const remainingGuestCourses: FullCourseBundle[] = [];
          for (const gBundle of guest.extraCourses) {
            const existsInCloud = finalCourses.some(
              (c) => c.id === gBundle.course.id || c.title.toLowerCase() === gBundle.course.title.toLowerCase()
            );
            if (!existsInCloud) {
              try {
                const uploaded = await saveCourseBundleToFirestore(nextUser.uid, gBundle);
                finalCourses = [uploaded, ...finalCourses];
                newLessons[uploaded.id] = gBundle.lessons;
              } catch {
                remainingGuestCourses.push(gBundle);
              }
            }
          }

          for (const bundle of DEFAULT_BUNDLES) {
            if (dismissedSet.has(bundle.course.id)) continue;
            const existingMatch = finalCourses.find(
              (c) => c.id === bundle.course.id || c.id.startsWith(`${bundle.course.id}-`)
            );
            if (!existingMatch) {
              const ensured = await ensureDefaultCourseInFirestore(nextUser.uid, bundle);
              finalCourses = [...finalCourses, ensured];
              newLessons[ensured.id] = bundle.lessons;
            } else if (existingMatch.totalPages < bundle.lessons.length) {
              const upgraded = await upgradeDefaultCourseIfNeeded(
                nextUser.uid,
                existingMatch,
                bundle
              );
              finalCourses = finalCourses.map((c) => (c.id === upgraded.id ? upgraded : c));
              newLessons[upgraded.id] = bundle.lessons;
            }
          }

          // Merge durable local cache + guest progress + cloud progress so NOTHING is ever lost
          const mergedProgress = mergeProgressMaps(localCombinedProgress, cloudProgress);
          saveUserProgressCache(nextUser.uid, mergedProgress);

          const pendingIds = new Set(loadPendingProgressSyncIds(nextUser.uid));
          let allProgressSynced = true;
          let firstSyncErr: string | null = null;

          for (const [cid, prog] of Object.entries(mergedProgress)) {
            if (!finalCourses.some((c) => c.id === cid)) continue;
            const needsPush =
              pendingIds.has(cid) || hasUnsyncedProgressChanges(prog, cloudProgress[cid]);
            if (needsPush) {
              try {
                await saveUserProgressToFirestore(nextUser.uid, prog);
                clearProgressSyncPending(nextUser.uid, cid);
              } catch (err) {
                allProgressSynced = false;
                markProgressSyncPending(nextUser.uid, cid);
                if (!firstSyncErr) {
                  firstSyncErr = err instanceof Error ? err.message : 'Progress sync failed';
                }
              }
            }
          }

          // Never clear guest progress unless every course write to Firestore actually succeeded
          if (
            allProgressSynced &&
            remainingGuestCourses.length === 0 &&
            (guest.extraCourses.length > 0 || Object.keys(guest.progressMap).length > 0)
          ) {
            saveGuestState([], {});
          }

          // Prefer local session if present, otherwise restore cloud lastSession (fresh reinstall!)
          const effectiveSession = savedSession || (!isAutostart ? cloudAppState?.lastSession ?? null : null);
          if (effectiveSession) {
            lastSavedSessionRef.current = effectiveSession;
            saveSavedStudySession(nextUser.uid, effectiveSession);
          }

          // Pick the most recently updated course with progress when no session exists yet
          const mostRecentProgressCourse = [...finalCourses].sort((a, b) => {
            const aTime = Date.parse(mergedProgress[a.id]?.updatedAt || '') || 0;
            const bTime = Date.parse(mergedProgress[b.id]?.updatedAt || '') || 0;
            return bTime - aTime;
          })[0];

          let restoredCourseId =
            (mergedProgress[mostRecentProgressCourse?.id || '']?.updatedAt
              ? mostRecentProgressCourse?.id
              : finalCourses[0]?.id) || '';
          let restoredLessonIdx = 0;
          let restoredModuleIdx = 0;
          let restoredView: ActiveView = 'library';
          let restoredQuizLesson: LessonData | null = null;

          if (effectiveSession) {
            if (
              effectiveSession.courseId &&
              finalCourses.some((c) => c.id === effectiveSession.courseId)
            ) {
              restoredCourseId = effectiveSession.courseId;
            }
            restoredView = effectiveSession.view;
          }

          // Always hydrate lessons for the active/restored course (even outside 'reader' view)
          // so Focus Lock always targets the user's real chapter & lesson instead of Chemistry 1.0
          if (restoredCourseId) {
            let targetLessons = newLessons[restoredCourseId] || lessonsByCourse[restoredCourseId];
            if (!targetLessons) {
              const fetched = await fetchCourseLessonsFromFirestore(restoredCourseId, nextUser.uid);
              targetLessons = mergeBundledExercises(restoredCourseId, fetched);
              newLessons[restoredCourseId] = targetLessons;
            } else {
              targetLessons = mergeBundledExercises(restoredCourseId, targetLessons);
              newLessons[restoredCourseId] = targetLessons;
            }
            const prog = mergedProgress[restoredCourseId];
            restoredLessonIdx = resolveRestoredLessonIndex({
              savedLessonId: effectiveSession?.courseId === restoredCourseId
                ? effectiveSession.lessonId || prog?.currentLessonId
                : prog?.currentLessonId,
              savedLessonIndex: effectiveSession?.courseId === restoredCourseId
                ? effectiveSession.lessonIndex
                : undefined,
              lessons: targetLessons,
              completedLessonIds: prog?.completedLessonIds || [],
            });
            const restoredLesson = targetLessons[restoredLessonIdx];
            if (restoredLesson?.modules?.length) {
              const savedModPos = prog?.modulePositions?.[restoredLesson.id] ?? 0;
              restoredModuleIdx = Math.max(
                0,
                Math.min(savedModPos, restoredLesson.modules.length - 1)
              );
            }
            if (effectiveSession?.view === 'reader' && effectiveSession.activeQuizLessonId) {
              const candidateLesson = targetLessons.find(
                (l) => l.id === effectiveSession.activeQuizLessonId
              );
              if (candidateLesson) {
                const resumable = pickNewerQuizAttempt(
                  loadSavedQuizAttempt(scopeId, restoredCourseId, candidateLesson.id),
                  prog?.quizDrafts?.[candidateLesson.id] ?? null
                );
                if (resumable) {
                  restoredQuizLesson = candidateLesson;
                }
              }
            }
          }

          if (Object.keys(newLessons).length > 0) {
            setLessonsByCourse((prev) => ({ ...prev, ...newLessons }));
          }

          progressMapRef.current = mergedProgress;
          setCourses(finalCourses);
          setProgressMap(mergedProgress);
          setActiveCourseId(restoredCourseId);
          setActiveLessonIndex(restoredLessonIdx);
          setActiveModuleIndex(restoredModuleIdx);
          if (!isAutostart && effectiveSession) {
            setView(restoredView);
            setQuizLesson(restoredQuizLesson);
          }

          // Persist merged cloud snapshot so stats, Focus Lock & session survive future reinstalls
          const snapshot = {
            attemptHistory: mergedAttempts,
            focusLockState: mergedFocus,
            lastSession: effectiveSession,
            dismissedDefaultIds: mergedDismissed,
          };
          latestAppStateRef.current = snapshot;
          const fingerprint = JSON.stringify({
            ...snapshot,
            lastSession: snapshot.lastSession
              ? { ...snapshot.lastSession, updatedAt: '' }
              : null,
          });
          await saveUserAppState(nextUser.uid, {
            schemaVersion: 1,
            attemptHistory: mergedAttempts,
            focusLockState: mergedFocus,
            lastSession: effectiveSession,
            dismissedDefaultCourseIds: mergedDismissed,
          });
          lastSyncedFingerprintRef.current = fingerprint;
          if (allProgressSynced) {
            setLastSyncedAt(new Date().toISOString());
            setSyncState('synced');
            setSyncError(null);
          } else {
            setSyncState(navigator.onLine ? 'error' : 'offline');
            setSyncError(
              'Some progress is saved on this device and queued to sync automatically.'
            );
            if (firstSyncErr) console.warn('Pending progress sync:', firstSyncErr);
          }
          restoredScopeRef.current = scopeId;
        } catch (err) {
          console.warn('Cloud hydration failed; restoring local cache:', err);
          applyOfflineFallback();
          setSyncState(navigator.onLine ? 'error' : 'offline');
          setSyncError(
            'Cloud sync paused. Restored your saved progress and streaks from this device.'
          );
          restoredScopeRef.current = scopeId;
        } finally {
          setLoadingCourses(false);
        }
      } else {
        setSyncState('guest');
        setSyncError(null);
        const guest = loadGuestState();
        const dismissed = loadDismissedDefaultIds();
        setDismissedDefaultIds(Array.from(dismissed));
        const activeDefaults = DEFAULT_BUNDLES.filter((b) => !dismissed.has(b.course.id));
        const allBundles = [...activeDefaults, ...guest.extraCourses];
        setCourses(allBundles.map((b) => b.course));
        const map: Record<string, LessonData[]> = {};
        for (const b of allBundles) {
          map[b.course.id] = b.lessons;
        }

        const mostRecentGuestCourse = [...allBundles].sort((a, b) => {
          const aTime = Date.parse(guest.progressMap[a.course.id]?.updatedAt || '') || 0;
          const bTime = Date.parse(guest.progressMap[b.course.id]?.updatedAt || '') || 0;
          return bTime - aTime;
        })[0];

        let restoredCourseId =
          (guest.progressMap[mostRecentGuestCourse?.course.id || '']?.updatedAt
            ? mostRecentGuestCourse?.course.id
            : allBundles[0]?.course.id) || '';
        let restoredLessonIdx = 0;
        let restoredModuleIdx = 0;
        let restoredView: ActiveView = 'library';
        let restoredQuizLesson: LessonData | null = null;

        if (savedSession) {
          lastSavedSessionRef.current = savedSession;
          if (
            savedSession.courseId &&
            allBundles.some((b) => b.course.id === savedSession.courseId)
          ) {
            restoredCourseId = savedSession.courseId;
          }
          restoredView = savedSession.view;
        }

        if (restoredCourseId) {
          const targetLessons = map[restoredCourseId] || [];
          const prog = guest.progressMap[restoredCourseId];
          restoredLessonIdx = resolveRestoredLessonIndex({
            savedLessonId: savedSession?.courseId === restoredCourseId
              ? savedSession.lessonId || prog?.currentLessonId
              : prog?.currentLessonId,
            savedLessonIndex: savedSession?.courseId === restoredCourseId
              ? savedSession.lessonIndex
              : undefined,
            lessons: targetLessons,
            completedLessonIds: prog?.completedLessonIds || [],
          });
          const restoredLesson = targetLessons[restoredLessonIdx];
          if (restoredLesson?.modules?.length) {
            const savedModPos = prog?.modulePositions?.[restoredLesson.id] ?? 0;
            restoredModuleIdx = Math.max(
              0,
              Math.min(savedModPos, restoredLesson.modules.length - 1)
            );
          }
          if (savedSession?.view === 'reader' && savedSession.activeQuizLessonId) {
            const candidateLesson = targetLessons.find(
              (l) => l.id === savedSession.activeQuizLessonId
            );
            if (candidateLesson) {
              const resumable = pickNewerQuizAttempt(
                loadSavedQuizAttempt(scopeId, restoredCourseId, candidateLesson.id),
                prog?.quizDrafts?.[candidateLesson.id] ?? null
              );
              if (resumable) {
                restoredQuizLesson = candidateLesson;
              }
            }
          }
        }

        extraGuestCoursesRef.current = guest.extraCourses;
        progressMapRef.current = guest.progressMap;
        setExtraGuestCourses(guest.extraCourses);
        setLessonsByCourse(map);
        setProgressMap(guest.progressMap);
        setActiveCourseId(restoredCourseId);
        setActiveLessonIndex(restoredLessonIdx);
        setActiveModuleIndex(restoredModuleIdx);
        if (!isAutostart && savedSession) {
          setView(restoredView);
          setQuizLesson(restoredQuizLesson);
        }
        restoredScopeRef.current = scopeId;
        setLoadingCourses(false);
      }
    });
    return unsubscribe;
  }, []);

  // Track ongoing activity and auto-expire if the app returns after >= 7 days idle
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;

    const handleHeartbeat = () => {
      const now = Date.now();
      if (now - lastActivityWriteRef.current >= 60_000) {
        lastActivityWriteRef.current = now;
        recordUserActivity(uid, now);
      }
    };

    const handleResumeCheck = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      const lastActiveMs = readUserLastActive(uid);
      if (isSessionExpired(lastActiveMs, now)) {
        clearUserActivity(uid);
        setAuthError(
          `You were signed out after ${INACTIVITY_TIMEOUT_DAYS} days of inactivity. Sign in again to sync your progress.`
        );
        void signOutAccount(uid);
      } else {
        lastActivityWriteRef.current = now;
        recordUserActivity(uid, now);
      }
    };

    window.addEventListener('pointerdown', handleHeartbeat, { passive: true });
    window.addEventListener('keydown', handleHeartbeat);
    window.addEventListener('focus', handleResumeCheck);
    document.addEventListener('visibilitychange', handleResumeCheck);

    return () => {
      window.removeEventListener('pointerdown', handleHeartbeat);
      window.removeEventListener('keydown', handleHeartbeat);
      window.removeEventListener('focus', handleResumeCheck);
      document.removeEventListener('visibilitychange', handleResumeCheck);
    };
  }, [user]);

  // Support ?autostart=1 and ?bounce=<app> query links
  useEffect(() => {
    if (!authReady || loadingCourses) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && courses[0]) {
      setActiveCourseId(courses[0].id);
      setActiveLessonIndex(0);
      setActiveModuleIndex(0);
      setView('reader');
      return;
    }
    const bounceParam = params.get('bounce');
    if (bounceParam) {
      const cleanLabel = bounceParam.trim().slice(0, 40) || 'Instagram';
      const srcParam = params.get('source');
      const source: 'app' | 'browser' | 'adult' =
        srcParam === 'adult' ? 'adult' : srcParam === 'browser' ? 'browser' : 'app';
      const picked = pickNextBounceMessage({
        appLabel: cleanLabel,
        source,
        lastIndex: focusLockState.lastBounceMessageIndex,
      });
      setBouncePreview({ appLabel: cleanLabel, source, message: picked.message, isPreview: false });
    }
  }, [authReady, loadingCourses, courses]);

  // Refresh clock every minute so midnight auto-relock updates live
  useEffect(() => {
    const interval = window.setInterval(() => setClockTick(Date.now()), 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setClockTick(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const metrics = useMemo(
    () =>
      computeLearningMetrics({
        courses,
        lessonsByCourse,
        progressMap,
        attemptHistory,
      }),
    [courses, lessonsByCourse, progressMap, attemptHistory]
  );

  const heatmapSummaryFull = useMemo(
    () =>
      computeContributionHeatmap({
        courses,
        progressMap,
        attemptHistory,
        weeksCount: 52,
      }),
    [courses, progressMap, attemptHistory]
  );

  const heatmapSummaryCompact = useMemo(
    () =>
      computeContributionHeatmap({
        courses,
        progressMap,
        attemptHistory,
        weeksCount: 52,
      }),
    [courses, progressMap, attemptHistory]
  );

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === activeCourseId) || courses[0],
    [courses, activeCourseId]
  );

  const activeLessons = useMemo(
    () => (activeCourse ? lessonsByCourse[activeCourse.id] || [] : []),
    [activeCourse, lessonsByCourse]
  );

  const activeProgress: CourseProgress = useMemo(() => {
    if (!activeCourse) {
      return {
        courseId: '',
        completedLessonIds: [],
        quizResults: {},
        currentLessonId: '',
        updatedAt: new Date().toISOString(),
      };
    }
    return (
      progressMap[activeCourse.id] || {
        courseId: activeCourse.id,
        completedLessonIds: [],
        quizResults: {},
        currentLessonId: activeLessons[0]?.id || '',
        updatedAt: new Date().toISOString(),
      }
    );
  }, [activeCourse, activeLessons, progressMap]);

  // Automatically save the user's current screen, course, lesson, and open quiz
  useEffect(() => {
    const scopeId = user?.uid || 'guest';
    if (!authReady || loadingCourses || restoredScopeRef.current !== scopeId) return;
    const currentLesson = activeLessons[activeLessonIndex];
    const nextSession: SavedStudySession = {
      view,
      courseId: activeCourse?.id || activeCourseId,
      lessonId: currentLesson?.id || '',
      lessonIndex: activeLessonIndex,
      activeQuizLessonId: quizLesson?.id || null,
      updatedAt: new Date().toISOString(),
    };
    lastSavedSessionRef.current = nextSession;
    saveSavedStudySession(scopeId, nextSession);
  }, [
    authReady,
    loadingCourses,
    user?.uid,
    view,
    activeCourse?.id,
    activeCourseId,
    activeLessons,
    activeLessonIndex,
    quizLesson?.id,
  ]);

  const flushCloudAppState = useCallback(async (force = false) => {
    const currentUser = userRef.current;
    if (!currentUser || restoredScopeRef.current !== currentUser.uid) return;
    if (!navigator.onLine) {
      setSyncState('offline');
      return;
    }
    const payload = latestAppStateRef.current;
    const fp = JSON.stringify({
      attemptHistory: payload.attemptHistory,
      focusLockState: payload.focusLockState,
      lastSession: payload.lastSession
        ? { ...payload.lastSession, updatedAt: '' }
        : null,
      dismissedDefaultIds: payload.dismissedDefaultIds,
    });
    if (!force && fp === lastSyncedFingerprintRef.current) return;

    setSyncState('syncing');
    setSyncError(null);
    try {
      await saveUserAppState(currentUser.uid, {
        schemaVersion: 1,
        attemptHistory: payload.attemptHistory,
        focusLockState: payload.focusLockState,
        lastSession: payload.lastSession,
        dismissedDefaultCourseIds: payload.dismissedDefaultIds,
      });
      lastSyncedFingerprintRef.current = fp;
      setLastSyncedAt(new Date().toISOString());
      setSyncState('synced');
    } catch {
      setSyncState(navigator.onLine ? 'error' : 'offline');
      setSyncError('Cloud sync paused. Changes are saved locally.');
    }
  }, []);

  // Debounced auto-sync for stats, Focus Lock state, last session & dismissed defaults
  useEffect(() => {
    latestAppStateRef.current = {
      attemptHistory,
      focusLockState,
      lastSession: lastSavedSessionRef.current,
      dismissedDefaultIds,
    };
    if (!user || !authReady || loadingCourses || restoredScopeRef.current !== user.uid) return;
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      void flushCloudAppState(false);
    }, 1500);
    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [user, authReady, loadingCourses, attemptHistory, focusLockState, dismissedDefaultIds, view, activeCourseId, activeLessonIndex, quizLesson?.id, flushCloudAppState]);

  const flushPendingProgressSync = useCallback(async (uid: string) => {
    if (!navigator.onLine) return;
    const pendingIds = loadPendingProgressSyncIds(uid);
    if (pendingIds.length === 0) return;
    for (const cid of pendingIds) {
      const prog = progressMapRef.current[cid];
      if (!prog) {
        clearProgressSyncPending(uid, cid);
        continue;
      }
      try {
        await saveUserProgressToFirestore(uid, prog);
        clearProgressSyncPending(uid, cid);
      } catch (err) {
        console.warn(`Retry sync failed for ${cid}:`, err);
        setSyncState(navigator.onLine ? 'error' : 'offline');
        setSyncError('Some progress is saved locally and waiting to sync.');
      }
    }
  }, []);

  // Flush pending cloud writes when backgrounding or reconnecting online
  useEffect(() => {
    const onOnline = () => {
      const currentUser = userRef.current;
      if (currentUser) {
        void flushPendingProgressSync(currentUser.uid);
        void flushCloudAppState(false);
      }
    };
    const onOffline = () => {
      if (userRef.current) setSyncState('offline');
    };
    const onHide = () => {
      const currentUser = userRef.current;
      if (document.visibilityState === 'hidden' && currentUser) {
        void flushPendingProgressSync(currentUser.uid);
        void flushCloudAppState(false);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        const currentUser = userRef.current;
        if (currentUser) void flushPendingProgressSync(currentUser.uid);
        if (shouldRunAutoOtaCheck()) {
          void checkForOtaUpdate().then((res) => {
            if (res.status !== 'error') setOtaCheckResult(res);
          });
        }
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onHide);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onHide);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [flushCloudAppState, flushPendingProgressSync]);

  const currentOpenLessonId =
    view === 'reader' ? activeLessons[activeLessonIndex]?.id : undefined;

  const dailyStudyTarget = useMemo(
    () =>
      selectDailyStudyTarget({
        courses,
        lessonsByCourse,
        progressMap,
        activeCourseId: activeCourse?.id,
        preferredLessonId:
          currentOpenLessonId ||
          (lastSavedSessionRef.current?.courseId === activeCourse?.id
            ? lastSavedSessionRef.current?.lessonId
            : undefined),
      }),
    [courses, lessonsByCourse, progressMap, activeCourse?.id, currentOpenLessonId]
  );

  const nextRequiredLessonTitle = dailyStudyTarget?.lessonTitle || activeCourse?.title || 'Your first lesson';
  const nextRequiredCourseTitle = dailyStudyTarget?.courseTitle || activeCourse?.title;

  const focusLockStatus = useMemo(
    () => computeFocusLockStatus(focusLockState, new Date(clockTick)),
    [focusLockState, clockTick]
  );

  const openLessonDirectly = useCallback(
    async (courseId: string, lessonId?: string | null) => {
      if (!courseId) {
        setView('library');
        return;
      }
      setActiveCourseId(courseId);
      setView('reader');

      let lessons = lessonsByCourse[courseId];
      if (!lessons && userRef.current) {
        setLoadingActiveLessons(true);
        try {
          const fetched = await fetchCourseLessonsFromFirestore(courseId, userRef.current.uid);
          lessons = mergeBundledExercises(courseId, fetched);
          setLessonsByCourse((prev) => ({ ...prev, [courseId]: lessons }));
        } finally {
          setLoadingActiveLessons(false);
        }
      } else if (lessons) {
        lessons = mergeBundledExercises(courseId, lessons);
      }

      const targetList = lessons || [];
      // Never reset saved progress to Lesson 1 if lessons have not finished loading
      if (targetList.length === 0) return;

      const prog = progressMapRef.current[courseId];
      const sessionFallbackLessonId =
        lastSavedSessionRef.current?.courseId === courseId
          ? lastSavedSessionRef.current.lessonId
          : undefined;
      const targetIdx = resolveRestoredLessonIndex({
        savedLessonId: lessonId || prog?.currentLessonId || sessionFallbackLessonId,
        lessons: targetList,
        completedLessonIds: prog?.completedLessonIds || [],
      });
      setActiveLessonIndex(targetIdx);
      const targetLesson = targetList[targetIdx];
      if (targetLesson) {
        const savedModPos = prog?.modulePositions?.[targetLesson.id] ?? 0;
        const clampedMod = targetLesson.modules?.length
          ? Math.max(0, Math.min(savedModPos, targetLesson.modules.length - 1))
          : 0;
        setActiveModuleIndex(clampedMod);
        if (prog?.currentLessonId !== targetLesson.id) {
          void persistCourseProgress(courseId, (prev) => ({
            ...prev,
            currentLessonId: targetLesson.id,
          }));
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lessonsByCourse]
  );

  const refreshNativeFocus = useCallback(async () => {
    const scopeId = userRef.current?.uid || 'guest';
    const isHydrated =
      authReady &&
      !loadingCourses &&
      restoredScopeRef.current === scopeId &&
      courses.length > 0;

    const status = await fetchNativeFocusStatus();
    setNativeFocusStatus(status);
    if (!status.isNativeAndroid) return;

    const nativeLogs = await fetchNativeBypassLogs();
    if (nativeLogs.length > 0) {
      setFocusLockState((prev) => {
        const seen = new Set(prev.bypassEvents.map((e) => e.id));
        const merged = [...nativeLogs.filter((e) => !seen.has(e.id)), ...prev.bypassEvents].slice(0, 100);
        if (merged.length === prev.bypassEvents.length) return prev;
        const next = { ...prev, bypassEvents: merged };
        saveFocusLockState(scopeId, next);
        return next;
      });
    }

    // Do NOT consume or clear pendingStudyLaunch / pendingBounceApp until courses & progress
    // finish restoring, otherwise completedLessonIds is empty and it resets to Chapter 1, Lesson 1.
    if (!isHydrated) return;

    if (status.pendingStudyLaunch) {
      await clearNativePendingStudyLaunch();
      await clearNativePendingBounce();
      const launchCourseId =
        status.pendingStudyCourseId && courses.some((c) => c.id === status.pendingStudyCourseId)
          ? status.pendingStudyCourseId
          : dailyStudyTarget?.courseId || activeCourse?.id || '';
      const launchLessonId =
        status.pendingStudyLessonId ||
        (dailyStudyTarget?.courseId === launchCourseId ? dailyStudyTarget.lessonId : null) ||
        progressMapRef.current[launchCourseId]?.currentLessonId ||
        null;
      if (launchCourseId) {
        void openLessonDirectly(launchCourseId, launchLessonId);
      }
    } else if (status.pendingBounceApp) {
      await clearNativePendingBounce();
      if (dailyStudyTarget?.courseId) {
        void openLessonDirectly(dailyStudyTarget.courseId, dailyStudyTarget.lessonId);
      } else if (activeCourse) {
        void openLessonDirectly(activeCourse.id, progressMapRef.current[activeCourse.id]?.currentLessonId);
      } else {
        setView('reader');
      }
    }
  }, [authReady, loadingCourses, activeCourse, courses, dailyStudyTarget, openLessonDirectly]);

  // Keep native Android blocker synced only AFTER courses & progress finish restoring
  // so cold starts never overwrite the real saved course/lesson with Chemistry 1.0
  useEffect(() => {
    const scopeId = user?.uid || 'guest';
    if (!authReady || loadingCourses || restoredScopeRef.current !== scopeId) return;
    if (!dailyStudyTarget) return;
    void syncFocusLockToNative(focusLockState, dailyStudyTarget);
  }, [authReady, loadingCourses, user?.uid, focusLockState, dailyStudyTarget]);

  useEffect(() => {
    if (!authReady) return;
    void refreshNativeFocus();
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void refreshNativeFocus();
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, [authReady, loadingCourses, refreshNativeFocus]);

  function updateFocusLockState(updater: (prev: FocusLockState) => FocusLockState) {
    const scopeId = user?.uid || 'guest';
    setFocusLockState((prev) => {
      const next = updater(prev);
      saveFocusLockState(scopeId, next);
      return next;
    });
  }

  function handleSimulateBounce(
    appLabel: string,
    source: 'app' | 'browser' | 'adult',
    target: string
  ) {
    const nowIso = new Date().toISOString();
    const picked = pickNextBounceMessage({
      appLabel,
      source,
      lastIndex: focusLockState.lastBounceMessageIndex,
    });
    updateFocusLockState((prev) => ({
      ...prev,
      lastBounceMessageIndex: picked.nextIndex,
      bypassEvents: [
        {
          id: `evt-${Date.now().toString(36)}`,
          appLabel,
          target,
          source,
          timestamp: nowIso,
        },
        ...prev.bypassEvents,
      ].slice(0, 100),
    }));
    setClockTick(Date.now());
    setBouncePreview({ appLabel, source, message: picked.message, isPreview: true });
  }

  function handleGoStudyCurrentLesson() {
    setBouncePreview(null);
    if (window.location.search.includes('bounce=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('bounce');
      url.searchParams.delete('source');
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
    }
    if (dailyStudyTarget?.courseId) {
      void openLessonDirectly(dailyStudyTarget.courseId, dailyStudyTarget.lessonId);
    } else if (activeCourse) {
      void handleSelectCourse(activeCourse.id);
    } else {
      setView('library');
    }
  }

  async function handleSelectCourse(courseId: string) {
    setActiveCourseId(courseId);
    setView('reader');

    let lessons = lessonsByCourse[courseId];
    if (!lessons && user) {
      setLoadingActiveLessons(true);
      try {
        const fetched = await fetchCourseLessonsFromFirestore(courseId, user.uid);
        lessons = mergeBundledExercises(courseId, fetched);
        setLessonsByCourse((prev) => ({ ...prev, [courseId]: lessons }));
      } finally {
        setLoadingActiveLessons(false);
      }
    } else if (lessons) {
      lessons = mergeBundledExercises(courseId, lessons);
    }

    const prog = progressMapRef.current[courseId];
    const targetList = lessons || [];
    if (targetList.length === 0) return;

    const resumedIdx = resolveRestoredLessonIndex({
      savedLessonId: prog?.currentLessonId,
      lessons: targetList,
      completedLessonIds: prog?.completedLessonIds || [],
    });
    setActiveLessonIndex(resumedIdx);
    const resumedLesson = targetList[resumedIdx];
    if (resumedLesson) {
      const savedModPos = prog?.modulePositions?.[resumedLesson.id] ?? 0;
      const clampedMod = resumedLesson.modules?.length
        ? Math.max(0, Math.min(savedModPos, resumedLesson.modules.length - 1))
        : 0;
      setActiveModuleIndex(clampedMod);
      if (prog?.currentLessonId !== resumedLesson.id) {
        void persistCourseProgress(courseId, (prev) => ({
          ...prev,
          currentLessonId: resumedLesson.id,
        }));
      }
    } else {
      setActiveModuleIndex(0);
    }
  }

  async function persistCourseProgress(
    courseId: string,
    updater: (prev: CourseProgress) => CourseProgress
  ) {
    if (!courseId) return;
    const existing = progressMapRef.current[courseId] || {
      courseId,
      completedLessonIds: [],
      quizResults: {},
      currentLessonId: lessonsByCourse[courseId]?.[0]?.id || '',
      updatedAt: new Date().toISOString(),
    };
    const updated: CourseProgress = {
      ...updater(existing),
      courseId,
      updatedAt: new Date().toISOString(),
    };
    const nextMap = {
      ...progressMapRef.current,
      [courseId]: updated,
    };
    progressMapRef.current = nextMap;
    setProgressMap(nextMap);

    const currentUser = userRef.current;
    if (currentUser) {
      // ALWAYS write synchronously to durable local cache first so progress & streaks survive
      // crashes, offline launches, or failed Firestore writes.
      saveUserProgressCache(currentUser.uid, nextMap);
      try {
        await saveUserProgressToFirestore(currentUser.uid, updated);
        clearProgressSyncPending(currentUser.uid, courseId);
        setSyncState('synced');
        setLastSyncedAt(new Date().toISOString());
        setSyncError(null);
      } catch (err) {
        console.error('Failed to sync course progress to Firestore:', err);
        markProgressSyncPending(currentUser.uid, courseId);
        setSyncState(navigator.onLine ? 'error' : 'offline');
        setSyncError('Progress saved on this device. Will retry syncing automatically.');
      }
    } else {
      saveGuestState(extraGuestCoursesRef.current, nextMap);
    }
  }

  async function handleSignIn() {
    setAuthError(null);
    setAuthModalOpen(true);
  }

  async function handleDeleteCourse(courseId: string) {
    const nextDismissed = new Set(dismissedDefaultIds);
    for (const baseId of DEFAULT_BUNDLE_IDS) {
      if (courseId === baseId || courseId.startsWith(`${baseId}-`)) {
        addDismissedDefaultId(baseId);
        nextDismissed.add(baseId);
      }
    }
    const nextDismissedList = Array.from(nextDismissed);
    setDismissedDefaultIds(nextDismissedList);
    saveDismissedDefaultIds(nextDismissedList);

    const scopeId = user?.uid || 'guest';
    clearCourseSessionArtifacts(scopeId, courseId, lessonsByCourse[courseId] || []);

    const remaining = courses.filter((c) => c.id !== courseId);
    setCourses(remaining);
    setLessonsByCourse((prev) => {
      const next = { ...prev };
      delete next[courseId];
      return next;
    });
    const nextProgressMap = { ...progressMapRef.current };
    delete nextProgressMap[courseId];
    progressMapRef.current = nextProgressMap;
    setProgressMap(nextProgressMap);
    if (activeCourseId === courseId) {
      setActiveCourseId(remaining[0]?.id || '');
      setActiveLessonIndex(0);
      setActiveModuleIndex(0);
      setQuizLesson(null);
      setQuizModule(null);
      if (view === 'reader') setView('library');
    }

    if (user) {
      saveUserProgressCache(user.uid, nextProgressMap);
      clearProgressSyncPending(user.uid, courseId);
      await deleteCourseFromFirestore(user.uid, courseId);
    } else {
      const nextExtra = extraGuestCourses.filter((b) => b.course.id !== courseId);
      setExtraGuestCourses(nextExtra);
      extraGuestCoursesRef.current = nextExtra;
      saveGuestState(nextExtra, nextProgressMap);
    }
  }

  async function handleCourseReady(bundle: FullCourseBundle) {
    if (user) {
      const savedCourse = await saveCourseBundleToFirestore(user.uid, bundle);
      setCourses((prev) => [savedCourse, ...prev]);
      setLessonsByCourse((prev) => ({
        ...prev,
        [savedCourse.id]: bundle.lessons,
      }));
      setActiveCourseId(savedCourse.id);
      setActiveLessonIndex(0);
      setActiveModuleIndex(0);
      setView('reader');
    } else {
      const nextExtra = [bundle, ...extraGuestCourses];
      setExtraGuestCourses(nextExtra);
      extraGuestCoursesRef.current = nextExtra;
      setCourses((prev) => [bundle.course, ...prev]);
      setLessonsByCourse((prev) => ({
        ...prev,
        [bundle.course.id]: bundle.lessons,
      }));
      saveGuestState(nextExtra, progressMapRef.current);
      setActiveCourseId(bundle.course.id);
      setActiveLessonIndex(0);
      setActiveModuleIndex(0);
      setView('reader');
    }
  }

  function handleRecordQuizAttempt(attempt: {
    lesson: LessonData;
    module?: LessonModule | null;
    score: number;
    total: number;
    percentage: number;
    passed: boolean;
    completedAt: string;
  }) {
    if (!activeCourse) return;
    const scopeId = user?.uid || 'guest';
    const isMod = Boolean(attempt.module);
    const nextEvent: StudyAttemptEvent = {
      id: `${activeCourse.id}-${isMod ? attempt.module!.id : attempt.lesson.id}-${Date.now().toString(36)}${isMod ? ':mod' : ''}`,
      courseId: activeCourse.id,
      courseTitle: activeCourse.title,
      lessonId: isMod ? attempt.module!.id : attempt.lesson.id,
      lessonTitle: isMod ? attempt.module!.title : attempt.lesson.title,
      score: attempt.score,
      total: attempt.total,
      percentage: attempt.percentage,
      passed: attempt.passed,
      estimatedMinutes: isMod ? attempt.module!.estimatedMinutes : attempt.lesson.estimatedMinutes,
      timestamp: attempt.completedAt,
    };
    setAttemptHistory((prev) => {
      const next = [nextEvent, ...prev].slice(0, 200);
      saveAttemptHistory(scopeId, next);
      return next;
    });
  }

  function handleSelectModule(lessonId: string, moduleIndex: number) {
    const safeIdx = Math.max(0, Math.floor(moduleIndex));
    setActiveModuleIndex(safeIdx);
    if (!activeCourse) return;
    void persistCourseProgress(activeCourse.id, (prev) => ({
      ...prev,
      currentLessonId: lessonId,
      modulePositions: {
        ...(prev.modulePositions || {}),
        [lessonId]: safeIdx,
      },
    }));
  }

  async function handlePassModuleQuiz(result: LessonQuizResult, moveNext: boolean) {
    if (!activeCourse || !quizModule) return;
    const { lesson, module: mod, modIndex } = quizModule;
    const mods = lesson.modules || [];
    const nextModIdx = modIndex + 1;
    const hasNextMod = nextModIdx < mods.length;

    await persistCourseProgress(activeCourse.id, (prev) => {
      const existingDone = prev.completedModuleIds || [];
      const nextDone = existingDone.includes(mod.id)
        ? existingDone
        : [...existingDone, mod.id];
      const nextDrafts = { ...(prev.moduleQuizDrafts || {}) };
      delete nextDrafts[mod.id];
      const nextPositions = {
        ...(prev.modulePositions || {}),
        [lesson.id]: moveNext && hasNextMod ? nextModIdx : modIndex,
      };
      return {
        ...prev,
        completedModuleIds: nextDone,
        moduleQuizResults: {
          ...(prev.moduleQuizResults || {}),
          [mod.id]: result,
        },
        moduleQuizDrafts: nextDrafts,
        modulePositions: nextPositions,
        currentLessonId: lesson.id,
      };
    });

    if (moveNext) {
      setQuizModule(null);
      if (hasNextMod) {
        setActiveModuleIndex(nextModIdx);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleSaveModuleQuizDraft(attempt: SavedQuizAttempt) {
    if (!activeCourse || !attempt.moduleId) return;
    const modId = attempt.moduleId;
    void persistCourseProgress(activeCourse.id, (prev) => ({
      ...prev,
      moduleQuizDrafts: {
        ...(prev.moduleQuizDrafts || {}),
        [modId]: attempt,
      },
    }));
  }

  function handleClearModuleQuizDraft(draftKey: string) {
    if (!activeCourse) return;
    void persistCourseProgress(activeCourse.id, (prev) => {
      if (!prev.moduleQuizDrafts || !(draftKey in prev.moduleQuizDrafts)) return prev;
      const nextDrafts = { ...prev.moduleQuizDrafts };
      delete nextDrafts[draftKey];
      return {
        ...prev,
        moduleQuizDrafts: nextDrafts,
      };
    });
  }

  async function handlePassQuiz(result: LessonQuizResult, moveNext: boolean) {
    if (!activeCourse || !quizLesson) return;

    const nextIdx = activeLessonIndex + 1;
    const nextLessonId =
      moveNext && activeLessons[nextIdx] ? activeLessons[nextIdx].id : quizLesson.id;

    await persistCourseProgress(activeCourse.id, (prev) => {
      const nextCompleted = prev.completedLessonIds.includes(quizLesson.id)
        ? prev.completedLessonIds
        : [...prev.completedLessonIds, quizLesson.id];
      const nextDrafts = { ...(prev.quizDrafts || {}) };
      delete nextDrafts[quizLesson.id];
      return {
        ...prev,
        completedLessonIds: nextCompleted,
        quizResults: {
          ...prev.quizResults,
          [quizLesson.id]: result,
        },
        quizDrafts: nextDrafts,
        currentLessonId: nextLessonId,
      };
    });

    if (result.passed && result.percentage >= 70) {
      const scopeId = user?.uid || 'guest';
      setFocusLockState((prev) => {
        const next = applyDailyStudyUnlock(prev, {
          lessonTitle: quizLesson.title,
          scorePct: result.percentage,
          passed: true,
          completedAt: result.completedAt,
        });
        saveFocusLockState(scopeId, next);
        return next;
      });
      setClockTick(Date.now());
    }

    if (moveNext) {
      setQuizLesson(null);
      if (nextIdx < activeLessons.length) {
        setActiveLessonIndex(nextIdx);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }

  function handleSaveExerciseSubmission(
    lessonId: string,
    record: ExerciseSubmissionRecord
  ) {
    if (!activeCourse) return;
    void persistCourseProgress(activeCourse.id, (prev) => {
      const existingLessonSubs = prev.exerciseSubmissions?.[lessonId] || {};
      return {
        ...prev,
        currentLessonId: lessonId,
        exerciseSubmissions: {
          ...(prev.exerciseSubmissions || {}),
          [lessonId]: {
            ...existingLessonSubs,
            [record.exerciseId]: record,
          },
        },
      };
    });
  }

  function handleSaveExercisePosition(lessonId: string, index: number) {
    if (!activeCourse) return;
    void persistCourseProgress(activeCourse.id, (prev) => ({
      ...prev,
      currentLessonId: lessonId,
      exercisePositions: {
        ...(prev.exercisePositions || {}),
        [lessonId]: Math.max(0, Math.floor(index)),
      },
    }));
  }

  function handleSaveQuizDraft(attempt: SavedQuizAttempt) {
    if (!activeCourse) return;
    void persistCourseProgress(activeCourse.id, (prev) => ({
      ...prev,
      currentLessonId: attempt.lessonId,
      quizDrafts: {
        ...(prev.quizDrafts || {}),
        [attempt.lessonId]: attempt,
      },
    }));
  }

  function handleClearQuizDraft(lessonId: string) {
    if (!activeCourse) return;
    void persistCourseProgress(activeCourse.id, (prev) => {
      if (!prev.quizDrafts || !(lessonId in prev.quizDrafts)) return prev;
      const nextDrafts = { ...prev.quizDrafts };
      delete nextDrafts[lessonId];
      return {
        ...prev,
        quizDrafts: nextDrafts,
      };
    });
  }

  async function handleSyncNow() {
    if (!user) return;
    await flushCloudAppState(true);
    let failedCount = 0;
    for (const [cid, prog] of Object.entries(progressMapRef.current)) {
      try {
        await saveUserProgressToFirestore(user.uid, prog);
        clearProgressSyncPending(user.uid, cid);
      } catch (err) {
        failedCount += 1;
        markProgressSyncPending(user.uid, cid);
        console.error(`Sync failed for ${cid}:`, err);
      }
    }
    if (failedCount > 0) {
      setSyncState(navigator.onLine ? 'error' : 'offline');
      setSyncError('Some progress stayed on this device. Retry when online.');
      throw new Error('One or more course progress records failed to sync.');
    }
    setLastSyncedAt(new Date().toISOString());
    setSyncState('synced');
    setSyncError(null);
  }

  async function handleRefreshFromCloud() {
    if (!user) return;
    setSyncState('syncing');
    const [cloudCourses, cloudProgress, cloudAppState] = await Promise.all([
      fetchUserCoursesFromFirestore(user.uid),
      fetchUserProgressMap(user.uid),
      fetchUserAppState(user.uid),
    ]);
    const finalCourses = [...cloudCourses];
    // Merge with local cache & in-memory state so unsynced local progress is never wiped
    const localMerged = mergeProgressMaps(
      loadUserProgressCache(user.uid),
      progressMapRef.current
    );
    const mergedProgress = mergeProgressMaps(localMerged, cloudProgress);
    saveUserProgressCache(user.uid, mergedProgress);
    setCourses(finalCourses);
    progressMapRef.current = mergedProgress;
    setProgressMap(mergedProgress);
    if (activeCourseId && !finalCourses.some((c) => c.id === activeCourseId)) {
      setActiveCourseId(finalCourses[0]?.id || '');
      setActiveLessonIndex(0);
      setActiveModuleIndex(0);
      setQuizLesson(null);
      setQuizModule(null);
    } else if (activeCourseId && lessonsByCourse[activeCourseId]?.length) {
      const refreshedList = mergeBundledExercises(activeCourseId, lessonsByCourse[activeCourseId]);
      const prog = mergedProgress[activeCourseId];
      const resolvedIdx = resolveRestoredLessonIndex({
        savedLessonId: prog?.currentLessonId,
        lessons: refreshedList,
        completedLessonIds: prog?.completedLessonIds || [],
      });
      setActiveLessonIndex(resolvedIdx);
      const lesson = refreshedList[resolvedIdx];
      const savedMod = lesson ? (prog?.modulePositions?.[lesson.id] ?? 0) : 0;
      setActiveModuleIndex(
        lesson?.modules?.length ? Math.max(0, Math.min(savedMod, lesson.modules.length - 1)) : 0
      );
    }
    if (cloudAppState) {
      const mergedAttempts = mergeAttemptHistory(
        loadAttemptHistory(user.uid),
        cloudAppState.attemptHistory
      );
      saveAttemptHistory(user.uid, mergedAttempts);
      setAttemptHistory(mergedAttempts);
      const mergedFocus = mergeFocusLockStates(
        loadFocusLockState(user.uid),
        cloudAppState.focusLockState
      );
      saveFocusLockState(user.uid, mergedFocus);
      setFocusLockState(mergedFocus);
      saveDismissedDefaultIds(cloudAppState.dismissedDefaultCourseIds);
      setDismissedDefaultIds(cloudAppState.dismissedDefaultCourseIds);
      if (cloudAppState.lastSession) {
        lastSavedSessionRef.current = cloudAppState.lastSession;
        saveSavedStudySession(user.uid, cloudAppState.lastSession);
      }
      lastSyncedFingerprintRef.current = JSON.stringify({
        attemptHistory: mergedAttempts,
        focusLockState: mergedFocus,
        lastSession: cloudAppState.lastSession
          ? { ...cloudAppState.lastSession, updatedAt: '' }
          : null,
        dismissedDefaultIds: cloudAppState.dismissedDefaultCourseIds,
      });
    }
    setLastSyncedAt(new Date().toISOString());
    setSyncState('synced');
    setSyncError(null);
  }

  function handleExportBackup() {
    const customCourses = user
      ? courses
          .filter((c) => !DEFAULT_BUNDLE_IDS.has(c.id) && !Array.from(DEFAULT_BUNDLE_IDS).some((base) => c.id.startsWith(`${base}-`)))
          .map((c) => ({ course: c, lessons: lessonsByCourse[c.id] || [] }))
          .filter((b) => b.lessons.length > 0)
      : extraGuestCourses;

    const envelope = buildBackupEnvelope({
      accountEmail: user?.email || null,
      attemptHistory,
      focusLockState,
      lastSession: lastSavedSessionRef.current,
      dismissedDefaultCourseIds: dismissedDefaultIds,
      progressMap: progressMapRef.current,
      customCourses,
    });

    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `atomize-backup-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleImportBackup(
    rawText: string
  ): Promise<{ ok: boolean; message: string }> {
    const parsed = parseAndValidateBackupEnvelope(rawText);
    if (!parsed.ok) {
      return { ok: false, message: parsed.error };
    }
    const { data } = parsed.envelope;
    const scopeId = user?.uid || 'guest';

    const mergedAttempts = mergeAttemptHistory(attemptHistory, data.attemptHistory);
    saveAttemptHistory(scopeId, mergedAttempts);
    setAttemptHistory(mergedAttempts);

    const mergedFocus = mergeFocusLockStates(focusLockState, data.focusLockState);
    saveFocusLockState(scopeId, mergedFocus);
    setFocusLockState(mergedFocus);

    const mergedDismissed = Array.from(
      new Set([...dismissedDefaultIds, ...data.dismissedDefaultCourseIds])
    ).slice(0, 20);
    saveDismissedDefaultIds(mergedDismissed);
    setDismissedDefaultIds(mergedDismissed);

    const mergedProgress = mergeProgressMaps(progressMapRef.current, data.progressMap);
    progressMapRef.current = mergedProgress;
    setProgressMap(mergedProgress);

    let addedCourses = 0;
    const nextExtra = [...extraGuestCourses];
    for (const bundle of data.customCourses) {
      const exists = courses.some(
        (c) => c.id === bundle.course.id || c.title.toLowerCase() === bundle.course.title.toLowerCase()
      );
      if (exists) continue;
      addedCourses += 1;
      if (user) {
        const saved = await saveCourseBundleToFirestore(user.uid, bundle);
        setCourses((prev) => [saved, ...prev]);
        setLessonsByCourse((prev) => ({ ...prev, [saved.id]: bundle.lessons }));
      } else {
        nextExtra.unshift(bundle);
        setCourses((prev) => [bundle.course, ...prev]);
        setLessonsByCourse((prev) => ({ ...prev, [bundle.course.id]: bundle.lessons }));
      }
    }

    if (user) {
      saveUserProgressCache(user.uid, mergedProgress);
      for (const [cid, prog] of Object.entries(mergedProgress)) {
        try {
          await saveUserProgressToFirestore(user.uid, prog);
          clearProgressSyncPending(user.uid, cid);
        } catch (err) {
          markProgressSyncPending(user.uid, cid);
          console.error(`Import sync failed for ${cid}:`, err);
        }
      }
      latestAppStateRef.current = {
        attemptHistory: mergedAttempts,
        focusLockState: mergedFocus,
        lastSession: lastSavedSessionRef.current || data.lastSession,
        dismissedDefaultIds: mergedDismissed,
      };
      await flushCloudAppState(true);
    } else {
      setExtraGuestCourses(nextExtra);
      extraGuestCoursesRef.current = nextExtra;
      saveGuestState(nextExtra, mergedProgress);
    }

    return {
      ok: true,
      message: `Backup merged: ${mergedAttempts.length} quiz attempts, ${Object.keys(mergedProgress).length} course progress records${addedCourses > 0 ? `, and ${addedCourses} custom course(s)` : ''} restored.`,
    };
  }

  async function handleSignOutSafe() {
    if (user) {
      await flushCloudAppState(false).catch(() => {});
    }
    setAccountModalOpen(false);
    await signOutAccount();
  }

  async function handleCheckForUpdates() {
    setOtaChecking(true);
    setOtaFeedback(null);
    const result = await checkForOtaUpdate();
    setOtaCheckResult(result);
    setOtaChecking(false);
    if (result.status === 'up-to-date') {
      setOtaFeedback({ kind: 'ok', text: `You're up to date on v${result.currentVersion}.` });
    } else if (result.status === 'update-available') {
      setOtaBannerDismissed(false);
      setOtaFeedback({
        kind: 'ok',
        text: `Update v${result.manifest.version} is ready to install Over-The-Air.`,
      });
    } else if (result.status === 'native-update-required') {
      setOtaFeedback({
        kind: 'err',
        text: `v${result.manifest.version} requires installing a newer APK once.`,
      });
    } else {
      setOtaFeedback({ kind: 'err', text: result.message });
    }
  }

  async function handleInstallOtaUpdate(manifest: OtaManifest) {
    setOtaInstalling(true);
    setOtaFeedback(null);
    const res = await applyOtaUpdate(manifest);
    setOtaInstalling(false);
    setOtaFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
  }

  async function handleRollbackOta() {
    setOtaInstalling(true);
    setOtaFeedback(null);
    const res = await rollbackOtaToBuiltin();
    setOtaInstalling(false);
    setOtaFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
    if (res.ok) {
      const nextInfo = await getActiveBundleInfo();
      setOtaBundleInfo(nextInfo);
    }
  }

  const otaPanelNode = (
    <OtaUpdatePanel
      bundleInfo={otaBundleInfo}
      checkResult={otaCheckResult}
      checking={otaChecking}
      installing={otaInstalling}
      feedback={otaFeedback}
      onCheck={() => void handleCheckForUpdates()}
      onInstall={(manifest) => void handleInstallOtaUpdate(manifest)}
      onRollback={otaBundleInfo.source === 'ota' ? () => void handleRollbackOta() : undefined}
    />
  );

  const syncCardNode = (
    <CloudSyncCard
      isSignedIn={Boolean(user)}
      userEmail={user?.email}
      userName={user?.displayName}
      syncState={syncState}
      lastSyncedAt={lastSyncedAt}
      syncError={syncError}
      summary={{
        coursesCount: courses.length,
        lessonsMastered: metrics.lessonsPassed,
        quizAttemptsCount: metrics.totalQuizAttempts,
        focusStreakDays: focusLockStatus.unlockedStreakDays,
      }}
      onSignIn={handleSignIn}
      onSignOut={user ? () => void handleSignOutSafe() : undefined}
      onSyncNow={handleSyncNow}
      onExportBackup={handleExportBackup}
      onImportBackup={handleImportBackup}
      onRefreshFromCloud={handleRefreshFromCloud}
      otaSlot={otaPanelNode}
    />
  );

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#182230] flex flex-col pb-[calc(5rem+var(--safe-bottom))] md:pb-8">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#F7F8FA] border-b border-[#182230]/10 pt-[var(--safe-top)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setView('library')}
            className="text-lg font-bold tracking-tight text-[#182230] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Atomize
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#182230]/75">
            <button
              type="button"
              onClick={() => setView('library')}
              className={`py-1 hover:text-[#182230] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'library' ? 'text-[#182230] underline underline-offset-8 decoration-2 decoration-[#1D4ED8]' : ''
              }`}
            >
              Library
            </button>
            <button
              type="button"
              onClick={() => setView('portal')}
              className={`py-1 hover:text-[#182230] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'portal' ? 'text-[#182230] underline underline-offset-8 decoration-2 decoration-[#1D4ED8]' : ''
              }`}
            >
              Add Course
            </button>
            <button
              type="button"
              onClick={() => setView('focus')}
              className={`py-1 hover:text-[#182230] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'focus' ? 'text-[#182230] underline underline-offset-8 decoration-2 decoration-[#1D4ED8]' : ''
              }`}
            >
              Focus Lock
            </button>
            <button
              type="button"
              onClick={() => setView('analytics')}
              className={`py-1 hover:text-[#182230] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'analytics' ? 'text-[#182230] underline underline-offset-8 decoration-2 decoration-[#1D4ED8]' : ''
              }`}
            >
              Analytics
            </button>
            {activeCourse && (
              <button
                type="button"
                onClick={() => void handleSelectCourse(activeCourse.id)}
                className={`py-1 hover:text-[#182230] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'reader' ? 'text-[#182230] underline underline-offset-8 decoration-2 decoration-[#1D4ED8]' : ''
                }`}
              >
                Study Room
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Account & Sync Action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={`Account & Cloud Sync (${user.email || user.displayName || 'Learner'})`}
              >
                <Cloud
                  className={`w-3.5 h-3.5 ${syncState === 'synced' ? 'text-[#1D4ED8]' : 'text-[#182230]/60'}`}
                  aria-hidden="true"
                />
                <span className="max-w-[120px] truncate">
                  {user.displayName?.split(' ')[0] || 'Account'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {authError && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4">
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-white border border-[#182230]/15 text-xs text-[#182230] flex items-center justify-between gap-3"
          >
            <span>{authError}</span>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setAuthError(null)}
              className="p-1 text-[#182230]/60 hover:text-[#182230] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {otaCheckResult?.status === 'update-available' && !otaBannerDismissed && (
        <OtaUpdateBanner
          manifest={otaCheckResult.manifest}
          installing={otaInstalling}
          error={otaFeedback?.kind === 'err' ? otaFeedback.text : null}
          onInstall={() => void handleInstallOtaUpdate(otaCheckResult.manifest)}
          onDismiss={() => setOtaBannerDismissed(true)}
        />
      )}

      {/* Main Content Stage */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 md:py-10">
        {view === 'library' && (
          <CourseLibrary
            courses={courses}
            progressMap={progressMap}
            loading={loadingCourses}
            onSelectCourse={(id) => void handleSelectCourse(id)}
            onDeleteCourse={(id) => void handleDeleteCourse(id)}
            onOpenPortal={() => setView('portal')}
            heatmapSlot={
              <ContributionHeatmap
                summary={heatmapSummaryCompact}
                compact
                onOpenAnalytics={() => setView('analytics')}
              />
            }
          />
        )}

        {view === 'portal' && (
          <CoursePortal
            ownerId={user?.uid || 'guest'}
            isSignedIn={Boolean(user)}
            onRequireSignIn={handleSignIn}
            onCourseReady={handleCourseReady}
            onBack={() => setView('library')}
          />
        )}

        {view === 'focus' && (
          <FocusLockView
            state={focusLockState}
            status={focusLockStatus}
            nativeStatus={nativeFocusStatus}
            nextLessonTitle={nextRequiredLessonTitle}
            activeCourseTitle={nextRequiredCourseTitle}
            onUpdateState={updateFocusLockState}
            onAddCustomApp={(entry: BlockedAppEntry) =>
              updateFocusLockState((prev) => ({
                ...prev,
                apps: [entry, ...prev.apps],
              }))
            }
            onRemoveCustomApp={(appId: string) =>
              updateFocusLockState((prev) => ({
                ...prev,
                apps: prev.apps.filter((a) => a.id !== appId),
              }))
            }
            onResetDefaults={() => {
              updateFocusLockState((prev) => {
                const fresh = createDefaultFocusLockState();
                return {
                  ...fresh,
                  unlockedDateKey: prev.unlockedDateKey,
                  lastPassedAt: prev.lastPassedAt,
                  lastPassedLessonTitle: prev.lastPassedLessonTitle,
                  lastPassedScorePct: prev.lastPassedScorePct,
                  unlockedDayKeys: prev.unlockedDayKeys,
                  bypassEvents: prev.bypassEvents,
                };
              });
            }}
            onGoStudy={handleGoStudyCurrentLesson}
            onSimulateBounce={handleSimulateBounce}
            onOpenAccessibility={() => void openNativeAccessibilitySettings()}
            onOpenOverlay={() => void openNativeOverlaySettings()}
            onRequestBattery={() => void requestNativeBatteryExemption()}
            onRefreshNativeStatus={() => void refreshNativeFocus()}
            onTestNativeBounce={() =>
              void triggerNativeBouncePreview('Instagram', dailyStudyTarget)
            }
          />
        )}

        {view === 'analytics' && (
          <AnalyticsView
            metrics={metrics}
            hasAnyCourse={Boolean(activeCourse)}
            onSelectCourse={(id) => void handleSelectCourse(id)}
            onOpenLibrary={() => setView('library')}
            onResumeStudying={() => {
              if (activeCourse) {
                void handleSelectCourse(activeCourse.id);
              } else {
                setView('library');
              }
            }}
            heatmapSlot={<ContributionHeatmap summary={heatmapSummaryFull} />}
            syncSlot={syncCardNode}
          />
        )}

        {view === 'reader' && activeCourse && (
          <LessonReader
            scopeId={user?.uid || 'guest'}
            course={activeCourse}
            lessons={activeLessons}
            loadingLessons={loadingActiveLessons}
            activeLessonIndex={activeLessonIndex}
            activeModuleIndex={activeModuleIndex}
            progress={activeProgress}
            onSelectLesson={(idx) => {
              setActiveLessonIndex(idx);
              const chosen = activeLessons[idx];
              if (chosen) {
                const savedModPos = activeProgress.modulePositions?.[chosen.id] ?? 0;
                const clampedMod = chosen.modules?.length
                  ? Math.max(0, Math.min(savedModPos, chosen.modules.length - 1))
                  : 0;
                setActiveModuleIndex(clampedMod);
                void persistCourseProgress(activeCourse.id, (prev) => ({
                  ...prev,
                  currentLessonId: chosen.id,
                }));
              } else {
                setActiveModuleIndex(0);
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectModule={handleSelectModule}
            onStartQuiz={(lesson) => setQuizLesson(lesson)}
            onStartModuleQuiz={(lesson, mod, modIndex) =>
              setQuizModule({ lesson, module: mod, modIndex })
            }
            onSaveExercisePosition={handleSaveExercisePosition}
            onSaveExerciseSubmission={handleSaveExerciseSubmission}
            onBackToLibrary={() => setView('library')}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (total sticky <= 14% mobile height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#F7F8FA] border-t border-[#182230]/10 pb-[var(--safe-bottom)]"
      >
        <div className="h-14 grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => setView('library')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              view === 'library' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <BookOpen className="w-5 h-5" aria-hidden="true" />
            <span>Library</span>
          </button>

          <button
            type="button"
            onClick={() => setView('portal')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              view === 'portal' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <PlusSquare className="w-5 h-5" aria-hidden="true" />
            <span>Add</span>
          </button>

          <button
            type="button"
            onClick={() => setView('focus')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              view === 'focus' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <Shield className="w-5 h-5" aria-hidden="true" />
            <span>Focus</span>
          </button>

          <button
            type="button"
            onClick={() => setView('analytics')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              view === 'analytics' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <BarChart3 className="w-5 h-5" aria-hidden="true" />
            <span>Metrics</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (activeCourse) {
                void handleSelectCourse(activeCourse.id);
              } else {
                setView('portal');
              }
            }}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              view === 'reader' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <UserIcon className="w-5 h-5" aria-hidden="true" />
            <span>Study</span>
          </button>
        </div>
      </nav>

      {/* Full-Screen Uncloseable Bounce Mask Modal */}
      {bouncePreview && (
        <BounceScreenModal
          appLabel={bouncePreview.appLabel}
          source={bouncePreview.source}
          motivationMessage={bouncePreview.message}
          nextLessonTitle={nextRequiredLessonTitle}
          courseTitle={nextRequiredCourseTitle}
          resetCountdownLabel={focusLockStatus.resetCountdownLabel}
          isUnlockedToday={focusLockStatus.isUnlockedToday}
          isPreview={bouncePreview.isPreview}
          onGoStudy={handleGoStudyCurrentLesson}
          onDismiss={bouncePreview.isPreview ? () => setBouncePreview(null) : undefined}
        />
      )}

      {/* Randomized Module Mastery Quiz Modal (5–10 Qs, separate from exercises & topic quiz) */}
      {quizModule && activeCourse && (
        <TopicQuizModal
          scopeId={user?.uid || 'guest'}
          courseId={activeCourse.id}
          lesson={quizModule.lesson}
          module={quizModule.module}
          savedAttempt={activeProgress.moduleQuizDrafts?.[quizModule.module.id] ?? null}
          hasNextLesson={activeLessonIndex + 1 < activeLessons.length}
          hasNextModule={quizModule.modIndex + 1 < (quizModule.lesson.modules?.length || 0)}
          onSaveAttempt={handleSaveModuleQuizDraft}
          onClearAttempt={handleClearModuleQuizDraft}
          onRecordAttempt={handleRecordQuizAttempt}
          onPassAndContinue={(result, moveNext) =>
            void handlePassModuleQuiz(result, moveNext)
          }
          onClose={() => setQuizModule(null)}
        />
      )}

      {/* Randomized Topic Mastery Quiz Modal */}
      {quizLesson && activeCourse && (
        <TopicQuizModal
          scopeId={user?.uid || 'guest'}
          courseId={activeCourse.id}
          lesson={quizLesson}
          savedAttempt={activeProgress.quizDrafts?.[quizLesson.id] ?? null}
          hasNextLesson={activeLessonIndex + 1 < activeLessons.length}
          isLastInCourse={activeLessonIndex === activeLessons.length - 1}
          isLastInChapter={(() => {
            const next = activeLessons[activeLessonIndex + 1];
            return !next || next.chapterTitle !== quizLesson.chapterTitle;
          })()}
          onSaveAttempt={handleSaveQuizDraft}
          onClearAttempt={handleClearQuizDraft}
          onRecordAttempt={handleRecordQuizAttempt}
          onPassAndContinue={(result, moveNext) => void handlePassQuiz(result, moveNext)}
          onClose={() => setQuizLesson(null)}
        />
      )}

      {/* Movable Floating Lesson-Grounded AI Tutor Avatar */}
      {!bouncePreview && !quizLesson && !quizModule && (
        <FloatingTutorAvatar
          course={activeCourse || null}
          lessons={activeLessons}
          activeLessonIndex={activeLessonIndex}
          activeModuleIndex={activeModuleIndex}
        />
      )}

      {authModalOpen && <AuthModal onClose={() => setAuthModalOpen(false)} />}

      {accountModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Account and Cloud Sync"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
          onClick={() => setAccountModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-[#F7F8FA] border border-[#182230]/12 rounded-2xl p-4 sm:p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <p className="text-sm font-bold text-[#182230]">Account & Reinstall Backup</p>
              <button
                type="button"
                aria-label="Close account dialog"
                onClick={() => setAccountModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#182230]/60 hover:text-[#182230] hover:bg-[#182230]/8 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {syncCardNode}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudyApp />
    </ErrorBoundary>
  );
}
