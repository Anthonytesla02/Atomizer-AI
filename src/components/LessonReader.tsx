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
  LessonModule,
  SavedQuizAttempt,
} from '../types/course';
import {
  areAllModulesCompleted,
  isModuleUnlocked,
} from '../utils/contributionStreak';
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
import { VerbatimBlockRenderer } from './VerbatimBlockRenderer';

interface LessonReaderProps {
  scopeId: string;
  course: CourseRecord;
  lessons: LessonData[];
  loadingLessons: boolean;
  activeLessonIndex: number;
  activeModuleIndex: number;
  progress: CourseProgress;
  onSelectLesson: (index: number) => void;
  onSelectModule: (lessonId: string, moduleIndex: number) => void;
  onStartQuiz: (lesson: LessonData) => void;
  onStartModuleQuiz: (lesson: LessonData, mod: LessonModule, modIndex: number) => void;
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
  activeModuleIndex,
  progress,
  onSelectLesson,
  onSelectModule,
  onStartQuiz,
  onStartModuleQuiz,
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

  // Sequential verbatim modules (when present)
  const modules = activeLesson?.modules || [];
  const hasModules = modules.length > 0;
  const safeModuleIndex = hasModules
    ? Math.max(0, Math.min(activeModuleIndex, modules.length - 1))
    : 0;
  const activeModule = hasModules ? modules[safeModuleIndex] : null;
  const completedModuleIds = progress.completedModuleIds || [];
  const isActiveModuleCompleted = activeModule
    ? isCompleted || completedModuleIds.includes(activeModule.id)
    : true;
  const activeModuleResult = activeModule
    ? progress.moduleQuizResults?.[activeModule.id]
    : undefined;
  const hasNextModule = hasModules && safeModuleIndex + 1 < modules.length;
  const nextModuleUnlocked = hasNextModule
    ? isModuleUnlocked(safeModuleIndex + 1, modules, completedModuleIds, isCompleted)
    : false;
  const allModulesDone = activeLesson
    ? areAllModulesCompleted(activeLesson, completedModuleIds, isCompleted)
    : true;
  const completedModulesInLesson = modules.filter(
    (m) => isCompleted || completedModuleIds.includes(m.id)
  ).length;

  const resumableModuleQuizAttempt: SavedQuizAttempt | null =
    activeLesson && activeModule
      ? pickNewerQuizAttempt(
          loadSavedQuizAttempt(scopeId, course.id, activeModule.id),
          progress.moduleQuizDrafts?.[activeModule.id] ?? null
        )
      : null;

