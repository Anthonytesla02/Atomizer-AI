import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type {
  CapturedAsset,
  ChapterOutline,
  FullCourseBundle,
  LessonChunk,
  LessonData,
  PracticeExercise,
  QuizQuestion,
} from '../src/types/course.ts';
import {
  cleanOpenStaxRichText,
  extractSectionCode,
  fetchOpenStaxChapterExercises,
  type ParsedOpenStaxExercise,
  toPracticeExercise,
} from '../server/openstaxExercises.ts';
import { solveExerciseBatchWithGemini } from '../server/exerciseGrader.ts';

interface TocLessonSpec {
  chapterNum: number;
  chapterTitle: string;
  sectionCode: string; // e.g. "2.5", "3.0"
  slug: string;
  title: string;
  isIntro: boolean;
}

const BOOK_BASE = 'https://openstax.org/books/chemistry-2e/pages';
const ASSET_DIR_BASE = path.resolve(process.cwd(), 'public', 'course-assets', 'chemistry-2e');
const CACHE_LESSONS_PATH = 'scripts/.cache-chem-all-lessons.json';
const CACHE_EX_PATH = 'scripts/.cache-chem-all-exercises.json';
const CACHE_SOLUTIONS_PATH = 'scripts/.cache-chemistry-2e-solutions.json';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const lessonSchema = {
  type: 'object',
  properties: {
    estimatedMinutes: { type: 'integer' },
    learningObjectives: {
      type: 'array',
      items: { type: 'string' },
    },
    chunks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          heading: { type: 'string' },
          simpleExplanation: { type: 'string' },
          coreDetails: {
            type: 'array',
            items: { type: 'string' },
          },
          formulaText: { type: 'string' },
          exampleTitle: { type: 'string' },
          exampleWalkthrough: { type: 'string' },
          captureIds: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['heading', 'simpleExplanation', 'coreDetails', 'captureIds'],
      },
    },
    quizPool: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          correctIndex: { type: 'integer' },
          explanation: { type: 'string' },
        },
        required: ['question', 'options', 'correctIndex', 'explanation'],
      },
    },
  },
  required: ['estimatedMinutes', 'learningObjectives', 'chunks', 'quizPool'],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&minus;/gi, '−')
    .replace(/&times;/gi, '×')
    .replace(/&deg;/gi, '°')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTagsSimple(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

async function fetchWithRetry(url: string, label: string, retries = 4): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/1.0)' },
      });
      if (res.ok) return res;
      if ((res.status === 429 || res.status >= 500) && i < retries - 1) {
        await sleep(2000 * (i + 1));
        continue;
      }
      throw new Error(`HTTP ${res.status} on ${label}`);
    } catch (err) {
      if (i === retries - 1) throw err;
      await sleep(1500 * (i + 1));
    }
  }
  throw new Error(`Failed to fetch ${label}`);
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      const e = err as { status?: number; statusCode?: number; message?: string };
      const status = e?.status ?? e?.statusCode ?? 0;
      const msg = String(e?.message || '');
      const transient =
        status === 429 ||
        status === 503 ||
        status === 500 ||
        status === 502 ||
        status === 504 ||
        /429|503|quota|rate|timeout|overloaded|fetch failed/i.test(msg);
      if (transient && attempt < 5) {
        const waitMs = status === 429 ? 10000 + attempt * 8000 : 6000 + attempt * 5000;
        console.log(`  [retry ${attempt + 1}] ${label} (${status || msg.slice(0, 60)}), waiting ${Math.round(waitMs / 1000)}s`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Exhausted retries for ${label}`);
}

async function fetchFullChemistryToc(): Promise<TocLessonSpec[]> {
  const res = await fetchWithRetry(`${BOOK_BASE}/1-introduction`, 'TOC page');
  const html = await res.text();
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const tocScript = scripts.find((s) => s.includes('21-introduction'));
  if (!tocScript) throw new Error('Could not locate Chemistry 2e TOC script');
  const data = JSON.parse(tocScript.slice(tocScript.indexOf('{')));

  function findTree(obj: unknown, depth = 0): { contents: Array<Record<string, unknown>> } | null {
    if (!obj || typeof obj !== 'object' || depth > 5) return null;
    const rec = obj as Record<string, unknown>;
    if (
      Array.isArray(rec.contents) &&
      rec.contents.length > 15 &&
      rec.contents.some((c) => /Essential Ideas/.test(String((c as Record<string, unknown>)?.title || '')))
    ) {
      return rec as { contents: Array<Record<string, unknown>> };
    }
    for (const k of Object.keys(rec)) {
      const r = findTree(rec[k], depth + 1);
      if (r) return r;
    }
    return null;
  }

  const tree = findTree(data);
  if (!tree) throw new Error('Could not parse Chemistry 2e TOC tree');

  const specs: TocLessonSpec[] = [];
  for (const chObj of tree.contents) {
    const rawChTitle = stripTagsSimple(String(chObj.title || ''));
    const chMatch = rawChTitle.match(/^(\d+)\s+(.+)$/);
    if (!chMatch) continue;
    const chapterNum = Number(chMatch[1]);
    const chapterName = chMatch[2].trim();
    const chapterTitle = `Chapter ${chapterNum}: ${chapterName}`;
    const children = (chObj.contents as Array<Record<string, unknown>>) || [];

    for (const item of children) {
      const slug = String(item.slug || '').trim();
      const rawTitle = stripTagsSimple(String(item.title || ''));
      if (!slug) continue;
      if (slug === `${chapterNum}-introduction`) {
        specs.push({
          chapterNum,
          chapterTitle,
          sectionCode: `${chapterNum}.0`,
          slug,
          title: `${chapterNum}.0 Introduction: ${chapterName}`,
          isIntro: true,
        });
      } else {
        const secMatch = slug.match(/^(\d+)-(\d+)-/);
        if (secMatch && Number(secMatch[1]) === chapterNum) {
          const code = `${secMatch[1]}.${secMatch[2]}`;
          const normalizedTitle = /^\d+\.\d+\b/.test(rawTitle) ? rawTitle : `${code} ${rawTitle}`;
          specs.push({
            chapterNum,
            chapterTitle,
            sectionCode: code,
            slug,
            title: normalizedTitle,
            isIntro: false,
          });
        }
      }
    }
  }
  return specs;
}

function extractMainHtml(html: string): string {
  const m =
    html.match(/<div[^>]*data-type="page"[^>]*>([\s\S]*?)<\/main>/i) ||
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  let body = m ? m[1] : html;
  body = body.replace(
    /<section[^>]*class="[^"]*(?:exercises|glossary|section-summary|key-equations|key-terms)[^"]*"[\s\S]*$/i,
    ''
  );
  return body;
}

async function downloadFigure(srcUrl: string, slug: string, capId: string): Promise<string | null> {
  try {
    const absUrl = srcUrl.startsWith('//')
      ? `https:${srcUrl}`
      : srcUrl.startsWith('/')
        ? `https://openstax.org${srcUrl}`
        : srcUrl;
    if (!/^https:\/\/(openstax|cnx)\.org\//i.test(absUrl)) return null;
    if (/logo|icon|data:/i.test(absUrl)) return null;

    const res = await fetch(absUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/1.0)' },
    });
    if (!res.ok) return null;
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.startsWith('image/') || ctype.includes('svg')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 3000 || buf.length > 2_500_000) return null;

    const ext = ctype.includes('webp') ? 'webp' : ctype.includes('png') ? 'png' : 'jpg';
    const relPath = `/course-assets/chemistry-2e/${slug}/${capId}.${ext}`;
    const absPath = path.resolve(process.cwd(), 'public', relPath.slice(1));
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, buf);
    return relPath;
  } catch {
    return null;
  }
}

