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
  chatVars = null,
  compact = false,
  scriptCode = null,
} = {}) {
  scriptCode ??= await readFile(path.join(REPO_ROOT, 'script', 'lounge-galgame.js'), 'utf8');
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
    matchMedia: (query) => ({ matches: compact && query.includes('max-width: 640px'), addEventListener() {}, removeEventListener() {} }),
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
  const tavernHandlers = new Map();
  const tavernEvents = {
    GENERATION_STARTED: 'GENERATION_STARTED',
    GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    GENERATION_ENDED: 'GENERATION_ENDED',
    GENERATION_STOPPED: 'GENERATION_STOPPED',
    MESSAGE_RECEIVED: 'MESSAGE_RECEIVED',
    MESSAGE_UPDATED: 'MESSAGE_UPDATED',
    MESSAGE_SWIPED: 'MESSAGE_SWIPED',
    MESSAGE_DELETED: 'MESSAGE_DELETED',
    APP_READY: 'APP_READY',
    MORE_MESSAGES_LOADED: 'MORE_MESSAGES_LOADED',
    CHAT_CHANGED: 'CHAT_CHANGED',
  };
  const emitTavernEvent = (evName, ...args) => {
    const fns = tavernHandlers.get(evName) || [];
    for (const fn of fns) fn(...args);
  };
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
  win.TavernHelper = {
    tavern_events: tavernEvents,
    eventOn(evName, fn) {
      if (!tavernHandlers.has(evName)) tavernHandlers.set(evName, []);
      tavernHandlers.get(evName).push(fn);
      return {
        stop() {
          const list = tavernHandlers.get(evName);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
      };
    },
    ...(globalVars || chatVars ? {
      getVariables({ type }) {
        if (type === 'global') return { ...(globalVars || {}) };
        if (type === 'chat') return { ...(chatVars || {}) };
        return {};
      },
      insertOrAssignVariables(patch, { type }) {
        if (type === 'global' && globalVars) Object.assign(globalVars, patch);
        if (type === 'chat' && chatVars) Object.assign(chatVars, patch);
      },
    } : {}),
  };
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
  return { api, win, doc, storage, audioInstances, idb, promptInjections, emitTavernEvent };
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
  for (const room of brokenBfs.rooms) {
    room.exits = room.exits?.filter((exit) => exit.to !== 'winter_garden'); // isolate the fixture-only room
  }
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
  h.win.localStorage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify(stCfg));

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
  storage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify({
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
  storage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify({ enableAssetCache: false }));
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
    makeRoomMsg(0, 'gemini', 'gemini_room', '哈基米｜开心｜卧室里可比客厅安静多啦！', '\n<scene who="meta_egg" room="living_room">\nKimi｜清冷注视｜信号又串进来啦！\n</scene>'),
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

test('09. 刷新间隔跳过楼层时强化禁写剧场尾块与倒计时提示，并正确处理 regenerate 与 swipe', async () => {
  const TAIL_KEY = 'cloud_teahouse_theater_tail';
  const chatMessages = [
    { role: 'user', text: '开场推进' },
  ];
  const h = await mountRuntimeHarness({
    preview: false,
    rosterMode: 'all_four',
    chatMessages,
  });

  // 设置每 3 楼刷新一次，便于同时覆盖“再过 2 楼”和“再过 1 楼”两种倒计时文案
  h.api.getState().config.refreshEveryFloors = 3;
  h.api.reroll();

  // 第 1 AI 楼（尚未刷新过）：应注入剧场尾块规范
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  assert(
    (h.promptInjections.get(TAIL_KEY) || '').includes('<云端茶话会剧场尾块规范>'),
    '第 1 AI 楼应注入剧场尾块规范',
  );

  // 第 1 AI 楼完成输出（含剧场尾块），记录 lastRefreshAiCount=1, lastRefreshMsgId=1
  chatMessages.push({
    role: 'ai',
    text: '正文一\n<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>\n@scene living_room\n@cast claude\n@beat claude neutral "……" "hello"\n@end\n</details>',
  });
  h.emitTavernEvent('MESSAGE_RECEIVED');
  h.emitTavernEvent('GENERATION_ENDED');

  // 第 2 AI 楼生成前（aiCount=1, next=2）：跳过剧场，应禁写尾块并提示再过 2 楼
  chatMessages.push({ role: 'user', text: '继续' });
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  const skipPrompt2 = h.promptInjections.get(TAIL_KEY) || '';
  assert(skipPrompt2.includes('禁止在末尾输出 <details class="teahouse-tail">'));
  assert(skipPrompt2.includes('@scene/@end'));
  assert(skipPrompt2.includes('再过 2 楼后恢复输出茶话会小剧场'));

  // 第 2 AI 楼完成输出（无尾块）
  chatMessages.push({ role: 'ai', text: '正文二（本轮无剧场）' });
  h.emitTavernEvent('MESSAGE_RECEIVED');
  h.emitTavernEvent('GENERATION_ENDED');

  // 对第 2 AI 楼执行 swipe（ctx.chat 仍保留该楼）：应保持跳过，且提示再过 2 楼
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'swipe', {}, false);
  const swipeSkip2 = h.promptInjections.get(TAIL_KEY) || '';
  assert(swipeSkip2.includes('禁止在末尾输出 <details class="teahouse-tail">'));
  assert(swipeSkip2.includes('再过 2 楼后恢复输出茶话会小剧场'));

  // 对第 2 AI 楼执行 regenerate（SillyTavern 会先弹出该楼）：aiCount=1, latestAiId=1 -> 仍应跳过（再过 2 楼），不能反转成输出剧场
  const savedAi2 = chatMessages.pop();
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'regenerate', {}, false);
  const regenSkip2 = h.promptInjections.get(TAIL_KEY) || '';
  assert(regenSkip2.includes('禁止在末尾输出 <details class="teahouse-tail">'));
  assert(regenSkip2.includes('再过 2 楼后恢复输出茶话会小剧场'));
  chatMessages.push(savedAi2);

  // 第 3 AI 楼生成前（aiCount=2, next=3）：跳过剧场，应提示再过 1 楼（下一轮回复）恢复
  chatMessages.push({ role: 'user', text: '再继续' });
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  const skipPrompt3 = h.promptInjections.get(TAIL_KEY) || '';
  assert(skipPrompt3.includes('禁止在末尾输出 <details class="teahouse-tail">'));
  assert(skipPrompt3.includes('再过 1 楼（下一轮回复）恢复输出茶话会小剧场'));

  // 第 3 AI 楼完成输出
  chatMessages.push({ role: 'ai', text: '正文三（本轮无剧场）' });
  h.emitTavernEvent('MESSAGE_RECEIVED');
  h.emitTavernEvent('GENERATION_ENDED');

  // 第 4 AI 楼生成前（aiCount=3, next=4, 4 - 1 = 3 >= interval）：恢复注入剧场尾块规范
  chatMessages.push({ role: 'user', text: '第四回合' });
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  assert(
    (h.promptInjections.get(TAIL_KEY) || '').includes('<云端茶话会剧场尾块规范>'),
    '达到间隔第 4 楼应恢复剧场尾块规范',
  );

  // 第 4 AI 楼完成后，若对第 4 AI 楼执行 regenerate（弹出第 4 楼，aiCount=3 < lastCount=4）：仍应恢复剧场规范
  chatMessages.push({
    role: 'ai',
    text: '正文四\n<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>\n@scene living_room\n@cast claude\n@beat claude neutral "……" "again"\n@end\n</details>',
  });
  h.emitTavernEvent('MESSAGE_RECEIVED');
  h.emitTavernEvent('GENERATION_ENDED');
  chatMessages.pop();
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'regenerate', {}, false);
  assert(
    (h.promptInjections.get(TAIL_KEY) || '').includes('<云端茶话会剧场尾块规范>'),
    'regenerate 已刷新楼层时应保持注入剧场尾块规范',
  );

  // 切回 interval=2 并补回第 4 AI 楼，验证第 5 楼跳过时提示“再过 1 楼（下一轮回复）恢复”，且第 5 楼 regenerate 仍跳过
  h.api.getState().config.refreshEveryFloors = 2;
  chatMessages.push({
    role: 'ai',
    text: '正文四\n<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>\n@scene living_room\n@cast claude\n@beat claude neutral "……" "again"\n@end\n</details>',
  });
  h.emitTavernEvent('MESSAGE_RECEIVED');
  h.emitTavernEvent('GENERATION_ENDED');
  chatMessages.push({ role: 'user', text: '第五回合' });
  h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  const interval2Skip5 = h.promptInjections.get(TAIL_KEY) || '';
  assert(interval2Skip5.includes('禁止在末尾输出 <details class="teahouse-tail">'));
  assert(interval2Skip5.includes('再过 1 楼（下一轮回复）恢复输出茶话会小剧场'));

  h.api.destroy();
});

