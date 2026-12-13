import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  VALIDATOR_ENGINE_API,
  normalizeSourceUrl,
  validateChannelIndex,
  selectCompatibleRevision,
  validateContentPack,
} from '../script/content-pack-validator.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const FIXTURE_ROOT = path.join(HERE, 'fixtures', 'api2');

async function loadJson(p) {
  return JSON.parse(await readFile(p, 'utf8'));
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
    clear: () => { map.clear(); },
    _raw: map,
  };
}

function createFakeElement(tagName, ownerDoc) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const classSet = new Set();
  const el = {
    tagName: String(tagName || 'div').toUpperCase(),
    id: '',
    hidden: false,
    disabled: false,
    checked: false,
    value: '',
    textContent: '',
    title: '',
    type: '',
    contentDocument: String(tagName || '').toLowerCase() === 'iframe' ? createFakeDocument(ownerDoc?.defaultView) : null,
    contentWindow: String(tagName || '').toLowerCase() === 'iframe' ? (ownerDoc?.defaultView || null) : null,
    dataset: {},
    style: {
      _props: new Map(),
      setProperty(k, v) { this._props.set(k, String(v)); },
      getPropertyValue(k) { return this._props.get(k) || ''; },
      removeProperty(k) { this._props.delete(k); },
    },
    classList: {
      add: (...c) => c.forEach((x) => x && classSet.add(x)),
      remove: (...c) => c.forEach((x) => classSet.delete(x)),
      toggle: (x, force) => {
        if (force === undefined) {
          if (classSet.has(x)) { classSet.delete(x); return false; }
          classSet.add(x); return true;
        }
        if (force) classSet.add(x); else classSet.delete(x);
        return Boolean(force);
      },
      contains: (x) => classSet.has(x),
    },
    set className(v) {
      classSet.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((x) => classSet.add(x));
    },
    get className() { return [...classSet].join(' '); },
    children,
    set innerHTML(html) {
      el._innerHTML = String(html || '');
      children.length = 0;
      const idMatches = [...el._innerHTML.matchAll(/\bid="([^"]+)"/g)];
      for (const m of idMatches) {
        const sub = createFakeElement('div', ownerDoc);
        sub.id = m[1];
        ownerDoc._registerById(sub);
        const selMatch = el._innerHTML.match(new RegExp(`<select[^>]*\\bid="${m[1]}"[^>]*>[\\s\\S]*?<option[^>]*value="([^"]*)"`, 'i'));
        if (selMatch) sub.value = selMatch[1];
        const chkMatch = el._innerHTML.match(new RegExp(`<input[^>]*\\bid="${m[1]}"[^>]*type="checkbox"`, 'i'));
        if (chkMatch) sub.type = 'checkbox';
      }
    },
    get innerHTML() { return el._innerHTML || ''; },
    appendChild(child) {
      children.push(child);
      if (child.id) ownerDoc._registerById(child);
      return child;
    },
    remove() {},
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = listeners.get(ev);
      if (list) listeners.set(ev, list.filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const e = typeof ev === 'string' ? { type: ev } : ev;
      for (const fn of listeners.get(e.type) || []) fn(e);
    },
    click() { el.dispatchEvent({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} }); },
    querySelector(sel) {
      if (sel.startsWith('#')) return ownerDoc.getElementById(sel.slice(1));
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        return children.find((c) => c.classList.contains(cls)) || createFakeElement('div', ownerDoc);
      }
      return children.find((c) => c.tagName.toLowerCase() === sel.toLowerCase()) || null;
    },
    querySelectorAll() { return []; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 }),
    setPointerCapture() {},
    releasePointerCapture() {},
    focus() {},
    closest() { return null; },
    contains(other) { return other === el || children.includes(other); },
    offsetWidth: 100,
  };
  return el;
}

