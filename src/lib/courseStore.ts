import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  CourseProgress,
  CourseRecord,
  FullCourseBundle,
  LessonData,
} from '../types/course';
import {
  type CloudAppStatePayload,
  MAX_DISMISSED_DEFAULTS,
  sanitizeAttemptHistory,
} from '../utils/cloudSync';
import { mergeStoredFocusLockState } from '../utils/focusLock';
import type { SavedStudySession } from '../utils/sessionPersistence';
import { sanitizeDocId } from '../utils/studyLogic';

export async function syncUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Learner').slice(0, 120);
    const email = (user.email || '').slice(0, 254);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          uid: user.uid,
          email,
          displayName,
          createdAt: snap.data().createdAt,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function getUserDefaultCourseId(uid: string, baseId = 'openstax-chemistry-2e'): string {
  return sanitizeDocId(`${baseId}-${uid.slice(0, 12)}`, baseId);
}

export async function saveCourseBundleToFirestore(
  uid: string,
  bundle: FullCourseBundle,
  overrideCourseId?: string
): Promise<CourseRecord> {
  const courseId = sanitizeDocId(overrideCourseId || bundle.course.id, 'course');
  const path = `courses/${courseId}`;

  try {
    const courseRef = doc(db, 'courses', courseId);

    const coursePayload: Record<string, unknown> = {
      id: courseId,
      ownerId: uid,
      title: bundle.course.title.slice(0, 200),
      subtitle: bundle.course.subtitle.slice(0, 600),
      sourceType: bundle.course.sourceType,
      coverImage: bundle.course.coverImage.slice(0, 500),
      status: 'ready',
      totalPages: bundle.lessons.length,
      processedPages: bundle.lessons.length,
      chapters: bundle.course.chapters,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (bundle.course.sourceUrl) {
      coursePayload.sourceUrl = bundle.course.sourceUrl.slice(0, 500);
    }

    // Write course doc + lessons in safe chunks (Firestore max 500 ops/batch)
    const firstBatch = writeBatch(db);
    firstBatch.set(courseRef, coursePayload);

    const CHUNK = 80;
    const firstLessons = bundle.lessons.slice(0, CHUNK);
    for (const lesson of firstLessons) {
      const lessonId = sanitizeDocId(lesson.id, `lesson-${lesson.order + 1}`);
      const lessonRef = doc(db, 'courses', courseId, 'lessons', lessonId);
      firstBatch.set(lessonRef, buildLessonPayload(courseId, uid, lesson, lessonId));
    }
    await firstBatch.commit();

    for (let i = CHUNK; i < bundle.lessons.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const lesson of bundle.lessons.slice(i, i + CHUNK)) {
        const lessonId = sanitizeDocId(lesson.id, `lesson-${lesson.order + 1}`);
        const lessonRef = doc(db, 'courses', courseId, 'lessons', lessonId);
        batch.set(lessonRef, buildLessonPayload(courseId, uid, lesson, lessonId));
      }
      await batch.commit();
    }

    return {
      ...bundle.course,
      id: courseId,
      ownerId: uid,
      status: 'ready',
      totalPages: bundle.lessons.length,
      processedPages: bundle.lessons.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function buildLessonPayload(
  courseId: string,
  uid: string,
  lesson: LessonData,
  lessonId: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: lessonId,
    courseId,
    ownerId: uid,
    order: lesson.order,
    chapterTitle: lesson.chapterTitle.slice(0, 200),
    title: lesson.title.slice(0, 240),
    rawText: lesson.rawText.slice(0, 24000),
    estimatedMinutes: lesson.estimatedMinutes,
    learningObjectives: lesson.learningObjectives,
    chunks: lesson.chunks,
    quizPool: lesson.quizPool,
    createdAt: serverTimestamp(),
  };
  if (lesson.sourceUrl) {
    payload.sourceUrl = lesson.sourceUrl.slice(0, 500);
  }
  if (lesson.fullPageImageUrl) {
    payload.fullPageImageUrl = lesson.fullPageImageUrl.slice(0, 500);
  }
  if (lesson.exercises && lesson.exercises.length > 0) {
    payload.exercises = lesson.exercises.slice(0, 120);
  }
  return payload;
}

/**
 * Upgrades an existing default course in Firestore when a newer bundled edition
 * ships more lessons (e.g., expanding Chemistry 2e from 2 chapters to all 21),
 * creating only missing lesson documents and preserving all user progress.
 */
export async function upgradeDefaultCourseIfNeeded(
  uid: string,
  existingCourse: CourseRecord,
  defaultBundle: FullCourseBundle
): Promise<CourseRecord> {
  if (existingCourse.totalPages >= defaultBundle.lessons.length) {
    return existingCourse;
  }
  const courseId = existingCourse.id;
  const path = `courses/${courseId}`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'courses', courseId, 'lessons'), where('ownerId', '==', uid), limit(300))
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const missing = defaultBundle.lessons.filter(
      (l) => !existingIds.has(sanitizeDocId(l.id, `lesson-${l.order + 1}`))
    );

    const CHUNK = 80;
    for (let i = 0; i < missing.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const lesson of missing.slice(i, i + CHUNK)) {
        const lessonId = sanitizeDocId(lesson.id, `lesson-${lesson.order + 1}`);
        const lessonRef = doc(db, 'courses', courseId, 'lessons', lessonId);
        batch.set(lessonRef, buildLessonPayload(courseId, uid, lesson, lessonId));
      }
      await batch.commit();
    }

    await setDoc(
      doc(db, 'courses', courseId),
      {
        subtitle: defaultBundle.course.subtitle.slice(0, 600),
        totalPages: defaultBundle.lessons.length,
        processedPages: defaultBundle.lessons.length,
        chapters: defaultBundle.course.chapters,
        status: 'ready',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    return {
      ...existingCourse,
      subtitle: defaultBundle.course.subtitle,
      totalPages: defaultBundle.lessons.length,
      processedPages: defaultBundle.lessons.length,
      chapters: defaultBundle.course.chapters,
      status: 'ready',
    };
  } catch (err) {
    console.warn(`Could not auto-upgrade default course ${path}:`, err);
    return existingCourse;
  }
}