test('10. 漏写 details 的多角色尾块仍完整解析，跳过楼只进入往期', async () => {
  const chatMessages = [{ role: 'user', text: '继续' }];
  const h = await mountRuntimeHarness({ preview: false, chatMessages });
  try {
    h.api.getState().config.refreshEveryFloors = 2;
    const tail = [
      '<summary>茶话会剧场</summary>',
      '@scene who=deepseek room=living_room encounter=ds_balcony costume=常服',
      '大肥鱼｜开心｜茶桌已经收拾好了。',
      '@end',
      '@scene who=gemini room=living_room costume=常服',
      '哈基米｜开心｜我把毛毯拿过来了。',
      '@end',
      '@scene who=gpt room=living_room encounter=gpt_route costume=常服',
      '防御龙｜平静｜地图就放在这里。',
      '@end',
      '@scene who=claude room=living_room encounter=cl_tea costume=常服',
      '克劳德｜开心｜茶泡好了。',
      '@end',
      '@scene who=claude room=living_room encounter=cl_tea costume=常服',
      '克劳德｜平静｜这段未闭合，不应覆盖前面的台词。',
    ].join('\r\n');
    const receive = (text) => {
      chatMessages.push({ role: 'ai', text });
      h.emitTavernEvent('MESSAGE_RECEIVED');
      return h.api.getState();
    };
    const first = receive(`正文一\r\n${tail}`);
    assert.deepEqual(Object.keys(first.theaterState.scenes), ['deepseek', 'gemini', 'gpt', 'claude']);
    assert.equal(first.theaterState.scenes.claude.steps[0].text, '茶泡好了。');
    assert.equal(first.currentRound.placements.claude.encounterId, 'cl_tea');
    const firstKey = first.theaterState.lastFloorKey;
    const skip = receive(`正文二\r\n${tail.replace('茶泡好了。', '这句只留在往期。')}`);
    assert.equal(skip.theaterState.lastFloorKey, firstKey);
    assert.equal(skip.theaterState.scenes.claude.steps[0].text, '茶泡好了。');
    assert.equal(skip.theaterState.floorHistory[0].scenes.length, 4);
    assert.equal(skip.theaterState.floorHistory[0].scenes.find((scene) => scene.charId === 'claude').steps[0].text, '这句只留在往期。');
    const third = receive(`正文三\r\n${tail.replace('茶泡好了。', '又泡了一壶茶。')}`);
    assert.notEqual(third.theaterState.lastFloorKey, firstKey);
    assert.equal(third.theaterState.scenes.claude.steps[0].text, '又泡了一壶茶。');
  } finally {
    h.api.destroy();
  }
});