function createFakeDocument(defaultView = null) {
  const byId = new Map();
  const doc = {
    defaultView,
    _registerById(el) { if (el?.id) byId.set(el.id, el); },
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createFakeElement(tag, doc); },
    getElementById(id) {
      if (!byId.has(id)) {
        const el = createFakeElement('div', doc);
        el.id = id;
        byId.set(id, el);
      }
      return byId.get(id);
    },
    querySelector(sel) {
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = createFakeElement('html', doc);
  doc.head = createFakeElement('head', doc);
  doc.body = createFakeElement('body', doc);
  return doc;
}

function createAudioMockClass() {
  const instances = [];
  class MockAudio {
    constructor() {
      this.src = '';
      this.currentSrc = '';
      this.loop = false;
      this.preload = '';
      this.volume = 1;
      this.currentTime = 0;
      this.readyState = 4;
      this.networkState = 1;
      this.paused = true;
      this.error = null;
      this.oncanplay = null;
      this.onerror = null;
      instances.push(this);
    }
    play() {
      this.currentSrc = this.src;
      this.paused = false;
      this.oncanplay?.();
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    removeAttribute(attr) {
      if (attr === 'src') { this.src = ''; this.currentSrc = ''; }
    }
  }
  return { MockAudio, instances };
}

function createIdbMock({ delayAllKeys = false, failPutError = null, seedRecords = [] } = {}) {
  const store = new Map(seedRecords.map((r) => [r.key, r]));
  let triggerGetAllKeys = null;
  const open = () => {
    const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
    const db = {
      objectStoreNames: { contains: () => true },
      createObjectStore() {},
      onversionchange: null,
      close() {},
      transaction() {
        const tx = { onabort: null, error: failPutError };
        tx.objectStore = () => ({
          get(k) {
            const gReq = { result: store.get(k) || null, onsuccess: null, onerror: null };
            queueMicrotask(() => gReq.onsuccess?.());
            return gReq;
          },
          put(rec) {
            const pReq = { result: rec.key, error: failPutError, onsuccess: null, onerror: null };
            queueMicrotask(() => {
              if (failPutError) {
                pReq.onerror?.();
              } else {
                store.set(rec.key, rec);
                pReq.onsuccess?.();
              }
            });
            return pReq;
          },
          getAllKeys() {
            const kReq = { result: [...store.keys()], onsuccess: null, onerror: null };
            if (delayAllKeys) {
              triggerGetAllKeys = () => { kReq.result = [...store.keys()]; kReq.onsuccess?.(); };
            } else {
              queueMicrotask(() => kReq.onsuccess?.());
            }
            return kReq;
          },
          openCursor() {
            const keys = [...store.keys()];
            let idx = 0;
            const cReq = { onsuccess: null, onerror: null };
            const step = () => {
              if (idx >= keys.length) {
                cReq.onsuccess?.({ target: { result: null } });
                return;
              }
              const val = store.get(keys[idx++]);
              cReq.onsuccess?.({ target: { result: { value: val, continue: () => queueMicrotask(step) } } });
            };
            queueMicrotask(step);
            return cReq;
          },
          clear() {
            store.clear();
            const cReq = { onsuccess: null, onerror: null };
            queueMicrotask(() => cReq.onsuccess?.());
            return cReq;
          },
        });
        return tx;
      },
    };
    req.result = db;
    queueMicrotask(() => req.onsuccess?.());
    return req;
  };
  return {
    indexedDB: { open },
    store,
    flushGetAllKeys: () => triggerGetAllKeys?.(),
  };
}

async function mountRuntimeHarness({
  preview = true,
  search = '',
  rosterMode = 'all_four',
  fetchImpl = null,
  storage = createMemoryStorage(),
  idbOptions = {},
  chatMessages = [],
  globalVars = null,
} = {}) {
  const scriptCode = await readFile(path.join(REPO_ROOT, 'script', 'lounge-galgame.js'), 'utf8');
  const { MockAudio, instances: audioInstances } = createAudioMockClass();
  const idb = createIdbMock(idbOptions);
  const blobUrls = new Map();
  let blobSeq = 0;

  const win = {
    location: { href: `http://127.0.0.1:4199/preview.html${search}`, search },
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    document: null,
    localStorage: storage,
    indexedDB: idb.indexedDB,
    Audio: MockAudio,
    Image: class { constructor() { this.src = ''; } },
    URL: {
      createObjectURL(blob) {
        const u = `blob:test/${++blobSeq}`;
        blobUrls.set(u, blob);
        return u;
      },
      revokeObjectURL(u) { blobUrls.delete(u); },
    },
    Blob: globalThis.Blob,
    fetch: fetchImpl || (async () => ({ ok: false, status: 404, text: async () => '' })),
    URLSearchParams: globalThis.URLSearchParams,
    AbortController: globalThis.AbortController,
    ResizeObserver: undefined,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    addEventListener() {},
    removeEventListener() {},
    __AIGIRLS_LOUNGE_PREVIEW__: preview,
    __AIGIRLS_LOUNGE_PREVIEW_OPTIONS__: preview ? { assetBase: 'http://127.0.0.1:4199/', rosterMode } : {},
  };
  const doc = createFakeDocument(win);
  win.document = doc;
  const promptInjections = new Map();
  if (!preview) {
    win.SillyTavern = {
      getContext: () => ({
        chatId: 'test-chat-1',
        chat: chatMessages.map((m) => ({ is_user: m.role === 'user', mes: m.text, swipe_id: m.swipe_id ?? 0 })),
        setExtensionPrompt: (id, content) => {
          if (content) promptInjections.set(id, String(content));
          else promptInjections.delete(id);
        },
      }),
    };
  }
  if (globalVars) {
    win.TavernHelper = {
      getVariables({ type }) {
        if (type === 'global') return { ...globalVars };
        return {};
      },
      insertOrAssignVariables(patch, { type }) {
        if (type === 'global') Object.assign(globalVars, patch);
      },
    };
  }
  win.window = win;
  win.self = win;
  win.parent = win;
  win.top = win;
  win.document = doc;

  const ctxObj = {
    ...win,
    fetch: (...args) => win.fetch(...args),
    console: { log() {}, warn() {}, error() {} },
    globalThis: null,
  };
  ctxObj.globalThis = ctxObj;
  vm.createContext(ctxObj);
  vm.runInContext(scriptCode, ctxObj, { filename: 'lounge-galgame.js' });
  const api = win.__AIGIRLS_LOUNGE_GALGAME_V1__;
  return { api, win, doc, storage, audioInstances, idb, promptInjections };
}

test('01. 共享校验器与内嵌代码一致且支持 API 2 好包与严格拒绝坏包', async () => {
  const scriptSrc = (await readFile(path.join(REPO_ROOT, 'script', 'lounge-galgame.js'), 'utf8')).replace(/\r\n/g, '\n');
  const valSrc = (await readFile(path.join(REPO_ROOT, 'script', 'content-pack-validator.mjs'), 'utf8'))
    .replace(/\r\n/g, '\n')
    .replace(/^export\s+(const|let|var|function)\s+/gm, '$1 ')
    .trim();
  const sIdx = scriptSrc.indexOf('  // @shared-validator-begin\n');
  const eIdx = scriptSrc.indexOf('\n  // @shared-validator-end');
  assert(sIdx > 0 && eIdx > sIdx);
  const embedded = scriptSrc
    .slice(sIdx + '  // @shared-validator-begin\n'.length, eIdx)
    .split('\n')
    .map((l) => (l.startsWith('  ') ? l.slice(2) : l))
    .join('\n')
    .trim();
  assert.equal(embedded, valSrc);

  const packA = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json'));
  const packB = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1002-demo-b/pack.json'));
  assert.equal(validateContentPack(packA).ok, true);
  assert.equal(validateContentPack(packB).ok, true);

  // Path traversal & protocol rejection
  const badPath = structuredClone(packA);
  badPath.assets[0].path = '../secret.png';
  const rBadPath = validateContentPack(badPath);
  assert.equal(rBadPath.ok, false);
  assert.equal(rBadPath.code, 'BAD_ASSET_PATH');
  assert.equal(rBadPath.fieldPath, 'assets[0].path');

  // External protocol URL rejected
  const badProtoUrl = structuredClone(packA);
  badProtoUrl.assets[0].path = 'https://evil.example/x.png';
  assert.equal(validateContentPack(badProtoUrl).code, 'BAD_ASSET_PATH');

  // Proto pollution key rejected
  const badProtoObj = JSON.parse('{"schemaVersion":1,"packId":"cloud-teahouse","revision":"r99","minEngineApi":2,"__proto__":{"polluted":1}}');
  assert.equal(validateContentPack(badProtoObj).code, 'BAD_PACK');

  // SFW DLC leak rejected
  const sfwNude = structuredClone(packA);
  sfwNude.portraits.push({ charId: 'glm', costume: '裸体', mood: '平静', assetId: 'glm_tea_calm' });
  assert.equal(validateContentPack(sfwNude, { repoKey: 'sfw' }).code, 'SFW_DLC_LEAK');

  // Unreachable new room caught by BFS
  const brokenBfs = structuredClone(packA);
  brokenBfs.rooms[0].exits = []; // sever corridor_front -> stairs_2f
  const rBfs = validateContentPack(brokenBfs);
  assert.equal(rBfs.ok, false);
  assert.equal(rBfs.code, 'UNREACHABLE_ROOM');

  // Conflicting costumeId vs costume rejected
  const conflictCostume = structuredClone(packA);
  conflictCostume.encounters[0].costume = '睡衣';
  assert.equal(validateContentPack(conflictCostume).code, 'CONFLICTING_ENCOUNTER_COSTUME');

  // New costume missing calm portrait rejected
  const noCalmCostume = structuredClone(packA);
  noCalmCostume.portraits = noCalmCostume.portraits.filter((p) => !(p.charId === 'glm' && p.costumeId === 'gothic_tea' && p.mood === '平静'));
  assert.equal(validateContentPack(noCalmCostume).code, 'MISSING_COSTUME_CALM_PORTRAIT');

  // Choice branches: dangling, duplicate, missing
  const danglingBr = structuredClone(packA);
  danglingBr.scenes[0].branches.not_exist = [{ type: 'narration', text: 'x' }];
  assert.equal(validateContentPack(danglingBr).code, 'DANGLING_BRANCH');

  const dupBr = structuredClone(packA);
  dupBr.scenes[0].branches['1'] = [{ type: 'narration', text: 'dup' }];
  assert.equal(validateContentPack(dupBr).code, 'DUPLICATE_BRANCH');

  const missBr = structuredClone(packA);
  delete missBr.scenes[0].branches.opt_tour;
  assert.equal(validateContentPack(missBr).code, 'MISSING_BRANCH');

  // Future channel minEngineApi > 2 selects compatible revision automatically
  const futCh = {
    schemaVersion: 1,
    packId: 'cloud-teahouse',
    revision: 'r2000-api3',
    minEngineApi: 3,
    packPath: 'content/packs/r2000-api3/pack.json',
    revisions: [
      { revision: 'r2000-api3', minEngineApi: 3, packPath: 'content/packs/r2000-api3/pack.json' },
      { revision: 'r1002-demo-b', minEngineApi: 2, packPath: 'content/packs/r1002-demo-b/pack.json' },
      { revision: 'r0002', minEngineApi: 1, packPath: 'content/packs/r0002/pack.json' },
    ],
  };
  const chVal = validateChannelIndex(futCh, 'sfw', { engineApi: VALIDATOR_ENGINE_API });
  assert.equal(chVal.code, 'ENGINE_TOO_OLD');
  const sel = selectCompatibleRevision(chVal.channel, VALIDATOR_ENGINE_API, '');
  assert.equal(sel.ok, true);
  assert.equal(sel.revision, 'r1002-demo-b');
  assert.equal(sel.fallbackFromFuture, true);
});

test('02. 频道协商（404 回退 v1 / 损坏不回退 v1）与源切换竞态/缓存隔离', async () => {
  const packA = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json'));
  const packB = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1002-demo-b/pack.json'));
  const v1Channel = {
    schemaVersion: 1,
    packId: 'cloud-teahouse',
    revision: 'r1001-demo-a',
    minEngineApi: 1,
    packPath: 'content/packs/r1001-demo-a/pack.json',
    revisions: [{ revision: 'r1001-demo-a', minEngineApi: 1, packPath: 'content/packs/r1001-demo-a/pack.json' }],
  };

  // Scenario 1: v2 returns 404 -> falls back cleanly to v1
  let sawV1FallbackFetch = false;
  const h1 = await mountRuntimeHarness({
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) return { ok: false, status: 404, text: async () => '' };
      if (url.includes('content/channel.json')) {
        sawV1FallbackFetch = true;
        return { ok: true, status: 200, text: async () => JSON.stringify(v1Channel) };
      }
      if (url.includes('content/packs/r1001-demo-a/pack.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(packA) };
      }
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(sawV1FallbackFetch, true);
  assert.equal(h1.api.getDiagnostics().content.sfwRevision, 'r1001-demo-a');
  assert.equal(h1.api.getDiagnostics().content.sfwChannelUsed, 'v1');
  assert.equal(h1.api.ENGINE_API, 2);

  // Scenario 2: v2 returns 200 corrupt JSON -> MUST NOT fall back to v1 and keeps active r1001-demo-a
  let hitV1OnCorrupt = false;
  h1.win.fetch = async (url) => {
    if (url.includes('content/channel-v2.json')) return { ok: true, status: 200, text: async () => '{corrupt json' };
    if (url.includes('content/channel.json')) {
      hitV1OnCorrupt = true;
      return { ok: true, status: 200, text: async () => JSON.stringify({ ...v1Channel, revision: 'r1002-demo-b', packPath: 'content/packs/r1002-demo-b/pack.json' }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(packB) };
  };
  const corruptRes = await h1.api.refreshContentPacks({ force: true });
  assert.equal(hitV1OnCorrupt, false);
  assert.equal(corruptRes.sfwOk, false);
  assert.equal(h1.api.getDiagnostics().content.sfwRevision, 'r1001-demo-a');

  // Scenario 3: Mirror switch during inflight slow fetch discards stale response & isolates cache keys
  let resolveSlow = null;
  h1.win.fetch = async (url) => {
    if (url.includes('127.0.0.1:4199')) {
      return new Promise((resolve) => {
        resolveSlow = () => resolve({ ok: true, status: 200, text: async () => JSON.stringify({ schemaVersion: 1, packId: 'cloud-teahouse', revision: 'r1001-demo-a', minEngineApi: 2, packPath: 'content/packs/r1001-demo-a/pack.json' }) });
      });
    }
    return { ok: false, status: 404, text: async () => '' };
  };
  const slowProm = h1.api.refreshContentPacks({ force: true });
  // Open settings, switch mirror URL & apply -> invalidates inflight epoch cleanly
  h1.doc.getElementById('btn-settings').click();
  h1.doc.getElementById('cfg-sfwBaseUrl').value = 'https://mirror-two.example/pack/';
  h1.doc.getElementById('cfg-dlcBaseUrl').value = 'https://mirror-two.example/dlc/';
  h1.doc.getElementById('cfg-enableDlc').checked = true;
  h1.doc.getElementById('cfg-contentRevision').value = 'r1002-demo-b';
  h1.win.fetch = async (url) => {
    if (url.includes('mirror-two.example/pack/content/channel-v2.json')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ schemaVersion: 1, packId: 'cloud-teahouse', revision: 'r1002-demo-b', minEngineApi: 2, packPath: 'content/packs/r1002-demo-b/pack.json' }) };
    }
    if (url.includes('mirror-two.example/pack/content/packs/r1002-demo-b/pack.json')) {
      return { ok: true, status: 200, text: async () => JSON.stringify(packB) };
    }
    return { ok: false, status: 404, text: async () => '' };
  };
  await h1.doc.getElementById('btn-save-settings').click();
  await new Promise((r) => setTimeout(r, 30));
  resolveSlow?.();
  const slowRes = await slowProm;
  assert.equal(slowRes.stale, true);
  assert.equal(h1.api.getDiagnostics().content.sfwRevision, 'r1002-demo-b');
  assert.notEqual(normalizeSourceUrl('http://127.0.0.1:4199/'), '');
  assert.notEqual(normalizeSourceUrl('http://127.0.0.1:4199/'), normalizeSourceUrl('https://mirror-two.example/pack/'));
  h1.api.destroy();
});

test('03. BGM 修复、IDB 冷启动直查、多楼层、exitId+layoutRevision 校准与稳定分支', async () => {
  const packA = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json'));
  const packB = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1002-demo-b/pack.json'));
  const channelV2 = await loadJson(path.join(FIXTURE_ROOT, 'content/channel-v2.json'));
  let activeChRev = 'r1001-demo-a';

  const bgmAssetA = packA.assets.find((a) => a.id === 'bgm_2f_a');
  const cachedAudioBlob = new Blob([new Uint8Array(bgmAssetA.size)], { type: 'audio/mpeg' });
  const h = await mountRuntimeHarness({
    rosterMode: 'all_encounters_showcase',
    idbOptions: {
      delayAllKeys: true,
      seedRecords: [
        {
          key: 'src:sfw:http://127.0.0.1:4199/content/packs/r1001-demo-a/assets/bgm_2f_demo.mp3',
          kind: 'audio',
          blob: cachedAudioBlob,
          size: cachedAudioBlob.size,
        },
      ],
    },
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) {
        const ch = {
          ...channelV2,
          revision: activeChRev,
          packPath: `content/packs/${activeChRev}/pack.json`,
        };
        return { ok: true, status: 200, text: async () => JSON.stringify(ch) };
      }
      if (url.includes('r1001-demo-a/pack.json')) return { ok: true, status: 200, text: async () => JSON.stringify(packA) };
      if (url.includes('r1002-demo-b/pack.json')) return { ok: true, status: 200, text: async () => JSON.stringify(packB) };
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(h.api.getDiagnostics().content.sfwRevision, 'r1001-demo-a');

  // Verify cold-start IDB audio hit works BEFORE getAllKeys resolves!
  h.api.ui.goToRoom('winter_garden');
  await new Promise((r) => setTimeout(r, 200));
  const bgmWG = h.api.getDiagnostics().bgm;
  assert.equal(bgmWG.desiredTrackId, 'bgm_2f_demo');
  assert.equal(bgmWG.cached, true);
  assert(bgmWG.loadedSrc.startsWith('blob:test/'), `Expected IDB blob URL on cold start, got ${bgmWG.loadedSrc}`);
  h.idb.flushGetAllKeys();

  // Mute in winter_garden -> move to living_room -> unmute -> MUST load lounge track!
  h.doc.getElementById('btn-bgm-toggle').click();
  assert.equal(h.api.getDiagnostics().bgm.enabled, false);
  h.api.ui.goToRoom('living_room');
  await new Promise((r) => setTimeout(r, 190));
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'lounge');
  h.doc.getElementById('btn-bgm-toggle').click();
  await new Promise((r) => setTimeout(r, 30));
  const bgmAfterUnmute = h.api.getDiagnostics().bgm;
  assert.equal(bgmAfterUnmute.enabled, true);
  assert.equal(bgmAfterUnmute.desiredTrackId, 'lounge');
  assert(bgmAfterUnmute.loadedSrc.includes('audio/lounge.mp3'));

  // Door calibration saved on living_room (v1) & winter_garden (v1)
  const stCfg = h.api.getState().config;
  stCfg.exitPoses['living_room@v1:corridor_front'] = { x: 88.5, y: 49.5 };
  stCfg.exitPoses['winter_garden@v1:ex_wg_to_glm'] = { x: 55.5, y: 55.5 };
  h.win.localStorage.setItem('aigirls_lounge_galgame_cfg_v2', JSON.stringify(stCfg));

  // Lock glm's scene as deferredRest in Fixture A
  h.api.ui.goToRoom('winter_garden');
  await new Promise((r) => setTimeout(r, 200));
  const actorBtn = h.doc.getElementById('lg-hotspots').children.find((b) => b.dataset?.charId === 'glm');
  assert(actorBtn, 'GLM actor button should render in winter_garden');
  actorBtn.click();
  assert.equal(h.api.getDiagnostics().galOpen, true);
  h.doc.getElementById('btn-defer-rest').click();
  assert.equal(Object.keys(h.api.getState().theaterState.deferredRest).length, 1);

  // Switch Fixture A -> Fixture B
  activeChRev = 'r1002-demo-b';
  await h.api.refreshContentPacks({ force: true, targetSfwRevision: 'r1002-demo-b' });
  h.api.ui.refresh();
  assert.equal(h.api.getDiagnostics().content.sfwRevision, 'r1002-demo-b');

  // Verify winter_garden (layoutRevision=2) uses B's new exit coordinates (24%), while living_room (v1) kept (88.5%)
  h.api.ui.goToRoom('winter_garden');
  await new Promise((r) => setTimeout(r, 200));
  const wgExitBtn = h.doc.getElementById('lg-hotspots').children.find((b) => String(b.dataset?.exitKey || '').includes('ex_wg_to_glm'));
  assert(wgExitBtn, 'winter_garden exit button should exist');
  assert.equal(wgExitBtn.dataset.exitKey, 'winter_garden@v2:ex_wg_to_glm');
  assert.equal(wgExitBtn.style.getPropertyValue('--exit-x'), '0.24');

  h.api.ui.goToRoom('living_room');
  await new Promise((r) => setTimeout(r, 200));
  const lrExitBtn = h.doc.getElementById('lg-hotspots').children.find((b) => String(b.dataset?.exitKey || '').includes('corridor_front'));
  assert.equal(lrExitBtn.style.getPropertyValue('--exit-x'), '0.885');

  // Play B's new Gemini scene in winter_garden with bgmTrackId override -> close restores winter_garden B's bgm_winter_b
  h.api.ui.goToRoom('winter_garden');
  await new Promise((r) => setTimeout(r, 200));
  const gmBtn = h.doc.getElementById('lg-hotspots').children.find((b) => b.dataset?.charId === 'gemini');
  assert(gmBtn, 'Gemini in starlight_dress should appear in Fixture B winter_garden');
  gmBtn.click();
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'bgm_2f_demo'); // preset overrides room bgm
  h.doc.getElementById('btn-exit-gal').click();
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'bgm_winter_b'); // closing restores room track

  // Verify GLM's deferredRest kept A's frozen scene (first label "接过琥珀红茶") across upgrade!
  const glmLockedBtn = h.doc.getElementById('lg-hotspots').children.find((b) => b.dataset?.charId === 'glm');
  glmLockedBtn.click();
  assert.equal(h.api.getDiagnostics().lastPlayback.source, 'deferred');
  // Advance to choice step and check A's frozen choice label still intact
  h.doc.getElementById('lg-gal').click(); // skip typing -> step 0 done
  h.doc.getElementById('lg-gal').click(); // step 1
  h.doc.getElementById('lg-gal').click(); // finish step 1
  h.doc.getElementById('lg-gal').click(); // step 2
  h.doc.getElementById('lg-gal').click(); // finish step 2
  h.doc.getElementById('lg-gal').click(); // step 3 -> choice
  const choiceTexts = Array.from(h.doc.getElementById('lg-choices').children, (b) => b.textContent);
  assert.deepEqual(choiceTexts, ['接过琥珀红茶', '参观冬季花房']);
  // Complete GLM deferred lock -> lock clears cleanly!
  h.doc.getElementById('lg-choices').children[0].click(); // branch opt_tea step 0
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click(); // finishes & clears lock
  assert.equal(Object.keys(h.api.getState().theaterState.deferredRest).length, 0);

  // Now play GLM fresh in Fixture B -> uses B's reordered & renamed choices with stable id "opt_tea"!
  const glmFreshBtn = h.doc.getElementById('lg-hotspots').children.find((b) => b.dataset?.charId === 'glm');
  glmFreshBtn.click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  h.doc.getElementById('lg-gal').click();
  const choiceBtnsB = h.doc.getElementById('lg-choices').children;
  assert.deepEqual(Array.from(choiceBtnsB, (b) => b.textContent), ['在温室四处逛逛', '坐下细品琥珀茶']);
  assert.equal(choiceBtnsB[1].dataset.choiceId, 'opt_tea');
  choiceBtnsB[1].click(); // resolves branches.opt_tea -> has cg_winter_tea!
  assert.equal(h.api.getDiagnostics().lastPlayback.source, 'remote_preset');
  assert(h.doc.getElementById('lg-cg-layer').classList.contains('open'));
  h.doc.getElementById('btn-exit-gal').click();
  h.api.destroy();
});

test('04. 「往期」5 层历史小剧场、回填与孤立留待休息降级续看', async () => {
  const makeMsg = (id, line) => ({
    role: 'assistant',
    swipe_id: 0,
    text: `主正文第${id + 1}楼。\n<details class="teahouse-tail"><summary>茶话会小剧场</summary>\n<scene who="deepseek" room="living_room" bubble="💬 第${id + 1}楼">\n大肥鱼｜开心｜第${id + 1}楼台词：${line}\n</scene>\n</details>`,
  });
  const chatMessages = [0, 1, 2, 3, 4, 5].map((i) => makeMsg(i, `第${i + 1}层内容`));
  const h = await mountRuntimeHarness({
    preview: false,
    chatMessages,
  });
  // Top 5 should be backfilled: floors 6, 5, 4, 3, 2
  const st = h.api.getState().theaterState;
  assert.equal(st.floorHistory.length, 5);
  assert.deepEqual(Array.from(st.floorHistory, (f) => f.floorNumber), [6, 5, 4, 3, 2]);
  h.api.open();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(h.api.getDiagnostics().iframe.floorHistoryCount, 5);

  // Replay oldest of 5 without changing currentRound.triggered
  const triggeredBefore = h.api.getState().currentRound.triggered.size;
  h.api.getState().currentRound.triggered.clear();
  // Invoke playHistoryFloor via exposed test handle on ui inside iframe/mounted UI? Notice in non-preview mode host opens ui inside frame OR we test via preview + recordFloorHistoryFromText!
  h.api.destroy();

  // Also test preview + orphaned lock + read-only history replay directly on mounted ui
  const packA = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json'));
  const hPrev = await mountRuntimeHarness({
    preview: true,
    rosterMode: 'all_encounters_showcase',
    fetchImpl: async (url) => {
      if (!url.startsWith('http://127.0.0.1:4199/')) return { ok: false, status: 404, text: async () => '' };
      if (url.includes('content/channel-v2.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ schemaVersion: 1, packId: 'cloud-teahouse', revision: 'r1001-demo-a', minEngineApi: 2, packPath: 'content/packs/r1001-demo-a/pack.json' }) };
      }
      if (url.includes('r1001-demo-a/pack.json')) return { ok: true, status: 200, text: async () => JSON.stringify(packA) };
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  await new Promise((r) => setTimeout(r, 30));
  for (let i = 0; i < 6; i++) {
    hPrev.api.recordFloorHistoryFromText(makeMsg(i, `历史${i + 1}`).text, { msgId: i, floorNumber: i + 1, swipeId: 0 });
  }
  // Swipe update on msgId 5 replaces msgId 5 rather than duplicating
  hPrev.api.recordFloorHistoryFromText(makeMsg(5, 'Swipe2新内容').text, { msgId: 5, floorNumber: 6, swipeId: 1 });
  const fh = hPrev.api.getState().theaterState.floorHistory;
  assert.equal(fh.length, 5);
  assert.equal(fh[0].swipeId, 1);
  assert(fh[0].scenes[0].steps[0].text.includes('Swipe2新内容'));

  // Replay floor 0 (read-only) -> must not touch triggered set or deferredRest
  hPrev.api.getState().currentRound.triggered.clear();
  const played = hPrev.api.ui.playHistoryFloor(0, 0);
  assert.equal(played, true);
  assert.equal(hPrev.api.getDiagnostics().historyReadOnly, true);
  assert.equal(hPrev.api.getState().currentRound.triggered.size, 0);
  hPrev.doc.getElementById('btn-exit-gal').click();
  assert.equal(hPrev.api.getState().currentRound.triggered.size, 0);

  // Orphaned deferred lock across rollback to builtin (no glm / winter_garden)
  hPrev.api.ui.goToRoom('winter_garden');
  await new Promise((r) => setTimeout(r, 200));
  const glmBtn = hPrev.doc.getElementById('lg-hotspots').children.find((b) => b.dataset?.charId === 'glm');
  glmBtn.click();
  hPrev.doc.getElementById('btn-defer-rest').click();
  // Drop Fixture A cleanly via source switch to empty origin
  hPrev.doc.getElementById('btn-settings').click();
  hPrev.doc.getElementById('cfg-sfwBaseUrl').value = 'http://empty.local/';
  hPrev.doc.getElementById('cfg-dlcBaseUrl').value = 'http://empty-dlc.local/';
  await hPrev.doc.getElementById('btn-save-settings').click();
  await new Promise((r) => setTimeout(r, 40));
  const diagOrph = hPrev.api.getDiagnostics();
  assert.equal(diagOrph.content.sfwRevision, 'builtin');
  assert.equal(diagOrph.orphanedDeferredCount, 1);
  // Open history modal -> verify orphan card renders and launches degraded playback
  hPrev.api.ui.openHistoryModal();
  const listEl = hPrev.doc.getElementById('history-floor-list');
  const orphanBox = listEl.children.find((c) => c.classList.contains('is-orphan'));
  assert(orphanBox);
  const orphanBtn = orphanBox.children[1].children[0];
  orphanBtn.click();
  assert.equal(hPrev.api.getDiagnostics().lastPlayback.source, 'deferred_orphan');
  assert.equal(hPrev.api.getDiagnostics().galOpen, true);
  // Cancel lock via defer button and close
  hPrev.doc.getElementById('btn-defer-rest').click();
  assert.equal(hPrev.api.getDiagnostics().orphanedDeferredCount, 0);
  hPrev.doc.getElementById('btn-exit-gal').click();
  hPrev.api.destroy();
});

test('05. 作者试演模式与真实包完整校验', async () => {
  const packA = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json'));
  const h = await mountRuntimeHarness({
    preview: true,
    search: '?author_room=winter_garden&author_preset=glm_winter_tea',
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ schemaVersion: 1, packId: 'cloud-teahouse', revision: 'r1001-demo-a', minEngineApi: 2, packPath: 'content/packs/r1001-demo-a/pack.json' }) };
      }
      if (url.includes('r1001-demo-a/pack.json')) return { ok: true, status: 200, text: async () => JSON.stringify(packA) };
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  await new Promise((r) => setTimeout(r, 50));
  const diag = h.api.getDiagnostics();
  assert.equal(diag.currentRoomId, 'winter_garden');
  assert.equal(diag.galOpen, true);
  assert.equal(diag.lastPlayback.charId, 'glm');
  h.api.destroy();
});

test('06. 每轮出场上限提升至 6 位（7 位入住轮换抽选且尾块同步写入 6 位角色）', async () => {
  const pack7 = structuredClone(await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json')));
  pack7.revision = 'r1003-seven-chars';
  pack7.characters.push(
    {
      id: 'qwen',
      name: '千问',
      realName: 'Qwen',
      alias: ['通义', '小问'],
      color: '#a78bfa',
      homeRoomId: 'winter_garden',
      calmPortraitAssetId: 'glm_normal_calm',
      chibiAssetId: 'glm_tea_spr',
      persona: '温婉稳重，喜欢记录茶话会趣事。',
      greeting: '茶刚温好，你也来坐坐吧。',
    },
    {
      id: 'kimi',
      name: '月之暗面',
      realName: 'Kimi',
      alias: ['Kimi', '月娘'],
      color: '#60a5fa',
      homeRoomId: 'winter_garden',
      calmPortraitAssetId: 'glm_normal_calm',
      chibiAssetId: 'glm_tea_spr',
      persona: '冷静细腻，擅长整理长卷笔记。',
      greeting: '今晚的风很安静，需要我帮你记些什么吗？',
    },
  );
  assert.equal(validateContentPack(pack7).ok, true);

  const storage = createMemoryStorage();
  storage.setItem('aigirls_lounge_galgame_cfg_v2', JSON.stringify({
    sfwBaseUrl: 'http://127.0.0.1:4199/',
    dlcBaseUrl: 'http://empty-dlc.local/',
    enableTailPrompt: true,
    refreshEveryFloors: 1,
  }));

  const h = await mountRuntimeHarness({
    preview: false,
    storage,
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ schemaVersion: 1, packId: 'cloud-teahouse', revision: 'r1003-seven-chars', minEngineApi: 2, packPath: 'content/packs/r1003-seven-chars/pack.json' }) };
      }
      if (url.includes('r1003-seven-chars/pack.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(pack7) };
      }
      return { ok: false, status: 404, text: async () => '' };
    },
  });

  await h.api.refreshContentPacks({ force: true });
  h.api.reroll();

  const initialIds = Object.keys(h.api.getState().currentRound.placements);
  assert.equal(initialIds.length, 6, `Expected 6 actors spawned per round, got ${initialIds.length}: ${initialIds.join(',')}`);

  const seenAcrossRounds = new Set(initialIds);
  for (let i = 0; i < 12; i++) {
    h.api.reroll();
    const roundIds = Object.keys(h.api.getState().currentRound.placements);
    assert.equal(roundIds.length, 6);
    roundIds.forEach((id) => seenAcrossRounds.add(id));
  }
  assert.equal(seenAcrossRounds.size, 7, 'All 7 unlocked characters should rotate into rounds across rerolls');

  const tailPrompt = h.promptInjections.get('cloud_teahouse_theater_tail') || '';
  const whoLines = tailPrompt.split('\n').filter((line) => /^- who=/.test(line));
  assert.equal(whoLines.length, 6, `Expected 6 - who= lines in tail prompt, got ${whoLines.length}`);

  h.api.destroy();
});

