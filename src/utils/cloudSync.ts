import type {
  CourseProgress,
  ExerciseSubmissionRecord,
  FullCourseBundle,
  LessonQuizResult,
  SavedQuizAttempt,
} from '../types/course';
import {
  type BlockedAppEntry,
  type BypassAttemptEvent,
  type FocusLockState,
  mergeStoredFocusLockState,
} from './focusLock';
import type { SavedStudySession } from './sessionPersistence';
import type { StudyAttemptEvent } from './studyLogic';

export const BACKUP_FORMAT_ID = 'atomize-backup';
export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_ATTEMPT_HISTORY = 200;
export const MAX_BYPASS_EVENTS = 100;
export const MAX_UNLOCKED_DAY_KEYS = 90;
export const MAX_DISMISSED_DEFAULTS = 20;
export const MAX_BACKUP_FILE_BYTES = 15 * 1024 * 1024;

export interface CloudAppStatePayload {
  schemaVersion: number;
  attemptHistory: StudyAttemptEvent[];
  focusLockState: FocusLockState;
  lastSession: SavedStudySession | null;
  dismissedDefaultCourseIds: string[];
  updatedAt?: string;
}

export interface AtomizeBackupEnvelope {
  format: typeof BACKUP_FORMAT_ID;
  schemaVersion: number;
  exportedAt: string;
  accountEmail?: string | null;
  data: {
    attemptHistory: StudyAttemptEvent[];
    focusLockState: FocusLockState;
    lastSession: SavedStudySession | null;
    dismissedDefaultCourseIds: string[];
    progressMap: Record<string, CourseProgress>;
    customCourses: FullCourseBundle[];
  };
}

function parseMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function sanitizeAttemptHistory(raw: unknown): StudyAttemptEvent[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: StudyAttemptEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<StudyAttemptEvent>;
    if (typeof e.id !== 'string' || !e.id.trim()) continue;
    if (seen.has(e.id)) continue;
    if (typeof e.courseId !== 'string' || typeof e.lessonId !== 'string') continue;
    seen.add(e.id);
    clean.push({
      id: e.id.slice(0, 180),
      courseId: e.courseId.slice(0, 128),
      courseTitle: String(e.courseTitle || 'Course').slice(0, 200),
      lessonId: e.lessonId.slice(0, 128),
      lessonTitle: String(e.lessonTitle || 'Lesson').slice(0, 240),
      score: Math.max(0, Math.round(Number(e.score) || 0)),
      total: Math.max(1, Math.round(Number(e.total) || 1)),
      percentage: Math.min(100, Math.max(0, Math.round(Number(e.percentage) || 0))),
      passed: Boolean(e.passed),
      estimatedMinutes: Math.max(1, Math.min(180, Math.round(Number(e.estimatedMinutes) || 5))),
      timestamp:
        typeof e.timestamp === 'string' && !Number.isNaN(Date.parse(e.timestamp))
          ? e.timestamp
          : new Date().toISOString(),
    });
  }
  return clean
    .sort((a, b) => parseMs(b.timestamp) - parseMs(a.timestamp))
    .slice(0, MAX_ATTEMPT_HISTORY);
}

/**
 * Merges local and cloud quiz attempt histories without duplicating or losing events.
 */
export function mergeAttemptHistory(
  local: StudyAttemptEvent[],
  cloud: StudyAttemptEvent[]
): StudyAttemptEvent[] {
  return sanitizeAttemptHistory([...local, ...cloud]);
}

