import type {
  ActiveQuizQuestion,
  ExerciseSubmissionRecord,
  PracticeExercise,
  SavedQuizAttempt,
} from '../types/course';

export type PersistedAppView = 'library' | 'portal' | 'focus' | 'analytics' | 'reader';

export interface SavedStudySession {
  view: PersistedAppView;
  courseId: string;
  lessonId: string;
  lessonIndex: number;
  activeQuizLessonId: string | null;
  updatedAt: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const SESSION_KEY_PREFIX = 'atomize_last_session_v1_';
const QUIZ_ATTEMPT_KEY_PREFIX = 'atomize_quiz_attempt_v1_';
const EXERCISE_POS_KEY_PREFIX = 'atomize_exercise_pos_v1_';
const EXERCISE_DRAFT_KEY_PREFIX = 'atomize_exercise_draft_v1_';
const VALID_VIEWS = new Set<PersistedAppView>(['library', 'portal', 'focus', 'analytics', 'reader']);

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore environments without localStorage
  }
  return null;
}

function sessionKey(scopeId: string): string {
  return `${SESSION_KEY_PREFIX}${scopeId}`;
}

function quizAttemptKey(scopeId: string, courseId: string, lessonId: string): string {
  return `${QUIZ_ATTEMPT_KEY_PREFIX}${scopeId}_${courseId}_${lessonId}`;
}

function exercisePosKey(scopeId: string, courseId: string, lessonId: string): string {
  return `${EXERCISE_POS_KEY_PREFIX}${scopeId}_${courseId}_${lessonId}`;
}

function exerciseDraftKey(
  scopeId: string,
  courseId: string,
  lessonId: string,
  exerciseId: string
): string {
  return `${EXERCISE_DRAFT_KEY_PREFIX}${scopeId}_${courseId}_${lessonId}_${exerciseId}`;
}

function isValidQuizQuestion(value: unknown): value is ActiveQuizQuestion {
  if (!value || typeof value !== 'object') return false;
  const q = value as Partial<ActiveQuizQuestion>;
  return (
    typeof q.id === 'string' &&
    q.id.length > 0 &&
    typeof q.question === 'string' &&
    q.question.length > 0 &&
    Array.isArray(q.options) &&
    q.options.length >= 2 &&
    q.options.every((opt) => typeof opt === 'string') &&
    typeof q.correctIndex === 'number' &&
    Number.isInteger(q.correctIndex) &&
    q.correctIndex >= 0 &&
    q.correctIndex < q.options.length &&
    typeof q.explanation === 'string'
  );
}

export function sanitizeSavedQuizAttempt(raw: unknown): SavedQuizAttempt | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<SavedQuizAttempt>;
  if (typeof candidate.lessonId !== 'string' || !candidate.lessonId) return null;
  if (!Array.isArray(candidate.questions) || candidate.questions.length === 0) return null;

  const validQuestions = candidate.questions.filter(isValidQuizQuestion);
  if (validQuestions.length === 0) return null;

  const maxIdx = validQuestions.length - 1;
  const rawIdx =
    typeof candidate.currentIndex === 'number' && Number.isFinite(candidate.currentIndex)
      ? Math.floor(candidate.currentIndex)
      : 0;
  const currentIndex = Math.max(0, Math.min(rawIdx, maxIdx));

  const selectedAnswers: Record<number, number> = {};
  if (candidate.selectedAnswers && typeof candidate.selectedAnswers === 'object') {
    for (const [k, v] of Object.entries(candidate.selectedAnswers)) {
      const qIdx = Number(k);
      if (
        Number.isInteger(qIdx) &&
        qIdx >= 0 &&
        qIdx <= maxIdx &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= 0 &&
        v < validQuestions[qIdx].options.length
      ) {
        selectedAnswers[qIdx] = v;
      }
    }
  }

  return {
    lessonId: candidate.lessonId,
    ...(typeof candidate.moduleId === 'string' && candidate.moduleId
      ? { moduleId: candidate.moduleId }
      : {}),
    questions: validQuestions,
    currentIndex,
    selectedAnswers,
    updatedAt:
      typeof candidate.updatedAt === 'string' && candidate.updatedAt
        ? candidate.updatedAt
        : new Date().toISOString(),
  };
}

