/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BarChart3, BookOpen, LogIn, LogOut, PlusSquare, Shield, User as UserIcon, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import defaultCourseRaw from './data/chemistry2e.json';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthModal } from './components/AuthModal';
import { BounceScreenModal } from './components/BounceScreenModal';
import { CourseLibrary } from './components/CourseLibrary';
import { CoursePortal } from './components/CoursePortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FocusLockView } from './components/FocusLockView';
import { LessonReader } from './components/LessonReader';
import { TopicQuizModal } from './components/TopicQuizModal';
import {
  deleteCourseFromFirestore,
  ensureDefaultCourseInFirestore,
  fetchCourseLessonsFromFirestore,
  fetchUserCoursesFromFirestore,
  fetchUserProgressMap,
  saveCourseBundleToFirestore,
  saveUserProgressToFirestore,
  syncUserProfile,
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
  applyDailyStudyUnlock,
  type BlockedAppEntry,
  computeFocusLockStatus,
  createDefaultFocusLockState,
  type FocusLockNativeStatus,
  type FocusLockState,
  pickNextBounceMessage,
} from './utils/focusLock';
import {
  computeLearningMetrics,
  INACTIVITY_TIMEOUT_DAYS,
  isSessionExpired,
  type StudyAttemptEvent,
} from './utils/studyLogic';
import type {
  CourseProgress,
  CourseRecord,
  FullCourseBundle,
  LessonData,
  LessonQuizResult,
} from './types/course';

