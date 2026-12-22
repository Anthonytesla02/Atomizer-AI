import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type {
  CapturedAsset,
  ChapterOutline,
  FullCourseBundle,
  LessonChunk,
  LessonData,
  QuizQuestion,
} from '../src/types/course';

interface PhysicsPageSpec {
  chapter: string;
  slug: string;
  title: string;
}

const PHYSICS_PAGES: PhysicsPageSpec[] = [
  {
    chapter: 'Chapter 1: Introduction: The Nature of Science and Physics',
    slug: '1-introduction-to-science-and-the-realm-of-physics-physical-quantities-and-units',
    title: '1.0 Introduction: Science and the Realm of Physics',
  },
  {
    chapter: 'Chapter 1: Introduction: The Nature of Science and Physics',
    slug: '1-1-physics-an-introduction',
    title: '1.1 Physics: An Introduction',
  },
  {
    chapter: 'Chapter 1: Introduction: The Nature of Science and Physics',
    slug: '1-2-physical-quantities-and-units',
    title: '1.2 Physical Quantities and Units',
  },
  {
    chapter: 'Chapter 1: Introduction: The Nature of Science and Physics',
    slug: '1-3-accuracy-precision-and-significant-figures',
    title: '1.3 Accuracy, Precision, and Significant Figures',
  },
  {
    chapter: 'Chapter 1: Introduction: The Nature of Science and Physics',
    slug: '1-4-approximation',
    title: '1.4 Approximation',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-introduction-to-one-dimensional-kinematics',
    title: '2.0 Introduction to One-Dimensional Kinematics',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-1-displacement',
    title: '2.1 Displacement',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-2-vectors-scalars-and-coordinate-systems',
    title: '2.2 Vectors, Scalars, and Coordinate Systems',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-3-time-velocity-and-speed',
    title: '2.3 Time, Velocity, and Speed',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-4-acceleration',
    title: '2.4 Acceleration',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-5-motion-equations-for-constant-acceleration-in-one-dimension',
    title: '2.5 Motion Equations for Constant Acceleration in One Dimension',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-6-problem-solving-basics-for-one-dimensional-kinematics',
    title: '2.6 Problem-Solving Basics for One-Dimensional Kinematics',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-7-falling-objects',
    title: '2.7 Falling Objects',
  },
  {
    chapter: 'Chapter 2: Kinematics',
    slug: '2-8-graphical-analysis-of-one-dimensional-motion',
    title: '2.8 Graphical Analysis of One-Dimensional Motion',
  },
];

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
    .replace(/&divide;/gi, '÷')
    .replace(/&plusmn;/gi, '±')
    .replace(/&approx;/gi, '≈')
    .replace(/&Delta;|&delta;/g, (m) => (m === '&Delta;' ? 'Δ' : 'δ'))
    .replace(/&theta;/gi, 'θ')
    .replace(/&pi;/gi, 'π')
    .replace(/&mu;/gi, 'μ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|figcaption|section)>/gi, '\n\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractMainHtml(html: string): string {
  // OpenStax places the textbook body inside <div id="main-content" ...> or <main ...>
  const mainMatch =
    html.match(/<div[^>]*data-type="page"[^>]*>([\s\S]*?)<\/main>/i) ||
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  let body = mainMatch ? mainMatch[1] : html;
  // Trim trailing exercise/review sections if massive
  body = body.replace(/<section[^>]*class="[^"]*(problems-exercises|conceptual-questions|glossary|section-summary)[^"]*"[\s\S]*$/i, '');
  return body;
}

async function downloadFigure(url: string, destPath: string): Promise<boolean> {
  try {
    const absUrl = url.startsWith('//') ? `https:${url}` : url.startsWith('/') ? `https://openstax.org${url}` : url;
    if (!/^https:\/\/openstax\.org|^https:\/\/cnx\.org/.test(absUrl)) return false;
    const res = await fetch(absUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/1.0)' },
    });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.startsWith('image/') || contentType.includes('svg')) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4000 || buf.length > 4_000_000) return false;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, buf);
    return true;
  } catch {
    return false;
  }
}