async function fetchLessonSource(spec: TocLessonSpec): Promise<{
  sourceUrl: string;
  structuredSource: string;
  rawText: string;
  captures: CapturedAsset[];
}> {
  const sourceUrl = `${BOOK_BASE}/${spec.slug}`;
  const res = await fetchWithRetry(sourceUrl, spec.slug);
  const html = await res.text();
  const mainHtml = extractMainHtml(html);

  const captures: CapturedAsset[] = [];
  const figMatches = Array.from(mainHtml.matchAll(/<figure[\s\S]*?<\/figure>/gi));
  const maxFigs = spec.isIntro ? 1 : 3;

  // Replace figures inline with [CAPTURE:...] placeholders while downloading crisp images
  let figIdx = 0;
  const figReplacements: Array<{ original: string; marker: string }> = [];
  for (let i = 0; i < figMatches.length && figIdx < maxFigs; i++) {
    const figHtml = figMatches[i][0];
    const imgMatch = figHtml.match(/<img[^>]+src="([^"]+)"[^>]*>/i);
    if (!imgMatch) continue;
    const src = decodeEntities(imgMatch[1]);
    const capMatch = figHtml.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
    const altMatch = imgMatch[0].match(/alt="([^"]*)"/i);
    const caption = cleanOpenStaxRichText(capMatch ? capMatch[1] : altMatch ? altMatch[1] : spec.title)
      .replace(/\s+/g, ' ')
      .slice(0, 320);

    // Check if already downloaded on disk
    const capId = `cap-fig-${figIdx}`;
    const existingDir = path.join(ASSET_DIR_BASE, spec.slug);
    let imageUrl: string | null = null;
    if (fs.existsSync(existingDir)) {
      const found = fs.readdirSync(existingDir).find((f) => f.startsWith(`${capId}.`));
      if (found) imageUrl = `/course-assets/chemistry-2e/${spec.slug}/${found}`;
    }
    if (!imageUrl) {
      imageUrl = await downloadFigure(src, spec.slug, capId);
    }
    if (imageUrl) {
      captures.push({
        id: capId,
        kind: 'figure',
        imageUrl,
        caption: caption || `${spec.title} figure`,
      });
      figReplacements.push({
        original: figHtml,
        marker: `\n\n[CAPTURE:${capId} (figure) - ${caption}]\n\n`,
      });
      figIdx++;
    }
  }

  let markedHtml = mainHtml;
  for (const rep of figReplacements) {
    markedHtml = markedHtml.replace(rep.original, rep.marker);
  }

  // Keep clean structured text including worked examples & equations
  const structuredSource = cleanOpenStaxRichText(markedHtml).slice(0, 14000);
  const rawText = cleanOpenStaxRichText(mainHtml).slice(0, 12000);

  return { sourceUrl, structuredSource, rawText, captures };
}