const DEFAULT_BUNDLE = defaultCourseRaw as FullCourseBundle;
const GUEST_STORAGE_KEY = 'atomize_guest_state_v1';
const SAMPLE_DISMISSED_KEY = 'atomize_sample_dismissed_v1';
const ATTEMPT_HISTORY_KEY_PREFIX = 'atomize_study_events_v1_';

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
  const [courses, setCourses] = useState<CourseRecord[]>([DEFAULT_BUNDLE.course]);
  const [lessonsByCourse, setLessonsByCourse] = useState<Record<string, LessonData[]>>({
    [DEFAULT_BUNDLE.course.id]: DEFAULT_BUNDLE.lessons,
  });
  const [progressMap, setProgressMap] = useState<Record<string, CourseProgress>>({});
  const [extraGuestCourses, setExtraGuestCourses] = useState<FullCourseBundle[]>([]);
  const [attemptHistory, setAttemptHistory] = useState<StudyAttemptEvent[]>(() =>
    loadAttemptHistory('guest')
  );

  const [activeCourseId, setActiveCourseId] = useState<string>(DEFAULT_BUNDLE.course.id);
  const [loadingActiveLessons, setLoadingActiveLessons] = useState(false);
  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [quizLesson, setQuizLesson] = useState<LessonData | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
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
  } | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const lastActivityWriteRef = useRef<number>(0);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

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

      if (nextUser) {
        setLoadingCourses(true);
        try {
          await syncUserProfile(nextUser);
          const [cloudCourses, cloudProgress] = await Promise.all([
            fetchUserCoursesFromFirestore(nextUser.uid),
            fetchUserProgressMap(nextUser.uid),
          ]);

          let finalCourses = cloudCourses;
          const sampleDismissed = localStorage.getItem(SAMPLE_DISMISSED_KEY) === '1';
          if (cloudCourses.length === 0 && !sampleDismissed) {
            const defaultRec = await ensureDefaultCourseInFirestore(nextUser.uid, DEFAULT_BUNDLE);
            finalCourses = [defaultRec];
            setLessonsByCourse((prev) => ({
              ...prev,
              [defaultRec.id]: DEFAULT_BUNDLE.lessons,
            }));
          }

          setCourses(finalCourses);
          setProgressMap(cloudProgress);
          setActiveCourseId((cur) =>
            finalCourses.some((c) => c.id === cur) ? cur : (finalCourses[0]?.id || '')
          );
        } finally {
          setLoadingCourses(false);
        }
      } else {
        const guest = loadGuestState();
        const sampleDismissed = localStorage.getItem(SAMPLE_DISMISSED_KEY) === '1';
        const allBundles = sampleDismissed
          ? guest.extraCourses
          : [DEFAULT_BUNDLE, ...guest.extraCourses];
        setCourses(allBundles.map((b) => b.course));
        const map: Record<string, LessonData[]> = {};
        for (const b of allBundles) {
          map[b.course.id] = b.lessons;
        }
        setExtraGuestCourses(guest.extraCourses);
        setLessonsByCourse(map);
        setProgressMap(guest.progressMap);
        setActiveCourseId((cur) =>
          allBundles.some((b) => b.course.id === cur) ? cur : (allBundles[0]?.course.id || '')
        );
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
      setBouncePreview({ appLabel: cleanLabel, source, message: picked.message });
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

  const nextRequiredLessonTitle = useMemo(() => {
    if (activeLessons.length === 0) return activeCourse?.title || 'Your first lesson';
    const nextUncompleted = activeLessons.find(
      (l) => !activeProgress.completedLessonIds.includes(l.id)
    );
    return nextUncompleted?.title || activeLessons[0].title;
  }, [activeLessons, activeProgress.completedLessonIds, activeCourse]);

  const focusLockStatus = useMemo(
    () => computeFocusLockStatus(focusLockState, new Date(clockTick)),
    [focusLockState, clockTick]
  );

  const refreshNativeFocus = useCallback(async () => {
    const status = await fetchNativeFocusStatus();
    setNativeFocusStatus(status);
    if (status.isNativeAndroid) {
      const nativeLogs = await fetchNativeBypassLogs();
      if (nativeLogs.length > 0) {
        const scopeId = user?.uid || 'guest';
        setFocusLockState((prev) => {
          const seen = new Set(prev.bypassEvents.map((e) => e.id));
          const merged = [...nativeLogs.filter((e) => !seen.has(e.id)), ...prev.bypassEvents].slice(0, 100);
          if (merged.length === prev.bypassEvents.length) return prev;
          const next = { ...prev, bypassEvents: merged };
          saveFocusLockState(scopeId, next);
          return next;
        });
      }
      if (status.pendingBounceApp && activeCourse) {
        await clearNativePendingBounce();
        setView('reader');
      }
    }
  }, [user?.uid, activeCourse]);

  // Keep native Android blocker synced whenever state or next lesson changes
  useEffect(() => {
    if (!authReady) return;
    void syncFocusLockToNative(focusLockState, nextRequiredLessonTitle);
  }, [authReady, focusLockState, nextRequiredLessonTitle]);

  useEffect(() => {
    if (!authReady) return;
    void refreshNativeFocus();
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void refreshNativeFocus();
      }
    };
    document.addEventListener('visibilitychange', onResume);
    return () => document.removeEventListener('visibilitychange', onResume);
  }, [authReady, refreshNativeFocus]);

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
    setBouncePreview({ appLabel, source, message: picked.message });
  }

  function handleGoStudyCurrentLesson() {
    setBouncePreview(null);
    if (activeCourse) {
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
        lessons = await fetchCourseLessonsFromFirestore(courseId, user.uid);
        setLessonsByCourse((prev) => ({ ...prev, [courseId]: lessons }));
      } finally {
        setLoadingActiveLessons(false);
      }
    }

    const prog = progressMap[courseId];
    const targetList = lessons || [];
    if (prog && targetList.length > 0) {
      const firstUncompleted = targetList.findIndex(
        (l) => !prog.completedLessonIds.includes(l.id)
      );
      setActiveLessonIndex(firstUncompleted >= 0 ? firstUncompleted : 0);
    } else {
      setActiveLessonIndex(0);
    }
  }

  async function handleSignIn() {
    setAuthError(null);
    setAuthModalOpen(true);
  }

  async function handleDeleteCourse(courseId: string) {
    if (courseId.startsWith('openstax-chemistry-2e')) {
      try {
        localStorage.setItem(SAMPLE_DISMISSED_KEY, '1');
      } catch {
        // ignore storage errors
      }
    }

    const remaining = courses.filter((c) => c.id !== courseId);
    setCourses(remaining);
    setLessonsByCourse((prev) => {
      const next = { ...prev };
      delete next[courseId];
      return next;
    });
    setProgressMap((prev) => {
      const next = { ...prev };
      delete next[courseId];
      return next;
    });
    if (activeCourseId === courseId) {
      setActiveCourseId(remaining[0]?.id || '');
      if (view === 'reader') setView('library');
    }

    if (user) {
      await deleteCourseFromFirestore(user.uid, courseId);
    } else {
      const nextExtra = extraGuestCourses.filter((b) => b.course.id !== courseId);
      setExtraGuestCourses(nextExtra);
      const nextProgress = { ...progressMap };
      delete nextProgress[courseId];
      saveGuestState(nextExtra, nextProgress);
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
      setView('reader');
    } else {
      const nextExtra = [bundle, ...extraGuestCourses];
      setExtraGuestCourses(nextExtra);
      setCourses((prev) => [bundle.course, ...prev]);
      setLessonsByCourse((prev) => ({
        ...prev,
        [bundle.course.id]: bundle.lessons,
      }));
      saveGuestState(nextExtra, progressMap);
      setActiveCourseId(bundle.course.id);
      setActiveLessonIndex(0);
      setView('reader');
    }
  }

  function handleRecordQuizAttempt(attempt: {
    lesson: LessonData;
    score: number;
    total: number;
    percentage: number;
    passed: boolean;
    completedAt: string;
  }) {
    if (!activeCourse) return;
    const scopeId = user?.uid || 'guest';
    const nextEvent: StudyAttemptEvent = {
      id: `${activeCourse.id}-${attempt.lesson.id}-${Date.now().toString(36)}`,
      courseId: activeCourse.id,
      courseTitle: activeCourse.title,
      lessonId: attempt.lesson.id,
      lessonTitle: attempt.lesson.title,
      score: attempt.score,
      total: attempt.total,
      percentage: attempt.percentage,
      passed: attempt.passed,
      estimatedMinutes: attempt.lesson.estimatedMinutes,
      timestamp: attempt.completedAt,
    };
    setAttemptHistory((prev) => {
      const next = [nextEvent, ...prev].slice(0, 200);
      saveAttemptHistory(scopeId, next);
      return next;
    });
  }

  async function handlePassQuiz(result: LessonQuizResult, moveNext: boolean) {
    if (!activeCourse || !quizLesson) return;

    const existingCompleted = activeProgress.completedLessonIds;
    const nextCompleted = existingCompleted.includes(quizLesson.id)
      ? existingCompleted
      : [...existingCompleted, quizLesson.id];

    const nextIdx = activeLessonIndex + 1;
    const nextLessonId =
      moveNext && activeLessons[nextIdx] ? activeLessons[nextIdx].id : quizLesson.id;

    const updatedProgress: CourseProgress = {
      courseId: activeCourse.id,
      completedLessonIds: nextCompleted,
      quizResults: {
        ...activeProgress.quizResults,
        [quizLesson.id]: result,
      },
      currentLessonId: nextLessonId,
      updatedAt: new Date().toISOString(),
    };

    const nextMap = {
      ...progressMap,
      [activeCourse.id]: updatedProgress,
    };
    setProgressMap(nextMap);

    if (user) {
      await saveUserProgressToFirestore(user.uid, updatedProgress);
    } else {
      saveGuestState(extraGuestCourses, nextMap);
    }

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
        void syncFocusLockToNative(next, nextRequiredLessonTitle);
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

          {/* Zone 3: Single Primary Account Action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void signOutAccount()}
                className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={`Signed in as ${user.email || user.displayName || 'Learner'}`}
              >
                <UserIcon className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                <span className="max-w-[120px] truncate">
                  {user.displayName?.split(' ')[0] || 'Account'}
                </span>
                <LogOut className="w-3.5 h-3.5 text-[#182230]/60" aria-hidden="true" />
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
            activeCourseTitle={activeCourse?.title}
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
              void triggerNativeBouncePreview('Instagram', nextRequiredLessonTitle)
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
          />
        )}

        {view === 'reader' && activeCourse && (
          <LessonReader
            course={activeCourse}
            lessons={activeLessons}
            loadingLessons={loadingActiveLessons}
            activeLessonIndex={activeLessonIndex}
            progress={activeProgress}
            onSelectLesson={(idx) => {
              setActiveLessonIndex(idx);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onStartQuiz={(lesson) => setQuizLesson(lesson)}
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

      {/* Full-Screen Bounce Page Modal */}
      {bouncePreview && (
        <BounceScreenModal
          appLabel={bouncePreview.appLabel}
          source={bouncePreview.source}
          motivationMessage={bouncePreview.message}
          nextLessonTitle={nextRequiredLessonTitle}
          courseTitle={activeCourse?.title}
          resetCountdownLabel={focusLockStatus.resetCountdownLabel}
          isUnlockedToday={focusLockStatus.isUnlockedToday}
          onGoStudy={handleGoStudyCurrentLesson}
          onOpenFocusSettings={() => {
            setBouncePreview(null);
            setView('focus');
          }}
          onDismiss={() => setBouncePreview(null)}
        />
      )}

      {/* Randomized Topic Mastery Quiz Modal */}
      {quizLesson && (
        <TopicQuizModal
          lesson={quizLesson}
          hasNextLesson={activeLessonIndex + 1 < activeLessons.length}
          onRecordAttempt={handleRecordQuizAttempt}
          onPassAndContinue={(result, moveNext) => void handlePassQuiz(result, moveNext)}
          onClose={() => setQuizLesson(null)}
        />
      )}

      {authModalOpen && <AuthModal onClose={() => setAuthModalOpen(false)} />}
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
