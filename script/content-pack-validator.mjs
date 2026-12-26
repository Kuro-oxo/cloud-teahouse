// 共享内容热更新协议校验与来源归一实现（API 2）
// - 纯标准 JS，无 Node 内置依赖，既可由 CLI (verify-content-packs.mjs) 直接导入，
//   也由打包器同步内嵌进单一脚本 script/lounge-galgame.js，保证两端零漂移。

export const VALIDATOR_ENGINE_API = 2;
export const VALIDATOR_SCHEMA_VERSION = 1;
export const DEFAULT_FLOOR_ID = '1f';

export const FORBIDDEN_PROTO_KEYS = new Set([
  '__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty',
]);

export const VALID_ASSET_KINDS = new Set(['background', 'sprite', 'portrait', 'cg', 'bgm']);
export const VALID_DROP_CATEGORIES = new Set(['gift', 'panty', 'easter', 'item']);
export const VALID_EFFECT_CAMS = new Set(['normal', 'close', 'intimate']);
export const VALID_EFFECT_FXS = new Set(['hop', 'shake', 'blush', 'sway', 'lean']);
export const VALID_EFFECT_LIGHTS = new Set(['evening', 'dim', 'midnight', 'warm_night']);
export const VALID_EXIT_DIRS = new Set(['left', 'right', 'up', 'down', 'door']);

export const PACK_LIMITS = {
  maxJsonBytes: 524288,
  maxAssets: 400,
  maxBgmTracks: 64,
  maxFloors: 16,
  maxCostumes: 120,
  maxCgs: 80,
  maxCharacters: 32,
  maxRooms: 32,
  maxEncounters: 200,
  maxPortraits: 600,
  maxScenes: 200,
  maxItemDrops: 64,
  maxStepsPerScene: 80,
  maxBranchesPerScene: 12,
  maxTextLen: 500,
  maxShortLen: 120,
};

export const VALIDATOR_BUILTIN_CHAR_IDS = new Set(['deepseek', 'gemini', 'gpt', 'claude']);

export const BUILTIN_FLOORS = [
  { id: '1f', label: '一楼 · 主居区', order: 1 },
  { id: '2f', label: '二楼 · 观景阁', order: 2 },
];

export const BUILTIN_BGM_SLOTS = {
  lounge: { id: 'lounge', label: '客厅 / 走廊 / 公共探索', title: '麗らかな生活', path: 'audio/lounge.mp3' },
  bedroom: { id: 'bedroom', label: '卧室内 & 卧室对话', title: '輪廻 -Arrange-', path: 'audio/bedroom.mp3' },
  bathroom: { id: 'bathroom', label: '浴室', title: '朧月夜', path: 'audio/bathroom.mp3' },
  workshop: { id: 'workshop', label: '工坊', title: 'ほしめぐるまほう', path: 'audio/workshop.mp3' },
  meta_egg: { id: 'meta_egg', label: '信号串线彩蛋', title: '光ある場所へ', path: 'audio/meta_egg.mp3' },
};

export const BUILTIN_ROOM_GRAPH = {
  living_room: { exits: ['corridor_front'], floorId: '1f', bgmTrackId: 'lounge' },
  corridor_front: { exits: ['living_room', 'workshop', 'player_room', 'bathroom', 'corridor_back'], floorId: '1f', bgmTrackId: 'lounge' },
  workshop: { exits: ['corridor_front'], floorId: '1f', bgmTrackId: 'workshop' },
  player_room: { exits: ['corridor_front'], floorId: '1f', bgmTrackId: 'bedroom' },
  bathroom: { exits: ['corridor_front'], floorId: '1f', bgmTrackId: 'bathroom' },
  corridor_back: { exits: ['deepseek_room', 'gemini_room', 'claude_room', 'gpt_room', 'corridor_front', 'stairs_2f'], floorId: '1f', bgmTrackId: 'lounge' },
  stairs_2f: { exits: ['corridor_back', 'corridor_2f'], floorId: '2f', bgmTrackId: 'lounge' },
  corridor_2f: { exits: ['stairs_2f', 'glm_room', 'kimi_room'], floorId: '2f', bgmTrackId: 'lounge' },
  glm_room: { exits: ['corridor_2f'], floorId: '2f', bgmTrackId: 'bedroom' },
  kimi_room: { exits: ['corridor_2f'], floorId: '2f', bgmTrackId: 'bedroom' },
  gemini_room: { exits: ['corridor_back'], floorId: '1f', bgmTrackId: 'bedroom' },
  deepseek_room: { exits: ['corridor_back'], floorId: '1f', bgmTrackId: 'bedroom' },
  gpt_room: { exits: ['corridor_back'], floorId: '1f', bgmTrackId: 'bedroom' },
  claude_room: { exits: ['corridor_back'], floorId: '1f', bgmTrackId: 'bedroom' },
};

export const LEGACY_COSTUME_LIST = ['常服', '睡衣', '裸体'];
export const LEGACY_COSTUME_LABEL_TO_ID = {
  常服: 'normal',
  睡衣: 'sleepwear',
  裸体: 'nude',
};
export const LEGACY_COSTUME_ID_TO_LABEL = {
  normal: '常服',
  sleepwear: '睡衣',
  nude: '裸体',
};

