import type {
  ActiveQuizQuestion,
  ChapterOutline,
  FullCourseBundle,
  LessonChunk,
  LessonData,
  LessonQuizResult,
  QuizQuestion,
} from '../types/course';

export const QUIZ_PASS_THRESHOLD = 70;
export const DEFAULT_QUIZ_QUESTION_COUNT = 5;

export function sanitizeDocId(raw: string, fallback = 'item'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

export function formatBookSlugTitle(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => (/^\d+e$/i.test(part) ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
}

export interface OpenStaxValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  bookSlug?: string;
  sectionSlug?: string;
  error?: string;
}

/**
 * Validates that a user-submitted link points to an allowed OpenStax HTTPS URL.
 */
export function validateOpenStaxUrl(rawUrl: string): OpenStaxValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter an OpenStax URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Please enter a valid URL starting with https://.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only HTTPS OpenStax URLs are supported.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'openstax.org' && host !== 'www.openstax.org') {
    return {
      valid: false,
      error: 'Link imports only support openstax.org textbook or section URLs.',
    };
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  const pageMatch = path.match(/^\/books\/([a-z0-9-]+)\/pages\/([a-z0-9-]+)$/i);
  if (pageMatch) {
    return {
      valid: true,
      normalizedUrl: `https://openstax.org/books/${pageMatch[1]}/pages/${pageMatch[2]}`,
      bookSlug: pageMatch[1],
      sectionSlug: pageMatch[2],
    };
  }
  const bookOrDetailsMatch = path.match(/^\/(?:details\/)?books\/([a-z0-9-]+)$/i);
  if (bookOrDetailsMatch) {
    return {
      valid: true,
      normalizedUrl: `https://openstax.org/details/books/${bookOrDetailsMatch[1]}`,
      bookSlug: bookOrDetailsMatch[1],
    };
  }
  return {
    valid: false,
    error: 'Please provide an OpenStax book URL (e.g. https://openstax.org/details/books/biology-2e) or section page URL.',
  };
}

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Picks up to `count` questions from the pool in random order and randomizes
 * answer option positions while preserving the correctIndex mapping.
 */
export function shuffleQuizForAttempt(
  pool: QuizQuestion[],
  count: number = DEFAULT_QUIZ_QUESTION_COUNT,
  rng: () => number = Math.random
): ActiveQuizQuestion[] {
  if (!pool || pool.length === 0) return [];
  const selected = shuffleArray(pool, rng).slice(0, Math.min(count, pool.length));
  return selected.map((q) => {
    const indexedOptions = q.options.map((text, origIdx) => ({
      text,
      isCorrect: origIdx === q.correctIndex,
    }));
    const shuffledOptions = shuffleArray(indexedOptions, rng);
    const nextCorrectIndex = shuffledOptions.findIndex((o) => o.isCorrect);
    return {
      id: q.id,
      question: q.question,
      options: shuffledOptions.map((o) => o.text),
      correctIndex: nextCorrectIndex >= 0 ? nextCorrectIndex : 0,
      explanation: q.explanation,
    };
  });
}

export interface QuizGradeReport {
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  resultsByQuestion: Array<{
    questionId: string;
    selectedIndex: number;
    correctIndex: number;
    isCorrect: boolean;
  }>;
}

export function gradeQuizAttempt(
  questions: ActiveQuizQuestion[],
  selectedIndices: number[],
  passingThreshold: number = QUIZ_PASS_THRESHOLD
): QuizGradeReport {
  const total = questions.length;
  if (total === 0) {
    return { score: 0, total: 0, percentage: 0, passed: false, resultsByQuestion: [] };
  }
  let score = 0;
  const resultsByQuestion = questions.map((q, idx) => {
    const selectedIndex = selectedIndices[idx] ?? -1;
    const isCorrect = selectedIndex === q.correctIndex;
    if (isCorrect) score += 1;
    return {
      questionId: q.id,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
    };
  });
  const percentage = Math.round((score / total) * 100);
  return {
    score,
    total,
    percentage,
    passed: percentage >= passingThreshold,
    resultsByQuestion,
  };
}

