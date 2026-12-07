import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const ENGINE_API = 1;
const CONTENT_SCHEMA_VERSION = 1;
const MAX_JSON_BYTES = 524288;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']);
const VALID_KINDS = new Set(['background', 'sprite', 'portrait', 'cg', 'bgm']);
const VALID_COSTUMES = new Set(['常服', '睡衣', '裸体']);
const VALID_BGM_SLOTS = new Set(['lounge', 'bedroom', 'bathroom', 'workshop']);
const VALID_CAMS = new Set(['normal', 'close', 'intimate']);
const VALID_FXS = new Set(['hop', 'shake', 'blush', 'sway', 'lean']);
const VALID_LIGHTS = new Set(['evening', 'dim', 'midnight', 'warm_night']);
const VALID_DIRS = new Set(['left', 'right', 'down', 'door']);

const BUILTIN_CHAR_IDS = new Set(['deepseek', 'gemini', 'gpt', 'claude']);
const BUILTIN_ROOM_IDS = new Set([
  'living_room', 'corridor_front', 'workshop', 'player_room', 'bathroom',
  'corridor_back', 'deepseek_room', 'gemini_room', 'gpt_room', 'claude_room',
]);
const BUILTIN_ENCOUNTERS = new Map([
  ['ds_rice', { charId: 'deepseek', costume: '常服' }],
  ['ds_sofa', { charId: 'deepseek', costume: '常服' }],
  ['ds_balcony', { charId: 'deepseek', costume: '常服' }],
  ['ds_corridor', { charId: 'deepseek', costume: '常服' }],
  ['ds_busy', { charId: 'deepseek', costume: '常服' }],
  ['ds_bedroom', { charId: 'deepseek', costume: '睡衣' }],
  ['ds_player_room', { charId: 'deepseek', costume: '常服' }],
  ['ds_shower', { charId: 'deepseek', costume: '裸体' }],
  ['gm_cat_corner', { charId: 'gemini', costume: '常服' }],
  ['gm_hall_map', { charId: 'gemini', costume: '常服' }],
  ['gm_star_door', { charId: 'gemini', costume: '常服' }],
  ['gm_gear', { charId: 'gemini', costume: '常服' }],
  ['gm_star_letter', { charId: 'gemini', costume: '常服' }],
  ['gm_dropped_pencil', { charId: 'gemini', costume: '常服' }],
  ['gm_shower', { charId: 'gemini', costume: '裸体' }],
  ['gm_cushion', { charId: 'gemini', costume: '睡衣' }],
  ['gpt_route', { charId: 'gpt', costume: '常服' }],
  ['gpt_cloud', { charId: 'gpt', costume: '常服' }],
  ['gpt_first_aid', { charId: 'gpt', costume: '常服' }],
  ['gpt_lamp', { charId: 'gpt', costume: '常服' }],
  ['gpt_invite', { charId: 'gpt', costume: '常服' }],
  ['gpt_blanket', { charId: 'gpt', costume: '常服' }],
  ['gpt_sleep', { charId: 'gpt', costume: '睡衣' }],
  ['gpt_shower', { charId: 'gpt', costume: '裸体' }],
  ['cl_read', { charId: 'claude', costume: '常服' }],
  ['cl_tea', { charId: 'claude', costume: '常服' }],
  ['cl_flower', { charId: 'claude', costume: '常服' }],
  ['cl_press', { charId: 'claude', costume: '常服' }],
  ['cl_lend', { charId: 'claude', costume: '常服' }],
  ['cl_bag', { charId: 'claude', costume: '常服' }],
  ['cl_sleep', { charId: 'claude', costume: '睡衣' }],
  ['cl_shower', { charId: 'claude', costume: '裸体' }],
]);
const BUILTIN_DLC_CGS = new Set(['sleep', 'ds_bath_paizuri']);

