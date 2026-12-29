import { CheckCircle2, Download, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
import type { ActiveBundleSummary } from '../lib/otaUpdater';
import { formatBytesCompact, type OtaCheckResult, type OtaManifest } from '../utils/otaLogic';

interface OtaUpdateBannerProps {
  manifest: OtaManifest;
  installing: boolean;
  error?: string | null;
  onInstall: () => void;
  onDismiss: () => void;
}

export function OtaUpdateBanner({
  manifest,
  installing,
  error,
  onInstall,
  onDismiss,
}: OtaUpdateBannerProps) {
  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
      <div
        role="status"
        className="p-3.5 rounded-xl bg-white border border-[#1D4ED8]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Sparkles className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#182230]">
              Update v{manifest.version} ready
              {manifest.sizeBytes > 0 ? ` · ${formatBytesCompact(manifest.sizeBytes)}` : ''}
            </p>
            <p className="text-xs text-[#182230]/70 truncate">
              {error || manifest.releaseNotes || 'Apply immediately without reinstalling the APK.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={installing}
            onClick={onInstall}
            className="min-h-[38px] px-3.5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{installing ? 'Applying…' : 'Update Now'}</span>
          </button>
          <button
            type="button"
            aria-label="Dismiss update banner"
            onClick={onDismiss}
            className="p-2 text-[#182230]/55 hover:text-[#182230] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface OtaUpdatePanelProps {
  bundleInfo: ActiveBundleSummary;
  checkResult: OtaCheckResult | null;
  checking: boolean;
  installing: boolean;
  feedback: { kind: 'ok' | 'err'; text: string } | null;
  onCheck: () => void;
  onInstall: (manifest: OtaManifest) => void;
  onRollback?: () => void;
}

export function OtaUpdatePanel({
  bundleInfo,
  checkResult,
  checking,
  installing,
  feedback,
  onCheck,
  onInstall,
  onRollback,
}: OtaUpdatePanelProps) {
  const sourceLabel =
    bundleInfo.source === 'ota'
      ? 'Live OTA bundle'
      : bundleInfo.source === 'builtin'
        ? 'Built-in APK bundle'
        : 'Web app';

  return (
    <div className="border-t border-[#182230]/10 pt-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-[#182230]">App Updates (Over-The-Air)</p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums mt-0.5">
            v{bundleInfo.version} · {sourceLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checking || installing}
            onClick={onCheck}
            className="min-h-[40px] px-3.5 py-2 bg-[#F7F8FA] border border-[#182230]/15 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/8 disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Checking…' : 'Check for Updates'}</span>
          </button>

          {checkResult?.status === 'update-available' && (
            <button
              type="button"
              disabled={installing}
              onClick={() => onInstall(checkResult.manifest)}
              className="min-h-[40px] px-3.5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {installing ? 'Installing…' : `Install v${checkResult.manifest.version}`}
              </span>
            </button>
          )}

          {bundleInfo.source === 'ota' && onRollback && (
            <button
              type="button"
              disabled={checking || installing}
              onClick={onRollback}
              className="min-h-[40px] px-3.5 py-2 bg-white border border-[#182230]/15 text-[#182230]/80 text-xs font-semibold rounded-xl hover:bg-[#F7F8FA] disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Revert</span>
            </button>
          )}
        </div>
      </div>

      {checkResult?.status === 'native-update-required' && (
        <p className="text-xs text-[#182230]/80 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl px-3 py-2">
          Update v{checkResult.manifest.version} includes native Android changes. Install the newest APK once, then future updates will apply Over-The-Air.
        </p>
      )}

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border bg-[#F7F8FA] text-[#182230] ${
            feedback.kind === 'ok' ? 'border-[#1D4ED8]/25' : 'border-[#182230]/25'
          }`}
        >
          {feedback.kind === 'ok' && (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-[#182230]/60">
        Lessons, quizzes, UI improvements, and bug fixes apply instantly Over-The-Air without reinstalling the APK. Your progress and streaks stay untouched.
      </p>
    </div>
  );
}
