import { QUIZ_PASS_THRESHOLD } from './studyLogic';

export interface BlockedAppEntry {
  id: string;
  label: string;
  category: 'social' | 'video' | 'messaging' | 'custom';
  packages: string[];
  domains: string[];
  enabled: boolean;
  isCustom?: boolean;
}

export interface BypassAttemptEvent {
  id: string;
  appLabel: string;
  target: string;
  source: 'app' | 'browser' | 'adult';
  timestamp: string;
}

export type EnforcementMode = 'close_and_mask' | 'mask_over_app';

export interface DailyStudyTarget {
  courseId: string;
  courseTitle: string;
  lessonId: string;
  lessonTitle: string;
  lessonIndex: number;
}

export interface FocusLockState {
  enabled: boolean;
  browserGuardEnabled: boolean;
  strictModeEnabled: boolean;
  enforcementMode: EnforcementMode;
  adultBlockerEnabled: boolean;
  lastBounceMessageIndex: number;
  unlockedDateKey: string | null;
  lastPassedAt: string | null;
  lastPassedLessonTitle: string | null;
  lastPassedScorePct: number | null;
  unlockedDayKeys: string[];
  apps: BlockedAppEntry[];
  bypassEvents: BypassAttemptEvent[];
}

export interface FocusLockNativeStatus {
  isNativeAndroid: boolean;
  accessibilityEnabled: boolean;
  batteryOptimizationIgnored: boolean;
  overlayAllowed: boolean;
  installedPackages: string[];
  pendingBounceApp: string | null;
  pendingBounceSource: 'app' | 'browser' | 'adult' | null;
  pendingStudyLaunch?: boolean;
  pendingStudyCourseId?: string | null;
  pendingStudyLessonId?: string | null;
}

export interface FocusLockComputedStatus {
  isEnabled: boolean;
  isLockedNow: boolean;
  isUnlockedToday: boolean;
  todayDateKey: string;
  requiredPassPct: number;
  msUntilReset: number;
  resetCountdownLabel: string;
  enabledAppCount: number;
  blockedAttemptsToday: number;
  unlockedStreakDays: number;
  recentEventsToday: BypassAttemptEvent[];
}

export const FOCUS_LOCK_STORAGE_KEY_PREFIX = 'atomize_focus_lock_v1_';
export const DEFAULT_PASS_THRESHOLD = QUIZ_PASS_THRESHOLD;

export const DEFAULT_BLOCKED_APPS: BlockedAppEntry[] = [
  {
    id: 'instagram',
    label: 'Instagram',
    category: 'social',
    packages: ['com.instagram.android', 'com.instagram.lite', 'com.instagram.barcelona'],
    domains: ['instagram.com', 'instagr.am'],
    enabled: true,
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    category: 'video',
    packages: ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill', 'com.zhiliaoapp.musically.go'],
    domains: ['tiktok.com', 'vm.tiktok.com'],
    enabled: true,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    category: 'video',
    packages: [
      'com.google.android.youtube',
      'com.google.android.apps.youtube.music',
      'app.revanced.android.youtube',
      'com.vanced.android.youtube',
    ],
    domains: ['youtube.com', 'youtu.be', 'm.youtube.com'],
    enabled: true,
  },
  {
    id: 'facebook',
    label: 'Facebook',
    category: 'social',
    packages: ['com.facebook.katana', 'com.facebook.lite', 'com.facebook.wakizashi'],
    domains: ['facebook.com', 'fb.com', 'fb.watch', 'm.facebook.com'],
    enabled: true,
  },
  {
    id: 'x',
    label: 'X (Twitter)',
    category: 'social',
    packages: ['com.twitter.android', 'com.twitter.android.lite'],
    domains: ['x.com', 'twitter.com', 'mobile.twitter.com'],
    enabled: true,
  },
  {
    id: 'snapchat',
    label: 'Snapchat',
    category: 'social',
    packages: ['com.snapchat.android'],
    domains: ['snapchat.com'],
    enabled: true,
  },
  {
    id: 'reddit',
    label: 'Reddit',
    category: 'social',
    packages: ['com.reddit.frontpage'],
    domains: ['reddit.com', 'old.reddit.com'],
    enabled: true,
  },
  {
    id: 'threads',
    label: 'Threads',
    category: 'social',
    packages: ['com.instagram.barcelona'],
    domains: ['threads.net', 'threads.com'],
    enabled: true,
  },
  {
    id: 'twitch',
    label: 'Twitch',
    category: 'video',
    packages: ['tv.twitch.android.app'],
    domains: ['twitch.tv'],
    enabled: true,
  },
  {
    id: 'pinterest',
    label: 'Pinterest',
    category: 'social',
    packages: ['com.pinterest', 'com.pinterest.twa'],
    domains: ['pinterest.com', 'pin.it'],
    enabled: true,
  },
  {
    id: 'discord',
    label: 'Discord',
    category: 'messaging',
    packages: ['com.discord'],
    domains: ['discord.com', 'discord.gg'],
    enabled: true,
  },
  {
    id: 'telegram',
    label: 'Telegram',
    category: 'messaging',
    packages: ['org.telegram.messenger', 'org.telegram.plus'],
    domains: ['t.me', 'web.telegram.org'],
    enabled: true,
  },
];

