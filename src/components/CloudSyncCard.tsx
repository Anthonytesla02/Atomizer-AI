import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'guest' | 'error';

export interface CloudSyncCardProps {
  isSignedIn: boolean;
  userEmail?: string | null;
  userName?: string | null;
  syncState: CloudSyncState;
  lastSyncedAt: string | null;
  syncError: string | null;
  summary: {
    coursesCount: number;
    lessonsMastered: number;
    quizAttemptsCount: number;
    focusStreakDays: number;
  };
  onSignIn: () => void;
  onSignOut?: () => void;
  onSyncNow: () => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (fileText: string) => Promise<{ ok: boolean; message: string }>;
  onRefreshFromCloud: () => Promise<void>;
  compact?: boolean;
  otaSlot?: ReactNode;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Recently';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}

export function CloudSyncCard({
  isSignedIn,
  userEmail,
  userName,
  syncState,
  lastSyncedAt,
  syncError,
  summary,
  onSignIn,
  onSignOut,
  onSyncNow,
  onExportBackup,
  onImportBackup,
  onRefreshFromCloud,
  compact = false,
  otaSlot,
}: CloudSyncCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState<'sync' | 'import' | 'refresh' | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('import');
    setStatusMessage(null);
    try {
      const text = await file.text();
      const res = await onImportBackup(text);
      setStatusMessage({ kind: res.ok ? 'ok' : 'err', text: res.message });
    } catch {
      setStatusMessage({ kind: 'err', text: 'Could not read the selected backup file.' });
    } finally {
      setBusy(null);
    }
  };

  const handleSyncClick = async () => {
    setBusy('sync');
    setStatusMessage(null);
    try {
      await onSyncNow();
      setStatusMessage({ kind: 'ok', text: 'All courses, stats, and Focus Lock settings are synced.' });
    } catch {
      setStatusMessage({ kind: 'err', text: 'Sync could not finish. Check your connection and retry.' });
    } finally {
      setBusy(null);
    }
  };

  const handleRefreshClick = async () => {
    setBusy('refresh');
    setStatusMessage(null);
    try {
      await onRefreshFromCloud();
      setStatusMessage({ kind: 'ok', text: 'Restored latest saved data from your cloud account.' });
    } catch {
      setStatusMessage({ kind: 'err', text: 'Could not reach cloud storage right now.' });
    } finally {
      setBusy(null);
    }
  };

  const stateLabel =
    !isSignedIn || syncState === 'guest'
      ? 'Local only · Sign in to protect across reinstalls'
      : syncState === 'syncing'
        ? 'Syncing to cloud…'
        : syncState === 'synced'
          ? `Cloud backup active · Last synced ${formatSyncTime(lastSyncedAt)}`
          : syncState === 'offline'
            ? 'Offline · Changes saved locally until online'
            : syncState === 'error'
              ? syncError || 'Cloud sync paused · Retry when online'
              : lastSyncedAt
                ? `Last synced ${formatSyncTime(lastSyncedAt)}`
                : 'Ready to sync';