/**
 * Enforces sequential TOC topic gating:
 * Lesson 0 is always unlocked; Lesson i (i > 0) unlocks only after Lesson i - 1 is passed.
 */
export function isLessonUnlocked(
  lessonIndex: number,
  orderedLessons: Pick<LessonData, 'id'>[],
  completedLessonIds: string[]
): boolean {
  if (lessonIndex <= 0) return true;
  const previousLesson = orderedLessons[lessonIndex - 1];
  if (!previousLesson) return false;
  return completedLessonIds.includes(previousLesson.id);
}

export function calculateCourseProgress(
  orderedLessons: Pick<LessonData, 'id'>[],
  completedLessonIds: string[]
): { completedCount: number; totalCount: number; percentage: number } {
  const totalCount = orderedLessons.length;
  if (totalCount === 0) {
    return { completedCount: 0, totalCount: 0, percentage: 0 };
  }
  const completedSet = new Set(completedLessonIds);
  const completedCount = orderedLessons.filter((l) => completedSet.has(l.id)).length;
  return {
    completedCount,
    totalCount,
    percentage: Math.round((completedCount / totalCount) * 100),
  };
}

export function formatQuizResultRecord(report: QuizGradeReport, nowIso: string): LessonQuizResult {
  return {
    score: report.score,
    total: report.total,
    percentage: report.percentage,
    passed: report.passed,
    completedAt: nowIso,
  };
}

export interface TextSection {
  title: string;
  chapterTitle: string;
  content: string;
}

/**
 * Splits Markdown or plain text documents into ordered TOC sections while
 * keeping section sizes bounded for crisp bite-sized AI processing.
 */