function mergeBlockedApps(localApps: BlockedAppEntry[], cloudApps: BlockedAppEntry[]): BlockedAppEntry[] {
  const byId = new Map<string, BlockedAppEntry>();
  for (const app of cloudApps) {
    byId.set(app.id, {
      ...app,
      packages: Array.from(new Set(app.packages)),
      domains: Array.from(new Set(app.domains)),
    });
  }
  for (const app of localApps) {
    const existing = byId.get(app.id);
    if (!existing) {
      byId.set(app.id, {
        ...app,
        packages: Array.from(new Set(app.packages)),
        domains: Array.from(new Set(app.domains)),
      });
    } else if (app.isCustom) {
      byId.set(app.id, {
        ...existing,
        packages: Array.from(new Set([...existing.packages, ...app.packages])),
        domains: Array.from(new Set([...existing.domains, ...app.domains])),
      });
    }
  }
  return Array.from(byId.values()).slice(0, 60);
}

/**
 * Reconciles Focus Lock settings, custom blocked apps, unlock streaks, and bypass logs
 * across reinstalls or devices while never losing earned streak days or logs.
 */
export function mergeFocusLockStates(
  localRaw: FocusLockState,
  cloudRaw: FocusLockState | null | undefined
): FocusLockState {
  const local = mergeStoredFocusLockState(localRaw);
  if (!cloudRaw) return local;
  const cloud = mergeStoredFocusLockState(cloudRaw);

  const localPassedMs = parseMs(local.lastPassedAt);
  const cloudPassedMs = parseMs(cloud.lastPassedAt);
  const preferCloud = cloudPassedMs >= localPassedMs;
  const primary = preferCloud ? cloud : local;
  const secondary = preferCloud ? local : cloud;

  const unlockedDayKeys = Array.from(
    new Set([...local.unlockedDayKeys, ...cloud.unlockedDayKeys])
  )
    .sort()
    .slice(-MAX_UNLOCKED_DAY_KEYS);

  const bypassMap = new Map<string, BypassAttemptEvent>();
  for (const evt of [...local.bypassEvents, ...cloud.bypassEvents]) {
    if (evt && evt.id && !bypassMap.has(evt.id)) {
      bypassMap.set(evt.id, evt);
    }
  }
  const bypassEvents = Array.from(bypassMap.values())
    .sort((a, b) => parseMs(b.timestamp) - parseMs(a.timestamp))
    .slice(0, MAX_BYPASS_EVENTS);

  const localHasHistory =
    local.unlockedDayKeys.length > 0 || local.bypassEvents.length > 0 || Boolean(local.lastPassedAt);
  const cloudHasHistory =
    cloud.unlockedDayKeys.length > 0 || cloud.bypassEvents.length > 0 || Boolean(cloud.lastPassedAt);

  // On a fresh reinstall, local is default (empty history) — always trust cloud settings!
  const settingsSource = cloudHasHistory && !localHasHistory ? cloud : primary;

  return mergeStoredFocusLockState({
    ...settingsSource,
    unlockedDateKey: primary.unlockedDateKey || secondary.unlockedDateKey,
    lastPassedAt: primary.lastPassedAt || secondary.lastPassedAt,
    lastPassedLessonTitle: primary.lastPassedLessonTitle || secondary.lastPassedLessonTitle,
    lastPassedScorePct: primary.lastPassedScorePct ?? secondary.lastPassedScorePct,
    unlockedDayKeys,
    apps: mergeBlockedApps(local.apps, cloud.apps),
    bypassEvents,
  });
}

function pickBetterQuizResult(
  a: LessonQuizResult | undefined,
  b: LessonQuizResult | undefined
): LessonQuizResult | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.passed !== b.passed) return a.passed ? a : b;
  if (a.percentage !== b.percentage) return a.percentage > b.percentage ? a : b;
  return parseMs(a.completedAt) >= parseMs(b.completedAt) ? a : b;
}

function pickNewerExerciseSub(
  a: ExerciseSubmissionRecord | undefined,
  b: ExerciseSubmissionRecord | undefined
): ExerciseSubmissionRecord | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.isCorrect !== b.isCorrect) return a.isCorrect ? a : b;
  return parseMs(a.submittedAt) >= parseMs(b.submittedAt) ? a : b;
}

