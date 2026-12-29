import type { CourseProgress, SavedQuizAttempt } from '../types/course';
import type { StorageLike } from './sessionPersistence';

export const PROGRESS_CACHE_KEY_PREFIX = 'atomize_progress_cache_v1_';
export const PENDING_SYNC_KEY_PREFIX = 'atomize_pending_progress_v1_';
const MAX_CACHED_DRAFTS_PER_COURSE = 4;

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

/**
 * Recursively strips `undefined` values from objects and arrays so Firestore
 * SDK writes never throw "Unsupported field value: undefined".
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function pruneDraftMap(
  drafts: Record<string, SavedQuizAttempt> | undefined,
  passedResults: Record<string, { passed?: boolean }> | undefined,
  limit = MAX_CACHED_DRAFTS_PER_COURSE
): Record<string, SavedQuizAttempt> {
  if (!drafts) return {};
  const entries = Object.entries(drafts)
    .filter(([key, draft]) => {
      if (!draft || typeof draft !== 'object') return false;
      if (passedResults?.[key]?.passed) return false;
      return true;
    })
    .sort((a, b) => (Date.parse(b[1].updatedAt || '') || 0) - (Date.parse(a[1].updatedAt || '') || 0))
    .slice(0, limit);

  const out: Record<string, SavedQuizAttempt> = {};
  for (const [k, v] of entries) {
    out[k] = stripUndefinedDeep(v);
  }
  return out;
}

/**
 * Produces a Firestore-safe, bounded CourseProgress payload that preserves all
 * completed lessons/modules, quiz grades, positions, and exercise answers while
 * pruning stale drafts for already-passed items so documents never approach 1 MB.
 */
export function sanitizeCourseProgressForCloud(progress: CourseProgress): CourseProgress {
  const safeQuizResults = stripUndefinedDeep(progress.quizResults || {});
  const safeModuleQuizResults = stripUndefinedDeep(progress.moduleQuizResults || {});
  const safeQuizDrafts = pruneDraftMap(progress.quizDrafts, safeQuizResults);
  const safeModuleQuizDrafts = pruneDraftMap(progress.moduleQuizDrafts, safeModuleQuizResults);

  const safeCompletedLessons = Array.from(
    new Set((progress.completedLessonIds || []).filter((id): id is string => typeof id === 'string' && id.length > 0))
  ).slice(0, 400);

  const safeCompletedModules = Array.from(
    new Set((progress.completedModuleIds || []).filter((id): id is string => typeof id === 'string' && id.length > 0))
  ).slice(0, 1200);

  return stripUndefinedDeep({
    courseId: String(progress.courseId || '').slice(0, 128),
    completedLessonIds: safeCompletedLessons,
    completedModuleIds: safeCompletedModules,
    quizResults: safeQuizResults,
    moduleQuizResults: safeModuleQuizResults,
    modulePositions: progress.modulePositions || {},
    moduleQuizDrafts: safeModuleQuizDrafts,
    exerciseSubmissions: progress.exerciseSubmissions || {},
    exercisePositions: progress.exercisePositions || {},
    quizDrafts: safeQuizDrafts,
    currentLessonId: String(progress.currentLessonId || '').slice(0, 128),
    updatedAt:
      typeof progress.updatedAt === 'string' && progress.updatedAt
        ? progress.updatedAt
        : new Date().toISOString(),
  });
}

function compactMapForLocalStorage(
  map: Record<string, CourseProgress>
): Record<string, CourseProgress> {
  const out: Record<string, CourseProgress> = {};
  for (const [cid, prog] of Object.entries(map)) {
    if (!prog || typeof prog !== 'object') continue;
    out[cid] = sanitizeCourseProgressForCloud(prog);
  }
  return out;
}

/**
 * Loads the durable per-user localStorage progress cache. Used on every launch
 * (including offline/reopen/cloud-error fallbacks) so progress & streaks never vanish.
 */