export function splitTextIntoTocSections(
  rawText: string,
  fallbackTitle: string,
  maxCharsPerSection = 4500
): TextSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const sections: TextSection[] = [];
  let currentChapter = fallbackTitle;
  let currentTitle = 'Introduction';
  let buffer: string[] = [];

  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text.length < 30) {
      buffer = [];
      return;
    }
    if (text.length <= maxCharsPerSection) {
      sections.push({ title: currentTitle, chapterTitle: currentChapter, content: text });
    } else {
      const paragraphs = text.split(/\n{2,}/);
      let chunk = '';
      let part = 1;
      for (const p of paragraphs) {
        if ((chunk + '\n\n' + p).length > maxCharsPerSection && chunk.trim().length > 0) {
          sections.push({
            title: part === 1 ? currentTitle : `${currentTitle} (Part ${part})`,
            chapterTitle: currentChapter,
            content: chunk.trim(),
          });
          part += 1;
          chunk = p;
        } else {
          chunk = chunk ? `${chunk}\n\n${p}` : p;
        }
      }
      if (chunk.trim()) {
        sections.push({
          title: part === 1 ? currentTitle : `${currentTitle} (Part ${part})`,
          chapterTitle: currentChapter,
          content: chunk.trim(),
        });
      }
    }
    buffer = [];
  };

  for (const line of lines) {
    const h1 = line.match(/^#\s+(.+)$/);
    const h2 = line.match(/^#{2,3}\s+(.+)$/);
    if (h1) {
      flush();
      currentChapter = h1[1].trim();
      currentTitle = h1[1].trim();
    } else if (h2) {
      flush();
      currentTitle = h2[1].trim();
    } else {
      buffer.push(line);
    }
  }
  flush();

  if (sections.length === 0) {
    return [{ title: fallbackTitle, chapterTitle: fallbackTitle, content: normalized.slice(0, maxCharsPerSection) }];
  }
  return sections;
}

/**
 * Builds a complete, Firestore-compliant FullCourseBundle locally from Markdown or plain text
 * when running in an offline or standalone mobile APK without a connected processing backend.
 */
export function buildLocalTextCourseBundle(params: {
  courseTitle: string;
  rawText: string;
  fileName: string;
  sourceType: 'md' | 'txt';
  ownerId: string;
}): FullCourseBundle {
  const cleanTitle = params.courseTitle.trim() || params.fileName.replace(/\.[^.]+$/, '') || 'My Course';
  const sections = splitTextIntoTocSections(params.rawText, cleanTitle, 4200).slice(0, 15);
  if (sections.length === 0) {
    throw new Error('No readable text content was found in this document.');
  }

  const courseId = sanitizeDocId(
    `${cleanTitle}-${Date.now().toString(36).slice(-5)}`,
    'uploaded-course'
  );

  const lessons: LessonData[] = sections.map((sec, idx) => {
    const paragraphs = sec.content
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length > 10);

    const sentences = sec.content
      .replace(/\n+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 20 && s.length <= 240);

    const chunks: LessonChunk[] = [];
    const groupSize = Math.max(1, Math.ceil(paragraphs.length / 3));
    for (let g = 0; g < Math.min(3, paragraphs.length || 1); g++) {
      const slice = paragraphs.slice(g * groupSize, (g + 1) * groupSize);
      const body = slice.join(' ') || sec.content.slice(0, 600);
      const localSentences = body
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 15);
      const formulaLine = slice.find((line) => /[=×÷∑Δ∫]|->/.test(line) && line.length <= 140);

      chunks.push({
        id: `${sanitizeDocId(sec.title, `lesson-${idx + 1}`)}-chunk-${g + 1}`,
        heading: g === 0 ? `Core Idea: ${sec.title}` : `${sec.title} · Part ${g + 1}`,
        simpleExplanation: localSentences.slice(0, 3).join(' ') || body.slice(0, 380),
        coreDetails: localSentences.slice(1, 5).map((s) => s.slice(0, 200)),
        ...(formulaLine ? { formulaText: formulaLine } : {}),
        captures: [],
      });
    }

    const otherTitles = sections
      .map((s) => s.title)
      .filter((t) => t !== sec.title);

    const poolSource = sentences.length > 0 ? sentences : [sec.content.slice(0, 180)];
    const quizPool: QuizQuestion[] = Array.from({ length: Math.min(5, Math.max(3, poolSource.length)) }, (_, qIdx) => {
      const targetSentence = poolSource[qIdx % poolSource.length];
      const distractors = [
        otherTitles[0]
          ? `It primarily describes concepts covered later under "${otherTitles[0]}".`
          : 'It states that this topic has no measurable relationship or core rule.',
        'It reverses the main cause-and-effect rule presented in this section.',
        'It replaces the lesson definition with an unrelated administrative note.',
      ];
      return {
        id: `${sanitizeDocId(sec.title, `lesson-${idx + 1}`)}-q-${qIdx + 1}`,
        question: `Which statement accurately reflects "${sec.title}"?`,
        options: [targetSentence, ...distractors],
        correctIndex: 0,
        explanation: `From "${sec.title}": ${targetSentence}`,
      };
    });

    const lessonId = `${String(idx + 1).padStart(2, '0')}-${sanitizeDocId(sec.title, `lesson-${idx + 1}`)}`;
    return {
      id: lessonId,
      order: idx,
      chapterTitle: sec.chapterTitle,
      title: sec.title,
      rawText: sec.content.slice(0, 20000),
      estimatedMinutes: Math.max(3, Math.min(15, Math.ceil(sec.content.length / 800))),
      learningObjectives: sentences.slice(0, 3).map((s) => s.slice(0, 140)),
      chunks,
      quizPool,
    };
  });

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

  return {
    course: {
      id: courseId,
      ownerId: params.ownerId,
      title: cleanTitle,
      subtitle: `${lessons.length} bite-sized lessons structured from ${params.fileName}`,
      sourceType: params.sourceType,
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
