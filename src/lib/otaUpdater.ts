import { Capacitor, registerPlugin } from '@capacitor/core';
import { APP_BUILD_ID, APP_VERSION, NATIVE_RUNTIME_VERSION } from './appVersion';
import {
  evaluateOtaUpdate,
  type OtaCheckResult,
  type OtaManifest,
  validateOtaManifest,
} from '../utils/otaLogic';

interface OtaNativeBundleInfo {
  source: 'builtin' | 'ota';
  version: string;
  buildId: string;
  nativeVersionCode: number;
  nativeVersionName: string;
  pendingVerification: boolean;
}

interface OtaUpdaterNativePlugin {
  getCurrentBundle(): Promise<OtaNativeBundleInfo>;
  confirmBundleReady(): Promise<{ confirmed: boolean }>;
  rollbackToBuiltin(): Promise<{ rolledBack: boolean }>;
  downloadAndApplyBundle(options: {
    version: string;
    buildId: string;
    bundleUrl: string;
    sha256: string;
    minNativeVersion: number;
  }): Promise<{ applied: boolean; version: string; buildId: string }>;
}

const OtaUpdaterNative = registerPlugin<OtaUpdaterNativePlugin>('OtaUpdater');

const LAST_CHECK_STORAGE_KEY = 'atomize_ota_last_check_v1';
const AUTO_CHECK_INTERVAL_MS = 15 * 60 * 1000;

export function isNativeAndroidOtaAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function resolveOtaManifestUrl(): string {
  const explicit = (import.meta.env.VITE_OTA_MANIFEST_URL || '').trim();
  if (explicit) return explicit;
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  return `${apiBase}/api/ota/manifest`;
}

export interface ActiveBundleSummary {
  source: 'builtin' | 'ota' | 'web';
  version: string;
  buildId: string;
  nativeVersionCode: number;
}

export async function getActiveBundleInfo(): Promise<ActiveBundleSummary> {
  if (isNativeAndroidOtaAvailable()) {
    try {
      const info = await OtaUpdaterNative.getCurrentBundle();
      return {
        source: info.source === 'ota' ? 'ota' : 'builtin',
        version: info.version || APP_VERSION,
        buildId: info.buildId || APP_BUILD_ID,
        nativeVersionCode: info.nativeVersionCode || NATIVE_RUNTIME_VERSION,
      };
    } catch {
      // Fallback if running on an older APK shell built before OtaUpdaterPlugin existed
    }
  }
  return {
    source: isNativeAndroidOtaAvailable() ? 'builtin' : 'web',
    version: APP_VERSION,
    buildId: APP_BUILD_ID,
    nativeVersionCode: NATIVE_RUNTIME_VERSION,
  };
}

/**
 * Confirms to the native safe-boot guard that the active OTA web bundle mounted cleanly.
 * Must be called on startup so the bundle is never rolled back automatically.
 */
export async function confirmOtaBundleReady(): Promise<void> {
  if (!isNativeAndroidOtaAvailable()) return;
  try {
    await OtaUpdaterNative.confirmBundleReady();
  } catch {
    // Ignore cleanly on older APK shells without the native plugin
  }
}

export function shouldRunAutoOtaCheck(nowMs: number = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(LAST_CHECK_STORAGE_KEY);
    if (!raw) return true;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs)) return true;
    return nowMs - lastMs >= AUTO_CHECK_INTERVAL_MS;
  } catch {
    return true;
  }
}

export async function checkForOtaUpdate(): Promise<OtaCheckResult> {
  try {
    localStorage.setItem(LAST_CHECK_STORAGE_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }

  const active = await getActiveBundleInfo();
  const manifestUrl = resolveOtaManifestUrl();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10_000);

  try {
    const separator = manifestUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${manifestUrl}${separator}t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: 'error', message: `Could not reach update server (HTTP ${res.status}).` };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { status: 'error', message: 'Update server returned an unexpected response.' };
    }
    const raw = await res.json();
    const manifest = validateOtaManifest(raw);
    if (!manifest) {
      return { status: 'error', message: 'Update manifest was invalid or incomplete.' };
    }

    return evaluateOtaUpdate({
      manifest,
      currentVersion: active.version,
      currentBuildId: active.buildId,
      nativeRuntimeVersion: active.nativeVersionCode || NATIVE_RUNTIME_VERSION,
      isNativeAndroid: isNativeAndroidOtaAvailable(),
    });
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Update check timed out. Check your internet connection.'
        : 'Could not check for updates right now.';
    return { status: 'error', message: msg };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function applyOtaUpdate(
  manifest: OtaManifest
): Promise<{ ok: boolean; message: string }> {
  if (!isNativeAndroidOtaAvailable()) {
    // Web / browser mode: hard reload fetches the latest deployed bundle immediately
    window.location.reload();
    return { ok: true, message: 'Reloading to apply the latest update…' };
  }

  try {
    const resolvedUrl = manifest.bundleUrl.startsWith('/api/ota/bundles/')
      ? `${(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')}${manifest.bundleUrl}`
      : manifest.bundleUrl;

    await OtaUpdaterNative.downloadAndApplyBundle({
      version: manifest.version,
      buildId: manifest.buildId,
      bundleUrl: resolvedUrl,
      sha256: manifest.sha256,
      minNativeVersion: manifest.minNativeVersion,
    });
    return { ok: true, message: `Updated to v${manifest.version}. Reloading…` };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('not implemented') || raw.includes('OtaUpdater')) {
      return {
        ok: false,
        message:
          'Install the latest APK once to activate instant Over-The-Air updates on this phone.',
      };
    }
    return { ok: false, message: raw || 'Failed to download and install the update.' };
  }
}

export async function rollbackOtaToBuiltin(): Promise<{ ok: boolean; message: string }> {
  if (!isNativeAndroidOtaAvailable()) {
    return { ok: false, message: 'Rollback is only available inside the Android app.' };
  }
  try {
    await OtaUpdaterNative.rollbackToBuiltin();
    return { ok: true, message: 'Reverted to the built-in APK bundle.' };
  } catch {
    return { ok: false, message: 'Could not roll back right now.' };
  }
}
