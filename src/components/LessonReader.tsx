import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileText,
  ListTree,
  Lock,
  PlayCircle,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type {
  CourseProgress,
  CourseRecord,
  ExerciseSubmissionRecord,
  LessonData,
  SavedQuizAttempt,
} from '../types/course';
import {
  loadSavedQuizAttempt,
  pickNewerQuizAttempt,
} from '../utils/sessionPersistence';
import {
  calculateCourseProgress,
  computeExerciseProgress,
  isLessonUnlocked,
  QUIZ_PASS_THRESHOLD,
} from '../utils/studyLogic';
import { PracticeExercisesSection } from './PracticeExercisesSection';
import { LessonSkeleton } from './SkeletonLoader';

interface LessonReaderProps {
  scopeId: string;
  course: CourseRecord;
  lessons: LessonData[];
  loadingLessons: boolean;
  activeLessonIndex: number;
  progress: CourseProgress;
  onSelectLesson: (index: number) => void;
  onStartQuiz: (lesson: LessonData) => void;
  onSaveExercisePosition: (lessonId: string, index: number) => void;
  onSaveExerciseSubmission: (lessonId: string, record: ExerciseSubmissionRecord) => void;
  onBackToLibrary: () => void;
}

export function LessonReader({
  scopeId,
  course,
  lessons,
  loadingLessons,
  activeLessonIndex,
  progress,
  onSelectLesson,
  onStartQuiz,
  onSaveExercisePosition,
  onSaveExerciseSubmission,
  onBackToLibrary,
}: LessonReaderProps) {
  const [showSourceCapture, setShowSourceCapture] = useState(false);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);

  const activeLesson = lessons[activeLessonIndex];
  const { completedCount, totalCount, percentage } = calculateCourseProgress(
    lessons,
    progress.completedLessonIds
  );
  const isCompleted = activeLesson
    ? progress.completedLessonIds.includes(activeLesson.id)
    : false;
  const quizRecord = activeLesson ? progress.quizResults[activeLesson.id] : undefined;
  const lessonExerciseSubs = activeLesson
    ? progress.exerciseSubmissions?.[activeLesson.id] || {}
    : {};
  const exerciseSummary = activeLesson
    ? computeExerciseProgress(activeLesson.exercises, lessonExerciseSubs, QUIZ_PASS_THRESHOLD)
    : computeExerciseProgress([], {});
  const hasExercises = exerciseSummary.total > 0;
  const canTakeQuiz = !hasExercises || exerciseSummary.passed || isCompleted;
  const resumableQuizAttempt: SavedQuizAttempt | null = activeLesson
    ? pickNewerQuizAttempt(
        loadSavedQuizAttempt(scopeId, course.id, activeLesson.id),
        progress.quizDrafts?.[activeLesson.id] ?? null
      )
    : null;

  const nextIndex = activeLessonIndex + 1;
  const hasNext = nextIndex < lessons.length;
  const nextUnlocked = hasNext
    ? isLessonUnlocked(nextIndex, lessons, progress.completedLessonIds)
    : false;

  const tocContent = (
    <div className="space-y-6">
      <div className="space-y-2 pb-4 border-b border-[#182230]/10">
        <p className="text-xs font-mono text-[#182230]/60 tabular-nums">
          {completedCount} / {totalCount} Topics Passed · {percentage}%
        </p>
        <div className="w-full h-1.5 bg-[#182230]/10 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#1D4ED8] transition-all duration-300"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>

      {course.chapters.map((chapter) => {
        const chapterLessons = lessons.filter((l) => chapter.lessonIds.includes(l.id));
        const fallbackLessons =
          chapterLessons.length > 0
            ? chapterLessons
            : lessons.filter((l) => l.chapterTitle === chapter.title);

        return (
          <div key={chapter.id} className="space-y-2">
            <h3 className="text-xs font-semibold text-[#182230]/65 px-2">
              {chapter.title}
            </h3>
            <ul className="space-y-1">
              {fallbackLessons.map((lesson) => {
                const idx = lessons.findIndex((l) => l.id === lesson.id);
                const unlocked = isLessonUnlocked(idx, lessons, progress.completedLessonIds);
                const passed = progress.completedLessonIds.includes(lesson.id);
                const isActive = idx === activeLessonIndex;

                return (
                  <li key={lesson.id}>
                    <button
                      type="button"
                      disabled={!unlocked}
                      onClick={() => {
                        onSelectLesson(idx);
                        setShowSourceCapture(false);
                        setMobileTocOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 min-h-[44px] rounded-xl flex items-start gap-2.5 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        isActive
                          ? 'bg-[#1D4ED8] text-white'
                          : unlocked
                            ? 'text-[#182230] hover:bg-[#182230]/5'
                            : 'text-[#182230]/40 bg-transparent'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">
                        {passed ? (
                          <CheckCircle2
                            className={`w-4 h-4 ${isActive ? 'text-white' : 'text-[#1D4ED8]'}`}
                            aria-hidden="true"
                          />
                        ) : unlocked ? (
                          <PlayCircle
                            className={`w-4 h-4 ${isActive ? 'text-white' : 'text-[#182230]/65'}`}
                            aria-hidden="true"
                          />
                        ) : (
                          <Lock className="w-4 h-4" aria-hidden="true" />
                        )}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-medium leading-snug">
                          {lesson.title}
                        </span>
                        <span
                          className={`block text-[11px] mt-0.5 ${
                            isActive ? 'text-white/80' : 'text-[#182230]/55'
                          }`}
                        >
                          {passed ? 'Passed' : unlocked ? 'Unlocked' : 'Locked · Pass previous quiz'}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToLibrary}
          className="inline-flex items-center gap-2 min-h-[44px] px-2 text-sm font-medium text-[#182230]/75 hover:text-[#182230] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Library</span>
          <span aria-hidden="true" className="text-[#182230]/35">/</span>
          <span className="text-[#182230] font-semibold truncate max-w-[220px] sm:max-w-md">
            {course.title}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTocOpen(true)}
          className="lg:hidden inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] bg-white border border-[#182230]/15 rounded-xl text-xs font-semibold text-[#182230] cursor-pointer"
        >
          <ListTree className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          <span>Table of Contents</span>
        </button>
      </div>

      {/* Mobile TOC Drawer */}
      {mobileTocOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#182230]/55 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Course Table of Contents"
        >
          <div className="w-80 max-w-[85vw] bg-white h-full px-5 pt-[calc(1.25rem+var(--safe-top))] pb-[calc(1.25rem+var(--safe-bottom))] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#182230]">Table of Contents</h2>
              <button
                type="button"
                aria-label="Close Table of Contents"
                onClick={() => setMobileTocOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#182230]/70 hover:bg-[#182230]/5 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            {tocContent}
          </div>
          <button
            type="button"
            aria-label="Dismiss drawer"
            className="flex-1"
            onClick={() => setMobileTocOpen(false)}
          />
        </div>
      )}

      {/* Main 2-Column Desktop Reader */}
      <div className="flex flex-col lg:flex-row gap-8 items-start">
        <aside className="hidden lg:block w-80 shrink-0 bg-white border border-[#182230]/10 rounded-2xl p-5 sticky top-20 max-h-[calc(100vh-7rem)] overflow-y-auto">
          {tocContent}
        </aside>

        <div className="flex-1 min-w-0 w-full">
          {loadingLessons || !activeLesson ? (
            <LessonSkeleton />
          ) : (
            <article className="space-y-6">
              {/* Lesson Header */}
              <header className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#182230]/65 font-mono tabular-nums">
                    <span>{activeLesson.chapterTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Topic {activeLessonIndex + 1} of {lessons.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeLesson.estimatedMinutes} min study</span>
                  </div>

                  {(activeLesson.fullPageImageUrl || activeLesson.rawText) && (
                    <button
                      type="button"
                      onClick={() => setShowSourceCapture((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-[#182230] bg-[#182230]/5 hover:bg-[#182230]/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      <span>{showSourceCapture ? 'Hide Original Page' : 'Original Page Shot & Text'}</span>
                    </button>
                  )}
                </div>

                <h1 className="text-2xl md:text-3xl font-bold text-[#182230] leading-tight">
                  {activeLesson.title}
                </h1>

                {activeLesson.learningObjectives.length > 0 && (
                  <div className="pt-2 border-t border-[#182230]/10 space-y-2">
                    <h2 className="text-xs font-semibold text-[#182230]/65">
                      What you will master
                    </h2>
                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-sm text-[#182230]/80">
                      {activeLesson.learningObjectives.map((obj, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="font-mono text-xs text-[#1D4ED8] mt-0.5 tabular-nums">
                            0{i + 1}.
                          </span>
                          <span>{obj}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {quizRecord && (
                  <div className="pt-2 flex items-center gap-2 text-xs font-medium text-[#1D4ED8]">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span className="tabular-nums">
                      Topic Passed ({quizRecord.score}/{quizRecord.total} · {quizRecord.percentage}%)
                    </span>
                  </div>
                )}
              </header>

              {/* Optional Source Page Shot & Extracted Raw Text Drawer */}
              {showSourceCapture && (
                <section
                  aria-label="Original captured page and extracted text"
                  className="bg-white border border-[#182230]/15 rounded-2xl p-6 space-y-5"
                >
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="text-base font-semibold text-[#182230] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                      <span>Captured Source Page & Saved Text</span>
                    </h2>
                    {activeLesson.sourceUrl && (
                      <span className="text-xs font-mono text-[#182230]/60 truncate max-w-xs">
                        {activeLesson.sourceUrl}
                      </span>
                    )}
                  </div>

                  {activeLesson.fullPageImageUrl && (
                    <div className="border border-[#182230]/10 rounded-xl overflow-hidden max-h-[440px] overflow-y-auto bg-[#F7F8FA]">
                      <img
                        src={activeLesson.fullPageImageUrl}
                        alt={`Full page capture of ${activeLesson.title}`}
                        className="w-full h-auto"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  )}

                  <details className="group">
                    <summary className="text-xs font-semibold text-[#1D4ED8] cursor-pointer py-1">
                      Inspect saved extracted text ({activeLesson.rawText.length.toLocaleString()} characters)
                    </summary>
                    <pre className="mt-3 p-4 bg-[#F7F8FA] border border-[#182230]/10 rounded-xl text-xs font-mono text-[#182230]/80 whitespace-pre-wrap max-h-64 overflow-y-auto leading-relaxed">
                      {activeLesson.rawText}
                    </pre>
                  </details>
                </section>
              )}

              {/* Bite-Sized Study Chunks */}
              <div className="space-y-5">
                {activeLesson.chunks.map((chunk, cIdx) => (
                  <section
                    key={chunk.id}
                    className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 space-y-5"
                  >
                    <div className="space-y-2">
                      <span className="font-mono text-xs font-medium text-[#1D4ED8] tabular-nums">
                        {String(cIdx + 1).padStart(2, '0')} / Bite-Sized Concept
                      </span>
                      <h2 className="text-xl font-semibold text-[#182230] leading-snug">
                        {chunk.heading}
                      </h2>
                    </div>

                    <p className="text-[15.5px] text-[#182230]/85 leading-relaxed max-w-[70ch]">
                      {chunk.simpleExplanation}
                    </p>

                    {chunk.coreDetails.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <h3 className="text-xs font-semibold text-[#182230]/60">
                          Core Details
                        </h3>
                        <ul className="space-y-2">
                          {chunk.coreDetails.map((detail, dIdx) => (
                            <li
                              key={dIdx}
                              className="flex items-start gap-2.5 text-sm text-[#182230]/85 leading-relaxed"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8] mt-2 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{detail}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {chunk.formulaText && (
                      <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#182230]/12 space-y-1">
                        <span className="block text-[11px] font-semibold text-[#182230]/60">
                          Key Formula
                        </span>
                        <p className="font-mono text-sm md:text-base font-medium text-[#182230] break-words">
                          {chunk.formulaText}
                        </p>
                      </div>
                    )}

                    {/* Inline Captured Figures & Formulas for this exact section */}
                    {chunk.captures && chunk.captures.length > 0 && (
                      <div className="space-y-4 pt-1">
                        {chunk.captures.map((cap) => (
                          <figure
                            key={cap.id}
                            className="border border-[#182230]/12 rounded-xl overflow-hidden bg-[#F7F8FA]"
                          >
                            <div className="p-3 bg-white flex items-center justify-center">
                              <img
                                src={cap.imageUrl}
                                alt={cap.caption}
                                className={
                                  cap.kind === 'formula'
                                    ? 'max-h-28 w-auto object-contain'
                                    : 'max-h-80 w-auto object-contain rounded'
                                }
                                referrerPolicy="no-referrer"
                              />
                            </div>
                            <figcaption className="px-4 py-2.5 border-t border-[#182230]/10 text-xs text-[#182230]/75 leading-relaxed">
                              <span className="font-semibold text-[#182230]">
                                {cap.kind === 'formula' ? 'Captured Formula: ' : 'Captured Figure: '}
                              </span>
                              {cap.caption}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}

                    {chunk.exampleWalkthrough && (
                      <div className="p-5 rounded-xl bg-[#182230]/[0.03] border border-[#182230]/10 space-y-2">
                        <h3 className="text-xs font-semibold text-[#1D4ED8]">
                          {chunk.exampleTitle || 'Worked Example'}
                        </h3>
                        <p className="text-sm text-[#182230]/85 leading-relaxed whitespace-pre-line">
                          {chunk.exampleWalkthrough}
                        </p>
                      </div>
                    )}
                  </section>
                ))}
              </div>

              {/* OpenStax Conceptual Questions & Problems & Exercises Workbook */}
              {hasExercises && (
                <PracticeExercisesSection
                  scopeId={scopeId}
                  courseId={course.id}
                  lesson={activeLesson}
                  submissions={lessonExerciseSubs}
                  savedPosition={progress.exercisePositions?.[activeLesson.id] ?? null}
                  onSavePosition={onSaveExercisePosition}
                  onSaveSubmission={onSaveExerciseSubmission}
                  onUnlockIfComplete={() => {}}
                />
              )}

              {/* End-of-Topic Mastery Gate */}
              <footer className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-[#182230]">
                    {isCompleted
                      ? 'Topic Completed'
                      : canTakeQuiz
                        ? 'Ready to Unlock the Next Topic?'
                        : 'Finish the Practice Workbook First'}
                  </h2>
                  <p className="text-sm text-[#182230]/70">
                    {isCompleted
                      ? 'You passed this topic mastery check. You can retake a fresh randomized quiz or continue forward.'
                      : !canTakeQuiz
                        ? exerciseSummary.allGraded
                          ? `All ${exerciseSummary.total} questions graded (${exerciseSummary.avgScorePct}% average). Revise missed questions to reach ${QUIZ_PASS_THRESHOLD}% and unlock the Mastery Check.`
                          : `Complete and grade all ${exerciseSummary.total} OpenStax questions one by one (${exerciseSummary.gradedCount}/${exerciseSummary.total} graded) to unlock the Mastery Check and next topic.`
                        : 'Answer randomized questions one by one (70% needed) to complete this topic and unlock the next lesson.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    disabled={!canTakeQuiz}
                    onClick={() => onStartQuiz(activeLesson)}
                    className="min-h-[48px] px-5 py-3 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:bg-[#182230]/15 disabled:text-[#182230]/45 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {resumableQuizAttempt && canTakeQuiz
                      ? `Resume Mastery Check (Q${resumableQuizAttempt.currentIndex + 1}/${resumableQuizAttempt.questions.length})`
                      : isCompleted
                        ? 'Retake Mastery Check'
                        : canTakeQuiz
                          ? 'Take Topic Mastery Check'
                          : `Workbook ${exerciseSummary.gradedCount}/${exerciseSummary.total}`}
                  </button>

                  {hasNext && nextUnlocked && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectLesson(nextIndex);
                        setShowSourceCapture(false);
                      }}
                      className="min-h-[48px] px-5 py-3 bg-[#182230]/6 text-[#182230] text-sm font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Next Lesson</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </footer>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
