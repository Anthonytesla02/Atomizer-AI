import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import type {
  CapturedAsset,
  ChapterOutline,
  CourseSourceType,
  FullCourseBundle,
  LessonChunk,
  LessonData,
  PracticeExercise,
  QuizQuestion,
} from '../src/types/course.ts';
import {
  formatBookSlugTitle,
  sanitizeDocId,
  splitTextIntoTocSections,
  validateOpenStaxUrl,
} from '../src/utils/studyLogic.ts';
import { solveExerciseBatchWithGemini } from './exerciseGrader.ts';
import {
  extractSectionCode,
  fetchOpenStaxChapterExercises,
  type ParsedOpenStaxExercise,
  toPracticeExercise,
} from './openstaxExercises.ts';

const execFileAsync = promisify(execFile);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ASSETS_ROOT = path.resolve(process.cwd(), 'public', 'course-assets');

function safeResolveAssetDir(courseId: string, subDir = ''): string {
  const safeCourse = sanitizeDocId(courseId, 'course');
  const target = subDir
    ? path.resolve(ASSETS_ROOT, safeCourse, sanitizeDocId(subDir, 'page'))
    : path.resolve(ASSETS_ROOT, safeCourse);
  if (!target.startsWith(ASSETS_ROOT + path.sep)) {
    throw new Error('Invalid asset directory path.');
  }
  fs.mkdirSync(target, { recursive: true });
  return target;
}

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
    exercises: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          prompt: { type: 'string' },
          referenceAnswer: { type: 'string' },
        },
        required: ['kind', 'prompt', 'referenceAnswer'],
      },
    },
  },
  required: ['estimatedMinutes', 'learningObjectives', 'chunks', 'quizPool'],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function generateStructuredLesson(params: {
  title: string;
  chapterTitle: string;
  rawText: string;
  captures: CapturedAsset[];
}): Promise<{
  estimatedMinutes: number;
  learningObjectives: string[];
  chunks: LessonChunk[];
  quizPool: QuizQuestion[];
  exercises: PracticeExercise[];
}> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const captureMap = new Map(params.captures.map((c) => [c.id, c]));
  const prompt = `Transform this lesson content into bite-sized study cards in clear, simple English while keeping EVERY core scientific/academic detail, formula, definition, and worked example intact.

Lesson Title: ${params.title}
Chapter / Unit: ${params.chapterTitle}
Available Captured Figures & Formulas (assign matching IDs into captureIds of the exact chunk where they belong):
${params.captures.map((c) => `- ${c.id} (${c.kind}): ${c.caption}`).join('\n') || 'None'}

Source Content:
${params.rawText.slice(0, 12000)}

Output requirements:
1. Break into 2 to 5 bite-sized chunks in TOC reading order.
2. Each chunk includes:
   - heading: clear short topic heading
   - simpleExplanation: 2-4 plain-English sentences retaining full technical accuracy
   - coreDetails: 2-4 concise bullet facts (laws, definitions, units, distinctions)
   - formulaText: key formula/equation if present (empty string if none)
   - exampleTitle & exampleWalkthrough: step-by-step worked example if present (empty strings if none)
   - captureIds: array of capture IDs from the list above belonging in this chunk
3. quizPool: 5 distinct multiple-choice questions testing this lesson, each with 4 concise options, correctIndex (0-3), and a clear 1-2 sentence explanation.
4. exercises: 3 open-ended Conceptual Questions or Problems/Exercises (with kind = "conceptual" or "problem") based strictly on this lesson, each with a clear prompt and accurate referenceAnswer with units/reasoning.`;

  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  let outputText = '';
  let lastError: unknown;

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          model,
          input: prompt,
          system_instruction:
            'You are a careful STEM & academic study coach turning dense pages into clear, simple-English bite-sized cards without losing formulas, core details, or examples.',
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: lessonSchema,
          },
          store: false,
        });
        outputText = interaction.output_text || '';
        if (outputText) break;
      } catch (err: unknown) {
        lastError = err;
        const status =
          (err as { status?: number; statusCode?: number })?.status ??
          (err as { statusCode?: number })?.statusCode;
        if ((status === 429 || status === 503 || status === 500) && attempt < 2) {
          await sleep(4000 + attempt * 4000);
          continue;
        }
        break;
      }
    }
    if (outputText) break;
  }

  if (!outputText) {
    throw lastError instanceof Error ? lastError : new Error('Gemini failed to process lesson.');
  }

  const parsed = JSON.parse(outputText) as {
    estimatedMinutes: number;
    learningObjectives: string[];
    chunks: Array<{
      heading: string;
      simpleExplanation: string;
      coreDetails: string[];
      formulaText?: string;
      exampleTitle?: string;
      exampleWalkthrough?: string;
      captureIds: string[];
    }>;
    quizPool: Array<{
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
    exercises?: Array<{
      kind?: string;
      prompt: string;
      referenceAnswer: string;
    }>;
  };

  const slugBase = sanitizeDocId(params.title, 'lesson');
  const used = new Set<string>();
  const chunks: LessonChunk[] = (parsed.chunks || []).map((c, idx) => {
    const matched: CapturedAsset[] = [];
    for (const cid of c.captureIds || []) {
      const cap = captureMap.get(cid);
      if (cap && !used.has(cid)) {
        matched.push(cap);
        used.add(cid);
      }
    }
    return {
      id: `${slugBase}-chunk-${idx + 1}`,
      heading: c.heading,
      simpleExplanation: c.simpleExplanation,
      coreDetails: c.coreDetails || [],
      ...(c.formulaText ? { formulaText: c.formulaText } : {}),
      ...(c.exampleTitle ? { exampleTitle: c.exampleTitle } : {}),
      ...(c.exampleWalkthrough ? { exampleWalkthrough: c.exampleWalkthrough } : {}),
      captures: matched,
    };
  });

  if (chunks.length > 0) {
    for (const cap of params.captures) {
      if (!used.has(cap.id)) {
        chunks[chunks.length - 1].captures.push(cap);
      }
    }
  }

  const quizPool: QuizQuestion[] = (parsed.quizPool || []).map((q, idx) => ({
    id: `${slugBase}-q-${idx + 1}`,
    question: q.question,
    options: (q.options || []).slice(0, 4),
    correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
    explanation: q.explanation,
  }));

  const exercises: PracticeExercise[] = (parsed.exercises || [])
    .filter((ex) => ex.prompt?.trim() && ex.referenceAnswer?.trim())
    .slice(0, 5)
    .map((ex, idx) => ({
      id: `${slugBase}-ex-${idx + 1}`,
      number: String(idx + 1),
      kind: ex.kind === 'problem' ? 'problem' : ex.kind === 'exercise' ? 'exercise' : 'conceptual',
      prompt: ex.prompt.trim(),
      referenceAnswer: ex.referenceAnswer.trim(),
      answerSource: 'ai-solved',
    }));

  return {
    estimatedMinutes: Math.max(2, Math.min(20, Number(parsed.estimatedMinutes) || 5)),
    learningObjectives: (parsed.learningObjectives || []).slice(0, 5),
    chunks,
    quizPool,
    exercises,
  };
}

