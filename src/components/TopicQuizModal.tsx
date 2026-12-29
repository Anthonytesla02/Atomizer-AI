import {
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/apiBase';
import type {
  ActiveQuizQuestion,
  LessonData,
  LessonModule,
  QuizQuestion,
  SavedQuizAttempt,
} from '../types/course';
import { pickModuleQuizCount } from '../utils/contributionStreak';
import {
  clearSavedQuizAttempt,
  loadSavedQuizAttempt,
  pickNewerQuizAttempt,
  saveSavedQuizAttempt,
} from '../utils/sessionPersistence';
import {
  formatQuizResultRecord,
  gradeQuizAttempt,
  QUIZ_PASS_THRESHOLD,
  shuffleQuizForAttempt,
} from '../utils/studyLogic';
import { CompletionAnimation, type CompletionVariant } from './CompletionAnimation';

interface TopicQuizModalProps {
  scopeId: string;
  courseId: string;
  lesson: LessonData;
  /** When provided, runs a module-specific check (5–10 randomized questions) separate from the lesson quiz & exercises. */
  module?: LessonModule | null;
  savedAttempt?: SavedQuizAttempt | null;
  hasNextLesson: boolean;
  hasNextModule?: boolean;
  isLastInChapter?: boolean;
  isLastInCourse?: boolean;
  onSaveAttempt?: (attempt: SavedQuizAttempt) => void;
  onClearAttempt?: (draftKey: string) => void;
  onPassAndContinue: (result: ReturnType<typeof formatQuizResultRecord>, moveNext: boolean) => void;
  onRecordAttempt?: (attempt: {
    lesson: LessonData;
    module?: LessonModule | null;
    score: number;
    total: number;
    percentage: number;
    passed: boolean;
    completedAt: string;
  }) => void;
  onClose: () => void;
}

export function TopicQuizModal({
  scopeId,
  courseId,
  lesson,
  module: activeModule = null,
  savedAttempt,
  hasNextLesson,
  hasNextModule = false,
  isLastInChapter = false,
  isLastInCourse = false,
  onSaveAttempt,
  onClearAttempt,
  onPassAndContinue,
  onRecordAttempt,
  onClose,
}: TopicQuizModalProps) {
  const isModuleQuiz = Boolean(activeModule);
  const draftKey = activeModule ? activeModule.id : lesson.id;
  const quizTitle = activeModule ? activeModule.title : lesson.title;
  const quizPool = activeModule ? activeModule.quizPool : lesson.quizPool;
  const contextText = activeModule ? activeModule.rawText : lesson.rawText;

  const [questions, setQuestions] = useState<ActiveQuizQuestion[]>([]);
  const [loadingQuiz, setLoadingQuiz] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [isFinished, setIsFinished] = useState(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  function persistProgress(
    nextQuestions: ActiveQuizQuestion[],
    nextIndex: number,
    nextAnswers: Record<number, number>
  ) {
    if (nextQuestions.length === 0) return;
    const payload: SavedQuizAttempt = {
      lessonId: draftKey,
      ...(activeModule ? { moduleId: activeModule.id } : {}),
      questions: nextQuestions,
      currentIndex: nextIndex,
      selectedAnswers: nextAnswers,
      updatedAt: new Date().toISOString(),
    };
    saveSavedQuizAttempt(scopeId, courseId, payload);
    onSaveAttempt?.(payload);
  }

  function clearProgress() {
    clearSavedQuizAttempt(scopeId, courseId, draftKey);
    onClearAttempt?.(draftKey);
  }

  async function initializeAttempt(forceNew = false) {
    if (!forceNew) {
      const localSaved = loadSavedQuizAttempt(scopeId, courseId, draftKey);
      const restored = pickNewerQuizAttempt(localSaved, savedAttempt ?? null);
      if (restored && restored.lessonId === draftKey && restored.questions.length > 0) {
        setQuestions(restored.questions);
        setCurrentIndex(restored.currentIndex);
        setSelectedAnswers(restored.selectedAnswers);
        setIsFinished(false);
        setLoadingQuiz(false);
        saveSavedQuizAttempt(scopeId, courseId, restored);
        return;
      }
    } else {
      clearProgress();
    }

    setLoadingQuiz(true);
    setCurrentIndex(0);
    setSelectedAnswers({});
    setIsFinished(false);

    const targetCount = isModuleQuiz ? pickModuleQuizCount(Math.max(quizPool.length, 6)) : 5;
    let generatedQuestions: ActiveQuizQuestion[] | null = null;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(buildApiUrl('/api/quiz/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          lessonTitle: quizTitle,
          rawText: contextText,
          count: targetCount,
          fallbackPool: quizPool,
        }),
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as { questions?: QuizQuestion[] };
        if (data.questions && data.questions.length > 0) {
          generatedQuestions = shuffleQuizForAttempt(data.questions, targetCount);
        }
      }
    } catch {
      // fall back cleanly to module/lesson quizPool
    } finally {
      window.clearTimeout(timeoutId);
    }

    const fallbackCount = isModuleQuiz ? Math.min(targetCount, quizPool.length) : 5;
    const finalQuestions =
      generatedQuestions || shuffleQuizForAttempt(quizPool, Math.max(1, fallbackCount));
    if (!isMountedRef.current) return;

    setQuestions(finalQuestions);
    setCurrentIndex(0);
    setSelectedAnswers({});
    persistProgress(finalQuestions, 0, {});
    setLoadingQuiz(false);
  }

  useEffect(() => {
    void initializeAttempt(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, scopeId, courseId]);

  const currentQuestion = questions[currentIndex];
  const currentSelected = selectedAnswers[currentIndex];
  const hasAnsweredCurrent = currentSelected !== undefined;

  const selectedArray = questions.map((_, idx) => selectedAnswers[idx] ?? -1);
  const gradeReport = isFinished
    ? gradeQuizAttempt(questions, selectedArray, QUIZ_PASS_THRESHOLD)
    : null;

  function handleSelectOption(optIndex: number) {
    if (hasAnsweredCurrent || isFinished) return;
    const nextAnswers = { ...selectedAnswers, [currentIndex]: optIndex };
    setSelectedAnswers(nextAnswers);
    persistProgress(questions, currentIndex, nextAnswers);
  }

  function handleNextOrGrade() {
    if (currentIndex + 1 < questions.length) {
      const nextIndex = currentIndex + 1;
      setCurrentIndex(nextIndex);
      persistProgress(questions, nextIndex, selectedAnswers);
    } else {
      setIsFinished(true);
      clearProgress();
      const finalArray = questions.map((_, idx) => selectedAnswers[idx] ?? -1);
      const report = gradeQuizAttempt(questions, finalArray, QUIZ_PASS_THRESHOLD);
      const completedAt = new Date().toISOString();
      onRecordAttempt?.({
        lesson,
        module: activeModule,
        score: report.score,
        total: report.total,
        percentage: report.percentage,
        passed: report.passed,
        completedAt,
      });
      if (report.passed) {
        onPassAndContinue(formatQuizResultRecord(report, completedAt), false);
      }
    }
  }

  const canMoveForward = isModuleQuiz ? hasNextModule : hasNextLesson;
  const forwardLabel = isModuleQuiz
    ? hasNextModule
      ? 'Continue to Next Module'
      : 'Finish Modules & Open Workbook'
    : 'Close Topic & Next Lesson';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#182230]/55 flex items-center justify-center px-4 pt-[calc(1rem+var(--safe-top))] pb-[calc(1rem+var(--safe-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quiz-dialog-title"
    >
      <div className="bg-white border border-[#182230]/15 rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#1D4ED8]">
              {isModuleQuiz
                ? `Module Mastery Check · ${lesson.title}`
                : 'Topic Mastery Check'}
            </p>
            <h2 id="quiz-dialog-title" className="text-xl font-bold text-[#182230]">
              {quizTitle}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close quiz"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#182230]/65 hover:bg-[#182230]/5 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {loadingQuiz ? (
          <div className="space-y-4 py-4" aria-busy="true" aria-label="Preparing randomized questions">
            <div className="h-4 w-32 rounded bg-[#182230]/10 skeleton-pulse" />
            <div className="h-6 w-11/12 rounded bg-[#182230]/12 skeleton-pulse" />
            <div className="space-y-2.5 pt-2">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-12 w-full rounded-xl bg-[#182230]/6 skeleton-pulse" />
              ))}
            </div>
          </div>
        ) : isFinished && gradeReport ? (
          <div className="space-y-6">
            {(() => {
              const completionVariant: CompletionVariant = !gradeReport.passed
                ? 'not-passed'
                : isModuleQuiz
                  ? 'module-quiz'
                  : isLastInCourse || isLastInChapter
                    ? 'chapter-complete'
                    : 'topic-quiz';
              const completionTitle = !gradeReport.passed
                ? 'Not Passed Yet'
                : isModuleQuiz
                  ? 'Passed · Module Completed'
                  : isLastInCourse
                    ? 'Course Complete · Outstanding!'
                    : isLastInChapter
                      ? 'Chapter Mastered!'
                      : 'Passed · Topic Completed';
              const completionSubtitle = gradeReport.passed
                ? isModuleQuiz
                  ? hasNextModule
                    ? 'The next module is now unlocked, and your daily check-in streak updated.'
                    : 'All modules complete! The lesson exercises and topic check are now unlocked.'
                  : isLastInCourse
                    ? 'You finished the final topic of this course. Daily Focus Lock is unlocked for today.'
                    : isLastInChapter
                      ? 'Every topic in this chapter is mastered. Daily Focus Lock is unlocked for the rest of today.'
                      : 'Daily Focus Lock automatically unlocked for the rest of today. Blocked apps re-lock at midnight.'
                : 'Review the breakdown below and try a fresh randomized set whenever you are ready.';

              return (
                <CompletionAnimation
                  variant={completionVariant}
                  title={completionTitle}
                  subtitle={completionSubtitle}
                  percentage={gradeReport.percentage}
                  scoreLabel={`${gradeReport.score} of ${gradeReport.total} correct (${QUIZ_PASS_THRESHOLD}% required)`}
                  runKey={`${draftKey}-${gradeReport.score}-${gradeReport.total}`}
                />
              );
            })()}

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-[#182230]/65">Question Breakdown</h4>
              {questions.map((q, idx) => {
                const res = gradeReport.resultsByQuestion[idx];
                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-xl border border-[#182230]/10 bg-white space-y-1"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-[#182230]">
                        {idx + 1}. {q.question}
                      </p>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold shrink-0 text-[#182230]">
                        {res.isCorrect ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                            <span className="text-[#1D4ED8]">Correct</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4 text-[#182230]/70" aria-hidden="true" />
                            <span>Incorrect</span>
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-xs text-[#182230]/70">
                      Answer: {q.options[q.correctIndex]}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => void initializeAttempt(true)}
                className="min-h-[44px] px-4 py-2.5 bg-[#182230]/6 text-[#182230] text-sm font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Try New Randomized Set</span>
              </button>

              {gradeReport.passed && canMoveForward ? (
                <button
                  type="button"
                  onClick={() =>
                    onPassAndContinue(
                      formatQuizResultRecord(gradeReport, new Date().toISOString()),
                      true
                    )
                  }
                  className="min-h-[44px] px-5 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>{forwardLabel}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
                >
                  {gradeReport.passed ? (isModuleQuiz ? 'Back to Lesson' : 'Finish Topic') : 'Back to Reading'}
                </button>
              )}
            </div>
          </div>
        ) : currentQuestion ? (
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#182230]/65 font-mono tabular-nums">
                <span>
                  Question {currentIndex + 1} of {questions.length}
                </span>
                <span>Select one answer</span>
              </div>
              <div className="w-full h-1.5 bg-[#182230]/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1D4ED8] transition-all duration-200"
                  style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
                />
              </div>
            </div>

            <h3 className="text-lg font-semibold text-[#182230] leading-snug">
              {currentQuestion.question}
            </h3>

            <div className="space-y-2.5">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = currentSelected === idx;
                const isRightOption = idx === currentQuestion.correctIndex;

                let btnStyle =
                  'bg-[#F7F8FA] border-[#182230]/12 text-[#182230] hover:border-[#1D4ED8]';
                if (hasAnsweredCurrent) {
                  if (isRightOption) {
                    btnStyle = 'bg-[#1D4ED8]/10 border-[#1D4ED8] text-[#182230]';
                  } else if (isSelected) {
                    btnStyle = 'bg-[#182230]/8 border-[#182230]/45 text-[#182230]';
                  } else {
                    btnStyle = 'bg-[#F7F8FA] border-[#182230]/8 text-[#182230]/55';
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={hasAnsweredCurrent}
                    onClick={() => handleSelectOption(idx)}
                    className={`w-full text-left px-4 py-3.5 min-h-[48px] border rounded-xl text-sm font-medium transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:cursor-default ${btnStyle}`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="font-mono text-xs text-[#182230]/60 shrink-0">
                        {String.fromCharCode(65 + idx)}.
                      </span>
                      <span>{opt}</span>
                    </span>

                    {hasAnsweredCurrent && isRightOption && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] shrink-0">
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>Correct</span>
                      </span>
                    )}
                    {hasAnsweredCurrent && isSelected && !isRightOption && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#182230] shrink-0">
                        <XCircle className="w-4 h-4" aria-hidden="true" />
                        <span>Incorrect</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {hasAnsweredCurrent && (
              <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#182230]/12 space-y-1.5">
                <p className="text-xs font-semibold text-[#1D4ED8]">
                  {currentSelected === currentQuestion.correctIndex
                    ? 'Correct — Explanation'
                    : `Correct Answer: ${currentQuestion.options[currentQuestion.correctIndex]}`}
                </p>
                <p className="text-sm text-[#182230]/85 leading-relaxed">
                  {currentQuestion.explanation}
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={!hasAnsweredCurrent}
                onClick={handleNextOrGrade}
                className="min-h-[48px] px-6 py-3 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:bg-[#182230]/15 disabled:text-[#182230]/40 transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <span>
                  {currentIndex + 1 < questions.length
                    ? 'Next Question'
                    : 'View Final Grade'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
