import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareVersions,
  evaluateOtaUpdate,
  formatBytesCompact,
  isAllowedOtaBundleUrl,
  isSafeArchiveEntryPath,
  isSafeBundleFilename,
  validateOtaManifest,
} from './otaLogic';

const VALID_SHA = 'a'.repeat(64);

describe('otaLogic', () => {
  it('compares semantic versions accurately', () => {
    assert.ok(compareVersions('1.2.0', '1.1.9') > 0);
    assert.ok(compareVersions('2.0.0', '1.99.99') > 0);
    assert.equal(compareVersions('1.1.0', '1.1.0'), 0);
    assert.equal(compareVersions('v1.1.0', '1.1'), 0);
    assert.ok(compareVersions('1.0.9', '1.1.0') < 0);
  });

  it('blocks path traversal and unsafe filenames or archive paths', () => {
    assert.equal(isSafeBundleFilename('atomize-1.2.0-abc123.zip'), true);
    assert.equal(isSafeBundleFilename('../secret.zip'), false);
    assert.equal(isSafeBundleFilename('atomize-1.2.0/../../etc/passwd.zip'), false);
    assert.equal(isSafeBundleFilename('random.exe'), false);

    assert.equal(isSafeArchiveEntryPath('index.html'), true);
    assert.equal(isSafeArchiveEntryPath('assets/main-123.js'), true);
    assert.equal(isSafeArchiveEntryPath('../evil.sh'), false);
    assert.equal(isSafeArchiveEntryPath('/etc/passwd'), false);
    assert.equal(isSafeArchiveEntryPath('assets/../../evil.js'), false);
  });

  it('enforces HTTPS for remote OTA bundles while allowing localhost dev and safe relative paths', () => {
    assert.equal(isAllowedOtaBundleUrl('https://cdn.atomize.app/atomize-1.2.0.zip'), true);
    assert.equal(isAllowedOtaBundleUrl('http://insecure.example.com/bundle.zip'), false);
    assert.equal(isAllowedOtaBundleUrl('http://localhost:3000/api/ota/bundles/atomize-1.2.0.zip'), true);
    assert.equal(isAllowedOtaBundleUrl('/api/ota/bundles/atomize-1.2.0.zip'), true);
    assert.equal(isAllowedOtaBundleUrl('/api/ota/bundles/../secret.zip'), false);
    assert.equal(isAllowedOtaBundleUrl('javascript:alert(1)'), false);
  });

  it('validates manifest payloads and detects available vs native-required updates', () => {
    const manifest = validateOtaManifest({
      version: '1.2.0',
      buildId: 'b20261229a',
      buildTime: '2026-12-29T10:00:00Z',
      releaseNotes: 'Fix progress persistence and add OTA.',
      minNativeVersion: 1,
      bundleUrl: 'https://example.com/api/ota/bundles/atomize-1.2.0-b20261229a.zip',
      sha256: VALID_SHA,
      sizeBytes: 4_200_000,
      available: true,
    });
    assert.ok(manifest);

    // Reject missing/invalid sha256 when available is true
    assert.equal(
      validateOtaManifest({
        ...manifest,
        sha256: 'not-a-sha',
      }),
      null
    );

    const avail = evaluateOtaUpdate({
      manifest,
      currentVersion: '1.1.0',
      currentBuildId: 'b1',
      nativeRuntimeVersion: 1,
      isNativeAndroid: true,
    });
    assert.equal(avail.status, 'update-available');

    const upToDate = evaluateOtaUpdate({
      manifest,
      currentVersion: '1.2.0',
      currentBuildId: 'b20261229a',
      nativeRuntimeVersion: 1,
      isNativeAndroid: true,
    });
    assert.equal(upToDate.status, 'up-to-date');

    const nativeReq = evaluateOtaUpdate({
      manifest: { ...manifest, minNativeVersion: 2 },
      currentVersion: '1.1.0',
      currentBuildId: 'b1',
      nativeRuntimeVersion: 1,
      isNativeAndroid: true,
    });
    assert.equal(nativeReq.status, 'native-update-required');

    // Web users never get blocked by native APK runtime requirement
    const webAvail = evaluateOtaUpdate({
      manifest: { ...manifest, minNativeVersion: 2 },
      currentVersion: '1.1.0',
      currentBuildId: 'b1',
      nativeRuntimeVersion: 1,
      isNativeAndroid: false,
    });
    assert.equal(webAvail.status, 'update-available');

    assert.equal(formatBytesCompact(4_200_000), '4.0 MB');
    assert.equal(formatBytesCompact(512_000), '500 KB');
  });
});
