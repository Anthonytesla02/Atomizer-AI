import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  areAllModulesCompleted,
  computeContributionHeatmap,
  intensityLevelForCount,
  isModuleUnlocked,
  pickModuleQuizCount,
  toLocalDateKey,
} from './contributionStreak.ts';
import type { CourseProgress, CourseRecord } from '../types/course.ts';
import type { StudyAttemptEvent } from './studyLogic.ts';

test('intensityLevelForCount scales color depth monotonically with daily completions', () => {
  assert.equal(intensityLevelForCount(0), 0);
  assert.equal(intensityLevelForCount(1), 1);
  assert.equal(intensityLevelForCount(2), 2);
  assert.equal(intensityLevelForCount(3), 3);
  assert.equal(intensityLevelForCount(4), 3);
  assert.equal(intensityLevelForCount(5), 4);
  assert.equal(intensityLevelForCount(9), 4);
});

test('computeContributionHeatmap computes streaks, deeper daily colors, and deduplicates completions', () => {
  const now = new Date(2026, 11, 23, 14, 0, 0); // Wed Dec 23 2026
  const dec23 = new Date(2026, 11, 23, 10, 0, 0).toISOString();
  const dec22 = new Date(2026, 11, 22, 9, 0, 0).toISOString();
  const dec21 = new Date(2026, 11, 21, 18, 0, 0).toISOString();

  const courses: CourseRecord[] = [
    {
      id: 'chem',
      ownerId: 'u1',
      title: 'Chemistry 2e',
      subtitle: '',
      sourceType: 'openstax',
      coverImage: '',
      status: 'ready',
      totalPages: 10,
      processedPages: 10,
      chapters: [],
      createdAt: dec21,
    },
  ];

  const progressMap: Record<string, CourseProgress> = {
    chem: {
      courseId: 'chem',
      completedLessonIds: ['l1', 'l2'],
      completedModuleIds: ['l1-m1', 'l1-m2', 'l1-m3'],
      quizResults: {
        l1: { score: 5, total: 5, percentage: 100, passed: true, completedAt: dec23 },
        l2: { score: 4, total: 5, percentage: 80, passed: true, completedAt: dec22 },
      },
      moduleQuizResults: {
        'l1-m1': { score: 5, total: 6, percentage: 83, passed: true, completedAt: dec23 },
        'l1-m2': { score: 6, total: 6, percentage: 100, passed: true, completedAt: dec23 },
        'l1-m3': { score: 5, total: 6, percentage: 83, passed: true, completedAt: dec23 },
      },
      currentLessonId: 'l2',
      updatedAt: dec23,
    },
  };

  // Duplicate event for l1 should not double-count
  const attemptHistory: StudyAttemptEvent[] = [
    {
      id: 'chem-l1-dup',
      courseId: 'chem',
      courseTitle: 'Chemistry 2e',
      lessonId: 'l1',
      lessonTitle: '1.1',
      score: 5,
      total: 5,
      percentage: 100,
      passed: true,
      timestamp: dec23,
    },
    {
      id: 'chem-l0-old',
      courseId: 'chem',
      courseTitle: 'Chemistry 2e',
      lessonId: 'l0',
      lessonTitle: '1.0',
      score: 5,
      total: 5,
      percentage: 100,
      passed: true,
      timestamp: dec21,
    },
  ];

  const summary = computeContributionHeatmap({
    courses,
    progressMap,
    attemptHistory,
    weeksCount: 12,
    now,
  });

  assert.equal(summary.weeks.length, 12);
  assert.equal(summary.currentStreakDays, 3);
  assert.equal(summary.longestStreakDays, 3);
  assert.equal(summary.activeDaysCount, 3);

  const todayCell = summary.byDateKey[toLocalDateKey(now)];
  assert.equal(todayCell.lessonsCompleted, 1);
  assert.equal(todayCell.modulesCompleted, 3);
  assert.equal(todayCell.count, 4);
  assert.equal(todayCell.level, 3);

  const dec22Cell = summary.byDateKey['2026-12-22'];
  assert.equal(dec22Cell.count, 1);
  assert.equal(dec22Cell.level, 1);
  assert.ok(todayCell.level > dec22Cell.level);
});

test('isModuleUnlocked and areAllModulesCompleted enforce sequential module gating', () => {
  const mods = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }];
  assert.equal(isModuleUnlocked(0, mods, []), true);
  assert.equal(isModuleUnlocked(1, mods, []), false);
  assert.equal(isModuleUnlocked(1, mods, ['m1']), true);
  assert.equal(isModuleUnlocked(2, mods, ['m1']), false);
  assert.equal(isModuleUnlocked(2, mods, ['m1', 'm2']), true);
  assert.equal(isModuleUnlocked(2, mods, [], true), true);

  assert.equal(areAllModulesCompleted({ modules: mods as never }, ['m1', 'm2']), false);
  assert.equal(areAllModulesCompleted({ modules: mods as never }, ['m1', 'm2', 'm3']), true);
  assert.equal(areAllModulesCompleted({ modules: [] }, []), true);
});

test('pickModuleQuizCount returns values strictly in 5..10 range bounded to pool size', () => {
  assert.equal(pickModuleQuizCount(10, () => 0), 5);
  assert.equal(pickModuleQuizCount(10, () => 0.999), 10);
  assert.equal(pickModuleQuizCount(6, () => 0.999), 6);
});