test('11. 跳过楼继续点播上次剧场；到期没写新剧场也不被默认预设覆盖', async () => {
  const chatMessages = [];
  let h = await mountRuntimeHarness({ preview: false, chatMessages });
  try {
    const { config } = h.api.getState();
    config.refreshEveryFloors = 2;
    h.storage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify(config));
    const tail = (line) => `<details class="teahouse-tail">\n@scene who=claude room=living_room encounter=cl_tea costume=常服\n克劳德｜开心｜${line}\n@end\n</details>`;
    const receive = (text) => {
      chatMessages.push({ role: 'user', text: '继续' });
      h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
      chatMessages.push({ role: 'ai', text });
      h.emitTavernEvent('MESSAGE_RECEIVED');
    };
    const playClaude = (line) => {
      const frameDoc = h.doc.getElementById('aigirls-lounge-frame').contentDocument;
      const actor = frameDoc.getElementById('lg-hotspots').children.find((btn) => btn.dataset.charId === 'claude');
      assert(actor, '克劳德应保留剧场中的客厅站位');
      actor.click();
      const { lastPlayback } = h.api.getDiagnostics().iframe;
      assert.equal(lastPlayback.source, 'tail_cache');
      assert.equal(lastPlayback.encounterId, 'cl_tea');
      frameDoc.getElementById('lg-gal').click(); // 结束打字动画，检查真正播放的台词
      assert.equal(frameDoc.getElementById('lg-text').textContent, line);
      frameDoc.getElementById('btn-exit-gal').click();
    };
    receive(`正文一\n${tail('茶泡好了。')}`);
    h.api.open();
    playClaude('茶泡好了。');
    receive('正文二，跳过');
    playClaude('茶泡好了。');
    const placements = h.api.getState().currentRound.placements;
    receive('正文三，模型漏写尾块');
    assert.equal(h.api.getState().theaterState.lastRefreshAiCount, 3);
    assert.equal(h.api.getState().currentRound.placements, placements);
    receive(`正文四，跳过但意外输出尾块\n${tail('这句只进往期。')}`);
    playClaude('茶泡好了。');
    assert.equal(h.api.getState().theaterState.floorHistory[0].scenes[0].steps[0].text, '这句只进往期。');

    const { storage } = h;
    h.api.destroy();
    h = await mountRuntimeHarness({ preview: false, chatMessages, storage });
    assert.equal(h.api.getState().config.refreshEveryFloors, 2);
    h.api.open();
    playClaude('茶泡好了。');
    receive(`正文五，生成了新剧场\n${tail('新一壶茶也泡好了。')}`);
    playClaude('新一壶茶也泡好了。');
  } finally {
    h.api.destroy();
  }
});

