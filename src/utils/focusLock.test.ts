import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDailyStudyUnlock,
  computeFocusLockStatus,
  createDefaultFocusLockState,
  DEFAULT_BLOCKED_APPS,
  formatCountdown,
  getLocalDateKey,
  isFocusUnlockedToday,
  matchBlockedTarget,
  msUntilNextMidnight,
  sanitizeDomain,
  sanitizePackageName,
} from './focusLock';

test('isFocusUnlockedToday enforces daily midnight relock and >= 70% threshold', () => {
  const day1 = new Date(2026, 11, 20, 10, 0, 0);
  const day1Night = new Date(2026, 11, 20, 23, 59, 0);
  const day2 = new Date(2026, 11, 21, 0, 1, 0);

  let state = createDefaultFocusLockState();
  assert.equal(isFocusUnlockedToday(state, day1), false);

  // Failing score (< 70%) must NOT unlock
  state = applyDailyStudyUnlock(state, {
    lessonTitle: '1.1 Chemistry in Context',
    scorePct: 60,
    passed: false,
    now: day1,
  });
  assert.equal(isFocusUnlockedToday(state, day1), false);

  // Passing score (>= 70%) unlocks for the rest of today
  state = applyDailyStudyUnlock(state, {
    lessonTitle: '1.1 Chemistry in Context',
    scorePct: 80,
    passed: true,
    now: day1,
  });
  assert.equal(isFocusUnlockedToday(state, day1), true);
  assert.equal(isFocusUnlockedToday(state, day1Night), true);

  // Next day at 00:01 automatically re-locks
  assert.equal(isFocusUnlockedToday(state, day2), false);

  // Future-dated unlock spoofing is rejected
  const spoofed = { ...state, unlockedDateKey: '2099-01-01', lastPassedScorePct: 100 };
  assert.equal(isFocusUnlockedToday(spoofed, day2), false);
});

test('matchBlockedTarget intercepts main packages, lite clones, and browser domains', () => {
  const ig = matchBlockedTarget('com.instagram.android', DEFAULT_BLOCKED_APPS, true);
  assert.equal(ig?.entry.id, 'instagram');
  assert.equal(ig?.source, 'app');

  const ttLite = matchBlockedTarget('com.zhiliaoapp.musically.go', DEFAULT_BLOCKED_APPS, true);
  assert.equal(ttLite?.entry.id, 'tiktok');
  assert.equal(ttLite?.source, 'app');

  const ytWeb = matchBlockedTarget('https://m.youtube.com/shorts/abc', DEFAULT_BLOCKED_APPS, true);
  assert.equal(ytWeb?.entry.id, 'youtube');
  assert.equal(ytWeb?.source, 'browser');

  // With browser guard disabled, web URLs are ignored
  assert.equal(matchBlockedTarget('https://www.instagram.com/explore', DEFAULT_BLOCKED_APPS, false), null);

  // Unrelated productive apps remain allowed
  assert.equal(matchBlockedTarget('com.atomize.studyapp', DEFAULT_BLOCKED_APPS, true), null);
  assert.equal(matchBlockedTarget('com.android.dialer', DEFAULT_BLOCKED_APPS, true), null);
});

test('msUntilNextMidnight and formatCountdown compute accurate daily reset timers', () => {
  const noon = new Date(2026, 11, 20, 12, 30, 0);
  const ms = msUntilNextMidnight(noon);
  assert.equal(ms, 11.5 * 60 * 60 * 1000);
  assert.equal(formatCountdown(ms), '11h 30m');
  assert.equal(formatCountdown(45 * 60 * 1000), '45m');
});

test('sanitizePackageName and sanitizeDomain validate custom blocker entries', () => {
  assert.equal(sanitizePackageName('  Com.Example.Game! '), 'com.example.game');
  assert.equal(sanitizePackageName('invalid_pkg'), '');
  assert.equal(sanitizePackageName('.bad.pkg'), '');
  assert.equal(sanitizeDomain('https://www.twitch.tv/directory'), 'twitch.tv');
  assert.equal(sanitizeDomain('not a domain'), '');
});

