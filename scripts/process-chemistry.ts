import 'dotenv/config';
import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import type {
  CapturedAsset,
  ChapterOutline,
  FullCourseBundle,
  LessonChunk,
  LessonData,
  QuizQuestion,
} from '../src/types/course';

interface RawCapture {
  id: string;
  kind: 'figure' | 'formula';
  caption: string;
  imageUrl: string;
}

interface RawBlock {
  type: 'heading' | 'paragraph' | 'example' | 'table' | 'capture';
  text?: string;
  id?: string;
}

interface RawPage {
  chapter: string;
  slug: string;
  title: string;
  sourceUrl: string;
  fullPageImageUrl: string;
  captures: RawCapture[];
  blocks: RawBlock[];
}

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

async function callWithRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      const status = (err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode;
      if ((status === 429 || status === 503 || status === 500 || status === 502 || status === 504) && attempt < 5) {
        const waitMs = status === 503 ? 20000 + attempt * 5000 : 12000 + attempt * 5000;
        console.log(`Transient ${status} on ${label}, retrying in ${waitMs / 1000}s...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Exhausted retries for ${label}`);
}

async function transformPageWithGemini(raw: RawPage, order: number): Promise<LessonData> {
  const captureMap = new Map<string, CapturedAsset>(
    raw.captures.map((c) => [c.id, { id: c.id, kind: c.kind, imageUrl: c.imageUrl, caption: c.caption }])
  );

  const structuredSource = raw.blocks
    .map((b) => {
      if (b.type === 'capture' && b.id) {
        const cap = captureMap.get(b.id);
        return cap ? `[CAPTURE:${cap.id} (${cap.kind}) - ${cap.caption}]` : '';
      }
      return `[${b.type.toUpperCase()}] ${b.text ?? ''}`;
    })
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 12000);

  const rawTextOnly = raw.blocks
    .filter((b) => b.type !== 'capture' && b.text)
    .map((b) => b.text)
    .join('\n\n')
    .slice(0, 10000);

  const prompt = `Transform this textbook section into a bite-sized study lesson in clear, simple English while keeping EVERY core scientific detail, definition, formula, unit, and worked example accurate.

Section Title: ${raw.title}
Chapter: ${raw.chapter}
Available Captured Visuals/Formulas (insert EVERY relevant captureId into the exact chunk where it belongs using captureIds):
${raw.captures.map((c) => `- ${c.id} (${c.kind}): ${c.caption}`).join('\n') || 'None'}

Source Content:
${structuredSource}

Requirements:
1. Break the lesson into 3 to 5 focused, bite-sized chunks following the natural order of the text.
2. Each chunk must have:
   - heading: clear, short title
   - simpleExplanation: 2-4 plain-English sentences explaining the idea clearly without losing core facts
   - coreDetails: 2-4 crisp takeaway bullets preserving definitions, laws, units, and exact distinctions
   - formulaText: equation/formula in readable form if applicable (empty string if none)
   - exampleTitle & exampleWalkthrough: step-by-step worked example when the source has one (empty strings if none)
   - captureIds: array of capture IDs (from the list above) belonging specifically in this chunk.
3. Generate quizPool with 6 distinct multiple-choice questions testing understanding of this specific lesson. Each question must have 4 concise options, correctIndex (0-3), and a clear 1-2 sentence explanation.`;

  const interaction = await callWithRetry(
    () =>
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are an expert chemistry educator who turns dense textbook pages into crisp, accurate, bite-sized study cards in simple English without omitting formulas, laws, or worked examples.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: lessonSchema,
        },
        store: false,
      }),
    raw.slug
  );

  const parsed = JSON.parse(interaction.output_text || '{}') as {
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
  };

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
      id: `${raw.slug}-chunk-${idx + 1}`,
      heading: c.heading,
      simpleExplanation: c.simpleExplanation,
      coreDetails: c.coreDetails || [],
      ...(c.formulaText ? { formulaText: c.formulaText } : {}),
      ...(c.exampleTitle ? { exampleTitle: c.exampleTitle } : {}),
      ...(c.exampleWalkthrough ? { exampleWalkthrough: c.exampleWalkthrough } : {}),
      captures: matchedCaptures,
    };
  });

  if (chunks.length > 0) {
    for (const cap of raw.captures) {
      if (!usedCaptureIds.has(cap.id)) {
        chunks[chunks.length - 1].captures.push(cap);
      }
    }
  }

  const quizPool: QuizQuestion[] = (parsed.quizPool || []).map((q, idx) => ({
    id: `${raw.slug}-q-${idx + 1}`,
    question: q.question,
    options: (q.options || []).slice(0, 4),
    correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
    explanation: q.explanation,
  }));

  return {
    id: `${String(order + 1).padStart(2, '0')}-${raw.slug}`,
    order,
    chapterTitle: raw.chapter,
    title: raw.title,
    sourceUrl: raw.sourceUrl,
    fullPageImageUrl: raw.fullPageImageUrl,
    rawText: rawTextOnly,
    estimatedMinutes: Math.max(3, Math.min(15, Number(parsed.estimatedMinutes) || 6)),
    learningObjectives: (parsed.learningObjectives || []).slice(0, 5),
    chunks,
    quizPool,
  };
}