function pickNewerDraft(
  a: SavedQuizAttempt | undefined,
  b: SavedQuizAttempt | undefined
): SavedQuizAttempt | undefined {
  if (!a) return b;
  if (!b) return a;
  return parseMs(a.updatedAt) >= parseMs(b.updatedAt) ? a : b;
}

/**
 * Merges two CourseProgress records for the same course without losing completed lessons,
 * highest quiz grades, exercise answers, workbook positions, or in-progress quiz drafts.
 */
export function mergeCourseProgress(
  local: CourseProgress | undefined,
  cloud: CourseProgress | undefined
): CourseProgress | undefined {
  if (!local) return cloud;
  if (!cloud) return local;

  const completedLessonIds = Array.from(
    new Set([...(cloud.completedLessonIds || []), ...(local.completedLessonIds || [])])
  ).slice(0, 400);

  const quizResults: Record<string, LessonQuizResult> = {};
  const allQuizKeys = new Set([
    ...Object.keys(cloud.quizResults || {}),
    ...Object.keys(local.quizResults || {}),
  ]);
  for (const key of allQuizKeys) {
    const picked = pickBetterQuizResult(local.quizResults?.[key], cloud.quizResults?.[key]);
    if (picked) quizResults[key] = picked;
  }

  const exerciseSubmissions: Record<string, Record<string, ExerciseSubmissionRecord>> = {};
  const allSubLessons = new Set([
    ...Object.keys(cloud.exerciseSubmissions || {}),
    ...Object.keys(local.exerciseSubmissions || {}),
  ]);
  for (const lessonId of allSubLessons) {
    const lMap = local.exerciseSubmissions?.[lessonId] || {};
    const cMap = cloud.exerciseSubmissions?.[lessonId] || {};
    const mergedLesson: Record<string, ExerciseSubmissionRecord> = {};
    for (const exId of new Set([...Object.keys(cMap), ...Object.keys(lMap)])) {
      const picked = pickNewerExerciseSub(lMap[exId], cMap[exId]);
      if (picked) mergedLesson[exId] = picked;
    }
    exerciseSubmissions[lessonId] = mergedLesson;
  }

  const exercisePositions: Record<string, number> = {};
  for (const lessonId of new Set([
    ...Object.keys(cloud.exercisePositions || {}),
    ...Object.keys(local.exercisePositions || {}),
  ])) {
    const lPos = local.exercisePositions?.[lessonId] ?? 0;
    const cPos = cloud.exercisePositions?.[lessonId] ?? 0;
    exercisePositions[lessonId] = Math.max(lPos, cPos);
  }

  const quizDrafts: Record<string, SavedQuizAttempt> = {};
  for (const lessonId of new Set([
    ...Object.keys(cloud.quizDrafts || {}),
    ...Object.keys(local.quizDrafts || {}),
  ])) {
    // Drop draft if the lesson is already passed in the merged quizResults
    if (quizResults[lessonId]?.passed) continue;
    const picked = pickNewerDraft(local.quizDrafts?.[lessonId], cloud.quizDrafts?.[lessonId]);
    if (picked) quizDrafts[lessonId] = picked;
  }

  const completedModuleIds = Array.from(
    new Set([...(cloud.completedModuleIds || []), ...(local.completedModuleIds || [])])
  ).slice(0, 1200);

  const moduleQuizResults: Record<string, LessonQuizResult> = {};
  for (const key of new Set([
    ...Object.keys(cloud.moduleQuizResults || {}),
    ...Object.keys(local.moduleQuizResults || {}),
  ])) {
    const picked = pickBetterQuizResult(
      local.moduleQuizResults?.[key],
      cloud.moduleQuizResults?.[key]
    );
    if (picked) moduleQuizResults[key] = picked;
  }

  const modulePositions: Record<string, number> = {};
  for (const lessonId of new Set([
    ...Object.keys(cloud.modulePositions || {}),
    ...Object.keys(local.modulePositions || {}),
  ])) {
    const lPos = local.modulePositions?.[lessonId] ?? 0;
    const cPos = cloud.modulePositions?.[lessonId] ?? 0;
    modulePositions[lessonId] = Math.max(lPos, cPos);
  }

  const moduleQuizDrafts: Record<string, SavedQuizAttempt> = {};
  for (const modId of new Set([
    ...Object.keys(cloud.moduleQuizDrafts || {}),
    ...Object.keys(local.moduleQuizDrafts || {}),
  ])) {
    if (moduleQuizResults[modId]?.passed) continue;
    const picked = pickNewerDraft(
      local.moduleQuizDrafts?.[modId],
      cloud.moduleQuizDrafts?.[modId]
    );
    if (picked) moduleQuizDrafts[modId] = picked;
  }

  const localTime = parseMs(local.updatedAt);
  const cloudTime = parseMs(cloud.updatedAt);
  const currentLessonId =
    (localTime > cloudTime ? local.currentLessonId : cloud.currentLessonId) ||
    cloud.currentLessonId ||
    local.currentLessonId ||
    '';

  return {
    courseId: cloud.courseId || local.courseId,
    completedLessonIds,
    completedModuleIds,
    quizResults,
    moduleQuizResults,
    modulePositions,
    moduleQuizDrafts,
    exerciseSubmissions,
    exercisePositions,
    quizDrafts,
    currentLessonId,
    updatedAt: localTime >= cloudTime ? local.updatedAt : cloud.updatedAt,
  };
}