test('computeFocusLockStatus counts today bypass attempts and unlocked streak days', () => {
  const now = new Date(2026, 11, 20, 15, 0, 0);
  const yesterdayKey = getLocalDateKey(new Date(2026, 11, 19, 12, 0, 0));
  let state = createDefaultFocusLockState();
  state.unlockedDayKeys = [yesterdayKey];
  state.bypassEvents = [
    {
      id: 'b1',
      appLabel: 'Instagram',
      target: 'com.instagram.android',
      source: 'app',
      timestamp: now.toISOString(),
    },
    {
      id: 'b2',
      appLabel: 'TikTok',
      target: 'tiktok.com',
      source: 'browser',
      timestamp: new Date(2026, 11, 19, 11, 0, 0).toISOString(),
    },
  ];

  const lockedStatus = computeFocusLockStatus(state, now);
  assert.equal(lockedStatus.isLockedNow, true);
  assert.equal(lockedStatus.blockedAttemptsToday, 1);
  assert.equal(lockedStatus.unlockedStreakDays, 1);

  state = applyDailyStudyUnlock(state, {
    lessonTitle: '1.2 Phases',
    scorePct: 75,
    passed: true,
    now,
  });
  const unlockedStatus = computeFocusLockStatus(state, now);
  assert.equal(unlockedStatus.isLockedNow, false);
  assert.equal(unlockedStatus.isUnlockedToday, true);
  assert.equal(unlockedStatus.unlockedStreakDays, 2);
});

test('pickNextBounceMessage picks a random non-repeating tough-love message every bounce', async () => {
  const { pickNextBounceMessage } = await import('./focusLock');
  const m1 = pickNextBounceMessage({
    appLabel: 'Instagram',
    source: 'app',
    lastIndex: -1,
    rng: () => 0.1,
  });
  // Even if RNG returns the exact same bucket, nextIndex must never repeat m1.nextIndex
  const m2 = pickNextBounceMessage({
    appLabel: 'Instagram',
    source: 'app',
    lastIndex: m1.nextIndex,
    rng: () => 0.1,
  });
  const m3 = pickNextBounceMessage({
    appLabel: 'YouTube',
    source: 'browser',
    lastIndex: m2.nextIndex,
    rng: () => 0.55,
  });
  assert.notEqual(m1.nextIndex, m2.nextIndex);
  assert.notEqual(m2.nextIndex, m3.nextIndex);
  assert.ok(m1.message.includes('Instagram'));
  assert.ok(m3.message.includes('YouTube'));

  const adult = pickNextBounceMessage({ appLabel: 'Adult Site', source: 'adult', lastIndex: -1 });
  assert.ok(adult.message.length > 20);
});

