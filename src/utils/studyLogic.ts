import type {
  ActiveQuizQuestion,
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

export interface OpenStaxValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  bookSlug?: string;
  sectionSlug?: string;
  error?: string;
}

/**
 * Validates that a user-submitted link points to an allowed OpenStax HTTPS URL
 * (specifically openstax.org, defaulting/focusing on Chemistry 2e).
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
      error: 'Link uploads are scoped to openstax.org (such as Chemistry 2e).',
    };
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  if (path === '/details/books/chemistry-2e' || path === '/books/chemistry-2e') {
    return {
      valid: true,
      normalizedUrl: 'https://openstax.org/details/books/chemistry-2e',
      bookSlug: 'chemistry-2e',
    };
  }
  const pageMatch = path.match(/^\/books\/([a-z0-9-]+)\/pages\/([a-z0-9-]+)$/i);
  if (pageMatch) {
    return {
      valid: true,
      normalizedUrl: `https://openstax.org/books/${pageMatch[1]}/pages/${pageMatch[2]}`,
      bookSlug: pageMatch[1],
      sectionSlug: pageMatch[2],
    };
  }
  const detailsMatch = path.match(/^\/details\/books\/([a-z0-9-]+)$/i);
  if (detailsMatch) {
    return {
      valid: true,
      normalizedUrl: `https://openstax.org/details/books/${detailsMatch[1]}`,
      bookSlug: detailsMatch[1],
    };
  }
  return {
    valid: false,
    error: 'Please provide an OpenStax book details or section page URL (e.g. https://openstax.org/details/books/chemistry-2e).',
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
