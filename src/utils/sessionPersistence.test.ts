import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExerciseSubmissionRecord, PracticeExercise, SavedQuizAttempt } from '../types/course';
import {
  clearCourseSessionArtifacts,
  clearSavedQuizAttempt,
  loadSavedExerciseDraft,
  loadSavedExercisePosition,
  loadSavedQuizAttempt,
  loadSavedStudySession,
  pickNewerQuizAttempt,
  resolveRestoredExerciseIndex,
  resolveRestoredLessonIndex,
  sanitizeSavedQuizAttempt,
  saveSavedExerciseDraft,
  saveSavedExercisePosition,
  saveSavedQuizAttempt,
  saveSavedStudySession,
  type StorageLike,
} from './sessionPersistence';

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

const sampleExercises: PracticeExercise[] = [
  {
    id: 'ex-1',
    number: '1',
    kind: 'conceptual',
    prompt: 'Define density.',
    referenceAnswer: 'Mass per unit volume.',
    answerSource: 'openstax',
  },
  {
    id: 'ex-2',
    number: '2',
    kind: 'problem',
    prompt: 'Find density of 10 g in 2 mL.',
    referenceAnswer: '5 g/mL',
    answerSource: 'openstax',
  },
  {
    id: 'ex-3',
    number: '3',
    kind: 'problem',
    prompt: 'Convert 5 km to m.',
    referenceAnswer: '5000 m',
    answerSource: 'openstax',
  },
];

function makeSub(exerciseId: string): ExerciseSubmissionRecord {
  return {
    exerciseId,
    userAnswer: 'sample answer',
    isCorrect: true,
    scorePct: 100,
    feedback: 'Correct',
    submittedAt: '2026-12-22T10:00:00.000Z',
  };
}

const sampleAttempt: SavedQuizAttempt = {
  lessonId: 'lesson-1',
  questions: [
    {
      id: 'q1',
      question: 'What is H2O?',
      options: ['Water', 'Salt', 'Acid', 'Base'],
      correctIndex: 0,
      explanation: 'H2O is water.',
    },
    {
      id: 'q2',
      question: 'SI unit of mass?',
      options: ['Gram', 'Kilogram', 'Pound', 'Ounce'],
      correctIndex: 1,
      explanation: 'The kilogram is the SI base unit of mass.',
    },
    {
      id: 'q3',
      question: 'Atomic number of Carbon?',
      options: ['4', '6', '8', '12'],
      correctIndex: 1,
      explanation: 'Carbon has 6 protons.',
    },
  ],
  currentIndex: 1,
  selectedAnswers: { 0: 0 },
  updatedAt: '2026-12-22T10:05:00.000Z',
};