  return (
    <div
      className={`bg-white border border-[#182230]/10 rounded-2xl ${
        compact ? 'p-5 space-y-4' : 'p-6 space-y-5'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            {isSignedIn ? (
              <Cloud className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
            ) : (
              <CloudOff className="w-4 h-4 text-[#182230]/55 shrink-0" aria-hidden="true" />
            )}
            <h2 className="text-base font-bold text-[#182230]">
              Cloud Sync & Backup
            </h2>
          </div>
          <p className="text-xs text-[#182230]/70">
            {isSignedIn
              ? `Signed in as ${userName || userEmail || 'Learner'}. Reinstalling a newer APK restores everything automatically.`
              : 'Sign in so deleting and reinstalling a newer APK keeps all courses, stats, quiz drafts, and Focus Lock settings.'}
          </p>
        </div>

        <span
          className={`text-xs font-mono tabular-nums shrink-0 ${
            isSignedIn && syncState === 'synced'
              ? 'text-[#1D4ED8]'
              : 'text-[#182230]/65'
          }`}
        >
          {stateLabel}
        </span>
      </div>

      {/* Snapshot Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
        <div className="rounded-xl bg-[#F7F8FA] border border-[#182230]/8 p-3">
          <p className="text-[11px] text-[#182230]/60 font-medium">Courses</p>
          <p className="text-lg font-bold text-[#182230] font-mono tabular-nums mt-0.5">
            {summary.coursesCount}
          </p>
        </div>
        <div className="rounded-xl bg-[#F7F8FA] border border-[#182230]/8 p-3">
          <p className="text-[11px] text-[#182230]/60 font-medium">Lessons Passed</p>
          <p className="text-lg font-bold text-[#182230] font-mono tabular-nums mt-0.5">
            {summary.lessonsMastered}
          </p>
        </div>
        <div className="rounded-xl bg-[#F7F8FA] border border-[#182230]/8 p-3">
          <p className="text-[11px] text-[#182230]/60 font-medium">Quiz Attempts</p>
          <p className="text-lg font-bold text-[#182230] font-mono tabular-nums mt-0.5">
            {summary.quizAttemptsCount}
          </p>
        </div>
        <div className="rounded-xl bg-[#F7F8FA] border border-[#182230]/8 p-3">
          <p className="text-[11px] text-[#182230]/60 font-medium">Focus Streak</p>
          <p className="text-lg font-bold text-[#182230] font-mono tabular-nums mt-0.5">
            {summary.focusStreakDays}d
          </p>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        {isSignedIn ? (
          <>
            <button
              type="button"
              disabled={busy !== null || syncState === 'syncing'}
              onClick={() => void handleSyncClick()}
              className="min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:opacity-60 transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${busy === 'sync' || syncState === 'syncing' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{busy === 'sync' || syncState === 'syncing' ? 'Syncing…' : 'Sync Now'}</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRefreshClick()}
              className="min-h-[44px] px-4 py-2.5 bg-[#F7F8FA] border border-[#182230]/12 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/8 disabled:opacity-60 transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{busy === 'refresh' ? 'Restoring…' : 'Restore from Cloud'}</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center gap-2 cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign In to Sync Across Reinstalls</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onExportBackup();
            setStatusMessage({
              kind: 'ok',
              text: 'Backup file downloaded. Keep it safe for offline restores anytime.',
            });
          }}
          className="min-h-[44px] px-4 py-2.5 bg-white border border-[#182230]/15 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#F7F8FA] transition-colors inline-flex items-center gap-2 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export Backup</span>
        </button>

        <button
          type="button"
          disabled={busy !== null}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[44px] px-4 py-2.5 bg-white border border-[#182230]/15 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#F7F8FA] disabled:opacity-60 transition-colors inline-flex items-center gap-2 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{busy === 'import' ? 'Importing…' : 'Import Backup'}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          onChange={(e) => void handleFileChange(e)}
        />

        {isSignedIn && onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[44px] px-4 py-2.5 text-[#182230]/75 text-xs font-semibold rounded-xl hover:bg-[#182230]/6 hover:text-[#182230] transition-colors inline-flex items-center gap-2 sm:ml-auto cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      {/* Inline Feedback */}
      {statusMessage && (
        <div
          role={statusMessage.kind === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 text-xs px-3.5 py-2.5 rounded-xl border ${
            statusMessage.kind === 'ok'
              ? 'bg-[#F7F8FA] border-[#1D4ED8]/25 text-[#182230]'
              : 'bg-[#F7F8FA] border-[#182230]/25 text-[#182230]'
          }`}
        >
          {statusMessage.kind === 'ok' && (
            <CheckCircle2 className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Reinstall Safety Tip */}
      <p className="text-[11px] leading-relaxed text-[#182230]/60 border-t border-[#182230]/8 pt-3">
        Tip: When updating to a newer APK, sign in with the same account after reinstalling (or install over the old app directly) and your courses, exact quiz/workbook positions, analytics history, and Focus Lock settings come right back. Guest-mode progress is also migrated automatically the moment you sign in.
      </p>

      {otaSlot}
    </div>
  );
}
