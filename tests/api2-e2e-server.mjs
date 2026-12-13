import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const FIXTURE_ROOT = path.join(HERE, 'fixtures', 'api2');
const PORT = Number(process.env.API2_TEST_PORT || 4199);

let activeChannelRev = 'r1001-demo-a';
let activeChannelMode = 'v2'; // 'v2' | 'future'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

const PREVIEW_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>云端茶话会 API 2 实测预览</title>
  <style>html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0d0f17; }</style>
</head>
<body>
  <script>
    window.__testAudios = [];
    const NativeAudio = window.Audio;
    window.Audio = function(...args) {
      const a = new NativeAudio(...args);
      window.__testAudios.push(a);
      return a;
    };
    window.__AIGIRLS_LOUNGE_PREVIEW__ = true;
    window.__AIGIRLS_LOUNGE_PREVIEW_OPTIONS__ = {
      assetBase: location.origin + '/',
      dlcAssetBase: location.origin + '/dlc/',
      rosterMode: 'all_encounters_showcase',
      developer: true
    };
  </script>
  <script src="/script/lounge-galgame.js"></script>
  <div id="__test_probe_hud" style="position:fixed;right:4px;bottom:4px;z-index:2147483647;background:rgba(0,0,0,0.75);color:#86efac;font:10px/1.2 monospace;padding:4px 6px;border-radius:4px;pointer-events:none;max-width:460px;word-break:break-all;"></div>
  <script>
    (function() {
      const params = new URLSearchParams(location.search);
      if (params.get('seed_history') === '1') {
        const api = window.__AIGIRLS_LOUNGE_GALGAME_V1__;
        if (api && api.recordFloorHistoryFromText) {
          api.recordFloorHistoryFromText(
            '第一层冒险正文。<details class="teahouse-tail"><summary>茶话会小剧场</summary>\\n<scene who="deepseek" room="living_room" bubble="💬 第一层茶话会">\\n大肥鱼｜开心｜欢迎回顾第一层小剧场记录！\\n</scene>\\n</details>',
            { msgId: 10, floorNumber: 11, swipeId: 0 }
          );
          api.recordFloorHistoryFromText(
            '第二层冒险正文。<details class="teahouse-tail"><summary>茶话会小剧场</summary>\\n<scene who="gemini" room="gemini_room" bubble="💬 第二层星辰信笺">\\n哈基米｜兴奋｜这是第十二层的历史剧场回放演示喵！\\n</scene>\\n</details>',
            { msgId: 11, floorNumber: 12, swipeId: 0 }
          );
          api.getState().currentRound.triggered.clear();
          api.ui.refresh();
        }
      }
      const hud = document.getElementById('__test_probe_hud');
      setInterval(() => {
        const api = window.__AIGIRLS_LOUNGE_GALGAME_V1__;
        const diag = api?.getDiagnostics?.() || {};
        const playing = window.__testAudios.filter((a) => a.src);
        const topPlaying = playing.find((a) => !a.paused) || playing[playing.length - 1] || null;
        const app = document.getElementById('lg-app');
        const roundBadge = document.getElementById('lg-round-badge');
        const histBtn = document.getElementById('btn-floor-history');
        hud.textContent = JSON.stringify({
          rev: diag.content?.sfwRevision,
          api: diag.engineApi,
          room: diag.currentRoomId,
          galOpen: diag.galOpen,
          readOnly: diag.historyReadOnly,
          triggeredSize: api?.getState?.()?.currentRound?.triggered?.size ?? -1,
          floorHistory: diag.floorHistoryCount,
          bgmDesired: diag.bgm?.desiredTrackId,
          bgmPaused: diag.bgm?.paused,
          bgmTime: diag.bgm?.currentTime,
          bgmSrc: (diag.bgm?.loadedSrc || '').split('/').pop(),
          rawAudioCount: playing.length,
          rawTime: topPlaying ? Number((topPlaying.currentTime || 0).toFixed(2)) : 0,
          rawPaused: topPlaying ? Boolean(topPlaying.paused) : true,
          overflowX: app ? app.scrollWidth > app.clientWidth : false,
          badgeHistOverlap: (roundBadge && histBtn) ? (roundBadge.getBoundingClientRect().right > histBtn.getBoundingClientRect().left + 1) : false
        });
      }, 200);
    })();
  </script>
</body>
</html>
`;

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const p = decodeURIComponent(u.pathname);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  if (p === '/__set_channel') {
    const rev = u.searchParams.get('rev') || '';
    const mode = u.searchParams.get('mode') || 'v2';
    if (rev === 'r1001-demo-a' || rev === 'r1002-demo-b') activeChannelRev = rev;
    if (mode === 'v2' || mode === 'future') activeChannelMode = mode;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, activeChannelRev, activeChannelMode }));
    return;
  }

  if (p === '/' || p === '/preview-api2.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PREVIEW_HTML);
    return;
  }

  if (p.startsWith('/dlc/')) {
    res.writeHead(404);
    res.end('DLC unpublished in demo');
    return;
  }

  if (p === '/content/channel-v2.json') {
    const ch = {
      schemaVersion: 1,
      packId: 'cloud-teahouse',
      revision: activeChannelMode === 'future' ? 'r9999-future' : activeChannelRev,
      minEngineApi: activeChannelMode === 'future' ? 3 : 2,
      packPath: activeChannelMode === 'future'
        ? 'content/packs/r9999-future/pack.json'
        : `content/packs/${activeChannelRev}/pack.json`,
      revisions: [
        ...(activeChannelMode === 'future' ? [{ revision: 'r9999-future', label: '未来API3', minEngineApi: 3, packPath: 'content/packs/r9999-future/pack.json' }] : []),
        { revision: 'r1002-demo-b', label: 'Fixture B · 星纱礼裙与二楼曲目', minEngineApi: 2, packPath: 'content/packs/r1002-demo-b/pack.json' },
        { revision: 'r1001-demo-a', label: 'Fixture A · 二楼花园与智谱入住', minEngineApi: 2, packPath: 'content/packs/r1001-demo-a/pack.json' },
      ],
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(ch, null, 2));
    return;
  }

  const cleanRel = p.replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..')) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  const candidatePaths = [
    path.join(FIXTURE_ROOT, ...cleanRel.split('/')),
    path.join(REPO_ROOT, ...cleanRel.split('/')),
  ];

  for (const full of candidatePaths) {
    const st = await stat(full).catch(() => null);
    if (!st || !st.isFile()) continue;
    const ext = path.extname(full).toLowerCase();
    const ct = MIME[ext] || 'application/octet-stream';
    const data = await readFile(full);
    res.writeHead(200, { 'Content-Type': ct, 'Content-Length': data.length });
    res.end(data);
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`API2_E2E_READY http://127.0.0.1:${PORT}/preview-api2.html`);
});