export const MONITORED_BROWSER_PACKAGES: string[] = [
  'com.android.chrome',
  'com.chrome.beta',
  'com.chrome.dev',
  'org.mozilla.firefox',
  'org.mozilla.focus',
  'com.sec.android.app.sbrowser',
  'com.microsoft.emmx',
  'com.brave.browser',
  'com.opera.browser',
  'com.opera.mini.native',
  'com.duckduckgo.mobile.android',
  'com.kiwibrowser.browser',
  'com.vivaldi.browser',
  'com.UCMobile.intl',
  'com.mi.globalbrowser',
];

export const ADULT_BLOCKED_DOMAINS: string[] = [
  'pornhub.com', 'xvideos.com', 'xvideos2.com', 'xnxx.com', 'xhamster.com',
  'redtube.com', 'youporn.com', 'spankbang.com', 'eporner.com', 'brazzers.com',
  'onlyfans.com', 'fansly.com', 'chaturbate.com', 'stripchat.com', 'cam4.com',
  'bongacams.com', 'livejasmin.com', 'myfreecams.com', 'camsoda.com', 'jerkmate.com',
  'imlive.com', 'streamate.com', 'flirt4free.com', 'rule34.xxx', 'e621.net',
  'nhentai.net', 'hanime.tv', 'hentaihaven.xxx', 'txxx.com', 'hclips.com',
  'missav.com', 'javhd.com', 'vjav.com', 'tube8.com', 'beeg.com',
  'motherless.com', 'efukt.com', 'daftsex.com', 'hqporner.com', 'sxyprn.com',
  'youjizz.com', 'tnaflix.com', 'drtuber.com', 'sunporno.com', 'nuvid.com',
  'cliphunter.com', 'porntrex.com', 'pornone.com', 'fuq.com', '4tube.com',
  'empflix.com', 'gotporn.com', 'ixxx.com', 'anyporn.com', 'thisvid.com',
  'literotica.com', 'sex.com', 'xxx.com', 'porn.com', 'porngo.com',
  'ok.xxx', 'upornia.com', 'xbabe.com', 'fapello.com', 'coomer.su',
  'kemono.su', 'simpcity.su', 'erome.com', 'redgifs.com', 'imagefap.com',
  'xbooru.com', 'gelbooru.com', 'danbooru.donmai.us', 'manyvids.com', 'clips4sale.com',
  'iwantclips.com', 'loyalfans.com', 'fancentro.com', 'sheer.com', 'slutload.com',
  'camwhores.tv', 'bunkr.sk', 'bunkr.si', 'bunkr.cr',
];

const ADULT_EXPLICIT_TLDS = ['.xxx', '.adult', '.porn', '.sex', '.sexy'];

const ADULT_HOST_KEYWORDS = [
  'pornhub', 'xvideos', 'xnxx', 'xhamster', 'redtube', 'youporn',
  'hentai', 'onlyfans', 'chaturbate', 'stripchat', 'spankbang',
  'rule34', 'camsoda', 'jerkmate', 'brazzers', 'livejasmin',
  'myfreecams', 'bongacams', 'redgifs', 'eporner', 'porntrex',
];

const ADULT_QUERY_REGEX =
  /\b(porn|porno|pornography|xxx|hentai|nsfw|nudes?|sex\s+video|sex\s+clips?|camgirl|blowjob|handjob|milf\s+porn|xnxx|xvideos|pornhub|onlyfans)\b/i;

