import { Flame, CalendarCheck, Award } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ContributionDay, ContributionSummary, HeatmapLevel } from '../utils/contributionStreak';

interface ContributionHeatmapProps {
  summary: ContributionSummary;
  compact?: boolean;
  onOpenAnalytics?: () => void;
}

const LEVEL_COLORS: Record<HeatmapLevel, string> = {
  0: 'bg-[#EBEEF2]',
  1: 'bg-[#BFDBFE]',
  2: 'bg-[#60A5FA]',
  3: 'bg-[#2563EB]',
  4: 'bg-[#1E3A8A]',
};

const DAY_LABELS: Array<{ row: number; text: string }> = [
  { row: 1, text: 'Mon' },
  { row: 3, text: 'Wed' },
  { row: 5, text: 'Fri' },
];

export function ContributionHeatmap({
  summary,
  compact = false,
  onOpenAnalytics,
}: ContributionHeatmapProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [selectedDay, setSelectedDay] = useState<ContributionDay | null>(() => {
    const allDays = summary.weeks.flat();
    return allDays.find((d) => d.isToday) || null;
  });

  useEffect(() => {
    // Scroll to the rightmost (most recent) weeks on mount
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [summary.weeks.length]);

  const formatDaySummary = (day: ContributionDay): string => {
    if (day.isFuture) return `${day.displayDate} · Upcoming day`;
    if (day.count === 0) return `${day.displayDate} · No check-in yet`;
    const parts: string[] = [];
    if (day.lessonsCompleted > 0) {
      parts.push(`${day.lessonsCompleted} ${day.lessonsCompleted === 1 ? 'lesson' : 'lessons'}`);
    }
    if (day.modulesCompleted > 0) {
      parts.push(`${day.modulesCompleted} ${day.modulesCompleted === 1 ? 'module' : 'modules'}`);
    }
    return `${day.displayDate} · ${parts.join(' & ')} completed`;
  };

  const monthByWeek = new Map(summary.monthLabels.map((m) => [m.weekIndex, m.label]));

  return (
    <div
      className={`bg-white border border-[#182230]/10 rounded-2xl ${
        compact ? 'p-4 sm:p-5 space-y-4' : 'p-5 sm:p-6 space-y-5'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
            <h2 className={`${compact ? 'text-sm' : 'text-base'} font-bold text-[#182230]`}>
              Daily Study Check-In & Streak
            </h2>
          </div>
          <p className="text-xs text-[#182230]/65">
            Every day you finish a lesson or module colors its square. Deeper blue means more completed that day.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 shrink-0 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-[#182230] font-semibold">
            <Flame className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
            {summary.currentStreakDays}d streak
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#182230]/70">
            <Award className="w-3.5 h-3.5 text-[#182230]/55" aria-hidden="true" />
            Best {summary.longestStreakDays}d
          </span>
          <span className="text-[#182230]/65">
            {summary.activeDaysCount} active {summary.activeDaysCount === 1 ? 'day' : 'days'}
          </span>
        </div>
      </div>

      {/* Contribution Grid */}
      <div
        ref={scrollRef}
        className="overflow-x-auto pb-1"
        role="region"
        aria-label="Study check-in calendar heatmap"
      >
        <div className="inline-flex flex-col gap-1.5 min-w-max">
          {/* Month labels */}
          <div className="flex items-center pl-8 gap-[3px] sm:gap-[4px] text-[10px] text-[#182230]/55 font-mono">
            {summary.weeks.map((_, wIdx) => (
              <div key={wIdx} className="w-[13px] sm:w-[15px] shrink-0 whitespace-nowrap overflow-visible">
                {monthByWeek.get(wIdx) || ''}
              </div>
            ))}
          </div>

          {/* 7 rows (Sun..Sat) */}
          <div className="flex gap-1.5">
            <div className="grid grid-rows-7 gap-[3px] sm:gap-[4px] w-7 text-[10px] text-[#182230]/50 font-mono pr-1">
              {[0, 1, 2, 3, 4, 5, 6].map((row) => {
                const match = DAY_LABELS.find((d) => d.row === row);
                return (
                  <span key={row} className="h-[13px] sm:h-[15px] leading-[13px] sm:leading-[15px] text-right">
                    {match ? match.text : ''}
                  </span>
                );
              })}
            </div>

            <div className="flex gap-[3px] sm:gap-[4px]">
              {summary.weeks.map((week, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-[3px] sm:gap-[4px]">
                  {week.map((day) => {
                    const isSelected = selectedDay?.dateKey === day.dateKey;
                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        aria-label={formatDaySummary(day)}
                        title={formatDaySummary(day)}
                        onClick={() => setSelectedDay(day)}
                        className={`w-[13px] h-[13px] sm:w-[15px] sm:h-[15px] rounded-[3px] transition-transform cursor-pointer ${
                          day.isFuture ? 'bg-[#F7F8FA] border border-[#182230]/6' : LEVEL_COLORS[day.level]
                        } ${
                          isSelected
                            ? 'ring-2 ring-[#182230] ring-offset-1'
                            : day.isToday
                              ? 'ring-1 ring-[#1D4ED8]/70'
                              : 'hover:ring-1 hover:ring-[#182230]/40'
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer: Selected day breakdown + Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-[#182230]/8">
        <p className="text-xs text-[#182230]/75 font-mono tabular-nums">
          {selectedDay
            ? formatDaySummary(selectedDay)
            : `${summary.totalCompletions} total completions in window`}
        </p>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] text-[#182230]/60">
            <span>Less</span>
            {([0, 1, 2, 3, 4] as HeatmapLevel[]).map((lvl) => (
              <span
                key={lvl}
                className={`w-[11px] h-[11px] rounded-[2px] ${LEVEL_COLORS[lvl]}`}
                aria-hidden="true"
              />
            ))}
            <span>More</span>
          </div>

          {compact && onOpenAnalytics && (
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer whitespace-nowrap"
            >
              Full Stats
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
