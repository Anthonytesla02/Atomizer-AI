import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalTextCourseBundle,
  calculateCourseProgress,
  formatBookSlugTitle,
  gradeQuizAttempt,
  isLessonUnlocked,
  sanitizeDocId,
  shuffleQuizForAttempt,
  splitTextIntoTocSections,
  validateOpenStaxUrl,
} from './studyLogic';
import type { QuizQuestion } from '../types/course';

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

test('sanitizeDocId generates safe Firestore identifiers', () => {
  assert.equal(sanitizeDocId('Biology 2e / Ch. 1!'), 'biology-2e-ch-1');
  assert.equal(sanitizeDocId('   ', 'fallback-id'), 'fallback-id');
});
