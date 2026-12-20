import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  ADULT_BLOCKED_DOMAINS,
  type BypassAttemptEvent,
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
    adultBlockerEnabled: boolean;
    unlockedDateKey: string | null;
    lastPassedScorePct: number | null;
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
  }>;
  getBypassLogs(): Promise<{ events: BypassAttemptEvent[] }>;
  clearPendingBounce(): Promise<void>;
  openAccessibilitySettings(): Promise<void>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  testNativeBounce(options: {
    appLabel: string;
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
  nextLessonTitle: string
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
      strictModeEnabled: state.strictModeEnabled,
      adultBlockerEnabled: state.adultBlockerEnabled,
      unlockedDateKey: state.unlockedDateKey,
      lastPassedScorePct: state.lastPassedScorePct,
      nextLessonTitle: nextLessonTitle || "today's lesson",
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
  nextLessonTitle: string,
  source: 'app' | 'browser' | 'adult' = 'app'
): Promise<boolean> {
  if (!isNativeAndroidBlockerAvailable()) return false;
  try {
    await FocusLockNative.testNativeBounce({ appLabel, nextLessonTitle, source });
    return true;
  } catch {
    return false;
  }
}