export type ProgressCallback = (event: {
  stage: 'discovering' | 'capturing' | 'transforming' | 'finalizing';
  message: string;
  processedPages: number;
  totalPages: number;
}) => void;

export async function processUploadedDocument(params: {
  buffer: Buffer;
  originalName: string;
  courseTitle: string;
  ownerId: string;
  onProgress?: ProgressCallback;
}): Promise<FullCourseBundle> {
  const ext = path.extname(params.originalName).toLowerCase();
  const courseId = sanitizeDocId(`${params.courseTitle}-${crypto.randomBytes(3).toString('hex')}`, 'uploaded-course');
  const assetDir = safeResolveAssetDir(courseId);

  let sourceType: CourseSourceType = 'txt';
  interface ExtractedPage {
    title: string;
    chapterTitle: string;
    rawText: string;
    fullPageImageUrl?: string;
    captures: CapturedAsset[];
  }
  const pages: ExtractedPage[] = [];

  params.onProgress?.({
    stage: 'discovering',
    message: `Reading ${params.originalName} table of contents...`,
    processedPages: 0,
    totalPages: 1,
  });

  if (ext === '.pdf') {
    sourceType = 'pdf';
    const tmpPdf = path.join(os.tmpdir(), `atomize-${crypto.randomUUID()}.pdf`);
    fs.writeFileSync(tmpPdf, params.buffer);
    try {
      const parser = new PDFParse({ data: params.buffer });
      const textResult = await parser.getText();
      await parser.destroy();

      // Render crisp full-page PNG shots via Ghostscript (max 15 pages to stay responsive)
      const gsOutPattern = path.join(assetDir, 'page-%d.png');
      try {
        await execFileAsync(
          '/usr/bin/gs',
          ['-dNOPAUSE', '-dBATCH', '-dSAFER', '-sDEVICE=png16m', '-r120', '-dLastPage=15', `-sOutputFile=${gsOutPattern}`, tmpPdf],
          { timeout: 30000 }
        );
      } catch {
        // Proceed gracefully with extracted text if gs rendering skips a malformed PDF
      }

      const parsedPages = textResult.pages?.length ? textResult.pages : [{ num: 1, text: textResult.text || '' }];
      const limitedPages = parsedPages.slice(0, 15);
      for (let i = 0; i < limitedPages.length; i++) {
        const p = limitedPages[i];
        const pageImgName = `page-${i + 1}.png`;
        const pageImgPath = path.join(assetDir, pageImgName);
        const hasShot = fs.existsSync(pageImgPath);
        const raw = (p.text || '').replace(/\s+\n/g, '\n').trim();
        if (!raw && !hasShot) continue;
        const firstLine = raw.split('\n').find((l) => l.trim().length > 3)?.trim().slice(0, 80);
        pages.push({
          title: firstLine ? `Page ${i + 1}: ${firstLine}` : `Page ${i + 1}`,
          chapterTitle: params.courseTitle,
          rawText: raw || `Visual content from page ${i + 1}`,
          ...(hasShot ? { fullPageImageUrl: `/course-assets/${courseId}/${pageImgName}` } : {}),
          captures: [],
        });
      }
    } finally {
      if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf);
    }
  } else if (ext === '.docx') {
    sourceType = 'docx';
    const rawRes = await mammoth.extractRawText({ buffer: params.buffer });
    const sections = splitTextIntoTocSections(rawRes.value || '', params.courseTitle, 4500).slice(0, 15);
    for (const s of sections) {
      pages.push({
        title: s.title,
        chapterTitle: s.chapterTitle,
        rawText: s.content,
        captures: [],
      });
    }
  } else if (ext === '.md' || ext === '.txt') {
    sourceType = ext === '.md' ? 'md' : 'txt';
    const text = params.buffer.toString('utf8');
    const sections = splitTextIntoTocSections(text, params.courseTitle, 4500).slice(0, 15);
    for (const s of sections) {
      pages.push({
        title: s.title,
        chapterTitle: s.chapterTitle,
        rawText: s.content,
        captures: [],
      });
    }
  } else {
    throw new Error('Unsupported file type. Upload .pdf, .md, .txt, or .docx.');
  }

  if (pages.length === 0) {
    throw new Error('No readable text content was found in this document.');
  }

  const lessons: LessonData[] = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    params.onProgress?.({
      stage: 'transforming',
      message: `Processing page ${i + 1} of ${pages.length}: ${p.title}`,
      processedPages: i,
      totalPages: pages.length,
    });

    const structured = await generateStructuredLesson({
      title: p.title,
      chapterTitle: p.chapterTitle,
      rawText: p.rawText,
      captures: p.captures,
    });

    lessons.push({
      id: `${String(i + 1).padStart(2, '0')}-${sanitizeDocId(p.title, `lesson-${i + 1}`)}`,
      order: i,
      chapterTitle: p.chapterTitle,
      title: p.title,
      ...(p.fullPageImageUrl ? { fullPageImageUrl: p.fullPageImageUrl } : {}),
      rawText: p.rawText.slice(0, 20000),
      estimatedMinutes: structured.estimatedMinutes,
      learningObjectives: structured.learningObjectives,
      chunks: structured.chunks,
      quizPool: structured.quizPool,
      exercises: structured.exercises,
    });
  }

  const chapterMap = new Map<string, string[]>();
  for (const l of lessons) {
    const ids = chapterMap.get(l.chapterTitle) || [];
    ids.push(l.id);
    chapterMap.set(l.chapterTitle, ids);
  }
  const chapters: ChapterOutline[] = Array.from(chapterMap.entries()).map(([title, lessonIds], idx) => ({
    id: `chapter-${idx + 1}`,
    title,
    lessonIds,
  }));

  params.onProgress?.({
    stage: 'finalizing',
    message: 'All pages processed. Saving course to library...',
    processedPages: lessons.length,
    totalPages: lessons.length,
  });

  return {
    course: {
      id: courseId,
      ownerId: params.ownerId,
      title: params.courseTitle,
      subtitle: `${lessons.length} bite-sized lessons extracted from ${params.originalName}`,
      sourceType,
      coverImage: '/src/assets/images/upload_portal_visual_1797359818672.jpg',
      status: 'ready',
      totalPages: lessons.length,
      processedPages: lessons.length,
      chapters,
      createdAt: new Date().toISOString(),
    },
    lessons,
  };
}

