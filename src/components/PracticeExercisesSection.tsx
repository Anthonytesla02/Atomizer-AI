import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Loader2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/apiBase';
import type {
  ExerciseSubmissionRecord,
  LessonData,
  PracticeExercise,
} from '../types/course';
import {
  clearSavedExerciseDraft,
  loadSavedExerciseDraft,
  loadSavedExercisePosition,
  resolveRestoredExerciseIndex,
  saveSavedExerciseDraft,
  saveSavedExercisePosition,
} from '../utils/sessionPersistence';
import {
  computeExerciseProgress,
  gradeExerciseAnswerLocally,
  QUIZ_PASS_THRESHOLD,
} from '../utils/studyLogic';
import { CompletionAnimation, CompletionModalOverlay } from './CompletionAnimation';

interface PracticeExercisesSectionProps {
  scopeId: string;
  courseId: string;
  lesson: LessonData;
  submissions: Record<string, ExerciseSubmissionRecord>;
  savedPosition?: number | null;
  onSavePosition?: (lessonId: string, index: number) => void;
  onSaveSubmission: (lessonId: string, record: ExerciseSubmissionRecord) => void;
  onUnlockIfComplete: () => void;
}

function formatKindLabel(kind: PracticeExercise['kind']): string {
  if (kind === 'conceptual') return 'Conceptual Question';
  if (kind === 'problem') return 'Problem & Exercise';
  return 'Exercise';
}

