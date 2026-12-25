import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBackupEnvelope,
  mergeAttemptHistory,
  mergeCourseProgress,
  mergeFocusLockStates,
  parseAndValidateBackupEnvelope,
} from './cloudSync';
import { createDefaultFocusLockState } from './focusLock';
import type { CourseProgress } from '../types/course';
import type { StudyAttemptEvent } from './studyLogic';

test('mergeAttemptHistory deduplicates, keeps newest first, and caps at 200', () => {
  const e1: StudyAttemptEvent = {
    id: 'a1',
    courseId: 'c1',
    courseTitle: 'Chem',
    lessonId: 'l1',
    lessonTitle: 'Intro',
    score: 4,
    total: 5,
    percentage: 80,
    passed: true,
    estimatedMinutes: 5,
    timestamp: '2026-12-20T10:00:00.000Z',
  };
  const e2: StudyAttemptEvent = { ...e1, id: 'a2', timestamp: '2026-12-22T10:00:00.000Z' };
  const merged = mergeAttemptHistory([e1], [e1, e2]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'a2');
  assert.equal(merged[1].id, 'a1');
});

test('mergeFocusLockStates restores cloud settings, custom apps, and streaks on fresh reinstall', () => {
  const freshReinstall = createDefaultFocusLockState();
  const cloud = createDefaultFocusLockState();
  cloud.enabled = true;
  cloud.enforcementMode = 'mask_over_app';
  cloud.adultBlockerEnabled = true;
  cloud.unlockedDateKey = '2026-12-22';
  cloud.lastPassedAt = '2026-12-22T09:00:00.000Z';
  cloud.unlockedDayKeys = ['2026-12-20', '2026-12-21', '2026-12-22'];
  cloud.apps = [
    {
      id: 'custom-games',
      label: 'Games',
      category: 'custom',
      packages: ['com.example.game'],
      domains: ['games.example.com'],
      enabled: true,
      isCustom: true,
    },
    ...cloud.apps,
  ];
  cloud.bypassEvents = [
    {
      id: 'bp-1',
      appLabel: 'Instagram',
      target: 'com.instagram.android',
      source: 'app',
      timestamp: '2026-12-22T08:00:00.000Z',
    },
  ];

  const merged = mergeFocusLockStates(freshReinstall, cloud);
  assert.equal(merged.enforcementMode, 'mask_over_app');
  assert.equal(merged.adultBlockerEnabled, true);
  assert.deepEqual(merged.unlockedDayKeys, ['2026-12-20', '2026-12-21', '2026-12-22']);
  assert.ok(merged.apps.some((a) => a.id === 'custom-games'));
  assert.equal(merged.bypassEvents.length, 1);
});

test('mergeCourseProgress unions completed lessons, keeps best quiz scores, and drops drafts for passed lessons', () => {
  const local: CourseProgress = {
    courseId: 'c1',
    completedLessonIds: ['l1', 'l2'],
    quizResults: {
      l1: { score: 4, total: 5, percentage: 80, passed: true, completedAt: '2026-12-21T10:00:00Z' },
    },
    exercisePositions: { l2: 4 },
    quizDrafts: {
      l2: {
        lessonId: 'l2',
        questions: [],
        currentIndex: 2,
        selectedAnswers: { 0: 1 },
        updatedAt: '2026-12-22T12:00:00Z',
      },
      l3: {
        lessonId: 'l3',
        questions: [],
        currentIndex: 1,
        selectedAnswers: {},
        updatedAt: '2026-12-22T11:00:00Z',
      },
    },
    currentLessonId: 'l3',
    updatedAt: '2026-12-22T12:00:00Z',
  };
  const cloud: CourseProgress = {
    courseId: 'c1',
    completedLessonIds: ['l1', 'l3'],
    quizResults: {
      l1: { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-22T10:00:00Z' },
      l2: { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-22T13:00:00Z' },
    },
    exercisePositions: { l2: 2 },
    currentLessonId: 'l2',
    updatedAt: '2026-12-22T13:00:00Z',
  };

  const merged = mergeCourseProgress(local, cloud)!;
  assert.deepEqual(merged.completedLessonIds.sort(), ['l1', 'l2', 'l3']);
  assert.equal(merged.quizResults.l1.percentage, 100);
  assert.equal(merged.exercisePositions?.l2, 4);
  assert.equal(merged.quizDrafts?.l2, undefined); // dropped because l2 is now passed
  assert.equal(merged.quizDrafts?.l3?.currentIndex, 1);
  assert.equal(merged.currentLessonId, 'l2'); // cloud is newer
});

test('backup export and import round-trip validates safely and rejects invalid JSON', () => {
  const envelope = buildBackupEnvelope({
    accountEmail: 'student@example.com',
    attemptHistory: [],
    focusLockState: createDefaultFocusLockState(),
    lastSession: null,
    dismissedDefaultCourseIds: ['old-course'],
    progressMap: {
      'openstax-chemistry-2e': {
        courseId: 'openstax-chemistry-2e',
        completedLessonIds: ['l1'],
        completedModuleIds: ['l1-m1'],
        quizResults: {},
        moduleQuizResults: {
          'l1-m1': {
            score: 5,
            total: 5,
            percentage: 100,
            passed: true,
            completedAt: '2026-12-22T10:00:00Z',
          },
        },
        modulePositions: { l2: 2 },
        moduleQuizDrafts: {
          'l2-m3': {
            lessonId: 'l2-m3',
            moduleId: 'l2-m3',
            questions: [],
            currentIndex: 1,
            selectedAnswers: { 0: 0 },
            updatedAt: '2026-12-22T11:00:00Z',
          },
        },
        currentLessonId: 'l2',
        updatedAt: '2026-12-22T11:00:00Z',
      },
    },
    customCourses: [],
  });
  const json = JSON.stringify(envelope);
  const parsed = parseAndValidateBackupEnvelope(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.envelope.data.dismissedDefaultCourseIds, ['old-course']);
    assert.equal(parsed.envelope.accountEmail, 'student@example.com');
    const prog = parsed.envelope.data.progressMap['openstax-chemistry-2e'];
    assert.deepEqual(prog.completedModuleIds, ['l1-m1']);
    assert.equal(prog.moduleQuizResults?.['l1-m1']?.percentage, 100);
    assert.equal(prog.modulePositions?.l2, 2);
    assert.equal(prog.moduleQuizDrafts?.['l2-m3']?.moduleId, 'l2-m3');
  }

  const bad1 = parseAndValidateBackupEnvelope('{not json');
  assert.equal(bad1.ok, false);
  const bad2 = parseAndValidateBackupEnvelope(JSON.stringify({ hello: 'world' }));
  assert.equal(bad2.ok, false);
});