const OPENSTAX_CHAPTER_PRESETS: Record<
  number,
  { chapterTitle: string; pages: Array<{ slug: string; title: string }> }
> = {
  1: {
    chapterTitle: 'Chapter 1: Essential Ideas',
    pages: [
      { slug: '1-introduction', title: '1.0 Introduction: Chemistry in Everyday Life' },
      { slug: '1-1-chemistry-in-context', title: '1.1 Chemistry in Context' },
      { slug: '1-2-phases-and-classification-of-matter', title: '1.2 Phases and Classification of Matter' },
      { slug: '1-3-physical-and-chemical-properties', title: '1.3 Physical and Chemical Properties' },
      { slug: '1-4-measurements', title: '1.4 Measurements' },
      { slug: '1-5-measurement-uncertainty-accuracy-and-precision', title: '1.5 Measurement Uncertainty, Accuracy, and Precision' },
      { slug: '1-6-mathematical-treatment-of-measurement-results', title: '1.6 Mathematical Treatment of Measurement Results' },
    ],
  },
  2: {
    chapterTitle: 'Chapter 2: Atoms, Molecules, and Ions',
    pages: [
      { slug: '2-introduction', title: '2.0 Introduction: Atoms, Molecules, and Ions' },
      { slug: '2-1-early-ideas-in-atomic-theory', title: '2.1 Early Ideas in Atomic Theory' },
      { slug: '2-2-evolution-of-atomic-theory', title: '2.2 Evolution of Atomic Theory' },
      { slug: '2-3-atomic-structure-and-symbolism', title: '2.3 Atomic Structure and Symbolism' },
      { slug: '2-4-chemical-formulas', title: '2.4 Chemical Formulas' },
      { slug: '2-5-the-periodic-table', title: '2.5 The Periodic Table' },
      { slug: '2-6-ionic-and-molecular-compounds', title: '2.6 Ionic and Molecular Compounds' },
      { slug: '2-7-chemical-nomenclature', title: '2.7 Chemical Nomenclature' },
    ],
  },
  3: {
    chapterTitle: 'Chapter 3: Composition of Substances and Solutions',
    pages: [
      { slug: '3-introduction', title: '3.0 Introduction: Composition of Substances and Solutions' },
      { slug: '3-1-formula-mass-and-the-mole-concept', title: '3.1 Formula Mass and the Mole Concept' },
      { slug: '3-2-determining-empirical-and-molecular-formulas', title: '3.2 Determining Empirical and Molecular Formulas' },
      { slug: '3-3-molarity', title: '3.3 Molarity' },
      { slug: '3-4-other-units-for-solution-concentrations', title: '3.4 Other Units for Solution Concentrations' },
    ],
  },
  4: {
    chapterTitle: 'Chapter 4: Stoichiometry of Chemical Reactions',
    pages: [
      { slug: '4-introduction', title: '4.0 Introduction: Stoichiometry of Chemical Reactions' },
      { slug: '4-1-writing-and-balancing-chemical-equations', title: '4.1 Writing and Balancing Chemical Equations' },
      { slug: '4-2-classifying-chemical-reactions', title: '4.2 Classifying Chemical Reactions' },
      { slug: '4-3-reaction-stoichiometry', title: '4.3 Reaction Stoichiometry' },
      { slug: '4-4-reaction-yields', title: '4.4 Reaction Yields' },
      { slug: '4-5-quantitative-chemical-analysis', title: '4.5 Quantitative Chemical Analysis' },
    ],
  },
  5: {
    chapterTitle: 'Chapter 5: Thermochemistry',
    pages: [
      { slug: '5-introduction', title: '5.0 Introduction: Thermochemistry' },
      { slug: '5-1-energy-basics', title: '5.1 Energy Basics' },
      { slug: '5-2-calorimetry', title: '5.2 Calorimetry' },
      { slug: '5-3-enthalpy', title: '5.3 Enthalpy' },
    ],
  },
};