export function loadUserProgressCache(
  scopeId: string,
  storage: StorageLike | null = getDefaultStorage()
): Record<string, CourseProgress> {
  if (!storage || !scopeId) return {};
  try {
    const raw = storage.getItem(`${PROGRESS_CACHE_KEY_PREFIX}${scopeId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CourseProgress>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, CourseProgress> = {};
    for (const [cid, prog] of Object.entries(parsed)) {
      if (prog && typeof prog === 'object' && Array.isArray(prog.completedLessonIds)) {
        out[cid] = {
          ...prog,
          courseId: String(prog.courseId || cid),
          completedLessonIds: prog.completedLessonIds.filter((id): id is string => typeof id === 'string'),
          completedModuleIds: Array.isArray(prog.completedModuleIds)
            ? prog.completedModuleIds.filter((id): id is string => typeof id === 'string')
            : [],
          quizResults: prog.quizResults && typeof prog.quizResults === 'object' ? prog.quizResults : {},
          moduleQuizResults:
            prog.moduleQuizResults && typeof prog.moduleQuizResults === 'object'
              ? prog.moduleQuizResults
              : {},
          modulePositions:
            prog.modulePositions && typeof prog.modulePositions === 'object' ? prog.modulePositions : {},
          moduleQuizDrafts:
            prog.moduleQuizDrafts && typeof prog.moduleQuizDrafts === 'object'
              ? prog.moduleQuizDrafts
              : {},
          exerciseSubmissions:
            prog.exerciseSubmissions && typeof prog.exerciseSubmissions === 'object'
              ? prog.exerciseSubmissions
              : {},
          exercisePositions:
            prog.exercisePositions && typeof prog.exercisePositions === 'object'
              ? prog.exercisePositions
              : {},
          quizDrafts: prog.quizDrafts && typeof prog.quizDrafts === 'object' ? prog.quizDrafts : {},
          currentLessonId: typeof prog.currentLessonId === 'string' ? prog.currentLessonId : '',
          updatedAt: typeof prog.updatedAt === 'string' ? prog.updatedAt : '',
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveUserProgressCache(
  scopeId: string,
  progressMap: Record<string, CourseProgress>,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !scopeId) return;
  try {
    const compacted = compactMapForLocalStorage(progressMap);
    storage.setItem(`${PROGRESS_CACHE_KEY_PREFIX}${scopeId}`, JSON.stringify(compacted));
  } catch {
    // If localStorage is near quota, retry without quiz draft question pools
    try {
      const stripped: Record<string, CourseProgress> = {};
      for (const [cid, prog] of Object.entries(progressMap)) {
        if (!prog || typeof prog !== 'object') continue;
        stripped[cid] = {
          ...sanitizeCourseProgressForCloud(prog),
          quizDrafts: {},
          moduleQuizDrafts: {},
        };
      }
      storage.setItem(`${PROGRESS_CACHE_KEY_PREFIX}${scopeId}`, JSON.stringify(stripped));
    } catch {
      // ignore unrecoverable storage quota errors
    }
  }
}

export function loadPendingProgressSyncIds(
  scopeId: string,
  storage: StorageLike | null = getDefaultStorage()
): string[] {
  if (!storage || !scopeId) return [];
  try {
    const raw = storage.getItem(`${PENDING_SYNC_KEY_PREFIX}${scopeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)))
      : [];
  } catch {
    return [];
  }
}

export function markProgressSyncPending(
  scopeId: string,
  courseId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !scopeId || !courseId) return;
  try {
    const current = new Set(loadPendingProgressSyncIds(scopeId, storage));
    current.add(courseId);
    storage.setItem(`${PENDING_SYNC_KEY_PREFIX}${scopeId}`, JSON.stringify(Array.from(current)));
  } catch {
    // ignore storage errors
  }
}

export function clearProgressSyncPending(
  scopeId: string,
  courseId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !scopeId || !courseId) return;
  try {
    const next = loadPendingProgressSyncIds(scopeId, storage).filter((id) => id !== courseId);
    if (next.length === 0) {
      storage.removeItem(`${PENDING_SYNC_KEY_PREFIX}${scopeId}`);
    } else {
      storage.setItem(`${PENDING_SYNC_KEY_PREFIX}${scopeId}`, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Checks whether merged progress contains newer or richer data than the cloud copy
 * so we know which course progress records must be pushed up to Firestore.
 */
export function hasUnsyncedProgressChanges(
  merged: CourseProgress,
  cloudEntry: CourseProgress | undefined
): boolean {
  if (!cloudEntry) return true;
  if (merged.completedLessonIds.length > cloudEntry.completedLessonIds.length) return true;
  if ((merged.completedModuleIds?.length || 0) > (cloudEntry.completedModuleIds?.length || 0)) {
    return true;
  }
  if (Object.keys(merged.quizResults || {}).length > Object.keys(cloudEntry.quizResults || {}).length) {
    return true;
  }
  if (
    Object.keys(merged.moduleQuizResults || {}).length >
    Object.keys(cloudEntry.moduleQuizResults || {}).length
  ) {
    return true;
  }
  if (
    Object.keys(merged.exerciseSubmissions || {}).length >
    Object.keys(cloudEntry.exerciseSubmissions || {}).length
  ) {
    return true;
  }
  if (
    Object.keys(merged.modulePositions || {}).length >
    Object.keys(cloudEntry.modulePositions || {}).length
  ) {
    return true;
  }
  if (
    Object.keys(merged.exercisePositions || {}).length >
    Object.keys(cloudEntry.exercisePositions || {}).length
  ) {
    return true;
  }

  // Check if any module/exercise count inside an existing lesson grew locally
  for (const [lessonId, subMap] of Object.entries(merged.exerciseSubmissions || {})) {
    if (Object.keys(subMap || {}).length > Object.keys(cloudEntry.exerciseSubmissions?.[lessonId] || {}).length) {
      return true;
    }
  }
  for (const [lessonId, pos] of Object.entries(merged.modulePositions || {})) {
    if (pos > (cloudEntry.modulePositions?.[lessonId] ?? -1)) return true;
  }
  for (const [lessonId, pos] of Object.entries(merged.exercisePositions || {})) {
    if (pos > (cloudEntry.exercisePositions?.[lessonId] ?? -1)) return true;
  }

  const mergedTime = Date.parse(merged.updatedAt || '') || 0;
  const cloudTime = Date.parse(cloudEntry.updatedAt || '') || 0;
  if (mergedTime > cloudTime) {
    if (merged.currentLessonId !== cloudEntry.currentLessonId) return true;
    if (Object.keys(merged.quizDrafts || {}).length > 0) return true;
    if (Object.keys(merged.moduleQuizDrafts || {}).length > 0) return true;
  }
  return false;
}
