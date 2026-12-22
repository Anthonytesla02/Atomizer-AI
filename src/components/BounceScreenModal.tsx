import { ArrowRight, BookOpen, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { DEFAULT_PASS_THRESHOLD } from '../utils/focusLock';

interface BounceScreenModalProps {
  appLabel: string;
  source: 'app' | 'browser' | 'adult';
  motivationMessage: string;
  nextLessonTitle: string;
  courseTitle?: string;
  resetCountdownLabel: string;
  isUnlockedToday: boolean;
  isPreview?: boolean;
  onGoStudy: () => void;
  onDismiss?: () => void;
}

export function BounceScreenModal({
  appLabel,
  source,
  motivationMessage,
  nextLessonTitle,
  courseTitle,
  resetCountdownLabel,
  isUnlockedToday,
  isPreview = false,
  onGoStudy,
  onDismiss,
}: BounceScreenModalProps) {
  const isAdult = source === 'adult';
  const targetText = source === 'browser' ? `${appLabel} (browser)` : appLabel;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/90 flex items-center justify-center px-5 pt-[calc(1.5rem+var(--safe-top))] pb-[calc(1.5rem+var(--safe-bottom))] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bounce-modal-title"
    >
      <div className="w-full max-w-lg bg-white rounded-3xl p-7 sm:p-9 space-y-5 my-auto shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1D4ED8]">
            {isAdult ? (
              <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            ) : isUnlockedToday ? (
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Lock className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isAdult ? 'Adult Content Blocker' : 'Daily Focus Lock'}</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#182230]/60">
            {isAdult ? '24/7 Protection' : `Resets in ${resetCountdownLabel}`}
          </span>
        </div>

        <h1
          id="bounce-modal-title"
          className="text-2xl sm:text-3xl font-bold tracking-tight text-[#182230] leading-tight"
        >
          {isAdult
            ? 'Explicit content blocked'
            : isUnlockedToday
              ? `${targetText} is unlocked for today`
              : `${targetText} is locked until you study`}
        </h1>

        <blockquote className="p-4 sm:p-5 rounded-2xl bg-[#182230] text-white text-sm sm:text-base font-semibold leading-relaxed">
          &ldquo;{motivationMessage}&rdquo;
        </blockquote>

        <p className="text-sm text-[#182230]/75 leading-relaxed">
          {isAdult
            ? 'Adult websites and explicit searches are blocked across your device browsers. Tap below to return to today’s lesson.'
            : isUnlockedToday
              ? 'You already passed a topic quiz with 70% or higher today. Blocked social apps automatically re-lock at midnight for tomorrow.'
              : `You cannot dismiss this screen until you study. Complete today’s lesson and pass its quiz with ${DEFAULT_PASS_THRESHOLD}% or higher to unlock ${appLabel} and all blocked social apps until midnight.`}
        </p>

        <div className="p-4 rounded-2xl bg-[#F7F8FA] border border-[#182230]/10 space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[#1D4ED8]">
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{courseTitle ? courseTitle : "Today's Lesson"}</span>
          </div>
          <p className="text-sm font-semibold text-[#182230]">{nextLessonTitle}</p>
          <p className="text-xs text-[#182230]/60 font-mono tabular-nums">
            {isAdult
              ? 'Active until toggled off in Focus Lock'
              : `Pass score: ${DEFAULT_PASS_THRESHOLD}% · Relocks at 00:00 daily`}
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onGoStudy}
            className="w-full min-h-[54px] px-5 py-3.5 bg-[#1D4ED8] text-white text-sm sm:text-base font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Take a Lesson</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>

          {isPreview && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-medium text-[#182230]/65 hover:text-[#182230] cursor-pointer"
            >
              Close Preview
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
