import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalTextCourseBundle,
  calculateCourseProgress,
  computeExerciseProgress,
  computeLearningMetrics,
  formatBookSlugTitle,
  gradeExerciseAnswerLocally,
  gradeQuizAttempt,
  INACTIVITY_TIMEOUT_MS,
  isLessonUnlocked,
  isSessionExpired,
  sanitizeDocId,
  shuffleQuizForAttempt,
  splitTextIntoTocSections,
  validateOpenStaxUrl,
} from './studyLogic';
import type { CourseRecord, QuizQuestion } from '../types/course';

test('validateOpenStaxUrl allows any valid OpenStax book or section HTTPS URL and blocks SSRF/other hosts', () => {
  assert.equal(validateOpenStaxUrl('https://openstax.org/details/books/biology-2e').bookSlug, 'biology-2e');
  assert.equal(validateOpenStaxUrl('https://openstax.org/books/university-physics-volume-1').bookSlug, 'university-physics-volume-1');
  assert.equal(
    validateOpenStaxUrl('https://openstax.org/books/chemistry-2e/pages/1-4-measurements').sectionSlug,
    '1-4-measurements'
  );
  assert.equal(validateOpenStaxUrl('http://127.0.0.1:3000/secret').valid, false);
  assert.equal(validateOpenStaxUrl('https://example.com/books/biology-2e').valid, false);
  assert.equal(validateOpenStaxUrl('not-a-url').valid, false);
});

test('formatBookSlugTitle formats arbitrary OpenStax slugs cleanly', () => {
  assert.equal(formatBookSlugTitle('biology-2e'), 'Biology 2e');
  assert.equal(formatBookSlugTitle('principles-economics-3e'), 'Principles Economics 3e');
});

test('shuffleQuizForAttempt selects bounded questions and preserves correct answer mapping', () => {
  const pool: QuizQuestion[] = Array.from({ length: 6 }, (_, i) => ({
    id: `q-${i}`,
    question: `Question ${i}`,
    options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
    correctIndex: 2, // Gamma is always correct in source
    explanation: `Explanation ${i}`,
  }));

  let seed = 0.37;
  const detRng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const picked = shuffleQuizForAttempt(pool, 4, detRng);
  assert.equal(picked.length, 4);
  for (const item of picked) {
    assert.equal(item.options[item.correctIndex], 'Gamma');
  }
});

test('gradeQuizAttempt grades responses accurately against 70% pass threshold', () => {
  const questions = [
    { id: '1', question: 'Q1', options: ['A', 'B', 'C', 'D'], correctIndex: 0, explanation: 'E1' },
    { id: '2', question: 'Q2', options: ['A', 'B', 'C', 'D'], correctIndex: 1, explanation: 'E2' },
    { id: '3', question: 'Q3', options: ['A', 'B', 'C', 'D'], correctIndex: 2, explanation: 'E3' },
    { id: '4', question: 'Q4', options: ['A', 'B', 'C', 'D'], correctIndex: 3, explanation: 'E4' },
  ];

  const passReport = gradeQuizAttempt(questions, [0, 1, 2, 0]);
  assert.equal(passReport.score, 3);
  assert.equal(passReport.total, 4);
  assert.equal(passReport.percentage, 75);
  assert.equal(passReport.passed, true);

  const failReport = gradeQuizAttempt(questions, [0, 1, 0, 0]);
  assert.equal(failReport.score, 2);
  assert.equal(failReport.percentage, 50);
  assert.equal(failReport.passed, false);
});

test('isLessonUnlocked enforces sequential topic completion before advancing', () => {
  const lessons = [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }];
  assert.equal(isLessonUnlocked(0, lessons, []), true);
  assert.equal(isLessonUnlocked(1, lessons, []), false);
  assert.equal(isLessonUnlocked(1, lessons, ['l1']), true);
  assert.equal(isLessonUnlocked(2, lessons, ['l1']), false);
  assert.equal(isLessonUnlocked(2, lessons, ['l1', 'l2']), true);
});

test('calculateCourseProgress counts unique completed lessons accurately', () => {
  const lessons = [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }, { id: 'l4' }];
  assert.deepEqual(calculateCourseProgress(lessons, ['l1', 'l3']), {
    completedCount: 2,
    totalCount: 4,
    percentage: 50,
  });
});