test('12. 删除刷新楼回退到上次真实刷新，跳过楼的往期不会被提升为当前剧情', async () => {
  const chatMessages = [];
  let h = await mountRuntimeHarness({ preview: false, chatMessages });
  const tail = (line) => `<details class="teahouse-tail">\n@scene who=claude room=living_room encounter=cl_tea costume=常服\n克劳德｜平静｜${line}\n@end\n</details>`;
  const state = () => h.api.getState().theaterState;
  const hasPrompt = () => (h.promptInjections.get('cloud_teahouse_theater_tail') || '').includes('<云端茶话会剧场尾块规范>');
  const receive = (text, due, newUser = true) => {
    if (newUser) chatMessages.push({ role: 'user', text: '继续' });
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    assert.equal(hasPrompt(), due, text);
    chatMessages.push({ role: 'ai', text });
    h.emitTavernEvent('MESSAGE_RECEIVED');
  };
  const removeEnd = (n = 1) => {
    chatMessages.splice(-n);
    h.emitTavernEvent('MESSAGE_DELETED', chatMessages.length);
  };
  try {
    const { config } = h.api.getState();
    config.refreshEveryFloors = 2;
    h.storage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify(config));
    receive(tail('第一楼。'), true);
    receive(tail('第二楼只进往期。'), false);
    receive(tail('第三楼。'), true);
    receive('第四楼。', false);
    removeEnd();
    assert.equal(state().lastRefreshAiCount, 3);
    assert.equal(hasPrompt(), false);
    receive('重写第四楼。', false, false);
    removeEnd(3); // 同时删掉回复 3、4 及中间的用户消息
    assert.equal(state().lastRefreshAiCount, 1);
    assert.equal(state().scenes.claude.steps[0].text, '第一楼。');
    assert.equal(h.api.getState().currentRound.placements.claude.encounterId, 'cl_tea');
    assert.equal(hasPrompt(), true);
    h.emitTavernEvent('MESSAGE_UPDATED'); // 删除后迟到的检查也不能把第 2 楼当刷新楼
    assert.equal(state().lastRefreshAiCount, 1);

    const { storage } = h;
    h.api.destroy();
    h = await mountRuntimeHarness({ preview: false, chatMessages, storage });
    receive(tail('补回第三楼。'), true, false);
    assert.equal(state().lastRefreshAiCount, 3);
    assert.equal(state().scenes.claude.steps[0].text, '补回第三楼。');

    // 锁定宿主先发 AFTER_COMMANDS，再发临时 MESSAGE_DELETED；不是手动删楼。
    h.emitTavernEvent('GENERATION_STARTED', 'regenerate', {}, false);
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'regenerate', {}, false);
    assert.equal(hasPrompt(), true);
    removeEnd();
    assert.equal(hasPrompt(), true);
    assert.equal(state().lastRefreshAiCount, 3);
    chatMessages.push({ role: 'ai', text: tail('重生成第三楼。') });
    h.emitTavernEvent('MESSAGE_RECEIVED');
    assert.equal(state().scenes.claude.steps[0].text, '重生成第三楼。');
    receive('第四楼仍跳过。', false);
    h.emitTavernEvent('GENERATION_STARTED', 'regenerate', {}, false);
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'regenerate', {}, false);
    assert.equal(hasPrompt(), false);
    removeEnd();
    assert.equal(hasPrompt(), false);
    chatMessages.push({ role: 'ai', text: tail('重生成第四楼也只进往期。') });
    h.emitTavernEvent('MESSAGE_RECEIVED');
    assert.equal(state().scenes.claude.steps[0].text, '重生成第三楼。');

    removeEnd();
    removeEnd(2);
    assert.equal(state().lastRefreshAiCount, 1);
    receive('第三楼漏写尾块。', true, false);
    assert.equal(state().lastRefreshAiCount, 3);
    h.api.open();
    const frameDoc = h.doc.getElementById('aigirls-lounge-frame').contentDocument;
    const clickClaude = () => frameDoc.getElementById('lg-hotspots').children.find((btn) => btn.dataset.charId === 'claude').click();
    clickClaude();
    assert.equal(h.api.getDiagnostics().iframe.galOpen, true);
    removeEnd();
    assert.equal(state().lastRefreshAiCount, 1, '即使被删刷新楼没写尾块，也要回退真实刷新记录');
    assert.equal(h.api.getDiagnostics().iframe.galOpen, false);
    assert.equal(hasPrompt(), true);

    receive(tail('可以留待休息。'), true, false);
    clickClaude();
    frameDoc.getElementById('btn-defer-rest').click();
    const lock = state().deferredRest.claude;
    assert(lock);
    removeEnd();
    assert.equal(state().deferredRest.claude, lock, '回退刷新不得清掉手动锁定的小剧场');
  } finally {
    h.api.destroy();
  }
});

test('13. 更换脚本后没有旧刷新快照时，仍能补发被删的刷新楼', async () => {
  const chatMessages = [];
  const h = await mountRuntimeHarness({ preview: false, chatMessages });
  try {
    h.api.getState().config.refreshEveryFloors = 2;
    for (let i = 1; i <= 3; i += 1) {
      chatMessages.push({ role: 'user', text: `发送 ${i}` }, { role: 'ai', text: `回复 ${i}` });
      h.emitTavernEvent('MESSAGE_RECEIVED');
    }
    const state = h.api.getState().theaterState;
    assert.equal(state.lastRefreshAiCount, 3);
    state.refreshCheckpoints = []; // 模拟旧版本只有当前刷新基准
    chatMessages.pop();
    h.emitTavernEvent('MESSAGE_DELETED', chatMessages.length);
    assert.equal(state.lastRefreshAiCount, 0);
    h.emitTavernEvent('MESSAGE_UPDATED');
    assert.equal(state.lastRefreshAiCount, 0, '不能将删除后露出的第 2 楼设为新基准');
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    const prompt = () => h.promptInjections.get('cloud_teahouse_theater_tail') || '';
    assert(prompt().includes('<云端茶话会剧场尾块规范>'));
    chatMessages.push({ role: 'ai', text: '补回第 3 楼' });
    h.emitTavernEvent('MESSAGE_RECEIVED');
    assert.equal(state.lastRefreshAiCount, 3);
    assert(prompt().includes('禁止在末尾输出'));
  } finally {
    h.api.destroy();
  }
});