export async function processOpenStaxLink(params: {
  url: string;
  chapterNumber?: number;
  ownerId: string;
  onProgress?: ProgressCallback;
}): Promise<FullCourseBundle> {
  const validation = validateOpenStaxUrl(params.url);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(validation.error || 'Invalid OpenStax URL.');
  }

  const bookSlug = validation.bookSlug || 'chemistry-2e';
  const bookTitle = formatBookSlugTitle(bookSlug);
  const chapterNum = Math.max(1, Number(params.chapterNumber) || 1);
  let targetTitle = `${bookTitle} — Chapter ${chapterNum}`;
  let targetPages: Array<{ slug: string; title: string; chapterTitle: string; url: string }> = [];

  if (validation.sectionSlug) {
    const cleanTitle = validation.sectionSlug
      .replace(/-/g, ' ')
      .replace(/^\d+\s+\d+\s+/, (m) => m.trim().replace(/\s+/, '.') + ' ');
    targetTitle = `${bookTitle} — ${cleanTitle}`;
    targetPages = [
      {
        slug: validation.sectionSlug,
        title: cleanTitle,
        chapterTitle: `${bookTitle} Selection`,
        url: validation.normalizedUrl,
      },
    ];
  } else if (bookSlug === 'chemistry-2e' && OPENSTAX_CHAPTER_PRESETS[chapterNum]) {
    targetTitle = `${bookTitle} — ${OPENSTAX_CHAPTER_PRESETS[chapterNum].chapterTitle}`;
    targetPages = OPENSTAX_CHAPTER_PRESETS[chapterNum].pages.map((p) => ({
      ...p,
      chapterTitle: OPENSTAX_CHAPTER_PRESETS[chapterNum].chapterTitle,
      url: `https://openstax.org/books/chemistry-2e/pages/${p.slug}`,
    }));
  }

  const courseId = sanitizeDocId(`openstax-${bookSlug}-ch${chapterNum}-${crypto.randomBytes(3).toString('hex')}`, 'openstax-course');
  const sessionId = `ingest-${crypto.randomBytes(4).toString('hex')}`;

  params.onProgress?.({
    stage: 'discovering',
    message: `Reading ${bookTitle} table of contents...`,
    processedPages: 0,
    totalPages: Math.max(1, targetPages.length),
  });

  const lessons: LessonData[] = [];
  try {
    const initialUrl = targetPages[0]?.url || `https://openstax.org/books/${bookSlug}/pages/preface`;
    await execFileAsync(
      'playwright-cli',
      [`-s=${sessionId}`, 'open', '--browser=chromium', initialUrl],
      { timeout: 30000 }
    );

    if (targetPages.length === 0) {
      const tocScript = `async (page) => {
        try { await page.getByRole("button", { name: "Reject All" }).click({ timeout: 1200 }); } catch {}
        await page.waitForSelector('a[href*="/pages/"]', { timeout: 15000 }).catch(() => {});
        const found = await page.evaluate(({ slug, ch }) => {
          const links = Array.from(document.querySelectorAll('a[href*="/books/' + slug + '/pages/"]'));
          const seen = new Set();
          const out = [];
          const re = new RegExp('^/books/' + slug + '/pages/(' + ch + '-[a-z0-9-]+)$', 'i');
          for (const a of links) {
            const href = new URL(a.href, window.location.origin).pathname;
            const m = href.match(re);
            if (!m || seen.has(m[1])) continue;
            seen.add(m[1]);
            const title = (a.textContent || m[1]).replace(/\\s+/g, ' ').trim();
            out.push({ slug: m[1], title, url: 'https://openstax.org' + href });
          }
          return out.slice(0, 10);
        }, { slug: ${JSON.stringify(bookSlug)}, ch: ${chapterNum} });
        return "ATOMIZE_TOC_START" + JSON.stringify(found) + "ATOMIZE_TOC_END";
      }`;
      const { stdout: tocOut } = await execFileAsync('playwright-cli', [`-s=${sessionId}`, 'run-code', tocScript], {
        timeout: 30000,
      });
      const tocMatch = tocOut.match(/ATOMIZE_TOC_START([\s\S]*?)ATOMIZE_TOC_END/);
      const tocLinks = tocMatch
        ? (JSON.parse(JSON.parse(`"${tocMatch[1]}"`)) as Array<{ slug: string; title: string; url: string }>)
        : [];
      if (tocLinks.length === 0) {
        throw new Error(
          `Could not locate Chapter ${chapterNum} pages automatically for "${bookTitle}". Try pasting a direct OpenStax section page URL (/books/${bookSlug}/pages/...).`
        );
      }
      targetPages = tocLinks.map((item) => ({
        ...item,
        chapterTitle: `Chapter ${chapterNum}`,
      }));
    }

    for (let i = 0; i < targetPages.length; i++) {
      const p = targetPages[i];
      const pageDir = safeResolveAssetDir(courseId, p.slug);
      const fullPageRel = `/course-assets/${courseId}/${sanitizeDocId(p.slug, 'page')}/fullpage.png`;
      const fullPageAbs = path.join(pageDir, 'fullpage.png');

      params.onProgress?.({
        stage: 'capturing',
        message: `Capturing full page & figures (${i + 1}/${targetPages.length}): ${p.title}`,
        processedPages: i,
        totalPages: targetPages.length,
      });

      const script = `async (page) => {
        try { await page.getByRole("button", { name: "Reject All" }).click({ timeout: 1200 }); } catch {}
        await page.goto(${JSON.stringify(p.url)}, { waitUntil: "domcontentloaded", timeout: 25000 });
        await page.waitForSelector("main p", { timeout: 15000 });
        await page.waitForTimeout(700);
        await page.screenshot({ path: ${JSON.stringify(fullPageAbs)}, fullPage: true });
        const meta = await page.evaluate(() => {
          const main = document.querySelector("main");
          if (!main) return { rawText: "", items: [] };
          const items = [];
          let capIdx = 0;
          for (const fig of main.querySelectorAll("figure")) {
            const img = fig.querySelector("img");
            if (!img || !img.src) continue;
            const id = "cap-fig-" + capIdx++;
            fig.setAttribute("data-atomize-cap", id);
            items.push({ id, kind: "figure", src: img.src, caption: (fig.querySelector("figcaption")?.textContent || img.alt || "Figure").replace(/\\s+/g, " ").trim().slice(0, 320) });
          }
          for (const eq of main.querySelectorAll('[data-type="equation"], mjx-container[display="true"]')) {
            if (eq.closest("figure") || eq.closest("[data-atomize-cap]")) continue;
            const rect = eq.getBoundingClientRect();
            if (rect.width < 20 || rect.height < 10) continue;
            const id = "cap-eq-" + capIdx++;
            eq.setAttribute("data-atomize-cap", id);
            items.push({ id, kind: "formula", caption: (eq.querySelector("math")?.textContent || eq.textContent || "Formula").replace(/\\s+/g, " ").trim().slice(0, 220) });
          }
          const lines = [];
          const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT);
          let node = walker.currentNode;
          while (node) {
            const el = node;
            if (el.hasAttribute("data-atomize-cap")) {
              lines.push("[CAPTURE:" + el.getAttribute("data-atomize-cap") + "]");
            } else if (["H2", "H3", "H4"].includes(el.tagName) && !el.closest("figure")) {
              const t = el.textContent?.replace(/\\s+/g, " ").trim();
              if (t && t.length > 1) lines.push("## " + t);
            } else if (el.tagName === "P" && !el.closest("figure") && !el.closest('[data-type="example"]')) {
              const t = el.textContent?.replace(/\\s+/g, " ").trim();
              if (t && t.length > 15) lines.push(t);
            } else if (el.getAttribute("data-type") === "example") {
              const t = el.textContent?.replace(/\\s+/g, " ").trim();
              if (t) lines.push("[EXAMPLE] " + t.slice(0, 1600));
            }
            node = walker.nextNode();
          }
          return { rawText: lines.join("\\n\\n"), items };
        });
        const eqPaths = [];
        for (const item of meta.items.filter(x => x.kind === "formula").slice(0, 5)) {
          const eqOut = ${JSON.stringify(pageDir)} + "/" + item.id + ".png";
          try {
            const loc = page.locator('[data-atomize-cap="' + item.id + '"]').first();
            await loc.scrollIntoViewIfNeeded({ timeout: 3000 });
            await loc.screenshot({ path: eqOut, timeout: 4000 });
            eqPaths.push(item.id);
          } catch {}
        }
        return "ATOMIZE_PAGE_START" + JSON.stringify({ ...meta, eqPaths }) + "ATOMIZE_PAGE_END";
      }`;

      const { stdout } = await execFileAsync('playwright-cli', [`-s=${sessionId}`, 'run-code', script], {
        timeout: 45000,
        maxBuffer: 5 * 1024 * 1024,
      });

      const match = stdout.match(/ATOMIZE_PAGE_START([\s\S]*?)ATOMIZE_PAGE_END/);
      const pageMeta = match
        ? (JSON.parse(JSON.parse(`"${match[1]}"`)) as {
            rawText: string;
            items: Array<{ id: string; kind: 'figure' | 'formula'; src?: string; caption: string }>;
            eqPaths: string[];
          })
        : { rawText: '', items: [], eqPaths: [] };

      const savedCaptures: CapturedAsset[] = [];
      for (const item of pageMeta.items) {
        if (item.kind === 'figure' && item.src) {
          try {
            const res = await fetch(item.src);
            if (res.ok) {
              const buf = Buffer.from(await res.arrayBuffer());
              const imgFile = `${item.id}.webp`;
              fs.writeFileSync(path.join(pageDir, imgFile), buf);
              savedCaptures.push({
                id: item.id,
                kind: 'figure',
                caption: item.caption,
                imageUrl: `/course-assets/${courseId}/${sanitizeDocId(p.slug, 'page')}/${imgFile}`,
              });
            }
          } catch {
            // skip individual broken figure
          }
        } else if (item.kind === 'formula' && pageMeta.eqPaths.includes(item.id)) {
          savedCaptures.push({
            id: item.id,
            kind: 'formula',
            caption: item.caption,
            imageUrl: `/course-assets/${courseId}/${sanitizeDocId(p.slug, 'page')}/${item.id}.png`,
          });
        }
      }

      params.onProgress?.({
        stage: 'transforming',
        message: `Creating bite-sized study cards & quiz (${i + 1}/${targetPages.length}): ${p.title}`,
        processedPages: i,
        totalPages: targetPages.length,
      });

      const structured = await generateStructuredLesson({
        title: p.title,
        chapterTitle: p.chapterTitle,
        rawText: pageMeta.rawText || `OpenStax ${bookTitle} section: ${p.title}`,
        captures: savedCaptures,
      });

      lessons.push({
        id: `${String(i + 1).padStart(2, '0')}-${sanitizeDocId(p.slug, `lesson-${i + 1}`)}`,
        order: i,
        chapterTitle: p.chapterTitle,
        title: p.title,
        sourceUrl: p.url,
        fullPageImageUrl: fullPageRel,
        rawText: pageMeta.rawText.slice(0, 20000),
        estimatedMinutes: structured.estimatedMinutes,
        learningObjectives: structured.learningObjectives,
        chunks: structured.chunks,
        quizPool: structured.quizPool,
        exercises: structured.exercises,
      });
    }
  } finally {
    try {
      await execFileAsync('playwright-cli', [`-s=${sessionId}`, 'close'], { timeout: 10000 });
    } catch {
      // ignore close errors
    }
  }

  // Enrich with real verbatim OpenStax Conceptual Questions, Problems & Exercises + Answer Key
  try {
    params.onProgress?.({
      stage: 'transforming',
      message: `Importing OpenStax Conceptual Questions & Problems & Exercises for Chapter ${chapterNum}...`,
      processedPages: lessons.length,
      totalPages: lessons.length,
    });
    const chapterExercises = await fetchOpenStaxChapterExercises({
      bookSlug,
      chapterNumber: chapterNum,
      downloadFigures: true,
      courseAssetSlug: courseId,
    });

    if (chapterExercises.length > 0) {
      const bySection = new Map<string, ParsedOpenStaxExercise[]>();
      for (const ex of chapterExercises) {
        if (!ex.sectionCode) continue;
        const arr = bySection.get(ex.sectionCode) || [];
        arr.push(ex);
        bySection.set(ex.sectionCode, arr);
      }

      const toSolve: ParsedOpenStaxExercise[] = [];
      for (const l of lessons) {
        const secCode = extractSectionCode(l.title) || extractSectionCode(l.id);
        if (!secCode) continue;
        for (const item of bySection.get(secCode) || []) {
          if (!item.officialAnswer) toSolve.push(item);
        }
      }

      const solvedMap = new Map<string, string>();
      for (let i = 0; i < toSolve.length; i += 10) {
        const chunk = toSolve.slice(i, i + 10);
        const solved = await solveExerciseBatchWithGemini({
          bookTitle,
          items: chunk.map((x) => ({ id: x.id, kind: x.kind, prompt: x.prompt })),
        }).catch(() => new Map<string, string>());
        for (const [k, v] of solved.entries()) solvedMap.set(k, v);
      }

      for (const l of lessons) {
        const secCode = extractSectionCode(l.title) || extractSectionCode(l.id);
        if (!secCode) continue;
        const matched = bySection.get(secCode) || [];
        if (matched.length > 0) {
          l.exercises = matched.map((item) =>
            toPracticeExercise(
              item,
              solvedMap.get(item.id) || `Review the core principles in ${l.title} and verify each step.`
            )
          );
        }
      }
    }
  } catch {
    // Keep generated lesson exercises cleanly if chapter exercise page is unavailable
  }

  const chapterMap = new Map<string, string[]>();
  for (const l of lessons) {
    const ids = chapterMap.get(l.chapterTitle) || [];
    ids.push(l.id);
    chapterMap.set(l.chapterTitle, ids);
  }
  const chapters: ChapterOutline[] = Array.from(chapterMap.entries()).map(([title, lessonIds], idx) => ({
    id: `chapter-${idx + 1}`,
    title,
    lessonIds,
  }));

  params.onProgress?.({
    stage: 'finalizing',
    message: 'All OpenStax pages processed. Saving course to database...',
    processedPages: lessons.length,
    totalPages: lessons.length,
  });

  return {
    course: {
      id: courseId,
      ownerId: params.ownerId,
      title: targetTitle,
      subtitle: `${lessons.length} OpenStax ${bookTitle} lessons captured with figures, formulas, and quizzes.`,
      sourceType: 'openstax',
      sourceUrl: validation.normalizedUrl,
      coverImage:
        bookSlug === 'chemistry-2e'
          ? '/src/assets/images/chemistry_course_cover_1797359817730.jpg'
          : '/src/assets/images/upload_portal_visual_1797359818672.jpg',
      status: 'ready',
      totalPages: lessons.length,
      processedPages: lessons.length,
      chapters,
      createdAt: new Date().toISOString(),
    },
    lessons,
  };
}

