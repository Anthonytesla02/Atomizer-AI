import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCourseProgress,
  gradeQuizAttempt,
  isLessonUnlocked,
  sanitizeDocId,
  shuffleQuizForAttempt,
  splitTextIntoTocSections,
  validateOpenStaxUrl,
} from './studyLogic';
import type { QuizQuestion } from '../types/course';

test('validateOpenStaxUrl allows valid OpenStax HTTPS URLs and blocks SSRF/other hosts', () => {
  assert.equal(validateOpenStaxUrl('https://openstax.org/details/books/chemistry-2e').valid, true);
  assert.equal(
    validateOpenStaxUrl('https://openstax.org/books/chemistry-2e/pages/1-4-measurements').sectionSlug,
    '1-4-measurements'
  );
  assert.equal(validateOpenStaxUrl('http://127.0.0.1:3000/secret').valid, false);
  assert.equal(validateOpenStaxUrl('https://example.com/books/chemistry-2e').valid, false);
  assert.equal(validateOpenStaxUrl('not-a-url').valid, false);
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
  const md = `# Unit One\n\n## 1.1 Atoms\n${'Atoms make up matter. '.repeat(20)}\n\n## 1.2 Bonds\n${'Bonds connect atoms together. '.repeat(20)}`;
  const sections = splitTextIntoTocSections(md, 'Chemistry Notes', 4000);
  assert.equal(sections.length, 2);
  assert.equal(sections[0].chapterTitle, 'Unit One');
  assert.equal(sections[0].title, '1.1 Atoms');
  assert.equal(sections[1].title, '1.2 Bonds');
});

test('sanitizeDocId generates safe Firestore identifiers', () => {
  assert.equal(sanitizeDocId('Chemistry 2e / Ch. 1!'), 'chemistry-2e-ch-1');
  assert.equal(sanitizeDocId('   ', 'fallback-id'), 'fallback-id');
});
