export type CourseSourceType = 'openstax' | 'pdf' | 'docx' | 'md' | 'txt';
export type CourseStatus = 'processing' | 'ready' | 'error';

export interface CapturedAsset {
  id: string;
  kind: 'figure' | 'formula';
  imageUrl: string;
  caption: string;
}

export interface LessonChunk {
  id: string;
  heading: string;
  simpleExplanation: string;
  coreDetails: string[];
  formulaText?: string;
  exampleTitle?: string;
  exampleWalkthrough?: string;
  captures: CapturedAsset[];
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export type ExerciseKind = 'conceptual' | 'problem' | 'exercise';
export type AnswerSource = 'openstax' | 'ai-solved';

export interface PracticeExercise {
  id: string;
  number: string;
  kind: ExerciseKind;
  prompt: string;
  referenceAnswer: string;
  answerSource: AnswerSource;
  figureUrl?: string;
  figureCaption?: string;
}

export interface ExerciseSubmissionRecord {
  exerciseId: string;
  userAnswer: string;
  isCorrect: boolean;
  scorePct: number;
  feedback: string;
  submittedAt: string;
}

export interface LessonData {
  id: string;
  order: number;
  chapterTitle: string;
  title: string;
  sourceUrl?: string;
  fullPageImageUrl?: string;
  rawText: string;
  estimatedMinutes: number;
  learningObjectives: string[];
  chunks: LessonChunk[];
  quizPool: QuizQuestion[];
  exercises?: PracticeExercise[];
}

export interface ChapterOutline {
  id: string;
  title: string;
  lessonIds: string[];
}

export interface CourseRecord {
  id: string;
  ownerId: string;
  title: string;
  subtitle: string;
  sourceType: CourseSourceType;
  sourceUrl?: string;
  coverImage: string;
  status: CourseStatus;
  totalPages: number;
  processedPages: number;
  chapters: ChapterOutline[];
  createdAt: string;
}

export interface FullCourseBundle {
  course: CourseRecord;
  lessons: LessonData[];
}

export interface LessonQuizResult {
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  completedAt: string;
}

export interface ActiveQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface SavedQuizAttempt {
  lessonId: string;
  questions: ActiveQuizQuestion[];
  currentIndex: number;
  selectedAnswers: Record<number, number>;
  updatedAt: string;
}

export interface CourseProgress {
  courseId: string;
  completedLessonIds: string[];
  quizResults: Record<string, LessonQuizResult>;
  exerciseSubmissions?: Record<string, Record<string, ExerciseSubmissionRecord>>;
  exercisePositions?: Record<string, number>;
  quizDrafts?: Record<string, SavedQuizAttempt>;
  currentLessonId: string;
  updatedAt: string;
}
