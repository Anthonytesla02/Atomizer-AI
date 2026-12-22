import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { FullCourseBundle } from '../types/course';

test('OpenStax Chemistry 2e includes all 21 chapters with complete quality lessons, quizzes, figures, and exercises', () => {
  const bundlePath = path.resolve(process.cwd(), 'src/data/chemistry2e.json');
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8')) as FullCourseBundle;

  assert.equal(bundle.course.id, 'openstax-chemistry-2e');
  assert.equal(bundle.course.chapters.length, 21, 'Chemistry 2e must have all 21 chapters');
  assert.equal(bundle.course.totalPages, bundle.lessons.length);
  assert.equal(bundle.course.processedPages, bundle.lessons.length);
  assert.ok(bundle.lessons.length >= 135, `Expected at least 135 lessons, got ${bundle.lessons.length}`);

  const lessonIds = new Set<string>();
  let totalExercises = 0;
  let totalFigures = 0;
  let totalWorkedExamples = 0;
  let totalQuizQuestions = 0;

  for (let chNum = 1; chNum <= 21; chNum++) {
    const ch = bundle.course.chapters.find((c) => c.title.startsWith(`Chapter ${chNum}:`));
    assert.ok(ch, `Missing Chapter ${chNum}`);
    assert.ok(ch.lessonIds.length >= 4, `Chapter ${chNum} has too few lessons (${ch.lessonIds.length})`);
  }

  for (const lesson of bundle.lessons) {
    assert.ok(!lessonIds.has(lesson.id), `Duplicate lesson id: ${lesson.id}`);
    lessonIds.add(lesson.id);
    assert.ok(lesson.id.length <= 128, `Lesson id too long for Firestore: ${lesson.id}`);
    assert.ok(lesson.chunks.length >= 2, `Lesson ${lesson.id} has fewer than 2 chunks`);
    assert.ok(lesson.quizPool.length >= 4, `Lesson ${lesson.id} has fewer than 4 quiz questions`);
    assert.ok((lesson.exercises?.length || 0) <= 120, `Lesson ${lesson.id} exceeds Firestore exercise cap`);

    for (const chunk of lesson.chunks) {
      assert.ok(chunk.heading.trim().length > 0, `Empty chunk heading in ${lesson.id}`);
      assert.ok(chunk.simpleExplanation.trim().length >= 20, `Thin explanation in ${lesson.id}`);
      if (chunk.exampleTitle && chunk.exampleWalkthrough) totalWorkedExamples++;
      totalFigures += chunk.captures.length;
    }

    for (const ex of lesson.exercises || []) {
      assert.ok(ex.prompt.trim().length >= 8, `Short exercise prompt in ${lesson.id}`);
      assert.ok(ex.referenceAnswer.trim().length >= 1, `Empty reference answer in ${lesson.id}`);
    }

    totalQuizQuestions += lesson.quizPool.length;
    totalExercises += lesson.exercises?.length || 0;
  }

  assert.ok(totalFigures >= 300, `Expected rich figures (>=300), got ${totalFigures}`);
  assert.ok(totalWorkedExamples >= 250, `Expected rich worked examples (>=250), got ${totalWorkedExamples}`);
  assert.ok(totalQuizQuestions >= 750, `Expected full quiz bank (>=750), got ${totalQuizQuestions}`);
  assert.ok(totalExercises >= 1500, `Expected full OpenStax exercises (>=1500), got ${totalExercises}`);
});