async function main() {
  const rawPages: RawPage[] = JSON.parse(fs.readFileSync('scripts/chemistry-raw.json', 'utf8'));
  const partialPath = 'scripts/chemistry-partial.json';
  const existing: Record<string, LessonData> = fs.existsSync(partialPath)
    ? JSON.parse(fs.readFileSync(partialPath, 'utf8'))
    : {};

  console.log(`Processing ${rawPages.length} OpenStax Chemistry 2e lessons (cached: ${Object.keys(existing).length})...`);

  const lessons: LessonData[] = [];
  for (let i = 0; i < rawPages.length; i++) {
    const raw = rawPages[i];
    if (existing[raw.slug]) {
      console.log(`[${i + 1}/${rawPages.length}] Loaded from cache: ${raw.title}`);
      lessons.push(existing[raw.slug]);
      continue;
    }
    console.log(`[${i + 1}/${rawPages.length}] Calling Gemini for ${raw.title}...`);
    const lesson = await transformPageWithGemini(raw, i);
    existing[raw.slug] = lesson;
    fs.writeFileSync(partialPath, JSON.stringify(existing, null, 2));
    lessons.push(lesson);
    if (i < rawPages.length - 1) {
      await sleep(3000);
    }
  }

  const chapterMap = new Map<string, string[]>();
  for (const l of lessons) {
    const list = chapterMap.get(l.chapterTitle) || [];
    list.push(l.id);
    chapterMap.set(l.chapterTitle, list);
  }

  const chapters: ChapterOutline[] = Array.from(chapterMap.entries()).map(([title, lessonIds], idx) => ({
    id: `chapter-${idx + 1}`,
    title,
    lessonIds,
  }));

  const bundle: FullCourseBundle = {
    course: {
      id: 'openstax-chemistry-2e',
      ownerId: 'system',
      title: 'Chemistry 2e (OpenStax)',
      subtitle:
        'Chapters 1 & 2: Essential Ideas, Classification of Matter, Measurements, Atomic Theory & Chemical Formulas.',
      sourceType: 'openstax',
      sourceUrl: 'https://openstax.org/details/books/chemistry-2e',
      coverImage: '/src/assets/images/chemistry_course_cover_1797359817730.jpg',
      status: 'ready',
      totalPages: lessons.length,
      processedPages: lessons.length,
      chapters,
      createdAt: new Date().toISOString(),
    },
    lessons,
  };

  fs.mkdirSync('src/data', { recursive: true });
  fs.writeFileSync('src/data/chemistry2e.json', JSON.stringify(bundle, null, 2));
  console.log('Successfully generated src/data/chemistry2e.json with', lessons.length, 'lessons!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