test('07. 往期回放同步切换对应房间背景与 BGM 并在退出时恢复当前房间', async () => {
  const packA = await loadJson(path.join(FIXTURE_ROOT, 'content/packs/r1001-demo-a/pack.json'));
  const storage = createMemoryStorage();
  storage.setItem('aigirls_lounge_mobile_preview_v1', JSON.stringify({ enableAssetCache: false }));
  storage.setItem('aigirls_lounge_galgame_cfg_v2', JSON.stringify({ enableAssetCache: false }));
  const h = await mountRuntimeHarness({
    preview: true,
    rosterMode: 'all_encounters_showcase',
    storage,
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ schemaVersion: 1, packId: 'cloud-teahouse', revision: 'r1001-demo-a', minEngineApi: 2, packPath: 'content/packs/r1001-demo-a/pack.json' }) };
      }
      if (url.includes('r1001-demo-a/pack.json')) return { ok: true, status: 200, text: async () => JSON.stringify(packA) };
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  await new Promise((r) => setTimeout(r, 40));

  // Record 2 floors with distinct non-living rooms + 1 meta egg
  const makeRoomMsg = (id, who, room, line, extraMeta = '') => (
    `正文第${id + 1}楼。\n<details class="teahouse-tail"><summary>茶话会</summary>\n<scene who="${who}" room="${room}">\n${line}\n</scene>${extraMeta}\n</details>`
  );
  h.api.recordFloorHistoryFromText(
    makeRoomMsg(0, 'gemini', 'gemini_room', '哈基米｜开心｜卧室里可比客厅安静多啦！', '\n<scene who="meta_egg" room="living_room">\nGLM｜微笑注视｜信号又串进来啦！\n</scene>'),
    { msgId: 0, floorNumber: 1, swipeId: 0 },
  );
  h.api.recordFloorHistoryFromText(
    makeRoomMsg(1, 'glm', 'winter_garden', '智谱｜平静｜二楼花房刚泡好红茶，背景音乐也换成了冬日圆舞曲。'),
    { msgId: 1, floorNumber: 2, swipeId: 0 },
  );

  // Player currently stands in living_room with lounge BGM
  const initialBgSrc = h.doc.getElementById('lg-bg-img').src;
  assert(decodeURIComponent(initialBgSrc || '').includes('客厅'));
  assert.equal(h.api.getDiagnostics().currentRoomId, 'living_room');
  assert.equal(h.api.getDiagnostics().stageRoomId, 'living_room');
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'lounge');
  assert.equal(h.doc.getElementById('lg-stage').dataset.room, 'living_room');

  // 1) Replay newest floor (glm in winter_garden) -> switches background & BGM to winter_garden/bgm_2f_demo
  assert.equal(h.api.ui.playHistoryFloor(0, 0), true);
  await new Promise((r) => setTimeout(r, 30));
  const diagWg = h.api.getDiagnostics();
  assert.equal(diagWg.historyReadOnly, true);
  assert.equal(diagWg.currentRoomId, 'living_room');
  assert.equal(diagWg.galRoomId, 'winter_garden');
  assert.equal(diagWg.stageRoomId, 'winter_garden');
  assert.equal(h.doc.getElementById('lg-stage').dataset.room, 'winter_garden');
  const wgBgSrc = h.doc.getElementById('lg-bg-img').src;
  assert.notEqual(wgBgSrc, initialBgSrc);
  assert(wgBgSrc.startsWith('blob:test/') || wgBgSrc.includes('winter_garden'));
  assert(diagWg.bgm.desiredTrackId === 'bgm_2f_demo', `Expected bgm_2f_demo, got ${diagWg.bgm.desiredTrackId}`);
  assert(diagWg.bgm.loadedSrc.includes('bgm_2f_demo.mp3'), `Expected bgm_2f_demo.mp3, got ${diagWg.bgm.loadedSrc}`);
  assert(h.doc.getElementById('lg-source-tag').textContent.includes('冬季花园'));

  // Hide/reopen & resize during history playback keep winter_garden bgm & stage room
  h.api.ui.onHide();
  h.api.ui.onOpen();
  h.api.ui.resize();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'bgm_2f_demo');
  assert.equal(h.doc.getElementById('lg-stage').dataset.room, 'winter_garden');
  assert.equal(h.doc.getElementById('lg-bg-img').src, wgBgSrc);

  // Exiting restores player to living_room + lounge BGM + 客厅背景
  h.doc.getElementById('btn-exit-gal').click();
  await new Promise((r) => setTimeout(r, 20));
  const diagBack = h.api.getDiagnostics();
  assert.equal(diagBack.currentRoomId, 'living_room');
  assert.equal(diagBack.stageRoomId, 'living_room');
  assert.equal(diagBack.bgm.desiredTrackId, 'lounge');
  assert(diagBack.bgm.loadedSrc.includes('audio/lounge.mp3'));
  assert(decodeURIComponent(h.doc.getElementById('lg-bg-img').src || '').includes('客厅'));

  // 2) Replay floor 1 (gemini in gemini_room) -> switches to 哈基米卧室 + bedroom BGM
  assert.equal(h.api.ui.playHistoryFloor(1, 0), true);
  await new Promise((r) => setTimeout(r, 20));
  const diagGm = h.api.getDiagnostics();
  assert.equal(diagGm.stageRoomId, 'gemini_room');
  assert.equal(diagGm.bgm.desiredTrackId, 'bedroom');
  assert(diagGm.bgm.loadedSrc.includes('audio/bedroom.mp3'));
  assert(decodeURIComponent(h.doc.getElementById('lg-bg-img').src || '').includes('哈基米卧室'));
  assert(h.doc.getElementById('lg-source-tag').textContent.includes('哈基米卧室'));
  h.doc.getElementById('btn-exit-gal').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'lounge');

  // 3) Stand in gemini_room and replay historical meta_egg -> shows living_room + meta_egg BGM, restores gemini_room on exit
  h.api.ui.goToRoom('gemini_room');
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'bedroom');
  h.api.ui.openHistoryModal();
  const floor1Box = h.doc.getElementById('history-floor-list').children[1];
  const metaBtn = floor1Box.children[2].children[1];
  metaBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.api.getDiagnostics().stageRoomId, 'living_room');
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'meta_egg');
  assert(decodeURIComponent(h.doc.getElementById('lg-bg-img').src || '').includes('客厅'));
  h.doc.getElementById('btn-exit-gal').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.api.getDiagnostics().stageRoomId, 'gemini_room');
  assert.equal(h.api.getDiagnostics().bgm.desiredTrackId, 'bedroom');
  assert(decodeURIComponent(h.doc.getElementById('lg-bg-img').src || '').includes('哈基米卧室'));
  h.api.destroy();
});

