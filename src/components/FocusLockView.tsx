import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  type BlockedAppEntry,
  type FocusLockComputedStatus,
  type FocusLockNativeStatus,
  type FocusLockState,
  sanitizeDomain,
  sanitizePackageName,
} from '../utils/focusLock';

interface FocusLockViewProps {
  state: FocusLockState;
  status: FocusLockComputedStatus;
  nativeStatus: FocusLockNativeStatus;
  nextLessonTitle: string;
  activeCourseTitle?: string;
  onUpdateState: (updater: (prev: FocusLockState) => FocusLockState) => void;
  onAddCustomApp: (entry: BlockedAppEntry) => void;
  onRemoveCustomApp: (appId: string) => void;
  onResetDefaults: () => void;
  onGoStudy: () => void;
  onSimulateBounce: (appLabel: string, source: 'app' | 'browser' | 'adult', target: string) => void;
  onOpenAccessibility: () => void;
  onOpenOverlay: () => void;
  onRequestBattery: () => void;
  onRefreshNativeStatus: () => void;
  onTestNativeBounce: () => void;
}

function formatEventTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Now';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}

function ToggleSwitch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-[#1D4ED8]' : 'bg-[#182230]/20'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export function FocusLockView({
  state,
  status,
  nativeStatus,
  nextLessonTitle,
  activeCourseTitle,
  onUpdateState,
  onAddCustomApp,
  onRemoveCustomApp,
  onResetDefaults,
  onGoStudy,
  onSimulateBounce,
  onOpenAccessibility,
  onOpenOverlay,
  onRequestBattery,
  onRefreshNativeStatus,
  onTestNativeBounce,
}: FocusLockViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [customLabel, setCustomLabel] = useState('');
  const [customPackage, setCustomPackage] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const installedSet = useMemo(
    () => new Set(nativeStatus.installedPackages.map((p) => p.toLowerCase())),
    [nativeStatus.installedPackages]
  );

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return state.apps;
    return state.apps.filter(
      (app) =>
        app.label.toLowerCase().includes(q) ||
        app.packages.some((p) => p.toLowerCase().includes(q)) ||
        app.domains.some((d) => d.toLowerCase().includes(q))
    );
  }, [state.apps, searchQuery]);

  const attemptsByApp = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const evt of status.recentEventsToday) {
      counts[evt.appLabel.toLowerCase()] = (counts[evt.appLabel.toLowerCase()] || 0) + 1;
    }
    return counts;
  }, [status.recentEventsToday]);

  function handleToggleApp(appId: string) {
    onUpdateState((prev) => ({
      ...prev,
      apps: prev.apps.map((app) =>
        app.id === appId ? { ...app, enabled: !app.enabled } : app
      ),
    }));
  }

  function handleSubmitCustomApp(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const label = customLabel.trim();
    if (!label) {
      setFormError('Enter an app name (for example: Netflix or Call of Duty).');
      return;
    }
    const pkg = sanitizePackageName(customPackage);
    const dom = customDomain.trim() ? sanitizeDomain(customDomain) : '';
    if (!pkg && !dom) {
      setFormError('Provide a valid Android package name (e.g. com.netflix.mediaclient) or website domain.');
      return;
    }
    onAddCustomApp({
      id: `custom-${Date.now().toString(36)}`,
      label,
      category: 'custom',
      packages: pkg ? [pkg] : [],
      domains: dom ? [dom] : [],
      enabled: true,
      isCustom: true,
    });
    setCustomLabel('');
    setCustomPackage('');
    setCustomDomain('');
    setShowAddForm(false);
  }

  return (
    <section aria-labelledby="focus-lock-heading" className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#182230]/10 pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#1D4ED8]">Daily Study Gate</p>
          <h1
            id="focus-lock-heading"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-[#182230]"
          >
            Focus Lock &amp; App Blocker
          </h1>
          <p className="text-sm text-[#182230]/70 max-w-2xl">
            Social media apps and their websites lock automatically every day until you finish today&apos;s lesson and pass its topic test with {status.requiredPassPct}% or higher.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoStudy}
            className="min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <span>{status.isLockedNow ? 'Study to Unlock' : 'Open Current Lesson'}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Today&apos;s Status</span>
            {status.isUnlockedToday ? (
              <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
            ) : (
              <Lock className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
            )}
          </div>
          <p className="text-2xl font-bold text-[#182230]">
            {!status.isEnabled ? 'Paused' : status.isUnlockedToday ? 'Unlocked' : 'Locked'}
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
            {!status.isEnabled
              ? 'Daily gate turned off'
              : status.isUnlockedToday
                ? `${state.lastPassedScorePct ?? status.requiredPassPct}% passed today`
                : `Pass test ≥ ${status.requiredPassPct}% to unlock`}
          </p>
        </div>

        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Blocked Apps</span>
            <Shield className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {status.enabledAppCount}
            <span className="text-base font-normal text-[#182230]/55">/{state.apps.length}</span>
          </p>
          <p className="text-xs text-[#182230]/65">
            {state.browserGuardEnabled ? 'App + browser guard' : 'App guard only'}
          </p>
        </div>

        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Daily Auto-Relock</span>
            <Clock className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {status.resetCountdownLabel}
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
            Resets at 00:00 local time
          </p>
        </div>

        <div className="bg-white border border-[#182230]/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#182230]/65">
            <span>Bounces Today</span>
            <Smartphone className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold text-[#182230] font-mono tabular-nums">
            {status.blockedAttemptsToday}
          </p>
          <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
            {status.unlockedStreakDays}{' '}
            {status.unlockedStreakDays === 1 ? 'day unlock streak' : 'days unlock streak'}
          </p>
        </div>
      </div>

      {/* 2-Column Protection Controls & Daily Bounce Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Rules & Android System Setup */}
        <div className="lg:col-span-6 bg-white border border-[#182230]/10 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#182230]">Protection Rules &amp; Android Setup</h2>
              <p className="text-xs text-[#182230]/65 mt-0.5">
                {nativeStatus.isNativeAndroid
                  ? 'Android system blocker ready to sync'
                  : 'Syncs automatically when running in the Atomize Android APK'}
              </p>
            </div>
            {nativeStatus.isNativeAndroid && (
              <button
                type="button"
                onClick={onRefreshNativeStatus}
                aria-label="Refresh Android permission status"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#182230]/70 hover:bg-[#182230]/6 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="divide-y divide-[#182230]/10">
            <div className="py-3.5 first:pt-1 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#182230]">Daily Focus Lock</p>
                <p className="text-xs text-[#182230]/65">
                  Re-locks blocked apps every day until you pass a quiz (≥ {status.requiredPassPct}%)
                </p>
              </div>
              <ToggleSwitch
                checked={state.enabled}
                label="Toggle daily focus lock"
                onChange={() =>
                  onUpdateState((prev) => ({ ...prev, enabled: !prev.enabled }))
                }
              />
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#182230]">Browser Bypass Guard</p>
                <p className="text-xs text-[#182230]/65">
                  Intercepts instagram.com, tiktok.com, youtube.com, and X inside Chrome &amp; other browsers
                </p>
              </div>
              <ToggleSwitch
                checked={state.browserGuardEnabled}
                label="Toggle browser bypass guard"
                onChange={() =>
                  onUpdateState((prev) => ({
                    ...prev,
                    browserGuardEnabled: !prev.browserGuardEnabled,
                  }))
                }
              />
            </div>

            <div className="py-3.5 space-y-2.5">
              <div>
                <p className="text-sm font-semibold text-[#182230]">Block Mask Behavior</p>
                <p className="text-xs text-[#182230]/65">
                  Choose how blocked apps are stopped until you tap &ldquo;Take a Lesson&rdquo; (mask cannot be closed or dismissed)
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Block mask behavior"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={state.enforcementMode === 'close_and_mask'}
                  onClick={() =>
                    onUpdateState((prev) => ({
                      ...prev,
                      enforcementMode: 'close_and_mask',
                      strictModeEnabled: true,
                    }))
                  }
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    state.enforcementMode === 'close_and_mask'
                      ? 'bg-[#1D4ED8]/8 border-[#1D4ED8] text-[#182230]'
                      : 'bg-[#F7F8FA] border-[#182230]/12 text-[#182230]/75 hover:border-[#182230]/30'
                  }`}
                >
                  <span className="block text-xs font-semibold">Close app + show mask</span>
                  <span className="block text-[11px] text-[#182230]/65 mt-0.5">
                    Exits app immediately, then locks screen with message
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={state.enforcementMode === 'mask_over_app'}
                  onClick={() =>
                    onUpdateState((prev) => ({
                      ...prev,
                      enforcementMode: 'mask_over_app',
                      strictModeEnabled: false,
                    }))
                  }
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    state.enforcementMode === 'mask_over_app'
                      ? 'bg-[#1D4ED8]/8 border-[#1D4ED8] text-[#182230]'
                      : 'bg-[#F7F8FA] border-[#182230]/12 text-[#182230]/75 hover:border-[#182230]/30'
                  }`}
                >
                  <span className="block text-xs font-semibold">Mask over app</span>
                  <span className="block text-[11px] text-[#182230]/65 mt-0.5">
                    Covers app until &ldquo;Take a Lesson&rdquo; closes it
                  </span>
                </button>
              </div>
            </div>

            <div className="py-3.5 last:pb-1 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#182230]">Adult Content Blocker</p>
                <p className="text-xs text-[#182230]/65">
                  Blocks explicit adult sites and searches across Chrome, Firefox, Edge, Brave, Opera, DuckDuckGo &amp; Samsung Internet. Stays on independently until toggled off.
                </p>
              </div>
              <ToggleSwitch
                checked={state.adultBlockerEnabled}
                label="Toggle adult content blocker"
                onChange={() =>
                  onUpdateState((prev) => ({
                    ...prev,
                    adultBlockerEnabled: !prev.adultBlockerEnabled,
                  }))
                }
              />
            </div>
          </div>

          <p className="text-[11px] text-[#182230]/60 leading-relaxed pt-1">
            Extra network-level shield: in Android Settings → Network → Private DNS, enter{' '}
            <span className="font-mono text-[#182230]">family.adguard-dns.com</span> to block explicit domains even inside incognito tabs.
          </p>

          <div className="pt-4 border-t border-[#182230]/10 space-y-2.5">
            <p className="text-xs font-semibold text-[#182230]/65">
              Android Device Permissions
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-[#182230]/8">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#182230]">1. Accessibility Blocker Service</p>
                <p className="text-xs text-[#182230]/60">
                  {nativeStatus.isNativeAndroid
                    ? nativeStatus.accessibilityEnabled
                      ? 'Active · monitoring foreground apps & browser URLs'
                      : 'Required to intercept Instagram, TikTok & YouTube'
                    : 'Turn on in Android Settings → Accessibility → Atomize Daily Focus Lock'}
                </p>
              </div>
              {nativeStatus.isNativeAndroid && (
                <button
                  type="button"
                  onClick={onOpenAccessibility}
                  className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer ${
                    nativeStatus.accessibilityEnabled
                      ? 'bg-[#182230]/6 text-[#1D4ED8]'
                      : 'bg-[#1D4ED8] text-white'
                  }`}
                >
                  {nativeStatus.accessibilityEnabled ? 'Enabled' : 'Enable Service'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-[#182230]/8">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#182230]">2. Display Over Other Apps</p>
                <p className="text-xs text-[#182230]/60">
                  {nativeStatus.isNativeAndroid
                    ? nativeStatus.overlayAllowed
                      ? 'Enabled · instant bounce screen on all Android OEMs'
                      : 'Recommended for instant bounce screen reliability'
                    : 'Keeps the full-screen bounce page instant on Samsung, Tecno, Xiaomi & Pixel'}
                </p>
              </div>
              {nativeStatus.isNativeAndroid && (
                <button
                  type="button"
                  onClick={onOpenOverlay}
                  className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer ${
                    nativeStatus.overlayAllowed
                      ? 'bg-[#182230]/6 text-[#1D4ED8]'
                      : 'bg-[#182230]/10 text-[#182230]'
                  }`}
                >
                  {nativeStatus.overlayAllowed ? 'Allowed' : 'Allow Overlay'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#182230]">3. Battery Optimization Exemption</p>
                <p className="text-xs text-[#182230]/60">
                  {nativeStatus.isNativeAndroid
                    ? nativeStatus.batteryOptimizationIgnored
                      ? 'Enabled · blocker stays active all day'
                      : 'Prevents Android from closing the blocker in the background'
                    : 'Keeps daily locking active in the background without draining battery'}
                </p>
              </div>
              {nativeStatus.isNativeAndroid && (
                <button
                  type="button"
                  onClick={onRequestBattery}
                  className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer ${
                    nativeStatus.batteryOptimizationIgnored
                      ? 'bg-[#182230]/6 text-[#1D4ED8]'
                      : 'bg-[#182230]/10 text-[#182230]'
                  }`}
                >
                  {nativeStatus.batteryOptimizationIgnored ? 'Exempted' : 'Allow Always'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Required Lesson & Bounce Page Preview */}
        <div className="lg:col-span-6 bg-white border border-[#182230]/10 rounded-2xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#182230]">Today&apos;s Unlock Requirement</h2>
              <p className="text-xs text-[#182230]/65 mt-0.5">
                {status.isUnlockedToday
                  ? `Unlocked until midnight · next automatic relock in ${status.resetCountdownLabel}`
                  : 'Complete the lesson below and score 70% or higher to unlock your apps for today'}
              </p>
            </div>

            <div className="p-5 rounded-xl bg-[#F7F8FA] border border-[#182230]/10 space-y-2">
              <p className="text-xs font-medium text-[#1D4ED8]">
                {status.isUnlockedToday ? 'Completed Today' : 'Next Lesson Required'}
              </p>
              <p className="text-base font-bold text-[#182230]">
                {status.isUnlockedToday
                  ? state.lastPassedLessonTitle || nextLessonTitle
                  : nextLessonTitle}
              </p>
              <p className="text-xs text-[#182230]/65 font-mono tabular-nums">
                {activeCourseTitle ? `${activeCourseTitle} · ` : ''}
                {status.isUnlockedToday && state.lastPassedScorePct !== null
                  ? `Passed with ${state.lastPassedScorePct}%`
                  : `Minimum ${status.requiredPassPct}% on topic quiz`}
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-semibold text-[#182230]/65">
                Preview &amp; Test Bounce Page
              </p>
              <p className="text-xs text-[#182230]/70 leading-relaxed">
                Preview the uncloseable overlay mask shown when a locked social media app is opened before finishing today&apos;s lesson (from any course).
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onSimulateBounce('Instagram', 'app', 'com.instagram.android')}
                  className="min-h-[42px] px-3.5 py-2 bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors cursor-pointer"
                >
                  Test Instagram Bounce
                </button>
                <button
                  type="button"
                  onClick={() => onSimulateBounce('TikTok', 'app', 'com.zhiliaoapp.musically')}
                  className="min-h-[42px] px-3.5 py-2 bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors cursor-pointer"
                >
                  Test TikTok Bounce
                </button>
                <button
                  type="button"
                  onClick={() => onSimulateBounce('YouTube', 'browser', 'm.youtube.com')}
                  className="min-h-[42px] px-3.5 py-2 bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                  <span>Test YouTube Web</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSimulateBounce('Adult Site', 'adult', 'pornhub.com')}
                  className="min-h-[42px] px-3.5 py-2 bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                  <span>Test Adult Block</span>
                </button>
              </div>
              {nativeStatus.isNativeAndroid && (
                <button
                  type="button"
                  onClick={onTestNativeBounce}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-[#1D4ED8]/8 rounded-xl transition-colors cursor-pointer"
                >
                  Launch Native Android Bounce Activity
                </button>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-[#182230]/10 flex items-center gap-2 text-xs text-[#182230]/65">
            <CheckCircle2 className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
            <span>Phone calls, messages, camera, and Atomize itself are never blocked.</span>
          </div>
        </div>
      </div>

      {/* Blocked Apps Catalog */}
      <div className="bg-white border border-[#182230]/10 rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-[#182230]/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#182230]">Blocked Social Media Apps</h2>
            <p className="text-xs text-[#182230]/65 mt-0.5">
              Includes main apps, Lite/clone packages, and web domains when Browser Bypass Guard is on
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial sm:w-52">
              <Search
                className="w-4 h-4 text-[#182230]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search apps..."
                aria-label="Search blocked apps"
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs bg-[#F7F8FA] border border-[#182230]/12 rounded-xl text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add App</span>
            </button>

            <button
              type="button"
              onClick={onResetDefaults}
              className="min-h-[40px] px-3 py-2 bg-[#182230]/6 text-[#182230] text-xs font-semibold rounded-xl hover:bg-[#182230]/12 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleSubmitCustomApp}
            className="p-5 bg-[#F7F8FA] border-b border-[#182230]/10 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="App name (e.g. Netflix)"
                className="min-h-[42px] px-3.5 py-2 text-xs bg-white border border-[#182230]/15 rounded-xl text-[#182230] focus:outline-none focus:border-[#1D4ED8]"
              />
              <input
                type="text"
                value={customPackage}
                onChange={(e) => setCustomPackage(e.target.value)}
                placeholder="Android package (com.netflix.mediaclient)"
                className="min-h-[42px] px-3.5 py-2 text-xs font-mono bg-white border border-[#182230]/15 rounded-xl text-[#182230] focus:outline-none focus:border-[#1D4ED8]"
              />
              <input
                type="text"
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                placeholder="Web domain optional (netflix.com)"
                className="min-h-[42px] px-3.5 py-2 text-xs font-mono bg-white border border-[#182230]/15 rounded-xl text-[#182230] focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            {formError && (
              <p role="alert" className="text-xs text-[#182230] font-medium">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowAddForm(false);
                  setFormError(null);
                }}
                className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#182230]/75 hover:text-[#182230] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8]/90 cursor-pointer"
              >
                Add to Blocklist
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-[#182230]/10">
          {filteredApps.map((app) => {
            const isInstalled = app.packages.some((p) => installedSet.has(p.toLowerCase()));
            const blockedCount = attemptsByApp[app.label.toLowerCase()] || 0;
            return (
              <div
                key={app.id}
                className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-[#F7F8FA]/50"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[#182230]">{app.label}</p>
                    {isInstalled && (
                      <span className="text-xs font-medium text-[#1D4ED8]">Installed</span>
                    )}
                    {blockedCount > 0 && (
                      <span className="text-xs font-mono tabular-nums text-[#182230]/60">
                        · {blockedCount} bounced today
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#182230]/60 font-mono truncate">
                    {[...app.domains.slice(0, 2), ...app.packages.slice(0, 1)].join(' · ')}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {app.isCustom && (
                    <button
                      type="button"
                      aria-label={`Remove ${app.label}`}
                      onClick={() => onRemoveCustomApp(app.id)}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#182230]/55 hover:bg-[#182230]/6 hover:text-[#182230] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <ToggleSwitch
                    checked={app.enabled}
                    label={`Block ${app.label}`}
                    onChange={() => handleToggleApp(app.id)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Today's Intercepted Bypass Log */}
      <div className="bg-white border border-[#182230]/10 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#182230]/10 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#182230]">Today&apos;s Bounce Log</h2>
            <p className="text-xs text-[#182230]/65 mt-0.5">
              Attempts redirected back to Atomize before finishing today&apos;s lesson
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#182230]/65">
            {status.recentEventsToday.length} today
          </span>
        </div>

        {status.recentEventsToday.length === 0 ? (
          <div className="px-6 py-8 text-center">
            <p className="text-sm text-[#182230]/65">
              No blocked app attempts today. Stay focused and finish today&apos;s lesson to unlock smoothly.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#182230]/10">
            {status.recentEventsToday.map((evt) => (
              <div
                key={evt.id}
                className="px-6 py-3.5 flex items-center justify-between gap-4 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#182230] truncate">{evt.appLabel}</p>
                  <p className="text-xs text-[#182230]/60 font-mono truncate">
                    {evt.source === 'adult'
                      ? 'Adult content block'
                      : evt.source === 'browser'
                        ? 'Browser bypass'
                        : 'App launch'}{' '}
                    · {evt.target}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#182230]/65 shrink-0">
                  {formatEventTime(evt.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
