import type { ReactNode } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Clock, Flame, Target, TrendingUp, XCircle } from 'lucide-react';
import type { LearningMetricsSummary } from '../utils/studyLogic';

interface AnalyticsViewProps {
  metrics: LearningMetricsSummary;
  onSelectCourse: (courseId: string) => void;
  onOpenLibrary: () => void;
  onResumeStudying: () => void;
  hasAnyCourse: boolean;
  heatmapSlot?: ReactNode;
  syncSlot?: ReactNode;
}

function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Recent';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}

export function AnalyticsView({
  metrics,
  onSelectCourse,
  onOpenLibrary,
  onResumeStudying,
  hasAnyCourse,
  heatmapSlot,
  syncSlot,
}: AnalyticsViewProps) {
  const maxDailyAttempts = Math.max(1, ...metrics.dailyActivity.map((d) => d.attempts));

  return (
    <section aria-labelledby="analytics-heading" className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#182230]/10 pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#1D4ED8]">Performance & Analytics</p>
          <h1 id="analytics-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-[#182230]">
            Study Metrics & Mastery
          </h1>
          <p className="text-sm text-[#182230]/70 max-w-2xl">
            Monitor lesson completion, quiz accuracy, pass consistency, and daily study momentum across your courses.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {hasAnyCourse ? (
            <button
              type="button"
              onClick={onResumeStudying}
              className="min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Resume Studying</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Open Library</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Lessons Mastered</span>
            <BookOpen className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {metrics.lessonsPassed}
            <span className="text-base font-normal text-[#182230]/55">/{metrics.totalLessons}</span>
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
            {metrics.overallCompletionPct}% complete
            {metrics.modulesPassed > 0
              ? ` · ${metrics.modulesPassed} ${metrics.modulesPassed === 1 ? 'module' : 'modules'}`
              : ` · ${metrics.totalCourses} ${metrics.totalCourses === 1 ? 'course' : 'courses'}`}
          </p>
        </div>

        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Average Quiz Score</span>
            <TrendingUp className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {metrics.totalQuizAttempts > 0 ? `${metrics.averageScorePct}%` : '—'}
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
            {metrics.totalQuizAttempts > 0
              ? `Best ${metrics.bestScorePct}% · ${metrics.totalQuizAttempts} ${
                  metrics.totalQuizAttempts === 1 ? 'attempt' : 'attempts'
                }`
              : 'No quiz attempts yet'}
          </p>
        </div>

        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Quiz Pass Rate</span>
            <Target className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {metrics.totalQuizAttempts > 0 ? `${metrics.passRatePct}%` : '—'}
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
            {metrics.passedAttempts} passed of {metrics.totalQuizAttempts} · 70% threshold
          </p>
        </div>

        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Study Time & Streak</span>
            <Flame className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {metrics.estimatedStudyMinutes} min
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#182230]/55" aria-hidden="true" />
            <span>
              {metrics.currentStreakDays}{' '}
              {metrics.currentStreakDays === 1 ? 'day streak' : 'days streak'}
            </span>
          </p>
        </div>
      </div>

      {heatmapSlot}

      {/* 2-Column Analytical Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: 7-Day Activity Chart */}
        <div className="lg:col-span-7 bg-white border border-[#182230]/10 rounded-2xl p-6 space-y-5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#182230]">7-Day Quiz Activity</h2>
              <p className="text-xs text-[#182230]/65 mt-0.5">
                Daily completed quiz checks and average score percentage
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#182230]/65">
              Last 7 days
            </span>
          </div>

          <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-44 pt-4 border-b border-[#182230]/10 pb-3">
            {metrics.dailyActivity.map((day) => {
              const barPct =
                day.attempts > 0 ? Math.max(18, Math.round((day.attempts / maxDailyAttempts) * 100)) : 6;
              return (
                <div key={day.dateKey} className="flex flex-col items-center justify-end h-full gap-2">
                  <span className="text-[11px] font-mono tabular-nums text-[#182230]/75">
                    {day.attempts > 0 ? `${day.avgScorePct}%` : '·'}
                  </span>
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className={`w-full max-w-[36px] rounded-t-lg transition-all ${
                        day.attempts > 0 ? 'bg-[#1D4ED8]' : 'bg-[#182230]/10'
                      }`}
                      style={{ height: `${barPct}%` }}
                      title={`${day.label}: ${day.attempts} attempts (${day.avgScorePct}% avg)`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-7 gap-1.5 sm:gap-3 text-center">
            {metrics.dailyActivity.map((day) => (
              <div key={day.dateKey} className="space-y-0.5 min-w-0">
                <p className="text-[11px] sm:text-xs font-medium text-[#182230] truncate">{day.label}</p>
                <p className="text-[11px] font-mono tabular-nums text-[#182230]/60 whitespace-nowrap">
                  <span>{day.attempts}</span>
                  <span className="hidden sm:inline">
                    {' '}
                    {day.attempts === 1 ? 'quiz' : 'quizzes'}
                  </span>
                  <span className="sm:hidden">q</span>
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Per-Course Progress Breakdown */}
        <div className="lg:col-span-5 bg-white border border-[#182230]/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-[#182230]">Course Breakdown</h2>
            <span className="text-xs font-mono tabular-nums text-[#182230]/65">
              {metrics.courseBreakdowns.length} total
            </span>
          </div>

          {metrics.courseBreakdowns.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-[#182230]/65">
                No courses in your library yet.
              </p>
              <button
                type="button"
                onClick={onOpenLibrary}
                className="min-h-[40px] px-4 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
              >
                Go to Library
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#182230]/10">
              {metrics.courseBreakdowns.map((row) => (
                <div key={row.courseId} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#182230] truncate">{row.title}</p>
                      <p className="text-xs text-[#182230]/65 font-mono tabular-nums mt-0.5">
                        {row.lessonsPassed}/{row.totalLessons} lessons · {row.completionPct}%
                        {row.avgQuizPct !== null ? ` · ${row.avgQuizPct}% avg` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectCourse(row.courseId)}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#1D4ED8]/8 rounded-lg transition-colors shrink-0 cursor-pointer"
                    >
                      Study
                    </button>
                  </div>
                  <div className="w-full h-1.5 bg-[#182230]/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1D4ED8] transition-all duration-300"
                      style={{ width: `${row.completionPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Quiz Results Table */}
      <div className="bg-white border border-[#182230]/10 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#182230]/10 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#182230]">Recent Quiz Attempts</h2>
            <p className="text-xs text-[#182230]/65 mt-0.5">
              Latest topic checks recorded across your study sessions
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#182230]/65 whitespace-nowrap shrink-0">
            {metrics.recentAttempts.length} shown
          </span>
        </div>

        {metrics.recentAttempts.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-[#182230]/70 max-w-md mx-auto">
              No quiz attempts recorded yet. Open a lesson and pass its end-of-topic quiz to populate your analytics.
            </p>
            {hasAnyCourse && (
              <button
                type="button"
                onClick={onResumeStudying}
                className="min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
              >
                Open Course to Take Quiz
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile compact rows (no horizontal cutoff) */}
            <div className="md:hidden divide-y divide-[#182230]/10">
              {metrics.recentAttempts.map((attempt) => (
                <div key={attempt.id} className="px-5 py-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-[#182230] leading-snug">
                      {attempt.lessonTitle}
                    </p>
                    {attempt.passed ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Passed</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#182230]/75 shrink-0">
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Retry</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
                    {attempt.courseTitle} · {attempt.score}/{attempt.total} ({attempt.percentage}%) ·{' '}
                    {formatShortDate(attempt.timestamp)}
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#182230]/10 text-xs font-semibold text-[#182230]/65 bg-[#F7F8FA]">
                    <th className="py-3 px-6">Topic</th>
                    <th className="py-3 px-4">Course</th>
                    <th className="py-3 px-4">Score</th>
                    <th className="py-3 px-4">Outcome</th>
                    <th className="py-3 px-6 text-right">Completed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#182230]/10 text-sm">
                  {metrics.recentAttempts.map((attempt) => (
                    <tr key={attempt.id} className="min-h-[44px] hover:bg-[#F7F8FA]/60">
                      <td className="py-3 px-6 font-medium text-[#182230] max-w-[240px] truncate">
                        {attempt.lessonTitle}
                      </td>
                      <td className="py-3 px-4 text-[#182230]/75 max-w-[200px] truncate">
                        {attempt.courseTitle}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#182230]">
                        {attempt.score}/{attempt.total} · {attempt.percentage}%
                      </td>
                      <td className="py-3 px-4">
                        {attempt.passed ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8]">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            <span>Passed</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#182230]/75">
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            <span>Retry</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-6 text-right text-xs font-mono tabular-nums text-[#182230]/65 whitespace-nowrap">
                        {formatShortDate(attempt.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {syncSlot}
    </section>
  );
}