export function mergeProgressMaps(
  localMap: Record<string, CourseProgress>,
  cloudMap: Record<string, CourseProgress>
): Record<string, CourseProgress> {
  const out: Record<string, CourseProgress> = {};
  for (const id of new Set([...Object.keys(cloudMap), ...Object.keys(localMap)])) {
    const merged = mergeCourseProgress(localMap[id], cloudMap[id]);
    if (merged) out[id] = merged;
  }
  return out;
}

export function buildBackupEnvelope(params: {
  accountEmail?: string | null;
  attemptHistory: StudyAttemptEvent[];
  focusLockState: FocusLockState;
  lastSession: SavedStudySession | null;
  dismissedDefaultCourseIds: string[];
  progressMap: Record<string, CourseProgress>;
  customCourses: FullCourseBundle[];
  now?: Date;
}): AtomizeBackupEnvelope {
  return {
    format: BACKUP_FORMAT_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: (params.now || new Date()).toISOString(),
    accountEmail: params.accountEmail || null,
    data: {
      attemptHistory: sanitizeAttemptHistory(params.attemptHistory),
      focusLockState: mergeStoredFocusLockState(params.focusLockState),
      lastSession: params.lastSession || null,
      dismissedDefaultCourseIds: Array.from(new Set(params.dismissedDefaultCourseIds)).slice(
        0,
        MAX_DISMISSED_DEFAULTS
      ),
      progressMap: params.progressMap,
      customCourses: params.customCourses,
    },
  };
}

export type BackupParseResult =
  | { ok: true; envelope: AtomizeBackupEnvelope }
  | { ok: false; error: string };

