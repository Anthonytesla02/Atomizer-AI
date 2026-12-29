import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CourseProgress } from '../types/course';
import { mergeProgressMaps } from './cloudSync';
import {
  clearProgressSyncPending,
  hasUnsyncedProgressChanges,
  loadPendingProgressSyncIds,
  loadUserProgressCache,
  markProgressSyncPending,
  sanitizeCourseProgressForCloud,
  saveUserProgressCache,
  stripUndefinedDeep,
} from './progressCache';
import type { StorageLike } from './sessionPersistence';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('progressCache', () => {
  it('recursively strips undefined values without breaking arrays or nested maps', () => {
    const cleaned = stripUndefinedDeep({
      a: 1,
      b: undefined,
      nested: {
        ok: 'yes',
        skip: undefined,
        arr: [1, undefined, { x: 2, y: undefined }],
      },
    });
    assert.deepEqual(cleaned, {
      a: 1,
      nested: {
        ok: 'yes',
        arr: [1, { x: 2 }],
      },
    });
    assert.equal('b' in cleaned, false);
  });

  it('compacts progress by dropping drafts for passed items and preserving all completed state', () => {
    const raw: CourseProgress = {
      courseId: 'openstax-chemistry-2e',
      completedLessonIds: ['l1', 'l1', 'l2'],
      completedModuleIds: ['l1-m1', 'l1-m1'],
      quizResults: {
        l1: { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-28T10:00:00Z' },
      },
      moduleQuizResults: {
        'l1-m1': { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-28T09:00:00Z' },
      },
      modulePositions: { l2: 2 },
      quizDrafts: {
        l1: { lessonId: 'l1', questions: [], currentIndex: 0, selectedAnswers: {}, updatedAt: '2026-12-28T08:00:00Z' },
        l2: { lessonId: 'l2', questions: [], currentIndex: 1, selectedAnswers: { 0: 0 }, updatedAt: '2026-12-28T11:00:00Z' },
      },
      moduleQuizDrafts: {
        'l1-m1': { lessonId: 'l1-m1', moduleId: 'l1-m1', questions: [], currentIndex: 0, selectedAnswers: {}, updatedAt: '2026-12-28T08:00:00Z' },
        'l2-m1': { lessonId: 'l2-m1', moduleId: 'l2-m1', questions: [], currentIndex: 2, selectedAnswers: { 0: 1 }, updatedAt: '2026-12-28T11:00:00Z' },
      },
      currentLessonId: 'l2',
      updatedAt: '2026-12-28T12:00:00Z',
    };
    const compacted = sanitizeCourseProgressForCloud(raw);
    assert.deepEqual(compacted.completedLessonIds, ['l1', 'l2']);
    assert.deepEqual(compacted.completedModuleIds, ['l1-m1']);
    assert.equal(compacted.quizDrafts?.l1, undefined);
    assert.equal(compacted.quizDrafts?.l2?.currentIndex, 1);
    assert.equal(compacted.moduleQuizDrafts?.['l1-m1'], undefined);
    assert.equal(compacted.moduleQuizDrafts?.['l2-m1']?.currentIndex, 2);
  });

  it('retains signed-in progress cache across reopen even when cloud is empty or stale', () => {
    const storage = createMemoryStorage();
    const yesterdayProgress: Record<string, CourseProgress> = {
      'openstax-chemistry-2e-uid123': {
        courseId: 'openstax-chemistry-2e-uid123',
        completedLessonIds: ['l1', 'l2'],
        completedModuleIds: ['l1-m1', 'l2-m1'],
        quizResults: {
          l1: { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-28T14:00:00Z' },
          l2: { score: 4, total: 5, percentage: 80, passed: true, completedAt: '2026-12-28T15:00:00Z' },
        },
        moduleQuizResults: {
          'l1-m1': { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-28T13:30:00Z' },
        },
        modulePositions: { l3: 1 },
        currentLessonId: 'l3',
        updatedAt: '2026-12-28T15:05:00Z',
      },
    };
    saveUserProgressCache('uid123', yesterdayProgress, storage);
    const loaded = loadUserProgressCache('uid123', storage);
    const mergedWithEmptyCloud = mergeProgressMaps(loaded, {});
    assert.deepEqual(
      mergedWithEmptyCloud['openstax-chemistry-2e-uid123'].completedLessonIds,
      ['l1', 'l2']
    );
    assert.equal(mergedWithEmptyCloud['openstax-chemistry-2e-uid123'].currentLessonId, 'l3');
    assert.equal(
      hasUnsyncedProgressChanges(mergedWithEmptyCloud['openstax-chemistry-2e-uid123'], undefined),
      true
    );
  });

  it('tracks pending failed Firestore sync IDs and clears them after retry succeeds', () => {
    const storage = createMemoryStorage();
    markProgressSyncPending('uid123', 'course-a', storage);
    markProgressSyncPending('uid123', 'course-b', storage);
    markProgressSyncPending('uid123', 'course-a', storage);
    assert.deepEqual(loadPendingProgressSyncIds('uid123', storage), ['course-a', 'course-b']);

    clearProgressSyncPending('uid123', 'course-a', storage);
    assert.deepEqual(loadPendingProgressSyncIds('uid123', storage), ['course-b']);

    clearProgressSyncPending('uid123', 'course-b', storage);
    assert.deepEqual(loadPendingProgressSyncIds('uid123', storage), []);
  });
});
