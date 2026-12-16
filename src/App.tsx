/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BookOpen, LogIn, LogOut, PlusSquare, User as UserIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import defaultCourseRaw from './data/chemistry2e.json';
import { AuthModal } from './components/AuthModal';
import { CourseLibrary } from './components/CourseLibrary';
import { CoursePortal } from './components/CoursePortal';
import { ErrorBoundary } from './components/ErrorBoundary';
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
import { auth, signOutAccount } from './lib/firebase';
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

type ActiveView = 'library' | 'portal' | 'reader';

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

  const [activeCourseId, setActiveCourseId] = useState<string>(DEFAULT_BUNDLE.course.id);
  const [loadingActiveLessons, setLoadingActiveLessons] = useState(false);
  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [quizLesson, setQuizLesson] = useState<LessonData | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => {});
    }
  }, []);

  // Auth readiness gate & Firestore hydration
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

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

  // Support ?autostart=1 to open the first lesson directly
  useEffect(() => {
    if (!authReady || loadingCourses) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && courses[0]) {
      setActiveCourseId(courses[0].id);
      setActiveLessonIndex(0);
      setView('reader');
    }
  }, [authReady, loadingCourses, courses]);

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
            className="p-3.5 rounded-xl bg-white border border-[#182230]/15 text-xs text-[#182230]"
          >
            {authError}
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
        <div className="h-14 grid grid-cols-3 items-center">
          <button
            type="button"
            onClick={() => setView('library')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              view === 'library' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <BookOpen className="w-5 h-5" aria-hidden="true" />
            <span>Library</span>
          </button>

          <button
            type="button"
            onClick={() => setView('portal')}
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              view === 'portal' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <PlusSquare className="w-5 h-5" aria-hidden="true" />
            <span>Add Course</span>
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
            className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              view === 'reader' ? 'text-[#1D4ED8]' : 'text-[#182230]/65'
            }`}
          >
            <UserIcon className="w-5 h-5" aria-hidden="true" />
            <span>Study</span>
          </button>
        </div>
      </nav>

      {/* Randomized Topic Mastery Quiz Modal */}
      {quizLesson && (
        <TopicQuizModal
          lesson={quizLesson}
          hasNextLesson={activeLessonIndex + 1 < activeLessons.length}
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