export async function generateFreshQuizWithGemini(params: {
  lessonTitle: string;
  rawText: string;
  count?: number;
  fallbackPool: QuizQuestion[];
}): Promise<QuizQuestion[]> {
  if (!process.env.GEMINI_API_KEY) {
    return params.fallbackPool;
  }
  const targetCount = Math.max(5, Math.min(10, Math.round(params.count || 6)));
  const quizSchema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            correctIndex: { type: 'integer' },
            explanation: { type: 'string' },
          },
          required: ['question', 'options', 'correctIndex', 'explanation'],
        },
      },
    },
    required: ['questions'],
  };

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: `Generate ${targetCount} fresh, randomized multiple-choice questions for "${params.lessonTitle}" grounded strictly in the provided text below. Vary question angles (definitions, formulas, worked examples, quantitative reasoning) and do NOT bring in facts outside this text.\n\n${params.rawText.slice(0, 9000)}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: quizSchema,
      },
      store: false,
    });
    const parsed = JSON.parse(interaction.output_text || '{}') as {
      questions?: Array<{ question: string; options: string[]; correctIndex: number; explanation: string }>;
    };
    if (!parsed.questions || parsed.questions.length === 0) {
      return params.fallbackPool;
    }
    return parsed.questions.slice(0, 10).map((q, idx) => ({
      id: `ai-q-${Date.now()}-${idx}`,
      question: q.question,
      options: (q.options || []).slice(0, 4),
      correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
      explanation: q.explanation,
    }));
  } catch {
    return params.fallbackPool;
  }
}