export function pickNewerQuizAttempt(
  localAttempt: SavedQuizAttempt | null,
  remoteAttempt: SavedQuizAttempt | null
): SavedQuizAttempt | null {
  const validLocal = sanitizeSavedQuizAttempt(localAttempt);
  const validRemote = sanitizeSavedQuizAttempt(remoteAttempt);
  if (!validLocal) return validRemote;
  if (!validRemote) return validLocal;

  const localTs = Date.parse(validLocal.updatedAt) || 0;
  const remoteTs = Date.parse(validRemote.updatedAt) || 0;
  return remoteTs > localTs ? validRemote : validLocal;
}

export function loadSavedStudySession(
  scopeId: string,
  storage: StorageLike | null = getDefaultStorage()
): SavedStudySession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(sessionKey(scopeId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedStudySession>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.view || !VALID_VIEWS.has(parsed.view)) return null;
    const lessonIndex =
      typeof parsed.lessonIndex === 'number' &&
      Number.isFinite(parsed.lessonIndex) &&
      parsed.lessonIndex >= 0
        ? Math.floor(parsed.lessonIndex)
        : 0;
    return {
      view: parsed.view,
      courseId: typeof parsed.courseId === 'string' ? parsed.courseId : '',
      lessonId: typeof parsed.lessonId === 'string' ? parsed.lessonId : '',
      lessonIndex,
      activeQuizLessonId:
        typeof parsed.activeQuizLessonId === 'string' && parsed.activeQuizLessonId
          ? parsed.activeQuizLessonId
          : null,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveSavedStudySession(
  scopeId: string,
  session: Omit<SavedStudySession, 'updatedAt'> & { updatedAt?: string },
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    const payload: SavedStudySession = {
      ...session,
      updatedAt: session.updatedAt || new Date().toISOString(),
    };
    storage.setItem(sessionKey(scopeId), JSON.stringify(payload));
  } catch {
    // ignore quota/private-mode errors
  }
}

export function clearSavedStudySession(
  scopeId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(sessionKey(scopeId));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedQuizAttempt(
  scopeId: string,
  courseId: string,
  lessonId: string,
  storage: StorageLike | null = getDefaultStorage()
): SavedQuizAttempt | null {
  if (!storage || !courseId || !lessonId) return null;
  try {
    const raw = storage.getItem(quizAttemptKey(scopeId, courseId, lessonId));
    if (!raw) return null;
    return sanitizeSavedQuizAttempt(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveSavedQuizAttempt(
  scopeId: string,
  courseId: string,
  attempt: SavedQuizAttempt,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId || !attempt.lessonId) return;
  const sanitized = sanitizeSavedQuizAttempt(attempt);
  if (!sanitized) return;
  try {
    storage.setItem(
      quizAttemptKey(scopeId, courseId, sanitized.lessonId),
      JSON.stringify(sanitized)
    );
  } catch {
    // ignore quota errors
  }
}

export function clearSavedQuizAttempt(
  scopeId: string,
  courseId: string,
  lessonId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId || !lessonId) return;
  try {
    storage.removeItem(quizAttemptKey(scopeId, courseId, lessonId));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedExercisePosition(
  scopeId: string,
  courseId: string,
  lessonId: string,
  storage: StorageLike | null = getDefaultStorage()
): number | null {
  if (!storage || !courseId || !lessonId) return null;
  try {
    const raw = storage.getItem(exercisePosKey(scopeId, courseId, lessonId));
    if (raw === null) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.floor(parsed);
  } catch {
    return null;
  }
}

export function saveSavedExercisePosition(
  scopeId: string,
  courseId: string,
  lessonId: string,
  index: number,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId || !lessonId) return;
  const safeIndex = Math.max(0, Math.floor(Number.isFinite(index) ? index : 0));
  try {
    storage.setItem(exercisePosKey(scopeId, courseId, lessonId), String(safeIndex));
  } catch {
    // ignore storage errors
  }
}

export function clearSavedExercisePosition(
  scopeId: string,
  courseId: string,
  lessonId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId || !lessonId) return;
  try {
    storage.removeItem(exercisePosKey(scopeId, courseId, lessonId));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedExerciseDraft(
  scopeId: string,
  courseId: string,
  lessonId: string,
  exerciseId: string,
  storage: StorageLike | null = getDefaultStorage()
): string {
  if (!storage || !courseId || !lessonId || !exerciseId) return '';
  try {
    return storage.getItem(exerciseDraftKey(scopeId, courseId, lessonId, exerciseId)) || '';
  } catch {
    return '';
  }
}

export function saveSavedExerciseDraft(
  scopeId: string,
  courseId: string,
  lessonId: string,
  exerciseId: string,
  draft: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId || !lessonId || !exerciseId) return;
  try {
    if (!draft) {
      storage.removeItem(exerciseDraftKey(scopeId, courseId, lessonId, exerciseId));
    } else {
      storage.setItem(exerciseDraftKey(scopeId, courseId, lessonId, exerciseId), draft.slice(0, 6000));
    }
  } catch {
    // ignore quota errors
  }
}

export function clearSavedExerciseDraft(
  scopeId: string,
  courseId: string,
  lessonId: string,
  exerciseId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId || !lessonId || !exerciseId) return;
  try {
    storage.removeItem(exerciseDraftKey(scopeId, courseId, lessonId, exerciseId));
  } catch {
    // ignore storage errors
  }
}

/**
 * Resolves which Practice Workbook question index to display on mount/reopen.
 * Prioritizes the explicitly saved current index (clamped to the furthest reachable question)
 * so advancing from a submitted Q1 to Q2 reopens on Q2, not Q1.
 */
export function resolveRestoredExerciseIndex(
  savedIndex: number | null | undefined,
  exercises: PracticeExercise[],
  submissions: Record<string, ExerciseSubmissionRecord>
): number {
  if (exercises.length === 0) return 0;
  const firstPendingIdx = exercises.findIndex((ex) => !submissions[ex.id]);
  const maxReachableIdx = firstPendingIdx === -1 ? exercises.length - 1 : firstPendingIdx;

  if (typeof savedIndex === 'number' && Number.isFinite(savedIndex) && savedIndex >= 0) {
    return Math.min(Math.floor(savedIndex), maxReachableIdx);
  }

  return firstPendingIdx >= 0 ? firstPendingIdx : 0;
}

/**
 * Resolves which lesson index to display when reopening a course.
 * Respects savedLessonId first (if unlocked), then savedLessonIndex (if unlocked),
 * then falls back to the first uncompleted lesson.
 */
export function resolveRestoredLessonIndex(args: {
  savedLessonId?: string | null;
  savedLessonIndex?: number | null;
  lessons: Array<{ id: string }>;
  completedLessonIds: string[];
}): number {
  const { savedLessonId, savedLessonIndex, lessons, completedLessonIds } = args;
  if (lessons.length === 0) return 0;

  const isUnlocked = (idx: number) =>
    idx === 0 || (idx > 0 && idx < lessons.length && completedLessonIds.includes(lessons[idx - 1].id));

  if (savedLessonId) {
    const byId = lessons.findIndex((l) => l.id === savedLessonId);
    if (byId >= 0 && isUnlocked(byId)) return byId;
  }

  if (typeof savedLessonIndex === 'number' && Number.isFinite(savedLessonIndex)) {
    const clamped = Math.max(0, Math.min(Math.floor(savedLessonIndex), lessons.length - 1));
    if (isUnlocked(clamped)) return clamped;
  }

  const firstUncompleted = lessons.findIndex((l) => !completedLessonIds.includes(l.id));
  return firstUncompleted >= 0 ? firstUncompleted : 0;
}

export function clearCourseSessionArtifacts(
  scopeId: string,
  courseId: string,
  lessons: Array<{ id: string; exercises?: Array<{ id: string }> }>,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !courseId) return;
  const session = loadSavedStudySession(scopeId, storage);
  if (session?.courseId === courseId) {
    clearSavedStudySession(scopeId, storage);
  }
  for (const lesson of lessons) {
    clearSavedQuizAttempt(scopeId, courseId, lesson.id, storage);
    clearSavedExercisePosition(scopeId, courseId, lesson.id, storage);
    if (lesson.exercises) {
      for (const ex of lesson.exercises) {
        clearSavedExerciseDraft(scopeId, courseId, lesson.id, ex.id, storage);
      }
    }
  }
}