test('splitTextIntoTocSections preserves Markdown headings and splits oversized text', () => {
  const md = `# Unit One\n\n## 1.1 Supply\n${'Supply increases when price rises. '.repeat(20)}\n\n## 1.2 Demand\n${'Demand falls when price rises. '.repeat(20)}`;
  const sections = splitTextIntoTocSections(md, 'Economics Notes', 4000);
  assert.equal(sections.length, 2);
  assert.equal(sections[0].chapterTitle, 'Unit One');
  assert.equal(sections[0].title, '1.1 Supply');
  assert.equal(sections[1].title, '1.2 Demand');
});

test('buildLocalTextCourseBundle creates valid lessons and quizzes for any subject', () => {
  const bundle = buildLocalTextCourseBundle({
    courseTitle: 'World History Notes',
    rawText: `# Unit 1: Trade Routes\n\n## Silk Road\nMerchants connected East Asia and the Mediterranean across overland caravans. Cultural ideas and technologies spread alongside silk and spices.\n\n## Indian Ocean\nMonsoon winds enabled predictable seasonal maritime trade across coastal ports.`,
    fileName: 'history.md',
    sourceType: 'md',
    ownerId: 'user-1',
  });
  assert.equal(bundle.course.title, 'World History Notes');
  assert.equal(bundle.lessons.length, 2);
  assert.ok(bundle.lessons[0].chunks.length >= 1);
  assert.ok(bundle.lessons[0].quizPool.length >= 3);
});

test('isSessionExpired remembers recent sessions and expires after inactivity window', () => {
  const now = 1_700_000_000_000;
  assert.equal(isSessionExpired(null, now), false);
  assert.equal(isSessionExpired(now - 2 * 24 * 60 * 60 * 1000, now), false);
  assert.equal(isSessionExpired(now - INACTIVITY_TIMEOUT_MS - 1000, now), true);
});

test('computeLearningMetrics aggregates scores, pass rates, streaks, and course breakdowns', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const courses: CourseRecord[] = [
    {
      id: 'bio-1',
      ownerId: 'u1',
      title: 'Biology 2e',
      subtitle: 'Cell biology',
      sourceType: 'openstax',
      coverImage: '/cover.jpg',
      status: 'ready',
      totalPages: 4,
      processedPages: 4,
      chapters: [],
      createdAt: '2026-12-10T10:00:00Z',
    },
  ];
  const metrics = computeLearningMetrics({
    courses,
    lessonsByCourse: {},
    progressMap: {
      'bio-1': {
        courseId: 'bio-1',
        completedLessonIds: ['l1', 'l2'],
        quizResults: {
          l1: { score: 4, total: 5, percentage: 80, passed: true, completedAt: '2026-12-15T14:00:00Z' },
          l2: { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-16T10:00:00Z' },
        },
        currentLessonId: 'l3',
        updatedAt: '2026-12-16T10:00:00Z',
      },
    },
    attemptHistory: [
      {
        id: 'a1',
        courseId: 'bio-1',
        courseTitle: 'Biology 2e',
        lessonId: 'l2',
        lessonTitle: 'Cell Membranes',
        score: 2,
        total: 5,
        percentage: 40,
        passed: false,
        timestamp: '2026-12-16T09:00:00Z',
      },
      {
        id: 'a2',
        courseId: 'bio-1',
        courseTitle: 'Biology 2e',
        lessonId: 'l2',
        lessonTitle: 'Cell Membranes',
        score: 5,
        total: 5,
        percentage: 100,
        passed: true,
        timestamp: '2026-12-16T10:00:00Z',
      },
    ],
    now,
  });

  assert.equal(metrics.totalCourses, 1);
  assert.equal(metrics.lessonsPassed, 2);
  assert.equal(metrics.totalLessons, 4);
  assert.equal(metrics.overallCompletionPct, 50);
  assert.equal(metrics.totalQuizAttempts, 3);
  assert.equal(metrics.passedAttempts, 2);
  assert.equal(metrics.passRatePct, 67);
  assert.equal(metrics.bestScorePct, 100);
  assert.equal(metrics.currentStreakDays, 2);
  assert.equal(metrics.dailyActivity.length, 7);
});

test('sanitizeDocId generates safe Firestore identifiers', () => {
  assert.equal(sanitizeDocId('Biology 2e / Ch. 1!'), 'biology-2e-ch-1');
  assert.equal(sanitizeDocId('   ', 'fallback-id'), 'fallback-id');
});