function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function assertNoProtoKeys(node, ctx, depth = 0) {
  assert(depth <= 16, `${ctx}: nesting too deep`);
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item, i) => assertNoProtoKeys(item, `${ctx}[${i}]`, depth + 1));
    return;
  }
  for (const k of Object.getOwnPropertyNames(node)) {
    assert(!FORBIDDEN_KEYS.has(k), `${ctx}: forbidden key "${k}"`);
    assertNoProtoKeys(node[k], `${ctx}.${k}`, depth + 1);
  }
}

function isSafeRev(s) {
  return typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(s);
}

function isSafeId(s) {
  return typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(s) && !FORBIDDEN_KEYS.has(s);
}

function isSafeCharId(s) {
  return typeof s === 'string' && /^[a-z][a-z0-9_-]{1,31}$/.test(s) && !FORBIDDEN_KEYS.has(s);
}

function isSafeRelPath(rel, kind) {
  if (typeof rel !== 'string' || !rel.trim() || rel.length > 240) return false;
  if (rel.startsWith('/') || rel.includes('\\') || /[\x00-\x1f<>]/.test(rel)) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(rel) || rel.includes('://')) return false;
  const segs = rel.split('/');
  if (segs.some((seg) => !seg || seg === '.' || seg === '..')) return false;
  if (kind === 'pack') return /^content\/[a-zA-Z0-9._/-]+\.json$/i.test(rel);
  if (kind === 'bgm') return /\.(?:mp3|m4a|wav|ogg)$/i.test(rel);
  return /\.(?:webp|png|jpe?g)$/i.test(rel);
}

async function verifyAssetExistsOnDisk(relPath, expectedSize, label) {
  const full = path.join(REPO_ROOT, ...relPath.split('/'));
  const st = await stat(full).catch(() => null);
  assert(st && st.isFile(), `${label}: missing file on disk -> ${relPath}`);
  if (Number.isFinite(expectedSize) && expectedSize > 0) {
    assert.equal(st.size, expectedSize, `${label}: size mismatch for ${relPath} (disk=${st.size}, declared=${expectedSize})`);
  }
}