export const TOUGH_LOVE_BOUNCE_MESSAGES: string[] = [
  'Someone out there is already becoming a pharmacist while you are begging to open {app}. You are not serious.',
  'Your competition is finishing their textbook right now. You are trying to scroll {app}.',
  'You refuse to suffer through one study hour, yet you are ready to sacrifice your future for {app}.',
  'Someone with half your talent is passing you right now simply because they refused to open {app}.',
  'In six months you will hate yourself for choosing {app} over this lesson. Fix it now.',
  'Nobody is coming to rescue your grades or career while you binge {app}.',
  'You claim you want to succeed, yet {app} owns your attention. Prove yourself wrong.',
  'Comfort is quietly destroying your potential. Finish the lesson before you touch {app}.',
  'People who do not deserve your seat are taking it because you keep picking {app}.',
  'Stop pretending you are too tired. You had energy for {app} — use it to learn.',
  'Every time you land on this screen, someone hungrier just pulled ahead of you.',
  'One quiz at 70% stands between you and {app}. If you cannot earn it, you do not deserve the break.',
  'You do not need motivation. You need backbone. Close {app} and do the work.',
  'Your future self is watching you dodge the work for {app}. Stop embarrassing them.',
  'Average people scroll {app} first and complain about results later. Pick your side.',
  'Nobody respects how many hours you wasted on {app}. They respect who mastered the craft.',
  'Excuses feel great for ten minutes and bitter for ten years. Pass the test.',
  'The people you envy are doing the exact chapter you are trying to avoid right now.',
  'Every tap on {app} is a vote against the life you claim you want.',
  'Be angry at this screen — then turn that spite into a 100% score.',
  'If {app} can beat your ambition today, what chance do you have tomorrow?',
  'Stop feeding your distractions and starving your goals. Open the lesson.',
];

export const ADULT_BOUNCE_MESSAGES: string[] = [
  'A few minutes of cheap dopamine will not build your future. Shut it down and get back to work.',
  'You are trading your focus, drive, and self-respect for pixels. Prove you are stronger than an urge.',
  'Real discipline shows up when nobody is watching. Close this tab and open your lesson.',
  'Stop letting impulses hijack your schedule. You are supposed to be in control — act like it.',
  'Nothing worth having ever came from sneaking onto adult sites. Lock in and earn your future.',
  'Every time you give in here, you train yourself to be weak. Break the cycle right now.',
  'Your ambition deserves better than this. Channel that energy into mastering your course.',
  'Do not throw away your mental clarity for something you will regret five minutes later.',
];

export function pickNextBounceMessage(params: {
  appLabel: string;
  source: 'app' | 'browser' | 'adult';
  lastIndex: number;
  rng?: () => number;
}): { message: string; nextIndex: number } {
  const pool = params.source === 'adult' ? ADULT_BOUNCE_MESSAGES : TOUGH_LOVE_BOUNCE_MESSAGES;
  if (pool.length === 0) {
    return { message: 'Close distractions and finish your current lesson.', nextIndex: 0 };
  }
  const safeLast = Number.isFinite(params.lastIndex) && params.lastIndex >= 0 ? Math.floor(params.lastIndex) : -1;
  const rng = params.rng || Math.random;
  let nextIndex = 0;
  if (pool.length > 1) {
    const rawRand = Math.floor(Math.max(0, Math.min(0.999999, rng())) * (pool.length - 1));
    nextIndex = safeLast >= 0 && rawRand >= safeLast ? rawRand + 1 : rawRand;
    nextIndex = nextIndex % pool.length;
  }
  const raw = pool[nextIndex];
  const label = params.appLabel?.trim() || 'this app';
  return {
    message: raw.replace(/\{app\}/g, label),
    nextIndex,
  };
}

/**
 * Selects the next unfinished lesson across ANY course in the user's library
 * (never hardcoded to Chemistry). Prefers the most recently active/in-progress
 * course that still has an unfinished lesson, then falls back to any other
 * unfinished course.
 */