async function generateLesson(spec: TocLessonSpec, order: number): Promise<LessonData> {
  const src = await fetchLessonSource(spec);
  const captureMap = new Map<string, CapturedAsset>(src.captures.map((c) => [c.id, c]));

  const chunkTarget = spec.isIntro ? '2 to 3' : '4 to 5';
  const prompt = `Transform this OpenStax Chemistry 2e section into a high-quality, bite-sized study lesson in clear, simple English while preserving EVERY core scientific detail, definition, law, chemical equation, formula, unit, table relationship, and worked example accurately.

Section Title: ${spec.title}
Chapter: ${spec.chapterTitle}
Available Captured Figures (assign EVERY captureId into the exact chunk where it belongs using captureIds):
${src.captures.map((c) => `- ${c.id} (${c.kind}): ${c.caption}`).join('\n') || 'None'}

Source Content:
${src.structuredSource}

Requirements:
1. Break the lesson into ${chunkTarget} focused, bite-sized chunks following the natural order of the textbook.
2. Each chunk must have:
   - heading: clear, short descriptive title
   - simpleExplanation: 2-4 crisp plain-English sentences explaining the concept clearly without dumbing down or losing scientific accuracy
   - coreDetails: 3-4 concise takeaway bullets preserving exact definitions, laws, periodic trends, units, formulas, and key distinctions (use clean Unicode subscripts/superscripts like H₂O, CO₂, ΔH°, 10⁻⁵, e⁻, SO₄²⁻)
   - formulaText: key chemical equation or mathematical formula in readable Unicode form if applicable (empty string if none)
   - exampleTitle & exampleWalkthrough: concrete, accurate step-by-step worked example (prefer an actual Example from the source text when present; empty strings only for short chapter intros with no calculation/application)
   - captureIds: array of capture IDs from the list above belonging specifically in this chunk.
3. estimatedMinutes: realistic integer (3-5 for intros, 6-12 for full sections).
4. learningObjectives: 3 to 5 specific, testable learning objectives starting with action verbs.
5. quizPool: 6 distinct, rigorous multiple-choice questions testing real mastery of THIS specific section (include conceptual AND quantitative/equation questions when relevant). Each question must have exactly 4 plausible concise options, correctIndex (0-3), and a clear 1-2 sentence explanation.`;

  const interaction = await callGeminiWithRetry(
    () =>
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are a senior university chemistry professor who transforms OpenStax Chemistry 2e textbook sections into crisp, accurate, bite-sized study lessons in plain English without omitting equations, constants, trends, exceptions, or worked examples. Never fabricate formulas or miscalculate arithmetic.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: lessonSchema,
        },
        store: false,
      }),
    spec.slug
  );

  let parsed: {
    estimatedMinutes?: number;
    learningObjectives?: string[];
    chunks?: Array<{
      heading: string;
      simpleExplanation: string;
      coreDetails: string[];
      formulaText?: string;
      exampleTitle?: string;
      exampleWalkthrough?: string;
      captureIds?: string[];
    }>;
    quizPool?: Array<{
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
  };

  try {
    parsed = JSON.parse(interaction.output_text || '{}');
  } catch {
    throw new Error(`Invalid JSON from Gemini for ${spec.slug}`);
  }

  const usedCaptureIds = new Set<string>();
  const chunks: LessonChunk[] = (parsed.chunks || []).map((c, idx) => {
    const matchedCaptures: CapturedAsset[] = [];
    for (const cid of c.captureIds || []) {
      const found = captureMap.get(cid);
      if (found && !usedCaptureIds.has(cid)) {
        matchedCaptures.push(found);
        usedCaptureIds.add(cid);
      }
    }
    return {
      id: `${spec.slug}-chunk-${idx + 1}`,
      heading: (c.heading || `Part ${idx + 1}`).trim(),
      simpleExplanation: (c.simpleExplanation || '').trim(),
      coreDetails: (c.coreDetails || []).map((d) => String(d).trim()).filter(Boolean),
      ...(c.formulaText?.trim() ? { formulaText: c.formulaText.trim() } : {}),
      ...(c.exampleTitle?.trim() ? { exampleTitle: c.exampleTitle.trim() } : {}),
      ...(c.exampleWalkthrough?.trim() ? { exampleWalkthrough: c.exampleWalkthrough.trim() } : {}),
      captures: matchedCaptures,
    };
  });

  if (chunks.length === 0) {
    throw new Error(`Zero chunks generated for ${spec.slug}`);
  }

  // Attach any unassigned captures so no downloaded figure is wasted
  for (const cap of src.captures) {
    if (!usedCaptureIds.has(cap.id)) {
      chunks[Math.min(chunks.length - 1, usedCaptureIds.size)].captures.push(cap);
    }
  }

  const quizPool: QuizQuestion[] = (parsed.quizPool || [])
    .filter((q) => q.question && Array.isArray(q.options) && q.options.length >= 4)
    .slice(0, 6)
    .map((q, idx) => ({
      id: `${spec.slug}-q-${idx + 1}`,
      question: q.question.trim(),
      options: q.options.slice(0, 4).map((o) => String(o).trim()),
      correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
      explanation: (q.explanation || '').trim(),
    }));

  if (quizPool.length < 4) {
    throw new Error(`Insufficient quiz questions (${quizPool.length}) for ${spec.slug}`);
  }

  return {
    id: `${String(order + 1).padStart(3, '0')}-${spec.slug}`.slice(0, 120),
    order,
    chapterTitle: spec.chapterTitle,
    title: spec.title,
    sourceUrl: src.sourceUrl,
    rawText: src.rawText,
    estimatedMinutes: Math.max(3, Math.min(15, Number(parsed.estimatedMinutes) || (spec.isIntro ? 4 : 8))),
    learningObjectives: (parsed.learningObjectives || []).slice(0, 5).map((s) => String(s).trim()).filter(Boolean),
    chunks,
    quizPool,
    exercises: [],
  };
}