async function verifyPackFile(packRelPath, expectedRevision = '') {
  const fullPath = path.join(REPO_ROOT, ...packRelPath.split('/'));
  const rawText = await readFile(fullPath, 'utf8');
  assert(Buffer.byteLength(rawText, 'utf8') <= MAX_JSON_BYTES, `${packRelPath}: exceeds ${MAX_JSON_BYTES} bytes`);
  const pack = JSON.parse(rawText);
  assert(isPlainObject(pack), `${packRelPath}: root must be object`);
  assertNoProtoKeys(pack, packRelPath);

  assert.equal(pack.schemaVersion, CONTENT_SCHEMA_VERSION, `${packRelPath}: schemaVersion must be ${CONTENT_SCHEMA_VERSION}`);
  assert(pack.packId === 'cloud-teahouse' || pack.packId === 'cloud-teahouse-dlc', `${packRelPath}: invalid packId`);
  const isSfw = pack.packId === 'cloud-teahouse';
  assert(isSafeRev(pack.revision), `${packRelPath}: invalid revision`);
  if (expectedRevision) assert.equal(pack.revision, expectedRevision, `${packRelPath}: revision mismatch with directory/channel`);
  assert(Number.isInteger(pack.minEngineApi) && pack.minEngineApi >= 1, `${packRelPath}: invalid minEngineApi`);

  const assetMap = new Map();
  for (const a of pack.assets || []) {
    assert(isPlainObject(a) && isSafeId(a.id) && !assetMap.has(a.id), `${packRelPath}: bad/duplicate asset id ${a?.id}`);
    assert(VALID_KINDS.has(a.kind), `${packRelPath}: invalid asset kind ${a.kind}`);
    assert(isSafeRelPath(a.path, a.kind), `${packRelPath}: unsafe asset path ${a.path}`);
    await verifyAssetExistsOnDisk(a.path, a.size, `${packRelPath}#asset:${a.id}`);
    if (a.mobilePath !== undefined) {
      assert.equal(a.kind, 'background', `${packRelPath}: mobilePath only allowed for background`);
      assert(isSafeRelPath(a.mobilePath, 'background'), `${packRelPath}: unsafe mobilePath ${a.mobilePath}`);
      await verifyAssetExistsOnDisk(a.mobilePath, a.mobileSize, `${packRelPath}#asset:${a.id}.mobile`);
    }
    if (a.bgmSlot !== undefined) {
      assert(a.kind === 'bgm' && VALID_BGM_SLOTS.has(a.bgmSlot), `${packRelPath}: invalid bgmSlot`);
    }
    assetMap.set(a.id, a);
  }

  const sfwCgIds = new Set();
  const allCgIds = new Set(BUILTIN_DLC_CGS);
  const seenCgs = new Set();
  for (const c of pack.cgs || []) {
    assert(isPlainObject(c) && isSafeId(c.id) && !seenCgs.has(c.id), `${packRelPath}: bad/duplicate cg id ${c?.id}`);
    const a = assetMap.get(c.assetId);
    assert(a && a.kind === 'cg', `${packRelPath}: cg ${c.id} references unknown/non-cg asset ${c.assetId}`);
    assert(typeof c.title === 'string' && c.title.trim().length > 0 && c.title.length <= 120, `${packRelPath}: bad cg title`);
    seenCgs.add(c.id);
    allCgIds.add(c.id);
    if (isSfw) sfwCgIds.add(c.id);
  }

  const allRooms = new Set(BUILTIN_ROOM_IDS);
  const seenRooms = new Set();
  for (const r of pack.rooms || []) {
    assert(isPlainObject(r) && isSafeCharId(r.id) && !seenRooms.has(r.id), `${packRelPath}: bad/duplicate room id ${r?.id}`);
    seenRooms.add(r.id);
    allRooms.add(r.id);
  }
  const incomingNewRooms = new Set();
  for (const r of pack.rooms || []) {
    const isNew = !BUILTIN_ROOM_IDS.has(r.id);
    if (r.bgAssetId !== undefined || isNew) {
      const a = assetMap.get(r.bgAssetId);
      assert(a && a.kind === 'background', `${packRelPath}: room ${r.id} missing/invalid bgAssetId`);
    }
    for (const ex of r.exits || []) {
      assert(allRooms.has(ex.to) && ex.to !== r.id && VALID_DIRS.has(ex.dir), `${packRelPath}: bad exit in ${r.id}`);
      if (!BUILTIN_ROOM_IDS.has(ex.to)) incomingNewRooms.add(ex.to);
    }
    for (const rex of r.returnExits || []) {
      assert(allRooms.has(rex.fromRoomId) && rex.fromRoomId !== r.id && VALID_DIRS.has(rex.dir), `${packRelPath}: bad returnExit in ${r.id}`);
      incomingNewRooms.add(r.id);
    }
    if (isNew) {
      assert((r.exits || []).length >= 1, `${packRelPath}: new room ${r.id} must have exit back`);
    }
  }
  for (const r of pack.rooms || []) {
    if (!BUILTIN_ROOM_IDS.has(r.id)) {
      assert(incomingNewRooms.has(r.id), `${packRelPath}: new room ${r.id} is unreachable`);
    }
  }

  const allChars = new Set(BUILTIN_CHAR_IDS);
  const seenChars = new Set();
  for (const ch of pack.characters || []) {
    assert(isPlainObject(ch) && isSafeCharId(ch.id) && !seenChars.has(ch.id), `${packRelPath}: bad/duplicate char ${ch?.id}`);
    if (ch.homeRoomId) assert(allRooms.has(ch.homeRoomId), `${packRelPath}: char ${ch.id} invalid homeRoomId`);
    if (ch.calmPortraitAssetId) {
      const a = assetMap.get(ch.calmPortraitAssetId);
      assert(a && a.kind === 'portrait', `${packRelPath}: char ${ch.id} bad calmPortraitAssetId`);
    }
    if (ch.chibiAssetId) {
      const a = assetMap.get(ch.chibiAssetId);
      assert(a && (a.kind === 'sprite' || a.kind === 'portrait'), `${packRelPath}: char ${ch.id} bad chibiAssetId`);
    }
    seenChars.add(ch.id);
    allChars.add(ch.id);
  }

  const encMap = new Map(BUILTIN_ENCOUNTERS);
  const seenEncs = new Set();
  for (const e of pack.encounters || []) {
    assert(isPlainObject(e) && isSafeId(e.id) && !seenEncs.has(e.id), `${packRelPath}: bad/duplicate encounter ${e?.id}`);
    const prevEnc = encMap.get(e.id) || null;
    const charId = e.charId || prevEnc?.charId || '';
    const costume = e.costume || prevEnc?.costume || '常服';
    assert(allChars.has(charId) && allRooms.has(e.roomId), `${packRelPath}: encounter ${e.id} unknown char/room`);
    assert(VALID_COSTUMES.has(costume), `${packRelPath}: encounter ${e.id} bad costume`);
    if (isSfw) assert.notEqual(costume, '裸体', `${packRelPath}: SFW encounter cannot use 裸体`);
    if (e.spriteAssetId !== undefined && e.spriteAssetId !== '') {
      const a = assetMap.get(e.spriteAssetId);
      assert(a && a.kind === 'sprite', `${packRelPath}: encounter ${e.id} invalid spriteAssetId`);
    } else {
      assert(prevEnc, `${packRelPath}: new encounter ${e.id} missing spriteAssetId`);
    }
    seenEncs.add(e.id);
    encMap.set(e.id, { charId, costume });
  }

  for (const p of pack.portraits || []) {
    assert(allChars.has(p.charId) && VALID_COSTUMES.has(p.costume), `${packRelPath}: bad portrait ${p?.charId}/${p?.costume}`);
    if (isSfw) assert.notEqual(p.costume, '裸体', `${packRelPath}: SFW portrait cannot use 裸体`);
    const a = assetMap.get(p.assetId);
    assert(a && a.kind === 'portrait', `${packRelPath}: portrait bad assetId ${p.assetId}`);
  }

  const verifySteps = (steps, ctx) => {
    assert(Array.isArray(steps) && steps.length >= 1 && steps.length <= 80, `${ctx}: bad steps length`);
    for (const s of steps) {
      if (s.effects) {
        for (const k of Object.keys(s.effects)) {
          assert(['cam', 'fx', 'light', 'cg'].includes(k), `${ctx}: unknown effect ${k}`);
        }
        if (s.effects.cam) assert(VALID_CAMS.has(s.effects.cam), `${ctx}: bad cam`);
        if (s.effects.fx) assert(VALID_FXS.has(s.effects.fx), `${ctx}: bad fx`);
        if (s.effects.light) assert(VALID_LIGHTS.has(s.effects.light), `${ctx}: bad light`);
        if (s.effects.cg && s.effects.cg !== 'clear' && s.effects.cg !== 'none') {
          assert(allCgIds.has(s.effects.cg), `${ctx}: unknown cg ${s.effects.cg}`);
          if (isSfw) assert(sfwCgIds.has(s.effects.cg), `${ctx}: SFW scene cannot depend on DLC cg ${s.effects.cg}`);
        }
      }
      if (s.type === 'line') {
        assert(allChars.has(s.charId) && typeof s.text === 'string' && s.text.trim().length > 0 && s.text.length <= 500, `${ctx}: bad line`);
      } else if (s.type === 'narration') {
        assert(typeof s.text === 'string' && s.text.trim().length > 0 && s.text.length <= 500, `${ctx}: bad narration`);
      } else if (s.type === 'choice') {
        assert(Array.isArray(s.options) && s.options.length >= 1 && s.options.length <= 3, `${ctx}: bad choice`);
      } else {
        assert.fail(`${ctx}: unsupported step type ${s.type}`);
      }
    }
  };

  const seenScenes = new Set();
  for (const sc of pack.scenes || []) {
    assert(isPlainObject(sc) && isSafeId(sc.id) && !seenScenes.has(sc.id), `${packRelPath}: bad/duplicate scene ${sc?.id}`);
    assert(allChars.has(sc.charId), `${packRelPath}: scene ${sc.id} unknown charId`);
    if (sc.encounterId) {
      const meta = encMap.get(sc.encounterId);
      assert(meta && meta.charId === sc.charId, `${packRelPath}: scene ${sc.id} encounter mismatch`);
      if (sc.costume) assert.equal(sc.costume, meta.costume, `${packRelPath}: scene ${sc.id} costume mismatch`);
    }
    if (isSfw) assert.notEqual(sc.costume, '裸体', `${packRelPath}: SFW scene cannot use 裸体`);
    verifySteps(sc.steps, `${packRelPath}#scene:${sc.id}`);
    for (const [bk, brSteps] of Object.entries(sc.branches || {})) {
      verifySteps(brSteps, `${packRelPath}#scene:${sc.id}#branch:${bk}`);
    }
    seenScenes.add(sc.id);
  }

  return pack;
}