export function selectDailyStudyTarget(args: {
  courses: Array<{ id: string; title: string }>;
  lessonsByCourse: Record<string, Array<{ id: string; title: string }> | undefined>;
  progressMap: Record<
    string,
    { completedLessonIds: string[]; currentLessonId?: string; updatedAt?: string } | undefined
  >;
  activeCourseId?: string;
  preferredLessonId?: string;
}): DailyStudyTarget | null {
  const { courses, lessonsByCourse, progressMap, activeCourseId, preferredLessonId } = args;
  if (!courses || courses.length === 0) return null;

  const findTargetInCourse = (
    course: { id: string; title: string },
    explicitLessonId?: string
  ): DailyStudyTarget | null => {
    const lessons = lessonsByCourse[course.id] || [];
    if (lessons.length === 0) return null;
    const prog = progressMap[course.id];
    const completed = new Set(prog?.completedLessonIds || []);

    // 1. If an explicit uncompleted lesson is open/saved in this course, resume right there
    if (explicitLessonId && !completed.has(explicitLessonId)) {
      const idx = lessons.findIndex((l) => l.id === explicitLessonId);
      if (idx >= 0) {
        return {
          courseId: course.id,
          courseTitle: course.title,
          lessonId: lessons[idx].id,
          lessonTitle: lessons[idx].title,
          lessonIndex: idx,
        };
      }
    }

    // 2. If currentLessonId points to an uncompleted lesson, resume right there
    if (prog?.currentLessonId && !completed.has(prog.currentLessonId)) {
      const idx = lessons.findIndex((l) => l.id === prog.currentLessonId);
      if (idx >= 0) {
        return {
          courseId: course.id,
          courseTitle: course.title,
          lessonId: lessons[idx].id,
          lessonTitle: lessons[idx].title,
          lessonIndex: idx,
        };
      }
    }

    const firstUncompletedIdx = lessons.findIndex((l) => !completed.has(l.id));
    if (firstUncompletedIdx >= 0) {
      return {
        courseId: course.id,
        courseTitle: course.title,
        lessonId: lessons[firstUncompletedIdx].id,
        lessonTitle: lessons[firstUncompletedIdx].title,
        lessonIndex: firstUncompletedIdx,
      };
    }

    return null;
  };

  // 1. Prioritize the course the user is actively studying if it has unfinished lessons
  if (activeCourseId) {
    const active = courses.find((c) => c.id === activeCourseId);
    if (active) {
      // Do not falsely bounce the user to Chemistry 1.0 while their active course's lessons are still loading
      if (!Object.prototype.hasOwnProperty.call(lessonsByCourse, active.id) || lessonsByCourse[active.id] === undefined) {
        return null;
      }
      const hit = findTargetInCourse(active, preferredLessonId);
      if (hit) return hit;
    }
  }

  // 2. Otherwise pick the most recently updated course that still has an unfinished lesson
  const rankedCourses = [...courses].sort((a, b) => {
    const aTime = Date.parse(progressMap[a.id]?.updatedAt || '') || 0;
    const bTime = Date.parse(progressMap[b.id]?.updatedAt || '') || 0;
    return bTime - aTime;
  });

  for (const course of rankedCourses) {
    const hit = findTargetInCourse(course);
    if (hit) return hit;
  }

  // 3. If every loaded course is completed, fall back to the active (or first) course's last/first lesson
  const fallbackCourse =
    (activeCourseId && courses.find((c) => c.id === activeCourseId)) || courses[0];
  const fallbackLessons = lessonsByCourse[fallbackCourse.id] || [];
  if (fallbackLessons.length > 0) {
    return {
      courseId: fallbackCourse.id,
      courseTitle: fallbackCourse.title,
      lessonId: fallbackLessons[0].id,
      lessonTitle: fallbackLessons[0].title,
      lessonIndex: 0,
    };
  }

  return null;
}

export function matchAdultContentTarget(rawUrlOrText: string): string | null {
  const raw = rawUrlOrText.trim().toLowerCase();
  if (!raw) return null;

  const decoded = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();

  const host = decoded
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split(':')[0]
    .trim();

  if (host) {
    for (const tld of ADULT_EXPLICIT_TLDS) {
      if (host.endsWith(tld)) {
        return host;
      }
    }
    for (const domain of ADULT_BLOCKED_DOMAINS) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return domain;
      }
    }
    for (const kw of ADULT_HOST_KEYWORDS) {
      if (host.includes(kw)) {
        return host;
      }
    }
  }

  // Only scan search query params (q=, query=, p=) or explicit search paths so textbooks aren't blocked
  if (/[?&](q|query|p|search|k)=/i.test(decoded) || decoded.includes('/search')) {
    const queryMatch = decoded.match(ADULT_QUERY_REGEX);
    if (queryMatch) {
      return `search:${queryMatch[1].toLowerCase()}`;
    }
  }

  return null;
}