test('14. 删楼回退后修改刷新间隔立即生效，异常重生成不吞手动删楼，续用旧剧场不唤醒悬浮球', async () => {
  const TAIL_KEY = 'cloud_teahouse_theater_tail';
  const chatMessages = [];
  const h = await mountRuntimeHarness({ preview: false, chatMessages });
  const tail = (line) => `<details class="teahouse-tail">\n@scene who=claude room=living_room encounter=cl_tea costume=常服\n克劳德｜平静｜${line}\n@end\n</details>`;
  const prompt = () => h.promptInjections.get(TAIL_KEY) || '';
  const state = () => h.api.getState().theaterState;
  try {
    h.api.open();
    const frameDoc = h.doc.getElementById('aigirls-lounge-frame').contentDocument;
    const setIntervalViaSettings = async (n) => {
      frameDoc.getElementById('btn-settings').click();
      frameDoc.getElementById('cfg-refreshEveryFloors').value = String(n);
      frameDoc.getElementById('btn-save-settings').click();
      await new Promise((r) => setTimeout(r, 10));
    };

    // 1) interval=4：第 1、5 楼刷新；删掉第 5、4 楼后回退到第 1 楼且 rollbackNextAiCount=5
    await setIntervalViaSettings(4);
    for (let i = 1; i <= 5; i += 1) {
      chatMessages.push({ role: 'user', text: `第 ${i} 轮` });
      h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
      chatMessages.push({ role: 'ai', text: i === 1 || i === 5 ? tail(`第 ${i} 楼。`) : `第 ${i} 楼正文` });
      h.emitTavernEvent('MESSAGE_RECEIVED');
    }
    assert.equal(state().lastRefreshAiCount, 5);
    chatMessages.splice(-4); // 删除第 4、5 轮（共 4 条消息），剩余 aiCount=3
    h.emitTavernEvent('MESSAGE_DELETED', chatMessages.length);
    assert.equal(state().lastRefreshAiCount, 1);
    assert.equal(state().rollbackNextAiCount, 5);
    assert(prompt().includes('再过 1 楼（下一轮回复）恢复输出茶话会小剧场'));

    // 将间隔改为 2：清空 rollbackNextAiCount，第 4 楼（4 - 1 = 3 >= 2）应立刻注入剧场规范
    await setIntervalViaSettings(2);
    assert.equal(state().rollbackNextAiCount, 0);
    assert(prompt().includes('<云端茶话会剧场尾块规范>'));

    // 改为 5：第 4 楼（4 - 1 = 3 < 5）应重新跳过并提示再过 2 楼恢复（第 6 楼）
    await setIntervalViaSettings(5);
    assert(prompt().includes('禁止在末尾输出'));
    assert(prompt().includes('再过 2 楼后恢复输出茶话会小剧场'));

    // 2) 到期楼漏写尾块走 carryLastTheater 时，不应把已停靠悬浮球唤醒
    await setIntervalViaSettings(2);
    const fab = h.doc.getElementById('aigirls-lounge-fab');
    fab.classList.add('docked');
    chatMessages.push({ role: 'user', text: '补第 4 轮' });
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    chatMessages.push({ role: 'ai', text: '第 4 楼漏写尾块' });
    h.emitTavernEvent('MESSAGE_RECEIVED');
    assert.equal(state().lastRefreshAiCount, 4);
    assert.equal(state().scenes.claude.steps[0].text, '第 1 楼。');
    assert.equal(fab.classList.contains('docked'), true, '续用旧剧场不应唤醒停靠中的悬浮球');

    // 3) regenerate 触发宿主临时删楼后若异常中断（未派发 ENDED/STOPPED），下一次手动删楼不得被吞掉
    h.emitTavernEvent('GENERATION_STARTED', 'regenerate', {}, false);
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'regenerate', {}, false);
    chatMessages.pop(); // 宿主临时删除第 4 楼
    h.emitTavernEvent('MESSAGE_DELETED', chatMessages.length);
    assert.equal(state().lastRefreshAiCount, 4, '重生成期间宿主临时删楼不触发回退');
    // 模拟异常中断后玩家手动再删掉第 3 楼（剩余 aiCount=2）
    chatMessages.splice(-2);
    h.emitTavernEvent('MESSAGE_DELETED', chatMessages.length);
    assert.equal(state().lastRefreshAiCount, 1, '异常中断后的手动删楼应正常回退到第 1 楼');
  } finally {
    h.api.destroy();
  }
});