test('gradeExerciseAnswerLocally grades numerical, scientific notation, and conceptual answers', () => {
  // Exact/close numerical match with tolerance
  const numOk = gradeExerciseAnswerLocally('29.2 m/s', '29.1 m/s');
  assert.equal(numOk.isCorrect, true);
  assert.ok(numOk.scorePct >= 70);

  // Scientific notation equivalence
  const sciOk = gradeExerciseAnswerLocally('3.0e8 m/s', '3.00 × 10⁸ m/s');
  assert.equal(sciOk.isCorrect, true);

  // Wrong numerical answer fails
  const numBad = gradeExerciseAnswerLocally('5 m/s', '42.0 m/s');
  assert.equal(numBad.isCorrect, false);

  // Conceptual paraphrase passes
  const conceptOk = gradeExerciseAnswerLocally(
    'A model represents physical systems to help scientists visualize and test phenomena.',
    'A model is a simplified representation of physical systems used to visualize and explain phenomena.'
  );
  assert.equal(conceptOk.isCorrect, true);

  // Blank fails
  const blank = gradeExerciseAnswerLocally('   ', '10 m');
  assert.equal(blank.isCorrect, false);
  assert.equal(blank.scorePct, 0);
});

test('computeExerciseProgress requires all questions graded and >= 70% average to pass', () => {
  const exercises = [
    { id: 'e1', number: '1', kind: 'conceptual' as const, prompt: 'Q1', referenceAnswer: 'A1', answerSource: 'openstax' as const },
    { id: 'e2', number: '2', kind: 'problem' as const, prompt: 'Q2', referenceAnswer: '10 m', answerSource: 'openstax' as const },
  ];

  const partial = computeExerciseProgress(exercises, {
    e1: { exerciseId: 'e1', userAnswer: 'A1', isCorrect: true, scorePct: 100, feedback: 'ok', submittedAt: '2026-12-22T00:00:00Z' },
  });
  assert.equal(partial.gradedCount, 1);
  assert.equal(partial.allGraded, false);
  assert.equal(partial.passed, false);

  const failing = computeExerciseProgress(exercises, {
    e1: { exerciseId: 'e1', userAnswer: 'A1', isCorrect: true, scorePct: 80, feedback: 'ok', submittedAt: '2026-12-22T00:00:00Z' },
    e2: { exerciseId: 'e2', userAnswer: 'wrong', isCorrect: false, scorePct: 20, feedback: 'no', submittedAt: '2026-12-22T00:00:00Z' },
  });
  assert.equal(failing.allGraded, true);
  assert.equal(failing.avgScorePct, 50);
  assert.equal(failing.passed, false);

  const passing = computeExerciseProgress(exercises, {
    e1: { exerciseId: 'e1', userAnswer: 'A1', isCorrect: true, scorePct: 100, feedback: 'ok', submittedAt: '2026-12-22T00:00:00Z' },
    e2: { exerciseId: 'e2', userAnswer: '10 m', isCorrect: true, scorePct: 90, feedback: 'ok', submittedAt: '2026-12-22T00:00:00Z' },
  });
  assert.equal(passing.allGraded, true);
  assert.equal(passing.avgScorePct, 95);
  assert.equal(passing.passed, true);

  // Lessons with zero exercises pass automatically
  const empty = computeExerciseProgress([], {});
  assert.equal(empty.allGraded, true);
  assert.equal(empty.passed, true);
});

test('computeLearningMetrics credits passed module quizzes for streaks and metrics even before full lesson quiz completion', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  const courses: CourseRecord[] = [
    {
      id: 'chem-1',
      ownerId: 'u1',
      title: 'Chemistry 2e',
      subtitle: 'All chapters',
      sourceType: 'openstax',
      coverImage: '/cover.jpg',
      status: 'ready',
      totalPages: 135,
      processedPages: 135,
      chapters: [],
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];
  const metrics = computeLearningMetrics({
    courses,
    lessonsByCourse: {},
    progressMap: {
      'chem-1': {
        courseId: 'chem-1',
        completedLessonIds: [],
        completedModuleIds: ['l1-m1', 'l1-m2'],
        quizResults: {},
        moduleQuizResults: {
          'l1-m1': { score: 5, total: 5, percentage: 100, passed: true, completedAt: '2026-12-28T14:00:00Z' },
          'l1-m2': { score: 4, total: 5, percentage: 80, passed: true, completedAt: '2026-12-28T15:00:00Z' },
        },
        currentLessonId: 'l1',
        updatedAt: '2026-12-28T15:00:00Z',
      },
    },
    attemptHistory: [],
    now,
  });

  assert.equal(metrics.modulesPassed, 2);
  assert.equal(metrics.totalQuizAttempts, 2);
  assert.equal(metrics.passedAttempts, 2);
  assert.equal(metrics.averageScorePct, 90);
  assert.equal(metrics.currentStreakDays, 1);
  assert.ok(metrics.estimatedStudyMinutes > 0);
});