export function createDefaultFocusLockState(): FocusLockState {
  return {
    enabled: true,
    browserGuardEnabled: true,
    strictModeEnabled: true,
    enforcementMode: 'close_and_mask',
    adultBlockerEnabled: true,
    lastBounceMessageIndex: -1,
    unlockedDateKey: null,
    lastPassedAt: null,
    lastPassedLessonTitle: null,
    lastPassedScorePct: null,
    unlockedDayKeys: [],
    apps: DEFAULT_BLOCKED_APPS.map((a) => ({
      ...a,
      packages: [...a.packages],
      domains: [...a.domains],
    })),
    bypassEvents: [],
  };
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function msUntilNextMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next.getTime() - now.getTime());
}

export function formatCountdown(ms: number): string {
  const totalMinutes = Math.max(0, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/**
 * Checks whether the daily study gate is unlocked right now.
 * Uses exact dateKey equality so crossing local midnight immediately re-locks
 * and setting the device clock backwards/forwards cannot spoof an indefinite unlock.
 */
export function isFocusUnlockedToday(
  state: Pick<FocusLockState, 'enabled' | 'unlockedDateKey' | 'lastPassedScorePct'>,
  now: Date = new Date(),
  requiredPassPct: number = DEFAULT_PASS_THRESHOLD
): boolean {
  if (!state.enabled) return true;
  const todayKey = getLocalDateKey(now);
  if (!state.unlockedDateKey || state.unlockedDateKey !== todayKey) {
    return false;
  }
  if (state.lastPassedScorePct === null || state.lastPassedScorePct < requiredPassPct) {
    return false;
  }
  return true;
}

/**
 * Unlocks blocked apps for the rest of today if and only if the score meets the 70% threshold.
 */
export function applyDailyStudyUnlock(
  state: FocusLockState,
  params: {
    lessonTitle: string;
    scorePct: number;
    passed: boolean;
    completedAt?: string;
    now?: Date;
  }
): FocusLockState {
  if (!params.passed || params.scorePct < DEFAULT_PASS_THRESHOLD) {
    return state;
  }
  const now = params.now || new Date();
  const todayKey = getLocalDateKey(now);
  const existingDays = new Set(state.unlockedDayKeys);
  existingDays.add(todayKey);

  return {
    ...state,
    unlockedDateKey: todayKey,
    lastPassedAt: params.completedAt || now.toISOString(),
    lastPassedLessonTitle: params.lessonTitle,
    lastPassedScorePct: params.scorePct,
    unlockedDayKeys: Array.from(existingDays).sort().slice(-90),
  };
}

export function sanitizePackageName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._]/g, '');
  if (!cleaned.includes('.') || cleaned.startsWith('.') || cleaned.endsWith('.') || cleaned.includes('..')) {
    return '';
  }
  return cleaned.slice(0, 120);
}

export function sanitizeDomain(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .replace(/[^a-z0-9.-]/g, '');
  if (!cleaned.includes('.') || cleaned.startsWith('.') || cleaned.endsWith('.')) {
    return '';
  }
  return cleaned.slice(0, 120);
}

export function matchBlockedTarget(
  rawTarget: string,
  apps: BlockedAppEntry[],
  browserGuardEnabled: boolean
): { entry: BlockedAppEntry; source: 'app' | 'browser' } | null {
  const normalized = rawTarget.trim().toLowerCase();
  if (!normalized) return null;

  const activeApps = apps.filter((a) => a.enabled);

  for (const app of activeApps) {
    for (const pkg of app.packages) {
      if (normalized === pkg.toLowerCase()) {
        return { entry: app, source: 'app' };
      }
    }
  }

  if (browserGuardEnabled) {
    const cleanedHost = normalized
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .split(':')[0];

    for (const app of activeApps) {
      for (const domain of app.domains) {
        const d = domain.toLowerCase().replace(/^www\./, '');
        if (cleanedHost === d || cleanedHost.endsWith(`.${d}`)) {
          return { entry: app, source: 'browser' };
        }
      }
    }
  }

  return null;
}