export const BUILTIN_ENCOUNTER_META = {
  ds_rice: { id: 'ds_rice', charId: 'deepseek', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  ds_sofa: { id: 'ds_sofa', charId: 'deepseek', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  ds_balcony: { id: 'ds_balcony', charId: 'deepseek', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  ds_corridor: { id: 'ds_corridor', charId: 'deepseek', roomId: 'corridor_front', costume: '常服', costumeId: 'normal' },
  ds_busy: { id: 'ds_busy', charId: 'deepseek', roomId: 'workshop', costume: '常服', costumeId: 'normal' },
  ds_bedroom: { id: 'ds_bedroom', charId: 'deepseek', roomId: 'deepseek_room', costume: '睡衣', costumeId: 'sleepwear' },
  ds_player_room: { id: 'ds_player_room', charId: 'deepseek', roomId: 'player_room', costume: '常服', costumeId: 'normal' },
  ds_shower: { id: 'ds_shower', charId: 'deepseek', roomId: 'bathroom', costume: '裸体', costumeId: 'nude' },
  gm_cat_corner: { id: 'gm_cat_corner', charId: 'gemini', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  gm_hall_map: { id: 'gm_hall_map', charId: 'gemini', roomId: 'corridor_front', costume: '常服', costumeId: 'normal' },
  gm_star_door: { id: 'gm_star_door', charId: 'gemini', roomId: 'corridor_back', costume: '常服', costumeId: 'normal' },
  gm_gear: { id: 'gm_gear', charId: 'gemini', roomId: 'workshop', costume: '常服', costumeId: 'normal' },
  gm_star_letter: { id: 'gm_star_letter', charId: 'gemini', roomId: 'player_room', costume: '常服', costumeId: 'normal' },
  gm_dropped_pencil: { id: 'gm_dropped_pencil', charId: 'gemini', roomId: 'gemini_room', costume: '常服', costumeId: 'normal' },
  gm_shower: { id: 'gm_shower', charId: 'gemini', roomId: 'bathroom', costume: '裸体', costumeId: 'nude' },
  gm_cushion: { id: 'gm_cushion', charId: 'gemini', roomId: 'gemini_room', costume: '睡衣', costumeId: 'sleepwear' },
  gpt_route: { id: 'gpt_route', charId: 'gpt', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  gpt_cloud: { id: 'gpt_cloud', charId: 'gpt', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  gpt_first_aid: { id: 'gpt_first_aid', charId: 'gpt', roomId: 'corridor_front', costume: '常服', costumeId: 'normal' },
  gpt_lamp: { id: 'gpt_lamp', charId: 'gpt', roomId: 'workshop', costume: '常服', costumeId: 'normal' },
  gpt_invite: { id: 'gpt_invite', charId: 'gpt', roomId: 'corridor_back', costume: '常服', costumeId: 'normal' },
  gpt_blanket: { id: 'gpt_blanket', charId: 'gpt', roomId: 'player_room', costume: '常服', costumeId: 'normal' },
  gpt_sleep: { id: 'gpt_sleep', charId: 'gpt', roomId: 'gpt_room', costume: '睡衣', costumeId: 'sleepwear' },
  gpt_shower: { id: 'gpt_shower', charId: 'gpt', roomId: 'bathroom', costume: '裸体', costumeId: 'nude' },
  cl_read: { id: 'cl_read', charId: 'claude', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  cl_tea: { id: 'cl_tea', charId: 'claude', roomId: 'living_room', costume: '常服', costumeId: 'normal' },
  cl_flower: { id: 'cl_flower', charId: 'claude', roomId: 'corridor_front', costume: '常服', costumeId: 'normal' },
  cl_press: { id: 'cl_press', charId: 'claude', roomId: 'workshop', costume: '常服', costumeId: 'normal' },
  cl_lend: { id: 'cl_lend', charId: 'claude', roomId: 'corridor_back', costume: '常服', costumeId: 'normal' },
  cl_bag: { id: 'cl_bag', charId: 'claude', roomId: 'player_room', costume: '常服', costumeId: 'normal' },
  cl_sleep: { id: 'cl_sleep', charId: 'claude', roomId: 'claude_room', costume: '睡衣', costumeId: 'sleepwear' },
  cl_shower: { id: 'cl_shower', charId: 'claude', roomId: 'bathroom', costume: '裸体', costumeId: 'nude' },
};

export const BUILTIN_DLC_CGS = new Set(['sleep', 'ds_bath_paizuri']);

export function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

export function hasForbiddenProtoKeys(node, depth = 0) {
  if (depth > 16 || !node || typeof node !== 'object') return false;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (hasForbiddenProtoKeys(item, depth + 1)) return true;
    }
    return false;
  }
  const keys = Object.getOwnPropertyNames(node);
  for (const k of keys) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) return true;
    if (hasForbiddenProtoKeys(node[k], depth + 1)) return true;
  }
  return false;
}

export function sanitizeRevisionInput(raw) {
  const s = String(raw || '').trim();
  if (!s || /^auto$/i.test(s) || /^latest$/i.test(s)) return '';
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(s) ? s : null;
}

export function isSafePackId(s) {
  return typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(s) && !FORBIDDEN_PROTO_KEYS.has(s);
}

export function isSafeCharKey(s) {
  return typeof s === 'string' && /^[a-z][a-z0-9_-]{1,31}$/.test(s) && !FORBIDDEN_PROTO_KEYS.has(s);
}

export function isSafeRelativeAssetPath(relPath, kind) {
  if (typeof relPath !== 'string') return false;
  const p = relPath.trim();
  if (!p || p.length > 240) return false;
  if (p.startsWith('/') || p.includes('\\') || /[\x00-\x1f<>]/.test(p)) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(p) || p.includes('://')) return false;
  const segs = p.split('/');
  if (segs.some((seg) => !seg || seg === '.' || seg === '..')) return false;
  if (kind === 'pack') return /^content\/[a-zA-Z0-9._/-]+\.json$/i.test(p);
  if (kind === 'bgm') return /\.(?:mp3|m4a|wav|ogg)$/i.test(p);
  return /\.(?:webp|png|jpe?g)$/i.test(p);
}

export function expectedPackIdForRepo(repoKey) {
  return repoKey === 'dlc' ? 'cloud-teahouse-dlc' : 'cloud-teahouse';
}

export function normalizeSourceUrl(rawUrl, fallback = '', baseHref = '') {
  const raw = String(rawUrl || '').trim();
  if (!raw) return String(fallback || '').trim();
  if (/^(?:local|repo):/i.test(raw)) {
    const clean = raw.replace(/[?#].*$/, '');
    return clean.endsWith('/') ? clean : `${clean}/`;
  }
  try {
    if (/^https?:\/\//i.test(raw)) {
      const u = new URL(raw);
      u.hash = '';
      u.search = '';
      u.hostname = u.hostname.toLowerCase();
      let href = u.toString();
      if (!href.endsWith('/')) href += '/';
      return href;
    }
    const effHref = baseHref || (typeof globalThis !== 'undefined' && typeof globalThis.location?.href === 'string' ? globalThis.location.href : '');
    if (effHref && /^https?:\/\//i.test(effHref)) {
      const u = new URL(raw, effHref);
      u.hash = '';
      u.search = '';
      u.hostname = u.hostname.toLowerCase();
      let href = u.toString();
      if (!href.endsWith('/')) href += '/';
      return href;
    }
  } catch {}
  const cleaned = raw.split(/[?#]/)[0].replace(/\\/g, '/');
  return cleaned.endsWith('/') ? cleaned : `${cleaned}/`;
}

export function validateChannelIndex(raw, repoKey = 'sfw', { engineApi = VALIDATOR_ENGINE_API } = {}) {
  if (!isPlainObject(raw) || hasForbiddenProtoKeys(raw)) {
    return { ok: false, code: 'BAD_CHANNEL', fieldPath: '', error: '频道索引格式无效' };
  }
  if (raw.schemaVersion !== VALIDATOR_SCHEMA_VERSION) {
    return { ok: false, code: 'BAD_SCHEMA', fieldPath: 'schemaVersion', error: `不支持的索引 schemaVersion: ${raw.schemaVersion}` };
  }
  if (raw.packId !== expectedPackIdForRepo(repoKey)) {
    return { ok: false, code: 'BAD_PACK_ID', fieldPath: 'packId', error: `索引 packId 不匹配（期望 ${expectedPackIdForRepo(repoKey)}）` };
  }
  const rev = sanitizeRevisionInput(raw.revision);
  if (!rev) {
    return { ok: false, code: 'BAD_REVISION', fieldPath: 'revision', error: '索引 revision 格式无效' };
  }
  if (!Number.isInteger(raw.minEngineApi) || raw.minEngineApi < 1) {
    return { ok: false, code: 'BAD_MIN_API', fieldPath: 'minEngineApi', error: '索引 minEngineApi 无效' };
  }
  if (!isSafeRelativeAssetPath(raw.packPath, 'pack')) {
    return { ok: false, code: 'BAD_PACK_PATH', fieldPath: 'packPath', error: '索引 packPath 路径不合法' };
  }

  const revisions = [];
  const seenRev = new Set();
  if (Array.isArray(raw.revisions)) {
    for (let i = 0; i < Math.min(raw.revisions.length, 64); i++) {
      const item = raw.revisions[i];
      if (!isPlainObject(item)) continue;
      const rId = sanitizeRevisionInput(item.revision);
      if (!rId || seenRev.has(rId)) continue;
      const rApi = Number.isInteger(item.minEngineApi) && item.minEngineApi >= 1 ? item.minEngineApi : 1;
      const rPath = isSafeRelativeAssetPath(item.packPath, 'pack') ? item.packPath.trim() : `content/packs/${rId}/pack.json`;
      const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 80) : rId;
      seenRev.add(rId);
      revisions.push({ revision: rId, label, minEngineApi: rApi, packPath: rPath });
    }
  }
  if (!seenRev.has(rev)) {
    revisions.unshift({ revision: rev, label: `${rev}（最新）`, minEngineApi: raw.minEngineApi, packPath: raw.packPath.trim() });
  }

  const rootApiTooNew = raw.minEngineApi > engineApi;
  return {
    ok: !rootApiTooNew,
    ...(rootApiTooNew ? {
      code: 'ENGINE_TOO_OLD',
      fieldPath: 'minEngineApi',
      error: `最新版本 ${rev} 需要新版脚本（要求引擎 API ≥ ${raw.minEngineApi}，当前 API ${engineApi}）`,
    } : {}),
    revisions,
    channel: {
      schemaVersion: VALIDATOR_SCHEMA_VERSION,
      packId: raw.packId,
      revision: rev,
      minEngineApi: raw.minEngineApi,
      packPath: raw.packPath.trim(),
      revisions,
    },
  };
}

export function selectCompatibleRevision(channel, engineApi = VALIDATOR_ENGINE_API, requestedRevision = '') {
  if (!channel || !Array.isArray(channel.revisions)) {
    return { ok: false, code: 'BAD_CHANNEL', error: '频道缺少 revisions 列表' };
  }
  if (requestedRevision) {
    const hit = channel.revisions.find((r) => r.revision === requestedRevision);
    if (hit) {
      if (hit.minEngineApi > engineApi) {
        return {
          ok: false,
          code: 'ENGINE_TOO_OLD',
          error: `版本 ${requestedRevision} 需要新版脚本（要求引擎 API ≥ ${hit.minEngineApi}，当前 API ${engineApi}）`,
        };
      }
      return { ok: true, revision: hit.revision, packPath: hit.packPath, minEngineApi: hit.minEngineApi, fallbackFromFuture: false };
    }
    return { ok: true, revision: requestedRevision, packPath: `content/packs/${requestedRevision}/pack.json`, minEngineApi: 1, fallbackFromFuture: false };
  }

  if (channel.minEngineApi <= engineApi) {
    return { ok: true, revision: channel.revision, packPath: channel.packPath, minEngineApi: channel.minEngineApi, fallbackFromFuture: false };
  }
  const compat = channel.revisions.find((r) => Number(r.minEngineApi || 1) <= engineApi);
  if (compat) {
    return { ok: true, revision: compat.revision, packPath: compat.packPath, minEngineApi: compat.minEngineApi, fallbackFromFuture: true };
  }
  return {
    ok: false,
    code: 'ENGINE_TOO_OLD',
    error: `最新版本 ${channel.revision} 需要新版脚本（要求引擎 API ≥ ${channel.minEngineApi}，当前 API ${engineApi}）`,
  };
}

export function validateContentPack(raw, {
  repoKey = 'sfw',
  expectedRevision = '',
  rawByteLength = 0,
  engineApi = VALIDATOR_ENGINE_API,
  existingChars = null,
  existingRooms = null,
  existingEncounters = null,
  existingCgs = null,
  existingCostumes = null,
  existingBgmTracks = null,
  existingFloors = null,
} = {}) {
  const fail = (code, error, fieldPath = '') => ({ ok: false, code, fieldPath, error });

  if (rawByteLength > PACK_LIMITS.maxJsonBytes) {
    return fail('PACK_TOO_LARGE', `内容包体积超限（>${PACK_LIMITS.maxJsonBytes} 字节）`, '');
  }
  if (!isPlainObject(raw) || hasForbiddenProtoKeys(raw)) {
    return fail('BAD_PACK', '内容包根对象无效或包含禁止键名', '');
  }
  if (raw.schemaVersion !== VALIDATOR_SCHEMA_VERSION) {
    return fail('BAD_SCHEMA', `不支持的包 schemaVersion: ${raw.schemaVersion}`, 'schemaVersion');
  }
  if (raw.packId !== expectedPackIdForRepo(repoKey)) {
    return fail('BAD_PACK_ID', `包 packId 不匹配（期望 ${expectedPackIdForRepo(repoKey)}）`, 'packId');
  }
  const rev = sanitizeRevisionInput(raw.revision);
  if (!rev) return fail('BAD_REVISION', '包 revision 格式无效', 'revision');
  if (expectedRevision && rev !== expectedRevision) {
    return fail('REVISION_MISMATCH', `包内 revision(${rev}) 与目标版本(${expectedRevision})不一致`, 'revision');
  }
  if (!Number.isInteger(raw.minEngineApi) || raw.minEngineApi < 1) {
    return fail('BAD_MIN_API', '包 minEngineApi 无效', 'minEngineApi');
  }
  if (raw.minEngineApi > engineApi) {
    return fail('ENGINE_TOO_OLD', `版本 ${rev} 需要新版脚本（要求引擎 API ≥ ${raw.minEngineApi}，当前 API ${engineApi}）`, 'minEngineApi');
  }

  const isSfw = repoKey !== 'dlc';

  // 1. assets[]
  const rawAssets = raw.assets === undefined ? [] : raw.assets;
  if (!Array.isArray(rawAssets) || rawAssets.length > PACK_LIMITS.maxAssets) {
    return fail('BAD_ASSETS', 'assets 必须为数组且不超过数量上限', 'assets');
  }
  const assetMap = new Map();
  const assets = [];
  const usedBgmSlots = new Set();
  for (let i = 0; i < rawAssets.length; i++) {
    const a = rawAssets[i];
    const fp = `assets[${i}]`;
    if (!isPlainObject(a) || !isSafePackId(a.id) || assetMap.has(a.id)) {
      return fail('BAD_ASSET_ID', `素材 ID 无效或重复：${String(a?.id || '')}`, `${fp}.id`);
    }
    if (!VALID_ASSET_KINDS.has(a.kind)) {
      return fail('BAD_ASSET_KIND', `不支持的素材类型：${String(a.kind || '')}`, `${fp}.kind`);
    }
    if (!isSafeRelativeAssetPath(a.path, a.kind)) {
      return fail('BAD_ASSET_PATH', `素材路径不合法：${String(a.path || '')}`, `${fp}.path`);
    }
    if (a.mobilePath !== undefined && (a.kind !== 'background' || !isSafeRelativeAssetPath(a.mobilePath, 'background'))) {
      return fail('BAD_MOBILE_PATH', `移动版背景路径不合法：${String(a.mobilePath || '')}`, `${fp}.mobilePath`);
    }
    let cleanBgmSlot = '';
    if (a.bgmSlot !== undefined) {
      if (a.kind !== 'bgm' || typeof a.bgmSlot !== 'string' || !BUILTIN_BGM_SLOTS[a.bgmSlot]) {
        return fail('BAD_BGM_SLOT', `素材(${a.id}) bgmSlot 无效：${String(a.bgmSlot)}`, `${fp}.bgmSlot`);
      }
      if (usedBgmSlots.has(a.bgmSlot)) {
        return fail('DUPLICATE_BGM_SLOT', `同一内容包内不允许重复绑定 bgmSlot：${a.bgmSlot}`, `${fp}.bgmSlot`);
      }
      usedBgmSlots.add(a.bgmSlot);
      cleanBgmSlot = a.bgmSlot;
    }
    const cleanAsset = {
      id: a.id,
      kind: a.kind,
      repo: repoKey,
      path: a.path.trim(),
      ...(a.mobilePath ? { mobilePath: a.mobilePath.trim() } : {}),
      ...(Number.isFinite(a.size) && a.size > 0 ? { size: Math.round(a.size) } : {}),
      ...(Number.isFinite(a.mobileSize) && a.mobileSize > 0 ? { mobileSize: Math.round(a.mobileSize) } : {}),
      ...(Number.isFinite(a.w) && a.w > 0 ? { w: Math.round(a.w) } : {}),
      ...(Number.isFinite(a.h) && a.h > 0 ? { h: Math.round(a.h) } : {}),
      ...(Number.isFinite(a.mobileW) && a.mobileW > 0 ? { mobileW: Math.round(a.mobileW) } : {}),
      ...(Number.isFinite(a.mobileH) && a.mobileH > 0 ? { mobileH: Math.round(a.mobileH) } : {}),
      ...(cleanBgmSlot ? { bgmSlot: cleanBgmSlot } : {}),
    };
    assetMap.set(cleanAsset.id, cleanAsset);
    assets.push(cleanAsset);
  }

  // 2. bgmTracks[] (API 2)
  const rawTracks = raw.bgmTracks === undefined ? [] : raw.bgmTracks;
  if (!Array.isArray(rawTracks) || rawTracks.length > PACK_LIMITS.maxBgmTracks) {
    return fail('BAD_BGM_TRACKS', 'bgmTracks 必须为数组且不超过数量上限', 'bgmTracks');
  }
  const allTrackIds = new Set(Object.keys(existingBgmTracks || BUILTIN_BGM_SLOTS));
  const seenTrack = new Set();
  const bgmTracks = [];
  for (let i = 0; i < rawTracks.length; i++) {
    const tr = rawTracks[i];
    const fp = `bgmTracks[${i}]`;
    if (!isPlainObject(tr) || !isSafePackId(tr.id) || seenTrack.has(tr.id)) {
      return fail('BAD_BGM_TRACK_ID', `曲目 ID 无效或重复：${String(tr?.id || '')}`, `${fp}.id`);
    }
    if (typeof tr.title !== 'string' || !tr.title.trim() || tr.title.trim().length > 64) {
      return fail('BAD_BGM_TRACK_TITLE', `曲目(${tr.id}) 名称无效`, `${fp}.title`);
    }
    const bgmAsset = assetMap.get(tr.assetId);
    if (!bgmAsset || bgmAsset.kind !== 'bgm') {
      return fail('BAD_BGM_TRACK_ASSET', `曲目(${tr.id}) 引用的 assetId 不存在或非 bgm`, `${fp}.assetId`);
    }
    seenTrack.add(tr.id);
    allTrackIds.add(tr.id);
    bgmTracks.push({
      id: tr.id,
      title: tr.title.trim(),
      assetId: tr.assetId,
      repo: repoKey,
    });
  }

  // 3. floors[] (API 2)
  const rawFloors = raw.floors === undefined ? [] : raw.floors;
  if (!Array.isArray(rawFloors) || rawFloors.length > PACK_LIMITS.maxFloors) {
    return fail('BAD_FLOORS', 'floors 必须为数组且不超过数量上限', 'floors');
  }
  const allFloorIds = new Set(
    existingFloors
      ? (Array.isArray(existingFloors) ? existingFloors.map((f) => f.id) : Object.keys(existingFloors))
      : BUILTIN_FLOORS.map((f) => f.id),
  );
  allFloorIds.add(DEFAULT_FLOOR_ID);
  const seenFloor = new Set();
  const floors = [];
  for (let i = 0; i < rawFloors.length; i++) {
    const fl = rawFloors[i];
    const fp = `floors[${i}]`;
    if (!isPlainObject(fl) || !isSafePackId(fl.id) || seenFloor.has(fl.id)) {
      return fail('BAD_FLOOR_ID', `楼层 ID 无效或重复：${String(fl?.id || '')}`, `${fp}.id`);
    }
    if (typeof fl.label !== 'string' || !fl.label.trim() || fl.label.trim().length > 40) {
      return fail('BAD_FLOOR_LABEL', `楼层(${fl.id}) 名称无效`, `${fp}.label`);
    }
    const order = fl.order === undefined ? (floors.length + 1) : Number(fl.order);
    if (!Number.isFinite(order) || order < -99 || order > 999) {
      return fail('BAD_FLOOR_ORDER', `楼层(${fl.id}) order 排序值无效`, `${fp}.order`);
    }
    seenFloor.add(fl.id);
    allFloorIds.add(fl.id);
    floors.push({ id: fl.id, label: fl.label.trim(), order: Math.round(order) });
  }

  // 4. cgs[]
  const rawCgs = raw.cgs === undefined ? [] : raw.cgs;
  if (!Array.isArray(rawCgs) || rawCgs.length > PACK_LIMITS.maxCgs) {
    return fail('BAD_CGS', 'cgs 必须为数组且不超过数量上限', 'cgs');
  }
  const cgIds = new Set(
    existingCgs
      ? Object.keys(existingCgs)
      : [...BUILTIN_DLC_CGS],
  );
  const sfwAllowedCgIds = new Set(
    existingCgs
      ? Object.entries(existingCgs).filter(([, v]) => v && v.repo !== 'dlc').map(([k]) => k)
      : [],
  );
  const seenCg = new Set();
  const cgs = [];
  for (let i = 0; i < rawCgs.length; i++) {
    const c = rawCgs[i];
    const fp = `cgs[${i}]`;
    if (!isPlainObject(c) || !isSafePackId(c.id) || seenCg.has(c.id)) {
      return fail('BAD_CG_ID', `CG ID 无效或重复：${String(c?.id || '')}`, `${fp}.id`);
    }
    const asset = assetMap.get(c.assetId);
    if (!asset || asset.kind !== 'cg') {
      return fail('BAD_CG_ASSET', `CG(${c.id}) 引用的 assetId 不存在或类型非 cg`, `${fp}.assetId`);
    }
    if (typeof c.title !== 'string' || !c.title.trim() || c.title.trim().length > PACK_LIMITS.maxShortLen) {
      return fail('BAD_CG_TITLE', `CG(${c.id}) 标题无效`, `${fp}.title`);
    }
    seenCg.add(c.id);
    cgIds.add(c.id);
    if (isSfw) sfwAllowedCgIds.add(c.id);
    cgs.push({ id: c.id, assetId: c.assetId, title: c.title.trim(), repo: repoKey });
  }

  // 5. rooms[]
  const rawRooms = raw.rooms === undefined ? [] : raw.rooms;
  if (!Array.isArray(rawRooms) || rawRooms.length > PACK_LIMITS.maxRooms) {
    return fail('BAD_ROOMS', 'rooms 必须为数组且不超过数量上限', 'rooms');
  }
  const baseRoomIds = new Set(Object.keys(existingRooms || BUILTIN_ROOM_GRAPH));
  const allRoomIds = new Set(baseRoomIds);
  const seenRoom = new Set();
  for (let i = 0; i < rawRooms.length; i++) {
    const r = rawRooms[i];
    if (!isPlainObject(r) || !isSafeCharKey(r.id) || seenRoom.has(r.id)) {
      return fail('BAD_ROOM_ID', `房间 ID 无效或重复：${String(r?.id || '')}`, `rooms[${i}].id`);
    }
    seenRoom.add(r.id);
    allRoomIds.add(r.id);
  }

  const graphEdges = new Map();
  for (const rid of baseRoomIds) {
    const baseRoom = (existingRooms || BUILTIN_ROOM_GRAPH)[rid];
    const list = Array.isArray(baseRoom?.exits)
      ? baseRoom.exits.map((ex) => (typeof ex === 'string' ? ex : ex?.to)).filter(Boolean)
      : [];
    graphEdges.set(rid, new Set(list));
  }
  const rooms = [];
  for (let i = 0; i < rawRooms.length; i++) {
    const r = rawRooms[i];
    const fp = `rooms[${i}]`;
    const isNew = !baseRoomIds.has(r.id);
    if (r.bgAssetId !== undefined) {
      const bgA = assetMap.get(r.bgAssetId);
      if (!bgA || bgA.kind !== 'background') {
        return fail('BAD_ROOM_BG', `房间(${r.id}) 引用的 bgAssetId 不存在或非 background`, `${fp}.bgAssetId`);
      }
    } else if (isNew) {
      return fail('BAD_ROOM_BG', `新房间(${r.id}) 缺少 bgAssetId`, `${fp}.bgAssetId`);
    }
    if (isNew && (typeof r.name !== 'string' || !r.name.trim() || r.name.trim().length > 40)) {
      return fail('BAD_ROOM_NAME', `新房间(${r.id}) 名称无效`, `${fp}.name`);
    }
    let resolvedBgmTrackId = '';
    if (r.bgmSlot !== undefined && r.bgmTrackId !== undefined && r.bgmSlot !== r.bgmTrackId) {
      return fail('CONFLICTING_ROOM_BGM', `房间(${r.id}) bgmSlot(${r.bgmSlot}) 与 bgmTrackId(${r.bgmTrackId}) 冲突`, fp);
    }
    if (r.bgmTrackId !== undefined) {
      if (typeof r.bgmTrackId !== 'string' || !allTrackIds.has(r.bgmTrackId)) {
        return fail('BAD_ROOM_BGM_TRACK', `房间(${r.id}) bgmTrackId 不存在：${String(r.bgmTrackId)}`, `${fp}.bgmTrackId`);
      }
      resolvedBgmTrackId = r.bgmTrackId;
    } else if (r.bgmSlot !== undefined) {
      if (typeof r.bgmSlot !== 'string' || !BUILTIN_BGM_SLOTS[r.bgmSlot]) {
        return fail('BAD_ROOM_BGM', `房间(${r.id}) bgmSlot 无效：${String(r.bgmSlot)}`, `${fp}.bgmSlot`);
      }
      resolvedBgmTrackId = r.bgmSlot;
    }

    let floorId = '';
    if (r.floorId !== undefined) {
      if (typeof r.floorId !== 'string' || !allFloorIds.has(r.floorId)) {
        return fail('BAD_ROOM_FLOOR', `房间(${r.id}) floorId 不存在：${String(r.floorId)}`, `${fp}.floorId`);
      }
      floorId = r.floorId;
    } else if (isNew) {
      floorId = DEFAULT_FLOOR_ID;
    }

    let layoutRevision = undefined;
    if (r.layoutRevision !== undefined) {
      if (!Number.isInteger(r.layoutRevision) || r.layoutRevision < 1) {
        return fail('BAD_LAYOUT_REVISION', `房间(${r.id}) layoutRevision 须为正整数`, `${fp}.layoutRevision`);
      }
      layoutRevision = r.layoutRevision;
    }

    let mapOrder = undefined;
    if (r.mapOrder !== undefined) {
      const mo = Number(r.mapOrder);
      if (!Number.isFinite(mo) || mo < -999 || mo > 9999) {
        return fail('BAD_ROOM_ORDER', `房间(${r.id}) mapOrder 无效`, `${fp}.mapOrder`);
      }
      mapOrder = mo;
    }

    const cleanAliases = [];
    if (r.locationAliases !== undefined) {
      if (!Array.isArray(r.locationAliases) || r.locationAliases.length > 24) {
        return fail('BAD_LOCATION_ALIASES', `房间(${r.id}) locationAliases 无效`, `${fp}.locationAliases`);
      }
      for (let ai = 0; ai < r.locationAliases.length; ai++) {
        const al = r.locationAliases[ai];
        if (typeof al !== 'string' || !al.trim() || al.trim().length > 40) {
          return fail('BAD_LOCATION_ALIAS', `房间(${r.id}) 地点别名无效`, `${fp}.locationAliases[${ai}]`);
        }
        cleanAliases.push(al.trim());
      }
    }

    const cleanExits = [];
    const seenExitIds = new Set();
    if (!graphEdges.has(r.id)) graphEdges.set(r.id, new Set());
    if (r.exits !== undefined) {
      if (!Array.isArray(r.exits) || r.exits.length > 16) {
        return fail('BAD_ROOM_EXITS', `房间(${r.id}) exits 无效`, `${fp}.exits`);
      }
      for (let ei = 0; ei < r.exits.length; ei++) {
        const ex = r.exits[ei];
        const efp = `${fp}.exits[${ei}]`;
        if (!isPlainObject(ex) || !allRoomIds.has(ex.to) || ex.to === r.id) {
          return fail('BAD_ROOM_EXIT_TARGET', `房间(${r.id}) 出口目标房间无效：${String(ex?.to || '')}`, `${efp}.to`);
        }
        if (ex.exitId !== undefined) {
          if (!isSafePackId(ex.exitId) || seenExitIds.has(ex.exitId)) {
            return fail('BAD_EXIT_ID', `房间(${r.id}) 出口 exitId 无效或重复：${String(ex.exitId)}`, `${efp}.exitId`);
          }
          seenExitIds.add(ex.exitId);
        }
        if (!VALID_EXIT_DIRS.has(ex.dir)) return fail('BAD_ROOM_EXIT_DIR', `房间(${r.id}) 出口方向无效`, `${efp}.dir`);
        if (typeof ex.label !== 'string' || !ex.label.trim() || ex.label.trim().length > 40) return fail('BAD_ROOM_EXIT_LABEL', `房间(${r.id}) 出口名称无效`, `${efp}.label`);
        if (!Number.isFinite(ex.x) || !Number.isFinite(ex.y) || ex.x < 0 || ex.x > 100 || ex.y < 0 || ex.y > 100) {
          return fail('BAD_ROOM_EXIT_POS', `房间(${r.id}) 出口坐标越界`, efp);
        }
        graphEdges.get(r.id).add(ex.to);
        cleanExits.push({
          ...(ex.exitId ? { exitId: ex.exitId } : {}),
          to: ex.to,
          label: ex.label.trim(),
          dir: ex.dir,
          x: Number(ex.x),
          y: Number(ex.y),
          ...(ex.basis === 'bg' || ex.basis === 'viewport' ? { basis: ex.basis } : {}),
          ...(typeof ex.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(ex.accent) ? { accent: ex.accent } : {}),
        });
      }
    }

    const cleanReturnExits = [];
    if (r.returnExits !== undefined) {
      if (!Array.isArray(r.returnExits) || r.returnExits.length > 8) {
        return fail('BAD_RETURN_EXITS', `房间(${r.id}) returnExits 无效`, `${fp}.returnExits`);
      }
      for (let ri = 0; ri < r.returnExits.length; ri++) {
        const rex = r.returnExits[ri];
        const rfp = `${fp}.returnExits[${ri}]`;
        if (!isPlainObject(rex) || !allRoomIds.has(rex.fromRoomId) || rex.fromRoomId === r.id) {
          return fail('BAD_RETURN_EXIT_FROM', `房间(${r.id}) returnExits.fromRoomId 无效`, `${rfp}.fromRoomId`);
        }
        if (rex.exitId !== undefined && !isSafePackId(rex.exitId)) {
          return fail('BAD_EXIT_ID', `房间(${r.id}) returnExits.exitId 无效`, `${rfp}.exitId`);
        }
        if (!VALID_EXIT_DIRS.has(rex.dir)) return fail('BAD_RETURN_EXIT_DIR', `房间(${r.id}) returnExits.dir 无效`, `${rfp}.dir`);
        if (typeof rex.label !== 'string' || !rex.label.trim() || rex.label.trim().length > 40) return fail('BAD_RETURN_EXIT_LABEL', `房间(${r.id}) returnExits.label 无效`, `${rfp}.label`);
        if (!Number.isFinite(rex.x) || !Number.isFinite(rex.y) || rex.x < 0 || rex.x > 100 || rex.y < 0 || rex.y > 100) {
          return fail('BAD_RETURN_EXIT_POS', `房间(${r.id}) returnExits 坐标越界`, rfp);
        }
        if (!graphEdges.has(rex.fromRoomId)) graphEdges.set(rex.fromRoomId, new Set());
        graphEdges.get(rex.fromRoomId).add(r.id);
        cleanReturnExits.push({
          ...(rex.exitId ? { exitId: rex.exitId } : {}),
          fromRoomId: rex.fromRoomId,
          label: rex.label.trim(),
          dir: rex.dir,
          x: Number(rex.x),
          y: Number(rex.y),
          ...(rex.basis === 'bg' || rex.basis === 'viewport' ? { basis: rex.basis } : {}),
          ...(typeof rex.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(rex.accent) ? { accent: rex.accent } : {}),
        });
      }
    }

    const cleanSpots = [];
    if (r.spots !== undefined) {
      if (!Array.isArray(r.spots) || r.spots.length > 16) return fail('BAD_ROOM_SPOTS', `房间(${r.id}) spots 无效`, `${fp}.spots`);
      for (let si = 0; si < r.spots.length; si++) {
        const sp = r.spots[si];
        const sfp = `${fp}.spots[${si}]`;
        if (!isPlainObject(sp) || !isSafePackId(sp.id) || typeof sp.label !== 'string' || !sp.label.trim()) {
          return fail('BAD_ROOM_SPOT', `房间(${r.id}) 站位配置无效`, sfp);
        }
        if (!Number.isFinite(sp.x) || !Number.isFinite(sp.y) || sp.x < 0 || sp.x > 100 || sp.y < 0 || sp.y > 100) {
          return fail('BAD_ROOM_SPOT_POS', `房间(${r.id}) 站位坐标越界`, sfp);
        }
        cleanSpots.push({
          id: sp.id,
          x: Number(sp.x),
          y: Number(sp.y),
          label: sp.label.trim().slice(0, 40),
          ...(typeof sp.preferChar === 'string' && isSafeCharKey(sp.preferChar) ? { preferChar: sp.preferChar } : {}),
        });
      }
    }
    if (isNew && !cleanExits.length) {
      return fail('DISCONNECTED_ROOM', `新房间(${r.id}) 缺少返回出口 exits`, `${fp}.exits`);
    }
    if (isNew && !cleanSpots.length) {
      cleanSpots.push({ id: `${r.id}_1`, x: 50, y: 76, label: r.name.trim() });
    }
    rooms.push({
      id: r.id,
      ...(typeof r.name === 'string' && r.name.trim() ? { name: r.name.trim().slice(0, 40) } : {}),
      ...(typeof r.subtitle === 'string' ? { subtitle: r.subtitle.trim().slice(0, 80) } : {}),
      ...(typeof r.desc === 'string' ? { desc: r.desc.trim().slice(0, 200) } : {}),
      ...(r.bgAssetId ? { bgAssetId: r.bgAssetId } : {}),
      ...(resolvedBgmTrackId ? { bgmTrackId: resolvedBgmTrackId } : {}),
      ...(floorId ? { floorId } : {}),
      ...(mapOrder !== undefined ? { mapOrder } : {}),
      ...(layoutRevision !== undefined ? { layoutRevision } : {}),
      ...(cleanAliases.length ? { locationAliases: cleanAliases } : {}),
      ...(cleanExits.length ? { exits: cleanExits } : {}),
      ...(cleanReturnExits.length ? { returnExits: cleanReturnExits } : {}),
      ...(cleanSpots.length ? { spots: cleanSpots } : {}),
    });
  }

  // BFS 真实连通性校验：从玄关入口房间（living_room）必须可达每个新增房间
  const reachableRooms = new Set();
  const bfsQueue = baseRoomIds.has('living_room') ? ['living_room'] : [...baseRoomIds].slice(0, 1);
  while (bfsQueue.length) {
    const cur = bfsQueue.shift();
    if (reachableRooms.has(cur)) continue;
    reachableRooms.add(cur);
    for (const nextId of graphEdges.get(cur) || []) {
      if (!reachableRooms.has(nextId)) bfsQueue.push(nextId);
    }
  }
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (!baseRoomIds.has(r.id) && !reachableRooms.has(r.id)) {
      return fail('UNREACHABLE_ROOM', `新房间(${r.id}) 从一楼客厅出发不可达`, `rooms[${i}]`);
    }
  }

  // 6. characters[]
  const rawChars = raw.characters === undefined ? [] : raw.characters;
  if (!Array.isArray(rawChars) || rawChars.length > PACK_LIMITS.maxCharacters) {
    return fail('BAD_CHARS', 'characters 必须为数组且不超过数量上限', 'characters');
  }
  const baseCharIds = new Set(Object.keys(existingChars || Object.fromEntries([...VALIDATOR_BUILTIN_CHAR_IDS].map((id) => [id, { id }]))));
  const allCharIds = new Set(baseCharIds);
  const seenChar = new Set();
  const characters = [];
  for (let i = 0; i < rawChars.length; i++) {
    const ch = rawChars[i];
    const fp = `characters[${i}]`;
    if (!isPlainObject(ch) || !isSafeCharKey(ch.id) || seenChar.has(ch.id)) {
      return fail('BAD_CHAR_ID', `角色 ID 无效或重复：${String(ch?.id || '')}`, `${fp}.id`);
    }
    const isNew = !baseCharIds.has(ch.id);
    if (isNew && (typeof ch.name !== 'string' || !ch.name.trim() || ch.name.trim().length > 32)) {
      return fail('BAD_CHAR_NAME', `新角色(${ch.id}) 中文名无效`, `${fp}.name`);
    }
    if (ch.homeRoomId !== undefined && ch.homeRoomId !== '' && !allRoomIds.has(ch.homeRoomId)) {
      return fail('BAD_CHAR_HOME', `角色(${ch.id}) homeRoomId(${ch.homeRoomId}) 不存在`, `${fp}.homeRoomId`);
    }
    if (ch.calmPortraitAssetId !== undefined) {
      const pa = assetMap.get(ch.calmPortraitAssetId);
      if (!pa || pa.kind !== 'portrait') {
        return fail('BAD_CHAR_PORTRAIT', `角色(${ch.id}) calmPortraitAssetId 无效`, `${fp}.calmPortraitAssetId`);
      }
    }
    if (ch.chibiAssetId !== undefined) {
      const ca = assetMap.get(ch.chibiAssetId);
      if (!ca || (ca.kind !== 'sprite' && ca.kind !== 'portrait')) {
        return fail('BAD_CHAR_CHIBI', `角色(${ch.id}) chibiAssetId 无效`, `${fp}.chibiAssetId`);
      }
    }
    if (ch.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(ch.color))) {
      return fail('BAD_CHAR_COLOR', `角色(${ch.id}) 主题色须为 #RRGGBB`, `${fp}.color`);
    }
    seenChar.add(ch.id);
    allCharIds.add(ch.id);
    const aliases = Array.isArray(ch.alias)
      ? ch.alias.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 32)).slice(0, 16)
      : [];
    characters.push({
      id: ch.id,
      ...(typeof ch.name === 'string' && ch.name.trim() ? { name: ch.name.trim().slice(0, 32) } : {}),
      ...(typeof ch.realName === 'string' && ch.realName.trim() ? { realName: ch.realName.trim().slice(0, 40) } : {}),
      ...(aliases.length ? { alias: aliases } : {}),
      ...(ch.color ? { color: ch.color.toLowerCase() } : {}),
      ...(ch.homeRoomId !== undefined ? { homeRoomId: ch.homeRoomId } : {}),
      ...(typeof ch.persona === 'string' && ch.persona.trim() ? { persona: ch.persona.trim().slice(0, 240) } : {}),
      ...(typeof ch.greeting === 'string' && ch.greeting.trim() ? { greeting: ch.greeting.trim().slice(0, 200) } : {}),
      ...(typeof ch.signatureMood === 'string' && ch.signatureMood.trim() ? { signatureMood: ch.signatureMood.trim().slice(0, 20) } : {}),
      ...(ch.calmPortraitAssetId ? { calmPortraitAssetId: ch.calmPortraitAssetId } : {}),
      ...(ch.chibiAssetId ? { chibiAssetId: ch.chibiAssetId } : {}),
      ...(Number.isFinite(ch.weight) && ch.weight > 0 && ch.weight <= 10 ? { weight: Number(ch.weight) } : {}),
    });
  }

  // 7. costumes[] (API 2)：角色衣装索引与别名映射
  const rawCostumes = raw.costumes === undefined ? [] : raw.costumes;
  if (!Array.isArray(rawCostumes) || rawCostumes.length > PACK_LIMITS.maxCostumes) {
    return fail('BAD_COSTUMES', 'costumes 必须为数组且不超过数量上限', 'costumes');
  }
  const costumeByChar = new Map();
  const ensureCharCostumeMap = (cid) => {
    if (!costumeByChar.has(cid)) {
      const m = new Map();
      m.set('normal', { id: 'normal', charId: cid, label: '常服', aliases: ['常服'], repo: 'builtin' });
      m.set('sleepwear', { id: 'sleepwear', charId: cid, label: '睡衣', aliases: ['睡衣'], repo: 'builtin' });
      m.set('nude', { id: 'nude', charId: cid, label: '裸体', aliases: ['裸体'], repo: 'dlc' });
      costumeByChar.set(cid, m);
    }
    return costumeByChar.get(cid);
  };
  for (const cid of allCharIds) ensureCharCostumeMap(cid);
  if (existingCostumes && typeof existingCostumes === 'object') {
    for (const [cid, cmap] of Object.entries(existingCostumes)) {
      if (!cmap || typeof cmap !== 'object') continue;
      const target = ensureCharCostumeMap(cid);
      for (const [cId, meta] of Object.entries(cmap)) {
        if (meta && typeof meta === 'object') target.set(cId, meta);
      }
    }
  }
  const seenCostumeKeys = new Set();
  const costumes = [];
  for (let i = 0; i < rawCostumes.length; i++) {
    const c = rawCostumes[i];
    const fp = `costumes[${i}]`;
    if (!isPlainObject(c) || !isSafePackId(c.id)) {
      return fail('BAD_COSTUME_ID', `衣装 ID 无效：${String(c?.id || '')}`, `${fp}.id`);
    }
    if (!allCharIds.has(c.charId)) {
      return fail('BAD_COSTUME_CHAR', `衣装(${c.id}) 角色不存在：${String(c.charId || '')}`, `${fp}.charId`);
    }
    const ck = `${c.charId}:${c.id}`;
    if (seenCostumeKeys.has(ck)) {
      return fail('DUPLICATE_COSTUME_ID', `同一角色(${c.charId})的衣装 ID 重复：${c.id}`, `${fp}.id`);
    }
    if (typeof c.label !== 'string' || !c.label.trim() || c.label.trim().length > 32) {
      return fail('BAD_COSTUME_LABEL', `衣装(${c.id}) 显示名称无效`, `${fp}.label`);
    }
    const aliases = Array.isArray(c.aliases)
      ? c.aliases.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 32)).slice(0, 12)
      : [];
    let allowedRoomIds = undefined;
    if (c.allowedRoomIds !== undefined) {
      if (!Array.isArray(c.allowedRoomIds) || c.allowedRoomIds.length > 32) {
        return fail('BAD_COSTUME_ROOMS', `衣装(${c.id}) allowedRoomIds 无效`, `${fp}.allowedRoomIds`);
      }
      allowedRoomIds = [];
      for (let ri = 0; ri < c.allowedRoomIds.length; ri++) {
        const rid = c.allowedRoomIds[ri];
        if (typeof rid !== 'string' || !allRoomIds.has(rid)) {
          return fail('BAD_COSTUME_ROOMS', `衣装(${c.id}) allowedRoomIds 引用未知房间：${String(rid)}`, `${fp}.allowedRoomIds[${ri}]`);
        }
        allowedRoomIds.push(rid);
      }
    }
    seenCostumeKeys.add(ck);
    const cleanCostume = {
      id: c.id,
      charId: c.charId,
      label: c.label.trim(),
      aliases,
      ...(allowedRoomIds ? { allowedRoomIds } : {}),
      repo: repoKey,
    };
    ensureCharCostumeMap(c.charId).set(c.id, cleanCostume);
    costumes.push(cleanCostume);
  }

  const resolveCostumeRef = (charId, rawId, rawLegacyLabel) => {
    const map = ensureCharCostumeMap(charId);
    const byToken = (tok) => {
      if (typeof tok !== 'string' || !tok.trim()) return null;
      const t = tok.trim();
      if (map.has(t)) return map.get(t);
      const legacyId = LEGACY_COSTUME_LABEL_TO_ID[t];
      if (legacyId && map.has(legacyId)) return map.get(legacyId);
      for (const meta of map.values()) {
        if (meta.label === t || (Array.isArray(meta.aliases) && meta.aliases.includes(t))) return meta;
      }
      return null;
    };
    const r1 = rawId !== undefined && rawId !== '' ? byToken(rawId) : null;
    const r2 = rawLegacyLabel !== undefined && rawLegacyLabel !== '' ? byToken(rawLegacyLabel) : null;
    if (rawId !== undefined && rawId !== '' && !r1) return { ok: false, reason: 'missing_id', token: rawId };
    if (rawLegacyLabel !== undefined && rawLegacyLabel !== '' && !r2) return { ok: false, reason: 'missing_legacy', token: rawLegacyLabel };
    if (r1 && r2 && r1.id !== r2.id) return { ok: false, reason: 'conflict', idA: r1.id, idB: r2.id };
    const hit = r1 || r2;
    return hit ? { ok: true, costumeId: hit.id, costumeLabel: hit.label, meta: hit } : { ok: true, costumeId: '', costumeLabel: '', meta: null };
  };

  // 8. encounters[]
  const rawEncounters = raw.encounters === undefined ? [] : raw.encounters;
  if (!Array.isArray(rawEncounters) || rawEncounters.length > PACK_LIMITS.maxEncounters) {
    return fail('BAD_ENCOUNTERS', 'encounters 必须为数组且不超过数量上限', 'encounters');
  }
  const existingEncMap = existingEncounters || BUILTIN_ENCOUNTER_META;
  const mergedEncMeta = new Map(
    Object.values(existingEncMap).map((e) => {
      const cLabel = e.costume || LEGACY_COSTUME_ID_TO_LABEL[e.costumeId] || '常服';
      const cId = e.costumeId || LEGACY_COSTUME_LABEL_TO_ID[cLabel] || cLabel;
      return [e.id, { charId: e.charId, roomId: e.defaultPose?.roomId || e.roomId || '', costume: cLabel, costumeId: cId }];
    }),
  );
  const seenEnc = new Set();
  const encounters = [];
  for (let i = 0; i < rawEncounters.length; i++) {
    const e = rawEncounters[i];
    const fp = `encounters[${i}]`;
    if (!isPlainObject(e) || !isSafePackId(e.id) || seenEnc.has(e.id)) {
      return fail('BAD_ENCOUNTER_ID', `刷点 ID 无效或重复：${String(e?.id || '')}`, `${fp}.id`);
    }
    const prevEnc = existingEncMap[e.id] || null;
    const charId = e.charId || prevEnc?.charId || '';
    const roomId = e.roomId || prevEnc?.defaultPose?.roomId || prevEnc?.roomId || '';
    if (!allCharIds.has(charId)) return fail('BAD_ENCOUNTER_CHAR', `刷点(${e.id}) 角色不存在：${String(charId)}`, `${fp}.charId`);
    if (!allRoomIds.has(roomId)) return fail('BAD_ENCOUNTER_ROOM', `刷点(${e.id}) 房间不存在：${String(roomId)}`, `${fp}.roomId`);

    const cRes = (e.costumeId !== undefined || e.costume !== undefined)
      ? resolveCostumeRef(charId, e.costumeId, e.costume)
      : resolveCostumeRef(charId, prevEnc?.costumeId || 'normal', prevEnc?.costume || '常服');
    if (!cRes.ok) {
      return fail(
        cRes.reason === 'conflict' ? 'CONFLICTING_ENCOUNTER_COSTUME' : 'BAD_ENCOUNTER_COSTUME',
        cRes.reason === 'conflict'
          ? `刷点(${e.id}) costumeId 与 costume 矛盾`
          : `刷点(${e.id}) 衣装未定义：${String(cRes.token || '')}`,
        `${fp}.${e.costumeId !== undefined ? 'costumeId' : 'costume'}`,
      );
    }
    const costumeId = cRes.costumeId || 'normal';
    const costume = cRes.costumeLabel || '常服';
    if (isSfw && costumeId === 'nude') return fail('SFW_DLC_LEAK', `主库刷点(${e.id}) 禁止使用裸体衣装`, `${fp}.costume`);

    let spriteAssetId = '';
    if (e.spriteAssetId !== undefined && e.spriteAssetId !== '') {
      const spr = assetMap.get(e.spriteAssetId);
      if (!spr || spr.kind !== 'sprite') return fail('BAD_ENCOUNTER_SPRITE', `刷点(${e.id}) spriteAssetId 不存在或非 sprite`, `${fp}.spriteAssetId`);
      spriteAssetId = e.spriteAssetId;
    } else if (!prevEnc) {
      return fail('BAD_ENCOUNTER_SPRITE', `新刷点(${e.id}) 缺少有效的 spriteAssetId`, `${fp}.spriteAssetId`);
    }
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.scale) || e.x < 0 || e.x > 100 || e.y < 0 || e.y > 110 || e.scale < 0.2 || e.scale > 2.5) {
      return fail('BAD_ENCOUNTER_POSE', `刷点(${e.id}) 坐标或缩放越界`, fp);
    }
    let anchor = null;
    if (e.anchor !== undefined && e.anchor !== null) {
      if (!Array.isArray(e.anchor) || e.anchor.length !== 2 || !Number.isFinite(e.anchor[0]) || !Number.isFinite(e.anchor[1])) {
        return fail('BAD_ENCOUNTER_ANCHOR', `刷点(${e.id}) anchor 无效`, `${fp}.anchor`);
      }
      anchor = [Number(e.anchor[0]), Number(e.anchor[1])];
    }
    seenEnc.add(e.id);
    mergedEncMeta.set(e.id, { charId, roomId, costume, costumeId });
    encounters.push({
      id: e.id,
      charId,
      roomId,
      costume,
      costumeId,
      ...(spriteAssetId ? { spriteAssetId } : {}),
      ...(typeof e.shortLabel === 'string' && e.shortLabel.trim() ? { shortLabel: e.shortLabel.trim().slice(0, 48) } : prevEnc ? {} : { shortLabel: e.id }),
      ...(typeof e.title === 'string' ? { title: e.title.trim().slice(0, 120) } : prevEnc ? {} : { title: '' }),
      ...(typeof e.bubble === 'string' && e.bubble.trim() ? { bubble: e.bubble.trim().slice(0, 40) } : prevEnc ? {} : { bubble: '💬 点击互动' }),
      x: Number(e.x),
      y: Number(e.y),
      scale: Number(e.scale),
      ...(anchor ? { anchor } : {}),
    });
  }

  // 9. portraits[]
  const rawPortraits = raw.portraits === undefined ? [] : raw.portraits;
  if (!Array.isArray(rawPortraits) || rawPortraits.length > PACK_LIMITS.maxPortraits) {
    return fail('BAD_PORTRAITS', 'portraits 必须为数组且不超过数量上限', 'portraits');
  }
  const portraits = [];
  const declaredCostumeCalmSet = new Set();
  for (let i = 0; i < rawPortraits.length; i++) {
    const p = rawPortraits[i];
    const fp = `portraits[${i}]`;
    if (!isPlainObject(p) || !allCharIds.has(p.charId)) {
      return fail('BAD_PORTRAIT_CHAR', `立绘角色无效：${String(p?.charId || '')}`, `${fp}.charId`);
    }
    const cRes = resolveCostumeRef(p.charId, p.costumeId, p.costume);
    if (!cRes.ok || !cRes.costumeId) {
      return fail(
        cRes.reason === 'conflict' ? 'CONFLICTING_PORTRAIT_COSTUME' : 'BAD_PORTRAIT_COSTUME',
        cRes.reason === 'conflict'
          ? `立绘(${p.charId}) costumeId 与 costume 矛盾`
          : `立绘衣装未定义：${String(p.costumeId || p.costume || '')}`,
        `${fp}.${p.costumeId !== undefined ? 'costumeId' : 'costume'}`,
      );
    }
    const costumeId = cRes.costumeId;
    const costume = cRes.costumeLabel;
    if (isSfw && costumeId === 'nude') return fail('SFW_DLC_LEAK', `主库立绘禁止使用裸体衣装`, `${fp}.costume`);
    const rawMood = String(p.mood || '').trim();
    if (!rawMood || rawMood.length > 24) return fail('BAD_PORTRAIT_MOOD', '立绘情绪无效', `${fp}.mood`);
    const asset = assetMap.get(p.assetId);
    if (!asset || asset.kind !== 'portrait') return fail('BAD_PORTRAIT_ASSET', `立绘引用的 assetId 不存在或非 portrait`, `${fp}.assetId`);
    const mood = (rawMood === '正常' || /^(?:calm|normal)$/i.test(rawMood)) ? '平静' : rawMood;
    if (mood === '平静') declaredCostumeCalmSet.add(`${p.charId}:${costumeId}`);
    portraits.push({ charId: p.charId, costume, costumeId, mood, assetId: p.assetId });
  }
  // 新增自定义衣装必须至少自带一张「平静」半身立绘
  for (let i = 0; i < costumes.length; i++) {
    const c = costumes[i];
    if (!declaredCostumeCalmSet.has(`${c.charId}:${c.id}`)) {
      return fail('MISSING_COSTUME_CALM_PORTRAIT', `新衣装(${c.charId}/${c.id}) 必须至少配置一张「平静」半身立绘`, `costumes[${i}]`);
    }
  }

  // 10. scenes[]
  const validateStepList = (rawSteps, sceneId, sceneCharId, fieldBase) => {
    if (!Array.isArray(rawSteps) || !rawSteps.length || rawSteps.length > PACK_LIMITS.maxStepsPerScene) {
      return { ok: false, code: 'BAD_SCENE_STEPS', fieldPath: fieldBase, error: `剧本(${sceneId}) steps 数量无效` };
    }
    const out = [];
    const choiceSteps = [];
    for (let si = 0; si < rawSteps.length; si++) {
      const st = rawSteps[si];
      const sfp = `${fieldBase}[${si}]`;
      if (!isPlainObject(st)) return { ok: false, code: 'BAD_SCENE_STEPS', fieldPath: sfp, error: `剧本(${sceneId}) 存在无效 step` };
      const cleanFx = {};
      if (st.effects !== undefined) {
        if (!isPlainObject(st.effects)) return { ok: false, code: 'BAD_SCENE_EFFECTS', fieldPath: `${sfp}.effects`, error: `剧本(${sceneId}) effects 无效` };
        for (const ek of Object.keys(st.effects)) {
          if (!['cam', 'fx', 'light', 'cg', 'bgmTrackId'].includes(ek)) {
            return { ok: false, code: 'BAD_SCENE_EFFECT', fieldPath: `${sfp}.effects.${ek}`, error: `剧本(${sceneId}) 含不支持的指令效果：${ek}` };
          }
        }
        if (st.effects.cam !== undefined && st.effects.cam !== '') {
          if (!VALID_EFFECT_CAMS.has(st.effects.cam)) return { ok: false, code: 'BAD_SCENE_CAM', fieldPath: `${sfp}.effects.cam`, error: `剧本(${sceneId}) cam 无效：${st.effects.cam}` };
          cleanFx.cam = st.effects.cam;
        }
        if (st.effects.fx !== undefined && st.effects.fx !== '') {
          if (!VALID_EFFECT_FXS.has(st.effects.fx)) return { ok: false, code: 'BAD_SCENE_FX', fieldPath: `${sfp}.effects.fx`, error: `剧本(${sceneId}) fx 无效：${st.effects.fx}` };
          cleanFx.fx = st.effects.fx;
        }
        if (st.effects.light !== undefined && st.effects.light !== '') {
          if (!VALID_EFFECT_LIGHTS.has(st.effects.light)) return { ok: false, code: 'BAD_SCENE_LIGHT', fieldPath: `${sfp}.effects.light`, error: `剧本(${sceneId}) light 无效：${st.effects.light}` };
          cleanFx.light = st.effects.light;
        }
        if (st.effects.cg !== undefined && st.effects.cg !== '') {
          const cgKey = String(st.effects.cg).trim();
          if (cgKey === 'clear' || cgKey === 'none') {
            cleanFx.cg = cgKey;
          } else {
            if (!cgIds.has(cgKey)) return { ok: false, code: 'BAD_SCENE_CG', fieldPath: `${sfp}.effects.cg`, error: `剧本(${sceneId}) 引用未知 CG：${cgKey}` };
            if (isSfw && !sfwAllowedCgIds.has(cgKey)) return { ok: false, code: 'SFW_DLC_LEAK', fieldPath: `${sfp}.effects.cg`, error: `主库剧本(${sceneId}) 禁止依赖 DLC CG：${cgKey}` };
            cleanFx.cg = cgKey;
          }
        }
        if (st.effects.bgmTrackId !== undefined && st.effects.bgmTrackId !== '') {
          const bt = String(st.effects.bgmTrackId).trim();
          if (bt !== 'room' && bt !== 'reset' && bt !== 'clear' && !allTrackIds.has(bt)) {
            return { ok: false, code: 'BAD_SCENE_BGM_TRACK', fieldPath: `${sfp}.effects.bgmTrackId`, error: `剧本(${sceneId}) 引用未知曲目：${bt}` };
          }
          cleanFx.bgmTrackId = bt;
        }
      }
      if (st.type === 'narration') {
        if (typeof st.text !== 'string' || !st.text.trim() || st.text.length > PACK_LIMITS.maxTextLen) {
          return { ok: false, code: 'BAD_NARRATION_TEXT', fieldPath: `${sfp}.text`, error: `剧本(${sceneId}) narration 文本无效` };
        }
        out.push({ type: 'narration', text: st.text.trim(), effects: cleanFx });
      } else if (st.type === 'line') {
        const speakerId = st.charId ? String(st.charId).trim() : sceneCharId;
        if (!allCharIds.has(speakerId)) return { ok: false, code: 'BAD_LINE_CHAR', fieldPath: `${sfp}.charId`, error: `剧本(${sceneId}) 发言角色不存在：${speakerId}` };
        if (typeof st.text !== 'string' || !st.text.trim() || st.text.length > PACK_LIMITS.maxTextLen) {
          return { ok: false, code: 'BAD_LINE_TEXT', fieldPath: `${sfp}.text`, error: `剧本(${sceneId}) line 文本无效` };
        }
        const rawM = String(st.mood || '平静').trim();
        const mood = (rawM === '正常' || /^(?:calm|normal)$/i.test(rawM)) ? '平静' : (rawM || '平静');
        out.push({ type: 'line', charId: speakerId, mood, text: st.text.trim(), effects: cleanFx });
      } else if (st.type === 'choice') {
        if (!Array.isArray(st.options) || !st.options.length || st.options.length > 3) {
          return { ok: false, code: 'BAD_CHOICE_OPTIONS', fieldPath: `${sfp}.options`, error: `剧本(${sceneId}) choice options 数量须为 1~3` };
        }
        const opts = [];
        const seenOptIds = new Set();
        let hasObjectOpts = false;
        let hasStringOpts = false;
        for (let oi = 0; oi < st.options.length; oi++) {
          const opt = st.options[oi];
          const ofp = `${sfp}.options[${oi}]`;
          if (typeof opt === 'string') {
            hasStringOpts = true;
            if (!opt.trim() || opt.trim().length > PACK_LIMITS.maxShortLen) {
              return { ok: false, code: 'BAD_CHOICE_TEXT', fieldPath: ofp, error: `剧本(${sceneId}) choice 选项文本无效` };
            }
            opts.push(opt.trim());
          } else if (isPlainObject(opt)) {
            hasObjectOpts = true;
            if (!isSafePackId(opt.id) || seenOptIds.has(opt.id)) {
              return { ok: false, code: 'BAD_CHOICE_ID', fieldPath: `${ofp}.id`, error: `剧本(${sceneId}) choice 选项 ID 无效或重复：${String(opt?.id || '')}` };
            }
            if (typeof opt.label !== 'string' || !opt.label.trim() || opt.label.trim().length > PACK_LIMITS.maxShortLen) {
              return { ok: false, code: 'BAD_CHOICE_LABEL', fieldPath: `${ofp}.label`, error: `剧本(${sceneId}) choice 选项 label 无效` };
            }
            seenOptIds.add(opt.id);
            opts.push({ id: opt.id, label: opt.label.trim() });
          } else {
            return { ok: false, code: 'BAD_CHOICE_OPTION', fieldPath: ofp, error: `剧本(${sceneId}) choice 选项格式无效` };
          }
        }
        if (hasObjectOpts && hasStringOpts) {
          return { ok: false, code: 'MIXED_CHOICE_FORMAT', fieldPath: `${sfp}.options`, error: `剧本(${sceneId}) 同一 choice 不可混用字符串与对象选项` };
        }
        const cStep = { type: 'choice', options: opts, effects: cleanFx };
        choiceSteps.push(cStep);
        out.push(cStep);
      } else {
        return { ok: false, code: 'BAD_STEP_TYPE', fieldPath: `${sfp}.type`, error: `剧本(${sceneId}) 不支持的 step.type：${String(st.type || '')}` };
      }
    }
    return { ok: true, steps: out, choiceSteps };
  };

  const rawScenes = raw.scenes === undefined ? [] : raw.scenes;
  if (!Array.isArray(rawScenes) || rawScenes.length > PACK_LIMITS.maxScenes) {
    return fail('BAD_SCENES', 'scenes 必须为数组且不超过数量上限', 'scenes');
  }
  const seenScene = new Set();
  const scenes = [];
  for (let i = 0; i < rawScenes.length; i++) {
    const sc = rawScenes[i];
    const fp = `scenes[${i}]`;
    if (!isPlainObject(sc) || !isSafePackId(sc.id) || seenScene.has(sc.id)) {
      return fail('BAD_SCENE_ID', `剧本 ID 无效或重复：${String(sc?.id || '')}`, `${fp}.id`);
    }
    if (!allCharIds.has(sc.charId)) return fail('BAD_SCENE_CHAR', `剧本(${sc.id}) charId 不存在：${String(sc.charId || '')}`, `${fp}.charId`);

    let sceneBgmTrackId = '';
    if (sc.bgmTrackId !== undefined && sc.bgmTrackId !== '') {
      if (typeof sc.bgmTrackId !== 'string' || !allTrackIds.has(sc.bgmTrackId)) {
        return fail('BAD_SCENE_BGM_TRACK', `剧本(${sc.id}) bgmTrackId 不存在：${String(sc.bgmTrackId)}`, `${fp}.bgmTrackId`);
      }
      sceneBgmTrackId = sc.bgmTrackId;
    }

    let encounterId = '';
    let roomId = '';
    let costume = '';
    let costumeId = '';
    if (sc.encounterId !== undefined && sc.encounterId !== '') {
      const encMeta = mergedEncMeta.get(sc.encounterId);
      if (!encMeta) return fail('BAD_SCENE_ENCOUNTER', `剧本(${sc.id}) encounterId 不存在：${sc.encounterId}`, `${fp}.encounterId`);
      if (encMeta.charId !== sc.charId) return fail('BAD_SCENE_ENC_CHAR', `剧本(${sc.id}) 角色与绑定刷点不符`, `${fp}.charId`);
      if (sc.costumeId !== undefined || sc.costume !== undefined) {
        const scCostRes = resolveCostumeRef(sc.charId, sc.costumeId, sc.costume);
        if (!scCostRes.ok || scCostRes.costumeId !== encMeta.costumeId) {
          return fail('BAD_SCENE_ENC_COSTUME', `剧本(${sc.id}) 衣装与绑定刷点不符`, fp);
        }
      }
      encounterId = sc.encounterId;
      roomId = encMeta.roomId;
      costume = encMeta.costume;
      costumeId = encMeta.costumeId;
    } else {
      if (sc.roomId !== undefined && sc.roomId !== '') {
        if (!allRoomIds.has(sc.roomId)) return fail('BAD_SCENE_ROOM', `剧本(${sc.id}) roomId 不存在`, `${fp}.roomId`);
        roomId = sc.roomId;
      }
      if (sc.costumeId !== undefined || sc.costume !== undefined) {
        const scCostRes = resolveCostumeRef(sc.charId, sc.costumeId, sc.costume);
        if (!scCostRes.ok || !scCostRes.costumeId) {
          return fail('BAD_SCENE_COSTUME', `剧本(${sc.id}) costume 无效`, fp);
        }
        costume = scCostRes.costumeLabel;
        costumeId = scCostRes.costumeId;
      }
    }
    if (isSfw && costumeId === 'nude') return fail('SFW_DLC_LEAK', `主库剧本(${sc.id}) 禁止绑定裸体衣装`, fp);
    const userInside = sc.userInside === 'inside' || sc.userInside === 'outside' ? sc.userInside : 'any';
    const stepRes = validateStepList(sc.steps, sc.id, sc.charId, `${fp}.steps`);
    if (!stepRes.ok) return fail(stepRes.code, stepRes.error, stepRes.fieldPath);

    // 校验分支键无悬空/重复；使用对象选项({id, label})且未显式允许fallback时校验完整覆盖
    const allOptions = [];
    const sceneOptIdSet = new Set();
    for (const cs of stepRes.choiceSteps) {
      cs.options.forEach((opt, idx) => {
        if (typeof opt === 'string') {
          allOptions.push({ id: '', label: opt, indexKey: String(idx + 1), isStable: false });
        } else {
          if (sceneOptIdSet.has(opt.id)) {
            return;
          }
          sceneOptIdSet.add(opt.id);
          allOptions.push({ id: opt.id, label: opt.label, indexKey: String(idx + 1), isStable: true });
        }
      });
    }
    const rawOptCount = stepRes.choiceSteps.reduce((n, cs) => n + cs.options.length, 0);
    if (sceneOptIdSet.size && allOptions.length !== rawOptCount) {
      return fail('DUPLICATE_CHOICE_ID', `剧本(${sc.id}) 多个 choice 步骤间存在重复的选项 id`, `${fp}.steps`);
    }

    const cleanBranches = {};
    const fallbackToBuiltin = sc.fallbackToBuiltin === true;
    const matchedOptionIdx = new Set();
    if (sc.branches !== undefined) {
      if (!isPlainObject(sc.branches)) return fail('BAD_SCENE_BRANCHES', `剧本(${sc.id}) branches 必须为对象`, `${fp}.branches`);
      const bKeys = Object.keys(sc.branches);
      if (bKeys.length > PACK_LIMITS.maxBranchesPerScene) return fail('BAD_SCENE_BRANCHES', `剧本(${sc.id}) 分支数量超限`, `${fp}.branches`);
      for (const bk of bKeys) {
        if (!bk.trim() || FORBIDDEN_PROTO_KEYS.has(bk)) return fail('BAD_BRANCH_KEY', `剧本(${sc.id}) 分支键无效`, `${fp}.branches.${bk}`);
        const optIdx = allOptions.findIndex((o) => (o.id && o.id === bk) || o.label === bk || o.indexKey === bk);
        if (optIdx < 0) {
          return fail('DANGLING_BRANCH', `剧本(${sc.id}) 存在悬空分支键：${bk}`, `${fp}.branches.${bk}`);
        }
        if (matchedOptionIdx.has(optIdx)) {
          return fail('DUPLICATE_BRANCH', `剧本(${sc.id}) 分支键(${bk})与同选项的另一分支重复`, `${fp}.branches.${bk}`);
        }
        matchedOptionIdx.add(optIdx);
        const brRes = validateStepList(sc.branches[bk], `${sc.id}#${bk}`, sc.charId, `${fp}.branches.${bk}`);
        if (!brRes.ok) return fail('BAD_BRANCH_STEPS', brRes.error, brRes.fieldPath);
        cleanBranches[bk] = brRes.steps;
      }
    }
    const usesStableChoices = allOptions.some((o) => o.isStable);
    if (usesStableChoices && !fallbackToBuiltin) {
      for (let oi = 0; oi < allOptions.length; oi++) {
        if (!matchedOptionIdx.has(oi)) {
          const miss = allOptions[oi];
          return fail('MISSING_BRANCH', `剧本(${sc.id}) 选项(${miss.id || miss.label})缺少对应分支，且未设 fallbackToBuiltin:true`, `${fp}.branches`);
        }
      }
    }

    seenScene.add(sc.id);
    scenes.push({
      id: sc.id,
      charId: sc.charId,
      encounterId,
      roomId,
      costume,
      costumeId,
      ...(sceneBgmTrackId ? { bgmTrackId: sceneBgmTrackId } : {}),
      userInside,
      ...(fallbackToBuiltin ? { fallbackToBuiltin: true } : {}),
      steps: stepRes.steps,
      branches: cleanBranches,
      repo: repoKey,
      revision: rev,
    });
  }

  // 10. ItemDrops（房间特殊彩蛋物品刷新：礼盒、遗落私物等，可选，支持纯 JSON + 透明图热更新）
  const rawItemDrops = raw.itemDrops === undefined ? [] : raw.itemDrops;
  if (!Array.isArray(rawItemDrops) || rawItemDrops.length > PACK_LIMITS.maxItemDrops) {
    return fail('BAD_ITEM_DROPS', 'itemDrops 必须为数组且不超过数量上限', 'itemDrops');
  }
  const seenDrops = new Set();
  const itemDrops = [];
  for (let i = 0; i < rawItemDrops.length; i++) {
    const dp = rawItemDrops[i];
    const fp = `itemDrops[${i}]`;
    if (!isPlainObject(dp) || !isSafePackId(dp.id) || seenDrops.has(dp.id)) {
      return fail('BAD_DROP_ID', `彩蛋物品 ID 无效或重复：${String(dp?.id || '')}`, `${fp}.id`);
    }
    if (typeof dp.title !== 'string' || !dp.title.trim() || dp.title.trim().length > 48) {
      return fail('BAD_DROP_TITLE', `彩蛋物品(${dp.id}) title 须为 1~48 字`, `${fp}.title`);
    }
    const category = dp.category === undefined ? 'item' : String(dp.category || '').trim().toLowerCase();
    if (!VALID_DROP_CATEGORIES.has(category)) {
      return fail('BAD_DROP_CATEGORY', `彩蛋物品(${dp.id}) category 无效：${category}`, `${fp}.category`);
    }
    if (typeof dp.roomId !== 'string' || !allRoomIds.has(dp.roomId)) {
      return fail('BAD_DROP_ROOM', `彩蛋物品(${dp.id}) roomId 不存在：${String(dp.roomId || '')}`, `${fp}.roomId`);
    }
    if (!Number.isFinite(dp.x) || dp.x < 2 || dp.x > 98 || !Number.isFinite(dp.y) || dp.y < 10 || dp.y > 108 || !Number.isFinite(dp.scale) || dp.scale < 0.15 || dp.scale > 2.5) {
      return fail('BAD_DROP_POSE', `彩蛋物品(${dp.id}) 坐标或缩放越界`, fp);
    }
    let anchor = null;
    if (dp.anchor !== undefined) {
      if (!Array.isArray(dp.anchor) || dp.anchor.length !== 2 || !Number.isFinite(dp.anchor[0]) || !Number.isFinite(dp.anchor[1])) {
        return fail('BAD_DROP_ANCHOR', `彩蛋物品(${dp.id}) anchor 必须为 [x, y]`, `${fp}.anchor`);
      }
      anchor = [dp.anchor[0], dp.anchor[1]];
    }
    let spriteAssetId = '';
    if (dp.spriteAssetId !== undefined && dp.spriteAssetId !== '') {
      const sp = assetMap.get(dp.spriteAssetId);
      if (!sp || sp.kind !== 'sprite') {
        return fail('BAD_DROP_SPRITE', `彩蛋物品(${dp.id}) spriteAssetId 须引用 kind="sprite" 资产`, `${fp}.spriteAssetId`);
      }
      spriteAssetId = dp.spriteAssetId;
    }
    let charId = '';
    if (dp.charId !== undefined && dp.charId !== '') {
      if (typeof dp.charId !== 'string' || !allCharIds.has(dp.charId)) {
        return fail('BAD_DROP_CHAR', `彩蛋物品(${dp.id}) charId 不存在：${String(dp.charId || '')}`, `${fp}.charId`);
      }
      charId = dp.charId;
    }
    const nsfw = dp.nsfw === true || repoKey === 'dlc' || category === 'panty';
    if (isSfw && (dp.nsfw === true || category === 'panty')) {
      return fail('SFW_DLC_LEAK', `主库彩蛋物品(${dp.id}) 禁止声明 NSFW/内裤条目，请放入 DLC 包`, fp);
    }
    const unique = dp.unique === undefined ? (category === 'panty') : Boolean(dp.unique);
    const probability = dp.probability === undefined ? 0.02 : Number(dp.probability);
    if (!Number.isFinite(probability) || probability < 0.001 || probability > 1) {
      return fail('BAD_DROP_PROB', `彩蛋物品(${dp.id}) probability 须在 0.001~1 之间`, `${fp}.probability`);
    }
    const weight = dp.weight === undefined ? 1 : Number(dp.weight);
    if (!Number.isFinite(weight) || weight < 0.01 || weight > 100) {
      return fail('BAD_DROP_WEIGHT', `彩蛋物品(${dp.id}) weight 须在 0.01~100 之间`, `${fp}.weight`);
    }
    if (!Array.isArray(dp.narration) || dp.narration.length < 1 || dp.narration.length > 8) {
      return fail('BAD_DROP_NARRATION', `彩蛋物品(${dp.id}) narration 须为 1~8 句旁白数组`, `${fp}.narration`);
    }
    const narration = [];
    for (let k = 0; k < dp.narration.length; k++) {
      const line = dp.narration[k];
      if (typeof line !== 'string' || !line.trim() || line.trim().length > 260) {
        return fail('BAD_DROP_NARRATION', `彩蛋物品(${dp.id}) narration[${k}] 须为 1~260 字`, `${fp}.narration[${k}]`);
      }
      narration.push(line.trim());
    }
    const cleanReplyList = (rawList, fallbackList) => {
      if (rawList === undefined) return fallbackList;
      if (!Array.isArray(rawList) || rawList.length < 1 || rawList.length > 4) return null;
      const out = [];
      for (const s of rawList) {
        if (typeof s !== 'string' || !s.trim() || s.trim().length > 260) return null;
        out.push(s.trim());
      }
      return out;
    };
    const takeReply = cleanReplyList(dp.takeReply, [`你将「${dp.title.trim()}」小心收进了背包。`]);
    const leaveReply = cleanReplyList(dp.leaveReply, [`你移开视线，装作没看见。`]);
    if (!takeReply) return fail('BAD_DROP_REPLY', `彩蛋物品(${dp.id}) takeReply 须为 1~4 句有效文本`, `${fp}.takeReply`);
    if (!leaveReply) return fail('BAD_DROP_REPLY', `彩蛋物品(${dp.id}) leaveReply 须为 1~4 句有效文本`, `${fp}.leaveReply`);
    if (typeof dp.storyPrompt !== 'string' || !dp.storyPrompt.trim() || dp.storyPrompt.trim().length > 300) {
      return fail('BAD_DROP_STORY', `彩蛋物品(${dp.id}) storyPrompt 须为 1~300 字`, `${fp}.storyPrompt`);
    }
    let bagItem = null;
    if (dp.bagItem !== undefined) {
      if (!isPlainObject(dp.bagItem) || hasForbiddenProtoKeys(dp.bagItem)) {
        return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem 必须为普通对象`, `${fp}.bagItem`);
      }
      const bName = dp.bagItem.name === undefined ? dp.title.trim() : String(dp.bagItem.name || '').trim();
      if (!bName || bName.length > 48) {
        return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.name 须为 1~48 字`, `${fp}.bagItem.name`);
      }
      const bQuality = dp.bagItem.quality === undefined ? '普通' : String(dp.bagItem.quality || '').trim();
      if (!bQuality || bQuality.length > 20) {
        return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.quality 须为 1~20 字`, `${fp}.bagItem.quality`);
      }
      const bType = dp.bagItem.type === undefined ? (category === 'panty' ? '贴身衣物' : '特殊物品') : String(dp.bagItem.type || '').trim();
      if (!bType || bType.length > 24) {
        return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.type 须为 1~24 字`, `${fp}.bagItem.type`);
      }
      const bTags = [];
      if (dp.bagItem.tags !== undefined) {
        if (!Array.isArray(dp.bagItem.tags) || dp.bagItem.tags.length > 8) {
          return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.tags 须为最多 8 项数组`, `${fp}.bagItem.tags`);
        }
        for (const t of dp.bagItem.tags) {
          if (typeof t !== 'string' || !t.trim() || t.trim().length > 24) {
            return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.tags 元素须为 1~24 字`, `${fp}.bagItem.tags`);
          }
          bTags.push(t.trim());
        }
      }
      const bEffects = {};
      if (dp.bagItem.effects !== undefined) {
        if (!isPlainObject(dp.bagItem.effects) || hasForbiddenProtoKeys(dp.bagItem.effects)) {
          return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.effects 必须为字符串映射对象`, `${fp}.bagItem.effects`);
        }
        const entries = Object.entries(dp.bagItem.effects);
        if (entries.length > 6) {
          return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.effects 最多 6 条`, `${fp}.bagItem.effects`);
        }
        for (const [ek, ev] of entries) {
          if (!ek.trim() || ek.trim().length > 24 || typeof ev !== 'string' || !ev.trim() || ev.trim().length > 120) {
            return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.effects 键值格式无效`, `${fp}.bagItem.effects`);
          }
          bEffects[ek.trim()] = ev.trim();
        }
      }
      const bDesc = dp.bagItem.desc === undefined ? '' : String(dp.bagItem.desc || '').trim();
      if (bDesc.length > 260) {
        return fail('BAD_DROP_BAG_ITEM', `彩蛋物品(${dp.id}) bagItem.desc 不能超过 260 字`, `${fp}.bagItem.desc`);
      }
      bagItem = {
        name: bName,
        quality: bQuality,
        type: bType,
        tags: bTags,
        effects: bEffects,
        desc: bDesc,
      };
    }
    const chatDraft = typeof dp.chatDraft === 'string' && dp.chatDraft.trim() ? dp.chatDraft.trim().slice(0, 160) : '';
    const bubble = typeof dp.bubble === 'string' && dp.bubble.trim() ? dp.bubble.trim().slice(0, 40) : `✨ ${dp.title.trim()}`;
    const takeLabel = typeof dp.takeLabel === 'string' && dp.takeLabel.trim() ? dp.takeLabel.trim().slice(0, 48) : '拿走';
    const leaveLabel = typeof dp.leaveLabel === 'string' && dp.leaveLabel.trim() ? dp.leaveLabel.trim().slice(0, 48) : '无视';
    seenDrops.add(dp.id);
    itemDrops.push({
      id: dp.id,
      title: dp.title.trim(),
      category,
      roomId: dp.roomId,
      x: dp.x,
      y: dp.y,
      scale: dp.scale,
      ...(anchor ? { anchor } : {}),
      bubble,
      ...(spriteAssetId ? { spriteAssetId } : {}),
      ...(charId ? { charId } : {}),
      nsfw,
      unique,
      probability,
      weight,
      narration,
      takeLabel,
      leaveLabel,
      takeReply,
      leaveReply,
      storyPrompt: dp.storyPrompt.trim(),
      ...(bagItem ? { bagItem } : {}),
      ...(chatDraft ? { chatDraft } : {}),
      repo: repoKey,
      revision: rev,
    });
  }

  return {
    ok: true,
    code: 'OK',
    fieldPath: '',
    pack: {
      schemaVersion: VALIDATOR_SCHEMA_VERSION,
      packId: raw.packId,
      revision: rev,
      minEngineApi: raw.minEngineApi,
      description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 160) : '',
      repo: repoKey,
      assets,
      bgmTracks,
      floors,
      cgs,
      rooms,
      characters,
      costumes,
      encounters,
      portraits,
      scenes,
      itemDrops,
    },
  };
}
