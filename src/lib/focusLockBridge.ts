import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  ADULT_BLOCKED_DOMAINS,
  type BypassAttemptEvent,
  type DailyStudyTarget,
  type EnforcementMode,
  FOCUS_LOCK_STORAGE_KEY_PREFIX,
  type FocusLockNativeStatus,
  type FocusLockState,
  mergeStoredFocusLockState,
} from '../utils/focusLock';

interface FocusLockNativePlugin {
  syncState(options: {
    enabled: boolean;
    browserGuardEnabled: boolean;
    strictModeEnabled: boolean;
    enforcementMode: EnforcementMode;
    adultBlockerEnabled: boolean;
    unlockedDateKey: string | null;
    lastPassedScorePct: number | null;
    nextCourseId: string;
    nextCourseTitle: string;
    nextLessonId: string;
    nextLessonTitle: string;
    blockedPackages: string[];
    blockedDomains: string[];
    adultBlockedDomains: string[];
    appLabelsByPackage: Record<string, string>;
    appLabelsByDomain: Record<string, string>;
  }): Promise<{ synced: boolean }>;
  getStatus(): Promise<{
    accessibilityEnabled: boolean;
    batteryOptimizationIgnored: boolean;
    overlayAllowed: boolean;
    installedPackages: string[];
    pendingBounceApp?: string | null;
    pendingBounceSource?: 'app' | 'browser' | 'adult' | null;
    pendingStudyLaunch?: boolean;
    pendingStudyCourseId?: string | null;
    pendingStudyLessonId?: string | null;
  }>;
  getBypassLogs(): Promise<{ events: BypassAttemptEvent[] }>;
  clearPendingBounce(): Promise<void>;
  clearPendingStudyLaunch(): Promise<void>;
  openAccessibilitySettings(): Promise<void>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  testNativeBounce(options: {
    appLabel: string;
    nextCourseId?: string;
    nextCourseTitle?: string;
    nextLessonId?: string;
    nextLessonTitle: string;
    source?: 'app' | 'browser' | 'adult';
  }): Promise<void>;
}

const FocusLockNative = registerPlugin<FocusLockNativePlugin>('FocusLock');

export function isNativeAndroidBlockerAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function loadFocusLockState(scopeId: string): FocusLockState {
  try {
    const raw = localStorage.getItem(`${FOCUS_LOCK_STORAGE_KEY_PREFIX}${scopeId}`);
    if (!raw) return mergeStoredFocusLockState(null);
    return mergeStoredFocusLockState(JSON.parse(raw));
  } catch {
    return mergeStoredFocusLockState(null);
  }
}