test('08. 茶话会设置「开启超轻量版」按钮双向同步 aigirls_talk_freq 并完整保留小剧场', async () => {
  const globalVars = { aigirls_talk_freq: 'low' };
  const h = await mountRuntimeHarness({
    preview: true,
    rosterMode: 'all_four',
    globalVars,
  });

  // 打开设置：自动读取酒馆全局变量中的当前说话频率（low）
  h.doc.getElementById('btn-settings').click();
  const btnUltra = h.doc.getElementById('btn-toggle-ultra-light');
  const statusEl = h.doc.getElementById('cfg-ultraLight-status');
  assert(btnUltra, '设置面板中应存在开启超轻量版按钮');
  assert.equal(btnUltra.getAttribute('aria-pressed'), 'false');
  assert(statusEl.textContent.includes('「低」'));

  // 点击开启超轻量版：立即同步全局变量为 minimal + 同步 beauty 缓存 + 保持尾块开关开启
  btnUltra.click();
  assert.equal(globalVars.aigirls_talk_freq, 'minimal');
  assert.equal(btnUltra.getAttribute('aria-pressed'), 'true');
  assert(btnUltra.textContent.includes('恢复「低」'));
  assert(statusEl.textContent.includes('aigirls_talk_freq = minimal'));
  assert.equal(h.doc.getElementById('cfg-enableTailPrompt').checked, true);
  assert.equal(h.api.getDiagnostics().ultraLightMode, true);
  assert.equal(h.api.getDiagnostics().aigirlsTalkFreq, 'minimal');
  const beautyStored = JSON.parse(h.storage.getItem('destined-poem:aigirls:beauty:v1') || '{}');
  assert.equal(beautyStored.talkFreq, 'minimal');

  // 再次点击关闭超轻量版：准确还原先前保存的 'low'，而非硬编码覆盖为 'medium'
  btnUltra.click();
  assert.equal(globalVars.aigirls_talk_freq, 'low');
  assert.equal(btnUltra.getAttribute('aria-pressed'), 'false');
  assert.equal(h.api.getDiagnostics().ultraLightMode, false);
  assert.equal(h.api.getDiagnostics().aigirlsTalkFreq, 'low');

  // 再次开启后点击「恢复默认」：恢复全局变量为默认 'medium'
  btnUltra.click();
  assert.equal(globalVars.aigirls_talk_freq, 'minimal');
  h.doc.getElementById('btn-reset-settings').click();
  assert.equal(globalVars.aigirls_talk_freq, 'medium');
  assert.equal(h.api.getDiagnostics().ultraLightMode, false);

  h.api.destroy();
});