test('15. 内置二楼从一楼后廊逐门往返，导航归到对应楼层', async () => {
  const h = await mountRuntimeHarness({ preview: false });
  try {
    h.api.open();
    const doc = h.doc.getElementById('aigirls-lounge-frame').contentDocument;
    const go = async (exitId, roomId, label) => {
      const exit = doc.getElementById('lg-hotspots').children.find((b) => b.dataset.exitKey?.endsWith(`:${exitId}`));
      assert(exit, `Missing exit ${exitId}`);
      assert(exit.innerHTML.includes(label));
      assert(!exit.classList.contains('locked'));
      exit.click();
      await new Promise((resolve) => setTimeout(resolve, 185));
      assert.equal(h.api.getDiagnostics().iframe.currentRoomId, roomId);
    };
    const activeFloor = () => doc.getElementById('lg-minimap').children
      .find((node) => node.classList.contains('lg-mm-floor-tabs')).children
      .find((node) => node.classList.contains('active')).textContent;
    const cfg = h.api.getState().config;
    cfg.exitPoses['corridor_back:claude_room'] = { x: 15, y: 15 };
    await go('corridor_front', 'corridor_front', '前往走廊前段');
    await go('corridor_back', 'corridor_back', '前往走廊后段');
    const oldDoor = doc.getElementById('lg-hotspots').children.find((b) => b.dataset.exitKey?.endsWith(':claude_room'));
    assert.equal(oldDoor.dataset.exitKey, 'corridor_back@v2:claude_room');
    assert.equal(Number(oldDoor.style.getPropertyValue('--exit-x')).toFixed(4), '0.7443');
    const up = doc.getElementById('lg-hotspots').children.find((b) => b.dataset.dir === 'up');
    assert(up.innerHTML.includes('↑'));
    await go('ex_back_to_stairs2f', 'stairs_2f', '上二楼');
    assert.match(activeFloor(), /二楼/);
    await go('ex_stairs_to_hall2f', 'corridor_2f', '进入二楼走廊');
    assert.equal(doc.getElementById('lg-hotspots').children.filter((b) => b.dataset.exitKey).length, 3, '未完成的门不生成热点');
    await go('ex_hall2f_to_glm', 'glm_room', '智谱卧室');
    assert.equal(h.api.getDiagnostics().iframe.bgm.desiredTrackId, 'bedroom');
    await go('ex_glm_to_hall2f', 'corridor_2f', '返回二楼走廊');
    await go('ex_hall2f_to_kimi', 'kimi_room', 'Kimi卧室');
    assert.equal(h.api.getDiagnostics().iframe.bgm.desiredTrackId, 'bedroom');
    await go('ex_kimi_to_hall2f', 'corridor_2f', '返回二楼走廊');
    await go('ex_hall2f_to_stairs', 'stairs_2f', '返回楼梯口');
    await go('ex_stairs_to_back', 'corridor_back', '下一楼');
    assert.match(activeFloor(), /一楼/);
  } finally {
    h.api.destroy();
  }
});

test('16. 导入版新增背景优先使用内置图，移动端可回退桌面图', async () => {
  const inlineMap = async (prefix = '') => {
    const bytes = await readFile(path.join(REPO_ROOT, 'rooms', prefix, '二楼楼梯口.webp'));
    return { stairs_2f: `data:image/webp;base64,${bytes.toString('base64')}` };
  };
  const desktop = await inlineMap();
  const mobile = await inlineMap('mobile');
  const source = await readFile(path.join(REPO_ROOT, 'script', 'lounge-galgame.js'), 'utf8');
  const scriptCode = source.replace('/*__INLINED_ROOM_BGS__*/{}', JSON.stringify(desktop))
    .replace('/*__INLINED_MOBILE_ROOM_BGS__*/{}', JSON.stringify(mobile));
  const h = await mountRuntimeHarness({ preview: false, compact: true, scriptCode });
  try {
    h.api.open();
    const doc = h.doc.getElementById('aigirls-lounge-frame').contentDocument;
    assert.equal(h.api.getDiagnostics().iframe.content.floorCount, 2);
    const visitStairs = () => {
      const btn = doc.getElementById('lg-minimap').children.find((node) => node.classList.contains('lg-mm-floor-tabs')).children[1];
      btn.click();
      doc.getElementById('lg-minimap').children.find((node) => node.classList.contains('lg-mm-node') && node.innerHTML.includes('二楼楼梯口')).click();
    };
    visitStairs();
    await new Promise((resolve) => setTimeout(resolve, 185));
    const img = doc.getElementById('lg-bg-img');
    assert.equal(img.src, mobile.stairs_2f);
    img.onerror();
    assert.equal(img.src, desktop.stairs_2f);
  } finally {
    h.api.destroy();
  }
});

