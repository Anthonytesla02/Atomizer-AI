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
    const batch = writeBatch(db);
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

    batch.set(courseRef, coursePayload);

    for (const lesson of bundle.lessons) {
      const lessonId = sanitizeDocId(lesson.id, `lesson-${lesson.order + 1}`);
      const lessonRef = doc(db, 'courses', courseId, 'lessons', lessonId);
      const lessonPayload: Record<string, unknown> = {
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
        lessonPayload.sourceUrl = lesson.sourceUrl.slice(0, 500);
      }
      if (lesson.fullPageImageUrl) {
        lessonPayload.fullPageImageUrl = lesson.fullPageImageUrl.slice(0, 500);
      }
      if (lesson.exercises && lesson.exercises.length > 0) {
        lessonPayload.exercises = lesson.exercises.slice(0, 80);
      }
      batch.set(lessonRef, lessonPayload);
    }

    await batch.commit();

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
      query(collection(db, 'courses', cleanCourseId, 'lessons'), where('ownerId', '==', uid), limit(100))
    );
    const batch = writeBatch(db);
    for (const d of lessonsSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, 'courses', cleanCourseId));
    await batch.commit();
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
    const q = query(collection(db, 'courses', courseId, 'lessons'), where('ownerId', '==', uid), limit(100));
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
      map[courseId] = {
        courseId,
        completedLessonIds: (data.completedLessonIds as string[]) || [],
        quizResults: (data.quizResults as CourseProgress['quizResults']) || {},
        exerciseSubmissions:
          (data.exerciseSubmissions as CourseProgress['exerciseSubmissions']) || {},
        exercisePositions:
          (data.exercisePositions as CourseProgress['exercisePositions']) || {},
        quizDrafts:
          (data.quizDrafts as CourseProgress['quizDrafts']) || {},
        currentLessonId: String(data.currentLessonId || ''),
        updatedAt: new Date().toISOString(),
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
      quizResults: progress.quizResults,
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