  const lessonExerciseSubs = activeLesson
    ? progress.exerciseSubmissions?.[activeLesson.id] || {}
    : {};
  const exerciseSummary = activeLesson
    ? computeExerciseProgress(activeLesson.exercises, lessonExerciseSubs, QUIZ_PASS_THRESHOLD)
    : computeExerciseProgress([], {});
  const hasExercises = exerciseSummary.total > 0;
  const canTakeQuiz = allModulesDone && (!hasExercises || exerciseSummary.passed || isCompleted);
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
                          {passed
                            ? 'Passed'
                            : unlocked
                              ? lesson.modules?.length
                                ? `${lesson.modules.length} ${lesson.modules.length === 1 ? 'module' : 'modules'}`
                                : 'Unlocked'
                              : 'Locked · Pass previous quiz'}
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
                    {hasModules && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#1D4ED8] font-medium">
                          {completedModulesInLesson}/{modules.length} modules passed
                        </span>
                      </>
                    )}
                  </div>

                  {(activeLesson.fullPageImageUrl || activeLesson.rawText) && (
                    <button
                      type="button"
                      onClick={() => setShowSourceCapture((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-[#182230] bg-[#182230]/5 hover:bg-[#182230]/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      <span>{showSourceCapture ? 'Hide Original Text' : 'Inspect Full Text'}</span>
                    </button>
                  )}
                </div>

                <h1 className="text-2xl md:text-3xl font-bold text-[#182230] leading-tight">
                  {activeLesson.title}
                </h1>

                {activeLesson.learningObjectives.length > 0 && (
                  <div className="pt-2 border-t border-[#182230]/10 space-y-2">
                    <h2 className="text-xs font-semibold text-[#182230]/65">
                      Learning Objectives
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

              {/* Optional Full Source Text Drawer */}
              {showSourceCapture && (
                <section
                  aria-label="Original captured page and extracted text"
                  className="bg-white border border-[#182230]/15 rounded-2xl p-6 space-y-5"
                >
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="text-base font-semibold text-[#182230] flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                      <span>Full Source Text ({activeLesson.rawText.length.toLocaleString()} chars)</span>
                    </h2>
                    {activeLesson.sourceUrl && (
                      <a
                        href={activeLesson.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-mono text-[#1D4ED8] hover:underline truncate max-w-xs"
                      >
                        OpenStax Source
                      </a>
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

                  <pre className="p-4 bg-[#F7F8FA] border border-[#182230]/10 rounded-xl text-xs font-mono text-[#182230]/80 whitespace-pre-wrap max-h-80 overflow-y-auto leading-relaxed">
                    {activeLesson.rawText}
                  </pre>
                </section>
              )}

              {/* Verbatim Sequential Module Reader */}
              {hasModules && activeModule ? (
                <div className="space-y-5">
                  {/* Module Stepper Bar */}
                  <div className="bg-white border border-[#182230]/10 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-[#182230]">
                        Lesson Modules · Read & pass in order
                      </p>
                      <span className="text-xs font-mono tabular-nums text-[#182230]/65">
                        Module {safeModuleIndex + 1} of {modules.length}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {modules.map((mod, mIdx) => {
                        const unlocked = isModuleUnlocked(
                          mIdx,
                          modules,
                          completedModuleIds,
                          isCompleted
                        );
                        const done = isCompleted || completedModuleIds.includes(mod.id);
                        const isActiveMod = mIdx === safeModuleIndex;
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            disabled={!unlocked}
                            onClick={() => onSelectModule(activeLesson.id, mIdx)}
                            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                              isActiveMod
                                ? 'bg-[#1D4ED8] text-white'
                                : done
                                  ? 'bg-[#F7F8FA] border border-[#1D4ED8]/35 text-[#1D4ED8] hover:bg-[#1D4ED8]/8'
                                  : unlocked
                                    ? 'bg-[#F7F8FA] border border-[#182230]/15 text-[#182230] hover:border-[#1D4ED8]'
                                    : 'bg-[#F7F8FA] border border-[#182230]/8 text-[#182230]/40'
                            }`}
                          >
                            {done ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : !unlocked ? (
                              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : null}
                            <span className="font-mono tabular-nums">M{mIdx + 1}</span>
                            <span className="hidden sm:inline truncate max-w-[140px]">
                              {mod.title.replace(/^Module\s+\d+:\s*/i, '')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Verbatim Module Content Card */}
                  <section
                    key={activeModule.id}
                    aria-label={activeModule.title}
                    className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 space-y-6"
                  >
                    <div className="space-y-1.5 pb-4 border-b border-[#182230]/10">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#1D4ED8]">
                        <span>
                          MODULE {safeModuleIndex + 1} OF {modules.length} · FULL TEXTBOOK TEXT
                        </span>
                        <span className="text-[#182230]/60">
                          ~{activeModule.estimatedMinutes} min read
                        </span>
                      </div>
                      <h2 className="text-xl md:text-2xl font-bold text-[#182230] leading-snug">
                        {activeModule.title}
                      </h2>
                      {activeModuleResult && (
                        <p className="text-xs font-medium text-[#1D4ED8] flex items-center gap-1.5 pt-1">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="tabular-nums">
                            Module Quiz Passed ({activeModuleResult.score}/{activeModuleResult.total} · {activeModuleResult.percentage}%)
                          </span>
                        </p>
                      )}
                    </div>

                    <VerbatimBlockRenderer blocks={activeModule.blocks} />

                    {/* Module-Specific Quiz Gate (5–10 randomized questions, separate from exercises) */}
                    <div className="pt-5 border-t border-[#182230]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-semibold text-[#182230]">
                          {isActiveModuleCompleted
                            ? `Module ${safeModuleIndex + 1} Completed`
                            : `Pass Module ${safeModuleIndex + 1} Check (5–10 Questions)`}
                        </h3>
                        <p className="text-xs text-[#182230]/70">
                          {isActiveModuleCompleted
                            ? hasNextModule
                              ? 'You unlocked the next module. Continue reading or retake a fresh randomized module quiz.'
                              : 'All modules complete! Scroll down to complete the Conceptual Questions & Problems & Exercises.'
                            : 'Answer 5–10 randomized questions drawn strictly from this module (70% needed) to unlock the next module. Separate from end-of-lesson exercises.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onStartModuleQuiz(activeLesson, activeModule, safeModuleIndex)}
                          className="min-h-[46px] px-5 py-2.5 bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {resumableModuleQuizAttempt
                            ? `Resume M${safeModuleIndex + 1} Quiz (Q${resumableModuleQuizAttempt.currentIndex + 1}/${resumableModuleQuizAttempt.questions.length})`
                            : isActiveModuleCompleted
                              ? `Retake M${safeModuleIndex + 1} Quiz`
                              : `Take Module ${safeModuleIndex + 1} Quiz`}
                        </button>

                        {hasNextModule && nextModuleUnlocked && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectModule(activeLesson.id, safeModuleIndex + 1);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="min-h-[46px] px-4 py-2.5 bg-[#182230]/6 text-[#182230] text-xs sm:text-sm font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <span>Next Module</span>
                            <ArrowRight className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              ) : (
                /* Fallback Bite-Sized Chunks for non-module courses */
                <div className="space-y-5">
                  {activeLesson.chunks.map((chunk, cIdx) => (
                    <section
                      key={chunk.id}
                      className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 space-y-5"
                    >
                      <div className="space-y-2">
                        <span className="font-mono text-xs font-medium text-[#1D4ED8] tabular-nums">
                          {String(cIdx + 1).padStart(2, '0')} / Study Concept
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
              )}

              {/* OpenStax Conceptual Questions & Problems & Exercises Workbook */}
              {hasExercises && (
                allModulesDone ? (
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
                ) : (
                  <div className="bg-white border border-[#182230]/10 rounded-2xl p-6 flex items-center gap-3 text-sm text-[#182230]/70">
                    <Lock className="w-4 h-4 text-[#182230]/50 shrink-0" aria-hidden="true" />
                    <span>
                      Pass all {modules.length} module quizzes above ({completedModulesInLesson}/{modules.length} completed) to unlock the {exerciseSummary.total} OpenStax Conceptual Questions &amp; Problems &amp; Exercises for this lesson.
                    </span>
                  </div>
                )
              )}

              {/* End-of-Topic Mastery Gate */}
              <footer className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-[#182230]">
                    {isCompleted
                      ? 'Topic Completed'
                      : !allModulesDone
                        ? 'Finish All Modules First'
                        : canTakeQuiz
                          ? 'Ready to Unlock the Next Topic?'
                          : 'Finish the Practice Workbook First'}
                  </h2>
                  <p className="text-sm text-[#182230]/70">
                    {isCompleted
                      ? 'You passed this topic mastery check. You can retake a fresh randomized quiz or continue forward.'
                      : !allModulesDone
                        ? `Complete all ${modules.length} module checks (${completedModulesInLesson}/${modules.length} done) before taking the final Topic Mastery Check.`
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
                        : !allModulesDone
                          ? `Modules ${completedModulesInLesson}/${modules.length}`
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