export function calculateUnlockedStreakDays(unlockedDayKeys: string[], now: Date = new Date()): number {
  if (!unlockedDayKeys || unlockedDayKeys.length === 0) return 0;
  const daySet = new Set(unlockedDayKeys);
  const todayKey = getLocalDateKey(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const startOffset = daySet.has(todayKey)
    ? 0
    : daySet.has(getLocalDateKey(yesterday))
      ? 1
      : -1;
  if (startOffset < 0) return 0;

  let streak = 0;
  for (let i = startOffset; i < 365; i++) {
    const check = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if (daySet.has(getLocalDateKey(check))) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

export function computeFocusLockStatus(
  state: FocusLockState,
  now: Date = new Date()
): FocusLockComputedStatus {
  const todayDateKey = getLocalDateKey(now);
  const isUnlockedToday = isFocusUnlockedToday(state, now, DEFAULT_PASS_THRESHOLD);
  const msUntilReset = msUntilNextMidnight(now);
  const recentEventsToday = state.bypassEvents.filter((evt) => {
    const dt = new Date(evt.timestamp);
    return !Number.isNaN(dt.getTime()) && getLocalDateKey(dt) === todayDateKey;
  });

  return {
    isEnabled: state.enabled,
    isLockedNow: state.enabled && !isUnlockedToday,
    isUnlockedToday: state.enabled && isUnlockedToday,
    todayDateKey,
    requiredPassPct: DEFAULT_PASS_THRESHOLD,
    msUntilReset,
    resetCountdownLabel: formatCountdown(msUntilReset),
    enabledAppCount: state.apps.filter((a) => a.enabled).length,
    blockedAttemptsToday: recentEventsToday.length,
    unlockedStreakDays: calculateUnlockedStreakDays(state.unlockedDayKeys, now),
    recentEventsToday: recentEventsToday.slice(0, 12),
  };
}

export function mergeStoredFocusLockState(raw: unknown): FocusLockState {
  const base = createDefaultFocusLockState();
  if (!raw || typeof raw !== 'object') return base;
  const parsed = raw as Partial<FocusLockState>;

  const defaultById = new Map(base.apps.map((a) => [a.id, a]));
  const nextApps: BlockedAppEntry[] = Array.isArray(parsed.apps) && parsed.apps.length > 0
    ? parsed.apps
        .filter((item): item is BlockedAppEntry => Boolean(item && item.id && item.label))
        .map((item) => {
          const def = defaultById.get(item.id);
          return {
            id: String(item.id),
            label: String(item.label).slice(0, 60),
            category: item.category || def?.category || 'custom',
            packages: Array.from(
              new Set([...(def?.packages || []), ...(Array.isArray(item.packages) ? item.packages : [])])
            ),
            domains: Array.from(
              new Set([...(def?.domains || []), ...(Array.isArray(item.domains) ? item.domains : [])])
            ),
            enabled: Boolean(item.enabled),
            isCustom: Boolean(item.isCustom),
          };
        })
    : base.apps;

  // Ensure any newly introduced default apps appear in migrated state
  const seenIds = new Set(nextApps.map((a) => a.id));
  for (const def of base.apps) {
    if (!seenIds.has(def.id)) {
      nextApps.push(def);
    }
  }

  return {
    enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : base.enabled,
    browserGuardEnabled:
      typeof parsed.browserGuardEnabled === 'boolean'
        ? parsed.browserGuardEnabled
        : base.browserGuardEnabled,
    strictModeEnabled:
      typeof parsed.strictModeEnabled === 'boolean'
        ? parsed.strictModeEnabled
        : base.strictModeEnabled,
    enforcementMode:
      parsed.enforcementMode === 'mask_over_app' || parsed.enforcementMode === 'close_and_mask'
        ? parsed.enforcementMode
        : parsed.strictModeEnabled === false
          ? 'mask_over_app'
          : 'close_and_mask',
    adultBlockerEnabled:
      typeof parsed.adultBlockerEnabled === 'boolean'
        ? parsed.adultBlockerEnabled
        : base.adultBlockerEnabled,
    lastBounceMessageIndex:
      typeof parsed.lastBounceMessageIndex === 'number'
        ? parsed.lastBounceMessageIndex
        : base.lastBounceMessageIndex,
    unlockedDateKey: typeof parsed.unlockedDateKey === 'string' ? parsed.unlockedDateKey : null,
    lastPassedAt: typeof parsed.lastPassedAt === 'string' ? parsed.lastPassedAt : null,
    lastPassedLessonTitle:
      typeof parsed.lastPassedLessonTitle === 'string' ? parsed.lastPassedLessonTitle : null,
    lastPassedScorePct:
      typeof parsed.lastPassedScorePct === 'number' ? parsed.lastPassedScorePct : null,
    unlockedDayKeys: Array.isArray(parsed.unlockedDayKeys)
      ? parsed.unlockedDayKeys.filter((d): d is string => typeof d === 'string').slice(-90)
      : [],
    apps: nextApps,
    bypassEvents: Array.isArray(parsed.bypassEvents)
      ? parsed.bypassEvents.filter((e): e is BypassAttemptEvent => Boolean(e && e.id && e.appLabel)).slice(0, 100)
      : [],
  };
}