test('selectDailyStudyTarget chooses next unfinished lesson across ANY course, not just chemistry', async () => {
  const { selectDailyStudyTarget, mergeStoredFocusLockState } = await import('./focusLock');

  const courses = [
    { id: 'chem', title: 'Chemistry 2e' },
    { id: 'phys', title: 'College Physics 2e' },
  ];
  const lessonsByCourse = {
    chem: [
      { id: 'c1', title: '1.0 Intro' },
      { id: 'c2', title: '1.1 Context' },
    ],
    phys: [
      { id: 'p1', title: '1.0 Physics Intro' },
      { id: 'p2', title: '1.1 Kinematics' },
    ],
  };

  // Active course is Physics -> must return Physics lesson, NOT Chemistry
  const targetPhys = selectDailyStudyTarget({
    courses,
    lessonsByCourse,
    progressMap: {
      chem: { completedLessonIds: [], currentLessonId: 'c1', updatedAt: '2026-12-20T09:00:00Z' },
      phys: { completedLessonIds: ['p1'], currentLessonId: 'p2', updatedAt: '2026-12-22T10:00:00Z' },
    },
    activeCourseId: 'phys',
  });
  assert.equal(targetPhys?.courseId, 'phys');
  assert.equal(targetPhys?.lessonId, 'p2');
  assert.equal(targetPhys?.lessonTitle, '1.1 Kinematics');

  // If active course is fully finished, automatically fall back to another unfinished course
  const fallback = selectDailyStudyTarget({
    courses,
    lessonsByCourse,
    progressMap: {
      chem: { completedLessonIds: ['c1'], currentLessonId: 'c2', updatedAt: '2026-12-21T08:00:00Z' },
      phys: { completedLessonIds: ['p1', 'p2'], currentLessonId: 'p2', updatedAt: '2026-12-22T10:00:00Z' },
    },
    activeCourseId: 'phys',
  });
  assert.equal(fallback?.courseId, 'chem');
  assert.equal(fallback?.lessonId, 'c2');

  // enforcementMode defaults to close_and_mask and preserves mask_over_app
  assert.equal(mergeStoredFocusLockState({}).enforcementMode, 'close_and_mask');
  assert.equal(
    mergeStoredFocusLockState({ enforcementMode: 'mask_over_app' }).enforcementMode,
    'mask_over_app'
  );
  assert.equal(
    mergeStoredFocusLockState({ strictModeEnabled: false }).enforcementMode,
    'mask_over_app'
  );

  // User on Chapter 2, Lesson 2 must resume right there, never Chapter 1, Lesson 1
  const ch2Lessons = {
    chem: [
      { id: 'c1-1', title: '1.0 Ch1 L1' },
      { id: 'c1-2', title: '1.1 Ch1 L2' },
      { id: 'c2-1', title: '2.0 Ch2 L1' },
      { id: 'c2-2', title: '2.1 Ch2 L2' },
    ],
  };
  const ch2Target = selectDailyStudyTarget({
    courses: [{ id: 'chem', title: 'Chemistry 2e' }],
    lessonsByCourse: ch2Lessons,
    progressMap: {
      chem: {
        completedLessonIds: ['c1-1', 'c1-2', 'c2-1'],
        currentLessonId: 'c2-2',
        updatedAt: '2026-12-25T09:00:00Z',
      },
    },
    activeCourseId: 'chem',
    preferredLessonId: 'c2-2',
  });
  assert.equal(ch2Target?.lessonId, 'c2-2');
  assert.equal(ch2Target?.lessonTitle, '2.1 Ch2 L2');
  assert.equal(ch2Target?.lessonIndex, 3);

  // While active course's lessons are not yet loaded, do NOT silently fall back to Chemistry 1.0
  const pendingLoad = selectDailyStudyTarget({
    courses,
    lessonsByCourse: { chem: lessonsByCourse.chem }, // phys not loaded yet
    progressMap: {
      chem: { completedLessonIds: [], currentLessonId: 'c1', updatedAt: '2026-12-20T09:00:00Z' },
      phys: { completedLessonIds: ['p1'], currentLessonId: 'p2', updatedAt: '2026-12-25T09:00:00Z' },
    },
    activeCourseId: 'phys',
  });
  assert.equal(pendingLoad, null);
});

test('matchAdultContentTarget catches explicit domains, TLDs, and searches without breaking study queries', async () => {
  const { matchAdultContentTarget } = await import('./focusLock');
  assert.ok(matchAdultContentTarget('https://www.pornhub.com/view_video.php'));
  assert.ok(matchAdultContentTarget('https://es.xvideos.com/video123'));
  assert.ok(matchAdultContentTarget('https://example.xxx/gallery'));
  assert.ok(matchAdultContentTarget('https://www.google.com/search?q=free+porn+videos'));
  assert.ok(matchAdultContentTarget('https://onlyfans.com/creator'));

  // Must NOT falsely block normal academic content
  assert.equal(matchAdultContentTarget('https://openstax.org/books/biology-2e/pages/sexual-reproduction'), null);
  assert.equal(matchAdultContentTarget('https://www.google.com/search?q=sex+chromosomes+genetics'), null);
  assert.equal(matchAdultContentTarget('https://en.wikipedia.org/wiki/Sussex'), null);
});
