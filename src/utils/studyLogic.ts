import type {
  ActiveQuizQuestion,
  ChapterOutline,
  CourseProgress,
  CourseRecord,
  ExerciseSubmissionRecord,
  FullCourseBundle,
  LessonChunk,
  LessonData,
  LessonQuizResult,
  PracticeExercise,
  QuizQuestion,
} from '../types/course';

export const QUIZ_PASS_THRESHOLD = 70;
export const DEFAULT_QUIZ_QUESTION_COUNT = 5;
export const INACTIVITY_TIMEOUT_DAYS = 7;
export const INACTIVITY_TIMEOUT_MS = INACTIVITY_TIMEOUT_DAYS * 24 * 60 * 60 * 1000;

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

    const exercises: PracticeExercise[] = poolSource.slice(0, 3).map((sentence, exIdx) => ({
      id: `${sanitizeDocId(sec.title, `lesson-${idx + 1}`)}-ex-${exIdx + 1}`,
      number: String(exIdx + 1),
      kind: 'conceptual',
      prompt: `In your own words, explain the following idea from "${sec.title}": ${sentence.replace(/[.!?]+$/, '')}?`,
      referenceAnswer: sentence,
      answerSource: 'ai-solved',
    }));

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
      exercises,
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

/**
 * Checks whether a persisted user session has exceeded the allowed inactivity window.
 */
export function isSessionExpired(
  lastActiveMs: number | null | undefined,
  nowMs: number,
  timeoutMs: number = INACTIVITY_TIMEOUT_MS
): boolean {
  if (lastActiveMs == null || !Number.isFinite(lastActiveMs) || lastActiveMs <= 0) {
    return false;
  }
  return nowMs - lastActiveMs > timeoutMs;
}

export interface StudyAttemptEvent {
  id: string;
  courseId: string;
  courseTitle: string;
  lessonId: string;
  lessonTitle: string;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  estimatedMinutes?: number;
  timestamp: string;
}

export interface DailyActivityPoint {
  dateKey: string;
  label: string;
  attempts: number;
  passed: number;
  avgScorePct: number;
}

export interface CourseMetricRow {
  courseId: string;
  title: string;
  sourceType: CourseRecord['sourceType'];
  lessonsPassed: number;
  totalLessons: number;
  completionPct: number;
  avgQuizPct: number | null;
  attemptsCount: number;
  lastStudiedAt: string | null;
}

