import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const otaDir = path.join(root, 'ota');
const bundlesDir = path.join(otaDir, 'bundles');
const manifestPath = path.join(otaDir, 'manifest.json');

const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const notesIdx = args.indexOf('--notes');
const releaseNotes =
  notesIdx >= 0 && args[notesIdx + 1]
    ? String(args[notesIdx + 1]).trim().slice(0, 600)
    : 'Latest web bundle update with improvements and fixes.';
const minNativeIdx = args.indexOf('--min-native');
const minNativeVersion =
  minNativeIdx >= 0 && Number.parseInt(args[minNativeIdx + 1] || '1', 10) >= 1
    ? Number.parseInt(args[minNativeIdx + 1], 10)
    : 1;
const versionIdx = args.indexOf('--version');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version =
  (versionIdx >= 0 && args[versionIdx + 1] ? String(args[versionIdx + 1]).trim() : pkg.version) ||
  '1.1.0';

if (!/^[a-zA-Z0-9._-]{1,48}$/.test(version)) {
  console.error(`Invalid version identifier: ${version}`);
  process.exit(1);
}

const buildTime = new Date().toISOString();
const stamp = buildTime.replace(/[-:T.Z]/g, '').slice(0, 12);
const buildId = `b${stamp}-${crypto.randomBytes(2).toString('hex')}`;

if (!skipBuild) {
  console.log(`Building Atomize v${version} (${buildId})...`);
  execSync('npm run build', {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_BUILD_ID: buildId,
    },
  });
}

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('dist/index.html not found. Run without --skip-build or run "npm run build" first.');
  process.exit(1);
}

// Pure-Node CRC32 table for standards-compliant ZIP archives
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, baseDir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      out.push({ full, rel });
    }
  }
  return out;
}

function buildZipBuffer(sourceDir) {
  const files = collectFiles(sourceDir, sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.rel, 'utf8');
    const rawData = fs.readFileSync(file.full);
    const fileCrc = crc32(rawData);

    // Store already-compressed media as-is; deflate text/JS/CSS/JSON for tiny mobile downloads
    const isPrecompressed = /\.(png|jpe?g|webp|gif|woff2?|zip|mp4)$/i.test(file.rel);
    const method = isPrecompressed ? 0 : 8;
    const payload = isPrecompressed ? rawData : zlib.deflateRawSync(rawData, { level: 6 });

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header sig
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(fileCrc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir sig
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(fileCrc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0); // EOCD sig
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralDirBuf.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return {
    zipBuffer: Buffer.concat([...localParts, centralDirBuf, endRecord]),
    fileCount: files.length,
  };
}

fs.mkdirSync(bundlesDir, { recursive: true });
const filename = `atomize-${version}-${buildId}.zip`;
const outZipPath = path.join(bundlesDir, filename);

console.log(`Packaging ${distDir} -> ${path.relative(root, outZipPath)}...`);
const { zipBuffer, fileCount } = buildZipBuffer(distDir);
fs.writeFileSync(outZipPath, zipBuffer);

const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
const manifest = {
  version,
  buildId,
  buildTime,
  releaseNotes,
  minNativeVersion,
  bundleUrl: `/api/ota/bundles/${filename}`,
  sha256,
  sizeBytes: zipBuffer.length,
  mandatory: args.includes('--mandatory'),
  available: true,
};

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(
  `Published OTA bundle v${version} (${buildId}) · ${fileCount} files · ${(
    zipBuffer.length /
    (1024 * 1024)
  ).toFixed(2)} MB · SHA-256 ${sha256.slice(0, 12)}...`
);