test('17. 当前活跃 AI 娘：仅选定角色刷新站位与小剧场，未选隐藏并支持同步终端名单', async () => {
  const realChannel = await loadJson(path.join(REPO_ROOT, 'content/channel-v2.json'));
  const realPack = await loadJson(path.join(REPO_ROOT, realChannel.packPath));
  const storage = createMemoryStorage();
  storage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify({
    sfwBaseUrl: 'http://127.0.0.1:4199/',
    dlcBaseUrl: 'http://empty-dlc.local/',
    enableTailPrompt: true,
    refreshEveryFloors: 1,
  }));
  const chatMessages = [];
  const chatVars = { aigirls_active: 'dsh,zai' };
  const h = await mountRuntimeHarness({
    preview: false,
    storage,
    chatMessages,
    chatVars,
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(realChannel) };
      }
      if (url.includes(realChannel.packPath)) {
        return { ok: true, status: 200, text: async () => JSON.stringify(realPack) };
      }
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  const prompt = () => h.promptInjections.get('cloud_teahouse_theater_tail') || '';
  try {
    await new Promise((r) => setTimeout(r, 30));
    h.api.open();
    const doc = h.doc.getElementById('aigirls-lounge-frame').contentDocument;

    // 1) 默认全员活跃（6 位）
    assert.deepEqual([...h.api.getActiveCharIds()], ['deepseek', 'gemini', 'gpt', 'claude', 'glm', 'kimi']);
    assert.equal(Object.keys(h.api.getState().currentRound.placements).length, 6);
    assert.equal(doc.getElementById('btn-active-roster-pill').textContent, '活跃');

    // 2) 通过顶栏「活跃」按钮进入设置，取消勾选 deepseek / gpt / claude / kimi，仅保留 gemini + glm
    doc.getElementById('btn-active-roster-pill').click();
    const chipList = doc.getElementById('cfg-active-chars-list');
    assert.equal(chipList.children.length, 6);
    const clickChip = (cid) => {
      const chip = chipList.children.find((node) => node.dataset.charId === cid);
      assert(chip, `Missing chip for ${cid}`);
      chip.click();
    };
    clickChip('deepseek');
    clickChip('gpt');
    clickChip('claude');
    clickChip('kimi');

    assert.deepEqual([...h.api.getActiveCharIds()], ['gemini', 'glm']);
    assert.deepEqual([...h.api.getState().config.activeCharIds], ['gemini', 'glm']);
    const placedIds = Object.keys(h.api.getState().currentRound.placements).sort();
    assert.deepEqual(placedIds, ['gemini', 'glm']);
    assert.equal(doc.getElementById('btn-active-roster-pill').textContent, '活跃 2/6');
    assert.equal(doc.getElementById('lg-round-badge').textContent, '待互动 2/2');

    // 尾块注入提示词只列出活跃角色，并明确告知未选角色隐藏
    const pSub = prompt();
    const whoLines = pSub.split('\n').filter((line) => /^- who=/.test(line));
    assert.equal(whoLines.length, 2, `Expected 2 - who= lines, got ${whoLines.length}`);
    assert(whoLines.some((l) => l.includes('who=gemini(')));
    assert(whoLines.some((l) => l.includes('who=glm(')));
    assert(whoLines.every((l) => !l.includes('who=deepseek(') && !l.includes('who=gpt(') && !l.includes('who=claude(')));
    assert(pSub.includes('以下角色当前已隐藏，本轮尾块不要为她们输出 @scene'));

    // 3) 即使 AI 尾块错误输出了已隐藏角色 deepseek，也不得出现在站位或舞台中
    chatMessages.push({ role: 'user', text: '去茶话会看看' });
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    chatMessages.push({
      role: 'ai',
      text: [
        '正文回复。',
        '<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>',
        '@scene who=deepseek room=living_room costume=常服 bubble="💰 算账中"',
        '大肥鱼｜平静｜偷偷溜进来的测试台词。',
        '@end',
        '@scene who=glm room=living_room costume=常服 bubble="☕ 摸鱼喝茶"',
        '智谱｜平静｜这轮只有我和哈基米在客厅哦。',
        '@end',
        '</details>',
      ].join('\n'),
    });
    h.emitTavernEvent('MESSAGE_RECEIVED');
    const placedAfterMsg = Object.keys(h.api.getState().currentRound.placements).sort();
    assert.deepEqual(placedAfterMsg, ['gemini', 'glm']);
    assert.equal(h.api.getState().currentRound.placements.deepseek, undefined);

    // 4) 尝试关闭最后 1 位活跃角色会被拦截（至少保留 1 位）
    clickChip('gemini');
    assert.deepEqual([...h.api.getActiveCharIds()], ['glm']);
    clickChip('glm');
    assert.deepEqual([...h.api.getActiveCharIds()], ['glm']);
    assert.equal(h.api.setActiveCharIds([]).ok, false);

    // 5) 点击「同步终端」读取 chatVars.aigirls_active ('dsh,zai' -> deepseek + glm)
    doc.getElementById('btn-active-chars-sync-terminal').click();
    assert.deepEqual([...h.api.getActiveCharIds()], ['deepseek', 'glm']);
    assert.deepEqual(Object.keys(h.api.getState().currentRound.placements).sort(), ['deepseek', 'glm']);
    assert.equal(doc.getElementById('btn-active-roster-pill').textContent, '活跃 2/6');

    // 6) 点击「全员」恢复全员并清空筛选数组
    doc.getElementById('btn-active-chars-all').click();
    assert.deepEqual([...h.api.getActiveCharIds()], ['deepseek', 'gemini', 'gpt', 'claude', 'glm', 'kimi']);
    assert.deepEqual([...h.api.getState().config.activeCharIds], []);
    assert.equal(Object.keys(h.api.getState().currentRound.placements).length, 6);
    assert.equal(doc.getElementById('btn-active-roster-pill').textContent, '活跃');
  } finally {
    h.api.destroy();
  }
});