export function PracticeExercisesSection({
  scopeId,
  courseId,
  lesson,
  submissions,
  savedPosition,
  onSavePosition,
  onSaveSubmission,
  onUnlockIfComplete,
}: PracticeExercisesSectionProps) {
  const exercises = useMemo(() => lesson.exercises || [], [lesson.exercises]);
  const summary = useMemo(
    () => computeExerciseProgress(exercises, submissions, QUIZ_PASS_THRESHOLD),
    [exercises, submissions]
  );

  const getRestoredIdx = () => {
    const localPos = loadSavedExercisePosition(scopeId, courseId, lesson.id);
    const effectivePos = localPos ?? savedPosition ?? null;
    return resolveRestoredExerciseIndex(effectivePos, exercises, submissions);
  };

  const [activeIdx, setActiveIdx] = useState(getRestoredIdx);
  const [draftAnswer, setDraftAnswer] = useState(() => {
    const initialEx = exercises[getRestoredIdx()];
    if (!initialEx) return '';
    const sub = submissions[initialEx.id];
    return sub ? sub.userAnswer : loadSavedExerciseDraft(scopeId, courseId, lesson.id, initialEx.id);
  });
  const [isEditingExisting, setIsEditingExisting] = useState(false);
  const [grading, setGrading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const [celebration, setCelebration] = useState<{
    variant: 'workbook-conceptual' | 'workbook-problems';
    title: string;
    subtitle: string;
    percentage: number;
    scoreLabel: string;
  } | null>(null);
  const userNavigatedLessonRef = useRef<string | null>(null);

  // Restore exact saved question position whenever switching lessons or scope/course
  useEffect(() => {
    userNavigatedLessonRef.current = null;
    const restored = getRestoredIdx();
    setActiveIdx(restored);
    const targetEx = exercises[restored];
    const targetSub = targetEx ? submissions[targetEx.id] : undefined;
    setDraftAnswer(
      targetEx
        ? targetSub
          ? targetSub.userAnswer
          : loadSavedExerciseDraft(scopeId, courseId, lesson.id, targetEx.id)
        : ''
    );
    setIsEditingExisting(false);
    setErrorMsg(null);
    setShowList(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id, scopeId, courseId]);

  // Apply remote savedPosition only if no local position exists and user hasn't navigated this lesson yet
  useEffect(() => {
    if (typeof savedPosition !== 'number') return;
    if (userNavigatedLessonRef.current === lesson.id) return;
    if (loadSavedExercisePosition(scopeId, courseId, lesson.id) !== null) return;
    const resolved = resolveRestoredExerciseIndex(savedPosition, exercises, submissions);
    setActiveIdx(resolved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPosition, lesson.id, scopeId, courseId]);

  // Sync draft text when changing active question
  const current = exercises[activeIdx];
  const existingSub = current ? submissions[current.id] : undefined;

  useEffect(() => {
    if (!current) return;
    if (existingSub) {
      setDraftAnswer(existingSub.userAnswer);
    } else {
      setDraftAnswer(loadSavedExerciseDraft(scopeId, courseId, lesson.id, current.id));
    }
    setIsEditingExisting(false);
    setErrorMsg(null);
  }, [current?.id, existingSub?.submittedAt, scopeId, courseId, lesson.id]);

  if (exercises.length === 0) return null;

  const showEditor = !existingSub || isEditingExisting;
  const conceptualCount = exercises.filter((e) => e.kind === 'conceptual').length;
  const problemCount = exercises.length - conceptualCount;

  // Enforce sequential one-by-one forward progression: can view any graded question or the first ungraded question
  const furthestUnlockedIdx = exercises.findIndex((ex) => !submissions[ex.id]);
  const maxReachableIdx = furthestUnlockedIdx === -1 ? exercises.length - 1 : furthestUnlockedIdx;

  function goToExercise(nextIdx: number, allowNextBeyondCurrent = false) {
    const upperBound = allowNextBeyondCurrent
      ? Math.min(exercises.length - 1, maxReachableIdx + 1)
      : maxReachableIdx;
    const clamped = Math.max(0, Math.min(nextIdx, upperBound));
    userNavigatedLessonRef.current = lesson.id;
    setActiveIdx(clamped);
    saveSavedExercisePosition(scopeId, courseId, lesson.id, clamped);
    onSavePosition?.(lesson.id, clamped);
  }

  function handleDraftChange(nextValue: string) {
    setDraftAnswer(nextValue);
    if (current && !existingSub) {
      saveSavedExerciseDraft(scopeId, courseId, lesson.id, current.id, nextValue);
    }
  }

  async function handleSubmitAndGrade() {
    if (!current) return;
    const cleaned = draftAnswer.trim();
    if (!cleaned) {
      setErrorMsg('Write your answer before submitting for grading.');
      return;
    }

    setGrading(true);
    setErrorMsg(null);
    let graded: { isCorrect: boolean; scorePct: number; feedback: string };

    try {
      const res = await fetch(buildApiUrl('/api/exercises/grade'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: current.prompt,
          referenceAnswer: current.referenceAnswer,
          userAnswer: cleaned,
          kind: current.kind,
        }),
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as {
          isCorrect?: boolean;
          scorePct?: number;
          feedback?: string;
        };
        if (typeof data.scorePct === 'number') {
          graded = {
            isCorrect: Boolean(data.isCorrect),
            scorePct: Math.max(0, Math.min(100, Math.round(data.scorePct))),
            feedback: data.feedback || 'Answer compared against reference solution.',
          };
        } else {
          graded = gradeExerciseAnswerLocally(cleaned, current.referenceAnswer);
        }
      } else {
        graded = gradeExerciseAnswerLocally(cleaned, current.referenceAnswer);
      }
    } catch {
      graded = gradeExerciseAnswerLocally(cleaned, current.referenceAnswer);
    }

    const record: ExerciseSubmissionRecord = {
      exerciseId: current.id,
      userAnswer: cleaned,
      isCorrect: graded.isCorrect,
      scorePct: graded.scorePct,
      feedback: graded.feedback,
      submittedAt: new Date().toISOString(),
    };

    // Detect distinct workbook milestones right as the final question of each group is graded
    const nextSubs: Record<string, ExerciseSubmissionRecord> = {
      ...submissions,
      [current.id]: record,
    };
    const nextSummary = computeExerciseProgress(exercises, nextSubs, QUIZ_PASS_THRESHOLD);
    const conceptualExercises = exercises.filter((e) => e.kind === 'conceptual');
    const problemExercises = exercises.filter((e) => e.kind !== 'conceptual');
    const prevConceptualDone =
      conceptualExercises.length > 0 &&
      conceptualExercises.every((e) => Boolean(submissions[e.id]));
    const nextConceptualDone =
      conceptualExercises.length > 0 &&
      conceptualExercises.every((e) => Boolean(nextSubs[e.id]));
    const prevAllPassed = summary.allGraded && summary.passed;
    const nextAllPassed = nextSummary.allGraded && nextSummary.passed;

    clearSavedExerciseDraft(scopeId, courseId, lesson.id, current.id);
    onSaveSubmission(lesson.id, record);
    saveSavedExercisePosition(scopeId, courseId, lesson.id, activeIdx);
    onSavePosition?.(lesson.id, activeIdx);
    setIsEditingExisting(false);
    setGrading(false);
    onUnlockIfComplete();

    if (!prevAllPassed && nextAllPassed) {
      const isConceptualOnly = problemExercises.length === 0 && conceptualExercises.length > 0;
      setCelebration({
        variant: isConceptualOnly ? 'workbook-conceptual' : 'workbook-problems',
        title: isConceptualOnly
          ? 'Conceptual Questions Mastered!'
          : 'Problems & Exercises Mastered!',
        subtitle: `All ${nextSummary.total} OpenStax questions passed. You can now take the Topic Mastery Check below to unlock the next lesson.`,
        percentage: nextSummary.avgScorePct,
        scoreLabel: `${nextSummary.total} of ${nextSummary.total} graded`,
      });
    } else if (!prevConceptualDone && nextConceptualDone && problemExercises.length > 0) {
      const cAvg = Math.round(
        conceptualExercises.reduce((sum, e) => sum + (nextSubs[e.id]?.scorePct || 0), 0) /
          conceptualExercises.length
      );
      setCelebration({
        variant: 'workbook-conceptual',
        title: 'All Conceptual Questions Complete!',
        subtitle: `Nice work! Move on to the ${problemExercises.length} Problems & Exercises to finish this workbook.`,
        percentage: cAvg,
        scoreLabel: `${conceptualExercises.length} conceptual graded`,
      });
    }
  }

  function handleNext() {
    if (activeIdx + 1 < exercises.length && activeIdx + 1 <= maxReachableIdx + (existingSub ? 1 : 0)) {
      goToExercise(activeIdx + 1, Boolean(existingSub));
    }
  }

  const progressPct = Math.round((summary.gradedCount / summary.total) * 100);

  return (
    <section
      aria-labelledby="workbook-heading"
      className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 space-y-6"
    >
      {/* Header & Progress */}
      <div className="space-y-3 pb-4 border-b border-[#182230]/10">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-mono text-xs font-medium text-[#1D4ED8] tabular-nums">
              PRACTICE WORKBOOK · REQUIRED TO UNLOCK NEXT TOPIC
            </p>
            <h2 id="workbook-heading" className="text-xl font-bold text-[#182230]">
              Conceptual Questions &amp; Problems &amp; Exercises
            </h2>
            <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
              {conceptualCount > 0 && `${conceptualCount} conceptual · `}
              {problemCount > 0 && `${problemCount} problems/exercises · `}
              Solve every question one by one ({QUIZ_PASS_THRESHOLD}% avg required)
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowList((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-[#182230] bg-[#182230]/5 hover:bg-[#182230]/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="font-mono tabular-nums">
              {summary.gradedCount}/{summary.total} Graded
            </span>
            {showList ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#182230]/70 font-mono tabular-nums">
            <span>
              {summary.allGraded
                ? summary.passed
                  ? `All ${summary.total} questions passed`
                  : `All ${summary.total} graded · Revise missed items to reach ${QUIZ_PASS_THRESHOLD}%`
                : `${summary.gradedCount} of ${summary.total} solved`}
            </span>
            <span className={summary.passed ? 'text-[#1D4ED8] font-semibold' : ''}>
              Avg: {summary.avgScorePct}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#182230]/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#1D4ED8] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Collapsible Question Overview */}
      {showList && (
        <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#182230]/10 max-h-60 overflow-y-auto space-y-1.5">
          {exercises.map((ex, idx) => {
            const sub = submissions[ex.id];
            const locked = idx > maxReachableIdx;
            const isCurrent = idx === activeIdx;
            return (
              <button
                key={ex.id}
                type="button"
                disabled={locked}
                onClick={() => {
                  goToExercise(idx);
                  setShowList(false);
                }}
                className={`w-full text-left px-3 py-2 min-h-[40px] rounded-lg flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  isCurrent
                    ? 'bg-[#1D4ED8] text-white'
                    : locked
                      ? 'text-[#182230]/40'
                      : 'text-[#182230] hover:bg-[#182230]/6'
                }`}
              >
                <span className="truncate font-medium">
                  {idx + 1}. {formatKindLabel(ex.kind)} #{ex.number}
                </span>
                <span className="font-mono tabular-nums shrink-0">
                  {sub ? `${sub.scorePct}%` : locked ? 'Locked' : 'Next'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Active Single Question Card */}
      {current && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#182230]/65 tabular-nums">
            <span>
              Question {activeIdx + 1} of {exercises.length} · {formatKindLabel(current.kind)} #{current.number}
            </span>
            <span className="text-[#1D4ED8] font-medium">
              {current.answerSource === 'openstax'
                ? 'Official OpenStax Answer Key'
                : 'Worked Reference Solution'}
            </span>
          </div>

          <div className="text-[15.5px] text-[#182230] leading-relaxed whitespace-pre-line max-w-[72ch]">
            {current.prompt}
          </div>

          {current.figureUrl && (
            <figure className="border border-[#182230]/12 rounded-xl overflow-hidden bg-[#F7F8FA]">
              <div className="p-3 bg-white flex items-center justify-center">
                <img
                  src={current.figureUrl}
                  alt={current.figureCaption || `Diagram for question ${current.number}`}
                  className="max-h-72 w-auto object-contain rounded"
                  referrerPolicy="no-referrer"
                />
              </div>
              {current.figureCaption && (
                <figcaption className="px-4 py-2 border-t border-[#182230]/10 text-xs text-[#182230]/70">
                  {current.figureCaption}
                </figcaption>
              )}
            </figure>
          )}

          {/* Answer Editor */}
          {showEditor ? (
            <div className="space-y-3">
              <label
                htmlFor={`answer-input-${current.id}`}
                className="block text-xs font-semibold text-[#182230]/70"
              >
                Your Answer {current.kind !== 'conceptual' ? '(include calculations and units where applicable)' : '(explain clearly in your own words)'}
              </label>
              <textarea
                id={`answer-input-${current.id}`}
                rows={4}
                value={draftAnswer}
                onChange={(e) => handleDraftChange(e.target.value)}
                placeholder={
                  current.kind === 'conceptual'
                    ? 'Write your explanation here...'
                    : 'Type your answer (for multi-part questions, label (a), (b), (c)...)'
                }
                className="w-full p-4 rounded-xl bg-[#F7F8FA] border border-[#182230]/15 text-sm text-[#182230] placeholder:text-[#182230]/40 focus:outline-none focus:border-[#1D4ED8] resize-y"
              />
              {errorMsg && (
                <p role="alert" className="text-xs font-medium text-[#182230]">
                  {errorMsg}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={activeIdx === 0}
                  onClick={() => goToExercise(Math.max(0, activeIdx - 1))}
                  className="min-h-[44px] px-4 py-2 bg-[#182230]/6 text-[#182230] text-sm font-semibold rounded-xl hover:bg-[#182230]/12 disabled:opacity-40 inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Previous</span>
                </button>

                <div className="flex items-center gap-2.5">
                  {existingSub && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftAnswer(existingSub.userAnswer);
                        setIsEditingExisting(false);
                      }}
                      className="min-h-[44px] px-4 py-2 bg-[#182230]/6 text-[#182230] text-sm font-semibold rounded-xl hover:bg-[#182230]/12 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={grading}
                    onClick={() => void handleSubmitAndGrade()}
                    className="min-h-[48px] px-5 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:bg-[#1D4ED8]/60 inline-flex items-center gap-2 cursor-pointer"
                  >
                    {grading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Grading...</span>
                      </>
                    ) : (
                      <span>{existingSub ? 'Re-grade Answer' : 'Submit & Grade Answer'}</span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : existingSub ? (
            <div className="space-y-4">
              {/* Student's Submitted Answer */}
              <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#182230]/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#182230]/65">Your Answer</span>
                  <button
                    type="button"
                    onClick={() => setIsEditingExisting(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Revise &amp; Re-grade</span>
                  </button>
                </div>
                <p className="text-sm text-[#182230] whitespace-pre-line">{existingSub.userAnswer}</p>
              </div>

              {/* Comparison & Grade Result */}
              <div
                className={`p-4 rounded-xl border space-y-3 ${
                  existingSub.isCorrect
                    ? 'bg-[#1D4ED8]/[0.05] border-[#1D4ED8]/30'
                    : 'bg-[#182230]/[0.03] border-[#182230]/20'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#182230]">
                    {existingSub.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#182230]/75" aria-hidden="true" />
                    )}
                    <span>{existingSub.isCorrect ? 'Correct' : 'Needs Revision'}</span>
                  </span>
                  <span className="font-mono text-sm font-bold text-[#1D4ED8] tabular-nums">
                    {existingSub.scorePct}%
                  </span>
                </div>

                <p className="text-sm text-[#182230]/85 leading-relaxed">{existingSub.feedback}</p>

                <div className="pt-2.5 border-t border-[#182230]/10 space-y-1">
                  <p className="text-xs font-semibold text-[#182230]/65">
                    {current.answerSource === 'openstax'
                      ? 'Official OpenStax Answer Key'
                      : 'Worked Reference Solution'}
                  </p>
                  <p className="text-sm text-[#182230] whitespace-pre-line leading-relaxed">
                    {current.referenceAnswer}
                  </p>
                </div>
              </div>

              {/* Navigation Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={activeIdx === 0}
                  onClick={() => goToExercise(Math.max(0, activeIdx - 1))}
                  className="min-h-[44px] px-4 py-2 bg-[#182230]/6 text-[#182230] text-sm font-semibold rounded-xl hover:bg-[#182230]/12 disabled:opacity-40 inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Previous</span>
                </button>

                {activeIdx + 1 < exercises.length && (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="min-h-[48px] px-5 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>Next Question</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Status Footer when all questions have been graded */}
      {summary.allGraded && (
        summary.passed ? (
          <CompletionAnimation
            variant={
              problemCount === 0 && conceptualCount > 0
                ? 'workbook-conceptual'
                : 'workbook-problems'
            }
            title={
              problemCount === 0 && conceptualCount > 0
                ? 'Conceptual Questions Mastered'
                : 'Workbook Passed'
            }
            percentage={summary.avgScorePct}
            scoreLabel={`${summary.total} of ${summary.total} OpenStax questions graded`}
            subtitle="You can now take the Topic Mastery Check below to finalize and unlock the next lesson."
            runKey={`${lesson.id}-${summary.avgScorePct}`}
          />
        ) : (
          <div className="p-4 rounded-xl border text-xs leading-relaxed bg-[#182230]/[0.04] border-[#182230]/15 text-[#182230]">
            {`All ${summary.total} questions are graded, with an average of ${summary.avgScorePct}%. Use "Revise & Re-grade" on lower-scoring questions to reach at least ${QUIZ_PASS_THRESHOLD}% before unlocking the next lesson.`}
          </div>
        )
      )}

      {/* Celebratory Modal Overlay on milestone completion */}
      {celebration && (
        <CompletionModalOverlay
          variant={celebration.variant}
          title={celebration.title}
          subtitle={celebration.subtitle}
          percentage={celebration.percentage}
          scoreLabel={celebration.scoreLabel}
          onClose={() => setCelebration(null)}
        />
      )}
    </section>
  );
}
