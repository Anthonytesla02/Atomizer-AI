import 'dotenv/config';
import fs from 'node:fs';
import type { FullCourseBundle, PracticeExercise } from '../src/types/course.ts';
import {
  extractSectionCode,
  fetchOpenStaxChapterExercises,
  type ParsedOpenStaxExercise,
  toPracticeExercise,
} from '../server/openstaxExercises.ts';
import { solveExerciseBatchWithGemini } from '../server/exerciseGrader.ts';

interface CourseEnrichSpec {
  jsonPath: string;
  bookSlug: string;
  bookTitle: string;
  courseAssetSlug: string;
  chapters: number[];
}

const TARGETS: CourseEnrichSpec[] = [
  {
    jsonPath: 'src/data/chemistry2e.json',
    bookSlug: 'chemistry-2e',
    bookTitle: 'OpenStax Chemistry 2e',
    courseAssetSlug: 'chemistry-2e',
    chapters: [1, 2],
  },
  {
    jsonPath: 'src/data/collegePhysics2e.json',
    bookSlug: 'college-physics-2e',
    bookTitle: 'OpenStax College Physics 2e',
    courseAssetSlug: 'college-physics-2e',
    chapters: [1, 2],
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function enrichCourse(spec: CourseEnrichSpec) {
  console.log(`\n=== Enriching ${spec.bookTitle} (${spec.jsonPath}) ===`);
  const bundle = JSON.parse(fs.readFileSync(spec.jsonPath, 'utf8')) as FullCourseBundle;

  // Map chapter+section exercises from live OpenStax pages
  const parsedBySection = new Map<string, ParsedOpenStaxExercise[]>();
  for (const ch of spec.chapters) {
    console.log(`Fetching Chapter ${ch} exercises, conceptual questions, problems & answer key...`);
    const list = await fetchOpenStaxChapterExercises({
      bookSlug: spec.bookSlug,
      chapterNumber: ch,
      downloadFigures: true,
      courseAssetSlug: spec.courseAssetSlug,
    });
    console.log(`  Chapter ${ch}: parsed ${list.length} items (${list.filter((x) => x.officialAnswer).length} with official OpenStax answer key)`);
    for (const item of list) {
      if (!item.sectionCode) continue;
      const arr = parsedBySection.get(item.sectionCode) || [];
      arr.push(item);
      parsedBySection.set(item.sectionCode, arr);
    }
  }

  // Only keep exercises belonging to sections that actually exist in this bundle
  const missingToSolve: ParsedOpenStaxExercise[] = [];
  for (const lesson of bundle.lessons) {
    const code = extractSectionCode(lesson.title) || extractSectionCode(lesson.id);
    if (!code) continue;
    const sectionItems = parsedBySection.get(code) || [];
    for (const item of sectionItems) {
      if (!item.officialAnswer) {
        missingToSolve.push(item);
      }
    }
  }

  // Cache solved answers incrementally so reruns resume instantaneously
  const cachePath = `scripts/.cache-${spec.bookSlug}-solutions.json`;
  const solvedCache: Record<string, string> = fs.existsSync(cachePath)
    ? JSON.parse(fs.readFileSync(cachePath, 'utf8'))
    : {};

  const remaining = missingToSolve.filter((item) => !solvedCache[item.id]);
  console.log(`  Need AI-solved reference answers for ${remaining.length} even/conceptual items (cached: ${Object.keys(solvedCache).length})`);

  const BATCH_SIZE = 10;
  const batches: ParsedOpenStaxExercise[][] = [];
  for (let i = 0; i < remaining.length; i += BATCH_SIZE) {
    batches.push(remaining.slice(i, i + BATCH_SIZE));
  }

  let nextBatch = 0;
  async function worker() {
    while (nextBatch < batches.length) {
      const idx = nextBatch++;
      const batch = batches[idx];
      console.log(`  [Batch ${idx + 1}/${batches.length}] Solving ${batch.length} questions...`);
      const solved = await solveExerciseBatchWithGemini({
        bookTitle: spec.bookTitle,
        items: batch.map((x) => ({ id: x.id, kind: x.kind, prompt: x.prompt })),
      });
      for (const [id, ans] of solved.entries()) {
        solvedCache[id] = ans;
      }
      fs.writeFileSync(cachePath, JSON.stringify(solvedCache, null, 2));
      await sleep(700);
    }
  }

  if (batches.length > 0) {
    await Promise.all(Array.from({ length: Math.min(3, batches.length) }, () => worker()));
  }

  // Attach ordered exercises to each lesson in bundle
  let totalAttached = 0;
  let officialCount = 0;
  let solvedCount = 0;
  let figCount = 0;

  bundle.lessons = bundle.lessons.map((lesson) => {
    const code = extractSectionCode(lesson.title) || extractSectionCode(lesson.id);
    if (!code) {
      return { ...lesson, exercises: [] };
    }
    const sectionItems = parsedBySection.get(code) || [];
    const exercises: PracticeExercise[] = sectionItems.map((item) => {
      const fallback = solvedCache[item.id] || `Compare your reasoning with the concepts in ${lesson.title}.`;
      const ex = toPracticeExercise(item, fallback);
      if (ex.answerSource === 'openstax') officialCount++;
      else solvedCount++;
      if (ex.figureUrl) figCount++;
      return ex;
    });
    totalAttached += exercises.length;
    console.log(`  ${lesson.title}: ${exercises.length} exercises (${exercises.filter((e) => e.kind === 'conceptual').length} conceptual, ${exercises.filter((e) => e.kind !== 'conceptual').length} problems/exercises)`);
    return { ...lesson, exercises };
  });

  fs.writeFileSync(spec.jsonPath, JSON.stringify(bundle, null, 2));
  console.log(`Saved ${spec.jsonPath}: ${totalAttached} total exercises (${officialCount} official OpenStax answers, ${solvedCount} AI-solved answers, ${figCount} figures).`);
}

async function main() {
  for (const spec of TARGETS) {
    await enrichCourse(spec);
  }
  console.log('\nAll OpenStax courses enriched successfully!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