describe('sessionPersistence', () => {
  it('saves and restores exact current quiz question after moving past submitted Q1', () => {
    const storage = createMemoryStorage();
    saveSavedQuizAttempt('user-1', 'chem-2e', sampleAttempt, storage);

    const restored = loadSavedQuizAttempt('user-1', 'chem-2e', 'lesson-1', storage);
    assert.ok(restored);
    assert.equal(restored.currentIndex, 1); // Land on Q2, NOT last submitted Q1
    assert.deepEqual(restored.selectedAnswers, { 0: 0 });
    assert.equal(restored.questions[1].id, 'q2');
    assert.equal(loadSavedQuizAttempt('other-user', 'chem-2e', 'lesson-1', storage), null);

    clearSavedQuizAttempt('user-1', 'chem-2e', 'lesson-1', storage);
    assert.equal(loadSavedQuizAttempt('user-1', 'chem-2e', 'lesson-1', storage), null);
  });

  it('sanitizes malformed or out-of-range saved quiz attempts safely', () => {
    assert.equal(sanitizeSavedQuizAttempt(null), null);
    assert.equal(sanitizeSavedQuizAttempt({ lessonId: 'l1', questions: [] }), null);

    const sanitized = sanitizeSavedQuizAttempt({
      ...sampleAttempt,
      currentIndex: 99,
      selectedAnswers: { 0: 0, 1: 999, 50: 1 },
    });
    assert.ok(sanitized);
    assert.equal(sanitized.currentIndex, 2);
    assert.deepEqual(sanitized.selectedAnswers, { 0: 0 });

    const modSanitized = sanitizeSavedQuizAttempt({
      ...sampleAttempt,
      lessonId: 'mod-1',
      moduleId: 'mod-1',
    });
    assert.ok(modSanitized);
    assert.equal(modSanitized.moduleId, 'mod-1');
  });

  it('picks the newer quiz attempt when reconciling local and cloud state', () => {
    const older: SavedQuizAttempt = {
      ...sampleAttempt,
      currentIndex: 0,
      selectedAnswers: {},
      updatedAt: '2026-12-22T09:00:00.000Z',
    };
    const newer: SavedQuizAttempt = {
      ...sampleAttempt,
      currentIndex: 2,
      selectedAnswers: { 0: 0, 1: 1 },
      updatedAt: '2026-12-22T11:00:00.000Z',
    };
    assert.equal(pickNewerQuizAttempt(older, newer)?.currentIndex, 2);
    assert.equal(pickNewerQuizAttempt(newer, older)?.currentIndex, 2);
    assert.equal(pickNewerQuizAttempt(null, older)?.currentIndex, 0);
  });

  it('saves and resolves exact Practice Workbook question position and drafts', () => {
    const storage = createMemoryStorage();
    const subs = { 'ex-1': makeSub('ex-1') };

    // After submitting Q1 and advancing to Q2, reopening lands on index 1 (Q2)
    saveSavedExercisePosition('guest', 'chem-2e', 'lesson-1', 1, storage);
    saveSavedExerciseDraft('guest', 'chem-2e', 'lesson-1', 'ex-2', '5 g/mL because', storage);

    const savedPos = loadSavedExercisePosition('guest', 'chem-2e', 'lesson-1', storage);
    assert.equal(savedPos, 1);
    assert.equal(
      resolveRestoredExerciseIndex(savedPos, sampleExercises, subs),
      1
    );
    assert.equal(
      loadSavedExerciseDraft('guest', 'chem-2e', 'lesson-1', 'ex-2', storage),
      '5 g/mL because'
    );

    // If user tries to jump past ungraded Q2 (index 2), clamp back to furthest unlocked (index 1)
    assert.equal(resolveRestoredExerciseIndex(2, sampleExercises, subs), 1);

    // If all questions are graded, allow reopening on the exact reviewed index (e.g., index 2)
    const allSubs = { 'ex-1': makeSub('ex-1'), 'ex-2': makeSub('ex-2'), 'ex-3': makeSub('ex-3') };
    assert.equal(resolveRestoredExerciseIndex(2, sampleExercises, allSubs), 2);
    assert.equal(resolveRestoredExerciseIndex(null, sampleExercises, allSubs), 0);

    // Saving empty draft clears it
    saveSavedExerciseDraft('guest', 'chem-2e', 'lesson-1', 'ex-2', '', storage);
    assert.equal(loadSavedExerciseDraft('guest', 'chem-2e', 'lesson-1', 'ex-2', storage), '');
  });

  it('restores last study session and clears course artifacts on deletion', () => {
    const storage = createMemoryStorage();
    saveSavedStudySession(
      'user-1',
      {
        view: 'reader',
        courseId: 'chem-2e',
        lessonId: 'l2',
        lessonIndex: 1,
        activeQuizLessonId: 'l2',
      },
      storage
    );
    saveSavedQuizAttempt('user-1', 'chem-2e', { ...sampleAttempt, lessonId: 'l2' }, storage);
    saveSavedExercisePosition('user-1', 'chem-2e', 'l2', 1, storage);
    saveSavedExerciseDraft('user-1', 'chem-2e', 'l2', 'ex-2', 'draft', storage);

    const restored = loadSavedStudySession('user-1', storage);
    assert.ok(restored);
    assert.equal(restored.view, 'reader');
    assert.equal(restored.courseId, 'chem-2e');
    assert.equal(restored.lessonId, 'l2');
    assert.equal(restored.activeQuizLessonId, 'l2');

    clearCourseSessionArtifacts(
      'user-1',
      'chem-2e',
      [{ id: 'l2', exercises: [{ id: 'ex-2' }] }],
      storage
    );
    assert.equal(loadSavedStudySession('user-1', storage), null);
    assert.equal(loadSavedQuizAttempt('user-1', 'chem-2e', 'l2', storage), null);
    assert.equal(loadSavedExercisePosition('user-1', 'chem-2e', 'l2', storage), null);
    assert.equal(loadSavedExerciseDraft('user-1', 'chem-2e', 'l2', 'ex-2', storage), '');
  });

  it('resolves restored lesson index only to unlocked lessons', () => {
    const lessons = [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }];
    assert.equal(
      resolveRestoredLessonIndex({
        savedLessonId: 'l2',
        lessons,
        completedLessonIds: ['l1'],
      }),
      1
    );
    // Locked lesson falls back to first uncompleted unlocked lesson
    assert.equal(
      resolveRestoredLessonIndex({
        savedLessonId: 'l3',
        lessons,
        completedLessonIds: ['l1'],
      }),
      1
    );
    // User explicitly revisited l1 even after passing l1 -> resume on l1
    assert.equal(
      resolveRestoredLessonIndex({
        savedLessonId: 'l1',
        lessons,
        completedLessonIds: ['l1'],
      }),
      0
    );
  });
});