export function saveFocusLockState(scopeId: string, state: FocusLockState): void {
  try {
    localStorage.setItem(`${FOCUS_LOCK_STORAGE_KEY_PREFIX}${scopeId}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export async function syncFocusLockToNative(
  state: FocusLockState,
  target: DailyStudyTarget | null
): Promise<boolean> {
  if (!isNativeAndroidBlockerAvailable()) return false;
  try {
    const activeApps = state.apps.filter((a) => a.enabled);
    const blockedPackages = new Set<string>();
    const blockedDomains = new Set<string>();
    const appLabelsByPackage: Record<string, string> = {};
    const appLabelsByDomain: Record<string, string> = {};

    for (const app of activeApps) {
      for (const pkg of app.packages) {
        const p = pkg.toLowerCase();
        blockedPackages.add(p);
        appLabelsByPackage[p] = app.label;
      }
      for (const domain of app.domains) {
        const d = domain.toLowerCase();
        blockedDomains.add(d);
        appLabelsByDomain[d] = app.label;
      }
    }

    const res = await FocusLockNative.syncState({
      enabled: state.enabled,
      browserGuardEnabled: state.browserGuardEnabled,
      strictModeEnabled: state.enforcementMode === 'close_and_mask',
      enforcementMode: state.enforcementMode,
      adultBlockerEnabled: state.adultBlockerEnabled,
      unlockedDateKey: state.unlockedDateKey,
      lastPassedScorePct: state.lastPassedScorePct,
      nextCourseId: target?.courseId || '',
      nextCourseTitle: target?.courseTitle || "Today's Lesson",
      nextLessonId: target?.lessonId || '',
      nextLessonTitle: target?.lessonTitle || "today's lesson",
      blockedPackages: Array.from(blockedPackages),
      blockedDomains: Array.from(blockedDomains),
      adultBlockedDomains: ADULT_BLOCKED_DOMAINS,
      appLabelsByPackage,
      appLabelsByDomain,
    });
    return Boolean(res?.synced);
  } catch {
    return false;
  }
}

export async function fetchNativeFocusStatus(): Promise<FocusLockNativeStatus> {
  if (!isNativeAndroidBlockerAvailable()) {
    return {
      isNativeAndroid: false,
      accessibilityEnabled: false,
      batteryOptimizationIgnored: false,
      overlayAllowed: false,
      installedPackages: [],
      pendingBounceApp: null,
      pendingBounceSource: null,
      pendingStudyLaunch: false,
      pendingStudyCourseId: null,
      pendingStudyLessonId: null,
    };
  }
  try {
    const res = await FocusLockNative.getStatus();
    return {
      isNativeAndroid: true,
      accessibilityEnabled: Boolean(res.accessibilityEnabled),
      batteryOptimizationIgnored: Boolean(res.batteryOptimizationIgnored),
      overlayAllowed: Boolean(res.overlayAllowed),
      installedPackages: Array.isArray(res.installedPackages) ? res.installedPackages : [],
      pendingBounceApp: res.pendingBounceApp || null,
      pendingBounceSource: res.pendingBounceSource || null,
      pendingStudyLaunch: Boolean(res.pendingStudyLaunch),
      pendingStudyCourseId: res.pendingStudyCourseId || null,
      pendingStudyLessonId: res.pendingStudyLessonId || null,
    };
  } catch {
    return {
      isNativeAndroid: true,
      accessibilityEnabled: false,
      batteryOptimizationIgnored: false,
      overlayAllowed: false,
      installedPackages: [],
      pendingBounceApp: null,
      pendingBounceSource: null,
      pendingStudyLaunch: false,
      pendingStudyCourseId: null,
      pendingStudyLessonId: null,
    };
  }
}

export async function fetchNativeBypassLogs(): Promise<BypassAttemptEvent[]> {
  if (!isNativeAndroidBlockerAvailable()) return [];
  try {
    const res = await FocusLockNative.getBypassLogs();
    return Array.isArray(res.events) ? res.events : [];
  } catch {
    return [];
  }
}

export async function clearNativePendingBounce(): Promise<void> {
  if (!isNativeAndroidBlockerAvailable()) return;
  await FocusLockNative.clearPendingBounce().catch(() => {});
}

export async function clearNativePendingStudyLaunch(): Promise<void> {
  if (!isNativeAndroidBlockerAvailable()) return;
  await FocusLockNative.clearPendingStudyLaunch().catch(() => {});
}

export async function openNativeAccessibilitySettings(): Promise<void> {
  if (!isNativeAndroidBlockerAvailable()) return;
  await FocusLockNative.openAccessibilitySettings().catch(() => {});
}

export async function requestNativeBatteryExemption(): Promise<void> {
  if (!isNativeAndroidBlockerAvailable()) return;
  await FocusLockNative.requestIgnoreBatteryOptimizations().catch(() => {});
}

export async function openNativeOverlaySettings(): Promise<void> {
  if (!isNativeAndroidBlockerAvailable()) return;
  await FocusLockNative.openOverlaySettings().catch(() => {});
}

export async function triggerNativeBouncePreview(
  appLabel: string,
  target: DailyStudyTarget | null,
  source: 'app' | 'browser' | 'adult' = 'app'
): Promise<boolean> {
  if (!isNativeAndroidBlockerAvailable()) return false;
  try {
    await FocusLockNative.testNativeBounce({
      appLabel,
      nextCourseId: target?.courseId || '',
      nextCourseTitle: target?.courseTitle || "Today's Lesson",
      nextLessonId: target?.lessonId || '',
      nextLessonTitle: target?.lessonTitle || "today's lesson",
      source,
    });
    return true;
  } catch {
    return false;
  }
}
