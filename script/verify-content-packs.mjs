import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VALIDATOR_ENGINE_API,
  PACK_LIMITS,
  sanitizeRevisionInput,
  isSafeRelativeAssetPath,
  validateChannelIndex,
  selectCompatibleRevision,
  validateContentPack,
} from './content-pack-validator.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..');

function parseCliArgs(argv) {
  const args = { root: DEFAULT_ROOT, repo: 'sfw', skipRootManifest: false, skipValidatorSync: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) args.root = path.resolve(argv[++i]);
    else if (a === '--repo' && argv[i + 1]) args.repo = argv[++i];
    else if (a === '--skip-root-manifest') args.skipRootManifest = true;
    else if (a === '--skip-validator-sync') args.skipValidatorSync = true;
  }
  return args;
}

function detectFileMagic(buf, relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === '.webp') {
    return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === '.png') {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === '.mp3') {
    if (buf.length >= 4 && buf.subarray(0, 3).toString('ascii') === 'ID3') return true;
    return buf.length >= 4 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  }
  if (ext === '.wav') {
    return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE';
  }
  if (ext === '.ogg') {
    return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (ext === '.m4a') {
    return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  return false;
}

async function verifyAssetExistsOnDisk(rootDir, relPath, expectedSize, label) {
  const full = path.join(rootDir, ...relPath.split('/'));
  const st = await stat(full).catch(() => null);
  assert(st && st.isFile(), `${label}: missing file on disk -> ${relPath}`);
  assert(st.size > 0, `${label}: empty file -> ${relPath}`);
  if (Number.isFinite(expectedSize) && expectedSize > 0) {
    assert.equal(st.size, expectedSize, `${label}: size mismatch for ${relPath} (disk=${st.size}, declared=${expectedSize})`);
  }
  const bytes = await readFile(full);
  assert(detectFileMagic(bytes, relPath), `${label}: invalid binary magic header for ${relPath}`);
}

async function verifyPackFile(rootDir, packRelPath, { repoKey = 'sfw', expectedRevision = '', engineApi = VALIDATOR_ENGINE_API } = {}) {
  const fullPath = path.join(rootDir, ...packRelPath.split('/'));
  const rawText = await readFile(fullPath, 'utf8');
  const rawByteLength = Buffer.byteLength(rawText, 'utf8');
  assert(rawByteLength <= PACK_LIMITS.maxJsonBytes, `${packRelPath}: exceeds ${PACK_LIMITS.maxJsonBytes} bytes`);
  const parsed = JSON.parse(rawText);

  const res = validateContentPack(parsed, {
    repoKey,
    expectedRevision,
    rawByteLength,
    engineApi,
  });
  assert(res.ok, `${packRelPath}: [${res.code}] (${res.fieldPath || 'root'}) ${res.error}`);

  for (const a of res.pack.assets) {
    await verifyAssetExistsOnDisk(rootDir, a.path, a.size, `${packRelPath}#asset:${a.id}`);
    if (a.mobilePath) {
      await verifyAssetExistsOnDisk(rootDir, a.mobilePath, a.mobileSize, `${packRelPath}#asset:${a.id}.mobile`);
    }
  }
  return res.pack;
}

async function verifyValidatorParityIfPresent() {
  const validatorSrc = (await readFile(path.join(SCRIPT_DIR, 'content-pack-validator.mjs'), 'utf8'))
    .replace(/\r\n/g, '\n')
    .replace(/^export\s+(const|let|var|function)\s+/gm, '$1 ')
    .trim();
  const scriptPath = path.join(SCRIPT_DIR, 'lounge-galgame.js');
  const scriptSrc = (await readFile(scriptPath, 'utf8')).replace(/\r\n/g, '\n');
  const bMarker = '  // @shared-validator-begin\n';
  const eMarker = '\n  // @shared-validator-end';
  const sIdx = scriptSrc.indexOf(bMarker);
  const eIdx = scriptSrc.indexOf(eMarker);
  assert(sIdx !== -1 && eIdx > sIdx, 'Missing @shared-validator-begin / @shared-validator-end block in lounge-galgame.js');
  const embedded = scriptSrc
    .slice(sIdx + bMarker.length, eIdx)
    .split('\n')
    .map((line) => (line.startsWith('  ') ? line.slice(2) : line))
    .join('\n')
    .trim();
  assert.equal(embedded, validatorSrc, 'lounge-galgame.js @shared-validator block is out of sync with content-pack-validator.mjs (run pack-tavern-json.mjs)');
  return true;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const rootDir = opts.root;
  let validatorSynced = false;
  if (!opts.skipValidatorSync) {
    validatorSynced = await verifyValidatorParityIfPresent();
  }

  let legacyManifestAssets = 0;
  if (!opts.skipRootManifest) {
    const manifest = JSON.parse(await readFile(path.join(rootDir, 'manifest.json'), 'utf8'));
    assert(Array.isArray(manifest.assets) && manifest.assets.length >= 114, 'manifest.json must stay intact for legacy clients');
    legacyManifestAssets = manifest.assets.length;
  }

  const chV2Path = path.join(rootDir, 'content', 'channel-v2.json');
  const chV1Path = path.join(rootDir, 'content', 'channel.json');
  const hasV2 = Boolean(await stat(chV2Path).catch(() => null));
  const hasV1 = Boolean(await stat(chV1Path).catch(() => null));
  assert(hasV2 || hasV1, `Missing content/channel-v2.json and content/channel.json under ${rootDir}`);

  let primaryChannel = null;
  let activePack = null;
  for (const [label, chPath, requireV2CompatFallback] of [
    ['channel-v2.json', chV2Path, true],
    ['channel.json', chV1Path, false],
  ]) {
    if (!await stat(chPath).catch(() => null)) continue;
    const raw = await readFile(chPath, 'utf8');
    assert(Buffer.byteLength(raw, 'utf8') <= PACK_LIMITS.maxJsonBytes, `${label} too large`);
    const parsed = JSON.parse(raw);
    const vRes = validateChannelIndex(parsed, opts.repo, { engineApi: VALIDATOR_ENGINE_API });
    if (!requireV2CompatFallback) {
      assert(vRes.ok, `${label}: [${vRes.code}] ${vRes.error}`);
    }
    const sel = selectCompatibleRevision(vRes.channel, VALIDATOR_ENGINE_API, '');
    assert(sel.ok, `${label} selectCompatibleRevision failed: [${sel.code}] ${sel.error}`);
    const pack = await verifyPackFile(rootDir, sel.packPath, { repoKey: opts.repo, expectedRevision: sel.revision });
    if (!primaryChannel || label === 'channel-v2.json') {
      primaryChannel = vRes.channel;
      activePack = pack;
    }
    for (const entry of vRes.channel.revisions || []) {
      const rRev = sanitizeRevisionInput(entry.revision);
      assert(rRev, `${label}.revisions invalid revision: ${entry.revision}`);
      const rel = entry.packPath || `content/packs/${rRev}/pack.json`;
      assert(isSafeRelativeAssetPath(rel, 'pack'), `${label}.revisions unsafe packPath: ${rel}`);
      if (Number(entry.minEngineApi || 1) <= VALIDATOR_ENGINE_API) {
        await verifyPackFile(rootDir, rel, { repoKey: opts.repo, expectedRevision: rRev });
      }
    }
  }

  const packsRoot = path.join(rootDir, 'content', 'packs');
  const dirs = await readdir(packsRoot, { withFileTypes: true });
  const verifiedRevisions = [];
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const rev = d.name;
    assert(sanitizeRevisionInput(rev), `Invalid pack directory name: ${rev}`);
    const fullPackPath = path.join(packsRoot, rev, 'pack.json');
    const raw = JSON.parse(await readFile(fullPackPath, 'utf8'));
    if (Number(raw?.minEngineApi || 1) <= VALIDATOR_ENGINE_API) {
      await verifyPackFile(rootDir, `content/packs/${rev}/pack.json`, { repoKey: opts.repo, expectedRevision: rev });
      verifiedRevisions.push(rev);
    }
  }

  console.log(JSON.stringify({
    ok: true,
    engineApi: VALIDATOR_ENGINE_API,
    validatorSynced,
    activeRevision: activePack.revision,
    verifiedRevisions,
    activeAssets: activePack.assets.length,
    activeCgs: activePack.cgs.length,
    activeScenes: activePack.scenes.length,
    legacyManifestAssets,
  }, null, 2));
}

await main();