export interface LearningMetricsSummary {
  totalCourses: number;
  completedCourses: number;
  totalLessons: number;
  lessonsPassed: number;
  modulesPassed: number;
  overallCompletionPct: number;
  totalQuizAttempts: number;
  passedAttempts: number;
  passRatePct: number;
  averageScorePct: number;
  bestScorePct: number;
  estimatedStudyMinutes: number;
  currentStreakDays: number;
  dailyActivity: DailyActivityPoint[];
  courseBreakdowns: CourseMetricRow[];
  recentAttempts: StudyAttemptEvent[];
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeLearningMetrics(params: {
  courses: CourseRecord[];
  lessonsByCourse: Record<string, LessonData[]>;
  progressMap: Record<string, CourseProgress>;
  attemptHistory: StudyAttemptEvent[];
  now?: Date;
}): LearningMetricsSummary {
  const now = params.now || new Date();
  const courseMap = new Map(params.courses.map((c) => [c.id, c]));

  let totalLessons = 0;
  let lessonsPassed = 0;
  let modulesPassed = 0;
  let completedCourses = 0;
  let estimatedStudyMinutes = 0;

  // Merge recorded attempt history with any persisted passed quizResults from Firestore
  const mergedAttempts: StudyAttemptEvent[] = [...params.attemptHistory];
  const seenKeys = new Set(
    mergedAttempts.map((a) => `${a.courseId}:${a.lessonId}:${a.timestamp}`)
  );

  for (const course of params.courses) {
    const lessons = params.lessonsByCourse[course.id] || [];
    const lessonMap = new Map(lessons.map((l) => [l.id, l]));
    const courseTotal = lessons.length > 0 ? lessons.length : Math.max(0, course.totalPages || 0);
    const prog = params.progressMap[course.id];
    const completedSet = new Set(prog?.completedLessonIds || []);
    const coursePassedCount =
      lessons.length > 0
        ? lessons.filter((l) => completedSet.has(l.id)).length
        : Math.min(courseTotal, completedSet.size);

    totalLessons += courseTotal;
    lessonsPassed += coursePassedCount;
    if (courseTotal > 0 && coursePassedCount >= courseTotal) {
      completedCourses += 1;
    }

    for (const lid of completedSet) {
      const lessonObj = lessonMap.get(lid);
      estimatedStudyMinutes += lessonObj?.estimatedMinutes || 6;
    }

    const completedModuleSet = new Set(prog?.completedModuleIds || []);
    modulesPassed += completedModuleSet.size;
    // Credit modest reading/study time for completed modules belonging to unfinished lessons
    if (completedModuleSet.size > 0 && coursePassedCount < courseTotal) {
      estimatedStudyMinutes += Math.min(completedModuleSet.size, 60) * 4;
    }

    if (prog?.quizResults) {
      for (const [lessonId, res] of Object.entries(prog.quizResults)) {
        const ts = res.completedAt || prog.updatedAt || now.toISOString();
        const dedupeKey = `${course.id}:${lessonId}:${ts}`;
        if (!seenKeys.has(dedupeKey)) {
          const alreadyHasMatchingScore = mergedAttempts.some(
            (a) =>
              a.courseId === course.id &&
              a.lessonId === lessonId &&
              a.percentage === res.percentage &&
              a.passed === res.passed
          );
          if (!alreadyHasMatchingScore) {
            const lessonObj = lessonMap.get(lessonId);
            mergedAttempts.push({
              id: `synced-${course.id}-${lessonId}`,
              courseId: course.id,
              courseTitle: course.title,
              lessonId,
              lessonTitle: lessonObj?.title || lessonId,
              score: res.score,
              total: res.total,
              percentage: res.percentage,
              passed: res.passed,
              timestamp: ts,
            });
            seenKeys.add(dedupeKey);
          }
        }
      }
    }

    if (prog?.moduleQuizResults) {
      for (const [moduleId, res] of Object.entries(prog.moduleQuizResults)) {
        const ts = res.completedAt || prog.updatedAt || now.toISOString();
        const dedupeKey = `${course.id}:${moduleId}:${ts}`;
        if (!seenKeys.has(dedupeKey)) {
          const alreadyHasMatchingScore = mergedAttempts.some(
            (a) =>
              a.courseId === course.id &&
              a.lessonId === moduleId &&
              a.percentage === res.percentage &&
              a.passed === res.passed
          );
          if (!alreadyHasMatchingScore) {
            let resolvedTitle = moduleId;
            for (const l of lessons) {
              const found = l.modules?.find((m) => m.id === moduleId);
              if (found) {
                resolvedTitle = found.title;
                break;
              }
            }
            mergedAttempts.push({
              id: `synced-mod-${course.id}-${moduleId}:mod`,
              courseId: course.id,
              courseTitle: course.title,
              lessonId: moduleId,
              lessonTitle: resolvedTitle,
              score: res.score,
              total: res.total,
              percentage: res.percentage,
              passed: res.passed,
              timestamp: ts,
            });
            seenKeys.add(dedupeKey);
          }
        }
      }
    }
  }

  // Add modest active quiz time for logged attempts not already accounted for
  const extraAttempts = Math.max(0, mergedAttempts.length - lessonsPassed);
  estimatedStudyMinutes += extraAttempts * 2;

  const sortedAttempts = mergedAttempts
    .filter((a) => courseMap.has(a.courseId) || a.courseTitle)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const totalQuizAttempts = sortedAttempts.length;
  const passedAttempts = sortedAttempts.filter((a) => a.passed).length;
  const passRatePct =
    totalQuizAttempts > 0 ? Math.round((passedAttempts / totalQuizAttempts) * 100) : 0;
  const averageScorePct =
    totalQuizAttempts > 0
      ? Math.round(
          sortedAttempts.reduce((sum, a) => sum + (Number(a.percentage) || 0), 0) /
            totalQuizAttempts
        )
      : 0;
  const bestScorePct =
    totalQuizAttempts > 0
      ? Math.max(...sortedAttempts.map((a) => Number(a.percentage) || 0))
      : 0;

  // 7-day rolling daily activity
  const dailyBuckets = new Map<string, StudyAttemptEvent[]>();
  for (const a of sortedAttempts) {
    const dt = new Date(a.timestamp);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toLocalDateKey(dt);
    const list = dailyBuckets.get(key) || [];
    list.push(a);
    dailyBuckets.set(key, list);
  }

  const weekdayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
  const dailyActivity: DailyActivityPoint[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = toLocalDateKey(day);
    const items = dailyBuckets.get(key) || [];
    const avg =
      items.length > 0
        ? Math.round(items.reduce((s, x) => s + x.percentage, 0) / items.length)
        : 0;
    dailyActivity.push({
      dateKey: key,
      label: offset === 0 ? 'Today' : weekdayFmt.format(day),
      attempts: items.length,
      passed: items.filter((x) => x.passed).length,
      avgScorePct: avg,
    });
  }

  // Consecutive study streak (allowing today or yesterday to start the streak)
  let currentStreakDays = 0;
  const todayKey = toLocalDateKey(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const startOffset = dailyBuckets.has(todayKey)
    ? 0
    : dailyBuckets.has(toLocalDateKey(yesterday))
      ? 1
      : -1;
  if (startOffset >= 0) {
    for (let i = startOffset; i < 365; i++) {
      const checkDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      if (dailyBuckets.has(toLocalDateKey(checkDay))) {
        currentStreakDays += 1;
      } else {
        break;
      }
    }
  }

  const courseBreakdowns: CourseMetricRow[] = params.courses.map((course) => {
    const lessons = params.lessonsByCourse[course.id] || [];
    const courseTotal = lessons.length > 0 ? lessons.length : Math.max(0, course.totalPages || 0);
    const prog = params.progressMap[course.id];
    const completedCount = prog?.completedLessonIds.length || 0;
    const boundedPassed = Math.min(courseTotal, completedCount);
    const courseAttempts = sortedAttempts.filter((a) => a.courseId === course.id);
    const avgQuizPct =
      courseAttempts.length > 0
        ? Math.round(
            courseAttempts.reduce((s, a) => s + a.percentage, 0) / courseAttempts.length
          )
        : null;
    return {
      courseId: course.id,
      title: course.title,
      sourceType: course.sourceType,
      lessonsPassed: boundedPassed,
      totalLessons: courseTotal,
      completionPct: courseTotal > 0 ? Math.round((boundedPassed / courseTotal) * 100) : 0,
      avgQuizPct,
      attemptsCount: courseAttempts.length,
      lastStudiedAt: courseAttempts[0]?.timestamp || prog?.updatedAt || null,
    };
  });

  return {
    totalCourses: params.courses.length,
    completedCourses,
    totalLessons,
    lessonsPassed,
    modulesPassed,
    overallCompletionPct: totalLessons > 0 ? Math.round((lessonsPassed / totalLessons) * 100) : 0,
    totalQuizAttempts,
    passedAttempts,
    passRatePct,
    averageScorePct,
    bestScorePct,
    estimatedStudyMinutes,
    currentStreakDays,
    dailyActivity,
    courseBreakdowns,
    recentAttempts: sortedAttempts.slice(0, 8),
  };
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'from', 'have', 'was', 'were',
  'will', 'would', 'could', 'should', 'into', 'than', 'then', 'they', 'them', 'their',
  'there', 'these', 'those', 'what', 'when', 'where', 'which', 'while', 'about', 'because',
  'does', 'did', 'done', 'being', 'been', 'also', 'only', 'such', 'more', 'most', 'some',
  'very', 'just', 'like', 'over', 'both', 'each', 'other', 'can', 'not', 'but', 'its', 'you',
  'used', 'uses', 'using', 'make', 'makes', 'often',
]);

function normalizeMathUnicode(raw: string): string {
  const supDigits: Record<string, string> = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    '⁺': '+', '⁻': '-',
  };
  return raw
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/10([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (_, exp: string) => {
      const ascii = exp.split('').map((c) => supDigits[c] ?? c).join('');
      return `10^${ascii}`;
    })
    .replace(/\b(\d+(?:\.\d+)?)\s*\*\s*10\^([+-]?\d+)\b/g, '$1e$2');
}

function extractNumericValues(raw: string): number[] {
  const normalized = normalizeMathUnicode(raw.toLowerCase());
  const matches = normalized.match(/[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g) || [];
  return matches
    .map((m) => Number(m))
    .filter((n) => Number.isFinite(n));
}

function extractContentTokens(raw: string): Set<string> {
  const tokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return new Set(tokens);
}

/**
 * Deterministic offline grader comparing a student's written or numerical answer
 * against the official/reference answer. Used as fallback when offline or when
 * the server grading API is unreachable.
 */
export function gradeExerciseAnswerLocally(
  userAnswer: string,
  referenceAnswer: string
): { isCorrect: boolean; scorePct: number; feedback: string } {
  const u = userAnswer.trim();
  const r = referenceAnswer.trim();
  if (!u) {
    return {
      isCorrect: false,
      scorePct: 0,
      feedback: 'Please write an answer before submitting.',
    };
  }
  if (!r) {
    return {
      isCorrect: true,
      scorePct: 100,
      feedback: 'Response recorded against this practice prompt.',
    };
  }

  const uNorm = normalizeMathUnicode(u.toLowerCase()).replace(/\s+/g, ' ').trim();
  const rNorm = normalizeMathUnicode(r.toLowerCase()).replace(/\s+/g, ' ').trim();

  if (uNorm === rNorm || (rNorm.length >= 4 && uNorm.includes(rNorm))) {
    return {
      isCorrect: true,
      scorePct: 100,
      feedback: 'Exact match with the reference answer.',
    };
  }

  // Numerical comparison (accepts ±4% tolerance and scientific notation)
  const refNums = extractNumericValues(r);
  const userNums = extractNumericValues(u);
  let numScore: number | null = null;
  if (refNums.length > 0) {
    let matchedNums = 0;
    for (const rn of refNums) {
      const tol = Math.max(Math.abs(rn) * 0.04, 0.01);
      if (userNums.some((un) => Math.abs(un - rn) <= tol)) {
        matchedNums++;
      }
    }
    numScore = Math.round((matchedNums / refNums.length) * 100);
  }

  // Conceptual keyword overlap with lightweight root matching (e.g. represents ≈ representation)
  const refTokens = extractContentTokens(r);
  const userTokens = extractContentTokens(u);
  const userList = Array.from(userTokens);
  let tokenScore: number | null = null;
  if (refTokens.size > 0) {
    let overlap = 0;
    for (const rt of refTokens) {
      if (userTokens.has(rt)) {
        overlap++;
      } else if (rt.length >= 6 && userList.some((ut) => ut.length >= 6 && ut.slice(0, 6) === rt.slice(0, 6))) {
        overlap++;
      }
    }
    tokenScore = Math.round((overlap / refTokens.size) * 100);
  }

  let scorePct = 0;
  if (numScore !== null && tokenScore !== null) {
    scorePct = Math.round(numScore * 0.7 + tokenScore * 0.3);
    // Pure exact number answer still earns high credit when reference has extra unit prose
    if (numScore === 100 && userNums.length >= refNums.length) {
      scorePct = Math.max(scorePct, 90);
    }
  } else if (numScore !== null) {
    scorePct = numScore;
  } else if (tokenScore !== null) {
    scorePct = tokenScore;
  }

  const isCorrect = scorePct >= QUIZ_PASS_THRESHOLD;
  const feedback = isCorrect
    ? `Good match (${scorePct}%). Compare your wording and units against the reference answer below.`
    : numScore !== null && numScore < 70
      ? `Some numerical values did not match the reference answer (${scorePct}%). Review the reference solution and try again.`
      : `Your answer is missing key details from the reference answer (${scorePct}%). Review the reference solution and revise.`;

  return { isCorrect, scorePct, feedback };
}

export interface ExerciseProgressSummary {
  total: number;
  gradedCount: number;
  correctCount: number;
  avgScorePct: number;
  allGraded: boolean;
  passed: boolean;
}

export function computeExerciseProgress(
  exercises: PracticeExercise[] | undefined,
  submissions: Record<string, ExerciseSubmissionRecord> | undefined,
  passingThreshold: number = QUIZ_PASS_THRESHOLD
): ExerciseProgressSummary {
  const list = exercises || [];
  const total = list.length;
  if (total === 0) {
    return {
      total: 0,
      gradedCount: 0,
      correctCount: 0,
      avgScorePct: 100,
      allGraded: true,
      passed: true,
    };
  }
  const subMap = submissions || {};
  let gradedCount = 0;
  let correctCount = 0;
  let scoreSum = 0;
  for (const ex of list) {
    const sub = subMap[ex.id];
    if (sub) {
      gradedCount += 1;
      if (sub.isCorrect) correctCount += 1;
      scoreSum += Math.max(0, Math.min(100, Number(sub.scorePct) || 0));
    }
  }
  const allGraded = gradedCount >= total;
  const avgScorePct = gradedCount > 0 ? Math.round(scoreSum / total) : 0;
  return {
    total,
    gradedCount,
    correctCount,
    avgScorePct,
    allGraded,
    passed: allGraded && avgScorePct >= passingThreshold,
  };
}