export function parseAndValidateBackupEnvelope(rawText: string): BackupParseResult {
  if (!rawText || typeof rawText !== 'string') {
    return { ok: false, error: 'The selected backup file is empty.' };
  }
  if (rawText.length > MAX_BACKUP_FILE_BYTES) {
    return { ok: false, error: 'This backup file is too large (max 15 MB).' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'This file is not valid JSON. Please choose an Atomize backup file.' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Invalid backup file structure.' };
  }
  const obj = parsed as Partial<AtomizeBackupEnvelope>;
  if (obj.format !== BACKUP_FORMAT_ID || !obj.data || typeof obj.data !== 'object') {
    return {
      ok: false,
      error: 'This file is not an Atomize backup. Export a backup from Atomize first.',
    };
  }
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: 'This backup was created by a newer version of Atomize. Update the app to import it.',
    };
  }

  const rawData = obj.data as Partial<AtomizeBackupEnvelope['data']>;
  const safeProgressMap: Record<string, CourseProgress> = {};
  if (rawData.progressMap && typeof rawData.progressMap === 'object') {
    for (const [k, v] of Object.entries(rawData.progressMap)) {
      if (v && typeof v === 'object' && Array.isArray((v as CourseProgress).completedLessonIds)) {
        safeProgressMap[k] = {
          courseId: String((v as CourseProgress).courseId || k).slice(0, 128),
          completedLessonIds: (v as CourseProgress).completedLessonIds
            .filter((id): id is string => typeof id === 'string')
            .slice(0, 400),
          completedModuleIds: Array.isArray((v as CourseProgress).completedModuleIds)
            ? ((v as CourseProgress).completedModuleIds as unknown[])
                .filter((id): id is string => typeof id === 'string')
                .slice(0, 1200)
            : [],
          quizResults:
            (v as CourseProgress).quizResults && typeof (v as CourseProgress).quizResults === 'object'
              ? (v as CourseProgress).quizResults
              : {},
          moduleQuizResults:
            (v as CourseProgress).moduleQuizResults &&
            typeof (v as CourseProgress).moduleQuizResults === 'object'
              ? (v as CourseProgress).moduleQuizResults
              : {},
          modulePositions:
            (v as CourseProgress).modulePositions &&
            typeof (v as CourseProgress).modulePositions === 'object'
              ? (v as CourseProgress).modulePositions
              : {},
          moduleQuizDrafts:
            (v as CourseProgress).moduleQuizDrafts &&
            typeof (v as CourseProgress).moduleQuizDrafts === 'object'
              ? (v as CourseProgress).moduleQuizDrafts
              : {},
          exerciseSubmissions:
            (v as CourseProgress).exerciseSubmissions &&
            typeof (v as CourseProgress).exerciseSubmissions === 'object'
              ? (v as CourseProgress).exerciseSubmissions
              : {},
          exercisePositions:
            (v as CourseProgress).exercisePositions &&
            typeof (v as CourseProgress).exercisePositions === 'object'
              ? (v as CourseProgress).exercisePositions
              : {},
          quizDrafts:
            (v as CourseProgress).quizDrafts && typeof (v as CourseProgress).quizDrafts === 'object'
              ? (v as CourseProgress).quizDrafts
              : {},
          currentLessonId: String((v as CourseProgress).currentLessonId || '').slice(0, 128),
          updatedAt:
            typeof (v as CourseProgress).updatedAt === 'string'
              ? (v as CourseProgress).updatedAt
              : new Date().toISOString(),
        };
      }
    }
  }

  const safeCustomCourses: FullCourseBundle[] = Array.isArray(rawData.customCourses)
    ? rawData.customCourses.filter(
        (b): b is FullCourseBundle =>
          Boolean(
            b &&
              typeof b === 'object' &&
              b.course &&
              typeof b.course.id === 'string' &&
              typeof b.course.title === 'string' &&
              Array.isArray(b.lessons) &&
              b.lessons.length > 0
          )
      )
    : [];

  return {
    ok: true,
    envelope: {
      format: BACKUP_FORMAT_ID,
      schemaVersion: obj.schemaVersion,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      accountEmail: typeof obj.accountEmail === 'string' ? obj.accountEmail : null,
      data: {
        attemptHistory: sanitizeAttemptHistory(rawData.attemptHistory),
        focusLockState: mergeStoredFocusLockState(rawData.focusLockState),
        lastSession:
          rawData.lastSession && typeof rawData.lastSession === 'object'
            ? rawData.lastSession
            : null,
        dismissedDefaultCourseIds: Array.isArray(rawData.dismissedDefaultCourseIds)
          ? rawData.dismissedDefaultCourseIds
              .filter((id): id is string => typeof id === 'string')
              .slice(0, MAX_DISMISSED_DEFAULTS)
          : [],
        progressMap: safeProgressMap,
        customCourses: safeCustomCourses,
      },
    },
  };
}