async function runPool<T>(items: T[], concurrency: number, fn: (item: T, idx: number) => Promise<void>) {
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
}

async function main() {
  const mode = process.argv[2] || 'all'; // 'lessons' | 'exercises' | 'assemble' | 'all'
  const existingBundle = JSON.parse(fs.readFileSync('src/data/chemistry2e.json', 'utf8')) as FullCourseBundle;

  // Map existing lessons by source slug so we preserve Chapters 1 & 2.0-2.4 verbatim!
  const existingBySlug = new Map<string, LessonData>();
  for (const l of existingBundle.lessons) {
    const slug = l.sourceUrl?.split('/pages/')[1]?.split(/[?#]/)[0] || '';
    if (slug) existingBySlug.set(slug, l);
  }

  console.log('Fetching live OpenStax Chemistry 2e 21-chapter Table of Contents...');
  const toc = await fetchFullChemistryToc();
  console.log(`Found ${toc.length} total lessons across ${new Set(toc.map((t) => t.chapterNum)).size} chapters.`);

  const lessonCache: Record<string, LessonData> = fs.existsSync(CACHE_LESSONS_PATH)
    ? JSON.parse(fs.readFileSync(CACHE_LESSONS_PATH, 'utf8'))
    : {};

  // Step 1: Generate missing lessons
  if (mode === 'all' || mode === 'lessons') {
    const rangeArg = process.argv[3];
    let minCh = 1;
    let maxCh = 21;
    if (rangeArg && rangeArg.includes('-')) {
      const [a, b] = rangeArg.split('-').map(Number);
      if (a >= 1 && b >= a) { minCh = a; maxCh = b; }
    }
    const todo = toc
      .map((spec, idx) => ({ spec, idx }))
      .filter(({ spec }) => spec.chapterNum >= minCh && spec.chapterNum <= maxCh)
      .filter(({ spec }) => !existingBySlug.has(spec.slug) && !lessonCache[spec.slug]);

    console.log(
      `Lessons already in bundle: ${existingBySlug.size} | Cached: ${Object.keys(lessonCache).length} | Remaining in Ch ${minCh}-${maxCh}: ${todo.length}`
    );

    let done = 0;
    const tStart = Date.now();
    await runPool(todo, 4, async ({ spec, idx }) => {
      try {
        const lesson = await generateLesson(spec, idx);
        lessonCache[spec.slug] = lesson;
        done++;
        if (done % 5 === 0 || done === todo.length) {
          fs.writeFileSync(CACHE_LESSONS_PATH, JSON.stringify(lessonCache));
          const elapsedS = Math.round((Date.now() - tStart) / 1000);
          console.log(
            `  [${done}/${todo.length}] (${elapsedS}s) Saved ${spec.sectionCode} ${spec.title.slice(0, 48)} | ${lesson.chunks.length} chunks, ${lesson.chunks.reduce((s, c) => s + c.captures.length, 0)} figs, ${lesson.quizPool.length} quiz Qs`
          );
        }
        await sleep(1500);
      } catch (err) {
        console.error(`  FAILED ${spec.slug}:`, (err as Error).message);
      }
    });
    fs.writeFileSync(CACHE_LESSONS_PATH, JSON.stringify(lessonCache));
    const missingAfter = toc.filter((spec) => !existingBySlug.has(spec.slug) && !lessonCache[spec.slug]);
    console.log(`Lesson generation finished. Missing lessons: ${missingAfter.length}`);
    if (missingAfter.length > 0) {
      console.log('Missing slugs:', missingAfter.map((m) => m.slug).join(', '));
    }
  }

  // Step 2: Fetch OpenStax exercises + answer keys for chapters 2..21 and solve unanswered ones
  const exCache: Record<string, ParsedOpenStaxExercise[]> = fs.existsSync(CACHE_EX_PATH)
    ? JSON.parse(fs.readFileSync(CACHE_EX_PATH, 'utf8'))
    : {};

  if (mode === 'all' || mode === 'exercises') {
    const chaptersToFetch = Array.from({ length: 20 }, (_, i) => i + 2); // 2..21
    const uncachedCh = chaptersToFetch.filter((ch) => !exCache[String(ch)]);
    console.log(`Fetching OpenStax exercises & answer keys for ${uncachedCh.length} chapters (cached: ${Object.keys(exCache).length})...`);

    await runPool(uncachedCh, 4, async (ch) => {
      try {
        const list = await fetchOpenStaxChapterExercises({
          bookSlug: 'chemistry-2e',
          chapterNumber: ch,
          downloadFigures: false, // keep APK size lean while preserving every question text & answer key!
          courseAssetSlug: 'chemistry-2e',
        });
        // Re-index slightly by filtering to valid section exercises
        exCache[String(ch)] = list;
        fs.writeFileSync(CACHE_EX_PATH, JSON.stringify(exCache));
        console.log(
          `  Ch ${ch} exercises: ${list.length} parsed (${list.filter((x) => x.officialAnswer).length} official OpenStax answers)`
        );
      } catch (err) {
        console.error(`  FAILED exercises Ch ${ch}:`, (err as Error).message);
      }
    });

    // Solve missing (even-numbered) exercises for newly added lessons in parallel batches
    const solvedCache: Record<string, string> = fs.existsSync(CACHE_SOLUTIONS_PATH)
      ? JSON.parse(fs.readFileSync(CACHE_SOLUTIONS_PATH, 'utf8'))
      : {};

    const toSolve: ParsedOpenStaxExercise[] = [];
    for (const spec of toc) {
      if (spec.isIntro) continue;
      // Preserve Ch 1 & Ch 2.0-2.4 exercises verbatim (they already have solved answers)
      if (spec.chapterNum === 1) continue;
      if (spec.chapterNum === 2 && ['2.0', '2.1', '2.2', '2.3', '2.4'].includes(spec.sectionCode)) continue;
      const chList = exCache[String(spec.chapterNum)] || [];
      const secItems = chList.filter((x) => x.sectionCode === spec.sectionCode);
      for (const item of secItems) {
        if (!item.officialAnswer && !solvedCache[item.id]) {
          toSolve.push(item);
        }
      }
    }

    console.log(`Total even/unanswered exercises needing Gemini reference answers: ${toSolve.length} (cached: ${Object.keys(solvedCache).length})`);

    // Solve in batches of 15 with concurrency 6 if running exercises mode
    if (mode === 'exercises' || process.env.SOLVE_EXERCISES === '1') {
      const BATCH_SIZE = 15;
      const batches: ParsedOpenStaxExercise[][] = [];
      for (let i = 0; i < toSolve.length; i += BATCH_SIZE) {
        batches.push(toSolve.slice(i, i + BATCH_SIZE));
      }
      let doneB = 0;
      const t0 = Date.now();
      await runPool(batches, 4, async (batch) => {
        try {
          const solved = await solveExerciseBatchWithGemini({
            bookTitle: 'OpenStax Chemistry 2e',
            items: batch.map((x) => ({ id: x.id, kind: x.kind, prompt: x.prompt })),
          });
          for (const [id, ans] of solved.entries()) {
            solvedCache[id] = ans;
          }
          doneB++;
          if (doneB % 5 === 0 || doneB === batches.length) {
            fs.writeFileSync(CACHE_SOLUTIONS_PATH, JSON.stringify(solvedCache));
            console.log(`  [Solved batch ${doneB}/${batches.length}] (${Math.round((Date.now() - t0) / 1000)}s) cached=${Object.keys(solvedCache).length}`);
          }
          await sleep(1000);
        } catch (err) {
          console.error(`  FAILED solve batch:`, (err as Error).message);
        }
      });
      fs.writeFileSync(CACHE_SOLUTIONS_PATH, JSON.stringify(solvedCache));
    }
  }

  // Step 3: Assemble full 21-chapter chemistry2e.json
  if (mode === 'all' || mode === 'assemble') {
    const solvedCache: Record<string, string> = fs.existsSync(CACHE_SOLUTIONS_PATH)
      ? JSON.parse(fs.readFileSync(CACHE_SOLUTIONS_PATH, 'utf8'))
      : {};

    const finalLessons: LessonData[] = [];
    for (let i = 0; i < toc.length; i++) {
      const spec = toc[i];
      const existing = existingBySlug.get(spec.slug);
      const isOriginalSeed =
        spec.chapterNum === 1 ||
        (spec.chapterNum === 2 && ['2.0', '2.1', '2.2', '2.3', '2.4'].includes(spec.sectionCode));
      if (existing && isOriginalSeed) {
        // Keep original Ch 1 & 2.0-2.4 lesson verbatim
        finalLessons.push({
          ...existing,
          order: i,
        });
        continue;
      }
      const generated = lessonCache[spec.slug] || existing;
      if (!generated) {
        console.warn(`  WARNING: skipping uncached lesson ${spec.slug}`);
        continue;
      }
      const chList = exCache[String(spec.chapterNum)] || [];
      const secItems = chList
        .filter((x) => x.sectionCode === spec.sectionCode)
        // Only attach exercises that have either an official OpenStax answer or an AI-solved answer
        .filter((x) => Boolean(x.officialAnswer?.trim() || solvedCache[x.id]?.trim()));

      // Deduplicate by prompt+number
      const seenEx = new Set<string>();
      const exercises: PracticeExercise[] = [];
      for (const item of secItems) {
        const key = `${item.kind}:${item.number}:${item.prompt.slice(0, 60)}`;
        if (seenEx.has(key)) continue;
        seenEx.add(key);
        exercises.push(toPracticeExercise(item, solvedCache[item.id] || ''));
      }

      finalLessons.push({
        ...generated,
        order: i,
        exercises,
      });
    }

    const chapterMap = new Map<string, string[]>();
    for (const l of finalLessons) {
      const list = chapterMap.get(l.chapterTitle) || [];
      list.push(l.id);
      chapterMap.set(l.chapterTitle, list);
    }

    const chapters: ChapterOutline[] = Array.from(chapterMap.entries()).map(([title, lessonIds], idx) => ({
      id: `chapter-${idx + 1}`,
      title,
      lessonIds,
    }));

    const outBundle: FullCourseBundle = {
      course: {
        ...existingBundle.course,
        id: 'openstax-chemistry-2e',
        ownerId: 'system',
        title: 'Chemistry 2e (OpenStax)',
        subtitle:
          'Complete 21-Chapter Course: Essential Ideas, Atomic Theory, Stoichiometry, Bonding, Gases, Solutions, Kinetics, Equilibrium, Thermodynamics, Electrochemistry, Organic & Nuclear Chemistry.',
        sourceType: 'openstax',
        sourceUrl: 'https://openstax.org/details/books/chemistry-2e',
        status: 'ready',
        totalPages: finalLessons.length,
        processedPages: finalLessons.length,
        chapters,
        createdAt: existingBundle.course.createdAt || new Date().toISOString(),
      },
      lessons: finalLessons,
    };

    fs.writeFileSync('src/data/chemistry2e.json', JSON.stringify(outBundle));
    const totalChunks = finalLessons.reduce((s, l) => s + l.chunks.length, 0);
    const totalQuiz = finalLessons.reduce((s, l) => s + l.quizPool.length, 0);
    const totalEx = finalLessons.reduce((s, l) => s + (l.exercises?.length || 0), 0);
    const totalFigs = finalLessons.reduce(
      (s, l) => s + l.chunks.reduce((cs, c) => cs + c.captures.length, 0),
      0
    );
    const sizeMB = (fs.statSync('src/data/chemistry2e.json').size / 1_048_576).toFixed(2);
    console.log(
      `\nASSEMBLED src/data/chemistry2e.json (${sizeMB} MB):\n  Chapters: ${chapters.length}\n  Lessons: ${finalLessons.length}\n  Chunks: ${totalChunks}\n  Figures: ${totalFigs}\n  Quiz Questions: ${totalQuiz}\n  Practice Exercises: ${totalEx}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