async function fetchAndParsePage(spec: PhysicsPageSpec): Promise<{
  sourceUrl: string;
  rawText: string;
  captures: CapturedAsset[];
}> {
  const sourceUrl = `https://openstax.org/books/college-physics-2e/pages/${spec.slug}`;
  const res = await fetch(sourceUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/1.0)' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${sourceUrl}`);
  }
  const html = await res.text();
  const mainHtml = extractMainHtml(html);

  const captures: CapturedAsset[] = [];
  const figMatches = Array.from(mainHtml.matchAll(/<figure[\s\S]*?<\/figure>/gi));
  const outDir = path.resolve(process.cwd(), 'public', 'course-assets', 'college-physics-2e', spec.slug);

  let savedCount = 0;
  for (let i = 0; i < figMatches.length && savedCount < 2; i++) {
    const figHtml = figMatches[i][0];
    const imgMatch = figHtml.match(/<img[^>]+src="([^"]+)"[^>]*>/i);
    if (!imgMatch) continue;
    const src = decodeEntities(imgMatch[1]);
    if (src.includes('logo') || src.includes('icon') || src.includes('data:')) continue;
    const captionMatch = figHtml.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
    const altMatch = imgMatch[0].match(/alt="([^"]*)"/i);
    const caption = stripTags(captionMatch ? captionMatch[1] : altMatch ? altMatch[1] : spec.title)
      .replace(/\s+/g, ' ')
      .slice(0, 320);

    const ext = src.match(/\.(png|jpe?g|webp)/i)?.[1]?.toLowerCase() || 'jpg';
    const fileName = `cap-fig-${savedCount}.${ext === 'jpeg' ? 'jpg' : ext}`;
    const ok = await downloadFigure(src, path.join(outDir, fileName));
    if (ok) {
      captures.push({
        id: `cap-fig-${savedCount}`,
        kind: 'figure',
        imageUrl: `/course-assets/college-physics-2e/${spec.slug}/${fileName}`,
        caption: caption || `${spec.title} diagram`,
      });
      savedCount++;
    }
  }

  const rawText = stripTags(mainHtml).slice(0, 14000);
  if (rawText.length < 300) {
    throw new Error(`Parsed text too short (${rawText.length} chars) for ${spec.slug}`);
  }
  return { sourceUrl, rawText, captures };
}

async function callWithRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      const status =
        (err as { status?: number; statusCode?: number })?.status ??
        (err as { statusCode?: number })?.statusCode;
      if ((status === 429 || status === 503 || status === 500 || status === 502 || status === 504) && attempt < 4) {
        const waitMs = 10000 + attempt * 6000;
        console.log(`Transient ${status} on ${label}, retrying in ${waitMs / 1000}s...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Exhausted retries for ${label}`);
}