// 1. Validate root manifest.json backward compatibility
const manifest = JSON.parse(await readFile(path.join(REPO_ROOT, 'manifest.json'), 'utf8'));
assert(Array.isArray(manifest.assets) && manifest.assets.length >= 114, 'manifest.json must stay intact for legacy clients');

// 2. Validate content/channel.json
const channelPath = path.join(REPO_ROOT, 'content', 'channel.json');
const channelRaw = await readFile(channelPath, 'utf8');
assert(Buffer.byteLength(channelRaw, 'utf8') <= MAX_JSON_BYTES, 'channel.json too large');
const channel = JSON.parse(channelRaw);
assertNoProtoKeys(channel, 'content/channel.json');
assert.equal(channel.schemaVersion, CONTENT_SCHEMA_VERSION, 'channel schemaVersion must be 1');
assert.equal(channel.packId, 'cloud-teahouse', 'channel packId must be cloud-teahouse');
assert(isSafeRev(channel.revision), 'channel revision invalid');
assert(Number.isInteger(channel.minEngineApi) && channel.minEngineApi >= 1 && channel.minEngineApi <= ENGINE_API, 'channel minEngineApi invalid');
assert(isSafeRelPath(channel.packPath, 'pack'), 'channel packPath invalid');

// 3. Validate active pack + every revision folder in content/packs/
const activePack = await verifyPackFile(channel.packPath, channel.revision);
const packsRoot = path.join(REPO_ROOT, 'content', 'packs');
const dirs = await readdir(packsRoot, { withFileTypes: true });
const verifiedRevisions = [];
for (const d of dirs) {
  if (!d.isDirectory()) continue;
  const rev = d.name;
  assert(isSafeRev(rev), `Invalid pack directory name: ${rev}`);
  await verifyPackFile(`content/packs/${rev}/pack.json`, rev);
  verifiedRevisions.push(rev);
}
for (const entry of channel.revisions || []) {
  assert(isSafeRev(entry.revision), `channel.revisions invalid revision: ${entry.revision}`);
  const rel = entry.packPath || `content/packs/${entry.revision}/pack.json`;
  assert(isSafeRelPath(rel, 'pack'), `channel.revisions unsafe packPath: ${rel}`);
  await verifyPackFile(rel, entry.revision);
}

console.log(JSON.stringify({
  ok: true,
  engineApi: ENGINE_API,
  activeRevision: activePack.revision,
  verifiedRevisions,
  activeAssets: activePack.assets.length,
  activeCgs: activePack.cgs.length,
  activeScenes: activePack.scenes.length,
  legacyManifestAssets: manifest.assets.length,
}, null, 2));