test('18. 自定义称呼：面板改名与正文口头 <ainame> 双支持，同步尾块、台词解析、美化 CSS 与删楼回退', async () => {
  const realChannel = await loadJson(path.join(REPO_ROOT, 'content/channel-v2.json'));
  const realPack = await loadJson(path.join(REPO_ROOT, realChannel.packPath));
  const storage = createMemoryStorage();
  storage.setItem('aigirls_lounge_galgame_cfg_v2_preview_kimi', JSON.stringify({
    sfwBaseUrl: 'http://127.0.0.1:4199/',
    dlcBaseUrl: 'http://empty-dlc.local/',
    enableTailPrompt: true,
    refreshEveryFloors: 1,
  }));
  const chatMessages = [];
  const chatVars = {};
  const h = await mountRuntimeHarness({
    preview: false,
    storage,
    chatMessages,
    chatVars,
    fetchImpl: async (url) => {
      if (url.includes('content/channel-v2.json')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(realChannel) };
      }
      if (url.includes(realChannel.packPath)) {
        return { ok: true, status: 200, text: async () => JSON.stringify(realPack) };
      }
      return { ok: false, status: 404, text: async () => '' };
    },
  });
  const prompt = () => h.promptInjections.get('cloud_teahouse_theater_tail') || '';
  try {
    await new Promise((r) => setTimeout(r, 30));
    h.api.open();

    // 1) 冲突校验：禁止起名成其他 AI 娘内置别名或重名
    assert.equal(h.api.setCustomNames({ gemini: { name: '大肥鱼', note: '' } }).ok, false);
    assert.equal(h.api.setCustomNames({ deepseek: { name: '团子' }, gemini: { name: '团子' } }).ok, false);

    // 2) 面板设置自定义名字：deepseek -> 小鲸
    const saveRes = h.api.setCustomNames({ deepseek: { name: '小鲸', note: '深海小鲸鱼' } });
    assert.equal(saveRes.ok, true);
    assert.equal(h.api.getCustomNames().activeNames.deepseek?.name, '小鲸');
    assert.match(String(chatVars.aigirls_names || ''), /"小鲸"/);

    // 主文档注入对话美化 CSS 覆盖规则
    const styleEl = h.doc.getElementById('aigirls-custom-names-style');
    assert(styleEl, '应注入 aigirls-custom-names-style');
    assert.match(styleEl.textContent, /content:"小鲸"!important/);

    // 尾块提示透传新名字与由来
    const p1 = prompt();
    assert.match(p1, /who=deepseek\(小鲸；原名大肥鱼\)/);
    assert.match(p1, /自定义称呼（<user>亲手所取）：deepseek→「小鲸」（原名大肥鱼，由来：深海小鲸鱼）/);

    // 3) 正文回复携带口头取名 <ainame>（gemini -> 米宝）以及使用新名字写的小剧场台词
    chatMessages.push({ role: 'user', text: '以后叫你米宝吧' });
    h.emitTavernEvent('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    chatMessages.push({
      role: 'ai',
      text: [
        '哈基米开心地蹦了起来。',
        '<ainame who="gemini" name="米宝" note="粘人小猫"></ainame>',
        '<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>',
        '@scene who=deepseek room=living_room costume=常服 bubble="🍚 新名字很顺口"',
        '小鲸｜开心｜既然你都叫我小鲸了，这碗热饭分你一半。',
        '@end',
        '@scene who=gemini room=living_room costume=常服 bubble="✨ 有专属名字啦"',
        '米宝｜兴奋｜米宝这个名字我记住啦！',
        '@end',
        '</details>',
      ].join('\n'),
    });
    h.emitTavernEvent('MESSAGE_RECEIVED');

    const afterVerbal = h.api.getCustomNames().activeNames;
    assert.equal(afterVerbal.deepseek?.name, '小鲸');
    assert.equal(afterVerbal.gemini?.name, '米宝');
    assert.equal(afterVerbal.gemini?.source, 'chat');
    assert.match(String(chatVars.aigirls_names || ''), /"米宝"/);
    assert.match(h.doc.getElementById('aigirls-custom-names-style').textContent, /content:"米宝"!important/);

    // 新名字写的台词应被正确解析入场景缓存
    const dsScene = h.api.getState().theaterState.scenes?.deepseek;
    assert(dsScene && dsScene.steps.length >= 1, '小鲸台词应成功解析');
    assert.equal(dsScene.steps[0].charId, 'deepseek');
    const gmScene = h.api.getState().theaterState.scenes?.gemini;
    assert(gmScene && gmScene.steps.length >= 1, '米宝台词应成功解析');
    assert.equal(gmScene.steps[0].charId, 'gemini');

    // 4) 删除包含 <ainame> 的楼层后，口头取名自动回退，面板取名保持不变
    chatMessages.pop();
    h.emitTavernEvent('MESSAGE_DELETED');
    const afterDelete = h.api.getCustomNames().activeNames;
    assert.equal(afterDelete.deepseek?.name, '小鲸', '面板设置的名字应保留');
    assert.equal(afterDelete.gemini, undefined, '删楼后口头取名应自动回退默认');
  } finally {
    h.api.destroy();
  }
});
