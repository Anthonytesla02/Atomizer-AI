import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request } from 'express';
import { isSafeBundleFilename, validateOtaManifest, type OtaManifest } from '../src/utils/otaLogic.ts';

const OTA_DIR = path.resolve(process.cwd(), 'ota');
const OTA_MANIFEST_PATH = path.join(OTA_DIR, 'manifest.json');
const OTA_BUNDLES_DIR = path.join(OTA_DIR, 'bundles');

function getPackageVersion(): string {
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : '1.1.0';
  } catch {
    return '1.1.0';
  }
}

function resolveRequestOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const safeProto = protoHeader === 'http' ? 'http' : 'https';
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (!hostHeader) return '';
  return `${safeProto}://${hostHeader}`;
}

function readPublishedManifest(): OtaManifest | null {
  try {
    if (!fs.existsSync(OTA_MANIFEST_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(OTA_MANIFEST_PATH, 'utf8'));
    return validateOtaManifest(raw);
  } catch {
    return null;
  }
}

function bundleFileExists(bundleUrl: string): boolean {
  if (!bundleUrl.startsWith('/api/ota/bundles/')) return true;
  const filename = bundleUrl.slice('/api/ota/bundles/'.length).split('?')[0].trim();
  if (!isSafeBundleFilename(filename)) return false;
  const baseDir = path.resolve(OTA_BUNDLES_DIR);
  const resolvedPath = path.resolve(baseDir, filename);
  if (!resolvedPath.startsWith(baseDir + path.sep)) return false;
  try {
    return fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile();
  } catch {
    return false;
  }
}

export function registerOtaRoutes(app: Express): void {
  fs.mkdirSync(OTA_BUNDLES_DIR, { recursive: true });

  app.get('/api/ota/manifest', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const manifest = readPublishedManifest();
    if (!manifest || (manifest.available && !bundleFileExists(manifest.bundleUrl))) {
      res.json({
        version: getPackageVersion(),
        buildId: 'dev-local',
        buildTime: new Date().toISOString(),
        releaseNotes: '',
        minNativeVersion: 1,
        bundleUrl: '',
        sha256: '',
        sizeBytes: 0,
        mandatory: false,
        available: false,
      } satisfies OtaManifest);
      return;
    }

    let resolvedUrl = manifest.bundleUrl;
    if (resolvedUrl.startsWith('/api/ota/bundles/')) {
      const origin = resolveRequestOrigin(req);
      if (origin) {
        resolvedUrl = `${origin}${resolvedUrl}`;
      }
    }

    res.json({
      ...manifest,
      bundleUrl: resolvedUrl,
    });
  });

  app.get('/api/ota/bundles/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!isSafeBundleFilename(filename)) {
      res.status(400).json({ error: 'Invalid bundle filename.' });
      return;
    }

    const baseDir = path.resolve(OTA_BUNDLES_DIR);
    const resolvedPath = path.resolve(baseDir, filename);
    if (!resolvedPath.startsWith(baseDir + path.sep)) {
      res.status(403).json({ error: 'Forbidden path.' });
      return;
    }
    if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
      res.status(404).json({ error: 'OTA bundle not found.' });
      return;
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolvedPath);
  });

  app.get('/api/ota/health', (_req, res) => {
    const manifest = readPublishedManifest();
    const hasBundle = Boolean(manifest?.available && bundleFileExists(manifest.bundleUrl));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      hasPublishedBundle: hasBundle,
      version: hasBundle ? manifest!.version : getPackageVersion(),
      buildId: hasBundle ? manifest!.buildId : 'dev-local',
    });
  });
}