async function transformWithGemini(
  spec: PhysicsPageSpec,
  order: number,
  sourceUrl: string,
  rawText: string,
  captures: CapturedAsset[]
): Promise<LessonData> {
  const captureMap = new Map(captures.map((c) => [c.id, c]));

  const prompt = `Transform this OpenStax College Physics 2e textbook section into a crisp, bite-sized study lesson in clear, simple English while keeping EVERY core physics definition, SI unit, equation, sign convention, and worked example accurate.

Section Title: ${spec.title}
Chapter: ${spec.chapter}
Available Captured Figures (assign matching IDs into captureIds of the exact chunk where they belong):
${captures.map((c) => `- ${c.id} (${c.kind}): ${c.caption}`).join('\n') || 'None'}

Source Content:
${rawText.slice(0, 11500)}

Requirements:
1. Break the lesson into 3 to 5 focused, bite-sized chunks following the natural order of the textbook section.
2. Each chunk must have:
   - heading: clear, short title
   - simpleExplanation: 2-4 plain-English sentences explaining the idea clearly without losing core facts
   - coreDetails: 2-4 crisp takeaway bullets preserving definitions, laws, units, significant-figure rules, or kinematic sign conventions
   - formulaText: readable equation/formula if applicable (use Unicode symbols like Δ, v₀, a, t, m/s², ²), empty string if none
   - exampleTitle & exampleWalkthrough: step-by-step worked numerical/conceptual example when the source has one (empty strings if none)
   - captureIds: array of capture IDs from the list above belonging specifically in this chunk
3. Generate quizPool with 6 distinct multiple-choice questions testing understanding and calculation for this exact section. Each question must have 4 concise options, correctIndex (0-3), and a clear 1-2 sentence explanation.`;

  const interaction = await callWithRetry(
    () =>
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are an expert physics educator who turns OpenStax College Physics 2e textbook sections into crisp, accurate, bite-sized study cards in simple English without omitting equations, SI units, sign conventions, or worked examples.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: lessonSchema,
        },
        store: false,
      }),
    spec.slug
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
      id: `${spec.slug}-chunk-${idx + 1}`,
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
    for (const cap of captures) {
      if (!usedCaptureIds.has(cap.id)) {
        chunks[0].captures.push(cap);
      }
    }
  }

  const quizPool: QuizQuestion[] = (parsed.quizPool || []).map((q, idx) => ({
    id: `${spec.slug}-q-${idx + 1}`,
    question: q.question,
    options: (q.options || []).slice(0, 4),
    correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
    explanation: q.explanation,
  }));

  return {
    id: `${String(order + 1).padStart(2, '0')}-${spec.slug.slice(0, 48)}`,
    order,
    chapterTitle: spec.chapter,
    title: spec.title,
    sourceUrl,
    ...(captures[0]?.imageUrl ? { fullPageImageUrl: captures[0].imageUrl } : {}),
    rawText: rawText.slice(0, 10000),
    estimatedMinutes: Math.max(4, Math.min(14, Number(parsed.estimatedMinutes) || 7)),
    learningObjectives: (parsed.learningObjectives || []).slice(0, 5),
    chunks,
    quizPool,
  };
}

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not set.');
  }

  const partialPath = 'scripts/physics-partial.json';
  const existing: Record<string, LessonData> = fs.existsSync(partialPath)
    ? JSON.parse(fs.readFileSync(partialPath, 'utf8'))
    : {};

  console.log(`Processing ${PHYSICS_PAGES.length} OpenStax College Physics 2e lessons (cached: ${Object.keys(existing).length})...`);

  const lessons: LessonData[] = new Array(PHYSICS_PAGES.length);
  const concurrency = 2;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < PHYSICS_PAGES.length) {
      const i = nextIdx++;
      const spec = PHYSICS_PAGES[i];
      if (existing[spec.slug]) {
        console.log(`[${i + 1}/${PHYSICS_PAGES.length}] Cached: ${spec.title}`);
        lessons[i] = existing[spec.slug];
        continue;
      }
      console.log(`[${i + 1}/${PHYSICS_PAGES.length}] Fetching & transforming ${spec.title}...`);
      const { sourceUrl, rawText, captures } = await fetchAndParsePage(spec);
      const lesson = await transformWithGemini(spec, i, sourceUrl, rawText, captures);
      existing[spec.slug] = lesson;
      fs.writeFileSync(partialPath, JSON.stringify(existing, null, 2));
      lessons[i] = lesson;
      console.log(`[${i + 1}/${PHYSICS_PAGES.length}] Done: ${spec.title} (${lesson.chunks.length} chunks, ${lesson.quizPool.length} quiz Qs, ${captures.length} figs)`);
      await sleep(1500);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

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
      id: 'openstax-college-physics-2e',
      ownerId: 'system',
      title: 'College Physics 2e (OpenStax)',
      subtitle:
        'Chapters 1 & 2: Physical Quantities, Units, Significant Figures, Approximation & One-Dimensional Kinematics.',
      sourceType: 'openstax',
      sourceUrl: 'https://openstax.org/details/books/college-physics-2e',
      coverImage: '/src/assets/images/college_physics_cover_1797959043643.jpg',
      status: 'ready',
      totalPages: lessons.length,
      processedPages: lessons.length,
      chapters,
      createdAt: new Date().toISOString(),
    },
    lessons,
  };

  fs.mkdirSync('src/data', { recursive: true });
  fs.writeFileSync('src/data/collegePhysics2e.json', JSON.stringify(bundle, null, 2));
  console.log(`Successfully generated src/data/collegePhysics2e.json with ${lessons.length} lessons across ${chapters.length} chapters!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
