import type { CourseProgress, CourseRecord, LessonData } from '../types/course';
import type { StudyAttemptEvent } from './studyLogic';

export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export interface ContributionDay {
  dateKey: string;
  displayDate: string;
  shortDate: string;
  count: number;
  lessonsCompleted: number;
  modulesCompleted: number;
  level: HeatmapLevel;
  dayOfWeek: number; // 0 = Sun, 6 = Sat
  isToday: boolean;
  isFuture: boolean;
}

export interface MonthLabel {
  label: string;
  weekIndex: number;
}

export interface ContributionSummary {
  weeks: ContributionDay[][];
  monthLabels: MonthLabel[];
  currentStreakDays: number;
  longestStreakDays: number;
  activeDaysCount: number;
  totalCompletions: number;
  todayCount: number;
  maxDayCount: number;
  byDateKey: Record<string, ContributionDay>;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function intensityLevelForCount(count: number): HeatmapLevel {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

/**
 * Computes a GitHub-contribution-style calendar grid and streak summary from
 * passed lessons, passed module quizzes, and attempt history.
 * Deeper color level = more lessons/modules completed on that day.
 */
export function computeContributionHeatmap(params: {
  courses: CourseRecord[];
  progressMap: Record<string, CourseProgress>;
  attemptHistory: StudyAttemptEvent[];
  weeksCount?: number;
  now?: Date;
}): ContributionSummary {
  const now = params.now || new Date();
  const weeksCount = Math.max(4, Math.min(53, params.weeksCount ?? 26));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(today);

  // Deduplicate completed items per day so repeated syncs never double-count
  const lessonSetsByDay = new Map<string, Set<string>>();
  const moduleSetsByDay = new Map<string, Set<string>>();

  const recordLesson = (iso: string | undefined, uniqueKey: string) => {
    if (!iso) return;
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return;
    const key = toLocalDateKey(dt);
    let set = lessonSetsByDay.get(key);
    if (!set) {
      set = new Set();
      lessonSetsByDay.set(key, set);
    }
    set.add(uniqueKey);
  };

  const recordModule = (iso: string | undefined, uniqueKey: string) => {
    if (!iso) return;
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return;
    const key = toLocalDateKey(dt);
    let set = moduleSetsByDay.get(key);
    if (!set) {
      set = new Set();
      moduleSetsByDay.set(key, set);
    }
    set.add(uniqueKey);
  };

  for (const [courseId, prog] of Object.entries(params.progressMap || {})) {
    if (prog?.quizResults) {
      for (const [lessonId, res] of Object.entries(prog.quizResults)) {
        if (res?.passed) {
          recordLesson(res.completedAt || prog.updatedAt, `${courseId}:l:${lessonId}`);
        }
      }
    }
    if (prog?.moduleQuizResults) {
      for (const [moduleId, res] of Object.entries(prog.moduleQuizResults)) {
        if (res?.passed) {
          recordModule(res.completedAt || prog.updatedAt, `${courseId}:m:${moduleId}`);
        }
      }
    }
  }

  for (const evt of params.attemptHistory || []) {
    if (!evt?.passed) continue;
    const isMod = evt.lessonId.includes('-m') && /:mod$/i.test(evt.id);
    if (isMod) {
      recordModule(evt.timestamp, `${evt.courseId}:m:${evt.lessonId}`);
    } else {
      recordLesson(evt.timestamp, `${evt.courseId}:l:${evt.lessonId}`);
    }
  }

  // Align grid to Sunday start, ending on the Saturday of the current week
  const endSaturday = new Date(today);
  endSaturday.setDate(today.getDate() + (6 - today.getDay()));

  const startSunday = new Date(endSaturday);
  startSunday.setDate(endSaturday.getDate() - (weeksCount * 7 - 1));

  const longFmt = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const shortFmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short' });

  const weeks: ContributionDay[][] = [];
  const monthLabels: MonthLabel[] = [];
  const byDateKey: Record<string, ContributionDay> = {};
  let lastMonth = -1;
  let totalCompletions = 0;
  let activeDaysCount = 0;
  let maxDayCount = 0;

  for (let w = 0; w < weeksCount; w++) {
    const col: ContributionDay[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(startSunday);
      cellDate.setDate(startSunday.getDate() + w * 7 + d);
      const dateKey = toLocalDateKey(cellDate);
      const isFuture = cellDate.getTime() > today.getTime();
      const lessonsCompleted = isFuture ? 0 : lessonSetsByDay.get(dateKey)?.size || 0;
      const modulesCompleted = isFuture ? 0 : moduleSetsByDay.get(dateKey)?.size || 0;
      const count = lessonsCompleted + modulesCompleted;

      if (!isFuture && count > 0) {
        activeDaysCount += 1;
        totalCompletions += count;
        if (count > maxDayCount) maxDayCount = count;
      }

      if (d === 0 && cellDate.getMonth() !== lastMonth) {
        monthLabels.push({ label: monthFmt.format(cellDate), weekIndex: w });
        lastMonth = cellDate.getMonth();
      }

      const dayObj: ContributionDay = {
        dateKey,
        displayDate: longFmt.format(cellDate),
        shortDate: shortFmt.format(cellDate),
        count,
        lessonsCompleted,
        modulesCompleted,
        level: isFuture ? 0 : intensityLevelForCount(count),
        dayOfWeek: d,
        isToday: dateKey === todayKey,
        isFuture,
      };
      col.push(dayObj);
      byDateKey[dateKey] = dayObj;
    }
    weeks.push(col);
  }

  // Compute all active date keys (including older history outside the visible grid window)
  const allActiveKeys = new Set<string>([
    ...lessonSetsByDay.keys(),
    ...moduleSetsByDay.keys(),
  ]);

  const sortedActiveDays = Array.from(allActiveKeys).sort();
  let longestStreakDays = 0;
  let run = 0;
  let prevTime = -Infinity;
  for (const key of sortedActiveDays) {
    const [y, m, d] = key.split('-').map(Number);
    const t = new Date(y, m - 1, d).getTime();
    const diffDays = Math.round((t - prevTime) / (24 * 60 * 60 * 1000));
    if (diffDays === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
    prevTime = t;
  }

  // Current streak (starts today if checked in, otherwise yesterday)
  let currentStreakDays = 0;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const startOffset = allActiveKeys.has(todayKey)
    ? 0
    : allActiveKeys.has(toLocalDateKey(yesterday))
      ? 1
      : -1;
  if (startOffset >= 0) {
    for (let i = startOffset; i < 1095; i++) {
      const check = new Date(today);
      check.setDate(today.getDate() - i);
      if (allActiveKeys.has(toLocalDateKey(check))) {
        currentStreakDays += 1;
      } else {
        break;
      }
    }
  }

  // Drop crowded labels when a leading or consecutive month spans < 3 week columns
  const spacedMonthLabels = monthLabels.filter((m, idx) => {
    const next = monthLabels[idx + 1];
    if (!next) return true;
    return next.weekIndex - m.weekIndex >= 3;
  });

  return {
    weeks,
    monthLabels: spacedMonthLabels,
    currentStreakDays,
    longestStreakDays,
    activeDaysCount,
    totalCompletions,
    todayCount: byDateKey[todayKey]?.count || 0,
    maxDayCount,
    byDateKey,
  };
}

/**
 * Checks whether a module index within a lesson is unlocked under sequential rules.
 * Module 0 is always unlocked; Module i (i > 0) unlocks once Module i - 1 is passed.
 */
export function isModuleUnlocked(
  moduleIndex: number,
  orderedModules: Array<{ id: string }>,
  completedModuleIds: string[] | undefined,
  lessonAlreadyCompleted = false
): boolean {
  if (lessonAlreadyCompleted) return true;
  if (moduleIndex <= 0) return true;
  const prev = orderedModules[moduleIndex - 1];
  if (!prev) return false;
  return Boolean(completedModuleIds?.includes(prev.id));
}

/**
 * Returns true if every module in a lesson has been passed (or the lesson has no modules).
 */
export function areAllModulesCompleted(
  lesson: Pick<LessonData, 'modules'>,
  completedModuleIds: string[] | undefined,
  lessonAlreadyCompleted = false
): boolean {
  if (lessonAlreadyCompleted) return true;
  const mods = lesson.modules || [];
  if (mods.length === 0) return true;
  const doneSet = new Set(completedModuleIds || []);
  return mods.every((m) => doneSet.has(m.id));
}

/**
 * Chooses a random question count between 5 and 10 (inclusive) for module quizzes,
 * bounded to the available pool size.
 */
export function pickModuleQuizCount(poolLength: number, rng: () => number = Math.random): number {
  const desired = 5 + Math.floor(rng() * 6); // 5..10
  return Math.max(1, Math.min(desired, Math.max(poolLength, 5)));
}