export async function ensureDefaultCourseInFirestore(
  uid: string,
  defaultBundle: FullCourseBundle
): Promise<CourseRecord> {
  const courseId = getUserDefaultCourseId(uid, defaultBundle.course.id);
  const path = `courses/${courseId}`;
  try {
    const snap = await getDoc(doc(db, 'courses', courseId));
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      return {
        id: String(data.id),
        ownerId: String(data.ownerId),
        title: String(data.title),
        subtitle: String(data.subtitle),
        sourceType: data.sourceType as CourseRecord['sourceType'],
        sourceUrl: data.sourceUrl ? String(data.sourceUrl) : undefined,
        coverImage: String(data.coverImage),
        status: data.status as CourseRecord['status'],
        totalPages: Number(data.totalPages),
        processedPages: Number(data.processedPages),
        chapters: (data.chapters as CourseRecord['chapters']) || [],
        createdAt: new Date().toISOString(),
      };
    }
    return await saveCourseBundleToFirestore(uid, defaultBundle, courseId);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function deleteCourseFromFirestore(uid: string, courseId: string): Promise<void> {
  const cleanCourseId = sanitizeDocId(courseId, 'course');
  const path = `courses/${cleanCourseId}`;
  try {
    const lessonsSnap = await getDocs(
      query(collection(db, 'courses', cleanCourseId, 'lessons'), where('ownerId', '==', uid), limit(300))
    );
    const docs = lessonsSnap.docs;
    const CHUNK = 200;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + CHUNK)) {
        batch.delete(d.ref);
      }
      if (i + CHUNK >= docs.length) {
        batch.delete(doc(db, 'courses', cleanCourseId));
      }
      await batch.commit();
    }
    if (docs.length === 0) {
      await deleteDoc(doc(db, 'courses', cleanCourseId));
    }
    await deleteDoc(doc(db, 'users', uid, 'progress', cleanCourseId)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchUserCoursesFromFirestore(uid: string): Promise<CourseRecord[]> {
  const path = 'courses';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        ownerId: String(data.ownerId),
        title: String(data.title),
        subtitle: String(data.subtitle),
        sourceType: data.sourceType as CourseRecord['sourceType'],
        sourceUrl: data.sourceUrl ? String(data.sourceUrl) : undefined,
        coverImage: String(data.coverImage),
        status: data.status as CourseRecord['status'],
        totalPages: Number(data.totalPages),
        processedPages: Number(data.processedPages),
        chapters: (data.chapters as CourseRecord['chapters']) || [],
        createdAt:
          typeof (data.createdAt as { toDate?: () => Date })?.toDate === 'function'
            ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
            : String(data.createdAt || new Date().toISOString()),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchCourseLessonsFromFirestore(
  courseId: string,
  uid: string
): Promise<LessonData[]> {
  const path = `courses/${courseId}/lessons`;
  try {
    const q = query(collection(db, 'courses', courseId, 'lessons'), where('ownerId', '==', uid), limit(300));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        order: Number(data.order),
        chapterTitle: String(data.chapterTitle),
        title: String(data.title),
        sourceUrl: data.sourceUrl ? String(data.sourceUrl) : undefined,
        fullPageImageUrl: data.fullPageImageUrl ? String(data.fullPageImageUrl) : undefined,
        rawText: String(data.rawText || ''),
        estimatedMinutes: Number(data.estimatedMinutes || 5),
        learningObjectives: (data.learningObjectives as string[]) || [],
        chunks: (data.chunks as LessonData['chunks']) || [],
        quizPool: (data.quizPool as LessonData['quizPool']) || [],
        ...(Array.isArray(data.exercises) ? { exercises: data.exercises as LessonData['exercises'] } : {}),
      };
    });
    return list.sort((a, b) => a.order - b.order);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchUserProgressMap(uid: string): Promise<Record<string, CourseProgress>> {
  const path = `users/${uid}/progress`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'progress'), limit(30)));
    const map: Record<string, CourseProgress> = {};
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const courseId = String(data.courseId || d.id);
      const rawUpdatedAt = data.updatedAt as { toDate?: () => Date } | string | undefined;
      const updatedAt =
        typeof (rawUpdatedAt as { toDate?: () => Date })?.toDate === 'function'
          ? (rawUpdatedAt as { toDate: () => Date }).toDate().toISOString()
          : typeof rawUpdatedAt === 'string'
            ? rawUpdatedAt
            : '';
      map[courseId] = {
        courseId,
        completedLessonIds: (data.completedLessonIds as string[]) || [],
        completedModuleIds: (data.completedModuleIds as string[]) || [],
        quizResults: (data.quizResults as CourseProgress['quizResults']) || {},
        moduleQuizResults: (data.moduleQuizResults as CourseProgress['moduleQuizResults']) || {},
        modulePositions: (data.modulePositions as CourseProgress['modulePositions']) || {},
        moduleQuizDrafts: (data.moduleQuizDrafts as CourseProgress['moduleQuizDrafts']) || {},
        exerciseSubmissions:
          (data.exerciseSubmissions as CourseProgress['exerciseSubmissions']) || {},
        exercisePositions:
          (data.exercisePositions as CourseProgress['exercisePositions']) || {},
        quizDrafts:
          (data.quizDrafts as CourseProgress['quizDrafts']) || {},
        currentLessonId: String(data.currentLessonId || ''),
        updatedAt,
      };
    }
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveUserProgressToFirestore(
  uid: string,
  progress: CourseProgress
): Promise<void> {
  const courseId = sanitizeDocId(progress.courseId, 'course');
  const path = `users/${uid}/progress/${courseId}`;
  try {
    const ref = doc(db, 'users', uid, 'progress', courseId);
    await setDoc(ref, {
      courseId,
      ownerId: uid,
      completedLessonIds: progress.completedLessonIds,
      ...(progress.completedModuleIds ? { completedModuleIds: progress.completedModuleIds.slice(0, 1200) } : {}),
      quizResults: progress.quizResults,
      ...(progress.moduleQuizResults ? { moduleQuizResults: progress.moduleQuizResults } : {}),
      ...(progress.modulePositions ? { modulePositions: progress.modulePositions } : {}),
      ...(progress.moduleQuizDrafts ? { moduleQuizDrafts: progress.moduleQuizDrafts } : {}),
      ...(progress.exerciseSubmissions ? { exerciseSubmissions: progress.exerciseSubmissions } : {}),
      ...(progress.exercisePositions ? { exercisePositions: progress.exercisePositions } : {}),
      ...(progress.quizDrafts ? { quizDrafts: progress.quizDrafts } : {}),
      currentLessonId: progress.currentLessonId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchUserAppState(uid: string): Promise<CloudAppStatePayload | null> {
  const path = `users/${uid}/settings/appState`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'appState'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const rawUpdatedAt = data.updatedAt as { toDate?: () => Date } | string | undefined;
    const updatedAt =
      typeof (rawUpdatedAt as { toDate?: () => Date })?.toDate === 'function'
        ? (rawUpdatedAt as { toDate: () => Date }).toDate().toISOString()
        : typeof rawUpdatedAt === 'string'
          ? rawUpdatedAt
          : undefined;
    return {
      schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : 1,
      attemptHistory: sanitizeAttemptHistory(data.attemptHistory),
      focusLockState: mergeStoredFocusLockState(data.focusLockState),
      lastSession:
        data.lastSession && typeof data.lastSession === 'object'
          ? (data.lastSession as SavedStudySession)
          : null,
      dismissedDefaultCourseIds: Array.isArray(data.dismissedDefaultCourseIds)
        ? data.dismissedDefaultCourseIds
            .filter((id): id is string => typeof id === 'string')
            .slice(0, MAX_DISMISSED_DEFAULTS)
        : [],
      updatedAt,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserAppState(
  uid: string,
  payload: CloudAppStatePayload
): Promise<void> {
  const path = `users/${uid}/settings/appState`;
  try {
    const safeAttempts = sanitizeAttemptHistory(payload.attemptHistory);
    const safeFocus = mergeStoredFocusLockState(payload.focusLockState);
    const safeDismissed = Array.from(new Set(payload.dismissedDefaultCourseIds || []))
      .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128)
      .slice(0, MAX_DISMISSED_DEFAULTS);

    const safeSession = payload.lastSession
      ? {
          view: payload.lastSession.view,
          courseId: String(payload.lastSession.courseId || '').slice(0, 128),
          lessonId: String(payload.lastSession.lessonId || '').slice(0, 128),
          lessonIndex: Math.max(0, Math.floor(Number(payload.lastSession.lessonIndex) || 0)),
          activeQuizLessonId: payload.lastSession.activeQuizLessonId
            ? String(payload.lastSession.activeQuizLessonId).slice(0, 128)
            : null,
          updatedAt: String(payload.lastSession.updatedAt || new Date().toISOString()),
        }
      : null;

    await setDoc(doc(db, 'users', uid, 'settings', 'appState'), {
      ownerId: uid,
      schemaVersion: 1,
      attemptHistory: safeAttempts,
      focusLockState: safeFocus,
      lastSession: safeSession,
      dismissedDefaultCourseIds: safeDismissed,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
