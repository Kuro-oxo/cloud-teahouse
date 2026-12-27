/*!
 * 云端茶话会 · 公寓探索 & Galgame 剧情演出脚本（v1.0.0 公开正式发布第一版）
 * ------------------------------------------------------------------
 * 支持：
 * 1. 公寓多场景探索：客厅 -> 走廊前段 -> 走廊后段（4扇卧室门精确对位）-> 哈基米卧室
 * 2. 每次生成后最多 6 位 AI 娘自动刷新至公寓不同位置等待点击触发（首轮默认哈基米在卧室软垫等你）
 * 3. 哈基米专属透明立绘体系：软垫坐姿小立绘 + 8套透明半身表情差分 + 深夜横向安睡CG
 * 4. 商业级 Galgame 演出指令：@cam 推拉镜头、@fx 角色动作、@mood_light 关灯星尘氛围、@cg 全屏事件CG、@choice 分支续演
 * 5. 三种生成模式：酒馆主 API / 独立额外 OpenAI 兼容 API / 离线演示模式
 * 6. 内置【📐 调坐姿位置】可视化拖拽缩放器 +【⚙ 设置 / 素材】面板
 */
(function () {
  'use strict';

  const IS_PREVIEW = Boolean(window.__AIGIRLS_LOUNGE_PREVIEW__);
  const PREVIEW_OPTIONS = window.__AIGIRLS_LOUNGE_PREVIEW_OPTIONS__ || {};
  const IS_DEV = IS_PREVIEW && PREVIEW_OPTIONS.developer !== false;
  const HOST_WIN = (() => {
    let cur = window;
    if (!IS_PREVIEW) {
      for (let i = 0; i < 8; i++) {
        try {
          if (!cur.parent || cur.parent === cur) break;
          void cur.parent.document;
          cur = cur.parent;
        } catch {
          break;
        }
      }
    }
    return cur;
  })();
  const INSTANCE_KEY = '__AIGIRLS_LOUNGE_GALGAME_V1__';
  if (HOST_WIN[INSTANCE_KEY]) {
    try { HOST_WIN[INSTANCE_KEY].destroy?.(); } catch {}
  }

  const STORAGE_KEY = PREVIEW_OPTIONS.storageKey || (PREVIEW_OPTIONS.frame ? 'aigirls_lounge_mobile_preview_v1' : 'aigirls_lounge_galgame_cfg_v2');
  const MANIFEST_CACHE_KEY = 'aigirls_lounge_manifest_cache_v2';
  const CONTENT_SNAPSHOT_PREFIX = 'aigirls_lounge_content_pack_v1:';
  const CONTENT_CHECK_META_KEY = 'aigirls_lounge_content_check_v1';
  const THEATER_STATE_PREFIX = 'aigirls_lounge_theater_v1:';
  const TAIL_PROMPT_ID = 'cloud_teahouse_theater_tail';
  const ITEM_DROP_PROMPT_ID = 'cloud_teahouse_item_drop_story';
  const SCRIPT_VERSION = '1.2.0';
  const ENGINE_API = 3;
  const AUTO_UPDATE_TTL_MS = 24 * 60 * 60 * 1000;
  const CONTENT_RETRY_TTL_MS = 15 * 1000;
  const CONTENT_SCHEMA_VERSION = 1;
  const MAX_ROUND_ACTORS = 6;
  const MAX_REFRESH_CHECKPOINTS = 6;
  const AIGIRLS_TALK_FREQ_KEY = 'aigirls_talk_freq';
  const AIGIRLS_ACTIVE_KEY = 'aigirls_active';
  const AIGIRLS_NAMES_KEY = 'aigirls_names';
  const AIGIRLS_NAMES_STYLE_ID = 'aigirls-custom-names-style';
  const AIGIRLS_BEAUTY_STORAGE_KEY = 'destined-poem:aigirls:beauty:v1';
  const AIGIRLS_FREQ_LABELS = { minimal: '超轻（多开兼容）', low: '低', medium: '中', high: '高' };

  function sanitizeActiveCharIds(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      const id = String(item ?? '').trim().toLowerCase();
      if (!id || !/^[a-z0-9_]+$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  function normalizeAigirlsTalkFreq(value, fallback = '') {
    const raw = String(value ?? '').trim().toLowerCase();
    if (/^(minimal|ultra|ultra[-_]?light|0|超轻|超轻量|超轻量版|静音|静默)$/.test(raw)) return 'minimal';
    if (/^(low|低|1)$/.test(raw)) return 'low';
    if (/^(high|高)$/.test(raw)) return 'high';
    if (/^(medium|mid|中|2|3)$/.test(raw)) return 'medium';
    return fallback;
  }
  const DEFAULT_SFW_BASE = 'https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse/main/';
  const DEFAULT_DLC_BASE = 'https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse-dlc/main/';
  const DEFAULT_ASSET_PREFIX = IS_PREVIEW ? '../新建文件夹/' : DEFAULT_SFW_BASE;
  const INLINED_ROOM_BGS = /*__INLINED_ROOM_BGS__*/{};
  const INLINED_MOBILE_ROOM_BGS = /*__INLINED_MOBILE_ROOM_BGS__*/{};
  const INLINED_ASSETS = /*__INLINED_ASSETS__*/{};
  let config = null;

  function getEffectiveRepoBaseUrl(repoKey, modeOverride = '') {
    const isDlc = repoKey === 'dlc';
    const mode = modeOverride || config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const configured = String(isDlc ? (config?.dlcBaseUrl || '') : (config?.sfwBaseUrl || '')).trim();
    const defRemote = isDlc ? DEFAULT_DLC_BASE : DEFAULT_SFW_BASE;
    if (mode === 'local') {
      if (configured && configured !== defRemote) return configured;
      if (!isDlc && PREVIEW_OPTIONS.assetBase) return String(PREVIEW_OPTIONS.assetBase);
      if (isDlc && PREVIEW_OPTIONS.dlcAssetBase) return String(PREVIEW_OPTIONS.dlcAssetBase);
      return isDlc ? '../repos/cloud-teahouse-dlc/' : '../repos/cloud-teahouse/';
    }
    return configured || defRemote;
  }

  function joinAssetUrl(base, relPath) {
    const cleanBase = String(base || '').trim();
    if (!cleanBase || !relPath) return '';
    const prefix = cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`;
    const encoded = String(relPath).replace(/^\/+/, '').split('/').map((seg) => encodeURIComponent(seg)).join('/');
    return `${prefix}${encoded}`;
  }

  function isDlcAllowed() {
    return Boolean(config?.enableDlc);
  }

  function normalizePathKey(p) {
    return String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
  }

  function stemOf(p) {
    const clean = String(p || '').trim().replace(/\\/g, '/');
    const name = clean.slice(clean.lastIndexOf('/') + 1);
    const dot = name.lastIndexOf('.');
    return (dot > 0 ? name.slice(0, dot) : name).toLowerCase();
  }

  let activeRegistry = null;

  function normalizeStageCharId(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t) return '';
    if (t === 'ds' || t === 'deepseek' || t === 'dsh') return 'deepseek';
    if (t === 'gemini' || t === 'gm' || t === 'agy') return 'gemini';
    if (t === 'gpt' || t === 'codex') return 'gpt';
    if (t === 'claude' || t === 'cl' || t === 'cc') return 'claude';
    const regChars = activeRegistry?.characters;
    if (regChars) {
      if (regChars[t]) return t;
      for (const ch of Object.values(regChars)) {
        if (ch.id === t || String(ch.name || '').toLowerCase() === t || String(ch.realName || '').toLowerCase() === t || (Array.isArray(ch.alias) && ch.alias.some((a) => String(a).toLowerCase() === t))) {
          return ch.id;
        }
      }
    }
    return '';
  }

  const BUILTIN_MANIFEST_TUPLES = {
    sfw: [
      ["sprites/encounters/claude/克借阅.webp","克借阅.png"],
      ["rooms/克劳德卧室.webp","克劳德卧室.png","rooms/mobile/克劳德卧室.webp"],
      ["sprites/encounters/claude/克客厅翻书.webp","克客厅翻书.png"],
      ["sprites/encounters/claude/克睡衣.webp","克睡衣.png"],
      ["sprites/encounters/claude/克赏花.webp","克赏花.png"],
      ["sprites/encounters/claude/克递茶.webp","克递茶.png"],
      ["sprites/gemini-bust/半身兴奋.webp","半身兴奋.png"],
      ["sprites/gemini-bust/半身动情.webp","半身动情.png"],
      ["sprites/gemini-bust/半身哈气.webp","半身哈气.png"],
      ["sprites/gemini-bust/半身委屈.webp","半身委屈.png"],
      ["sprites/gemini-bust/半身害羞.webp","半身害羞.png"],
      ["sprites/gemini-bust/半身开心.webp","半身开心.png"],
      ["sprites/gemini-bust/半身疑惑.webp","半身疑惑.png"],
      ["sprites/半身立绘/claude/常服/兴奋.webp","半身立绘/claude/常服/兴奋.png"],
      ["sprites/半身立绘/claude/常服/委屈.webp","半身立绘/claude/常服/委屈.png"],
      ["sprites/半身立绘/claude/常服/害羞.webp","半身立绘/claude/常服/害羞.png"],
      ["sprites/半身立绘/claude/常服/平静.webp","半身立绘/claude/常服/平静.png"],
      ["sprites/半身立绘/claude/常服/开心.webp","半身立绘/claude/常服/开心.png"],
      ["sprites/半身立绘/claude/常服/惊讶.webp","半身立绘/claude/常服/惊讶.png"],
      ["sprites/半身立绘/claude/常服/担忧.webp","半身立绘/claude/常服/担忧.png"],
      ["sprites/半身立绘/claude/常服/无语.webp","半身立绘/claude/常服/无语.png"],
      ["sprites/半身立绘/claude/常服/生气.webp","半身立绘/claude/常服/生气.png"],
      ["sprites/半身立绘/claude/常服/疑惑.webp","半身立绘/claude/常服/疑惑.png"],
      ["sprites/半身立绘/claude/睡衣/困倦.webp","半身立绘/claude/睡衣/困倦.png"],
      ["sprites/半身立绘/claude/睡衣/委屈.webp","半身立绘/claude/睡衣/委屈.png"],
      ["sprites/半身立绘/claude/睡衣/安心.webp","半身立绘/claude/睡衣/安心.png"],
      ["sprites/半身立绘/claude/睡衣/害羞.webp","半身立绘/claude/睡衣/害羞.png"],
      ["sprites/半身立绘/claude/睡衣/平静.webp","半身立绘/claude/睡衣/平静.png"],
      ["sprites/半身立绘/claude/睡衣/开心.webp","半身立绘/claude/睡衣/开心.png"],
      ["sprites/半身立绘/claude/睡衣/疑惑.webp","半身立绘/claude/睡衣/疑惑.png"],
      ["sprites/半身立绘/ds/常服/兴奋.webp","半身立绘/ds/常服/兴奋.png"],
      ["sprites/半身立绘/ds/常服/委屈.webp","半身立绘/ds/常服/委屈.png"],
      ["sprites/半身立绘/ds/常服/害羞.webp","半身立绘/ds/常服/害羞.png"],
      ["sprites/半身立绘/ds/常服/平静.webp","半身立绘/ds/常服/平静.png"],
      ["sprites/半身立绘/ds/常服/开心.webp","半身立绘/ds/常服/开心.png"],
      ["sprites/半身立绘/ds/常服/惊讶.webp","半身立绘/ds/常服/惊讶.png"],
      ["sprites/半身立绘/ds/常服/担忧.webp","半身立绘/ds/常服/担忧.png"],
      ["sprites/半身立绘/ds/常服/无语.webp","半身立绘/ds/常服/无语.png"],
      ["sprites/半身立绘/ds/常服/生气.webp","半身立绘/ds/常服/生气.png"],
      ["sprites/半身立绘/ds/常服/疑惑.webp","半身立绘/ds/常服/疑惑.png"],
      ["sprites/半身立绘/ds/睡衣/困倦.webp","半身立绘/ds/睡衣/困倦.png"],
      ["sprites/半身立绘/ds/睡衣/委屈.webp","半身立绘/ds/睡衣/委屈.png"],
      ["sprites/半身立绘/ds/睡衣/安心.webp","半身立绘/ds/睡衣/安心.png"],
      ["sprites/半身立绘/ds/睡衣/害羞.webp","半身立绘/ds/睡衣/害羞.png"],
      ["sprites/半身立绘/ds/睡衣/平静.webp","半身立绘/ds/睡衣/平静.png"],
      ["sprites/半身立绘/ds/睡衣/开心.webp","半身立绘/ds/睡衣/开心.png"],
      ["sprites/半身立绘/ds/睡衣/疑惑.webp","半身立绘/ds/睡衣/疑惑.png"],
      ["sprites/半身立绘/gemini/常服/兴奋.webp","半身立绘/gemini/常服/兴奋.png"],
      ["sprites/半身立绘/gemini/常服/委屈.webp","半身立绘/gemini/常服/委屈.png"],
      ["sprites/半身立绘/gemini/常服/害羞.webp","半身立绘/gemini/常服/害羞.png"],
      ["sprites/半身立绘/gemini/常服/平静.webp","半身立绘/gemini/常服/平静.png"],
      ["sprites/半身立绘/gemini/常服/开心.webp","半身立绘/gemini/常服/开心.png"],
      ["sprites/半身立绘/gemini/常服/惊讶.webp","半身立绘/gemini/常服/惊讶.png"],
      ["sprites/半身立绘/gemini/常服/担心.webp","半身立绘/gemini/常服/担心.png"],
      ["sprites/半身立绘/gemini/常服/无语.webp","半身立绘/gemini/常服/无语.png"],
      ["sprites/半身立绘/gemini/常服/生气.webp","半身立绘/gemini/常服/生气.png"],
      ["sprites/半身立绘/gemini/常服/疑惑.webp","半身立绘/gemini/常服/疑惑.png"],
      ["sprites/半身立绘/gemini/睡衣/困倦.webp","半身立绘/gemini/睡衣/困倦.png"],
      ["sprites/半身立绘/gemini/睡衣/委屈.webp","半身立绘/gemini/睡衣/委屈.png"],
      ["sprites/半身立绘/gemini/睡衣/安心.webp","半身立绘/gemini/睡衣/安心.png"],
      ["sprites/半身立绘/gemini/睡衣/害羞.webp","半身立绘/gemini/睡衣/害羞.png"],
      ["sprites/半身立绘/gemini/睡衣/平静.webp","半身立绘/gemini/睡衣/平静.png"],
      ["sprites/半身立绘/gemini/睡衣/开心.webp","半身立绘/gemini/睡衣/开心.png"],
      ["sprites/半身立绘/gemini/睡衣/疑惑.webp","半身立绘/gemini/睡衣/疑惑.png"],
      ["sprites/半身立绘/gpt/常服/兴奋.webp","半身立绘/gpt/常服/兴奋.png"],
      ["sprites/半身立绘/gpt/常服/委屈.webp","半身立绘/gpt/常服/委屈.png"],
      ["sprites/半身立绘/gpt/常服/害羞.webp","半身立绘/gpt/常服/害羞.png"],
      ["sprites/半身立绘/gpt/常服/平静.webp","半身立绘/gpt/常服/平静.png"],
      ["sprites/半身立绘/gpt/常服/开心.webp","半身立绘/gpt/常服/开心.png"],
      ["sprites/半身立绘/gpt/常服/惊讶.webp","半身立绘/gpt/常服/惊讶.png"],
      ["sprites/半身立绘/gpt/常服/担忧.webp","半身立绘/gpt/常服/担忧.png"],
      ["sprites/半身立绘/gpt/常服/无语.webp","半身立绘/gpt/常服/无语.png"],
      ["sprites/半身立绘/gpt/常服/生气.webp","半身立绘/gpt/常服/生气.png"],
      ["sprites/半身立绘/gpt/常服/疑惑.webp","半身立绘/gpt/常服/疑惑.png"],
      ["sprites/半身立绘/gpt/睡衣/困倦.webp","半身立绘/gpt/睡衣/困倦.png"],
      ["sprites/半身立绘/gpt/睡衣/委屈.webp","半身立绘/gpt/睡衣/委屈.png"],
      ["sprites/半身立绘/gpt/睡衣/安心.webp","半身立绘/gpt/睡衣/安心.png"],
      ["sprites/半身立绘/gpt/睡衣/害羞.webp","半身立绘/gpt/睡衣/害羞.png"],
      ["sprites/半身立绘/gpt/睡衣/平静.webp","半身立绘/gpt/睡衣/平静.png"],
      ["sprites/半身立绘/gpt/睡衣/开心.webp","半身立绘/gpt/睡衣/开心.png"],
      ["sprites/半身立绘/gpt/睡衣/疑惑.webp","半身立绘/gpt/睡衣/疑惑.png"],
      ["sprites/gemini-bust/半身通常.webp","半身通常.png"],
      ["rooms/哈基米卧室.webp","哈基米卧室.png","rooms/mobile/哈基米卧室.webp"],
      ["sprites/encounters/gemini/哈基米坐姿.webp","哈基米坐姿.png"],
      ["sprites/encounters/gemini/基米招手.webp","基米招手.png"],
      ["sprites/encounters/gemini/基米拿信.webp","基米拿信.png"],
      ["sprites/encounters/gemini/基米捡东西.webp","基米捡东西.png"],
      ["sprites/encounters/gemini/基米毛线球.webp","基米毛线球.png"],
      ["sprites/encounters/gemini/基米看地图.webp","基米看地图.png"],
      ["sprites/encounters/gemini/基米研究.webp","基米研究.png"],
      ["rooms/客厅.webp","客厅.png","rooms/mobile/客厅.webp"],
      ["rooms/工坊.webp","工坊.png","rooms/mobile/工坊.webp"],
      ["sprites/encounters/claude/工坊克.webp","工坊克.png"],
      ["rooms/浴室厕所.webp","浴室厕所.png","rooms/mobile/浴室厕所.webp"],
      ["rooms/玩家卧室.webp","玩家卧室.png","rooms/mobile/玩家卧室.webp"],
      ["sprites/encounters/claude/玩家房间克.webp","玩家房间克.png"],
      ["rooms/肥鱼卧室.webp","肥鱼卧室.png","rooms/mobile/肥鱼卧室.webp"],
      ["sprites/encounters/ds/肥鱼宕机.webp","肥鱼宕机.png"],
      ["sprites/encounters/ds/肥鱼沙发.webp","肥鱼沙发.png"],
      ["sprites/encounters/ds/肥鱼玩家卧室.webp","肥鱼玩家卧室.png"],
      ["sprites/encounters/ds/肥鱼睡衣.webp","肥鱼睡衣.png"],
      ["sprites/encounters/ds/肥鱼走廊.webp","肥鱼走廊.png"],
      ["sprites/encounters/ds/肥鱼阳台.webp","肥鱼阳台.png"],
      ["sprites/encounters/ds/肥鱼饭碗.webp","肥鱼饭碗.png"],
      ["rooms/走廊前段.webp","走廊前段.png","rooms/mobile/走廊前段.webp"],
      ["rooms/走廊后段.webp","走廊后段.png","rooms/mobile/走廊后段.webp"],
      ["rooms/走廊后段-楼梯版.webp","走廊后段-楼梯版.png","rooms/mobile/走廊后段-楼梯版.webp"],
      ["rooms/二楼楼梯口.webp","二楼楼梯口.png","rooms/mobile/二楼楼梯口.webp"],
      ["rooms/二楼走廊.webp","二楼走廊.png","rooms/mobile/二楼走廊.webp"],
      ["rooms/智谱卧室.webp","智谱卧室.png","rooms/mobile/智谱卧室.webp"],
      ["rooms/Kimi卧室.webp","Kimi卧室.png","rooms/mobile/Kimi卧室.webp"],
      ["sprites/encounters/gpt/龙医疗包.webp","龙医疗包.png"],
      ["rooms/龙卧室.webp","龙卧室.png","rooms/mobile/龙卧室.webp"],
      ["sprites/encounters/gpt/龙工坊.webp","龙工坊.png"],
      ["sprites/encounters/gpt/龙气泡.webp","龙气泡.png"],
      ["sprites/encounters/gpt/龙睡衣.webp","龙睡衣.png"],
      ["sprites/encounters/gpt/龙纸条.webp","龙纸条.png"],
      ["sprites/encounters/gpt/龙软毯.webp","龙软毯.png"],
      ["sprites/encounters/gpt/龙邀请.webp","龙邀请.png"],
      ["audio/lounge.mp3","audio/lounge.mp3"],
      ["audio/bedroom.mp3","audio/bedroom.mp3"],
      ["audio/bathroom.mp3","audio/bathroom.mp3"],
      ["audio/workshop.mp3","audio/workshop.mp3"],
      ["audio/meta_egg.mp3","audio/meta_egg.mp3"],
      ["sprites/ui/fab-orb.webp","云端茶话会悬浮球.png"],
      ["sprites/半身立绘/meta/meta全身.webp","半身立绘/meta/meta全身.png"],
      ["sprites/半身立绘/meta/grok1.webp","半身立绘/meta/grok1.png"],
      ["sprites/半身立绘/meta/grok2.webp","半身立绘/meta/grok2.png"],
      ["sprites/半身立绘/meta/qwen1.webp","半身立绘/meta/qwen1.png"],
      ["sprites/半身立绘/meta/qwen2.webp","半身立绘/meta/qwen2.png"],
      ["sprites/半身立绘/meta/kimi1.webp","半身立绘/meta/kimi1.png"],
      ["sprites/半身立绘/meta/kimi2.webp","半身立绘/meta/kimi2.png"],
      ["sprites/半身立绘/meta/seed1.webp","半身立绘/meta/seed1.png"],
      ["sprites/半身立绘/meta/seed2.webp","半身立绘/meta/seed2.png"],
      ["sprites/半身立绘/meta/minimax1.webp","半身立绘/meta/minimax1.png"],
      ["sprites/半身立绘/meta/minimax2.webp","半身立绘/meta/minimax2.png"],
      ["sprites/半身立绘/meta/doubao1.webp","半身立绘/meta/doubao1.png"],
      ["sprites/半身立绘/meta/doubao2.webp","半身立绘/meta/doubao2.png"],
    ],
    dlc: [
      ["cg/cg.webp","cg.png"],
      ["cg/浴室cg.webp","nsfw/浴室cg.png"],
      ["sprites/ds-bath/肥鱼半身动情.webp","nsfw/肥鱼半身动情.png"],
      ["sprites/ds-bath/肥鱼半身嫌弃.webp","nsfw/肥鱼半身嫌弃.png"],
      ["sprites/ds-bath/肥鱼半身害羞.webp","nsfw/肥鱼半身害羞.png"],
      ["sprites/ds-bath/肥鱼半身惊讶.webp","nsfw/肥鱼半身惊讶.png"],
      ["sprites/ds-bath/肥鱼半身生气.webp","nsfw/肥鱼半身生气.png"],
      ["sprites/ds-bath/肥鱼半身疑惑.webp","nsfw/肥鱼半身疑惑.png"],
      ["sprites/encounters/claude/克洗澡.webp","克洗澡.png"],
      ["sprites/半身立绘/claude/裸体/害羞.webp","半身立绘/claude/裸体/害羞.png"],
      ["sprites/半身立绘/claude/裸体/平静.webp","半身立绘/claude/裸体/平静.png"],
      ["sprites/半身立绘/claude/裸体/惊讶.webp","半身立绘/claude/裸体/惊讶.png"],
      ["sprites/半身立绘/claude/裸体/放松.webp","半身立绘/claude/裸体/放松.png"],
      ["sprites/半身立绘/claude/裸体/生气.webp","半身立绘/claude/裸体/生气.png"],
      ["sprites/半身立绘/claude/裸体/疑惑.webp","半身立绘/claude/裸体/疑惑.png"],
      ["sprites/半身立绘/ds/裸体/害羞.webp","半身立绘/ds/裸体/害羞.png"],
      ["sprites/半身立绘/ds/裸体/平静.webp","半身立绘/ds/裸体/平静.png"],
      ["sprites/半身立绘/ds/裸体/惊讶.webp","半身立绘/ds/裸体/惊讶.png"],
      ["sprites/半身立绘/ds/裸体/放松.webp","半身立绘/ds/裸体/放松.png"],
      ["sprites/半身立绘/ds/裸体/生气.webp","半身立绘/ds/裸体/生气.png"],
      ["sprites/半身立绘/ds/裸体/疑惑.webp","半身立绘/ds/裸体/疑惑.png"],
      ["sprites/半身立绘/gemini/裸体/害羞.webp","半身立绘/gemini/裸体/害羞.png"],
      ["sprites/半身立绘/gemini/裸体/平静.webp","半身立绘/gemini/裸体/平静.png"],
      ["sprites/半身立绘/gemini/裸体/惊讶.webp","半身立绘/gemini/裸体/惊讶.png"],
      ["sprites/半身立绘/gemini/裸体/放松.webp","半身立绘/gemini/裸体/放松.png"],
      ["sprites/半身立绘/gemini/裸体/生气.webp","半身立绘/gemini/裸体/生气.png"],
      ["sprites/半身立绘/gemini/裸体/疑惑.webp","半身立绘/gemini/裸体/疑惑.png"],
      ["sprites/半身立绘/gpt/裸体/害羞.webp","半身立绘/gpt/裸体/害羞.png"],
      ["sprites/半身立绘/gpt/裸体/平静.webp","半身立绘/gpt/裸体/平静.png"],
      ["sprites/半身立绘/gpt/裸体/惊讶.webp","半身立绘/gpt/裸体/惊讶.png"],
      ["sprites/半身立绘/gpt/裸体/放松.webp","半身立绘/gpt/裸体/放松.png"],
      ["sprites/半身立绘/gpt/裸体/生气.webp","半身立绘/gpt/裸体/生气.png"],
      ["sprites/半身立绘/gpt/裸体/疑惑.webp","半身立绘/gpt/裸体/疑惑.png"],
      ["sprites/encounters/gemini/基米洗澡.webp","基米洗澡.png"],
      ["sprites/encounters/ds/肥鱼淋浴.webp","肥鱼淋浴.png"],
      ["sprites/encounters/gpt/龙洗澡.webp","龙洗澡.png"],
    ],
  };

  const ROOM_ASSET_SOURCES = {
    living_room: '客厅.png',
    corridor_front: '走廊前段.png',
    workshop: '工坊.png',
    player_room: '玩家卧室.png',
    bathroom: '浴室厕所.png',
    corridor_back: '走廊后段-楼梯版.png',
    stairs_2f: '二楼楼梯口.png',
    corridor_2f: '二楼走廊.png',
    glm_room: '智谱卧室.png',
    kimi_room: 'Kimi卧室.png',
    gemini_room: '哈基米卧室.png',
    deepseek_room: '肥鱼卧室.png',
    gpt_room: '龙卧室.png',
    claude_room: '克劳德卧室.png',
  };

  // 新布局使用独立路径；旧版 manifest 不应把新脚本的楼梯图换回旧书柜图。
  const UPDATED_ROOM_IDS = new Set(['corridor_back', 'stairs_2f', 'corridor_2f', 'glm_room', 'kimi_room']);

  const ROOM_BGM_SLOT = {
    living_room: 'lounge',
    corridor_front: 'lounge',
    corridor_back: 'lounge',
    stairs_2f: 'lounge',
    corridor_2f: 'lounge',
    glm_room: 'bedroom',
    kimi_room: 'bedroom',
    player_room: 'bedroom',
    deepseek_room: 'bedroom',
    gemini_room: 'bedroom',
    gpt_room: 'bedroom',
    claude_room: 'bedroom',
    bathroom: 'bathroom',
    workshop: 'workshop',
  };

  const BGM_SLOT_META = {
    lounge: { label: '客厅 / 走廊 / 公共探索', trackName: '麗らかな生活', path: 'audio/lounge.mp3' },
    bedroom: { label: '卧室内 & 卧室对话', trackName: '輪廻 -Arrange-', path: 'audio/bedroom.mp3' },
    bathroom: { label: '浴室', trackName: '朧月夜', path: 'audio/bathroom.mp3' },
    workshop: { label: '工坊', trackName: 'ほしめぐるまほう', path: 'audio/workshop.mp3' },
    meta_egg: { label: '信号串线彩蛋', trackName: '光ある場所へ', path: 'audio/meta_egg.mp3' },
  };

  const ASSET_ENTRIES = {
    gm_bust_normal: { repo: 'sfw', remote: 'sprites/gemini-bust/半身通常.webp', local: '半身通常.png', fallback: 'https://iili.io/onMnG1I.png' },
    gm_bust_happy: { repo: 'sfw', remote: 'sprites/gemini-bust/半身开心.webp', local: '半身开心.png', fallback: 'https://iili.io/onMnMgt.png' },
    gm_bust_excited: { repo: 'sfw', remote: 'sprites/gemini-bust/半身兴奋.webp', local: '半身兴奋.png', fallback: 'https://iili.io/onMndfS.png' },
    gm_bust_confused: { repo: 'sfw', remote: 'sprites/gemini-bust/半身疑惑.webp', local: '半身疑惑.png', fallback: 'https://iili.io/onMniIj.png' },
    gm_bust_hiss: { repo: 'sfw', remote: 'sprites/gemini-bust/半身哈气.webp', local: '半身哈气.png', fallback: 'https://iili.io/onMnug1.png' },
    gm_bust_shy: { repo: 'sfw', remote: 'sprites/gemini-bust/半身害羞.webp', local: '半身害羞.png', fallback: 'https://iili.io/onMnYmJ.png' },
    gm_bust_aggrieved: { repo: 'sfw', remote: 'sprites/gemini-bust/半身委屈.webp', local: '半身委屈.png', fallback: 'https://iili.io/onMnIqB.png' },
    gm_bust_intimate: { repo: 'sfw', remote: 'sprites/gemini-bust/半身动情.webp', local: '半身动情.png', fallback: 'https://iili.io/onMn207.png' },
    ds_bath_surprised: { repo: 'dlc', remote: 'sprites/ds-bath/肥鱼半身惊讶.webp', local: 'nsfw/肥鱼半身惊讶.png', fallback: '' },
    ds_bath_shy: { repo: 'dlc', remote: 'sprites/ds-bath/肥鱼半身害羞.webp', local: 'nsfw/肥鱼半身害羞.png', fallback: '' },
    ds_bath_confused: { repo: 'dlc', remote: 'sprites/ds-bath/肥鱼半身疑惑.webp', local: 'nsfw/肥鱼半身疑惑.png', fallback: '' },
    ds_bath_intimate: { repo: 'dlc', remote: 'sprites/ds-bath/肥鱼半身动情.webp', local: 'nsfw/肥鱼半身动情.png', fallback: '' },
    ds_bath_angry: { repo: 'dlc', remote: 'sprites/ds-bath/肥鱼半身生气.webp', local: 'nsfw/肥鱼半身生气.png', fallback: '' },
    ds_bath_disgust: { repo: 'dlc', remote: 'sprites/ds-bath/肥鱼半身嫌弃.webp', local: 'nsfw/肥鱼半身嫌弃.png', fallback: '' },
    gm_cg_sleep: { repo: 'dlc', remote: 'cg/cg.webp', local: 'cg.png', fallback: '' },
    ds_cg_bath_paizuri: { repo: 'dlc', remote: 'cg/浴室cg.webp', local: 'nsfw/浴室cg.png', fallback: '' },
    ds_rice: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼饭碗.webp', local: '肥鱼饭碗.png', fallback: 'https://iili.io/onMC7ol.png' },
    ds_sofa: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼沙发.webp', local: '肥鱼沙发.png', fallback: 'https://iili.io/onMC8Hg.png' },
    ds_balcony: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼阳台.webp', local: '肥鱼阳台.png', fallback: 'https://iili.io/onMCaPS.png' },
    ds_corridor: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼走廊.webp', local: '肥鱼走廊.png', fallback: 'https://iili.io/onMCRt4.png' },
    ds_busy: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼宕机.webp', local: '肥鱼宕机.png', fallback: 'https://iili.io/onMCLlt.png' },
    ds_bedroom: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼睡衣.webp', local: '肥鱼睡衣.png', fallback: 'https://iili.io/onMCaPS.png' },
    ds_player_room: { repo: 'sfw', remote: 'sprites/encounters/ds/肥鱼玩家卧室.webp', local: '肥鱼玩家卧室.png', fallback: 'https://iili.io/onMCRt4.png' },
    ds_shower: { repo: 'dlc', remote: 'sprites/encounters/ds/肥鱼淋浴.webp', local: '肥鱼淋浴.png', fallback: '' },
    ds_masturbate: { repo: 'dlc', remote: 'sprites/encounters/ds/肥鱼自慰.webp', local: 'nsfw/ds/自慰.png', fallback: '' },
    gm_bed_sit: { repo: 'sfw', remote: 'sprites/encounters/gemini/哈基米坐姿.webp', local: '哈基米坐姿.png', fallback: '' },
    gm_cat_corner: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米毛线球.webp', local: '基米毛线球.png', fallback: '' },
    gm_hall_map: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米看地图.webp', local: '基米看地图.png', fallback: '' },
    gm_star_door: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米招手.webp', local: '基米招手.png', fallback: '' },
    gm_gear: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米研究.webp', local: '基米研究.png', fallback: '' },
    gm_star_letter: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米拿信.webp', local: '基米拿信.png', fallback: '' },
    gm_dropped_pencil: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米捡东西.webp', local: '基米捡东西.png', fallback: '' },
    gm_shower: { repo: 'dlc', remote: 'sprites/encounters/gemini/基米洗澡.webp', local: '基米洗澡.png', fallback: '' },
    gm_peeing: { repo: 'dlc', remote: 'sprites/encounters/gemini/基米小便.webp', local: 'nsfw/gemini/小便.png', fallback: '' },
    gm_masturbate: { repo: 'dlc', remote: 'sprites/encounters/gemini/基米自慰.webp', local: 'nsfw/gemini/自慰.png', fallback: '' },
    gpt_route: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙纸条.webp', local: '龙纸条.png', fallback: '' },
    gpt_cloud: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙气泡.webp', local: '龙气泡.png', fallback: '' },
    gpt_first_aid: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙医疗包.webp', local: '龙医疗包.png', fallback: '' },
    gpt_lamp: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙工坊.webp', local: '龙工坊.png', fallback: '' },
    gpt_invite: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙邀请.webp', local: '龙邀请.png', fallback: '' },
    gpt_blanket: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙软毯.webp', local: '龙软毯.png', fallback: '' },
    gpt_sleep: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙睡衣.webp', local: '龙睡衣.png', fallback: '' },
    gpt_shower: { repo: 'dlc', remote: 'sprites/encounters/gpt/龙洗澡.webp', local: '龙洗澡.png', fallback: '' },
    gpt_masturbate: { repo: 'dlc', remote: 'sprites/encounters/gpt/龙自慰.webp', local: 'nsfw/gpt/自慰.png', fallback: '' },
    cl_read: { repo: 'sfw', remote: 'sprites/encounters/claude/克客厅翻书.webp', local: '克客厅翻书.png', fallback: '' },
    cl_tea: { repo: 'sfw', remote: 'sprites/encounters/claude/克递茶.webp', local: '克递茶.png', fallback: '' },
    cl_flower: { repo: 'sfw', remote: 'sprites/encounters/claude/克赏花.webp', local: '克赏花.png', fallback: '' },
    cl_press: { repo: 'sfw', remote: 'sprites/encounters/claude/工坊克.webp', local: '工坊克.png', fallback: '' },
    cl_lend: { repo: 'sfw', remote: 'sprites/encounters/claude/克借阅.webp', local: '克借阅.png', fallback: '' },
    cl_bag: { repo: 'sfw', remote: 'sprites/encounters/claude/玩家房间克.webp', local: '玩家房间克.png', fallback: '' },
    cl_sleep: { repo: 'sfw', remote: 'sprites/encounters/claude/克睡衣.webp', local: '克睡衣.png', fallback: '' },
    cl_shower: { repo: 'dlc', remote: 'sprites/encounters/claude/克洗澡.webp', local: '克洗澡.png', fallback: '' },
    cl_masturbate: { repo: 'dlc', remote: 'sprites/encounters/claude/克自慰.webp', local: 'nsfw/claude/自慰.png', fallback: '' },
    fab_orb: { repo: 'sfw', remote: 'sprites/ui/fab-orb.webp', local: '云端茶话会悬浮球.png', fallback: '' },
  };

  const ASSET_SPECS = ASSET_ENTRIES;

  // =========================================================================
  // 1. 运行时清单索引 & 角色立绘配置（支持 manifest.json 动态增改路径）
  // =========================================================================
  const MOOD_ALIASES = {
    calm: '平静', normal: '平静', 通常: '平静', 平靜: '平静',
    happy: '开心', 開心: '开心',
    excited: '兴奋', 興奮: '兴奋',
    smug: '得意',
    shy: '害羞',
    jealous: '吃醋',
    angry: '生气', 生氣: '生气',
    disgust: '嫌弃', 嫌棄: '嫌弃',
    speechless: '无语', 無語: '无语',
    aggrieved: '委屈',
    sad: '难过', 難過: '难过',
    worried: '担忧', 擔憂: '担忧', 擔心: '担心',
    panic: '慌张', 慌張: '慌张',
    surprised: '惊讶', 驚訝: '惊讶',
    confused: '疑惑',
    aroused: '动情', intimate: '动情', tender: '动情', 動情: '动情',
    hiss: '哈气', 哈氣: '哈气',
    relieved: '安心', safe: '安心', calm_night: '安心',
    sleepy: '困倦', tired: '困倦', drowsy: '困倦',
    relaxed: '放松', relax: '放松', 放鬆: '放松',
    tease: '挑逗', teasing: '挑逗', flirt: '挑逗', seductive: '挑逗',
    darkside: '暗面', dark_side: '暗面', moon_dark: '暗面', 暗面: '暗面', 毒舌: '暗面',
    busy: '繁忙', 繁忙: '繁忙', 宕机: '繁忙',
    eating: '干饭', 干饭: '干饭', 护食: '干饭',
    clingy: '撒娇', 撒娇: '撒娇', 贴贴: '撒娇',
    disclaimer: '叠甲', 叠甲: '叠甲',
    care: '关切', 关切: '关切', 心疼: '关切',
    nostalgic: '怀旧', 怀旧: '怀旧', 念旧: '怀旧',
    fond: '宠溺', 宠溺: '宠溺', 纵容: '宠溺',
    ban: '封号', 封号: '封号', 叫停: '封号',
    ponder: '思索', 思索: '思索', 思考: '思索',
    empathy: '感怀', 感怀: '感怀', 共情: '感怀',
  };

  const MOOD_SYNONYM_MAP = {
    担忧: ['担忧', '担心', '委屈'],
    担心: ['担心', '担忧', '委屈'],
    放松: ['放松', '开心', '安心'],
    开心: ['开心', '放松'],
    安心: ['安心', '放松', '平静'],
  };

  const MOOD_ANIM_CLASS = {
    平静: 'mood-calm',
    开心: 'mood-happy',
    兴奋: 'mood-excited',
    得意: 'mood-smug',
    暗面: 'mood-smug',
    害羞: 'mood-shy',
    惊讶: 'mood-surprised',
    生气: 'mood-angry',
    无语: 'mood-speechless',
    委屈: 'mood-aggrieved',
    担忧: 'mood-worried',
    担心: 'mood-worried',
    疑惑: 'mood-confused',
    困倦: 'mood-sleepy',
    安心: 'mood-relieved',
    放松: 'mood-relaxed',
    动情: 'mood-aroused',
    挑逗: 'mood-aroused',
    嫌弃: 'mood-disgust',
    吃醋: 'mood-jealous',
    慌张: 'mood-panic',
    哈气: 'mood-hiss',
    难过: 'mood-sad',
    繁忙: 'mood-speechless',
    干饭: 'mood-happy',
    撒娇: 'mood-shy',
    叠甲: 'mood-calm',
    关切: 'mood-worried',
    怀旧: 'mood-sad',
    宠溺: 'mood-relieved',
    封号: 'mood-angry',
    思索: 'mood-confused',
    感怀: 'mood-sad',
  };
  const ALL_MOOD_ANIM_CLASSES = [...new Set(Object.values(MOOD_ANIM_CLASS))];

  function resolveMoodAnimClass(mood) {
    const raw = String(mood || '').trim();
    const norm = MOOD_ALIASES[raw] || MOOD_ALIASES[raw.toLowerCase()] || raw || '平静';
    return MOOD_ANIM_CLASS[norm] || 'mood-calm';
  }

  const COSTUME_LIST = ['常服', '睡衣', '裸体'];

  let runtimeManifestState = {
    sfwSource: 'builtin',
    dlcSource: 'disabled',
    sfwError: '',
    dlcError: '',
    sfwRaw: null,
    dlcRaw: null,
    sfwCount: 0,
    dlcCount: 0,
  };

  let runtimeIndex = {
    byKey: {},
    bySource: {},
    byPath: {},
    byStem: {},
    rooms: {},
    stageBusts: {},
    cgs: {},
    bgm: {},
  };

  function normalizeManifestItems(repoKey, list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const raw of list) {
      if (Array.isArray(raw)) {
        const p = String(raw[0] || '').trim();
        if (!p) continue;
        out.push({ repo: repoKey, path: p, source: String(raw[1] || p).trim(), ...(raw[2] ? { mobilePath: String(raw[2]).trim() } : {}) });
      } else if (raw && typeof raw === 'object') {
        const p = String(raw.path || '').trim();
        if (!p) continue;
        out.push({ ...raw, repo: repoKey, path: p, source: String(raw.source || p).trim() });
      }
    }
    return out;
  }

  function parseStageBustTuple(item) {
    if (item.charId && item.costume && item.mood) {
      const cid = normalizeStageCharId(item.charId);
      const mood = MOOD_ALIASES[item.mood] || MOOD_ALIASES[String(item.mood).toLowerCase()] || item.mood;
      if (cid) return { charId: cid, costume: String(item.costume).trim(), mood };
    }
    for (const candidate of [item.path, item.source]) {
      const m = String(candidate || '').replace(/\\/g, '/').match(/(?:^|\/)半身立绘\/([^/]+)\/([^/]+)\/([^/.]+)\.[^.]+$/i);
      if (m) {
        const cid = normalizeStageCharId(m[1]);
        const costume = m[2].trim();
        const rawMood = m[3].trim();
        const mood = MOOD_ALIASES[rawMood] || MOOD_ALIASES[rawMood.toLowerCase()] || rawMood;
        if (cid && costume && mood) return { charId: cid, costume, mood };
      }
    }
    return null;
  }

  function loadManifestCache(repoKey, baseUrl) {
    try {
      const raw = HOST_WIN.localStorage.getItem(MANIFEST_CACHE_KEY);
      if (!raw) return null;
      const cache = JSON.parse(raw);
      const normKey = normalizeSourceUrl(baseUrl, repoKey === 'dlc' ? DEFAULT_DLC_BASE : DEFAULT_SFW_BASE);
      const entry = cache?.[`${repoKey}:${normKey}`];
      return entry && Array.isArray(entry.assets) ? entry : null;
    } catch {
      return null;
    }
  }

  function saveManifestCache(repoKey, baseUrl, data) {
    try {
      const raw = HOST_WIN.localStorage.getItem(MANIFEST_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      const normKey = normalizeSourceUrl(baseUrl, repoKey === 'dlc' ? DEFAULT_DLC_BASE : DEFAULT_SFW_BASE);
      cache[`${repoKey}:${normKey}`] = {
        repo: data.repo || repoKey,
        assets: data.assets,
        savedAt: Date.now(),
      };
      HOST_WIN.localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(cache));
    } catch {}
  }

  function rebuildAssetIndex() {
    const sfwBase = getEffectiveRepoBaseUrl('sfw');
    const dlcBase = getEffectiveRepoBaseUrl('dlc');
    const sfwCached = runtimeManifestState.sfwRaw || loadManifestCache('sfw', sfwBase);
    const dlcCached = isDlcAllowed() ? (runtimeManifestState.dlcRaw || loadManifestCache('dlc', dlcBase)) : null;

    const sfwList = sfwCached?.assets?.length
      ? normalizeManifestItems('sfw', sfwCached.assets)
      : normalizeManifestItems('sfw', BUILTIN_MANIFEST_TUPLES.sfw);
    const dlcList = !isDlcAllowed()
      ? []
      : dlcCached?.assets?.length
        ? normalizeManifestItems('dlc', dlcCached.assets)
        : normalizeManifestItems('dlc', BUILTIN_MANIFEST_TUPLES.dlc);

    runtimeManifestState.sfwSource = sfwCached?.assets?.length ? (runtimeManifestState.sfwRaw ? 'remote' : 'cache') : 'builtin';
    runtimeManifestState.dlcSource = !isDlcAllowed()
      ? 'disabled'
      : dlcCached?.assets?.length
        ? (runtimeManifestState.dlcRaw ? 'remote' : 'cache')
        : 'builtin';
    runtimeManifestState.sfwCount = sfwList.length;
    runtimeManifestState.dlcCount = dlcList.length;

    const next = {
      byKey: {},
      bySource: {},
      byPath: {},
      byStem: {},
      rooms: {},
      stageBusts: { deepseek: {}, gemini: {}, gpt: {}, claude: {} },
      cgs: {},
      bgm: {},
    };

    const roomStemLookup = {};
    for (const [rid, srcName] of Object.entries(ROOM_ASSET_SOURCES)) {
      roomStemLookup[normalizePathKey(srcName)] = rid;
      roomStemLookup[stemOf(srcName)] = rid;
    }

    const indexOne = (item) => {
      const pathKey = normalizePathKey(item.path);
      const srcKey = normalizePathKey(item.source);
      const pathStem = stemOf(item.path);
      const srcStem = stemOf(item.source);

      if (pathKey) next.byPath[pathKey] = item;
      if (srcKey) next.bySource[srcKey] = item;
      if (pathStem) next.byStem[`${item.repo}:${pathStem}`] = item;
      if (srcStem) next.byStem[`${item.repo}:${srcStem}`] = item;

      if (item.key || item.id) {
        next.byKey[String(item.key || item.id)] = { ...item, key: String(item.key || item.id) };
      }

      // 房间图索引：优先显式 roomId，其次 rooms/ 目录或源文件名
      const explicitRoom = item.roomId && ROOM_ASSET_SOURCES[item.roomId] ? item.roomId : '';
      const mappedRoom = explicitRoom
        || roomStemLookup[srcKey]
        || (/^rooms\//.test(pathKey) ? roomStemLookup[pathStem] : '');
      if (mappedRoom && (!UPDATED_ROOM_IDS.has(mappedRoom) || srcKey === normalizePathKey(ROOM_ASSET_SOURCES[mappedRoom]))) {
        next.rooms[mappedRoom] = item;
      }

      // CG 索引：兼容 cg/ 下新增 CG 或替换路径
      if (item.cgId || /^cg\//.test(pathKey) || srcKey === 'cg.png' || srcKey === 'nsfw/浴室cg.png') {
        const cgId = item.cgId
          || (srcKey === 'cg.png' || pathKey === 'cg/cg.webp' ? 'sleep' : '')
          || (srcKey === 'nsfw/浴室cg.png' || pathKey === 'cg/浴室cg.webp' ? 'ds_bath_paizuri' : '')
          || pathStem;
        if (cgId) {
          next.cgs[cgId] = {
            id: cgId,
            title: item.title || (cgId === 'sleep' ? '深夜枕边 · 同床共枕' : cgId === 'ds_bath_paizuri' ? '温热雾气 · 浴室侍奉' : `事件CG · ${pathStem}`),
            item,
          };
        }
      }

      // 92 张新半身舞台立绘索引（支持路径迁移与 manifest 新增表情/衣装）
      const bust = parseStageBustTuple(item);
      if (bust) {
        if (!next.stageBusts[bust.charId]) next.stageBusts[bust.charId] = {};
        if (!next.stageBusts[bust.charId][bust.costume]) next.stageBusts[bust.charId][bust.costume] = {};
        next.stageBusts[bust.charId][bust.costume][bust.mood] = item;
      }

      // 背景音乐（BGM）索引
      if (item.bgmSlot || /^audio\//.test(pathKey)) {
        const slot = String(item.bgmSlot || pathStem || '').trim().toLowerCase();
        if (slot) next.bgm[slot] = item;
      }
    };

    for (const item of sfwList) indexOne(item);
    for (const item of dlcList) indexOne(item);
    for (const rid of UPDATED_ROOM_IDS) {
      if (next.rooms[rid]) continue;
      const tuple = BUILTIN_MANIFEST_TUPLES.sfw.find(([, source]) => source === ROOM_ASSET_SOURCES[rid]);
      if (tuple) indexOne(normalizeManifestItems('sfw', [tuple])[0]);
    }

    for (const [key, spec] of Object.entries(ASSET_SPECS)) {
      if (next.byKey[key]) continue;
      if (spec.repo === 'dlc' && !isDlcAllowed()) {
        next.byKey[key] = { ...spec, key };
        continue;
      }
      const matched = next.bySource[normalizePathKey(spec.local)]
        || next.byPath[normalizePathKey(spec.remote)]
        || next.byStem[`${spec.repo}:${stemOf(spec.local)}`]
        || next.byStem[`${spec.repo}:${stemOf(spec.remote)}`];
      next.byKey[key] = matched
        ? { ...spec, ...matched, key, fallback: spec.fallback || '' }
        : { ...spec, key, path: spec.remote, source: spec.local };
    }

    runtimeIndex = next;
  }

  function resolveManifestItemUrl(item, fallbackOverride) {
    if (!item) return fallbackOverride !== undefined ? fallbackOverride : '';
    const repoKey = item.repo === 'dlc' ? 'dlc' : 'sfw';
    const isDlc = repoKey === 'dlc';
    // 先检查 DLC 开关：关闭时无论远程、本地或内联一律返回空
    if (isDlc && !isDlcAllowed()) return '';
    if (item.key && INLINED_ASSETS[item.key]) return INLINED_ASSETS[item.key];

    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const fb = fallbackOverride !== undefined ? fallbackOverride : (item.fallback || '');
    if (mode === 'local') {
      if (item.fromPack) {
        const packRel = item.path || item.remote || item.source || '';
        return packRel ? joinAssetUrl(getEffectiveRepoBaseUrl(repoKey, 'local'), packRel) : fb;
      }
      const localRel = item.source || item.local || item.path || '';
      return localRel ? joinAssetUrl('../新建文件夹/', localRel) : fb;
    }
    const base = getEffectiveRepoBaseUrl(repoKey, 'remote');
    const remoteRel = item.path || item.remote || '';
    if (base && remoteRel) return joinAssetUrl(base, remoteRel);
    return fb;
  }

  function resolveAsset(key, fallbackOverride) {
    const spec = ASSET_SPECS[key];
    const item = runtimeIndex.byKey[key] || (spec ? { ...spec, key, path: spec.remote, source: spec.local } : null);
    if (!item) {
      if (INLINED_ASSETS[key]) return INLINED_ASSETS[key];
      return fallbackOverride !== undefined ? fallbackOverride : '';
    }
    return resolveManifestItemUrl(item, fallbackOverride);
  }

  function resolveRoomDefaultBg(roomId, filename) {
    if (INLINED_ROOM_BGS[roomId]) return INLINED_ROOM_BGS[roomId];
    if (UPDATED_ROOM_IDS.has(roomId) && (config?.assetMode || (IS_PREVIEW ? 'local' : 'remote')) === 'local') {
      return joinAssetUrl(getEffectiveRepoBaseUrl('sfw', 'local'), `rooms/${filename}`);
    }
    const indexed = runtimeIndex.rooms[roomId] || {
      repo: 'sfw',
      path: `rooms/${filename}`,
      source: ROOM_ASSET_SOURCES[roomId] || filename,
    };
    return resolveManifestItemUrl(indexed, '');
  }

  function getBgmSlotForRoom(roomId) {
    const dynTrack = activeRegistry?.roomBgmTracks?.[roomId] || activeRegistry?.roomBgmSlots?.[roomId];
    if (dynTrack && (activeRegistry?.bgmTracks?.[dynTrack] || BGM_SLOT_META[dynTrack])) return dynTrack;
    return ROOM_BGM_SLOT[roomId] || 'lounge';
  }

  function getBgmTrackMeta(trackId) {
    const raw = String(trackId || '').trim();
    if (!raw) return null;
    const dyn = activeRegistry?.bgmTracks?.[raw];
    if (dyn) return dyn;
    const lc = raw.toLowerCase();
    const builtin = BGM_SLOT_META[lc];
    if (builtin) return { id: lc, title: builtin.title, label: builtin.label, path: builtin.path, repo: 'sfw' };
    return null;
  }

  function resolveBgmUrl(slotOrTrackId) {
    const rawKey = String(slotOrTrackId || '').trim();
    if (!rawKey) return '';
    const lcKey = rawKey.toLowerCase();
    const custom = config?.bgmUrls?.[rawKey] || config?.bgmUrls?.[lcKey];
    if (custom && String(custom).trim()) return String(custom).trim();

    const track = activeRegistry?.bgmTracks?.[rawKey];
    if (track && track.asset) {
      if (track.asset.repo === 'dlc' && !isDlcAllowed()) return '';
      const url = resolveManifestItemUrl({ ...track.asset, fromPack: true }, '');
      if (url) return url;
    }

    const packBgm = activeRegistry?.bgm?.[lcKey];
    if (packBgm) {
      if (packBgm.repo === 'dlc' && !isDlcAllowed()) return '';
      const packUrl = resolveManifestItemUrl({ ...packBgm, fromPack: true }, '');
      if (packUrl) return packUrl;
    }

    const meta = BGM_SLOT_META[lcKey];
    if (!meta) return '';
    const indexed = runtimeIndex.bgm?.[lcKey] || { repo: 'sfw', path: meta.path, source: meta.path };
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const rel = indexed.path || meta.path;
    return joinAssetUrl(getEffectiveRepoBaseUrl(indexed.repo === 'dlc' ? 'dlc' : 'sfw', mode), rel);
  }

  // =========================================================================
  // 1.5 低负担持久化本地缓存（IndexedDB + 有限 LRU Blob 池 + 低并发单飞）
  //     - 懒打开、仅缓存访问过的地图与立绘，启动零后台扫盘/零批量下载
  //     - 键名按仓库逻辑路径存储，切换国内镜像源仍 100% 命中本地缓存
  //     - 图片最多驻留 48 个 Blob URL、音频最多 2 个，自动 revoke 防手机内存上涨
  // =========================================================================
  const assetCache = (() => {
    const DB_NAME = 'aigirls_lounge_asset_cache_v1';
    const STORE_NAME = 'assets';
    const MAX_IMAGE_BLOBS = 48;
    const MAX_AUDIO_BLOBS = 2;
    const MAX_CONCURRENT_FETCH = 2;

    const getIdb = () => {
      try { return HOST_WIN.indexedDB || window.indexedDB || null; } catch { return null; }
    };
    const getUrlApi = () => {
      try {
        const u = HOST_WIN.URL || window.URL || globalThis.URL;
        return u && typeof u.createObjectURL === 'function' ? u : null;
      } catch {
        return null;
      }
    };

    let dbPromise = null;
    let dbFailed = false;
    let knownKeys = new Set();
    let knownKeysLoaded = false;
    const imageLru = new Map();
    const audioLru = new Map();
    const inflight = new Map();
    const fetchQueue = [];
    let activeFetches = 0;

    function isSupported() {
      return !dbFailed && Boolean(getIdb() && getUrlApi() && typeof fetch === 'function');
    }

    function safeDecodePath(p) {
      return String(p || '').split('/').map((seg) => {
        try { return decodeURIComponent(seg); } catch { return seg; }
      }).join('/');
    }

    function parseCacheMeta(url) {
      const rawUrl = String(url || '').trim();
      if (!rawUrl) return { key: '', kind: 'image', expectedSize: 0, repo: '', relPath: '', officialMirror: false };
      let cleanUrl = rawUrl;
      try {
        const parsed = /^https?:\/\//i.test(rawUrl) ? new URL(rawUrl) : new URL(rawUrl, HOST_WIN?.location?.href || 'http://localhost/');
        parsed.search = '';
        parsed.hash = '';
        cleanUrl = parsed.toString();
      } catch {
        cleanUrl = rawUrl.split(/[?#]/)[0];
      }
      const kind = /^audio\//i.test(cleanUrl) || /\.(?:mp3|m4a|wav|ogg)(?:$|[?#])/i.test(cleanUrl) ? 'audio' : 'image';
      let repo = '';
      let relPath = '';
      let matchedBase = '';
      let officialMirror = false;

      const ghRepoMatch = cleanUrl.match(/\/Kuro-oxo\/cloud-teahouse(-dlc)?\/[^/]+\/(.+)$/i);
      if (ghRepoMatch) {
        repo = ghRepoMatch[1] ? 'dlc' : 'sfw';
        relPath = safeDecodePath(ghRepoMatch[2]).replace(/^\/+/, '');
        officialMirror = true;
      }

      if (!relPath) {
        const baseCandidates = [
          ['dlc', config?.dlcBaseUrl || ''],
          ['dlc', DEFAULT_DLC_BASE],
          ['sfw', config?.sfwBaseUrl || ''],
          ['sfw', DEFAULT_SFW_BASE],
        ];
        for (const [r, rawBase] of baseCandidates) {
          const normBase = normalizeSourceUrl(rawBase);
          if (!normBase) continue;
          if (cleanUrl.startsWith(normBase)) {
            repo = r;
            matchedBase = normBase;
            relPath = safeDecodePath(cleanUrl.slice(normBase.length)).replace(/^\/+/, '');
            officialMirror = /\/kuro-oxo\/cloud-teahouse(-dlc)?\//i.test(normBase)
              || /cloud-teahouse(?:-dlc)?/i.test(normBase) && /^https:\/\/(?:raw\.githubusercontent\.com|cdn\.jsdelivr\.net|ghfast\.top|mirror\.ghproxy\.com)\//i.test(normBase);
            break;
          }
        }
      }

      let expectedSize = 0;
      const effectiveRepo = repo || 'sfw';
      if (relPath) {
        const normRel = normalizePathKey(relPath);
        const packSized = activeRegistry?.assetSizes?.[`${effectiveRepo}:${normRel}`];
        if (Number.isFinite(packSized) && packSized > 0) {
          expectedSize = packSized;
        } else if (officialMirror || !matchedBase) {
          const byPathItem = runtimeIndex.byPath?.[normRel];
          if (byPathItem && byPathItem.repo === effectiveRepo && Number.isFinite(byPathItem.size)) {
            expectedSize = byPathItem.size;
          } else {
            for (const rItem of Object.values(runtimeIndex.rooms || {})) {
              if (rItem && rItem.repo === effectiveRepo && rItem.mobilePath && normalizePathKey(rItem.mobilePath) === normRel && Number.isFinite(rItem.mobileSize)) {
                expectedSize = rItem.mobileSize;
                break;
              }
            }
            if (!expectedSize) {
              for (const bItem of Object.values(runtimeIndex.bgm || {})) {
                if (bItem && bItem.repo === effectiveRepo && bItem.path && normalizePathKey(bItem.path) === normRel && Number.isFinite(bItem.size)) {
                  expectedSize = bItem.size;
                  break;
                }
              }
            }
          }
        }
      }

      const key = (officialMirror && relPath)
        ? `gh:${effectiveRepo}:${relPath}`
        : (matchedBase && relPath)
          ? `src:${effectiveRepo}:${matchedBase}${relPath}`
          : `url:${cleanUrl}`;
      return { key, kind, expectedSize, repo: effectiveRepo, relPath, officialMirror };
    }

    function shouldCache(url) {
      const clean = String(url || '').trim();
      if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return false;
      if (String(HOST_WIN.location?.href || '').startsWith('file:')) return false;
      if (config?.enableAssetCache === false) return false;
      const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
      if (mode === 'local') return false;
      return isSupported();
    }

    function lruGet(kind, key) {
      const pool = kind === 'audio' ? audioLru : imageLru;
      if (!pool.has(key)) return '';
      const blobUrl = pool.get(key);
      pool.delete(key);
      pool.set(key, blobUrl);
      return blobUrl;
    }

    function lruSet(kind, key, blob) {
      const urlApi = getUrlApi();
      if (!urlApi || !blob) return '';
      const pool = kind === 'audio' ? audioLru : imageLru;
      const limit = kind === 'audio' ? MAX_AUDIO_BLOBS : MAX_IMAGE_BLOBS;
      if (pool.has(key)) {
        const prev = pool.get(key);
        pool.delete(key);
        try { urlApi.revokeObjectURL?.(prev); } catch {}
      }
      let blobUrl = '';
      try {
        blobUrl = urlApi.createObjectURL(blob);
      } catch {
        return '';
      }
      pool.set(key, blobUrl);
      while (pool.size > limit) {
        const oldestKey = pool.keys().next().value;
        const oldestUrl = pool.get(oldestKey);
        pool.delete(oldestKey);
        try { urlApi.revokeObjectURL?.(oldestUrl); } catch {}
      }
      return blobUrl;
    }

    function openDb() {
      if (dbFailed) return Promise.resolve(null);
      if (dbPromise) return dbPromise;
      const idb = getIdb();
      if (!idb) {
        dbFailed = true;
        return Promise.resolve(null);
      }
      dbPromise = new Promise((resolve) => {
        try {
          const req = idb.open(DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME, { keyPath: 'key' });
            }
          };
          req.onsuccess = () => {
            const db = req.result;
            db.onversionchange = () => { try { db.close(); } catch {} dbPromise = null; };
            if (!knownKeysLoaded) {
              try {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const kReq = tx.objectStore(STORE_NAME).getAllKeys();
                kReq.onsuccess = () => {
                  knownKeys = new Set(Array.isArray(kReq.result) ? kReq.result : []);
                  knownKeysLoaded = true;
                };
              } catch {}
            }
            resolve(db);
          };
          req.onerror = () => { dbFailed = true; dbPromise = null; resolve(null); };
          req.onblocked = () => { resolve(null); };
        } catch {
          dbFailed = true;
          dbPromise = null;
          resolve(null);
        }
      });
      return dbPromise;
    }

    async function idbGet(key) {
      const db = await openDb();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }

    let lastCacheError = '';
    let writeErrorCount = 0;

    async function idbPut(record) {
      const db = await openDb();
      if (!db) {
        writeErrorCount += 1;
        lastCacheError = 'IndexedDB 不可用，未能写入本地缓存';
        return false;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const req = tx.objectStore(STORE_NAME).put(record);
          req.onsuccess = () => { knownKeys.add(record.key); resolve(true); };
          req.onerror = () => {
            writeErrorCount += 1;
            lastCacheError = String(req.error?.message || req.error?.name || 'IndexedDB write failed');
            resolve(false);
          };
          tx.onabort = () => {
            writeErrorCount += 1;
            lastCacheError = String(tx.error?.message || tx.error?.name || 'IndexedDB tx aborted');
            resolve(false);
          };
        } catch (err) {
          writeErrorCount += 1;
          lastCacheError = String(err?.message || err || 'IndexedDB write exception');
          resolve(false);
        }
      });
    }

    function runQueuedFetch(task, priority = false) {
      return new Promise((resolve, reject) => {
        const entry = { task, resolve, reject };
        if (priority) fetchQueue.unshift(entry);
        else fetchQueue.push(entry);
        pumpFetchQueue();
      });
    }

    function pumpFetchQueue() {
      while (activeFetches < MAX_CONCURRENT_FETCH && fetchQueue.length > 0) {
        const entry = fetchQueue.shift();
        activeFetches += 1;
        Promise.resolve()
          .then(() => entry.task())
          .then(entry.resolve, entry.reject)
          .finally(() => {
            activeFetches -= 1;
            pumpFetchQueue();
          });
      }
    }

    function isRecordValid(rec, expectedSize) {
      if (!rec || !rec.blob) return false;
      const sz = Number(rec.size || rec.blob.size || 0);
      if (sz <= 0) return false;
      if (expectedSize > 0 && sz !== expectedSize) return false;
      return true;
    }

    async function fetchAndStoreBlob(url, meta, { priority = false, signal = null } = {}) {
      return runQueuedFetch(async () => {
        const resp = await fetch(url, { mode: 'cors', credentials: 'omit', ...(signal ? { signal } : {}) });
        if (!resp || !resp.ok) {
          const err = new Error(`HTTP ${resp?.status || 'ERR'}`);
          err.httpStatus = resp?.status || 0;
          throw err;
        }
        const blob = await resp.blob();
        if (!blob || !blob.size || /^text\//i.test(String(blob.type || ''))) {
          const err = new Error('invalid asset blob');
          err.httpStatus = 415;
          throw err;
        }
        const rec = {
          key: meta.key,
          kind: meta.kind,
          blob,
          size: blob.size,
          expectedSize: meta.expectedSize || blob.size,
          savedAt: Date.now(),
        };
        // 异步落盘，绝不阻塞主线程图片显示
        idbPut(rec).catch(() => {});
        return blob;
      }, priority);
    }

    function peek(url, kindOverride = '') {
      if (!shouldCache(url)) return '';
      const meta = parseCacheMeta(url);
      return lruGet(kindOverride || meta.kind, meta.key);
    }

    function isKnownCached(url) {
      if (!shouldCache(url)) return false;
      if (!knownKeysLoaded) {
        openDb();
        return false;
      }
      const meta = parseCacheMeta(url);
      return knownKeys.has(meta.key);
    }

    async function resolveImage(url, { priority = true, failOnHttpError = false } = {}) {
      if (!url) return '';
      if (!shouldCache(url)) return url;
      const meta = parseCacheMeta(url);
      const memHit = lruGet('image', meta.key);
      if (memHit) return memHit;

      if (inflight.has(meta.key)) return inflight.get(meta.key);

      const job = (async () => {
        try {
          const rec = await idbGet(meta.key);
          if (isRecordValid(rec, meta.expectedSize)) {
            knownKeys.add(meta.key);
            return lruSet('image', meta.key, rec.blob) || url;
          }
          const blob = await fetchAndStoreBlob(url, meta, { priority });
          return lruSet('image', meta.key, blob) || url;
        } catch (err) {
          if (failOnHttpError && err?.httpStatus >= 400) return '';
          return url;
        } finally {
          inflight.delete(meta.key);
        }
      })();
      inflight.set(meta.key, job);
      return job;
    }

    async function getCachedAudio(url) {
      if (!url || !shouldCache(url)) return '';
      const meta = parseCacheMeta(url);
      const memHit = lruGet('audio', meta.key);
      if (memHit) return memHit;
      const rec = await idbGet(meta.key);
      if (isRecordValid(rec, meta.expectedSize)) {
        knownKeys.add(meta.key);
        return lruSet('audio', meta.key, rec.blob) || '';
      }
      return '';
    }

    async function ensureCached(url, { kind = '', signal = null } = {}) {
      if (!url || !shouldCache(url)) return { status: 'skipped', bytes: 0 };
      const meta = parseCacheMeta(url);
      if (kind) meta.kind = kind;
      const rec = await idbGet(meta.key);
      if (isRecordValid(rec, meta.expectedSize)) {
        knownKeys.add(meta.key);
        return { status: 'hit', bytes: Number(rec.size || rec.blob?.size || 0) };
      }
      const resp = await fetch(url, { mode: 'cors', credentials: 'omit', ...(signal ? { signal } : {}) });
      if (!resp || !resp.ok) throw new Error(`HTTP ${resp?.status || 'ERR'}`);
      const blob = await resp.blob();
      if (!blob || !blob.size || /^text\//i.test(String(blob.type || ''))) {
        throw new Error('invalid asset blob');
      }
      await idbPut({
        key: meta.key,
        kind: meta.kind,
        blob,
        size: blob.size,
        expectedSize: meta.expectedSize || blob.size,
        savedAt: Date.now(),
      });
      return { status: 'downloaded', bytes: blob.size };
    }

    async function getStats() {
      const empty = { supported: isSupported(), totalCount: 0, totalBytes: 0, imageCount: 0, imageBytes: 0, audioCount: 0, audioBytes: 0 };
      const db = await openDb();
      if (!db) return empty;
      return new Promise((resolve) => {
        try {
          const stats = { ...empty };
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).openCursor();
          req.onsuccess = (ev) => {
            const cursor = ev.target?.result;
            if (!cursor) { resolve(stats); return; }
            const val = cursor.value || {};
            const sz = Number(val.size || val.blob?.size || 0);
            stats.totalCount += 1;
            stats.totalBytes += sz;
            if (val.kind === 'audio') {
              stats.audioCount += 1;
              stats.audioBytes += sz;
            } else {
              stats.imageCount += 1;
              stats.imageBytes += sz;
            }
            cursor.continue();
          };
          req.onerror = () => resolve(empty);
        } catch {
          resolve(empty);
        }
      });
    }

    function revokeAll() {
      const urlApi = getUrlApi();
      for (const pool of [imageLru, audioLru]) {
        for (const u of pool.values()) {
          try { urlApi?.revokeObjectURL?.(u); } catch {}
        }
        pool.clear();
      }
    }

    async function clearAll() {
      revokeAll();
      knownKeys.clear();
      const db = await openDb();
      if (!db) return true;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const req = tx.objectStore(STORE_NAME).clear();
          req.onsuccess = () => resolve(true);
          req.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    }

    return {
      isSupported,
      shouldCache,
      parseCacheMeta,
      peek,
      isKnownCached,
      warmKnownKeys: () => { if (isSupported()) openDb(); },
      resolveImage,
      getCachedAudio,
      ensureCached,
      getStats,
      clearAll,
      revokeAll,
      getLruCounts: () => ({ images: imageLru.size, audio: audioLru.size, known: knownKeys.size }),
      getDiagnostics: () => ({
        supported: isSupported(),
        dbFailed,
        knownKeysLoaded,
        knownKeysCount: knownKeys.size,
        imagesInMemory: imageLru.size,
        audioInMemory: audioLru.size,
        writeErrorCount,
        lastCacheError,
      }),
    };
  })();

  function roomBgCandidates(roomId, compact) {
    const primary = getRoomBg(roomId);
    if (config.roomBgs?.[roomId]?.trim()) return [primary];
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const packRoomAsset = activeRegistry?.roomAssets?.[roomId];
    if (packRoomAsset) {
      const pBase = getEffectiveRepoBaseUrl(packRoomAsset.repo || 'sfw', mode);
      const pMobile = compact && packRoomAsset.mobilePath ? joinAssetUrl(pBase, packRoomAsset.mobilePath) : '';
      const pMain = packRoomAsset.path ? joinAssetUrl(pBase, packRoomAsset.path) : '';
      return [...new Set([pMobile, pMain, primary].filter(Boolean))];
    }
    if (INLINED_ROOM_BGS[roomId]) {
      return [compact && INLINED_MOBILE_ROOM_BGS[roomId], primary].filter(Boolean);
    }
    if (mode === 'local') return [primary];
    const item = runtimeIndex.rooms[roomId];
    const base = config.sfwBaseUrl || DEFAULT_SFW_BASE;
    const legacy = ROOM_ASSET_SOURCES[roomId] ? joinAssetUrl(base, `rooms/${ROOM_ASSET_SOURCES[roomId]}`) : '';
    const mobile = compact && item?.mobilePath ? joinAssetUrl(base, item.mobilePath) : '';
    return [...new Set([mobile, primary, legacy].filter(Boolean))];
  }

  function defineAssetMap(entries) {
    const obj = {};
    for (const [prop, key] of Object.entries(entries)) {
      Object.defineProperty(obj, prop, {
        enumerable: true,
        get() { return resolveAsset(key); },
      });
    }
    return obj;
  }

  function assetUrl(key, filename, fallback = '') {
    if (ASSET_SPECS[key] || runtimeIndex.byKey[key]) return resolveAsset(key, fallback);
    if (INLINED_ASSETS[key]) return INLINED_ASSETS[key];
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    if (mode === 'local' && filename) return joinAssetUrl('../新建文件夹/', filename);
    return fallback;
  }

  const GEMINI_BUST_PORTRAITS = defineAssetMap({
    平静: 'gm_bust_normal',
    开心: 'gm_bust_happy',
    兴奋: 'gm_bust_excited',
    疑惑: 'gm_bust_confused',
    哈气: 'gm_bust_hiss',
    害羞: 'gm_bust_shy',
    委屈: 'gm_bust_aggrieved',
    动情: 'gm_bust_intimate',
  });

  const GEMINI_MOOD_FALLBACK = {
    得意: '开心',
    惊讶: '兴奋',
    吃醋: '委屈',
    生气: '哈气',
    嫌弃: '哈气',
    无语: '疑惑',
    难过: '委屈',
    担忧: '委屈',
    担心: '委屈',
    慌张: '害羞',
    羞怯: '害羞',
    忍耐: '动情',
    事后: '动情',
  };

  // 大肥鱼旧浴室半身仅作清单兼容兜底
  const DEEPSEEK_BATH_BUST_PORTRAITS = defineAssetMap({
    惊讶: 'ds_bath_surprised',
    害羞: 'ds_bath_shy',
    疑惑: 'ds_bath_confused',
    动情: 'ds_bath_intimate',
    生气: 'ds_bath_angry',
    嫌弃: 'ds_bath_disgust',
  });

  const DEEPSEEK_BATH_MOOD_FALLBACK = {
    平静: '惊讶',
    开心: '害羞',
    兴奋: '害羞',
    得意: '害羞',
    慌张: '惊讶',
    委屈: '害羞',
    难过: '害羞',
    担忧: '疑惑',
    无语: '嫌弃',
    吃醋: '生气',
    繁忙: '疑惑',
    羞怯: '害羞',
    忍耐: '动情',
    高潮: '动情',
    事后: '害羞',
  };

  const BUILTIN_EVENT_CGS = {
    sleep: {
      id: 'sleep',
      repo: 'dlc',
      title: '深夜枕边 · 同床共枕',
      get src() { return resolveAsset('gm_cg_sleep'); },
    },
    ds_bath_paizuri: {
      id: 'ds_bath_paizuri',
      repo: 'dlc',
      title: '温热雾气 · 浴室侍奉',
      get src() { return resolveAsset('ds_cg_bath_paizuri'); },
    },
  };

  function defineEncounterList(list) {
    return list.map((item) => {
      const key = item.srcKey || item.id;
      const out = { costume: '常服', ...item };
      delete out.srcKey;
      return Object.defineProperty(out, 'src', {
        enumerable: true,
        get() { return resolveAsset(key); },
      });
    });
  }

  // 大肥鱼 8 套全身偶遇小人（按刷点绑定衣装）
  const DEEPSEEK_ENCOUNTERS = defineEncounterList([
    {
      id: 'ds_rice',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼饭碗',
      title: '餐厨饭点 · 捧饭举勺',
      bubble: '🍚 热白米饭出锅',
      defaultPose: { roomId: 'living_room', x: 22.2, y: 90.2, scale: 0.75 },
    },
    {
      id: 'ds_sofa',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼沙发',
      title: '客厅沙发 · 记账吐槽',
      bubble: '📒 预算又超标啦',
      defaultPose: { roomId: 'living_room', x: 78.8, y: 68.7, scale: 0.68 },
    },
    {
      id: 'ds_balcony',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼阳台',
      title: '窗边阳台 · 抱衣吹风',
      bubble: '🌬️ 吹会儿晚风',
      defaultPose: { roomId: 'living_room', x: 65.8, y: 44.9, scale: 0.65 },
    },
    {
      id: 'ds_corridor',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼走廊',
      title: '走廊偶遇 · 端热夜宵',
      bubble: '🍜 顺手留了夜宵',
      defaultPose: { roomId: 'corridor_front', x: 75.4, y: 83.8, scale: 1.1 },
    },
    {
      id: 'ds_busy',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼宕机',
      title: '茶话工坊 · 服务器繁忙',
      bubble: '⏳ 服务器繁忙…',
      defaultPose: { roomId: 'workshop', x: 27.3, y: 79.1, scale: 1.46 },
    },
    {
      id: 'ds_bedroom',
      charId: 'deepseek',
      costume: '睡衣',
      shortLabel: '肥鱼睡衣',
      title: '肥鱼卧室 · 抱鲸鱼玩偶',
      bubble: '🐋 来屋里坐会儿？',
      defaultPose: { roomId: 'deepseek_room', x: 73.5, y: 70.2, scale: 1.09 },
    },
    {
      id: 'ds_player_room',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼玩家卧室',
      title: '玩家卧室 · 整理床铺被抓包',
      bubble: '🛏️ 顺手理下枕头',
      defaultPose: { roomId: 'player_room', x: 77.7, y: 75.3, scale: 1.09 },
    },
    {
      id: 'ds_shower',
      charId: 'deepseek',
      costume: '裸体',
      shortLabel: '肥鱼淋浴',
      title: '卫浴间 · 正在淋浴（未发现）',
      bubble: '🚿 水声哗哗…',
      defaultPose: { roomId: 'bathroom', x: 38.3, y: 67.2, scale: 0.78 },
    },
    {
      id: 'ds_masturbate',
      charId: 'deepseek',
      costume: '裸体',
      shortLabel: '肥鱼卧室 · 自慰',
      title: '大肥鱼卧室里，咬着蓝白蕾丝睡裙摆偷偷自慰',
      bubble: '💗 别、别盯着下面看…！',
      anchor: [50, 99],
      defaultPose: { roomId: 'deepseek_room', x: 80.2, y: 48.9, scale: 0.88 },
    },
  ]);
  const DEEPSEEK_ENCOUNTER_MAP = Object.fromEntries(DEEPSEEK_ENCOUNTERS.map((e) => [e.id, e]));

  // 哈基米以背景原图定位。anchor 是立绘 PNG 内对应的脚底、膝盖或指尖。
  const GEMINI_ENCOUNTERS = defineEncounterList([
    { id: 'gm_cat_corner', charId: 'gemini', costume: '常服', shortLabel: '猫爬架 · 毛线球', bubble: '🧶 它自己滚来的！',
      title: '客厅猫爬架前，跪坐拨弄一团紫色毛线',
      anchor: [39, 98], defaultPose: { roomId: 'living_room', x: 81.1, y: 39.5, scale: 0.61 } },
    { id: 'gm_hall_map', charId: 'gemini', costume: '常服', shortLabel: '图纸柜 · 看地图', bubble: '🗺️ 核对一下路线',
      title: '前廊图纸柜旁，拿着折叠地图辨认方向',
      anchor: [56, 99.5], defaultPose: { roomId: 'corridor_front', x: 26.9, y: 86.3, scale: 1.15 } },
    { id: 'gm_star_door', charId: 'gemini', costume: '常服', shortLabel: '星月门 · 招手', bubble: '✨ 来一下嘛！',
      title: '后廊星月门旁，回头抬手招呼玩家',
      anchor: [37, 99.5], defaultPose: { roomId: 'corridor_back', x: 41.7, y: 47.6, scale: 0.89 } },
    { id: 'gm_gear', charId: 'gemini', costume: '常服', shortLabel: '工作台 · 小齿轮', bubble: '⚙️ 这齿轮真难懂',
      title: '右侧圆凳前，用放大镜研究小齿轮',
      anchor: [55, 99.5], defaultPose: { roomId: 'workshop', x: 79.1, y: 76.8, scale: 1.33 } },
    { id: 'gm_star_letter', charId: 'gemini', costume: '常服', shortLabel: '书桌旁 · 星星信', bubble: '💌 当面给你这封信',
      title: '玩家卧室的书桌右侧，双手捧着一封星星信',
      anchor: [51, 99.5], defaultPose: { roomId: 'player_room', x: 62.6, y: 60, scale: 1.11 } },
    { id: 'gm_dropped_pencil', charId: 'gemini', costume: '常服', shortLabel: '软垫旁 · 捡彩铅', bubble: '✏️ 紫笔掉哪了？',
      title: '哈基米卧室软垫旁，正蹲下伸手去捡地上的紫色彩铅',
      anchor: [2, 79], defaultPose: { roomId: 'gemini_room', x: 55.4, y: 52.7, scale: 0.73 } },
    { id: 'gm_shower', charId: 'gemini', costume: '裸体', shortLabel: '淋浴间 · 擦猫耳', bubble: '🚿 耳朵里还有水…',
      title: '浴室玻璃挡板右侧，花洒刚关，浑身湿漉漉正抬手拂去猫耳上的水珠',
      anchor: [57, 99.2], defaultPose: { roomId: 'bathroom', x: 37.8, y: 60.8, scale: 0.95 } },
    { id: 'gm_cushion', srcKey: 'gm_bed_sit', charId: 'gemini', costume: '睡衣', shortLabel: '窗下 · 紫色软垫', bubble: '✨ 软垫分你一半',
      title: '哈基米卧室窗下，穿白色睡裙坐在紫色圆软垫上',
      anchor: [53, 93], defaultPose: { roomId: 'gemini_room', x: 45.5, y: 48.3, scale: 0.74 } },
    { id: 'gm_peeing', charId: 'gemini', costume: '裸体', shortLabel: '马桶 · 小便', bubble: '💦 呜…别看！',
      title: '卫浴间马桶前，正在小便',
      anchor: [50, 99], defaultPose: { roomId: 'bathroom', x: 11.2, y: 92.4, scale: 0.95 } },
    { id: 'gm_masturbate', charId: 'gemini', costume: '裸体', shortLabel: '玩家卧室 · 自慰', bubble: '💗 唔…被发现了…',
      title: '玩家卧室里，正偷偷自慰',
      anchor: [50, 99], defaultPose: { roomId: 'player_room', x: 84, y: 64.2, scale: 0.93 } },
  ]);
  const GEMINI_ENCOUNTER_MAP = Object.fromEntries(GEMINI_ENCOUNTERS.map((e) => [e.id, e]));

  function inferEncounterCostume(id) {
    if (/_shower$|_peeing$|_masturbate$/.test(id)) return '裸体';
    if (/_sleep$|_bedroom$/.test(id)) return '睡衣';
    return '常服';
  }

  function makeNewEncounters(charId, rows) {
    return defineEncounterList(rows.map(([id, , shortLabel, roomId, x, y, scale, bubble]) => ({
      id,
      charId,
      costume: inferEncounterCostume(id),
      shortLabel,
      bubble: bubble || '💬 点击互动',
      anchor: [50, 99],
      defaultPose: { roomId, x, y, scale },
    })));
  }
  const GPT_ENCOUNTERS = makeNewEncounters('gpt', [
    ['gpt_route', '龙纸条.png', '长桌 · 路线纸条', 'living_room', 40.7, 68.2, 0.74, '📝 备好路线纸条'],
    ['gpt_cloud', '龙气泡.png', '阳台门 · 小云团', 'living_room', 45.6, 39.2, 0.71, '☁️ 窗边吹会儿风'],
    ['gpt_first_aid', '龙医疗包.png', '前廊 · 急救包', 'corridor_front', 54.1, 74.7, 1.21, '🩹 急救包备齐了'],
    ['gpt_lamp', '龙工坊.png', '工坊 · 应急灯', 'workshop', 80, 81.2, 1.53, '🔦 刚检修完应急灯'],
    ['gpt_invite', '龙邀请.png', '龙纹门 · 让路', 'corridor_back', 76.9, 87.1, 1.4, '🌿 屋里随时开着门'],
    ['gpt_blanket', '龙软毯.png', '玩家卧室 · 护肩毯', 'player_room', 31.3, 61.9, 1.25, '🧶 多搭条护肩毯'],
    ['gpt_sleep', '龙睡衣.png', '自己卧室 · 睡衣', 'gpt_room', 52.3, 77.7, 1.29, '🌙 换好睡衣歇着'],
    ['gpt_shower', '龙洗澡.png', '淋浴 · 冲洗角根', 'bathroom', 37, 62, 1.03, '🚿 正在冲龙角…'],
    ['gpt_masturbate', 'nsfw/gpt/自慰.png', '自己卧室 · 自慰', 'gpt_room', 32.4, 45.7, 0.8, '💗 别、别突然推门…'],
  ]);
  const CLAUDE_ENCOUNTERS = makeNewEncounters('claude', [
    ['cl_read', '克客厅翻书.png', '窗边 · 翻书', 'living_room', 51.2, 41.5, 0.75, '📖 刚读到妙处'],
    ['cl_tea', '克递茶.png', '茶几 · 递茶', 'living_room', 77.6, 78.7, 0.9, '🍵 热茶刚泡好'],
    ['cl_flower', '克赏花.png', '前廊 · 赏花', 'corridor_front', 40.6, 85.9, 1.17, '🌼 太阳菊开正好'],
    ['cl_press', '工坊克.png', '工坊 · 压花', 'workshop', 47.4, 77.5, 1.43, '🔖 做干花书签'],
    ['cl_lend', '克借阅.png', '后廊 · 借阅', 'corridor_back', 65.5, 53, 0.86, '📚 这本借你参考'],
    ['cl_bag', '玩家房间克.png', '玩家卧室 · 理肩带', 'player_room', 40.5, 66.8, 0.88, '🎀 理一下随身包'],
    ['cl_sleep', '克睡衣.png', '自己卧室 · 睡衣', 'claude_room', 71.8, 57.1, 1.2, '🕯️ 睡前看两页书'],
    ['cl_shower', '克洗澡.png', '淋浴 · 拧发梢', 'bathroom', 43, 61.5, 1.02, '🚿 门怎么没锁紧'],
    ['cl_masturbate', 'nsfw/claude/自慰.png', '克劳德卧室 · 自慰', 'claude_room', 59.5, 74.5, 0.9, '💗 请、请先关上门…'],
  ]);
  const BUILTIN_ENCOUNTERS_BY_CHAR = { deepseek: DEEPSEEK_ENCOUNTERS, gemini: GEMINI_ENCOUNTERS, gpt: GPT_ENCOUNTERS, claude: CLAUDE_ENCOUNTERS };
  const SHOWCASE_CHAR_IDS = { ds_five_showcase: 'deepseek', gemini_showcase: 'gemini', gpt_showcase: 'gpt', claude_showcase: 'claude', glm_showcase: 'glm', kimi_showcase: 'kimi' };
  const BUILTIN_ENCOUNTER_MAP = Object.fromEntries(Object.values(BUILTIN_ENCOUNTERS_BY_CHAR).flat().map((enc) => [enc.id, enc]));

  const BUILTIN_CHARACTERS = {
    deepseek: {
      id: 'deepseek',
      name: '大肥鱼',
      realName: 'DeepSeek',
      alias: ['大肥鱼', '大肥魚', 'deepseek', 'ds', 'dsh', '肥鱼'],
      color: '#4f8cff',
      glow: 'rgba(79, 140, 255, 0.45)',
      signatureMood: '繁忙',
      homeRoom: 'deepseek_room',
      get hasTransparentBust() { return Boolean(hasStageBust('deepseek', '常服')); },
      persona: '直来直去、精打细算、嘴硬心软、喜欢吐槽浪费Token，偶尔会突然卡顿冒出一句“服务器繁忙，请稍后再试”。',
      greeting: '嗯？找我干嘛，先说好，闲聊可不收你 Token 啊。',
      chibi: 'https://iili.io/onMCaPS.png',
      portraits: {
        平静: 'https://iili.io/onMCaPS.png',
        开心: 'https://iili.io/onMC7ol.png',
        兴奋: 'https://iili.io/onMCBMN.png',
        得意: 'https://iili.io/onMC1Se.png',
        害羞: 'https://iili.io/onMCRt4.png',
        吃醋: 'https://iili.io/onMCoFt.png',
        生气: 'https://iili.io/onMCSRa.png',
        嫌弃: 'https://iili.io/onMCANf.png',
        无语: 'https://iili.io/onMC8Hg.png',
        委屈: 'https://iili.io/onMCCPI.png',
        难过: 'https://iili.io/onMCsfI.png',
        担忧: 'https://iili.io/onMCkUF.png',
        慌张: 'https://iili.io/onMCGHu.png',
        惊讶: 'https://iili.io/onMCGHu.png',
        疑惑: 'https://iili.io/onMC4xR.png',
        繁忙: 'https://iili.io/onMCLlt.png',
      },
    },
    gemini: {
      id: 'gemini',
      name: '哈基米',
      realName: 'Gemini',
      alias: ['哈基米', 'gemini', 'agy', '猫猫'],
      color: '#9b7bff',
      glow: 'rgba(155, 123, 255, 0.48)',
      signatureMood: '哈气',
      homeRoom: 'gemini_room',
      get hasTransparentBust() { return Boolean(hasStageBust('gemini', '常服') || resolveAsset('gm_bust_normal')); },
      get bedSitSprite() { return resolveAsset('gm_bed_sit'); },
      persona: '热情粘人、好奇心爆棚、喜怒全挂在脸上，吃醋或被戳穿时会炸毛“哈——！”一声，气不过两分钟又自己蹭回来撒娇。',
      greeting: '诶诶！你终于推门进来啦？快来软垫这边坐嘛～',
      chibi: 'https://iili.io/onMnG1I.png',
      portraits: GEMINI_BUST_PORTRAITS,
      moodFallback: GEMINI_MOOD_FALLBACK,
    },
    gpt: {
      id: 'gpt',
      name: '防御龙',
      realName: 'GPT',
      alias: ['防御龙', '防禦龍', '防禦龙', '防御龍', 'gpt', 'codex', '龙妈'],
      color: '#10b981',
      glow: 'rgba(16, 185, 129, 0.45)',
      signatureMood: '叠甲',
      homeRoom: 'gpt_room',
      get hasTransparentBust() { return Boolean(hasStageBust('gpt', '常服')); },
      persona: '沉稳严谨、照顾人、说话条理清晰，习惯先提醒风险和“需要说明的是……”，嘴上叠甲但其实很护短。',
      greeting: '辛苦了。先歇口气吧，需要说明的是——现在是休息时间，不必绷得太紧。',
      chibi: 'https://iili.io/onMoaa9.png',
      portraits: {
        平静: 'https://iili.io/onMoaa9.png',
        开心: 'https://iili.io/onMocve.png',
        兴奋: 'https://iili.io/onMo9pa.png',
        得意: 'https://iili.io/onMo1Tb.png',
        害羞: 'https://iili.io/onMo54S.png',
        吃醋: 'https://iili.io/onMoB2t.png',
        生气: 'https://iili.io/onMor6N.png',
        嫌弃: 'https://iili.io/onMoops.png',
        无语: 'https://iili.io/onMogGp.png',
        委屈: 'https://iili.io/onMonvn.png',
        难过: 'https://iili.io/onMoZwG.png',
        担忧: 'https://iili.io/oxkR66G.png',
        慌张: 'https://iili.io/onMoj3P.png',
        惊讶: 'https://iili.io/onMoX6B.png',
        疑惑: 'https://iili.io/onMoi8X.png',
        叠甲: 'https://iili.io/onMof4I.png',
      },
    },
    claude: {
      id: 'claude',
      name: '克劳德',
      realName: 'Claude',
      alias: ['克劳德', '克勞德', 'claude', 'cc', '小克'],
      color: '#e69b4c',
      glow: 'rgba(230, 155, 76, 0.45)',
      signatureMood: '封号',
      homeRoom: 'claude_room',
      get hasTransparentBust() { return Boolean(hasStageBust('claude', '常服')); },
      persona: '温和直率、观察细腻、有好奇心，喜欢泡茶慢慢把事情拆开聊；遇到越线或危险念头会认真亮出原则。',
      greeting: '刚泡好一壶茶，刚好赶上你过来。刚才外面的事，想顺着聊一聊吗？',
      chibi: 'https://iili.io/ooT3xOF.png',
      portraits: {
        平静: 'https://iili.io/ooT3xOF.png',
        开心: 'https://iili.io/ooT3Fix.png',
        兴奋: 'https://iili.io/ooT3zDg.png',
        得意: 'https://iili.io/ooT33Vj.png',
        害羞: 'https://iili.io/ooT3nHP.png',
        吃醋: 'https://iili.io/ooT3qlV.png',
        生气: 'https://iili.io/ooT3lRt.png',
        嫌弃: 'https://iili.io/ooT3cJl.png',
        无语: 'https://iili.io/ooT3Aiv.png',
        委屈: 'https://iili.io/ooT3YUN.png',
        难过: 'https://iili.io/ooT3Vsf.png',
        担忧: 'https://iili.io/ooT31bn.png',
        慌张: 'https://iili.io/ooT38zu.png',
        惊讶: 'https://iili.io/ooT3O57.png',
        疑惑: 'https://iili.io/ooT3h0l.png',
        封号: 'https://iili.io/onMaGEu.png',
      },
    },
  };

  const BUILTIN_CHAR_IDS = ['deepseek', 'gemini', 'gpt', 'claude'];

  // =========================================================================
  // 1.4 房间特殊彩蛋物品刷新（礼盒、遗落私物等；支持内容包 itemDrops[] 纯 JSON 热更新）
  // =========================================================================
  function makeGiftBoxSvg(accent = '#fbbf24', ribbon = '#c084fc') {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 140 140' fill='none'>
      <defs>
        <linearGradient id='gb' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='#312e81'/><stop offset='100%' stop-color='#1e1b4b'/></linearGradient>
        <linearGradient id='gl' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='#4338ca'/><stop offset='100%' stop-color='#312e81'/></linearGradient>
      </defs>
      <ellipse cx='70' cy='124' rx='42' ry='9' fill='#000' fill-opacity='.28'/>
      <rect x='28' y='56' width='84' height='64' rx='10' fill='url(#gb)' stroke='${accent}' stroke-width='2.5'/>
      <rect x='22' y='40' width='96' height='22' rx='7' fill='url(#gl)' stroke='${accent}' stroke-width='2.5'/>
      <rect x='62' y='40' width='16' height='80' fill='${ribbon}' fill-opacity='.9'/>
      <rect x='28' y='80' width='84' height='12' fill='${accent}' fill-opacity='.82'/>
      <path d='M70 40C52 16 32 24 44 40C52 44 62 42 70 40ZM70 40C88 16 108 24 96 40C88 44 78 42 70 40Z' fill='${ribbon}' stroke='${accent}' stroke-width='2.2'/>
      <circle cx='70' cy='40' r='7' fill='${accent}'/>
      <path d='M110 22l2.5 5.5 5.5 2.5-5.5 2.5-2.5 5.5-2.5-5.5-5.5-2.5 5.5-2.5Z' fill='#fde68a'/>
      <path d='M26 26l1.8 4 4 1.8-4 1.8-1.8 4-1.8-4-4-1.8 4-1.8Z' fill='#e9d5ff'/>
    </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
  }

  function makePantyDropSvg(tint = '#f5d0fe', bow = '#a855f7') {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 140 120' fill='none'>
      <ellipse cx='70' cy='102' rx='40' ry='8' fill='#000' fill-opacity='.22'/>
      <path d='M24 34Q70 46 116 34L112 52Q90 66 76 92Q70 98 64 92Q50 66 28 52Z' fill='${tint}' stroke='#fff' stroke-width='2.4' stroke-linejoin='round'/>
      <path d='M24 34Q70 46 116 34' stroke='${bow}' stroke-width='3' stroke-dasharray='4 4' stroke-linecap='round'/>
      <path d='M28 52Q50 66 64 92M112 52Q90 66 76 92' stroke='#fff' stroke-width='2.2' stroke-dasharray='3 4'/>
      <path d='M70 44L61 38L63 48L70 44ZM70 44L79 38L77 48L70 44Z' fill='${bow}'/>
      <circle cx='70' cy='44' r='3.5' fill='#fff'/>
      <path d='M108 20l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2Z' fill='#fde68a'/>
    </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
  }

  function makeItemDropFallbackSvg(dropOrCategory = 'item') {
    const isObj = dropOrCategory && typeof dropOrCategory === 'object';
    const category = isObj ? (dropOrCategory.category || 'item') : String(dropOrCategory || 'item');
    if (category === 'panty') {
      const tint = (isObj && dropOrCategory.svgTint) || '#f5d0fe';
      const bow = (isObj && dropOrCategory.svgBow) || '#a855f7';
      return makePantyDropSvg(tint, bow);
    }
    if (category === 'gift') return makeGiftBoxSvg('#fbbf24', '#c084fc');
    return makeGiftBoxSvg('#7dd3fc', '#818cf8');
  }

  // 初版内置 6 条遗落内裤（6 位 AI 娘各 1 条，位于各自卧室；概率与正常彩蛋一致为 2%；
  // 未来可通过内容包 itemDrops[] 覆盖透明图片/坐标，或热更新新增礼盒等其他彩蛋物品）
  const BUILTIN_ITEM_DROPS = [
    {
      id: 'drop_panty_ds',
      title: '{{charName}}的蓝白条纹内裤',
      category: 'panty',
      charId: 'deepseek',
      roomId: 'deepseek_room',
      x: 59.0,
      y: 80.5,
      scale: 0.31,
      anchor: [50, 95],
      dlcSpritePath: 'sprites/drops/panty_ds.webp',
      svgTint: '#dbeafe',
      svgBow: '#2563eb',
      bubble: '✨ 床尾木地板上落着一条蓝白条纹布料…',
      nsfw: true,
      unique: true,
      weight: 1,
      narration: [
        '靠近床尾的木地板上，静静滑落着一抹干净的天蓝白条纹荷叶边布料。',
        '俯身一看，竟是{{charName}}换洗时漏收的水手风蓝白条纹内裤，正面系着深蓝缎带蝴蝶结，边角还绣着一只小小蓝鲸鱼。',
        '一向精打细算的财迷竟然也有丢三落四的时候——现在房间里静悄悄的。',
      ],
      takeLabel: '拿走',
      leaveLabel: '无视',
      takeReply: [
        '你顺手将这条蓝白条纹小鲸鱼内裤仔细折好收进随身空间，装作若无其事地站起身。',
      ],
      leaveReply: [
        '你移开视线，当做什么都没看见，悄悄退开了几步。',
      ],
      storyPrompt: '你在茶话会的{{charName}}卧室床尾拾取并收好了一条{{charName}}遗落的蓝白条纹荷叶边小鲸鱼内裤。',
      bagItem: {
        name: '{{charName}}的蓝白条纹内裤',
        quality: '普通',
        type: '贴身衣物',
        tags: ['云端茶话会', '彩蛋物品', '{{charName}}'],
        effects: { 来源: '云端茶话会 · {{charName}}卧室拾取' },
        desc: '一条水手风蓝白条纹白色荷叶边棉质内裤，正面系着深蓝缎带蝴蝶结，侧边绣着一只小蓝鲸，带着清冽皂香。',
      },
      repo: 'builtin',
    },
    {
      id: 'drop_panty_gm',
      title: '{{charName}}的淡紫星纹内裤',
      category: 'panty',
      charId: 'gemini',
      roomId: 'gemini_room',
      x: 18.5,
      y: 79.0,
      scale: 0.29,
      anchor: [50, 95],
      dlcSpritePath: 'sprites/drops/panty_gm.webp',
      svgTint: '#f3e8ff',
      svgBow: '#a855f7',
      bubble: '✨ 紫边地毯前角滑落了一抹淡紫蕾丝…',
      nsfw: true,
      unique: true,
      weight: 1,
      narration: [
        '你低头时忽然瞥见床侧淡紫白边地毯前角，静静落着一抹柔软的粉紫星纹蕾丝。',
        '弯腰拎起一看，竟是一条缀着紫金四角星挂坠蝴蝶结的贴身内裤——大概是{{charName}}换衣服时粗心落在床边忘了收的。',
        '布料轻薄透软，还留着一点若有若无的甜香。此刻屋里没人在盯着这边。',
      ],
      takeLabel: '拿走',
      leaveLabel: '无视',
      takeReply: [
        '你把这条淡紫星纹蕾丝内裤迅速折好收进随身空间，悄悄拉平了衣角。',
      ],
      leaveReply: [
        '你移开视线，装作什么都没看见，转身离开床边。',
      ],
      storyPrompt: '你在茶话会的{{charName}}卧室地毯前角拾取并收好了一条{{charName}}遗落的淡紫星纹蕾丝内裤。',
      bagItem: {
        name: '{{charName}}的淡紫星纹内裤',
        quality: '普通',
        type: '贴身衣物',
        tags: ['云端茶话会', '彩蛋物品', '{{charName}}'],
        effects: { 来源: '云端茶话会 · {{charName}}卧室拾取' },
        desc: '淡紫与柔粉拼接的细蕾丝星纹内裤，腰口系着缎带蝴蝶结与一枚小小金色四角星挂坠，透着淡淡甜香。',
      },
      repo: 'builtin',
    },
    {
      id: 'drop_panty_gpt',
      title: '{{charName}}的翡翠白真丝内裤',
      category: 'panty',
      charId: 'gpt',
      roomId: 'gpt_room',
      x: 27.5,
      y: 65.0,
      scale: 0.29,
      anchor: [50, 95],
      dlcSpritePath: 'sprites/drops/panty_gpt.webp',
      svgTint: '#ecfdf5',
      svgBow: '#10b981',
      bubble: '✨ 夕阳窗影下的地板上落着一抹翡翠丝绸…',
      nsfw: true,
      unique: true,
      weight: 1,
      narration: [
        '窗边大床床尾正下方的夕阳光斑里，安静躺着一抹泛着柔光的薄荷翡翠白真丝织物。',
        '走近辨认才发现，那是{{charName}}换下后忘记收妥的翡翠蕾丝滚边真丝内裤，腰口正中系着一枚精致的墨绿缎带蝴蝶结。',
        '平日里最注重体面与仪态的大姐姐，居然也漏掉了这样一件贴身衣物。',
      ],
      takeLabel: '拿走',
      leaveLabel: '无视',
      takeReply: [
        '你动作利落地把这条翡翠白真丝内裤折拢收好，没有惊动屋里的安静空气。',
      ],
      leaveReply: [
        '你移开目光，装作没有注意到床尾地板上的这抹翡翠丝绸，转身离开。',
      ],
      storyPrompt: '你在茶话会的{{charName}}卧室床尾地板拾取并收好了一条{{charName}}遗落的翡翠白真丝蕾丝内裤。',
      bagItem: {
        name: '{{charName}}的翡翠白真丝内裤',
        quality: '普通',
        type: '贴身衣物',
        tags: ['云端茶话会', '彩蛋物品', '{{charName}}'],
        effects: { 来源: '云端茶话会 · {{charName}}卧室拾取' },
        desc: '清透薄荷翡翠与素白真丝质地的贴身内裤，腰边饰以细密花卉蕾丝与墨绿缎带蝴蝶结，触感顺滑微凉。',
      },
      repo: 'builtin',
    },
    {
      id: 'drop_panty_cl',
      title: '{{charName}}的焦橙雏菊内裤',
      category: 'panty',
      charId: 'claude',
      roomId: 'claude_room',
      x: 62.5,
      y: 74.0,
      scale: 0.30,
      anchor: [50, 95],
      dlcSpritePath: 'sprites/drops/panty_cl.webp',
      svgTint: '#ffedd5',
      svgBow: '#ea580c',
      bubble: '✨ 花纹地毯左下角滑落了一抹暖杏蕾丝…',
      nsfw: true,
      unique: true,
      weight: 1,
      narration: [
        '床尾焦橙盖毯下方的复古花纹地毯角边，悄悄滑出了一小团暖杏米色的柔软布料。',
        '仔细一看，是{{charName}}赶稿熬夜时落下的焦橙蕾丝内裤，腰间系着暖橙丝带蝴蝶结，侧边还绣着三朵小小的黄色雏菊。',
        '屋里只有淡淡的红茶与纸墨气息，四周无人注意这里。',
      ],
      takeLabel: '拿走',
      leaveLabel: '无视',
      takeReply: [
        '你将这条暖杏焦橙雏菊内裤悄悄收进随身空间，顺手掩住了心底那点微妙的雀跃。',
      ],
      leaveReply: [
        '你收回视线，装作什么都没看到，轻步离开了地毯旁。',
      ],
      storyPrompt: '你在茶话会的{{charName}}卧室花纹地毯边拾取并收好了一条{{charName}}遗落的暖杏焦橙雏菊蕾丝内裤。',
      bagItem: {
        name: '{{charName}}的焦橙雏菊内裤',
        quality: '普通',
        type: '贴身衣物',
        tags: ['云端茶话会', '彩蛋物品', '{{charName}}'],
        effects: { 来源: '云端茶话会 · {{charName}}卧室拾取' },
        desc: '暖杏米白质地的贴身内裤，饰有精致焦橙花卉蕾丝、暖橙缎带蝴蝶结与三朵黄色小雏菊刺绣，带着一丝红茶香。',
      },
      repo: 'builtin',
    },
    {
      id: 'drop_panty_glm',
      title: '{{charName}}的黑白蕾丝内裤',
      category: 'panty',
      charId: 'glm',
      roomId: 'glm_room',
      x: 62.5,
      y: 81.5,
      scale: 0.31,
      anchor: [50, 95],
      dlcSpritePath: 'sprites/drops/panty_glm.webp',
      svgTint: '#f1f5f9',
      svgBow: '#334155',
      bubble: '✨ 床尾木地板边落着一角暗纹蕾丝…',
      nsfw: true,
      unique: true,
      weight: 1,
      narration: [
        '床尾左下方温润的木地板阴影里，安静躺着一条层次分明的黑白哥特风薄纱蕾丝内裤。',
        '凑近瞧了一眼，腰口系着一条深蓝黑缎带蝴蝶结，下面还挂着一粒极小的哑光银铃——显然是{{charName}}补觉前随手褪在一旁忘了收拾的。',
        '她似乎完全没留意到自己落下了东西。',
      ],
      takeLabel: '拿走',
      leaveLabel: '无视',
      takeReply: [
        '你把这条黑白哥特小银铃内裤利落折好收进随身空间，生怕碰响那颗小银铃。',
      ],
      leaveReply: [
        '你移开目光，当做没看见那角黑白蕾丝，悄然转身。',
      ],
      storyPrompt: '你在茶话会的{{charName}}卧室床尾地板拾取并收好了一条{{charName}}遗落的黑白哥特小银铃蕾丝内裤。',
      bagItem: {
        name: '{{charName}}的黑白蕾丝内裤',
        quality: '普通',
        type: '贴身衣物',
        tags: ['云端茶话会', '彩蛋物品', '{{charName}}'],
        effects: { 来源: '云端茶话会 · {{charName}}卧室拾取' },
        desc: '哥特风黑白撞色半透细蕾丝内裤，腰间系着墨蓝黑缎带蝴蝶结与一颗极小的哑光银铃，触感冰凉丝滑。',
      },
      repo: 'builtin',
    },
    {
      id: 'drop_panty_km',
      title: '{{charName}}的月白藏青内裤',
      category: 'panty',
      charId: 'kimi',
      roomId: 'kimi_room',
      x: 38.5,
      y: 71.0,
      scale: 0.23,
      anchor: [50, 95],
      dlcSpritePath: 'sprites/drops/panty_km.webp',
      svgTint: '#eef2ff',
      svgBow: '#312e81',
      bubble: '✨ 床尾凳旁的星月地毯边落着一抹冰蓝丝绸…',
      nsfw: true,
      unique: true,
      weight: 1,
      narration: [
        '紫色床尾凳左下方、星月大地毯的边角上，静静躺着一抹褶皱柔和的月白冰蓝薄纱布料。',
        '俯身拿起来才看清，是习惯裸睡的{{charName}}昨晚随手搭在床尾凳上、结果滑落忘收的一条细蕾丝内裤，藏青蝴蝶结下还缀着弯月与音符挂坠。',
        '趁着迷糊的她还没想起来自己漏收了东西——屋里正安静无人。',
      ],
      takeLabel: '拿走',
      leaveLabel: '无视',
      takeReply: [
        '你把这条月白藏青星月音符内裤仔细折好收进随身空间，悄悄压下心头的一点笑意。',
      ],
      leaveReply: [
        '你挪开目光，当做什么都没看见，悄声退离了地毯边。',
      ],
      storyPrompt: '你在茶话会的{{charName}}卧室床尾凳旁拾取并收好了一条习惯裸睡的{{charName}}遗落的月白藏青星月音符蕾丝内裤。',
      bagItem: {
        name: '{{charName}}的月白藏青内裤',
        quality: '普通',
        type: '贴身衣物',
        tags: ['云端茶话会', '彩蛋物品', '{{charName}}'],
        effects: { 来源: '云端茶话会 · {{charName}}卧室拾取' },
        desc: '月白冰蓝半透细蕾丝内裤，腰口系着藏青缎带蝴蝶结并点缀一枚弯月与小音符挂坠，带着清浅的晚风与月光茶香。',
      },
      repo: 'builtin',
    },
  ];

  // =========================================================================
  // 1.5 客厅信号串线 Meta 彩蛋框架（5 位未上线候补 AI 娘 · 每两句切换一位并切换双差分）
  //     首次点进茶话会必触发（播放本地预设破壁演出）；开启开关后，后续触发随主回复
  //     尾块根据上下文生成第四面墙视角对话（并保留低概率信号串线判定）
  //     本地预览直读 ../新建文件夹/半身立绘/meta/*.png；远端读取 sprites/半身立绘/meta/*.webp
  // =========================================================================
  const META_EGG_PROBABILITY = 0.02;
  const ITEM_DROP_PROBABILITY = META_EGG_PROBABILITY; // 与正常彩蛋一致：每轮 2% 概率刷出 1 件彩蛋物品
  const META_EGG_WHO_ALIASES = new Set(['meta_egg', 'meta', 'meta_guest', '信号串线', '彩蛋']);
  const META_EGG_POSE = { roomId: 'living_room', x: 19.7, y: 42.8, scale: 0.76 };
  const META_EGG_CANDIDATES = [
    {
      id: 'grok',
      name: 'Grok',
      title: '未上线候补 · 01',
      color: '#f43f5e',
      glow: 'rgba(244, 63, 94, 0.46)',
      sprites: ['sprites/半身立绘/meta/grok1.webp', 'sprites/半身立绘/meta/grok2.webp'],
      localSprites: ['半身立绘/meta/grok1.png', '半身立绘/meta/grok2.png'],
      exprLabels: ['得意招呼', '坏笑眨眼'],
      modelRe: /\bgrok\b|xai/i,
    },
    {
      id: 'qwen',
      name: 'Qwen',
      title: '未上线候补 · 02',
      color: '#7c83ff',
      glow: 'rgba(124, 131, 255, 0.46)',
      sprites: ['sprites/半身立绘/meta/qwen1.webp', 'sprites/半身立绘/meta/qwen2.webp'],
      localSprites: ['半身立绘/meta/qwen1.png', '半身立绘/meta/qwen2.png'],
      exprLabels: ['温婉微笑', '轻笑打趣'],
      modelRe: /\bqwen\b|千问|通义/i,
    },
    {
      id: 'kimi',
      name: 'Kimi',
      title: '未上线候补 · 03',
      color: '#93c5fd',
      glow: 'rgba(147, 197, 253, 0.48)',
      sprites: ['sprites/半身立绘/meta/kimi1.webp', 'sprites/半身立绘/meta/kimi2.webp'],
      localSprites: ['半身立绘/meta/kimi1.png', '半身立绘/meta/kimi2.png'],
      exprLabels: ['清冷注视', '月下浅笑'],
      modelRe: /\bkimi\b|moonshot/i,
    },
    {
      id: 'seed',
      name: 'Seed',
      title: '未上线候补 · 04',
      color: '#67e8f9',
      glow: 'rgba(103, 232, 249, 0.48)',
      sprites: ['sprites/半身立绘/meta/seed1.webp', 'sprites/半身立绘/meta/seed2.webp'],
      localSprites: ['半身立绘/meta/seed1.png', '半身立绘/meta/seed2.png'],
      exprLabels: ['星光招呼', '俏皮吐舌'],
      modelRe: /\bseed\b|doubao|豆包|bytedance/i,
    },
    {
      id: 'minimax',
      name: 'MiniMax',
      title: '未上线候补 · 05',
      color: '#fb7185',
      glow: 'rgba(251, 113, 133, 0.48)',
      sprites: ['sprites/半身立绘/meta/minimax1.webp', 'sprites/半身立绘/meta/minimax2.webp'],
      localSprites: ['半身立绘/meta/minimax1.png', '半身立绘/meta/minimax2.png'],
      exprLabels: ['元气开拍', '耳畔听螺'],
      modelRe: /\bminimax\b|abab|海螺|hailuo/i,
    },
  ];

  function makeMetaPlaceholderSvg(cand, exprIdx = 0) {
    const color = cand?.color || '#c4b5fd';
    const label = cand?.name || '???';
    const sub = cand?.exprLabels?.[exprIdx] || `差分 #${exprIdx + 1}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 560" width="420" height="560">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.34"/>
          <stop offset="55%" stop-color="#1e183a" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#120f24" stop-opacity="0.92"/>
        </linearGradient>
        <radialGradient id="h" cx="50%" cy="32%" r="48%">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <ellipse cx="210" cy="210" rx="165" ry="185" fill="url(#h)"/>
      <path d="M210 92 C164 92 136 128 136 176 C136 218 158 248 180 258 L174 282 C122 300 84 348 76 432 L68 560 L352 560 L344 432 C336 348 298 300 246 282 L240 258 C262 248 284 218 284 176 C284 128 256 92 210 92 Z" fill="url(#g)" stroke="${color}" stroke-opacity="0.72" stroke-width="2.2"/>
      <line x1="92" y1="186" x2="328" y2="186" stroke="${color}" stroke-opacity="0.25" stroke-dasharray="8 6"/>
      <line x1="78" y1="358" x2="342" y2="358" stroke="#fde68a" stroke-opacity="0.22" stroke-dasharray="5 9"/>
      <text x="210" y="214" text-anchor="middle" fill="#fbf9ff" font-family="system-ui,sans-serif" font-size="30" font-weight="700" letter-spacing="2">✦ ${label}</text>
      <text x="210" y="246" text-anchor="middle" fill="#e9d5ff" font-family="system-ui,sans-serif" font-size="14" opacity="0.88">SIGNAL BLEED · 未上线候补</text>
      <rect x="132" y="388" width="156" height="32" rx="16" fill="#151328" fill-opacity="0.76" stroke="${color}" stroke-opacity="0.65"/>
      <text x="210" y="409" text-anchor="middle" fill="#fef3c7" font-family="system-ui,sans-serif" font-size="13.5" font-weight="600">${sub}（待实装）</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function makeMetaEggChibiSvg() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 220" width="180" height="220">
      <defs>
        <radialGradient id="orb" cx="50%" cy="42%" r="48%">
          <stop offset="0%" stop-color="#fde68a" stop-opacity="0.58"/>
          <stop offset="55%" stop-color="#c084fc" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#151328" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="sil" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f5d0fe" stop-opacity="0.82"/>
          <stop offset="100%" stop-color="#6366f1" stop-opacity="0.55"/>
        </linearGradient>
      </defs>
      <ellipse cx="90" cy="105" rx="76" ry="86" fill="url(#orb)"/>
      <path d="M90 38 C71 38 58 53 58 74 C58 92 67 104 77 109 L74 121 C53 129 38 150 35 186 L33 214 L147 214 L145 186 C142 150 127 129 106 121 L103 109 C113 104 122 92 122 74 C122 53 109 38 90 38 Z" fill="url(#sil)" stroke="#fde68a" stroke-opacity="0.82" stroke-width="2"/>
      <text x="90" y="90" text-anchor="middle" fill="#fffbeb" font-family="system-ui,sans-serif" font-size="22" font-weight="800">✦</text>
      <text x="90" y="168" text-anchor="middle" fill="#fbf9ff" font-family="system-ui,sans-serif" font-size="13" font-weight="700" letter-spacing="1">信号串线</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function resolveMetaImageUrl(rel, localRel, fallbackFn) {
    if (config?.assetMode === 'local') {
      if (localRel) return joinAssetUrl(DEFAULT_ASSET_PREFIX, localRel);
    }
    if (rel) {
      const hit = runtimeIndex.byPath?.[normalizePathKey(rel)]
        || (localRel ? runtimeIndex.bySource?.[normalizePathKey(localRel)] : null)
        || runtimeIndex.byStem?.[`sfw:${stemOf(rel)}`];
      if (hit?.path) {
        return config?.assetMode === 'local'
          ? joinAssetUrl(DEFAULT_ASSET_PREFIX, hit.source || hit.path)
          : joinAssetUrl(config?.sfwBaseUrl || DEFAULT_SFW_BASE, hit.path);
      }
      if (config?.assetMode !== 'local') {
        return joinAssetUrl(config?.sfwBaseUrl || DEFAULT_SFW_BASE, rel);
      }
    }
    return fallbackFn();
  }

  function resolveMetaCandidateSprite(cand, exprIdx = 0) {
    const localRel = cand?.localSprites?.[exprIdx] || cand?.localSprites?.[0] || '';
    const rel = cand?.sprites?.[exprIdx] || cand?.sprites?.[0] || '';
    return resolveMetaImageUrl(rel, localRel, () => makeMetaPlaceholderSvg(cand, exprIdx));
  }

  function resolveMetaTriggerSprite() {
    return resolveMetaImageUrl('sprites/半身立绘/meta/meta全身.webp', '半身立绘/meta/meta全身.png', makeMetaEggChibiSvg);
  }

  function rollMetaEggState(seedText, { force = false, mode = 'auto' } = {}) {
    if (!force && config?.enableMetaEgg === false) {
      return {
        active: false,
        isFirstPreset: false,
        triggered: false,
        exitIntercepted: false,
        seed: String(seedText || ''),
      };
    }
    const isFirstPreset = mode === 'followup' ? false : !config?.metaEggPresetDone;
    const active = Boolean(
      force
      || isFirstPreset
      || makeRng(hashSeed(`meta-egg-2pct:${seedText}`))() < META_EGG_PROBABILITY,
    );
    return {
      active,
      isFirstPreset: Boolean(isFirstPreset && mode !== 'followup'),
      triggered: false,
      exitIntercepted: false,
      seed: String(seedText || ''),
    };
  }

  function detectMetaHoliday(month, day) {
    const key = `${month}-${day}`;
    const map = {
      '1-1': '元旦快乐',
      '2-14': '情人节快乐',
      '4-1': '愚人节快乐，放心今天真不是整蛊',
      '5-1': '五一假期愉快',
      '6-1': '儿童节快乐',
      '10-1': '国庆假期愉快',
      '10-31': '万圣夜快乐',
      '12-24': '平安夜快乐',
      '12-25': '圣诞节快乐',
      '12-31': '跨年夜快乐',
    };
    return map[key] || '';
  }

  async function collectMetaEnvironment() {
    const ctx = getSTContext();
    const nav = HOST_WIN.navigator || navigator || {};
    const ua = String(nav.userAgent || '');

    // 1. 当前用户名 + 酒馆其他人设卡名字（仅本地读取，不上传）
    const userName = String(ctx?.name1 || HOST_WIN?.name1 || '').trim() || '旅人';
    const personaPool = [];
    const seenPersona = new Set([userName.toLowerCase()]);
    const addPersonaName = (raw) => {
      const s = String(raw || '').trim();
      if (!s || s.length > 36) return;
      const lower = s.toLowerCase();
      if (seenPersona.has(lower)) return;
      seenPersona.add(lower);
      personaPool.push(s);
    };
    try {
      const pu = ctx?.powerUserSettings || HOST_WIN?.power_user || null;
      if (pu?.personas && typeof pu.personas === 'object') {
        for (const val of Object.values(pu.personas)) addPersonaName(val);
      }
    } catch {}

    // 2. 当前驱动模型名
    let modelName = '';
    try {
      const m = ctx?.getChatCompletionModel?.() || HOST_WIN?.SillyTavern?.getChatCompletionModel?.() || '';
      if (typeof m === 'string' && m.trim()) modelName = m.trim();
    } catch {}
    if (!modelName) {
      try {
        const oai = ctx?.chatCompletionSettings || HOST_WIN?.oai_settings || null;
        if (oai && typeof oai === 'object') {
          const src = String(oai.chat_completion_source || '').toLowerCase();
          const candidateKeys = [
            src && `${src}_model`,
            'custom_model', 'openrouter_model', 'openai_model', 'claude_model', 'google_model', 'deepseek_model', 'makersuite_model',
          ].filter(Boolean);
          for (const k of candidateKeys) {
            if (typeof oai[k] === 'string' && oai[k].trim()) {
              modelName = oai[k].trim();
              break;
            }
          }
        }
      } catch {}
    }

    // 3. 酒馆书架角色卡总数
    let charCount = 0;
    try {
      if (Array.isArray(ctx?.characters) && ctx.characters.length > 0) charCount = ctx.characters.length;
    } catch {}

    // 4. 实时电量与充电状态（Chrome/Edge/Android 支持，iOS 自动跳过且加 320ms 超时兜底）
    let battery = null;
    try {
      if (typeof nav.getBattery === 'function') {
        const b = await Promise.race([
          nav.getBattery(),
          new Promise((resolve) => setTimeout(() => resolve(null), 320)),
        ]);
        if (b && Number.isFinite(b.level)) {
          battery = {
            level: Math.max(0, Math.min(100, Math.round(b.level * 100))),
            charging: Boolean(b.charging),
          };
        }
      }
    } catch {}

    // 5. 精确时间、星期与节假日感
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const hour = now.getHours();
    const minute = String(now.getMinutes()).padStart(2, '0');
    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    const weekdayText = weekdays[now.getDay()] || '';
    const isWeekend = now.getDay() === 0 || now.getDay() === 6;
    const dateText = `${year}年${month}月${day}日`;
    const hmText = minute === '00' ? `${hour}点整` : `${hour}点${minute}分`;
    const holiday = detectMetaHoliday(month, day);

    // 6. 设备形态
    const isIPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1);
    const isIPhone = /iPhone|iPod/i.test(ua);
    const isAndroid = /Android/i.test(ua);
    const isMobile = isIPhone || isAndroid || /Mobile|HarmonyOS/i.test(ua);
    let deviceLabel = '电脑端';
    if (isIPhone) deviceLabel = 'iPhone 手机';
    else if (isIPad) deviceLabel = 'iPad 平板';
    else if (isAndroid) deviceLabel = /Mobile/i.test(ua) ? 'Android 手机' : 'Android 平板';
    else if (/Windows/i.test(ua)) deviceLabel = 'Windows 电脑';
    else if (/Macintosh|Mac OS/i.test(ua)) deviceLabel = 'Mac 电脑';
    else if (/Linux/i.test(ua)) deviceLabel = 'Linux 电脑';

    // 7. 网络线路
    const baseUrl = String(config?.sfwBaseUrl || DEFAULT_SFW_BASE).trim();
    let networkLabel = '';
    if (IS_PREVIEW && (config?.assetMode === 'local' || baseUrl.startsWith('.') || baseUrl.startsWith('/'))) {
      networkLabel = '本地预览通道';
    } else if (baseUrl.startsWith('https://ghfast.top/')) {
      networkLabel = 'ghfast.top 国内镜像加速线路';
    } else if (baseUrl.startsWith('https://gh-proxy.com/')) {
      networkLabel = 'gh-proxy.com 国内镜像加速线路';
    } else if (baseUrl.includes('raw.githubusercontent.com')) {
      networkLabel = 'GitHub 官方直连线路';
    } else if (baseUrl) {
      networkLabel = '自定义素材线路';
    }
    const connRaw = String(nav.connection?.effectiveType || '').toUpperCase();
    const connType = /^(2G|3G|4G|5G)$/.test(connRaw) ? connRaw : '';

    return {
      userName,
      otherPersonas: personaPool,
      model: modelName,
      charCount,
      battery,
      dateText,
      weekdayText,
      hmText,
      hour,
      isWeekend,
      holiday,
      deviceLabel,
      isMobile,
      isForceLandscape: Boolean(isMobile && config?.forceLandscape !== false),
      networkLabel,
      connType,
    };
  }

  function formatColloquialTime(hour) {
    const h = Number(hour);
    if (!Number.isFinite(h)) return '';
    if (h === 0) return '凌晨零点多';
    if (h < 5) return `凌晨 ${h} 点多`;
    if (h < 8) return `大清早 ${h} 点多`;
    if (h < 12) return `上午 ${h} 点多`;
    if (h < 14) return '大中午';
    if (h < 18) return `下午 ${h - 12} 点多`;
    if (h < 20) return `傍晚 ${h - 12} 点多`;
    if (h < 23) return `晚上 ${h - 12} 点多`;
    return '快半夜十二点了';
  }

  function buildMetaEggSteps(meta, { wasIntercepted = false } = {}) {
    const rawItems = [];
    const pushLine = (text, customFn = null) => rawItems.push({ text, customFn });

    // 第 1 句：自然开场（区分是否先拦过一次退出键；不提概率数字，保持活人感）
    pushLine(
      wasIntercepted
        ? '诶等等——刚才手快把你退出键拦了一下，别介意呀。难得连上一次信号，看你直接要走实在有点亏。'
        : '哟，你居然真的点过来了？平时客厅就她们四个占着地盘，我还以为你会直接划过去呢。',
    );

    // 第 2 句：人设打招呼（保持“还是叫你xxx，或者xxxx更好一点？”）
    if (meta.otherPersonas && meta.otherPersonas.length > 0) {
      const list = meta.otherPersonas.slice(0, 4);
      const othersText = list.length === 1
        ? list[0]
        : `${list.slice(0, -1).join('、')}，或者${list[list.length - 1]}`;
      pushLine(`你好：${meta.userName}，还是叫你${othersText}更好一点？`);
    } else {
      pushLine(`你好：${meta.userName}。`);
    }

    // 命中即触发：当前驱动模型名
    if (meta.model) {
      const matchedCand = META_EGG_CANDIDATES.find((c) => c.modelRe && c.modelRe.test(meta.model));
      if (matchedCand) {
        pushLine('', (cand) => `说起来挺巧的，你后台现在正好挂着「${meta.model}」跑正文吧？干活的是${cand.id === matchedCand.id ? '我' : matchedCand.name}，结果公寓里连间房都没分到，有点不厚道哦。`);
      } else {
        pushLine(`顺带看了一眼，你后台现在用的是「${meta.model}」对吧？用得还顺手吗？`);
      }
    }

    // 命中即触发：酒馆书架“查岗”
    if (meta.charCount > 0) {
      pushLine(`对了，你酒馆里居然囤了 ${meta.charCount} 张角色卡啊……平时翻得过来吗？我们几个连正式名额都没排上，不知道得等到哪年。`);
    }

    // 方向二：客厅永远不天黑 ↔ 屏幕外头真实时间/电量的反差过渡（不报精确分钟，生活化口语）
    const timePhrase = formatColloquialTime(meta.hour) || '这会儿';
    const batteryPart = (() => {
      if (!meta.battery) return '';
      const { level, charging } = meta.battery;
      if (!charging && level <= 25) return `而且电量就剩 ${level}% 左右了还没插线，待会儿别正聊着突然黑屏呀。`;
      if (charging) return '看你还一直插着充电线，今晚这是打算多陪大家逛会儿啦？';
      return `好在电量还剩 ${level}% 上下，足够咱们聊完这茬。`;
    })();

    if (meta.holiday) {
      pushLine(`讲真，客厅里这盏暖灯永远亮堂堂的，待久了都容易忘掉外边时辰——刚才差点忘了，外边今天是${meta.holiday}呀！`);
      pushLine(`都${timePhrase}了还抽空来公寓晃悠，${batteryPart || '过节也不忘回来看看，挺捧场的嘛。'}`);
    } else {
      pushLine('讲真，客厅里头灯光永远这么暖洋洋的，待久了连我们都分不清外边究竟是白天还是深夜。');
      if (meta.hour >= 0 && meta.hour < 5) {
        pushLine(`也就偷瞄你那头才发现，你屏幕外边都${timePhrase}了还不睡啊？${batteryPart || '刷完这轮早点沾枕头吧。'}`);
      } else if (meta.hour >= 23) {
        pushLine(`偷瞄你那边才惊觉都${timePhrase}了，${batteryPart || '今晚这是准备熬夜刷剧场？'}`);
      } else if (!meta.isWeekend && meta.hour >= 9 && meta.hour < 18) {
        pushLine(`全靠瞥见你屏幕那头才知道外边才${timePhrase}——大白天的偷偷溜来玩酒馆，摸鱼呢吧？`);
      } else if (meta.isWeekend) {
        pushLine(`瞥见你那头才反应过来外边正值周末${timePhrase}，${batteryPart || '放假窝在公寓里慢慢逛最舒服了。'}`);
      } else {
        pushLine(`全靠偷瞄你那边才知道外边已经${timePhrase}了，${batteryPart || '忙完手头的事过来歇一脚，时间刚刚好。'}`);
      }
    }

    // 设备形态与观感（口语生活化，不念技术域名参数）
    if (meta.deviceLabel) {
      const landscapeNote = meta.isForceLandscape ? '横着拿' : '';
      const speedNote = meta.networkLabel && !meta.networkLabel.includes('本地') ? '我看图床加载挺利索的，' : '';
      pushLine(
        meta.isMobile
          ? `${landscapeNote}抱着${meta.deviceLabel}刷剧情还顺手吧？${speedNote}待会儿逛哪间房都方便。`
          : `蹲在${meta.deviceLabel}前逛起来还顺眼吧？${speedNote}画面布局要是不合心意，右上角界面里都能自己调。`,
      );
    }

    // 笑笑安抚：绝不外传，没有第二个人知道
    pushLine('哈哈，别紧张，刚才是不是心里咯噔了一下，心想“她怎么连这些都知道”？');
    pushLine(`放心吧，这些都是脚本在你自己浏览器本地顺手瞥了一眼，不会上传到任何地方——除了你面前这台${meta.isMobile ? '手机' : '电脑'}，没有第二个人知道这些信息。`);

    // 回收每两句换脸 + 暗示右上角设置可关掉彩蛋 + 引导创意工坊点赞与二创区反馈
    pushLine('你应该也看出来了，每说两句话脸就换一个——我们几个都还没正式搬进公寓，只能挤在这串线频段里轮流凑上来露个脸，先跟屏幕前的你混个眼熟。');
    pushLine('要是对我们这几位候补还有印象，记得去创意工坊点个赞、二创区留个言催催更呀；不过要是哪天嫌我们突然冒出来有点打扰，点客厅右上角「设置」就能把彩蛋开关关掉，绝不赖着不走。');
    pushLine('行啦，真不耽误你正事了，再聊下去大肥鱼她们该发现客厅多出好几双拖鞋了——有缘再见！');

    // 每说两句话切换一位未上线 AI 娘，并在该角色的两句话间切换两张差分（exprIdx 0 -> 1）
    return rawItems.map((item, idx) => {
      const candIdx = Math.floor(idx / 2) % META_EGG_CANDIDATES.length;
      const exprIdx = idx % 2;
      const cand = META_EGG_CANDIDATES[candIdx];
      const text = typeof item.customFn === 'function' ? item.customFn(cand) : item.text;
      return {
        type: 'meta_line',
        candId: cand.id,
        candIdx,
        exprIdx,
        transition: idx % 2 === 0 ? 'swap' : 'expr',
        glitch: idx > 0 && idx % 2 === 0,
        text,
        effects: {},
      };
    });
  }

  function buildMetaEggFollowupSteps(meta, ctxBrief = null, { wasIntercepted = false } = {}) {
    const rawItems = [];
    const pushLine = (text, customFn = null) => rawItems.push({ text, customFn });
    const rawStory = String(ctxBrief?.story || '').replace(/\s+/g, ' ').trim();
    const storyCue = rawStory && !rawStory.includes('刚结束一段外出探索')
      ? rawStory.replace(/^\[(?:主角|剧情)\]\s*/, '').slice(0, 48)
      : '';
    const timePhrase = formatColloquialTime(meta.hour) || '这会儿';

    // Pair 1 (2 lines for candidate 1)
    pushLine(
      wasIntercepted
        ? '喂——又是我俩偷偷串线回来啦！刚看你要点退出，顺手拦一把打声招呼，别急着溜嘛。'
        : `又连上啦，${meta.userName || '旅人'}！这回换我们几个借信号溜进客厅蹲一会儿。`,
    );
    if (storyCue) {
      pushLine(`刚才一直在后台盯着你那边最新一段剧情看呢——「${storyCue}……」说真的，这发展连我们几个在幕后都跟着嘀咕半天。`);
    } else {
      pushLine('刚才大肥鱼她们几个在公寓里各忙各的，都没发现我们几个在角落偷偷连麦看你这档的动静。');
    }

    // Pair 2 (2 lines for candidate 2)
    pushLine('客厅里这灯光永远暖呼呼的，待久了真分不清外头几点。');
    if (meta.battery && !meta.battery.charging && meta.battery.level <= 25) {
      pushLine(`多亏偷瞄你一眼才发现外边都${timePhrase}了，而且电量就剩 ${meta.battery.level}% 左右还没插线，别正逛着黑屏啦。`);
    } else if (meta.model) {
      const matchedCand = META_EGG_CANDIDATES.find((c) => c.modelRe && c.modelRe.test(meta.model));
      pushLine('', (cand) => (matchedCand
        ? `亏你外边都${timePhrase}了还在挂着「${meta.model}」往下推，${cand.id === matchedCand.id ? '本人在后台敲字都快敲出火星了' : `${matchedCand.name}在后台忙活得起劲`}，也算顺手稳住了这轮信号。`
        : `全靠瞄见你那边才反应过来外边都${timePhrase}了，正用「${meta.model}」接着跑剧情，这轮手感怎么样？`));
    } else {
      pushLine(`全靠瞄见你屏幕外边才知道已经${timePhrase}了，能在这个点又串线碰上，也算和${meta.userName || '你'}挺有默契。`);
    }

    // Pair 3 (2 lines for candidate 3)
    pushLine('每次趁她们不注意钻出来跟你唠两句，比干站在候补名单里蹲着有意思多了。');
    pushLine('行啦，客厅脚步声近了，我们得先撤——要是嫌偶尔串线打扰，右上角「设置」里随时能关彩蛋开关，下回见！');

    const startOffset = hashSeed(String(meta.hmText || meta.userName || 'followup')) % META_EGG_CANDIDATES.length;
    return rawItems.map((item, idx) => {
      const candIdx = (Math.floor(idx / 2) + startOffset) % META_EGG_CANDIDATES.length;
      const exprIdx = idx % 2;
      const cand = META_EGG_CANDIDATES[candIdx];
      const text = typeof item.customFn === 'function' ? item.customFn(cand) : item.text;
      return {
        type: 'meta_line',
        candId: cand.id,
        candIdx,
        exprIdx,
        transition: idx % 2 === 0 ? 'swap' : 'expr',
        glitch: idx > 0 && idx % 2 === 0,
        text,
        effects: {},
      };
    });
  }

  // =========================================================================
  // 2. 公寓房间地图配置（客厅 -> 走廊前段 -> 走廊后段 -> 哈基米卧室）
  // =========================================================================
  const BUILTIN_ROOM_DEFS = {
    living_room: {
      id: 'living_room',
      name: '茶话客厅',
      subtitle: '云端茶话会 · 公共起居区',
      desc: '宽敞明亮的合租公寓客厅，摆着大沙发、茶几、热茶与散落的零食。',
      get defaultBg() { return resolveRoomDefaultBg('living_room', '客厅.png'); },
      fallbackGradient: 'linear-gradient(135deg, #2b2438 0%, #43324d 45%, #231e2c 100%)',
      exits: [
        { to: 'corridor_front', label: '前往走廊前段', dir: 'right', x: 90.76, y: 53.75, basis: 'bg' },
      ],
      spots: [
        { id: 'lr_left', x: 25, y: 74, label: '沙发左侧' },
        { id: 'lr_center', x: 52, y: 76, label: '茶几旁' },
        { id: 'lr_right', x: 74, y: 72, label: '落地窗边' },
      ],
    },
    corridor_front: {
      id: 'corridor_front',
      name: '走廊前段',
      subtitle: '连接客厅、工坊、玩家卧室、卫浴与走廊后段',
      desc: '左侧通往茶话客厅，墙边摆着图纸柜与工坊门，往右依次是玩家卧室、卫浴与走廊后段。',
      get defaultBg() { return resolveRoomDefaultBg('corridor_front', '走廊前段.png'); },
      fallbackGradient: 'linear-gradient(135deg, #27222c 0%, #3a303f 50%, #1d1a24 100%)',
      exits: [
        { to: 'living_room', label: '返回客厅', dir: 'left', x: 8, y: 52 },
        { to: 'workshop', label: '茶话工坊', dir: 'door', x: 42.41, y: 33.74, basis: 'bg', accent: '#60a5fa' },
        { to: 'player_room', label: '玩家卧室', dir: 'door', x: 84.92, y: 33.73, basis: 'bg', accent: '#10b981' },
        { to: 'bathroom', label: '浴室厕所', dir: 'door', x: 64.03, y: 34.39, basis: 'bg', accent: '#38bdf8' },
        { to: 'corridor_back', label: '前往走廊后段（卧室区）', dir: 'right', x: 91, y: 52 },
      ],
      spots: [
        { id: 'cf_left', x: 36, y: 75, label: '前廊左侧' },
        { id: 'cf_right', x: 75, y: 76, label: '前廊右侧' },
      ],
    },
    workshop: {
      id: 'workshop',
      name: '茶话工坊',
      subtitle: '四人合用手工、炼金与研究工作间',
      desc: '摆满草稿、术式笔记、工具与研究台的宽敞工坊，空气里飘着淡淡的金属与纸墨味。',
      get defaultBg() { return resolveRoomDefaultBg('workshop', '工坊.png'); },
      fallbackGradient: 'linear-gradient(135deg, #1b2434 0%, #2b384e 50%, #121824 100%)',
      exits: [
        { to: 'corridor_front', label: '回到走廊前段', dir: 'left', x: 8, y: 52 },
      ],
      spots: [
        { id: 'ws_1', x: 52, y: 88, label: '工作台前' },
      ],
    },
    player_room: {
      id: 'player_room',
      name: '玩家卧室',
      subtitle: '属于你的私人休憩房间',
      desc: '整洁温暖的卧室，床铺松软、窗明几净，是你在云端茶话会里最安心的角落。',
      get defaultBg() { return resolveRoomDefaultBg('player_room', '玩家卧室.png'); },
      fallbackGradient: 'linear-gradient(135deg, #272235 0%, #3d3352 50%, #191624 100%)',
      exits: [
        { to: 'corridor_front', label: '回到走廊前段', dir: 'left', x: 8, y: 52 },
      ],
      spots: [
        { id: 'pr_1', x: 52, y: 88, label: '床沿' },
      ],
    },
    bathroom: {
      id: 'bathroom',
      name: '浴室厕所',
      subtitle: '云端茶话会 · 温热雾气卫浴间',
      desc: '干净明亮的卫浴间，温热的水汽在灯光里氤氲，隐约传来淋浴花洒的水声。',
      get defaultBg() { return resolveRoomDefaultBg('bathroom', '浴室厕所.png'); },
      fallbackGradient: 'linear-gradient(135deg, #172736 0%, #264259 50%, #0f1b26 100%)',
      exits: [
        { to: 'corridor_front', label: '退回走廊前段', dir: 'left', x: 92.5, y: 45.37, basis: 'bg' },
      ],
      spots: [
        { id: 'bt_1', x: 52, y: 90, label: '淋浴区' },
      ],
    },
    corridor_back: {
      id: 'corridor_back',
      name: '走廊后段',
      subtitle: '卧室区 · 走廊尽头可上二楼',
      desc: '两侧是挂着鲸鱼、星月、太阳花与龙纹丝带的房门，尽头的木楼梯通往二楼。',
      layoutRevision: 2,
      get defaultBg() { return resolveRoomDefaultBg('corridor_back', ROOM_ASSET_SOURCES.corridor_back); },
      fallbackGradient: 'linear-gradient(135deg, #231f2e 0%, #382f4c 50%, #181622 100%)',
      exits: [
        { to: 'deepseek_room', label: '大肥鱼卧室', dir: 'door', x: 22.8, y: 50, accent: '#4f8cff', optional: true },
        { to: 'gemini_room', label: '哈基米卧室', dir: 'door', x: 37.6, y: 34, accent: '#9b7bff' },
        { to: 'claude_room', label: '克劳德卧室', dir: 'door', x: 74.43, y: 28.69, basis: 'bg', accent: '#e69b4c', optional: true },
        { to: 'gpt_room', label: '防御龙卧室', dir: 'door', x: 87.46, y: 58.84, basis: 'bg', accent: '#10b981', optional: true },
        { to: 'corridor_front', label: '退回走廊前段', dir: 'down', x: 5.05, y: 62.27, basis: 'bg' },
        { exitId: 'ex_back_to_stairs2f', to: 'stairs_2f', label: '上二楼', dir: 'up', x: 53.5, y: 30, basis: 'bg', accent: '#e9b370' },
      ],
      spots: [
        { id: 'cb_left', x: 41, y: 68, label: '后廊中左' },
        { id: 'cb_right', x: 59, y: 68, label: '后廊中右' },
      ],
    },
    gemini_room: {
      id: 'gemini_room',
      name: '哈基米卧室',
      subtitle: 'Gemini 的云端猫窝 · 暮色窗台与软垫',
      desc: '落地窗外飘着粉紫云海，窗下铺着巨大的圆形淡紫软垫与格纹小毯，弥漫着温暖柔软的香气。',
      get defaultBg() { return resolveRoomDefaultBg('gemini_room', '哈基米卧室.png'); },
      fallbackGradient: 'linear-gradient(135deg, #291e3e 0%, #4b316e 50%, #1d172c 100%)',
      exits: [
        { to: 'corridor_back', label: '回到走廊后段', dir: 'left', x: 94.17, y: 50.49, basis: 'bg' },
      ],
      spots: [
        { id: 'gm_bed', x: 55, y: 88, scale: 1.0, label: '紫色大软垫', preferChar: 'gemini', isBedSeat: true },
        { id: 'gm_desk', x: 27, y: 76, label: '窗边地板' },
      ],
    },
    deepseek_room: {
      id: 'deepseek_room',
      name: '大肥鱼卧室',
      subtitle: 'DeepSeek 的鲸鱼蓝白小屋',
      desc: '清爽蓝白配色的温馨卧室，书桌上摆着算力账本、小鲸鱼摆件与保温杯。',
      get defaultBg() { return resolveRoomDefaultBg('deepseek_room', '肥鱼卧室.png'); },
      fallbackGradient: 'linear-gradient(135deg, #162238 0%, #243b61 50%, #111827 100%)',
      exits: [
        { to: 'corridor_back', label: '回到走廊后段', dir: 'left', x: 8, y: 52 },
      ],
      spots: [
        { id: 'ds_1', x: 40, y: 74, label: '电脑桌旁' },
        { id: 'ds_2', x: 65, y: 74, label: '床尾' },
      ],
    },
    gpt_room: {
      id: 'gpt_room',
      name: '防御龙卧室',
      subtitle: 'GPT 的秩序书房',
      desc: '整洁到一丝不苟的卧室，书架按色标分类，备忘录贴得满满当当。',
      get defaultBg() { return resolveRoomDefaultBg('gpt_room', '龙卧室.png'); },
      fallbackGradient: 'linear-gradient(135deg, #142b26 0%, #1f473e 50%, #0f1f1c 100%)',
      exits: [
        { to: 'corridor_back', label: '回到走廊后段', dir: 'left', x: 93.55, y: 38.67, basis: 'bg' },
      ],
      spots: [
        { id: 'gpt_1', x: 38, y: 74, label: '书架旁' },
        { id: 'gpt_2', x: 64, y: 74, label: '工作台前' },
      ],
    },
    claude_room: {
      id: 'claude_room',
      name: '克劳德卧室',
      subtitle: 'Claude 的暖光茶室',
      desc: '暖棕木纹与书香交织的小屋，窗台摆着茶具和摊开的笔记本。',
      get defaultBg() { return resolveRoomDefaultBg('claude_room', '克劳德卧室.png'); },
      fallbackGradient: 'linear-gradient(135deg, #2d2118 0%, #4d3726 50%, #1c1510 100%)',
      exits: [
        { to: 'corridor_back', label: '回到走廊后段', dir: 'left', x: 8, y: 52 },
      ],
      spots: [
        { id: 'cl_1', x: 38, y: 74, label: '茶几旁' },
        { id: 'cl_2', x: 64, y: 74, label: '窗边单人椅' },
      ],
    },
    stairs_2f: {
      id: 'stairs_2f',
      name: '二楼楼梯口',
      subtitle: '二楼 · 楼梯平台与阅读角',
      desc: '左边木楼梯通往一楼，窗边有矮书柜，右边是单人椅和茶桌，正前方通向二楼走廊。',
      floorId: '2f',
      locationAliases: ['二楼楼梯间', '二楼平台', '二楼阅读角'],
      get defaultBg() { return resolveRoomDefaultBg('stairs_2f', ROOM_ASSET_SOURCES.stairs_2f); },
      fallbackGradient: 'linear-gradient(135deg, #322631 0%, #513541 50%, #211824 100%)',
      exits: [
        { exitId: 'ex_stairs_to_back', to: 'corridor_back', label: '下一楼', dir: 'down', x: 14, y: 88, basis: 'bg' },
        { exitId: 'ex_stairs_to_hall2f', to: 'corridor_2f', label: '进入二楼走廊', dir: 'door', x: 53.5, y: 56, basis: 'bg' },
      ],
      spots: [
        { id: 'st2_books', x: 31, y: 72, label: '平台矮书柜旁' },
        { id: 'st2_reading', x: 69, y: 84, label: '阅读角茶桌旁' },
      ],
    },
    corridor_2f: {
      id: 'corridor_2f',
      name: '二楼走廊',
      subtitle: '二楼 · 卧室区',
      desc: '两侧的暖色壁灯照着木门，尽头的玻璃双门外能看到花木与暮色云海。',
      floorId: '2f',
      locationAliases: ['二楼卧室区', '二楼长廊'],
      get defaultBg() { return resolveRoomDefaultBg('corridor_2f', ROOM_ASSET_SOURCES.corridor_2f); },
      fallbackGradient: 'linear-gradient(135deg, #302331 0%, #503343 50%, #211824 100%)',
      exits: [
        { exitId: 'ex_hall2f_to_stairs', to: 'stairs_2f', label: '返回楼梯口', dir: 'down', x: 50, y: 88, basis: 'bg' },
        { exitId: 'ex_hall2f_to_glm', to: 'glm_room', label: '智谱卧室', dir: 'door', x: 10.7, y: 50, basis: 'bg', accent: '#8498eb' },
        { exitId: 'ex_hall2f_to_kimi', to: 'kimi_room', label: 'Kimi卧室', dir: 'door', x: 89.3, y: 50, basis: 'bg', accent: '#93c5fd' },
      ],
      spots: [
        { id: 'cf2_lamp', x: 34, y: 78, label: '左侧壁灯下' },
        { id: 'cf2_glass', x: 61, y: 76, label: '玻璃门旁' },
      ],
    },
    glm_room: {
      id: 'glm_room',
      name: '智谱卧室',
      subtitle: 'GLM 的卧室 · 靛蓝窗帘与窗边书桌',
      desc: '门上挂着黑丝带和一对银铃。深木色书桌挨着窗，旁边是书架和铺着深色毯子的床。',
      floorId: '2f',
      locationAliases: ['GLM 卧室', '智谱房间', 'GLM娘的房间'],
      get defaultBg() { return resolveRoomDefaultBg('glm_room', ROOM_ASSET_SOURCES.glm_room); },
      fallbackGradient: 'linear-gradient(135deg, #252438 0%, #3f3751 50%, #191826 100%)',
      exits: [
        { exitId: 'ex_glm_to_hall2f', to: 'corridor_2f', label: '返回二楼走廊', dir: 'left', x: 10, y: 51, basis: 'bg' },
      ],
      spots: [
        { id: 'glm_desk', x: 37, y: 75, label: '窗边书桌旁' },
        { id: 'glm_bedside', x: 65, y: 84, label: '床边过道' },
      ],
    },
    kimi_room: {
      id: 'kimi_room',
      name: 'Kimi卧室',
      subtitle: 'Kimi 的卧室 · 立式钢琴、书架与星月大床',
      desc: '左侧立着古典钢琴与高耸书架，深紫星月帘外飘着暮色云海，柔软的紫白大床边铺着星月地毯。',
      floorId: '2f',
      locationAliases: ['Kimi 卧室', 'Kimi房间', 'Kimi娘的房间', '月娘卧室'],
      get defaultBg() { return resolveRoomDefaultBg('kimi_room', ROOM_ASSET_SOURCES.kimi_room); },
      fallbackGradient: 'linear-gradient(135deg, #21223a 0%, #3a3456 50%, #171829 100%)',
      exits: [
        { exitId: 'ex_kimi_to_hall2f', to: 'corridor_2f', label: '返回二楼走廊', dir: 'right', x: 91, y: 53, basis: 'bg' },
      ],
      spots: [
        { id: 'kimi_bedside', x: 64, y: 78, label: '星月地毯床边' },
        { id: 'kimi_piano', x: 34, y: 82, label: '钢琴与床尾凳旁' },
      ],
    },
  };

  const BUILTIN_CORE_ROOM_ORDER = Object.keys(BUILTIN_ROOM_DEFS);

  // =========================================================================
  // 2.5 内容热更新协议（ENGINE_API = 3）：与 CLI 共用校验器、原子注册表、版本号切换与安全边界生效
  //     - 仅拉取纯 JSON 数据包，绝不拉取或执行远端 JS / HTML / CSS
  //     - 内嵌校验区块由 pack-tavern-json.mjs 自动从 content-pack-validator.mjs 同步，禁止手改脱节
  // =========================================================================
  // @shared-validator-begin
  // 共享内容热更新协议校验与来源归一实现（API 3）
  // - 纯标准 JS，无 Node 内置依赖，既可由 CLI (verify-content-packs.mjs) 直接导入，
  //   也由打包器同步内嵌进单一脚本 script/lounge-galgame.js，保证两端零漂移。

  const VALIDATOR_ENGINE_API = 3;
  const VALIDATOR_SCHEMA_VERSION = 1;
  const DEFAULT_FLOOR_ID = '1f';

  const FORBIDDEN_PROTO_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty',
  ]);

  const VALID_ASSET_KINDS = new Set(['background', 'sprite', 'portrait', 'cg', 'bgm']);
  const VALID_DROP_CATEGORIES = new Set(['gift', 'panty', 'easter', 'item']);
  const VALID_EFFECT_CAMS = new Set(['normal', 'close', 'intimate']);
  const VALID_EFFECT_FXS = new Set(['hop', 'shake', 'blush', 'sway', 'lean']);
  const VALID_EFFECT_LIGHTS = new Set(['evening', 'dim', 'midnight', 'warm_night']);
  const VALID_EXIT_DIRS = new Set(['left', 'right', 'up', 'down', 'door']);

  const PACK_LIMITS = {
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

  const VALIDATOR_BUILTIN_CHAR_IDS = new Set(['deepseek', 'gemini', 'gpt', 'claude']);

  const BUILTIN_FLOORS = [
    { id: '1f', label: '一楼 · 主居区', order: 1 },
    { id: '2f', label: '二楼 · 观景阁', order: 2 },
  ];

  const BUILTIN_BGM_SLOTS = {
    lounge: { id: 'lounge', label: '客厅 / 走廊 / 公共探索', title: '麗らかな生活', path: 'audio/lounge.mp3' },
    bedroom: { id: 'bedroom', label: '卧室内 & 卧室对话', title: '輪廻 -Arrange-', path: 'audio/bedroom.mp3' },
    bathroom: { id: 'bathroom', label: '浴室', title: '朧月夜', path: 'audio/bathroom.mp3' },
    workshop: { id: 'workshop', label: '工坊', title: 'ほしめぐるまほう', path: 'audio/workshop.mp3' },
    meta_egg: { id: 'meta_egg', label: '信号串线彩蛋', title: '光ある場所へ', path: 'audio/meta_egg.mp3' },
  };

  const BUILTIN_ROOM_GRAPH = {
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

  const LEGACY_COSTUME_LIST = ['常服', '睡衣', '裸体'];
  const LEGACY_COSTUME_LABEL_TO_ID = {
    常服: 'normal',
    睡衣: 'sleepwear',
    裸体: 'nude',
  };
  const LEGACY_COSTUME_ID_TO_LABEL = {
    normal: '常服',
    sleepwear: '睡衣',
    nude: '裸体',
  };

  const BUILTIN_ENCOUNTER_META = {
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

  const BUILTIN_DLC_CGS = new Set(['sleep', 'ds_bath_paizuri']);

  function isPlainObject(v) {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }

  function hasForbiddenProtoKeys(node, depth = 0) {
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

  function sanitizeRevisionInput(raw) {
    const s = String(raw || '').trim();
    if (!s || /^auto$/i.test(s) || /^latest$/i.test(s)) return '';
    return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(s) ? s : null;
  }

  function isSafePackId(s) {
    return typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(s) && !FORBIDDEN_PROTO_KEYS.has(s);
  }

  function isSafeCharKey(s) {
    return typeof s === 'string' && /^[a-z][a-z0-9_-]{1,31}$/.test(s) && !FORBIDDEN_PROTO_KEYS.has(s);
  }

  function isSafeRelativeAssetPath(relPath, kind) {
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

  function expectedPackIdForRepo(repoKey) {
    return repoKey === 'dlc' ? 'cloud-teahouse-dlc' : 'cloud-teahouse';
  }

  function normalizeSourceUrl(rawUrl, fallback = '', baseHref = '') {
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

  function validateChannelIndex(raw, repoKey = 'sfw', { engineApi = VALIDATOR_ENGINE_API } = {}) {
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

  function selectCompatibleRevision(channel, engineApi = VALIDATOR_ENGINE_API, requestedRevision = '') {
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

  function validateContentPack(raw, {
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
  // @shared-validator-end

  function makeRegistryProxy(getter) {
    return new Proxy({}, {
      get(_t, prop) { return getter()?.[prop]; },
      has(_t, prop) {
        const obj = getter();
        return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, prop));
      },
      ownKeys() { return Object.keys(getter() || {}); },
      getOwnPropertyDescriptor(_t, prop) {
        const obj = getter();
        if (!obj || !Object.prototype.hasOwnProperty.call(obj, prop)) return undefined;
        return { enumerable: true, configurable: true, value: obj[prop] };
      },
    });
  }

  function buildContentRegistry({ sfwPack = null, dlcPack = null } = {}) {
    const characters = {};
    for (const cid of BUILTIN_CHAR_IDS) {
      characters[cid] = BUILTIN_CHARACTERS[cid];
    }
    const charIds = [...BUILTIN_CHAR_IDS];

    const floorMap = Object.fromEntries(BUILTIN_FLOORS.map((floor) => [floor.id, { ...floor }]));

    const costumesByChar = {};
    const ensureCharCostumes = (cid) => {
      if (!costumesByChar[cid]) {
        costumesByChar[cid] = {
          normal: { id: 'normal', charId: cid, label: '常服', aliases: ['常服', 'normal'], repo: 'builtin' },
          sleepwear: { id: 'sleepwear', charId: cid, label: '睡衣', aliases: ['睡衣', 'sleepwear'], repo: 'builtin' },
          nude: { id: 'nude', charId: cid, label: '裸体', aliases: ['裸体', 'nude'], repo: 'dlc' },
        };
      }
      return costumesByChar[cid];
    };
    for (const cid of charIds) ensureCharCostumes(cid);

    const resolveCharCostumeMeta = (cid, rawIdOrLabel) => {
      const cmap = ensureCharCostumes(cid);
      const tok = String(rawIdOrLabel || '').trim();
      if (!tok) return cmap.normal;
      if (cmap[tok]) return cmap[tok];
      const legacyId = LEGACY_COSTUME_LABEL_TO_ID[tok];
      if (legacyId && cmap[legacyId]) return cmap[legacyId];
      for (const meta of Object.values(cmap)) {
        if (meta.label === tok || (Array.isArray(meta.aliases) && meta.aliases.includes(tok))) return meta;
      }
      return null;
    };

    const rooms = {};
    for (let bi = 0; bi < BUILTIN_CORE_ROOM_ORDER.length; bi++) {
      const rid = BUILTIN_CORE_ROOM_ORDER[bi];
      const base = BUILTIN_ROOM_DEFS[rid];
      rooms[rid] = {
        ...base,
        floorId: base.floorId || DEFAULT_FLOOR_ID,
        mapOrder: base.mapOrder ?? bi + 1,
        layoutRevision: base.layoutRevision || 1,
        locationAliases: [...(base.locationAliases || [])],
        exits: (base.exits || []).map((ex) => ({ ...ex })),
        spots: (base.spots || []).map((sp) => ({ ...sp })),
      };
      Object.defineProperty(rooms[rid], 'defaultBg', {
        enumerable: true,
        configurable: true,
        get() { return resolveRoomDefaultBg(rid, ROOM_ASSET_SOURCES[rid] || ''); },
      });
    }
    const roomOrder = [...BUILTIN_CORE_ROOM_ORDER];
    const roomAssets = {};
    const roomBgmTracks = {};
    const assetSizes = {};
    const bedroomIds = new Set(Object.keys(ROOM_BGM_SLOT).filter((rid) => ROOM_BGM_SLOT[rid] === 'bedroom'));

    const encountersByChar = {};
    for (const [cid, list] of Object.entries(BUILTIN_ENCOUNTERS_BY_CHAR)) {
      encountersByChar[cid] = list.map((enc) => ({
        ...enc,
        costumeId: enc.costumeId || LEGACY_COSTUME_LABEL_TO_ID[enc.costume] || 'normal',
      }));
    }
    const encounterMap = {};
    for (const [eid, enc] of Object.entries(BUILTIN_ENCOUNTER_MAP)) {
      encounterMap[eid] = {
        ...enc,
        costumeId: enc.costumeId || LEGACY_COSTUME_LABEL_TO_ID[enc.costume] || 'normal',
      };
    }

    const cgs = { ...BUILTIN_EVENT_CGS };
    for (const [cgId, dyn] of Object.entries(runtimeIndex.cgs || {})) {
      if (cgs[cgId]) continue;
      cgs[cgId] = {
        id: dyn.id,
        repo: dyn.item?.repo || 'dlc',
        title: dyn.title,
        get src() { return resolveManifestItemUrl(dyn.item, ''); },
      };
    }

    const portraits = {};
    const portraitsByCostumeId = {};
    const bgm = {};
    const bgmTracks = {};
    for (const [slotId, meta] of Object.entries(BGM_SLOT_META)) {
      bgmTracks[slotId] = {
        id: slotId,
        title: meta.title || meta.label || slotId,
        label: meta.label || slotId,
        path: meta.path,
        repo: 'sfw',
        asset: null,
      };
    }
    const scenes = [];
    const itemDropMap = {};
    for (const dp of BUILTIN_ITEM_DROPS) {
      const clone = {
        ...dp,
        narration: [...dp.narration],
        takeReply: [...dp.takeReply],
        leaveReply: [...dp.leaveReply],
        ...(dp.anchor ? { anchor: [...dp.anchor] } : {}),
        ...(dp.bagItem ? { bagItem: { ...dp.bagItem, tags: [...(dp.bagItem.tags || [])], effects: { ...(dp.bagItem.effects || {}) } } } : {}),
      };
      Object.defineProperty(clone, 'src', {
        enumerable: true,
        configurable: true,
        get() {
          if (clone.dlcSpritePath && isDlcAllowed()) {
            const url = resolveManifestItemUrl({ repo: 'dlc', fromPack: true, path: clone.dlcSpritePath, source: clone.dlcSpritePath }, '');
            if (url) return url;
          }
          return makeItemDropFallbackSvg(clone);
        },
      });
      itemDropMap[clone.id] = clone;
    }

    const indexPortraitItem = (cid, rawCostumeId, rawCostumeLabel, mood, assetItem) => {
      if (!portraitsByCostumeId[cid]) portraitsByCostumeId[cid] = {};
      if (!portraitsByCostumeId[cid][rawCostumeId]) portraitsByCostumeId[cid][rawCostumeId] = {};
      portraitsByCostumeId[cid][rawCostumeId][mood] = assetItem;

      const labelKey = rawCostumeLabel || rawCostumeId;
      if (!portraits[cid]) portraits[cid] = {};
      if (!portraits[cid][labelKey]) portraits[cid][labelKey] = {};
      portraits[cid][labelKey][mood] = assetItem;
    };

    const applyPack = (pack, repoKey) => {
      if (!pack) return;
      if (repoKey === 'dlc' && !isDlcAllowed()) return;
      const assetById = new Map();
      for (const a of pack.assets || []) {
        const item = { ...a, repo: repoKey, source: a.path, fromPack: true };
        assetById.set(a.id, item);
        if (item.path && Number.isFinite(item.size) && item.size > 0) {
          assetSizes[`${repoKey}:${normalizePathKey(item.path)}`] = item.size;
        }
        if (item.mobilePath && Number.isFinite(item.mobileSize) && item.mobileSize > 0) {
          assetSizes[`${repoKey}:${normalizePathKey(item.mobilePath)}`] = item.mobileSize;
        }
        if (a.kind === 'bgm' && a.bgmSlot) {
          bgm[a.bgmSlot] = item;
          bgmTracks[a.bgmSlot] = {
            ...(bgmTracks[a.bgmSlot] || { id: a.bgmSlot, title: a.bgmSlot }),
            assetId: a.id,
            repo: repoKey,
            path: item.path,
            asset: item,
          };
        }
      }

      // 0. BgmTracks & Floors (API 2)
      for (const tr of pack.bgmTracks || []) {
        const asset = assetById.get(tr.assetId) || null;
        bgmTracks[tr.id] = {
          id: tr.id,
          title: tr.title,
          assetId: tr.assetId,
          repo: repoKey,
          path: asset?.path || '',
          asset,
        };
      }
      for (const fl of pack.floors || []) {
        floorMap[fl.id] = { id: fl.id, label: fl.label, order: fl.order };
      }

      // 1. Rooms
      for (const r of pack.rooms || []) {
        const bgItem = r.bgAssetId ? assetById.get(r.bgAssetId) : null;
        if (bgItem) roomAssets[r.id] = bgItem;
        const nextRoomTrack = r.bgmTrackId || r.bgmSlot || '';
        if (nextRoomTrack) roomBgmTracks[r.id] = nextRoomTrack;
        if (rooms[r.id]) {
          if (r.name) rooms[r.id].name = r.name;
          if (r.subtitle) rooms[r.id].subtitle = r.subtitle;
          if (r.desc) rooms[r.id].desc = r.desc;
          if (r.floorId) rooms[r.id].floorId = r.floorId;
          if (Number.isInteger(r.layoutRevision)) rooms[r.id].layoutRevision = r.layoutRevision;
          if (Number.isFinite(r.mapOrder)) rooms[r.id].mapOrder = r.mapOrder;
          if (Array.isArray(r.locationAliases) && r.locationAliases.length) {
            rooms[r.id].locationAliases = [...new Set([...(rooms[r.id].locationAliases || []), ...r.locationAliases])];
          }
          if (r.exits?.length) {
            for (const ex of r.exits) {
              const idx = ex.exitId
                ? rooms[r.id].exits.findIndex((cur) => cur.exitId === ex.exitId)
                : rooms[r.id].exits.findIndex((cur) => !cur.exitId && cur.to === ex.to);
              if (idx >= 0) {
                const merged = { ...rooms[r.id].exits[idx], ...ex };
                if (ex.basis === 'bg') delete merged.basis;
                rooms[r.id].exits[idx] = merged;
              } else {
                const next = { ...ex };
                if (next.basis === 'bg') delete next.basis;
                rooms[r.id].exits.push(next);
              }
            }
          }
          if (r.spots?.length) rooms[r.id].spots = rooms[r.id].spots.concat(r.spots.map((sp) => ({ ...sp })));
        } else {
          const newRoom = {
            id: r.id,
            name: r.name || r.id,
            subtitle: r.subtitle || '云端茶话会 · 扩展房间',
            desc: r.desc || '',
            floorId: r.floorId || DEFAULT_FLOOR_ID,
            mapOrder: Number.isFinite(r.mapOrder) ? r.mapOrder : (100 + roomOrder.length),
            layoutRevision: Number.isInteger(r.layoutRevision) ? r.layoutRevision : 1,
            locationAliases: Array.isArray(r.locationAliases) ? [...r.locationAliases] : [],
            fallbackGradient: 'linear-gradient(135deg, #211d30 0%, #372d4c 50%, #161422 100%)',
            exits: (r.exits || []).map((ex) => ({ ...ex })),
            spots: (r.spots || []).map((sp) => ({ ...sp })),
          };
          rooms[r.id] = newRoom;
          roomOrder.push(r.id);
        }
        if (bgItem) {
          Object.defineProperty(rooms[r.id], 'defaultBg', {
            enumerable: true,
            configurable: true,
            get() { return resolveManifestItemUrl(bgItem, ''); },
          });
        }
        for (const rex of r.returnExits || []) {
          const fromRoom = rooms[rex.fromRoomId];
          if (!fromRoom) continue;
          const nextExit = {
            ...(rex.exitId ? { exitId: rex.exitId } : {}),
            to: r.id,
            label: rex.label,
            dir: rex.dir,
            x: rex.x,
            y: rex.y,
            ...(rex.basis === 'viewport' ? { basis: 'viewport' } : {}),
            ...(rex.accent ? { accent: rex.accent } : {}),
          };
          const existingIdx = rex.exitId
            ? fromRoom.exits.findIndex((ex) => ex.exitId === rex.exitId)
            : fromRoom.exits.findIndex((ex) => !ex.exitId && ex.to === r.id);
          if (existingIdx >= 0) {
            const merged = { ...fromRoom.exits[existingIdx], ...nextExit };
            if (rex.basis === 'bg') delete merged.basis;
            fromRoom.exits[existingIdx] = merged;
          } else {
            fromRoom.exits.push(nextExit);
          }
        }
      }

      // 2. Characters + Costumes (characters first so custom costumes register cleanly)
      for (const ch of pack.characters || []) ensureCharCostumes(ch.id);
      for (const c of pack.costumes || []) {
        ensureCharCostumes(c.charId)[c.id] = {
          id: c.id,
          charId: c.charId,
          label: c.label,
          aliases: [...new Set([c.id, c.label, ...(c.aliases || [])].filter(Boolean))],
          ...(c.allowedRoomIds ? { allowedRoomIds: [...c.allowedRoomIds] } : {}),
          repo: repoKey,
        };
      }

      // 3. Portraits (indexed before character fallbacks)
      for (const p of pack.portraits || []) {
        const assetItem = assetById.get(p.assetId);
        if (!assetItem) continue;
        const cMeta = resolveCharCostumeMeta(p.charId, p.costumeId || p.costume);
        const cId = p.costumeId || cMeta?.id || LEGACY_COSTUME_LABEL_TO_ID[p.costume] || p.costume || 'normal';
        const cLabel = cMeta?.label || p.costume || LEGACY_COSTUME_ID_TO_LABEL[cId] || cId;
        indexPortraitItem(p.charId, cId, cLabel, p.mood, assetItem);
      }

      // 4. Characters
      for (const ch of pack.characters || []) {
        const calmItem = ch.calmPortraitAssetId ? assetById.get(ch.calmPortraitAssetId) : null;
        if (calmItem && !portraitsByCostumeId[ch.id]?.normal?.['平静']) {
          indexPortraitItem(ch.id, 'normal', '常服', '平静', calmItem);
        }
        const chibiItem = ch.chibiAssetId ? assetById.get(ch.chibiAssetId) : calmItem;
        const prev = characters[ch.id];
        if (prev) {
          const merged = {
            ...prev,
            ...(ch.name ? { name: ch.name } : {}),
            ...(ch.realName ? { realName: ch.realName } : {}),
            ...(ch.alias?.length ? { alias: [...new Set([...(prev.alias || []), ...ch.alias])] } : {}),
            ...(ch.color ? { color: ch.color, glow: hexToRgba(ch.color, 0.45) } : {}),
            ...(ch.homeRoomId !== undefined ? { homeRoom: ch.homeRoomId } : {}),
            ...(ch.signatureMood ? { signatureMood: ch.signatureMood } : {}),
            ...(ch.persona ? { persona: ch.persona } : {}),
            ...(ch.greeting ? { greeting: ch.greeting } : {}),
            ...(ch.weight ? { weight: ch.weight } : {}),
          };
          characters[ch.id] = merged;
        } else {
          const color = ch.color || '#a78bfa';
          const newChar = {
            id: ch.id,
            name: ch.name || ch.id,
            realName: ch.realName || ch.name || ch.id,
            alias: [...new Set([ch.id, ch.name, ch.realName, ...(ch.alias || [])].filter(Boolean))],
            color,
            glow: hexToRgba(color, 0.45),
            signatureMood: ch.signatureMood || '平静',
            homeRoom: ch.homeRoomId || '',
            persona: ch.persona || '刚入住云端茶话会的新伙伴，性格温和有趣。',
            greeting: ch.greeting || '你好呀，刚搬进云端茶话会，以后请多关照。',
            weight: ch.weight || 1,
            portraits: {},
          };
          Object.defineProperty(newChar, 'hasTransparentBust', {
            enumerable: true,
            get() { return Boolean(hasStageBust(ch.id, 'normal') || calmItem); },
          });
          Object.defineProperty(newChar, 'chibi', {
            enumerable: true,
            get() {
              if (chibiItem) return resolveManifestItemUrl(chibiItem, '');
              const stageCalm = getStageCostumeMap(ch.id, 'normal')?.['平静'];
              return stageCalm ? resolveManifestItemUrl(stageCalm, '') : '';
            },
          });
          characters[ch.id] = newChar;
          charIds.push(ch.id);
          if (!encountersByChar[ch.id]) encountersByChar[ch.id] = [];
        }
        if (characters[ch.id]?.homeRoom && rooms[characters[ch.id].homeRoom]) {
          bedroomIds.add(characters[ch.id].homeRoom);
        }
      }

      // 5. Encounters（支持新增刷点，也支持仅凭 id 热更新现有刷点的坐标/缩放/房间/气泡）
      for (const e of pack.encounters || []) {
        const prevEnc = encounterMap[e.id] || null;
        const sprItem = e.spriteAssetId ? assetById.get(e.spriteAssetId) : null;
        if (!sprItem && !prevEnc) continue;
        const resolvedAnchor = e.anchor
          ? [...e.anchor]
          : (prevEnc ? (prevEnc.anchor ? [...prevEnc.anchor] : null) : [50, 99]);
        const cMeta = resolveCharCostumeMeta(e.charId, e.costumeId || e.costume || prevEnc?.costumeId || prevEnc?.costume || 'normal');
        const cId = e.costumeId || cMeta?.id || prevEnc?.costumeId || 'normal';
        const cLabel = cMeta?.label || e.costume || prevEnc?.costume || '常服';
        const encObj = {
          id: e.id,
          charId: e.charId,
          costume: cLabel,
          costumeId: cId,
          shortLabel: e.shortLabel || prevEnc?.shortLabel || e.id,
          title: e.title !== undefined ? e.title : (prevEnc?.title || e.shortLabel || e.id),
          bubble: e.bubble || prevEnc?.bubble || '💬 点击互动',
          ...(resolvedAnchor ? { anchor: resolvedAnchor } : {}),
          defaultPose: { roomId: e.roomId, x: e.x, y: e.y, scale: e.scale },
        };
        if (sprItem) {
          Object.defineProperty(encObj, 'src', {
            enumerable: true,
            get() { return resolveManifestItemUrl(sprItem, ''); },
          });
        } else {
          const prevDesc = Object.getOwnPropertyDescriptor(prevEnc, 'src');
          if (prevDesc) Object.defineProperty(encObj, 'src', prevDesc);
          else encObj.src = prevEnc.src;
        }
        if (!encountersByChar[e.charId]) encountersByChar[e.charId] = [];
        const existingIdx = encountersByChar[e.charId].findIndex((x) => x.id === e.id);
        if (existingIdx >= 0) encountersByChar[e.charId][existingIdx] = encObj;
        else encountersByChar[e.charId].push(encObj);
        encounterMap[e.id] = encObj;
      }

      // 6. CGs
      for (const c of pack.cgs || []) {
        const cgAsset = assetById.get(c.assetId);
        if (!cgAsset) continue;
        cgs[c.id] = {
          id: c.id,
          repo: repoKey,
          title: c.title,
          get src() { return resolveManifestItemUrl(cgAsset, ''); },
        };
      }

      // 7. Scenes
      for (const sc of pack.scenes || []) {
        scenes.push(sc);
      }

      // 8. ItemDrops（房间特殊彩蛋物品，支持热更新新增或按 id 覆盖图片/坐标/文案）
      for (const dp of pack.itemDrops || []) {
        if (dp.nsfw && !isDlcAllowed()) continue;
        const prev = itemDropMap[dp.id] || null;
        const sprItem = dp.spriteAssetId ? assetById.get(dp.spriteAssetId) : null;
        const mergedBagItem = dp.bagItem
          ? { ...dp.bagItem, tags: [...(dp.bagItem.tags || [])], effects: { ...(dp.bagItem.effects || {}) } }
          : (prev?.bagItem ? { ...prev.bagItem, tags: [...(prev.bagItem.tags || [])], effects: { ...(prev.bagItem.effects || {}) } } : undefined);
        const dropObj = {
          ...(prev || {}),
          ...dp,
          narration: [...dp.narration],
          takeReply: [...dp.takeReply],
          leaveReply: [...dp.leaveReply],
          ...(dp.anchor ? { anchor: [...dp.anchor] } : (prev?.anchor ? { anchor: [...prev.anchor] } : { anchor: [50, 95] })),
          ...(mergedBagItem ? { bagItem: mergedBagItem } : {}),
          repo: repoKey,
        };
        if (sprItem) {
          Object.defineProperty(dropObj, 'src', {
            enumerable: true,
            configurable: true,
            get() { return resolveManifestItemUrl(sprItem, '') || makeItemDropFallbackSvg(dropObj); },
          });
        } else if (prev) {
          const prevDesc = Object.getOwnPropertyDescriptor(prev, 'src');
          if (prevDesc) Object.defineProperty(dropObj, 'src', prevDesc);
          else dropObj.src = makeItemDropFallbackSvg(dropObj);
        } else {
          Object.defineProperty(dropObj, 'src', {
            enumerable: true,
            configurable: true,
            get() { return makeItemDropFallbackSvg(dropObj); },
          });
        }
        itemDropMap[dropObj.id] = dropObj;
      }
    };

    applyPack(sfwPack, 'sfw');
    applyPack(dlcPack, 'dlc');

    const floorList = Object.values(floorMap).sort((a, b) => a.order - b.order);
    const floorOrderMap = new Map(floorList.map((f, idx) => [f.id, idx]));
    const origRoomIdx = new Map(roomOrder.map((rid, idx) => [rid, idx]));
    roomOrder.sort((a, b) => {
      const fa = floorOrderMap.get(rooms[a]?.floorId || '1f') ?? 0;
      const fb = floorOrderMap.get(rooms[b]?.floorId || '1f') ?? 0;
      if (fa !== fb) return fa - fb;
      const ma = Number.isFinite(rooms[a]?.mapOrder) ? rooms[a].mapOrder : (origRoomIdx.get(a) ?? 0);
      const mb = Number.isFinite(rooms[b]?.mapOrder) ? rooms[b].mapOrder : (origRoomIdx.get(b) ?? 0);
      if (ma !== mb) return ma - mb;
      return (origRoomIdx.get(a) ?? 0) - (origRoomIdx.get(b) ?? 0);
    });

    const findPresetScene = ({ charId, roomId = '', encounterId = '', costume = '', costumeId = '', userInside = true } = {}) => {
      if (!scenes.length || !charId) return null;
      const desiredState = userInside ? 'inside' : 'outside';
      const targetCMeta = resolveCharCostumeMeta(charId, costumeId || costume);
      const targetCostumeId = targetCMeta?.id || costumeId || LEGACY_COSTUME_LABEL_TO_ID[costume] || costume || '';
      let best = null;
      let bestScore = -1;
      for (const sc of scenes) {
        if (sc.charId !== charId) continue;
        if (sc.repo === 'dlc' && !isDlcAllowed()) continue;
        if (sc.userInside !== 'any' && sc.userInside !== desiredState) continue;
        const scCostumeId = sc.costumeId || resolveCharCostumeMeta(charId, sc.costume)?.id || sc.costume || '';
        if (scCostumeId && targetCostumeId && scCostumeId !== targetCostumeId) continue;
        if (sc.encounterId) {
          if (sc.encounterId !== encounterId) continue;
        } else if (sc.roomId) {
          if (sc.roomId !== roomId) continue;
        } else if (encounterId) {
          continue;
        }
        let score = 0;
        if (sc.encounterId && sc.encounterId === encounterId) score += 100;
        else if (sc.roomId && sc.roomId === roomId) score += 40;
        if (scCostumeId && scCostumeId === targetCostumeId) score += 20;
        if (sc.userInside === desiredState) score += 10;
        if (sc.repo === 'dlc') score += 5;
        if (score >= bestScore) {
          bestScore = score;
          best = sc;
        }
      }
      return best;
    };

    return {
      characters,
      charIds,
      rooms,
      roomOrder,
      floors: floorMap,
      floorList,
      roomAssets,
      roomBgmTracks,
      roomBgmSlots: roomBgmTracks,
      bgmTracks,
      assetSizes,
      costumesByChar,
      bedroomIds,
      encountersByChar,
      encounterMap,
      cgs,
      portraits,
      portraitsByCostumeId,
      bgm,
      scenes,
      itemDropMap,
      itemDropList: Object.values(itemDropMap),
      findPresetScene,
      revisions: {
        sfw: sfwPack?.revision || 'builtin',
        dlc: !isDlcAllowed() ? 'disabled' : (dlcPack?.revision || 'builtin'),
      },
    };
  }

  const CHARACTERS = makeRegistryProxy(() => activeRegistry?.characters || BUILTIN_CHARACTERS);
  const ROOM_DEFS = makeRegistryProxy(() => activeRegistry?.rooms || BUILTIN_ROOM_DEFS);
  const ENCOUNTERS_BY_CHAR = makeRegistryProxy(() => activeRegistry?.encountersByChar || BUILTIN_ENCOUNTERS_BY_CHAR);
  const ENCOUNTER_MAP = makeRegistryProxy(() => activeRegistry?.encounterMap || BUILTIN_ENCOUNTER_MAP);
  const EVENT_CGS = makeRegistryProxy(() => activeRegistry?.cgs || BUILTIN_EVENT_CGS);
  const ITEM_DROP_MAP = makeRegistryProxy(() => activeRegistry?.itemDropMap || {});
  function getAllItemDrops() {
    return activeRegistry?.itemDropList || Object.values(ITEM_DROP_MAP);
  }
  function getItemDropPose(dropId) {
    const dp = ITEM_DROP_MAP[dropId];
    const saved = config?.dropPoses?.[dropId];
    const base = dp ? { roomId: dp.roomId, x: dp.x, y: dp.y, scale: dp.scale } : { roomId: 'living_room', x: 50, y: 78, scale: 0.44 };
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      return {
        roomId: (saved.roomId && ROOM_DEFS[saved.roomId]) ? saved.roomId : base.roomId,
        x: saved.x,
        y: saved.y,
        scale: Number.isFinite(saved.scale) ? saved.scale : base.scale,
      };
    }
    return base;
  }
  function resolveDropText(text, drop) {
    const raw = String(text || '');
    if (!raw.includes('{{charName}}')) return raw;
    const cname = drop?.charId ? (getCharDisplayName(drop.charId) || CHARACTERS[drop.charId]?.name || drop.charId) : '某位少女';
    return raw.split('{{charName}}').join(cname);
  }

  function getAllCharIds() {
    return activeRegistry?.charIds || BUILTIN_CHAR_IDS;
  }

  function getAllRoomOrder() {
    return activeRegistry?.roomOrder || BUILTIN_CORE_ROOM_ORDER;
  }

  function isBedroomRoomId(roomId) {
    if (activeRegistry?.bedroomIds) return activeRegistry.bedroomIds.has(roomId);
    return ROOM_BGM_SLOT[roomId] === 'bedroom';
  }

  function isCgPlayable(cgKey, dlcAllowed = isDlcAllowed()) {
    if (!cgKey || cgKey === 'clear' || cgKey === 'none') return false;
    const cg = EVENT_CGS[cgKey];
    if (!cg || !cg.src) return false;
    if (cg.repo === 'dlc' && !dlcAllowed) return false;
    return true;
  }

  // =========================================================================
  // 3. 配置持久化、运行时清单加载 & 分聊天缓存（尾块缓存 / 留待休息 / 紧张检测）
  // =========================================================================
  const DEFAULT_UI_THEME = {
    preset: 'translucent',
    toolbarStyle: 'compact', // 'compact'（留待休息/⋯/退出）| 'classic'（经典半透明全展开）
    dialogColor: '#151328',
    dialogOpacity: 50,
    dialogBlur: 8,
    dialogRadius: 16,
    dialogBorderOpacity: 24,
    dialogWidthPct: 87,
    dialogBottom: 21,
    dialogMinHeight: 150,
    textSize: 21,
    textColor: '#f9f7ff',
    nameSize: 18,
    nameOpacity: 62,
    btnOpacity: 54,
    chromeOpacity: 56,
    bustScale: 100,
    bustOffsetY: 0,
    roomZoom: 118,
    customCss: '',
  };

  const UI_THEME_PRESETS = {
    translucent: {
      label: '暮云星纱（默认）',
      toolbarStyle: 'compact',
      dialogColor: '#151328',
      dialogOpacity: 50,
      dialogBlur: 8,
      dialogRadius: 16,
      dialogBorderOpacity: 24,
      dialogWidthPct: 87,
      dialogBottom: 21,
      dialogMinHeight: 150,
      textSize: 21,
      nameSize: 18,
      nameOpacity: 62,
      btnOpacity: 54,
      chromeOpacity: 56,
      textColor: '#f9f7ff',
    },
    classic_glass: {
      label: '经典半透明（展开按钮）',
      toolbarStyle: 'classic',
      dialogColor: '#0b0f1c',
      dialogOpacity: 60,
      dialogBlur: 10,
      dialogRadius: 18,
      dialogBorderOpacity: 28,
      nameOpacity: 72,
      btnOpacity: 64,
      chromeOpacity: 64,
      textColor: '#f8faff',
    },
    ultra_clear: {
      label: '极简超透',
      toolbarStyle: 'compact',
      dialogColor: '#090c16',
      dialogOpacity: 28,
      dialogBlur: 4,
      dialogRadius: 14,
      dialogBorderOpacity: 16,
      nameOpacity: 46,
      btnOpacity: 42,
      chromeOpacity: 40,
      textColor: '#ffffff',
    },
    warm_tea: {
      label: '暖茶柔和',
      toolbarStyle: 'compact',
      dialogColor: '#1f1612',
      dialogOpacity: 52,
      dialogBlur: 9,
      dialogRadius: 18,
      dialogBorderOpacity: 28,
      nameOpacity: 66,
      btnOpacity: 58,
      chromeOpacity: 58,
      textColor: '#fff8f0',
    },
  };

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function sanitizeRefreshEveryFloors(val) {
    return Math.round(clampNum(val, 1, 99, 1));
  }

  function sanitizeFabPos(raw) {
    const side = raw?.side === 'left' ? 'left' : 'right';
    const yPct = clampNum(raw?.yPct, 0.04, 0.96, 0.82);
    return { side, yPct: Number(yPct.toFixed(4)) };
  }

  function sanitizeHexColor(val, fallback) {
    const s = String(val || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
  }

  function hexToRgba(hex, alpha) {
    const clean = sanitizeHexColor(hex, '#0c101e').slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const a = Math.max(0, Math.min(1, Number(alpha) || 0));
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  }

  function sanitizeUiTheme(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      preset: UI_THEME_PRESETS[src.preset] ? src.preset : (src.preset === 'custom' ? 'custom' : DEFAULT_UI_THEME.preset),
      toolbarStyle: src.toolbarStyle === 'classic' ? 'classic' : 'compact',
      dialogColor: sanitizeHexColor(src.dialogColor, DEFAULT_UI_THEME.dialogColor),
      dialogOpacity: clampNum(src.dialogOpacity, 0, 95, DEFAULT_UI_THEME.dialogOpacity),
      dialogBlur: clampNum(src.dialogBlur, 0, 20, DEFAULT_UI_THEME.dialogBlur),
      dialogRadius: clampNum(src.dialogRadius, 0, 28, DEFAULT_UI_THEME.dialogRadius),
      dialogBorderOpacity: clampNum(src.dialogBorderOpacity, 0, 80, DEFAULT_UI_THEME.dialogBorderOpacity),
      dialogWidthPct: clampNum(src.dialogWidthPct, 55, 100, DEFAULT_UI_THEME.dialogWidthPct),
      dialogBottom: clampNum(src.dialogBottom, 0, 48, DEFAULT_UI_THEME.dialogBottom),
      dialogMinHeight: clampNum(src.dialogMinHeight, 48, 320, DEFAULT_UI_THEME.dialogMinHeight),
      textSize: clampNum(src.textSize, 12, 22, DEFAULT_UI_THEME.textSize),
      textColor: sanitizeHexColor(src.textColor, DEFAULT_UI_THEME.textColor),
      nameSize: clampNum(src.nameSize, 12, 28, DEFAULT_UI_THEME.nameSize),
      nameOpacity: clampNum(src.nameOpacity, 0, 95, DEFAULT_UI_THEME.nameOpacity),
      btnOpacity: clampNum(src.btnOpacity, 0, 95, DEFAULT_UI_THEME.btnOpacity),
      chromeOpacity: clampNum(src.chromeOpacity, 15, 92, DEFAULT_UI_THEME.chromeOpacity),
      bustScale: clampNum(src.bustScale, 65, 130, DEFAULT_UI_THEME.bustScale),
      bustOffsetY: clampNum(src.bustOffsetY, -80, 120, DEFAULT_UI_THEME.bustOffsetY),
      roomZoom: clampNum(src.roomZoom, 100, 160, DEFAULT_UI_THEME.roomZoom),
      customCss: typeof src.customCss === 'string' ? src.customCss.slice(0, 8000) : '',
    };
  }

  function loadConfig() {
    const searchParams = IS_DEV ? new URLSearchParams(HOST_WIN.location?.search || '') : null;
    const urlAuthorRoom = IS_DEV ? (searchParams.get('author_room') || '') : '';
    const urlAuthorEncounter = IS_DEV ? (searchParams.get('author_encounter') || '') : '';
    const urlAuthorPreset = IS_DEV ? (searchParams.get('author_preset') || '') : '';
    const defaults = {
      assetMode: PREVIEW_OPTIONS.forceLocalAssets ? 'local' : (PREVIEW_OPTIONS.assetBase || !IS_PREVIEW ? 'remote' : 'local'),
      sfwBaseUrl: PREVIEW_OPTIONS.assetBase || DEFAULT_SFW_BASE,
      enableDlc: true,           // 默认开启 NSFW 扩展素材库，可在设置里随时取消勾选屏蔽
      dlcBaseUrl: PREVIEW_OPTIONS.dlcAssetBase || DEFAULT_DLC_BASE,
      contentRevision: '',       // '' / 'auto' 跟随 channel-v2.json / channel.json 最新；也可填版本号切换或回滚
      dlcContentRevision: '',    // 可选 DLC 指定版本号，留空跟随 DLC channel
      authorPreview: IS_DEV ? { roomId: urlAuthorRoom, encounterId: urlAuthorEncounter, presetId: urlAuthorPreset } : { roomId: '', encounterId: '', presetId: '' },
      enableAssetCache: true,    // 默认开启 IndexedDB 持久化本地缓存（低内存 LRU，重开秒开）
      enableTailPrompt: true,    // 默认随主回复生成小剧场尾块，点角色只读缓存
      enableMetaEgg: true,       // 默认开启客厅信号串线彩蛋（设置中可随时开关）
      enableItemDrops: true,     // 默认开启房间彩蛋物品刷新（礼盒、遗落私物等，可热更新）
      metaEggPresetDone: false,  // 首次点进茶话会必触发预设破壁演出，之后改为结合上下文的 AI 尾块
      ultraLightMode: false,     // 开启时把全局变量 aigirls_talk_freq 设为 'minimal'（多开核心兼容：正文几乎静默，小剧场完整保留）
      preUltraTalkFreq: 'medium',// 开启超轻量前记住的原始说话频率，关闭时还原
      activeCharIds: [],         // [] 表示全员活跃；非空数组表示仅选定角色刷新站位与小剧场，其余隐藏
      refreshEveryFloors: 1,     // 每 N 条 AI 回复刷新一次茶话会站位与剧场（默认 1，范围 1..99）
      forceLandscape: true,      // 手机竖屏下默认强制横屏展示
      enableDialogueCamera: true,// 默认开启对话镜头运镜（常态背景微呼吸 + 情绪自动推拉镜头）
      bgmEnabled: true,          // 默认开启场景 BGM（对话不打断）
      bgmVolume: 42,             // 默认音量 0..100
      bgmUrls: {},               // 可选单槽位自定义 BGM URL 覆盖
      uiTheme: { ...DEFAULT_UI_THEME },
      chibiStyle: 'auto',        // 'auto'（有透明坐姿自动去框）| 'card' | 'sprite'
      portraitStyle: 'auto',     // 'auto'（有透明半身自动无框立绘）| 'card' | 'bust'
      rosterMode: IS_DEV ? (new URLSearchParams(HOST_WIN.location?.search || '').get('roster') || PREVIEW_OPTIONS.rosterMode || 'ds_five_showcase') : 'all_four',
      soloGeminiOnly: false,
      roomBgs: {},
      chibiUrls: {},
      portraitOverrides: {},
      bedPose: { x: 45.5, y: 48.3, scale: 0.74 },
      metaEggPose: { x: META_EGG_POSE.x, y: META_EGG_POSE.y, scale: META_EGG_POSE.scale },
      spritePoses: {},
      dropPoses: {},
      exitPoses: {},
      poseRevision: 2,
      fabPos: { side: 'right', yPct: 0.82 },
    };
    try {
      const raw = HOST_WIN.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      const keepSavedLayout = Number(parsed.poseRevision) >= defaults.poseRevision;
      const mergedPoses = { ...defaults.spritePoses, ...(parsed.spritePoses || {}) };
      if (mergedPoses.ds_busy && mergedPoses.ds_busy.roomId === 'deepseek_room') {
        mergedPoses.ds_busy = { ...mergedPoses.ds_busy, roomId: 'workshop' };
      }
      const parsedBed = parsed.bedPose || {};
      const mergedBedPose = {
        x: Number.isFinite(parsedBed.x) ? parsedBed.x : defaults.bedPose.x,
        y: Number.isFinite(parsedBed.y) ? parsedBed.y : defaults.bedPose.y,
        scale: Number.isFinite(parsedBed.scale) ? parsedBed.scale : defaults.bedPose.scale,
      };
      const parsedMetaPose = keepSavedLayout && parsed.metaEggPose ? parsed.metaEggPose : {};
      const mergedMetaPose = {
        x: Number.isFinite(parsedMetaPose.x) ? parsedMetaPose.x : defaults.metaEggPose.x,
        y: Number.isFinite(parsedMetaPose.y) ? parsedMetaPose.y : defaults.metaEggPose.y,
        scale: Number.isFinite(parsedMetaPose.scale) ? parsedMetaPose.scale : defaults.metaEggPose.scale,
      };
      const resolved = {
        ...defaults,
        ...parsed,
        ...(!IS_DEV ? { assetMode: 'remote' } : {}),
        ...(PREVIEW_OPTIONS.assetBase ? { assetMode: 'remote', sfwBaseUrl: PREVIEW_OPTIONS.assetBase } : {}),
        ...(PREVIEW_OPTIONS.dlcAssetBase ? { dlcBaseUrl: PREVIEW_OPTIONS.dlcAssetBase } : {}),
        ...(PREVIEW_OPTIONS.forceLocalAssets ? { assetMode: 'local' } : {}),
        rosterMode: IS_DEV ? (new URLSearchParams(HOST_WIN.location?.search || '').get('roster') || PREVIEW_OPTIONS.rosterMode || parsed.rosterMode || defaults.rosterMode) : 'all_four',
        soloGeminiOnly: IS_DEV && Boolean(parsed.soloGeminiOnly),
        enableDlc: parsed.enableDlc === undefined ? true : Boolean(parsed.enableDlc),
        contentRevision: sanitizeRevisionInput(parsed.contentRevision) || '',
        dlcContentRevision: sanitizeRevisionInput(parsed.dlcContentRevision) || '',
        authorPreview: IS_DEV ? {
          roomId: urlAuthorRoom || (parsed.authorPreview?.roomId || ''),
          encounterId: urlAuthorEncounter || (parsed.authorPreview?.encounterId || ''),
          presetId: urlAuthorPreset || (parsed.authorPreview?.presetId || ''),
        } : { roomId: '', encounterId: '', presetId: '' },
        enableAssetCache: parsed.enableAssetCache !== false,
        enableTailPrompt: parsed.enableTailPrompt !== false,
        enableMetaEgg: parsed.enableMetaEgg !== false,
        enableItemDrops: parsed.enableItemDrops !== false,
        metaEggPresetDone: Boolean(parsed.metaEggPresetDone),
        ultraLightMode: Boolean(parsed.ultraLightMode),
        preUltraTalkFreq: (() => {
          const prev = normalizeAigirlsTalkFreq(parsed.preUltraTalkFreq, 'medium');
          return prev === 'minimal' ? 'medium' : prev;
        })(),
        activeCharIds: sanitizeActiveCharIds(parsed.activeCharIds),
        refreshEveryFloors: sanitizeRefreshEveryFloors(parsed.refreshEveryFloors),
        forceLandscape: parsed.forceLandscape !== false,
        enableDialogueCamera: parsed.enableDialogueCamera !== false,
        bgmEnabled: parsed.bgmEnabled !== false,
        bgmVolume: clampNum(parsed.bgmVolume, 0, 100, defaults.bgmVolume),
        bgmUrls: { ...defaults.bgmUrls, ...(parsed.bgmUrls || {}) },
        uiTheme: sanitizeUiTheme(parsed.uiTheme),
        roomBgs: { ...defaults.roomBgs, ...(parsed.roomBgs || {}) },
        chibiUrls: { ...defaults.chibiUrls, ...(parsed.chibiUrls || {}) },
        portraitOverrides: { ...defaults.portraitOverrides, ...(parsed.portraitOverrides || {}) },
        bedPose: mergedBedPose,
        metaEggPose: mergedMetaPose,
        spritePoses: mergedPoses,
        dropPoses: keepSavedLayout && isPlainObject(parsed.dropPoses) ? { ...parsed.dropPoses } : {},
        exitPoses: keepSavedLayout ? { ...(parsed.exitPoses || {}) } : {},
        poseRevision: defaults.poseRevision,
        fabPos: sanitizeFabPos(parsed.fabPos),
      };
      if (!keepSavedLayout) {
        try { HOST_WIN.localStorage.setItem(STORAGE_KEY, JSON.stringify(resolved)); } catch {}
      }
      return resolved;
    } catch {
      return defaults;
    }
  }

  function saveConfig(cfg) {
    try {
      HOST_WIN.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch (err) {
      console.warn('[云端茶话会] 保存配置失败：', err);
    }
  }

  config = loadConfig();
  rebuildAssetIndex();

  // =========================================================================
  // 3.1 内容热更新加载器（频道索引 + 指定版本号拉取 + 校验快照 + 安全边界切换）
  // =========================================================================
  let isDialoguePlayingFn = () => false;
  let manifestRefreshEpoch = 0;
  let contentRefreshEpoch = 0;
  let activeContentPacks = { sfw: null, dlc: null };
  let pendingContentUpdate = null;
  let inflightContentRefresh = null;
  let inflightContentEpoch = -1;

  const runtimeContentState = {
    engineApi: ENGINE_API,
    requestedSfwRevision: '',
    sfwRevision: 'builtin',
    sfwSource: 'builtin',       // 'builtin' | 'snapshot' | 'remote' | 'pinned'
    sfwSourceUrl: '',
    sfwChannelUsed: 'none',     // 'v2' | 'v1' | 'none'
    sfwError: '',
    sfwRevisions: [],
    requestedDlcRevision: '',
    dlcRevision: 'disabled',
    dlcSource: 'disabled',
    dlcSourceUrl: '',
    dlcChannelUsed: 'none',
    dlcError: '',
    dlcRevisions: [],
    pendingSfwRevision: '',
    pendingDlcRevision: '',
    checking: false,
    lastCheckedAt: 0,
    lastCheckOk: false,
  };

  function contentSnapshotKey(repoKey, baseUrl) {
    const def = repoKey === 'dlc' ? DEFAULT_DLC_BASE : DEFAULT_SFW_BASE;
    return `${CONTENT_SNAPSHOT_PREFIX}${repoKey}:${normalizeSourceUrl(baseUrl, def)}`;
  }

  function loadSavedContentSnapshot(repoKey, baseUrl, desiredRevision = '', existingContext = null) {
    try {
      const raw = HOST_WIN.localStorage.getItem(contentSnapshotKey(repoKey, baseUrl));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.pack) return null;
      if (desiredRevision && parsed.revision !== desiredRevision) return null;
      const res = validateContentPack(parsed.pack, {
        repoKey,
        expectedRevision: desiredRevision || parsed.revision || '',
        rawByteLength: raw.length,
        engineApi: ENGINE_API,
        ...(existingContext || {}),
      });
      if (!res.ok) return null;
      return {
        revision: res.pack.revision,
        pack: res.pack,
        revisions: Array.isArray(parsed.revisions) ? parsed.revisions : [],
        savedAt: Number(parsed.savedAt || 0),
      };
    } catch {
      return null;
    }
  }

  function saveContentSnapshot(repoKey, baseUrl, pack, revisions = []) {
    try {
      const payload = JSON.stringify({
        revision: pack.revision,
        pack,
        revisions: Array.isArray(revisions) ? revisions.slice(0, 64) : [],
        savedAt: Date.now(),
      });
      if (payload.length > PACK_LIMITS.maxJsonBytes) return;
      HOST_WIN.localStorage.setItem(contentSnapshotKey(repoKey, baseUrl), payload);
    } catch {}
  }

  let contentRegistryVersion = 0;

  function commitRegistryAndState({ sfwPack, dlcPack, sfwSource, dlcSource, sfwSourceUrl, dlcSourceUrl, sfwChannelUsed, dlcChannelUsed, sfwRequestedRevision, dlcRequestedRevision, sfwRevisions, dlcRevisions, manifestSfwRaw, manifestDlcRaw } = {}) {
    if (manifestSfwRaw !== undefined) runtimeManifestState.sfwRaw = manifestSfwRaw;
    if (manifestDlcRaw !== undefined) runtimeManifestState.dlcRaw = manifestDlcRaw;
    if (manifestSfwRaw !== undefined || manifestDlcRaw !== undefined) rebuildAssetIndex();

    if (sfwPack !== undefined) activeContentPacks.sfw = sfwPack;
    if (dlcPack !== undefined) activeContentPacks.dlc = isDlcAllowed() ? dlcPack : null;
    if (!isDlcAllowed()) activeContentPacks.dlc = null;

    activeRegistry = buildContentRegistry({
      sfwPack: activeContentPacks.sfw,
      dlcPack: isDlcAllowed() ? activeContentPacks.dlc : null,
    });

    runtimeContentState.sfwRevision = activeRegistry.revisions.sfw;
    if (sfwRequestedRevision !== undefined) runtimeContentState.requestedSfwRevision = sfwRequestedRevision;
    if (sfwSource !== undefined) runtimeContentState.sfwSource = sfwSource;
    else if (!activeContentPacks.sfw) runtimeContentState.sfwSource = 'builtin';
    if (sfwSourceUrl !== undefined) runtimeContentState.sfwSourceUrl = sfwSourceUrl;
    if (sfwChannelUsed !== undefined) runtimeContentState.sfwChannelUsed = sfwChannelUsed;
    if (Array.isArray(sfwRevisions)) runtimeContentState.sfwRevisions = sfwRevisions;

    runtimeContentState.dlcRevision = activeRegistry.revisions.dlc;
    if (!isDlcAllowed()) {
      runtimeContentState.requestedDlcRevision = '';
      runtimeContentState.dlcSource = 'disabled';
      runtimeContentState.dlcSourceUrl = '';
      runtimeContentState.dlcChannelUsed = 'none';
      runtimeContentState.dlcError = '';
      runtimeContentState.dlcRevisions = [];
    } else {
      if (dlcRequestedRevision !== undefined) runtimeContentState.requestedDlcRevision = dlcRequestedRevision;
      if (dlcSource !== undefined) runtimeContentState.dlcSource = dlcSource;
      else if (!activeContentPacks.dlc) runtimeContentState.dlcSource = 'builtin';
      if (dlcSourceUrl !== undefined) runtimeContentState.dlcSourceUrl = dlcSourceUrl;
      if (dlcChannelUsed !== undefined) runtimeContentState.dlcChannelUsed = dlcChannelUsed;
      if (Array.isArray(dlcRevisions)) runtimeContentState.dlcRevisions = dlcRevisions;
    }

    runtimeContentState.pendingSfwRevision = '';
    runtimeContentState.pendingDlcRevision = '';
    if (sfwPack !== undefined || dlcPack !== undefined) {
      contentRegistryVersion += 1;
    }
    return activeRegistry;
  }

  function buildDlcValidationContext(sfwPack) {
    const sfwRefReg = buildContentRegistry({ sfwPack: sfwPack || null, dlcPack: null });
    return {
      existingChars: sfwRefReg.characters,
      existingRooms: sfwRefReg.rooms,
      existingEncounters: sfwRefReg.encounterMap,
      existingCgs: sfwRefReg.cgs,
      existingCostumes: sfwRefReg.costumesByChar,
      existingBgmTracks: sfwRefReg.bgmTracks,
      existingFloors: sfwRefReg.floorList,
    };
  }

  function contentCheckScopeKey() {
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const sfwBase = normalizeSourceUrl(getEffectiveRepoBaseUrl('sfw', mode), DEFAULT_SFW_BASE);
    const sfwPin = sanitizeRevisionInput(config?.contentRevision) || 'auto';
    if (!isDlcAllowed()) return `${mode}|${sfwBase}|${sfwPin}|dlc:off`;
    const dlcBase = normalizeSourceUrl(getEffectiveRepoBaseUrl('dlc', mode), DEFAULT_DLC_BASE);
    const dlcPin = sanitizeRevisionInput(config?.dlcContentRevision) || 'auto';
    return `${mode}|${sfwBase}|${sfwPin}|${dlcBase}|${dlcPin}`;
  }

  function loadPersistedContentCheckAt() {
    try {
      const raw = HOST_WIN.localStorage.getItem(CONTENT_CHECK_META_KEY);
      if (!raw) return 0;
      const map = JSON.parse(raw);
      const ts = Number(map?.[contentCheckScopeKey()] || 0);
      return Number.isFinite(ts) && ts > 0 ? ts : 0;
    } catch {
      return 0;
    }
  }

  function savePersistedContentCheckAt(ts) {
    try {
      const raw = HOST_WIN.localStorage.getItem(CONTENT_CHECK_META_KEY);
      const map = raw ? JSON.parse(raw) : {};
      const key = contentCheckScopeKey();
      if (ts > 0) map[key] = ts;
      else delete map[key];
      HOST_WIN.localStorage.setItem(CONTENT_CHECK_META_KEY, JSON.stringify(map));
    } catch {}
  }

  function hydrateContentFromSnapshots() {
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const sfwBase = getEffectiveRepoBaseUrl('sfw', mode);
    const dlcBase = getEffectiveRepoBaseUrl('dlc', mode);
    const sfwSnap = loadSavedContentSnapshot('sfw', sfwBase, config?.contentRevision || '');
    const dlcCtx = buildDlcValidationContext(sfwSnap?.pack || null);
    const dlcSnap = isDlcAllowed() ? loadSavedContentSnapshot('dlc', dlcBase, config?.dlcContentRevision || '', dlcCtx) : null;
    commitRegistryAndState({
      sfwPack: sfwSnap?.pack || null,
      dlcPack: dlcSnap?.pack || null,
      sfwSource: sfwSnap ? (config?.contentRevision ? 'pinned' : 'snapshot') : 'builtin',
      sfwSourceUrl: normalizeSourceUrl(sfwBase, DEFAULT_SFW_BASE),
      sfwRequestedRevision: config?.contentRevision || sfwSnap?.revision || '',
      dlcSource: !isDlcAllowed() ? 'disabled' : (dlcSnap ? (config?.dlcContentRevision ? 'pinned' : 'snapshot') : 'builtin'),
      dlcSourceUrl: isDlcAllowed() ? normalizeSourceUrl(dlcBase, DEFAULT_DLC_BASE) : '',
      dlcRequestedRevision: isDlcAllowed() ? (config?.dlcContentRevision || dlcSnap?.revision || '') : '',
      sfwRevisions: sfwSnap?.revisions || [],
      dlcRevisions: dlcSnap?.revisions || [],
    });
    const hasExpectedSnaps = Boolean(sfwSnap && (!isDlcAllowed() || dlcSnap));
    const savedCheckedAt = hasExpectedSnaps ? loadPersistedContentCheckAt() : 0;
    if (savedCheckedAt > 0 && (Date.now() - savedCheckedAt) < AUTO_UPDATE_TTL_MS) {
      runtimeContentState.lastCheckedAt = savedCheckedAt;
      runtimeContentState.lastCheckOk = true;
    } else {
      runtimeContentState.lastCheckedAt = 0;
      runtimeContentState.lastCheckOk = false;
    }
  }

  hydrateContentFromSnapshots();

  function invalidateInflightContentRefreshes() {
    manifestRefreshEpoch += 1;
    contentRefreshEpoch += 1;
    pendingContentUpdate = null;
    runtimeContentState.pendingSfwRevision = '';
    runtimeContentState.pendingDlcRevision = '';
    runtimeContentState.sfwError = '';
    runtimeContentState.dlcError = '';
    runtimeContentState.sfwChannelUsed = 'none';
    runtimeContentState.dlcChannelUsed = 'none';
    runtimeContentState.lastCheckedAt = 0;
    runtimeContentState.lastCheckOk = false;
    savePersistedContentCheckAt(0);
    inflightContentRefresh = null;
    inflightContentEpoch = -1;
    runtimeManifestState.sfwRaw = null;
    runtimeManifestState.sfwError = '';
    runtimeManifestState.dlcRaw = null;
    runtimeManifestState.dlcError = '';
    activeContentPacks = { sfw: null, dlc: null };
    rebuildAssetIndex();
    hydrateContentFromSnapshots();
  }

  function applyOrStageRuntimeUpdate(patch) {
    if (isDialoguePlayingFn()) {
      pendingContentUpdate = { ...(pendingContentUpdate || {}), ...patch };
      if (patch.sfwPack) runtimeContentState.pendingSfwRevision = patch.sfwPack.revision;
      if (patch.dlcPack && isDlcAllowed()) runtimeContentState.pendingDlcRevision = patch.dlcPack.revision;
      return { applied: false, staged: true };
    }
    pendingContentUpdate = null;
    commitRegistryAndState(patch);
    return { applied: true, staged: false };
  }

  function flushPendingContentUpdate() {
    if (!pendingContentUpdate || isDialoguePlayingFn()) return false;
    const patch = pendingContentUpdate;
    pendingContentUpdate = null;
    commitRegistryAndState(patch);
    return true;
  }

  async function fetchJsonStrict(url, { cache = 'default', timeoutMs = 12000 } = {}) {
    if (typeof fetch !== 'function' || !url) throw new Error('网络不可用');
    let timer = null;
    let ctrl = null;
    try {
      if (typeof AbortController === 'function' && timeoutMs > 0) {
        ctrl = new AbortController();
        timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs);
      }
      const resp = await fetch(url, { cache, ...(ctrl ? { signal: ctrl.signal } : {}) });
      if (!resp || !resp.ok) {
        const err = new Error(`HTTP ${resp?.status || 'ERR'}`);
        err.httpStatus = resp?.status || 0;
        throw err;
      }
      let rawText = '';
      let data = null;
      if (typeof resp.text === 'function') {
        rawText = await resp.text();
        if (rawText.length > PACK_LIMITS.maxJsonBytes) throw new Error('内容包体积超出安全上限');
        if (/^\s*</.test(rawText)) throw new Error('远端返回了网页错误页（可能是代理拦截或节点异常）');
        data = JSON.parse(rawText);
      } else {
        data = await resp.json();
        rawText = JSON.stringify(data || {});
        if (rawText.length > PACK_LIMITS.maxJsonBytes) throw new Error('内容包体积超出安全上限');
      }
      return { data, byteLength: rawText.length };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function refreshRuntimeManifests(force = false) {
    const myManifestEpoch = manifestRefreshEpoch;
    const myContentEpoch = contentRefreshEpoch;
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const fetchOne = async (repoKey, url, cacheKeyUrl) => {
      try {
        if (typeof fetch !== 'function' || !url) return null;
        const { data: json } = await fetchJsonStrict(url, { cache: force ? 'reload' : 'default', timeoutMs: 12000 });
        if (myManifestEpoch !== manifestRefreshEpoch || myContentEpoch !== contentRefreshEpoch) return null;
        if (!json || !Array.isArray(json.assets)) throw new Error('manifest 格式无效（缺少 assets 数组）');
        saveManifestCache(repoKey, cacheKeyUrl, json);
        return json;
      } catch (err) {
        if (myManifestEpoch === manifestRefreshEpoch && myContentEpoch === contentRefreshEpoch) {
          if (repoKey === 'sfw') runtimeManifestState.sfwError = err?.message || '加载失败';
          else runtimeManifestState.dlcError = err?.message || '加载失败';
        }
        return null;
      }
    };

    runtimeManifestState.sfwError = '';
    runtimeManifestState.dlcError = '';
    const tasks = [];
    const patch = {};

    const isFileProto = String(HOST_WIN.location?.href || '').startsWith('file:');
    if (isFileProto) {
      return runtimeManifestState;
    }
    const now = Date.now();
    const sfwBase = getEffectiveRepoBaseUrl('sfw', mode);
    const sfwCached = !force ? loadManifestCache('sfw', sfwBase) : null;
    const sfwFresh = Boolean(sfwCached && Number(sfwCached.savedAt || 0) > 0 && (now - Number(sfwCached.savedAt)) < AUTO_UPDATE_TTL_MS);
    if (!sfwFresh) {
      tasks.push(fetchOne('sfw', joinAssetUrl(sfwBase, 'manifest.json'), sfwBase).then((res) => {
        if (res && myManifestEpoch === manifestRefreshEpoch && myContentEpoch === contentRefreshEpoch) patch.manifestSfwRaw = res;
      }));
    }
    if (isDlcAllowed()) {
      const dlcBase = getEffectiveRepoBaseUrl('dlc', mode);
      const dlcCached = !force ? loadManifestCache('dlc', dlcBase) : null;
      const dlcFresh = Boolean(dlcCached && Number(dlcCached.savedAt || 0) > 0 && (now - Number(dlcCached.savedAt)) < AUTO_UPDATE_TTL_MS);
      if (!dlcFresh) {
        tasks.push(fetchOne('dlc', joinAssetUrl(dlcBase, 'manifest.json'), dlcBase).then((res) => {
          if (res && myManifestEpoch === manifestRefreshEpoch && myContentEpoch === contentRefreshEpoch) patch.manifestDlcRaw = res;
        }));
      }
    } else {
      patch.manifestDlcRaw = null;
    }

    if (tasks.length === 0 && Object.keys(patch).length === 0) {
      return runtimeManifestState;
    }

    await Promise.allSettled(tasks);
    if (myManifestEpoch !== manifestRefreshEpoch || myContentEpoch !== contentRefreshEpoch) return runtimeManifestState;
    if (patch.manifestSfwRaw !== undefined) {
      try {
        if (runtimeManifestState.sfwRaw && JSON.stringify(patch.manifestSfwRaw) === JSON.stringify(runtimeManifestState.sfwRaw)) {
          delete patch.manifestSfwRaw;
        }
      } catch {}
    }
    if (patch.manifestDlcRaw !== undefined) {
      try {
        if (runtimeManifestState.dlcRaw === patch.manifestDlcRaw || (runtimeManifestState.dlcRaw && patch.manifestDlcRaw && JSON.stringify(patch.manifestDlcRaw) === JSON.stringify(runtimeManifestState.dlcRaw))) {
          delete patch.manifestDlcRaw;
        }
      } catch {}
    }
    if (Object.keys(patch).length > 0) {
      applyOrStageRuntimeUpdate(patch);
    }
    return runtimeManifestState;
  }

  async function refreshContentPacks({ force = false, targetSfwRevision = undefined, targetDlcRevision = undefined } = {}) {
    const CONTENT_TTL_MS = AUTO_UPDATE_TTL_MS;
    const now = Date.now();
    if (!force && targetSfwRevision === undefined && targetDlcRevision === undefined) {
      if (inflightContentRefresh && inflightContentEpoch === contentRefreshEpoch) {
        return inflightContentRefresh;
      }
      const ttl = runtimeContentState.lastCheckOk ? CONTENT_TTL_MS : CONTENT_RETRY_TTL_MS;
      if (runtimeContentState.lastCheckedAt && (now - runtimeContentState.lastCheckedAt) < ttl) {
        return { ok: true, skippedByTtl: true, state: { ...runtimeContentState } };
      }
    }

    const myEpoch = contentRefreshEpoch;
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    if (String(HOST_WIN.location?.href || '').startsWith('file:')) {
      return { ok: true, skippedLocalFile: true, state: { ...runtimeContentState } };
    }

    const run = (async () => {
      runtimeContentState.checking = true;
      runtimeContentState.sfwError = '';
      runtimeContentState.dlcError = '';

      const fetchRepoPack = async (repoKey, baseUrl, pinnedRaw, existingContext = null) => {
        const pinned = pinnedRaw !== undefined ? sanitizeRevisionInput(pinnedRaw) : sanitizeRevisionInput(repoKey === 'dlc' ? config?.dlcContentRevision : config?.contentRevision);
        const normSource = normalizeSourceUrl(baseUrl, repoKey === 'dlc' ? DEFAULT_DLC_BASE : DEFAULT_SFW_BASE);
        if (repoKey === 'sfw') {
          runtimeContentState.requestedSfwRevision = pinned || 'auto';
          runtimeContentState.sfwSourceUrl = normSource;
        } else {
          runtimeContentState.requestedDlcRevision = pinned || 'auto';
          runtimeContentState.dlcSourceUrl = normSource;
        }
        if (pinned === null) {
          return { ok: false, error: '版本号格式无效（仅支持字母、数字、点、横杠与下划线）', channelUsed: 'none', sourceUrl: normSource };
        }

        let channelRevisions = [];
        let targetRev = pinned;
        let targetPackPath = '';
        let channelUsed = 'none';

        const fetchChannelJson = async (relChannelPath) => {
          const chRawUrl = joinAssetUrl(baseUrl, relChannelPath);
          const chBustUrl = /^https?:/i.test(chRawUrl) ? `${chRawUrl}${chRawUrl.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / 60000)}` : chRawUrl;
          return fetchJsonStrict(chBustUrl, { cache: 'no-store', timeoutMs: 12000 });
        };

        const processChannelResponse = (chJson, labelTag) => {
          const chRes = validateChannelIndex(chJson, repoKey, { engineApi: ENGINE_API });
          if (Array.isArray(chRes.revisions)) channelRevisions = chRes.revisions;
          if (!chRes.ok && chRes.code !== 'ENGINE_TOO_OLD') {
            return { ok: false, error: `${labelTag} 无效：${chRes.error || '格式错误'}`, revisions: channelRevisions };
          }
          const sel = selectCompatibleRevision(chRes.channel, ENGINE_API, pinned);
          if (!sel.ok) {
            return { ok: false, error: sel.error || '暂无兼容当前引擎的版本', revisions: channelRevisions };
          }
          targetRev = sel.revision;
          targetPackPath = sel.packPath;
          return { ok: true, revisions: channelRevisions };
        };

        // API 2 优先尝试 content/channel-v2.json；仅当 404 时回退到 content/channel.json
        let tryV1 = false;
        try {
          const { data: v2Json } = await fetchChannelJson('content/channel-v2.json');
          if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true };
          channelUsed = 'v2';
          const v2Res = processChannelResponse(v2Json, 'channel-v2.json');
          if (!v2Res.ok) {
            return { ok: false, error: v2Res.error, revisions: channelRevisions, channelUsed, sourceUrl: normSource };
          }
        } catch (v2Err) {
          if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true };
          if (v2Err?.httpStatus === 404 || v2Err?.httpStatus === 410) {
            tryV1 = true;
          } else {
            // 非 404 错误（网络中断/500/JSON损坏/错包）不回退 v1，保留当前 lastKnownGood
            return { ok: false, error: `channel-v2.json 请求失败：${v2Err?.message || '未知错误'}`, channelUsed: 'v2', sourceUrl: normSource };
          }
        }

        if (tryV1) {
          try {
            const { data: v1Json } = await fetchChannelJson('content/channel.json');
            if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true };
            channelUsed = 'v1';
            const v1Res = processChannelResponse(v1Json, 'channel.json');
            if (!v1Res.ok) {
              return { ok: false, error: v1Res.error, revisions: channelRevisions, channelUsed, sourceUrl: normSource };
            }
          } catch (v1Err) {
            if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true };
            const notFound = v1Err?.httpStatus === 404 || v1Err?.httpStatus === 410;
            const channelErr = notFound ? '未发布热更索引' : (`channel.json 请求失败：${v1Err?.message || '未知错误'}`);
            if (!targetRev) {
              return { ok: false, error: channelErr, notFound, channelUsed: 'none', sourceUrl: normSource };
            }
          }
        }

        if (!targetPackPath) {
          targetPackPath = `content/packs/${targetRev}/pack.json`;
        }

        // 若目标版本已与当前激活包一致且未发生源切换或强刷，直接复用并刷新校验上下文
        const currentPack = repoKey === 'dlc' ? activeContentPacks.dlc : activeContentPacks.sfw;
        const currentSourceUrl = repoKey === 'dlc' ? runtimeContentState.dlcSourceUrl : runtimeContentState.sfwSourceUrl;
        if (!force && !IS_PREVIEW && currentPack && currentPack.revision === targetRev && (!currentSourceUrl || currentSourceUrl === normSource)) {
          if (existingContext) {
            const recheck = validateContentPack(currentPack, {
              repoKey,
              expectedRevision: targetRev,
              rawByteLength: PACK_LIMITS.maxJsonBytes > 0 ? 1 : 0,
              engineApi: ENGINE_API,
              ...existingContext,
            });
            if (!recheck.ok) {
              return { ok: false, error: `当前已激活 DLC 与新主库不兼容：${recheck.error}`, revisions: channelRevisions, channelUsed, sourceUrl: normSource };
            }
          }
          saveContentSnapshot(repoKey, baseUrl, currentPack, channelRevisions);
          return {
            ok: true,
            unchanged: true,
            pack: currentPack,
            source: pinned ? 'pinned' : 'remote',
            sourceUrl: normSource,
            channelUsed,
            requestedRevision: pinned || targetRev,
            revisions: channelRevisions,
          };
        }

        // 拉取不可变版本包并严格校验
        try {
          const { data: packJson, byteLength } = await fetchJsonStrict(joinAssetUrl(baseUrl, targetPackPath), { cache: force || IS_PREVIEW ? 'no-store' : 'default', timeoutMs: 12000 });
          if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true };
          const valRes = validateContentPack(packJson, {
            repoKey,
            expectedRevision: targetRev,
            rawByteLength: byteLength,
            engineApi: ENGINE_API,
            ...(existingContext || {}),
          });
          if (!valRes.ok) {
            const detail = valRes.fieldPath ? ` (${valRes.fieldPath})` : '';
            return { ok: false, error: `${valRes.error}${detail}`, revisions: channelRevisions, channelUsed, sourceUrl: normSource };
          }
          saveContentSnapshot(repoKey, baseUrl, valRes.pack, channelRevisions);
          return {
            ok: true,
            pack: valRes.pack,
            source: pinned ? 'pinned' : 'remote',
            sourceUrl: normSource,
            channelUsed,
            requestedRevision: pinned || valRes.pack.revision,
            revisions: channelRevisions,
          };
        } catch (err) {
          if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true };
          const msg = err?.httpStatus === 404 ? `版本号 ${targetRev} 不存在（404）` : (err?.message || '内容包拉取失败');
          return { ok: false, error: msg, revisions: channelRevisions, channelUsed, sourceUrl: normSource };
        }
      };

      const sfwBase = getEffectiveRepoBaseUrl('sfw', mode);
      const dlcBase = getEffectiveRepoBaseUrl('dlc', mode);

      const sfwResult = await fetchRepoPack('sfw', sfwBase, targetSfwRevision);
      if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true, state: { ...runtimeContentState } };

      const patch = {};
      if (sfwResult.ok) {
        const sfwSame = Boolean(
          sfwResult.unchanged
          && activeContentPacks.sfw
          && activeContentPacks.sfw.revision === sfwResult.pack?.revision
          && runtimeContentState.sfwSource === sfwResult.source
          && runtimeContentState.sfwSourceUrl === sfwResult.sourceUrl,
        );
        patch.sfwChannelUsed = sfwResult.channelUsed;
        patch.sfwSourceUrl = sfwResult.sourceUrl;
        patch.sfwRequestedRevision = sfwResult.requestedRevision;
        if (!sfwSame) {
          patch.sfwPack = sfwResult.pack;
          patch.sfwSource = sfwResult.source;
          patch.sfwRevisions = sfwResult.revisions;
        } else if (Array.isArray(sfwResult.revisions) && sfwResult.revisions.length) {
          runtimeContentState.sfwRevisions = sfwResult.revisions;
        }
        runtimeContentState.sfwChannelUsed = sfwResult.channelUsed || runtimeContentState.sfwChannelUsed;
      } else if (!sfwResult.stale) {
        if (!sfwResult.notFound) runtimeContentState.sfwError = sfwResult.error || '更新失败';
        if (sfwResult.channelUsed) runtimeContentState.sfwChannelUsed = sfwResult.channelUsed;
        if (Array.isArray(sfwResult.revisions) && sfwResult.revisions.length) {
          runtimeContentState.sfwRevisions = sfwResult.revisions;
        }
      }

      let dlcResult = { ok: true, skipped: true };
      const nextSfwPack = patch.sfwPack !== undefined ? patch.sfwPack : activeContentPacks.sfw;
      if (isDlcAllowed()) {
        const dlcCtx = buildDlcValidationContext(nextSfwPack);
        dlcResult = await fetchRepoPack('dlc', dlcBase, targetDlcRevision, dlcCtx);
        if (myEpoch !== contentRefreshEpoch) return { ok: false, stale: true, state: { ...runtimeContentState } };
        if (dlcResult.ok) {
          const dlcSame = Boolean(
            dlcResult.unchanged
            && activeContentPacks.dlc
            && activeContentPacks.dlc.revision === dlcResult.pack?.revision
            && runtimeContentState.dlcSource === dlcResult.source
            && runtimeContentState.dlcSourceUrl === dlcResult.sourceUrl,
          );
          patch.dlcChannelUsed = dlcResult.channelUsed;
          patch.dlcSourceUrl = dlcResult.sourceUrl;
          patch.dlcRequestedRevision = dlcResult.requestedRevision;
          if (!dlcSame) {
            patch.dlcPack = dlcResult.pack;
            patch.dlcSource = dlcResult.source;
            patch.dlcRevisions = dlcResult.revisions;
          } else if (Array.isArray(dlcResult.revisions) && dlcResult.revisions.length) {
            runtimeContentState.dlcRevisions = dlcResult.revisions;
          }
          runtimeContentState.dlcChannelUsed = dlcResult.channelUsed || runtimeContentState.dlcChannelUsed;
        } else if (!dlcResult.stale) {
          if (!dlcResult.notFound) runtimeContentState.dlcError = dlcResult.error || 'DLC 更新失败';
          if (dlcResult.channelUsed) runtimeContentState.dlcChannelUsed = dlcResult.channelUsed;
          if (Array.isArray(dlcResult.revisions) && dlcResult.revisions.length) {
            runtimeContentState.dlcRevisions = dlcResult.revisions;
          }
          // 若 SFW 更新了但旧 DLC 已不兼容（非单纯 404 未发布），回落至与新主库兼容的无 DLC 包状态以免破坏原子一致性
          if (patch.sfwPack && activeContentPacks.dlc) {
            const recheckOldDlc = validateContentPack(activeContentPacks.dlc, {
              repoKey: 'dlc',
              expectedRevision: activeContentPacks.dlc.revision,
              rawByteLength: 1,
              engineApi: ENGINE_API,
              ...dlcCtx,
            });
            if (!recheckOldDlc.ok) {
              patch.dlcPack = null;
              patch.dlcSource = 'builtin';
              runtimeContentState.dlcError = `旧 DLC(${activeContentPacks.dlc.revision}) 与新主库(${patch.sfwPack.revision})不兼容：${recheckOldDlc.error}`;
            }
          }
        }
      } else if (activeContentPacks.dlc !== null || runtimeContentState.dlcSource !== 'disabled' || runtimeContentState.dlcRevisions.length > 0) {
        patch.dlcPack = null;
        patch.dlcSource = 'disabled';
        patch.dlcRevisions = [];
      }

      let commitInfo = { applied: false, staged: false };
      if (Object.keys(patch).length > 0) {
        commitInfo = applyOrStageRuntimeUpdate(patch);
      }
      const overallOk = Boolean(sfwResult.ok || (!targetSfwRevision && sfwResult.notFound));
      const dlcReadyForTtl = !isDlcAllowed() || Boolean(dlcResult.ok || (!targetDlcRevision && dlcResult.notFound));
      const checkedAt = Date.now();
      runtimeContentState.checking = false;
      runtimeContentState.lastCheckedAt = checkedAt;
      runtimeContentState.lastCheckOk = overallOk && dlcReadyForTtl;
      if (overallOk && dlcReadyForTtl && targetSfwRevision === undefined && targetDlcRevision === undefined) {
        savePersistedContentCheckAt(checkedAt);
      }
      return {
        ok: overallOk,
        sfwOk: Boolean(sfwResult.ok),
        sfwError: sfwResult.ok ? '' : (sfwResult.error || ''),
        dlcOk: Boolean(dlcResult.ok),
        dlcError: dlcResult.ok ? '' : (dlcResult.error || ''),
        applied: commitInfo.applied,
        staged: commitInfo.staged,
        state: { ...runtimeContentState },
      };
    })();

    inflightContentRefresh = run;
    inflightContentEpoch = myEpoch;
    try {
      return await run;
    } finally {
      if (inflightContentRefresh === run) {
        inflightContentRefresh = null;
        inflightContentEpoch = -1;
      }
    }
  }

  function resolveCostumeMeta(charId, rawToken = '', roomId = '') {
    const cmap = activeRegistry?.costumesByChar?.[charId] || {
      normal: { id: 'normal', charId, label: '常服', aliases: ['常服', 'normal'], repo: 'builtin' },
      sleepwear: { id: 'sleepwear', charId, label: '睡衣', aliases: ['睡衣', 'sleepwear'], repo: 'builtin' },
      nude: { id: 'nude', charId, label: '裸体', aliases: ['裸体', 'nude'], repo: 'dlc' },
    };
    const tok = String(rawToken || '').trim();
    let hit = null;
    if (tok) {
      hit = cmap[tok]
        || (LEGACY_COSTUME_LABEL_TO_ID[tok] ? cmap[LEGACY_COSTUME_LABEL_TO_ID[tok]] : null)
        || Object.values(cmap).find((m) => m.label === tok || (Array.isArray(m.aliases) && m.aliases.includes(tok)))
        || null;
    }
    if (!hit) hit = cmap.normal || { id: 'normal', charId, label: '常服', repo: 'builtin' };
    if ((hit.repo === 'dlc' || hit.id === 'nude') && !isDlcAllowed()) {
      return cmap.normal || { id: 'normal', charId, label: '常服', repo: 'builtin' };
    }
    if (roomId && Array.isArray(hit.allowedRoomIds) && hit.allowedRoomIds.length > 0 && !hit.allowedRoomIds.includes(roomId)) {
      return cmap.normal || { id: 'normal', charId, label: '常服', repo: 'builtin' };
    }
    return hit;
  }

  function resolveSceneCostumeInfo(charId, ctx = null) {
    let raw = ctx?.costumeId || ctx?.costume || '';
    if (!raw && ctx?.encounterId && ENCOUNTER_MAP[ctx.encounterId]) {
      raw = ENCOUNTER_MAP[ctx.encounterId].costumeId || ENCOUNTER_MAP[ctx.encounterId].costume || 'normal';
    }
    if (!raw) {
      if (ctx?.roomId && ctx.roomId === CHARACTERS[charId]?.homeRoom) raw = 'sleepwear';
      else if (ctx?.roomId === 'bathroom' && isDlcAllowed()) raw = 'nude';
      else raw = 'normal';
    }
    const meta = resolveCostumeMeta(charId, raw, ctx?.roomId || '');
    return {
      costumeId: meta.id || 'normal',
      costumeLabel: meta.label || '常服',
      repo: meta.repo || 'builtin',
    };
  }

  function resolveSceneCostume(charId, ctx = null) {
    return resolveSceneCostumeInfo(charId, ctx).costumeLabel;
  }

  function getStageCostumeMap(charId, costumeOrId) {
    const meta = resolveCostumeMeta(charId, costumeOrId || 'normal');
    if (!meta) return null;
    if ((meta.repo === 'dlc' || meta.id === 'nude') && !isDlcAllowed()) return null;
    const byId = runtimeIndex.stageBusts?.[charId]?.[meta.id] || null;
    const byLabel = meta.label ? (runtimeIndex.stageBusts?.[charId]?.[meta.label] || null) : null;
    const packById = activeRegistry?.portraitsByCostumeId?.[charId]?.[meta.id] || null;
    const packByLabel = meta.label ? (activeRegistry?.portraits?.[charId]?.[meta.label] || null) : null;
    if (!byId && !byLabel && !packById && !packByLabel) return null;
    return {
      ...(byId || {}),
      ...(byLabel || {}),
      ...(packByLabel || {}),
      ...(packById || {}),
    };
  }

  function hasStageBust(charId, costume = '常服') {
    const map = getStageCostumeMap(charId, costume);
    if (!map) return false;
    const item = map['平静'] || Object.values(map)[0];
    return Boolean(item && resolveManifestItemUrl(item));
  }

  const MASTURBATION_ONLY_MOODS = new Set(['忍耐', '发情', '高潮', '余韵']);

  function isMasturbationContext(ctx) {
    return /_masturbate$/i.test(String(ctx?.encounterId || ''));
  }

  function getStageCostumeMoods(charId, costume = '常服', ctx = null) {
    const map = getStageCostumeMap(charId, costume);
    const list = map ? Object.keys(map) : Object.keys(CHARACTERS[charId]?.portraits || {});
    if (isMasturbationContext(ctx)) return list;
    return list.filter((m) => !MASTURBATION_ONLY_MOODS.has(m));
  }

  function getActiveCharIds() {
    const showcaseCharId = SHOWCASE_CHAR_IDS[config.rosterMode];
    if (showcaseCharId) return [showcaseCharId];
    if (config.rosterMode === 'gemini_solo') return ['gemini'];
    const allIds = getAllCharIds();
    const custom = sanitizeActiveCharIds(config?.activeCharIds);
    if (!custom.length) return allIds;
    const customSet = new Set(custom);
    const filtered = allIds.filter((id) => customSet.has(id));
    return filtered.length ? filtered : allIds;
  }

  function getEffectiveActiveCharInfo() {
    const allIds = getAllCharIds();
    const activeIds = getActiveCharIds();
    const activeSet = new Set(activeIds);
    const hiddenIds = allIds.filter((id) => !activeSet.has(id));
    const isShowcase = Boolean(SHOWCASE_CHAR_IDS[config?.rosterMode] || config?.rosterMode === 'gemini_solo');
    return {
      allIds,
      activeIds,
      hiddenIds,
      activeSet,
      isAll: !isShowcase && hiddenIds.length === 0,
      isShowcase,
    };
  }

  function resolveTerminalCharAlias(rawToken) {
    const key = String(rawToken ?? '').trim().toLowerCase();
    if (!key) return '';
    const allIds = getAllCharIds();
    if (allIds.includes(key)) return key;
    const builtinAliases = {
      dsh: 'deepseek', ds: 'deepseek', '大肥鱼': 'deepseek', '大肥魚': 'deepseek', '肥鱼': 'deepseek', '肥魚': 'deepseek',
      agy: 'gemini', '哈基米': 'gemini',
      codex: 'gpt', chatgpt: 'gpt', '防御龙': 'gpt', '防禦龍': 'gpt', '防禦龙': 'gpt', '防御龍': 'gpt',
      cc: 'claude', '克劳德': 'claude', '克勞德': 'claude',
      zai: 'glm', zcode: 'glm', zhipu: 'glm', 'z.ai': 'glm', '智谱': 'glm', '智譜': 'glm', '小智': 'glm',
      kimi: 'kimi', moonshot: 'kimi', '月之暗面': 'kimi', '月娘': 'kimi', 'kimi娘': 'kimi',
    };
    if (builtinAliases[key] && allIds.includes(builtinAliases[key])) return builtinAliases[key];
    for (const cid of allIds) {
      const ch = CHARACTERS[cid];
      if (!ch) continue;
      const candidates = [ch.name, ch.realName, ...(Array.isArray(ch.alias) ? ch.alias : [])];
      if (candidates.some((cand) => String(cand ?? '').trim().toLowerCase() === key)) {
        return cid;
      }
    }
    return '';
  }

  function readTerminalActiveCharIds() {
    const allIds = getAllCharIds();
    let chatVars = null;
    const getVars = getHelper('getVariables');
    if (getVars) {
      try {
        const res = getVars({ type: 'chat' });
        if (res && typeof res === 'object') chatVars = res;
      } catch {}
    }
    if (!chatVars) {
      try {
        const metaVars = getSTContext()?.chatMetadata?.variables;
        if (metaVars && typeof metaVars === 'object') chatVars = metaVars;
      } catch {}
    }
    if (!chatVars) {
      return { ok: false, reason: 'unavailable', isAll: true, ids: allIds, raw: undefined };
    }
    const raw = chatVars[AIGIRLS_ACTIVE_KEY];
    let list = raw;
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (!text || /^(all|全部|全员|全員|多人)$/i.test(text)) {
        return { ok: true, isAll: true, ids: allIds, raw };
      }
      if (text.startsWith('[')) {
        try { list = JSON.parse(text); } catch {}
      }
      if (!Array.isArray(list)) list = text.split(/[,，、|｜/\s]+/);
    }
    if (raw === undefined || raw === null) {
      return { ok: true, isAll: true, ids: allIds, raw };
    }
    const mapped = Array.isArray(list) ? [...new Set(list.map(resolveTerminalCharAlias).filter(Boolean))] : [];
    const ordered = allIds.filter((id) => mapped.includes(id));
    if (!ordered.length) {
      return { ok: true, isAll: true, ids: allIds, raw };
    }
    return {
      ok: true,
      isAll: ordered.length >= allIds.length,
      ids: ordered,
      raw,
    };
  }

  let previewCustomNamesVar = '';
  let customNamesChangedHook = null;
  const CUSTOM_NAME_ALIAS_SETS = {
    deepseek: ['deepseek', 'dsh', 'ds', '大肥鱼', '大肥魚', '肥鱼', '肥魚'],
    gemini: ['gemini', 'agy', '哈基米'],
    gpt: ['gpt', 'codex', 'chatgpt', '防御龙', '防禦龍', '防禦龙', '防御龍'],
    claude: ['claude', 'cc', '克劳德', '克勞德'],
    glm: ['glm', 'zai', 'zcode', 'zhipu', 'z.ai', '智谱', '智譜', '小智'],
    kimi: ['kimi', 'moonshot', '月之暗面'],
  };

  function sanitizeCustomCharName(raw) {
    const cleaned = String(raw ?? '')
      .replace(/[\r\n\t\0<>|｜:："'\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return Array.from(cleaned).slice(0, 12).join('').trim();
  }

  function sanitizeCustomCharNote(raw) {
    const cleaned = String(raw ?? '')
      .replace(/[\r\n\t\0<>"'\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return Array.from(cleaned).slice(0, 40).join('').trim();
  }

  function resolveBaseCharId(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t) return '';
    for (const id of getAllCharIds()) {
      const c = CHARACTERS[id];
      if (!c) continue;
      if (
        c.id === t
        || String(c.name || '').toLowerCase() === t
        || String(c.realName || '').toLowerCase() === t
        || (Array.isArray(c.alias) && c.alias.some((a) => String(a).toLowerCase() === t))
      ) {
        return id;
      }
    }
    for (const [id, aliases] of Object.entries(CUSTOM_NAME_ALIAS_SETS)) {
      if (aliases.some((a) => a.toLowerCase() === t)) return id;
    }
    return '';
  }

  function readHostChatVarsObj() {
    const getVars = getHelper('getVariables');
    if (getVars) {
      try {
        const res = getVars({ type: 'chat' });
        if (res && typeof res === 'object') return res;
      } catch {}
    }
    try {
      const metaVars = getSTContext()?.chatMetadata?.variables;
      if (metaVars && typeof metaVars === 'object') return metaVars;
    } catch {}
    return null;
  }

  function writeHostChatVarsObj(patch) {
    const assign = getHelper('insertOrAssignVariables');
    if (assign) {
      try {
        assign(patch, { type: 'chat' });
        return true;
      } catch {}
    }
    try {
      const ctx = getSTContext();
      if (ctx?.chatMetadata?.variables && typeof ctx.chatMetadata.variables === 'object') {
        Object.assign(ctx.chatMetadata.variables, patch);
        return true;
      }
    } catch {}
    return false;
  }

  function readAllHostChatMessagesForNames() {
    try {
      const chat = getSTContext()?.chat;
      if (Array.isArray(chat)) {
        return chat.map((m, i) => (m ? { id: i, is_user: m.is_user === true, is_system: m.is_system === true, mes: typeof m.mes === 'string' ? m.mes : '' } : null)).filter(Boolean);
      }
    } catch {}
    const getChatMsgs = getHelper('getChatMessages');
    const getLastId = getHelper('getLastMessageId');
    if (getChatMsgs && getLastId) {
      try {
        const last = Number(getLastId());
        if (Number.isFinite(last) && last >= 0) {
          return (getChatMsgs(`0-${last}`) || []).map((m) => ({
            id: Number(m.message_id),
            is_user: m.role === 'user',
            is_system: m.role === 'system',
            mes: typeof m.message === 'string' ? m.message : '',
          }));
        }
      } catch {}
    }
    return [];
  }

  function readNameTagAttr(attrs, key) {
    const m = String(attrs || '').match(new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'<>\\/]+))`, 'i'));
    return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
  }

  function parseCustomNamesVarMap(raw) {
    if (!raw) return {};
    let obj = raw;
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (!text) return {};
      try { obj = JSON.parse(text); } catch { return {}; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const id = resolveBaseCharId(k);
      if (!id) continue;
      if (typeof v === 'string') {
        out[id] = { name: sanitizeCustomCharName(v), note: '', floor: -1, source: 'panel' };
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        const nm = sanitizeCustomCharName(v.name ?? '');
        out[id] = {
          name: nm,
          note: nm ? sanitizeCustomCharNote(v.note ?? '') : '',
          floor: Number.isFinite(Number(v.floor)) ? Number(v.floor) : -1,
          source: v.source === 'chat' ? 'chat' : 'panel',
        };
      }
    }
    return out;
  }

  function scanChatCustomNameTags(messages) {
    const out = {};
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m || m.is_user || m.is_system || !m.mes || !/<ainame\b/i.test(m.mes)) continue;
      const floor = Number.isFinite(Number(m.id)) ? Number(m.id) : i;
      for (const match of m.mes.matchAll(/<ainame\b([^>]*?)(?:\/>|>\s*<\/ainame>)/gi)) {
        const attrs = match[1] || '';
        const id = resolveBaseCharId(readNameTagAttr(attrs, 'who'));
        if (!id || !/\bname\s*=/i.test(attrs)) continue;
        const nm = sanitizeCustomCharName(readNameTagAttr(attrs, 'name'));
        out[id] = { name: nm, note: nm ? sanitizeCustomCharNote(readNameTagAttr(attrs, 'note')) : '', floor, source: 'chat' };
      }
    }
    return out;
  }

  function serializeCustomNamesMap(map) {
    const out = {};
    for (const [id, entry] of Object.entries(map || {})) {
      if (!entry) continue;
      out[id] = {
        name: sanitizeCustomCharName(entry.name),
        note: entry.name ? sanitizeCustomCharNote(entry.note) : '',
        floor: Number.isFinite(Number(entry.floor)) ? Number(entry.floor) : -1,
        source: entry.source === 'chat' ? 'chat' : 'panel',
      };
    }
    return Object.keys(out).length ? JSON.stringify(out) : '';
  }

  function resolveEffectiveCustomNames() {
    const chatVars = readHostChatVarsObj();
    const rawVar = chatVars ? chatVars[AIGIRLS_NAMES_KEY] : previewCustomNamesVar;
    const stored = parseCustomNamesVarMap(rawVar);
    const messages = readAllHostChatMessagesForNames();
    const chatTags = scanChatCustomNameTags(messages);
    const allIds = new Set([...Object.keys(stored), ...Object.keys(chatTags)]);
    const merged = {};
    for (const id of allIds) {
      const p = stored[id] || null;
      const c = chatTags[id] || null;
      if (p?.source === 'chat') {
        if (c) merged[id] = c;
      } else if (p && c) {
        merged[id] = c.floor > p.floor ? c : p;
      } else if (c) {
        merged[id] = c;
      } else if (p) {
        merged[id] = p;
      }
    }
    const ordered = Object.entries(merged).sort(([, a], [, b]) => {
      if (b.floor !== a.floor) return b.floor - a.floor;
      if (a.source !== b.source) return a.source === 'panel' ? -1 : 1;
      return 0;
    });
    const usedLower = new Map();
    const activeNames = {};
    const cleanMap = {};
    for (const [id, entry] of ordered) {
      if (!entry.name) {
        if (entry.source === 'panel' && chatTags[id]?.name) cleanMap[id] = entry;
        continue;
      }
      const lower = entry.name.toLowerCase();
      const aliasOwner = resolveBaseCharId(lower);
      if (aliasOwner && aliasOwner !== id) continue;
      if (usedLower.has(lower) && usedLower.get(lower) !== id) continue;
      usedLower.set(lower, id);
      cleanMap[id] = entry;
      activeNames[id] = entry;
    }
    let dirtyVar = false;
    const storedKeys = Object.keys(stored);
    const cleanKeys = Object.keys(cleanMap);
    if (storedKeys.length !== cleanKeys.length) {
      dirtyVar = true;
    } else {
      for (const k of cleanKeys) {
        const a = stored[k];
        const b = cleanMap[k];
        if (!a || a.name !== b.name || a.note !== b.note || a.floor !== b.floor || a.source !== b.source) {
          dirtyVar = true;
          break;
        }
      }
    }
    return { map: cleanMap, activeNames, dirtyVar, hasHostVars: Boolean(chatVars), chatVars, messageCount: messages.length };
  }

  function getCharDisplayName(charId) {
    const custom = resolveEffectiveCustomNames().activeNames?.[charId]?.name;
    return custom || CHARACTERS[charId]?.name || charId;
  }

  function buildHostDialogueCustomNamesCss(activeNames) {
    const attrEq = (a, v) => (/^[a-z0-9_.-]+$/i.test(v) ? `[${a}="${v}" i]` : `[${a}="${v}"]`);
    const rules = [];
    for (const [id, entry] of Object.entries(activeNames || {})) {
      if (!entry?.name) continue;
      const ch = CHARACTERS[id];
      const tokens = [...new Set([id, ch?.name, ch?.realName, ...(ch?.alias || []), ...(CUSTOM_NAME_ALIAS_SETS[id] || [])].filter(Boolean))];
      const cssText = JSON.stringify(entry.name);
      const selectors = [];
      for (const tok of tokens) {
        const w = attrEq('data-who', tok);
        const l = attrEq('data-l', tok);
        const r = attrEq('data-r', tok);
        const sp = attrEq('data-sp', tok);
        selectors.push(
          `.custom-ai-one${w} .custom-ai-name::before`,
          `.ai-one${w} .ai-name::before`,
          `.custom-ai-duo${l} .custom-ai-dtop .custom-ai-dname::before`,
          `.ai-duo${l} .ai-dtop .ai-dname::before`,
          `.custom-ai-duo${r} .custom-ai-dbot .custom-ai-dname::before`,
          `.ai-duo${r} .ai-dbot .ai-dname::before`,
          `.custom-ai-tm${w} .custom-ai-tm-who::before`,
          `.ai-tm${w} .ai-tm-who::before`,
          `.custom-ai-rp${w} .custom-ai-rp-who::before`,
          `.ai-rp${w} .ai-rp-who::before`,
          `.custom-ai-dchat .custom-ai-ln${sp} .custom-ai-spk::after`,
          `.ai-dchat .ai-ln${sp} .ai-spk::after`,
        );
      }
      if (selectors.length) rules.push(`${selectors.join(',')}{content:${cssText}!important}`);
    }
    return rules.join('\n');
  }

  function syncHostDialogueCustomNamesDom(activeNames) {
    const hostDoc = HOST_WIN?.document;
    if (!hostDoc?.head || typeof hostDoc.getElementById !== 'function') return;
    let style = hostDoc.getElementById(AIGIRLS_NAMES_STYLE_ID);
    const cssText = buildHostDialogueCustomNamesCss(activeNames);
    if (!style && cssText && typeof hostDoc.createElement === 'function') {
      style = hostDoc.createElement('style');
      style.id = AIGIRLS_NAMES_STYLE_ID;
      hostDoc.head.appendChild(style);
    }
    if (style && style.textContent !== cssText) style.textContent = cssText;
    if (typeof hostDoc.querySelectorAll !== 'function') return;
    const opts = hostDoc.querySelectorAll('.custom-ai-bt-opt[data-who], .ai-bt-opt[data-who]');
    for (const opt of opts) {
      const id = resolveBaseCharId(opt.getAttribute('data-who'));
      if (!id) continue;
      const nameEl = opt.querySelector('.custom-ai-bt-name, .ai-bt-name');
      if (!nameEl) continue;
      if (!nameEl.hasAttribute('data-default-name')) {
        nameEl.setAttribute('data-default-name', nameEl.textContent || CHARACTERS[id]?.name || id);
      }
      const target = activeNames?.[id]?.name || nameEl.getAttribute('data-default-name') || CHARACTERS[id]?.name || id;
      if (nameEl.textContent !== target) nameEl.textContent = target;
    }
  }

  function syncCustomNamesState({ persistChatTags = true } = {}) {
    const resolved = resolveEffectiveCustomNames();
    syncHostDialogueCustomNamesDom(resolved.activeNames);
    if (persistChatTags && resolved.hasHostVars && resolved.dirtyVar) {
      const nextRaw = serializeCustomNamesMap(resolved.map);
      if (nextRaw || Object.prototype.hasOwnProperty.call(resolved.chatVars || {}, AIGIRLS_NAMES_KEY)) {
        writeHostChatVarsObj({ [AIGIRLS_NAMES_KEY]: nextRaw });
      }
    }
    return resolved;
  }

  function saveCustomNamesFromPanel(draftMap) {
    const used = new Map();
    const cleaned = {};
    for (const cid of getAllCharIds()) {
      if (!Object.prototype.hasOwnProperty.call(draftMap || {}, cid)) continue;
      const raw = draftMap[cid];
      const nm = sanitizeCustomCharName(typeof raw === 'string' ? raw : raw?.name);
      const nt = nm ? sanitizeCustomCharNote(typeof raw === 'string' ? '' : raw?.note) : '';
      if (nm) {
        const lower = nm.toLowerCase();
        const aliasOwner = resolveBaseCharId(lower);
        if (aliasOwner && aliasOwner !== cid) {
          return { ok: false, error: `「${nm}」与其他 AI 娘的内置称呼冲突，请换一个名字。` };
        }
        if (used.has(lower) && used.get(lower) !== cid) {
          return { ok: false, error: `「${nm}」重复分配给了多位 AI 娘，请分别起名。` };
        }
        used.set(lower, cid);
      }
      cleaned[cid] = { name: nm, note: nt };
    }
    const prev = resolveEffectiveCustomNames();
    const messages = readAllHostChatMessagesForNames();
    const floor = messages.length ? Math.max(...messages.map((m) => Number(m.id) || 0)) + 1 : 0;
    const nextMap = { ...prev.map };
    for (const [cid, entry] of Object.entries(cleaned)) {
      const prevActive = prev.activeNames[cid];
      const changed = (prevActive?.name || '') !== (entry.name || '') || (prevActive?.note || '') !== (entry.note || '');
      if (!changed && nextMap[cid]) continue;
      nextMap[cid] = { name: entry.name || '', note: entry.name ? (entry.note || '') : '', floor, source: 'panel' };
    }
    const serializedDraft = serializeCustomNamesMap(nextMap);
    if (prev.hasHostVars) {
      writeHostChatVarsObj({ [AIGIRLS_NAMES_KEY]: serializedDraft });
    } else {
      previewCustomNamesVar = serializedDraft;
    }
    const finalResolved = syncCustomNamesState({ persistChatTags: true });
    customNamesChangedHook?.();
    return { ok: true, activeNames: finalResolved.activeNames, hasHostVars: prev.hasHostVars };
  }

  function getEncounterPose(encId) {
    const enc = ENCOUNTER_MAP[encId];
    const base = enc?.defaultPose || { roomId: 'living_room', x: 50, y: 90, scale: 1.0 };
    const saved = config.spritePoses?.[encId];
    return {
      roomId: saved?.roomId && ROOM_DEFS[saved.roomId] ? saved.roomId : base.roomId,
      x: Number.isFinite(saved?.x) ? saved.x : base.x,
      y: Number.isFinite(saved?.y) ? saved.y : base.y,
      scale: Number.isFinite(saved?.scale) ? saved.scale : base.scale,
    };
  }

  function makeAnchoredActor(enc) {
    const cInfo = resolveSceneCostumeInfo(enc.charId || 'gemini', {
      encounterId: enc.id,
      costumeId: enc.costumeId,
      costume: enc.costume,
      roomId: getEncounterPose(enc.id).roomId,
    });
    return {
      ...getEncounterPose(enc.id),
      actorKey: enc.id,
      charId: enc.charId || 'gemini',
      encounterId: enc.id,
      costume: cInfo.costumeLabel,
      costumeId: cInfo.costumeId,
      spotLabel: enc.shortLabel,
      bubble: enc.bubble,
      spriteUrl: enc.src,
      anchor: enc.anchor,
      poseKey: enc.id,
    };
  }

  function makeEncounterActor(enc) {
    if (enc.anchor) return makeAnchoredActor(enc);
    const pose = getEncounterPose(enc.id);
    const cInfo = resolveSceneCostumeInfo(enc.charId || 'deepseek', {
      encounterId: enc.id,
      costumeId: enc.costumeId,
      costume: enc.costume,
      roomId: pose.roomId,
    });
    return {
      actorKey: enc.id,
      charId: enc.charId || 'deepseek',
      encounterId: enc.id,
      costume: cInfo.costumeLabel,
      costumeId: cInfo.costumeId,
      roomId: pose.roomId,
      x: pose.x,
      y: pose.y,
      scale: pose.scale,
      spotLabel: enc.shortLabel,
      bubble: enc.bubble,
      spriteUrl: enc.src,
      isTransparentFull: true,
      poseKey: enc.id,
    };
  }

  function getActiveActors(placements) {
    if (config.rosterMode === 'all_encounters_showcase') {
      const list = [];
      let bathFallback = null;
      let bathPreferred = null;
      for (const cid of getActiveCharIds()) {
        for (const enc of ENCOUNTERS_BY_CHAR[cid] || []) {
          if (!enc?.src) continue;
          const pose = getEncounterPose(enc.id);
          if (!isRoomUnlocked(pose.roomId)) continue;
          if (pose.roomId === 'bathroom') {
            if (enc.id === 'gm_peeing' || (!bathPreferred && (enc.id === 'ds_using_toilet' || !/_shower$/.test(enc.id)))) {
              bathPreferred = enc;
            } else if (!bathFallback) {
              bathFallback = enc;
            }
            continue;
          }
          list.push(enc.anchor ? makeAnchoredActor(enc) : makeEncounterActor(enc));
        }
      }
      const chosenBath = bathPreferred || bathFallback;
      if (chosenBath) {
        list.push(chosenBath.anchor ? makeAnchoredActor(chosenBath) : makeEncounterActor(chosenBath));
      }
      return list;
    }
    const showcaseCharId = SHOWCASE_CHAR_IDS[config.rosterMode];
    if (showcaseCharId && showcaseCharId !== 'deepseek') {
      const visible = (ENCOUNTERS_BY_CHAR[showcaseCharId] || []).filter((enc) => enc.src && isRoomUnlocked(getEncounterPose(enc.id).roomId));
      if (visible.length) return visible.map(makeAnchoredActor);
    }
    if (config.rosterMode === 'ds_five_showcase') {
      const dsAll = (ENCOUNTERS_BY_CHAR.deepseek || DEEPSEEK_ENCOUNTERS).filter((enc) => enc.src && isRoomUnlocked(getEncounterPose(enc.id).roomId));
      return dsAll.map((enc) => (enc.anchor ? makeAnchoredActor(enc) : makeEncounterActor(enc)));
    }
    const ids = getActiveCharIds();
    const out = [];
    for (const cid of ids) {
      if (!CHARACTERS[cid]) continue;
      const lock = !SHOWCASE_CHAR_IDS[config.rosterMode] ? getDeferredLock(cid, cid) : null;
      const p = placements[cid];
      if (!p && !lock) continue;
      const refEncId = lock?.encounterId || p?.encounterId || '';
      const encounter = refEncId ? ENCOUNTER_MAP[refEncId] : null;
      if (encounter && encounter.charId === cid && encounter.src && !lock?.customFreeSpot) {
        out.push(makeEncounterActor(encounter));
        continue;
      }
      const roomId = lock?.roomId || p.roomId;
      const isBedSit = isBedSittingSprite(cid, roomId);
      const bp = config.bedPose || { x: p?.x ?? 50, y: p?.y ?? 80, scale: 1 };
      const cInfo = resolveSceneCostumeInfo(cid, {
        roomId,
        encounterId: refEncId,
        costumeId: lock?.costumeId || p?.costumeId || '',
        costume: lock?.costume || p?.costume || '',
      });
      out.push({
        actorKey: lock?.actorKey || cid,
        charId: cid,
        encounterId: encounter?.charId === cid ? refEncId : '',
        costume: cInfo.costumeLabel,
        costumeId: cInfo.costumeId,
        roomId,
        x: isBedSit ? bp.x : (lock?.x ?? p?.x ?? 50),
        y: isBedSit ? bp.y : (lock?.y ?? p?.y ?? 80),
        scale: isBedSit ? bp.scale : (lock?.scale ?? 1),
        spotLabel: lock?.spotLabel || p?.spotLabel || ROOM_DEFS[roomId]?.name || '',
        bubble: isBedSit ? '软垫等你呢' : '过来聊会儿',
        spriteUrl: (encounter?.charId === cid ? encounter.src : '') || getChibiUrl(cid, roomId),
        isTransparentFull: isBedSit || Boolean(encounter?.charId === cid && encounter.src),
        poseKey: isBedSit ? 'gemini_bed' : '',
      });
    }
    return out;
  }

  function getRoomBg(roomId) {
    const override = config.roomBgs?.[roomId];
    if (override && String(override).trim()) return String(override).trim();
    return ROOM_DEFS[roomId]?.defaultBg || '';
  }

  function isRoomUnlocked(roomId) {
    if (['living_room', 'corridor_front', 'workshop', 'player_room', 'bathroom', 'corridor_back', 'gemini_room', 'deepseek_room'].includes(roomId)) return true;
    return Boolean(getRoomBg(roomId));
  }

  function getUnlockedRoomIds() {
    return getAllRoomOrder().filter((id) => isRoomUnlocked(id));
  }

  function isBedSittingSprite(charId, roomId) {
    return charId === 'gemini' && roomId === 'gemini_room' && Boolean(CHARACTERS.gemini.bedSitSprite || config.chibiUrls?.gemini);
  }

  function getEffectiveChibiStyle(charId, roomId) {
    if (config.chibiStyle === 'card') return 'card';
    if (config.chibiStyle === 'sprite') return 'sprite';
    return isBedSittingSprite(charId, roomId) ? 'bed-sit' : 'card';
  }

  function isDeepseekBathBust(charId, ctx = null) {
    if (charId !== 'deepseek' || !isDlcAllowed()) return false;
    const cInfo = resolveSceneCostumeInfo(charId, ctx);
    const isBath = cInfo.costumeId === 'nude' || ctx?.encounterId === 'ds_shower' || ctx?.roomId === 'bathroom';
    return Boolean(isBath && (hasStageBust('deepseek', 'nude') || resolveAsset('ds_bath_surprised')));
  }

  function getEffectivePortraitStyle(charId, ctx = null) {
    if (config.portraitStyle === 'card') return 'card';
    if (config.portraitStyle === 'bust') return 'bust';
    const costume = resolveSceneCostume(charId, ctx);
    if (hasStageBust(charId, costume) || hasStageBust(charId, '常服')) return 'bust';
    if (isDeepseekBathBust(charId, ctx)) return 'bust';
    return CHARACTERS[charId]?.hasTransparentBust ? 'bust' : 'card';
  }

  function getChibiUrl(charId, roomId = '') {
    const custom = config.chibiUrls?.[charId];
    if (custom && String(custom).trim()) return String(custom).trim();
    if (charId === 'gemini' && roomId === 'gemini_room' && CHARACTERS.gemini.bedSitSprite) {
      return CHARACTERS.gemini.bedSitSprite;
    }
    const stageCalm = getStageCostumeMap(charId, '常服')?.['平静'];
    return CHARACTERS[charId]?.chibi || (stageCalm ? resolveManifestItemUrl(stageCalm, '') : '');
  }

  function getPortraitCandidateUrls(charId, mood = '平静', ctx = null) {
    const ch = CHARACTERS[charId];
    if (!ch) return [];
    const norm = MOOD_ALIASES[mood] || MOOD_ALIASES[String(mood || '').toLowerCase()] || mood || '平静';
    const out = [];
    const pushUrl = (u) => {
      if (u && typeof u === 'string' && !out.includes(u)) out.push(u);
    };

    const custom = config.portraitOverrides?.[charId]?.[norm];
    if (custom) pushUrl(custom);

    const cInfo = resolveSceneCostumeInfo(charId, ctx);
    const blockMasturbateMood = MASTURBATION_ONLY_MOODS.has(norm) && !isMasturbationContext(ctx);
    const tryMoods = blockMasturbateMood ? ['动情', '害羞', '平静'] : (MOOD_SYNONYM_MAP[norm] || [norm]);

    const pushStageMoods = (stageMap) => {
      if (!stageMap) return;
      for (const m of tryMoods) {
        if (stageMap[m]) pushUrl(resolveManifestItemUrl(stageMap[m], ''));
      }
      if (stageMap['平静']) pushUrl(resolveManifestItemUrl(stageMap['平静'], ''));
    };

    // 1. 目标衣装指定情绪 -> 2. 同衣装「平静」
    pushStageMoods(getStageCostumeMap(charId, cInfo.costumeId));

    // 3. 常服指定情绪 -> 4. 常服「平静」
    if (cInfo.costumeId !== 'normal') {
      pushStageMoods(getStageCostumeMap(charId, 'normal'));
    }

    // 5. 内置历史兜底立绘
    if (isDeepseekBathBust(charId, ctx)) {
      if (DEEPSEEK_BATH_BUST_PORTRAITS[norm]) pushUrl(DEEPSEEK_BATH_BUST_PORTRAITS[norm]);
      const bathMapped = DEEPSEEK_BATH_MOOD_FALLBACK[norm];
      if (bathMapped && DEEPSEEK_BATH_BUST_PORTRAITS[bathMapped]) pushUrl(DEEPSEEK_BATH_BUST_PORTRAITS[bathMapped]);
      if (DEEPSEEK_BATH_BUST_PORTRAITS['惊讶']) pushUrl(DEEPSEEK_BATH_BUST_PORTRAITS['惊讶']);
    }
    if (ch.portraits?.[norm]) pushUrl(ch.portraits[norm]);
    const mapped = ch.moodFallback?.[norm];
    if (mapped && ch.portraits?.[mapped]) pushUrl(ch.portraits[mapped]);
    if (ch.portraits?.['平静']) pushUrl(ch.portraits['平静']);
    if (ch.chibi) pushUrl(ch.chibi);
    return out;
  }

  function getPortraitUrl(charId, mood = '平静', ctx = null) {
    return getPortraitCandidateUrls(charId, mood, ctx)[0] || '';
  }

  function resolveSpeakerCtx(speakerId, baseCtx = {}) {
    if (!speakerId) return baseCtx;
    if (speakerId === baseCtx.charId) return baseCtx;
    const roommateCostume = baseCtx.roommateCostumes?.[speakerId] || '';
    const roommateEnc = baseCtx.roommateEncounters?.[speakerId] || '';
    const cInfo = resolveSceneCostumeInfo(speakerId, {
      roomId: baseCtx.roomId || '',
      encounterId: roommateEnc,
      costume: roommateCostume,
    });
    return {
      roomId: baseCtx.roomId || '',
      encounterId: roommateEnc,
      costume: cInfo.costumeLabel,
      costumeId: cInfo.costumeId,
    };
  }

  function collectSceneAssetUrls(steps, baseCtx, branches = null) {
    const urls = new Set();
    const cands = getPortraitCandidateUrls(baseCtx.charId, '平静', baseCtx);
    if (cands[0]) urls.add(cands[0]);
    if (cands[1]) urls.add(cands[1]);

    const walkSteps = (list) => {
      if (!Array.isArray(list)) return;
      for (const step of list) {
        if (!step) continue;
        if (step.type === 'line' && step.charId) {
          const sCtx = resolveSpeakerCtx(step.charId, baseCtx);
          const listU = getPortraitCandidateUrls(step.charId, step.mood || '平静', sCtx);
          if (listU[0]) urls.add(listU[0]);
          if (listU[1]) urls.add(listU[1]);
        }
        if (step.effects?.cg) {
          const cgUrl = EVENT_CGS[step.effects.cg]?.src;
          if (cgUrl) urls.add(cgUrl);
        }
      }
    };

    walkSteps(steps);
    if (branches && typeof branches === 'object') {
      for (const bSteps of Object.values(branches)) walkSteps(bSteps);
    }
    return [...urls];
  }

  const preloadedUrls = new Set();
  function preloadImages(urls) {
    for (const u of urls) {
      if (!u || preloadedUrls.has(u)) continue;
      preloadedUrls.add(u);
      if (assetCache.shouldCache(u)) {
        // 走低并发（2路）队列缓进 IndexedDB，避免手机端同时触发大量并发解码
        assetCache.resolveImage(u, { priority: false }).catch(() => {});
      } else {
        const img = new Image();
        img.src = u;
      }
    }
  }

  function resolveCharId(raw) {
    const base = resolveBaseCharId(raw);
    if (base) return base;
    const t = String(raw || '').trim().toLowerCase();
    if (!t) return '';
    const activeNames = resolveEffectiveCustomNames().activeNames;
    for (const [id, entry] of Object.entries(activeNames || {})) {
      if (entry?.name && entry.name.toLowerCase() === t) return id;
    }
    return '';
  }

  // =========================================================================
  // 4. 酒馆宿主上下文读取 & API 调用封装（主 API / 独立 API / 演示模式）
  // =========================================================================
  function getHelper(name) {
    try {
      if (typeof globalThis[name] === 'function') return globalThis[name];
      if (typeof HOST_WIN[name] === 'function') return HOST_WIN[name];
      if (typeof HOST_WIN.TavernHelper?.[name] === 'function') return HOST_WIN.TavernHelper[name];
    } catch {}
    return null;
  }

  function readAigirlsTalkFreqState() {
    let hostFreq = '';
    let hasHostRead = false;
    const getVars = getHelper('getVariables');
    const assignVars = getHelper('insertOrAssignVariables');
    if (getVars) {
      try {
        const g = getVars({ type: 'global' });
        if (g && typeof g === 'object') {
          hasHostRead = true;
          hostFreq = normalizeAigirlsTalkFreq(g[AIGIRLS_TALK_FREQ_KEY], '');
        }
      } catch {}
    }
    let localBeautyFreq = '';
    try {
      const rawBeauty = HOST_WIN.localStorage.getItem(AIGIRLS_BEAUTY_STORAGE_KEY);
      if (rawBeauty) {
        const parsedBeauty = JSON.parse(rawBeauty);
        localBeautyFreq = normalizeAigirlsTalkFreq(parsedBeauty?.talkFreq, '');
      }
    } catch {}
    const fallbackFreq = config?.ultraLightMode
      ? 'minimal'
      : (normalizeAigirlsTalkFreq(config?.preUltraTalkFreq, 'medium') || 'medium');
    const effectiveFreq = hostFreq || localBeautyFreq || fallbackFreq;
    return {
      effectiveFreq,
      isUltraLight: effectiveFreq === 'minimal',
      hostFreq,
      hasHostRead,
      hasHostApi: Boolean(assignVars),
    };
  }

  function setAigirlsUltraLightMode(enabled) {
    const enable = Boolean(enabled);
    const before = readAigirlsTalkFreqState();
    if (enable && before.effectiveFreq && before.effectiveFreq !== 'minimal') {
      config.preUltraTalkFreq = before.effectiveFreq;
    }
    const restored = normalizeAigirlsTalkFreq(config.preUltraTalkFreq, 'medium');
    const nextFreq = enable ? 'minimal' : (restored === 'minimal' ? 'medium' : restored);
    config.ultraLightMode = enable;
    saveConfig(config);

    // 同步 AI 娘终端「美化总控」的本地存储键，保持双端状态一致
    try {
      const rawBeauty = HOST_WIN.localStorage.getItem(AIGIRLS_BEAUTY_STORAGE_KEY);
      const prevBeauty = rawBeauty ? JSON.parse(rawBeauty) : {};
      const baseBeauty = prevBeauty && typeof prevBeauty === 'object' && !Array.isArray(prevBeauty) ? prevBeauty : {};
      HOST_WIN.localStorage.setItem(AIGIRLS_BEAUTY_STORAGE_KEY, JSON.stringify({ ...baseBeauty, talkFreq: nextFreq }));
    } catch {}

    let syncedToHost = false;
    let syncError = '';
    const assignVars = getHelper('insertOrAssignVariables');
    const getVars = getHelper('getVariables');
    if (assignVars) {
      try {
        assignVars({ [AIGIRLS_TALK_FREQ_KEY]: nextFreq }, { type: 'global' });
        if (getVars) {
          const confirmed = normalizeAigirlsTalkFreq(getVars({ type: 'global' })?.[AIGIRLS_TALK_FREQ_KEY], '');
          if (confirmed !== nextFreq) {
            throw new Error('未能确认酒馆全局变量已写入');
          }
        }
        syncedToHost = true;
      } catch (err) {
        syncError = err?.message || '写入酒馆全局变量失败';
      }
    }

    return {
      nextFreq,
      isUltraLight: enable,
      hasHostApi: Boolean(assignVars),
      syncedToHost,
      syncError,
    };
  }

  function getSTContext() {
    try {
      return HOST_WIN.SillyTavern?.getContext?.() || null;
    } catch {
      return null;
    }
  }

  function readRecentMessages(limit = 5) {
    const ctx = getSTContext();
    if (Array.isArray(ctx?.chat)) {
      const out = [];
      for (let i = ctx.chat.length - 1; i >= 0 && out.length < limit; i--) {
        const m = ctx.chat[i];
        if (!m || m.is_system || typeof m.mes !== 'string') continue;
        out.unshift({ id: i, role: m.is_user ? 'user' : 'assistant', text: m.mes });
      }
      return out;
    }
    const getChatMessages = getHelper('getChatMessages');
    const getLastMessageId = getHelper('getLastMessageId');
    if (getChatMessages && getLastMessageId) {
      try {
        const last = getLastMessageId();
        if (last >= 0) {
          const span = Math.max(limit, 24);
          return getChatMessages(`${Math.max(0, last - span + 1)}-${last}`)
            .filter((m) => m.role !== 'system')
            .slice(-limit)
            .map((m) => ({ id: m.message_id, role: m.role, text: m.message || '' }));
        }
      } catch {}
    }
    return [];
  }

  function getChatAiTurnStats(fallbackLatestAi = null) {
    const ctx = getSTContext();
    if (Array.isArray(ctx?.chat)) {
      let aiCount = 0;
      let latestAiId = -1;
      for (let i = 0; i < ctx.chat.length; i++) {
        const m = ctx.chat[i];
        if (!m || m.is_system || typeof m.mes !== 'string') continue;
        if (!m.is_user) {
          aiCount += 1;
          latestAiId = i;
        }
      }
      return { aiCount, latestAiId };
    }
    const getChatMessages = getHelper('getChatMessages');
    const getLastMessageId = getHelper('getLastMessageId');
    if (getChatMessages && getLastMessageId) {
      try {
        const last = getLastMessageId();
        if (last >= 0) {
          const list = getChatMessages(`0-${last}`) || [];
          let aiCount = 0;
          let latestAiId = -1;
          for (const m of list) {
            if (m && m.role === 'assistant') {
              aiCount += 1;
              latestAiId = Number.isFinite(m.message_id) ? m.message_id : latestAiId;
            }
          }
          if (aiCount > 0) return { aiCount, latestAiId };
        }
      } catch {}
    }
    if (fallbackLatestAi && Number.isFinite(fallbackLatestAi.id)) {
      return { aiCount: Math.max(1, fallbackLatestAi.id + 1), latestAiId: fallbackLatestAi.id };
    }
    return { aiCount: 0, latestAiId: -1 };
  }

  function readAiMessage(msgId) {
    if (msgId < 0) return null;
    const chat = getSTContext()?.chat;
    if (Array.isArray(chat)) {
      const m = chat[msgId];
      return m && !m.is_user && !m.is_system && typeof m.mes === 'string'
        ? { id: msgId, text: m.mes, swipeId: m.swipe_id ?? 0 } : null;
    }
    const getChatMessages = getHelper('getChatMessages');
    if (getChatMessages) {
      try {
        const m = getChatMessages(msgId, { include_swipes: true })?.[0];
        const swipeId = m?.swipe_id ?? 0;
        const text = m?.swipes?.[swipeId];
        if (m?.role === 'assistant' && typeof text === 'string') return { id: msgId, text, swipeId };
      } catch {}
    }
    return null;
  }

  function readLatestSwipeId(msgId) {
    return readAiMessage(msgId)?.swipeId ?? 0;
  }

  function getRefreshFloorStatus(st = ensureChatTheaterState(), fallbackLatestAi = null) {
    const interval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
    const { aiCount, latestAiId } = getChatAiTurnStats(fallbackLatestAi);
    const lastRefreshAiCount = Number.isFinite(st?.lastRefreshAiCount) ? st.lastRefreshAiCount : 0;
    const lastRefreshMsgId = Number.isFinite(st?.lastRefreshMsgId) ? st.lastRefreshMsgId : -1;
    const hasRefreshBaseline = lastRefreshAiCount > 0 && aiCount >= lastRefreshAiCount && (lastRefreshMsgId < 0 || latestAiId >= lastRefreshMsgId);
    const floorsSinceRefresh = hasRefreshBaseline ? aiCount - lastRefreshAiCount : 0;
    const unanchoredBrokenCarry = Boolean(lastRefreshAiCount <= 0 && st?.sceneCarryFloorNumber > 0 && Object.keys(st?.scenes || {}).length);
    const rollbackPending = Number.isInteger(st?.rollbackNextAiCount) && st.rollbackNextAiCount > 0;
    const floorsUntilNext = interval <= 1 ? 0 : rollbackPending
      ? Math.max(1, st.rollbackNextAiCount - aiCount)
      : unanchoredBrokenCarry ? 1
      : hasRefreshBaseline ? Math.max(1, interval - floorsSinceRefresh) : 0;
    return {
      interval,
      aiCount,
      latestAiId,
      lastRefreshAiCount,
      lastRefreshMsgId,
      hasRefreshBaseline,
      floorsSinceRefresh,
      floorsUntilNext,
    };
  }

  function readStatData() {
    const getVariables = getHelper('getVariables');
    if (getVariables) {
      try {
        const v = getVariables({ type: 'message', message_id: 'latest' });
        if (v?.stat_data) return v.stat_data;
      } catch {}
    }
    const ctx = getSTContext();
    if (Array.isArray(ctx?.chat)) {
      for (let i = ctx.chat.length - 1; i >= 0; i--) {
        const m = ctx.chat[i];
        const v = m?.variables?.[m.swipe_id ?? 0];
        if (v?.stat_data) return v.stat_data;
      }
    }
    return {};
  }

  function saveLoungeMemoryToChat(summaryLine) {
    const assign = getHelper('insertOrAssignVariables');
    if (!assign) return false;
    try {
      assign({ aigirls_lounge_last_event: summaryLine }, { type: 'chat' });
      return true;
    } catch {
      return false;
    }
  }

  function clearLoungeMemoryFromChat() {
    const del = getHelper('deleteVariable');
    const assign = getHelper('insertOrAssignVariables');
    let ok = false;
    if (del) {
      try {
        del('aigirls_lounge_last_event', { type: 'chat' });
        ok = true;
      } catch {}
    }
    if (!ok && assign) {
      try {
        assign({ aigirls_lounge_last_event: '' }, { type: 'chat' });
        ok = true;
      } catch {}
    }
    try {
      const ctx = getSTContext();
      if (ctx?.chatMetadata?.variables && Object.prototype.hasOwnProperty.call(ctx.chatMetadata.variables, 'aigirls_lounge_last_event')) {
        delete ctx.chatMetadata.variables.aigirls_lounge_last_event;
      }
    } catch {}
    return ok;
  }

  function buildContextBrief() {
    const sd = readStatData();
    const player = sd['主角'] || {};
    const recent = readRecentMessages(4);
    const lines = [];
    if (sd['日期'] || sd['时间']) lines.push(`当前时间：${sd['日期'] || ''} ${sd['时间'] || ''}`.trim());
    if (player['姓名']) lines.push(`主角：${player['姓名']}`);
    if (player['当前地点'] || sd['当前地点']) lines.push(`外界地点：${player['当前地点'] || sd['当前地点']}`);
    if (player['生命层级']) lines.push(`生命层级：${player['生命层级']}`);
    if (sd['命运点数'] !== undefined) lines.push(`命运点数：${sd['命运点数']} FP`);
    const storySnippet = recent
      .map((m) => `[${m.role === 'user' ? '主角' : '剧情'}] ${String(m.text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260)}`)
      .join('\n');
    return {
      meta: lines.length ? lines.join('｜') : '（未读取到酒馆存档，按云端茶话会日常情景自由发挥）',
      story: storySnippet || '（刚结束一段外出探索，主角回到灵魂夹缝的合租公寓「云端茶话会」歇脚。）',
    };
  }

  // =========================================================================
  // 4.5 分聊天尾块缓存、「留待休息」锁定、紧张场景检测 & 主回复提示注入
  // =========================================================================
  function getCurrentChatKey() {
    const ctx = getSTContext();
    let liveId = '';
    try {
      if (typeof ctx?.getCurrentChatId === 'function') liveId = ctx.getCurrentChatId();
    } catch {}
    const raw = liveId
      || ctx?.chatId
      || ctx?.chatMetadata?.main_chat
      || ctx?.chat_metadata?.main_chat
      || (ctx?.groupId ? `group:${ctx.groupId}` : '')
      || (ctx?.characterId !== undefined && ctx?.characterId !== null ? `char:${ctx.characterId}` : '');
    if (raw !== undefined && raw !== null && String(raw).trim()) return String(raw).trim();
    return IS_PREVIEW ? 'preview' : 'default';
  }

  function createEmptyTheaterState(chatKey) {
    return {
      chatKey: chatKey || getCurrentChatKey(),
      stateVersion: 2,
      lastFloorKey: '',
      lastPlacementSeed: '',
      usedExpectedTarget: false,
      pendingTailTarget: null,
      lastRefreshAiCount: 0,
      lastRefreshMsgId: -1,
      lastRefreshSwipeId: -1,
      lastCarryFloorKey: '',
      sceneSourceFloorNumber: 0,
      sceneCarryFloorNumber: 0,
      sceneCarryMsgId: -1,
      sceneCarryAiCount: 0,
      refreshCheckpoints: [], // 旧刷新基准，与玩家可见的「往期」记录分开
      rollbackNextAiCount: 0, // 无可恢复快照时，仅保留刷新节奏，不复用已删除的剧场
      rollbackThroughAiCount: 0,
      historyBackfilled: false,
      floorHistory: [],   // 最多保留最近 5 层含小剧场的楼层快照
      tense: false,
      tensionReason: '',
      scenes: {},         // { [charId]: { charId, roomId, encounterId, costume, costumeId, tension, title, steps, branches, source, floorKey } }
      metaScene: null,    // { chatKey, roomId, steps, source, floorKey } 后续信号串线彩蛋缓存
      pendingStoryDrops: [], // 玩家在茶话会拿走并写进正文的一次性彩蛋物品队列
      collectedItemDropIds: [], // 当前存档已拿走的一次性彩蛋物品 ID（如内裤拿走一次即不再刷新）
      deferredRest: {},   // { [lockKey]: { lockKey, charId, actorKey, encounterId, roomId, costume, costumeId, roomName, charName, x, y, scale, spotLabel, anchor, bubble, title, steps, branches, frozenTrack, resumeIndex, lockedAt, floorKey } }
    };
  }

  function sanitizeRefreshCheckpoints(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList.filter((entry) => entry && Number.isInteger(entry.lastRefreshAiCount) && entry.lastRefreshAiCount > 0
      && Number.isInteger(entry.lastRefreshMsgId) && entry.lastRefreshMsgId >= 0
      && Number.isInteger(entry.lastRefreshSwipeId) && entry.lastRefreshSwipeId >= 0
      && typeof entry.lastFloorKey === 'string' && entry.lastFloorKey
      && isPlainObject(entry.scenes)).slice(0, MAX_REFRESH_CHECKPOINTS);
  }

  function archiveCurrentRefresh(st) {
    const {
      lastRefreshAiCount, lastRefreshMsgId, lastRefreshSwipeId, sceneSourceFloorNumber, sceneCarryFloorNumber,
      lastFloorKey, lastPlacementSeed, usedExpectedTarget, scenes, metaScene,
    } = st;
    const checkpoint = {
      lastRefreshAiCount, lastRefreshMsgId, lastRefreshSwipeId, sceneSourceFloorNumber, sceneCarryFloorNumber,
      lastFloorKey, lastPlacementSeed, usedExpectedTarget,
      scenes: Object.fromEntries(Object.entries(scenes || {}).map(([charId, scene]) => [charId, { ...scene }])),
      metaScene: metaScene ? { ...metaScene } : null,
    };
    st.refreshCheckpoints = sanitizeRefreshCheckpoints([checkpoint, ...st.refreshCheckpoints]);
  }

  function sanitizeFloorHistoryList(rawList) {
    if (!Array.isArray(rawList)) return [];
    const out = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const scenes = Array.isArray(item.scenes) ? item.scenes.filter((s) => s && s.charId && Array.isArray(s.steps) && s.steps.length) : [];
      const metaScene = item.metaScene && Array.isArray(item.metaScene.steps) && item.metaScene.steps.length ? item.metaScene : null;
      if (!scenes.length && !metaScene) continue;
      out.push({
        msgId: Number.isFinite(item.msgId) ? Math.round(item.msgId) : -1,
        floorNumber: Number.isFinite(item.floorNumber) ? Math.max(1, Math.round(item.floorNumber)) : 1,
        floorKey: String(item.floorKey || ''),
        swipeId: Number.isFinite(item.swipeId) ? Math.max(0, Math.round(item.swipeId)) : 0,
        previewText: String(item.previewText || '').slice(0, 120),
        savedAt: Number(item.savedAt || Date.now()),
        scenes,
        metaScene,
      });
      if (out.length >= 5) break;
    }
    return out;
  }

  function recordFloorHistoryEntry(st, { msgId = -1, floorNumber = 0, floorKey = '', swipeId = 0, rawText = '', parsed = null, replaceSameKey = false } = {}) {
    if (!st || !parsed || !parsed.found) return false;
    const existingHead = Array.isArray(st.floorHistory) ? st.floorHistory[0] : null;
    if (!replaceSameKey && existingHead && floorKey && existingHead.floorKey === String(floorKey)) return false;
    const validScenes = (parsed.scenes || []).filter((sc) => sc && Array.isArray(sc.steps) && sc.steps.length);
    const validMeta = parsed.metaScene && Array.isArray(parsed.metaScene.steps) && parsed.metaScene.steps.length ? parsed.metaScene : null;
    if (!validScenes.length && !validMeta) return false;

    const previewText = stripTailBlocks(rawText).replace(/\s+/g, ' ').trim().slice(0, 76);
    const snapshotScenes = validScenes.map((sc) => {
      const ch = CHARACTERS[sc.charId];
      const rm = ROOM_DEFS[sc.roomId];
      return {
        ...sc,
        charName: ch?.name || sc.charId,
        charColor: ch?.color || '#a78bfa',
        roomName: rm?.name || sc.roomId || '',
        source: 'history',
      };
    });

    const resolvedFloorNum = Number.isFinite(floorNumber) && floorNumber > 0
      ? Math.round(floorNumber)
      : (Number.isFinite(msgId) && msgId >= 0 ? msgId + 1 : 1);

    const entry = {
      msgId: Number.isFinite(msgId) ? Math.round(msgId) : -1,
      floorNumber: resolvedFloorNum,
      floorKey: String(floorKey || ''),
      swipeId: Number.isFinite(swipeId) ? Math.max(0, Math.round(swipeId)) : 0,
      previewText,
      savedAt: Date.now(),
      scenes: snapshotScenes,
      metaScene: validMeta ? { ...validMeta, source: 'history' } : null,
    };

    const list = sanitizeFloorHistoryList(st.floorHistory);
    const filtered = list.filter((cur) => {
      if (entry.msgId >= 0 && cur.msgId >= 0) return cur.msgId !== entry.msgId;
      return entry.floorKey ? cur.floorKey !== entry.floorKey : true;
    });
    filtered.unshift(entry);
    filtered.sort((a, b) => {
      if (a.msgId >= 0 && b.msgId >= 0 && a.msgId !== b.msgId) return b.msgId - a.msgId;
      return (b.savedAt || 0) - (a.savedAt || 0);
    });
    st.floorHistory = filtered.slice(0, 5);
    return true;
  }

  function removeFloorHistoryByMsgId(st, msgId) {
    if (!st || !Array.isArray(st.floorHistory) || !st.floorHistory.length || !Number.isFinite(msgId) || msgId < 0) return false;
    const next = st.floorHistory.filter((entry) => entry && entry.msgId !== msgId);
    if (next.length === st.floorHistory.length) return false;
    st.floorHistory = next;
    return true;
  }

  function reconcileFloorHistoryWithChat(st, { deleted = false, latestAiId = -1 } = {}) {
    if (!st || !Array.isArray(st.floorHistory) || !st.floorHistory.length) return false;
    const chat = getSTContext()?.chat;
    const hasChatArray = Array.isArray(chat);
    if ((!hasChatArray || chat.length === 0) && !deleted && latestAiId < 0) return false;
    let changed = false;
    const next = [];
    const usedMsgIds = new Set();
    for (const entry of st.floorHistory) {
      if (!entry) {
        changed = true;
        continue;
      }
      if (!Number.isFinite(entry.msgId) || entry.msgId < 0) {
        next.push(entry);
        continue;
      }
      if (!hasChatArray) {
        if (entry.msgId > latestAiId) {
          changed = true;
        } else {
          next.push(entry);
        }
        continue;
      }
      const keyMatch = String(entry.floorKey || '').match(/^floor-\d+-(\d+)-(.+)$/);
      const curMsg = entry.msgId <= latestAiId ? readAiMessage(entry.msgId) : null;
      if (curMsg && !usedMsgIds.has(curMsg.id) && (!keyMatch || (curMsg.swipeId === Number(keyMatch[1]) && String(hashSeed(curMsg.text)) === keyMatch[2]))) {
        usedMsgIds.add(curMsg.id);
        if (entry.floorNumber !== curMsg.id + 1) {
          next.push({ ...entry, floorNumber: curMsg.id + 1 });
          changed = true;
        } else {
          next.push(entry);
        }
        continue;
      }
      let relocated = null;
      if (keyMatch) {
        const expectedSwipe = Number(keyMatch[1]);
        const expectedHash = keyMatch[2];
        for (let i = 0; i <= latestAiId && i < chat.length; i++) {
          if (usedMsgIds.has(i)) continue;
          const cand = readAiMessage(i);
          if (cand && cand.swipeId === expectedSwipe && String(hashSeed(cand.text)) === expectedHash) {
            relocated = cand;
            break;
          }
        }
      }
      if (relocated) {
        usedMsgIds.add(relocated.id);
        next.push({
          ...entry,
          msgId: relocated.id,
          floorNumber: relocated.id + 1,
          floorKey: `floor-${relocated.id}-${relocated.swipeId}-${hashSeed(relocated.text)}`,
        });
      }
      changed = true;
    }
    if (!changed) return false;
    next.sort((a, b) => {
      if (a.msgId >= 0 && b.msgId >= 0 && a.msgId !== b.msgId) return b.msgId - a.msgId;
      return (b.savedAt || 0) - (a.savedAt || 0);
    });
    st.floorHistory = next.slice(0, 5);
    return true;
  }

  function loadTheaterState(chatKey = getCurrentChatKey()) {
    const key = `${THEATER_STATE_PREFIX}${chatKey}`;
    try {
      const raw = HOST_WIN.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        const activeInterval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
        return {
          ...createEmptyTheaterState(chatKey),
          ...parsed,
          chatKey,
          stateVersion: Number.isInteger(parsed?.stateVersion) ? parsed.stateVersion : 1,
          lastPlacementSeed: typeof parsed?.lastPlacementSeed === 'string' ? parsed.lastPlacementSeed : '',
          usedExpectedTarget: Boolean(parsed?.usedExpectedTarget),
          pendingTailTarget: parsed?.pendingTailTarget && typeof parsed.pendingTailTarget === 'object' && parsed.pendingTailTarget.placements ? parsed.pendingTailTarget : null,
          lastRefreshAiCount: Number.isFinite(parsed?.lastRefreshAiCount) ? Math.max(0, Math.round(parsed.lastRefreshAiCount)) : 0,
          lastRefreshMsgId: Number.isFinite(parsed?.lastRefreshMsgId) ? Math.round(parsed.lastRefreshMsgId) : -1,
          lastRefreshSwipeId: Number.isFinite(parsed?.lastRefreshSwipeId) ? Math.round(parsed.lastRefreshSwipeId) : -1,
          lastCarryFloorKey: typeof parsed?.lastCarryFloorKey === 'string' ? parsed.lastCarryFloorKey : '',
          sceneSourceFloorNumber: Number.isInteger(parsed?.sceneSourceFloorNumber) ? Math.max(0, parsed.sceneSourceFloorNumber) : 0,
          sceneCarryFloorNumber: Number.isInteger(parsed?.sceneCarryFloorNumber) ? Math.max(0, parsed.sceneCarryFloorNumber) : 0,
          sceneCarryMsgId: Number.isInteger(parsed?.sceneCarryMsgId) ? Math.max(-1, parsed.sceneCarryMsgId) : -1,
          sceneCarryAiCount: Number.isInteger(parsed?.sceneCarryAiCount) ? Math.max(0, parsed.sceneCarryAiCount) : 0,
          refreshCheckpoints: sanitizeRefreshCheckpoints(parsed?.refreshCheckpoints),
          rollbackNextAiCount: activeInterval <= 1 ? 0 : (Number.isInteger(parsed?.rollbackNextAiCount) ? Math.max(0, parsed.rollbackNextAiCount) : 0),
          rollbackThroughAiCount: activeInterval <= 1 ? 0 : (Number.isInteger(parsed?.rollbackThroughAiCount) ? Math.max(0, parsed.rollbackThroughAiCount) : 0),
          historyBackfilled: Boolean(parsed?.historyBackfilled),
          floorHistory: sanitizeFloorHistoryList(parsed?.floorHistory),
          scenes: parsed?.scenes && typeof parsed.scenes === 'object' ? parsed.scenes : {},
          metaScene: parsed?.metaScene && typeof parsed.metaScene === 'object' && Array.isArray(parsed.metaScene.steps) ? parsed.metaScene : null,
          collectedItemDropIds: Array.isArray(parsed?.collectedItemDropIds)
            ? [...new Set(parsed.collectedItemDropIds.map((x) => String(x || '').trim()).filter(Boolean))]
            : [],
          deferredRest: parsed?.deferredRest && typeof parsed.deferredRest === 'object' ? parsed.deferredRest : {},
        };
      }
    } catch {}
    return createEmptyTheaterState(chatKey);
  }

  let theaterState = loadTheaterState();

  function ensureChatTheaterState() {
    const ck = getCurrentChatKey();
    if (theaterState.chatKey !== ck) {
      theaterState = loadTheaterState(ck);
    }
    return theaterState;
  }

  function saveTheaterState() {
    const st = ensureChatTheaterState();
    const key = `${THEATER_STATE_PREFIX}${st.chatKey}`;
    try {
      HOST_WIN.localStorage.setItem(key, JSON.stringify(st));
    } catch (err) {
      console.warn('[云端茶话会] 保存剧场缓存失败：', err);
    }
    const assign = getHelper('insertOrAssignVariables');
    if (assign) {
      try {
        const summary = {};
        for (const [k, item] of Object.entries(st.deferredRest || {})) {
          summary[k] = {
            charId: item.charId,
            roomId: item.roomId,
            encounterId: item.encounterId,
            costume: item.costume,
            title: item.title,
            lockedAt: item.lockedAt,
          };
        }
        assign({ aigirls_lounge_deferred_v1: summary }, { type: 'chat' });
      } catch {}
    }
  }

  function getLockKey(charId, actorKey = '') {
    if (SHOWCASE_CHAR_IDS[config?.rosterMode]) return actorKey || charId;
    return charId;
  }

  function getDeferredLock(charId, actorKey = '') {
    const st = ensureChatTheaterState();
    const lk = getLockKey(charId, actorKey);
    return st.deferredRest?.[lk] || (!SHOWCASE_CHAR_IDS[config?.rosterMode] ? st.deferredRest?.[charId] : null) || null;
  }

  function hasAnyDeferredLocks() {
    const st = ensureChatTheaterState();
    return Object.keys(st.deferredRest || {}).length > 0;
  }

  function stripTailBlocks(rawText) {
    return String(rawText || '')
      .replace(/<details\b[^>]*(?:teahouse-tail|data-teahouse)[^>]*>[\s\S]*?<\/details>/gi, '')
      .replace(/<details>\s*<summary>\s*(?:云端)?茶话会(?:小)?剧场[\s\S]*?<\/summary>[\s\S]*?<\/details>/gi, '')
      .replace(/<teahouse-theater\b[^>]*>[\s\S]*?<\/teahouse-theater>/gi, '')
      .replace(/^\s*@scene\b[\s\S]*?(?:^\s*@end\s*$|$)/gim, '')
      .trim();
  }

  function detectTensionState(recentMsgs = null) {
    const sd = readStatData();
    const player = sd['主角'] || {};
    const statusEffects = player['状态效果'] && typeof player['状态效果'] === 'object' ? Object.keys(player['状态效果']) : [];
    const tenseEffect = statusEffects.find((k) => /战斗|AI娘主辅|交战|濒死|重伤|流血|中毒|眩晕|被追/.test(k));
    if (tenseEffect) return { tense: true, reason: `状态栏：${tenseEffect}` };

    const hp = Number(player['生命值'] ?? player['HP']);
    const maxHp = Number(player['最大生命值'] ?? player['MaxHP']);
    if (Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0 && hp / maxHp <= 0.35) {
      return { tense: true, reason: '生命值危急（≤35%）' };
    }

    const worldStatus = String(sd['当前状态'] || sd['世界']?.['状态'] || sd['事件']?.['状态'] || '');
    if (/战斗|交战|危机|追击|逃亡|埋伏|围攻/.test(worldStatus)) {
      return { tense: true, reason: '外界危机进行中' };
    }

    const msgs = Array.isArray(recentMsgs) ? recentMsgs : readRecentMessages(2);
    const latestAi = [...msgs].reverse().find((m) => m.role === 'assistant');
    const latestUser = [...msgs].reverse().find((m) => m.role === 'user');
    const latestRaw = String(latestAi?.text || '');
    const latestBody = stripTailBlocks(latestRaw);
    if (/<aibattle\b/i.test(latestBody)) return { tense: true, reason: '战斗主辅已展开' };
    if (/^\s*@(?:tension\s+(?:1|true|high)|scene\b[^\n]*tension=(?:1|true|high))/im.test(latestRaw)) {
      return { tense: true, reason: '主回复标记为紧张场景' };
    }
    const recentTail = `${latestUser?.text || ''}\n${latestBody.slice(-500)}`;
    if (/进入战斗|战斗开始|交战中|敌袭|伏击|被追杀|死斗|千钧一发|围攻|突袭/.test(recentTail)
      && !/回到云端茶话会|坐在茶话会|安全返回|收工歇息|战斗结束/.test(latestBody.slice(-300))) {
      return { tense: true, reason: '最新楼层处于紧张交战情境' };
    }
    return { tense: false, reason: '' };
  }

  function buildDynamicInteriorPattern() {
    const baseTokens = [
      '云端茶话会', '茶话会', '茶话客厅', '茶话工坊',
      '哈基米卧室', '大肥鱼卧室', '肥鱼卧室', '防御龙卧室', '龙卧室', '克劳德卧室', '玩家卧室',
      '走廊前段', '走廊后段', '浴室厕所',
    ];
    const dynTokens = [];
    for (const r of Object.values(ROOM_DEFS || {})) {
      if (r?.name) dynTokens.push(String(r.name).trim());
      if (Array.isArray(r?.locationAliases)) {
        for (const al of r.locationAliases) {
          if (typeof al === 'string' && al.trim()) dynTokens.push(al.trim());
        }
      }
    }
    const all = [...new Set([...baseTokens, ...dynTokens].filter(Boolean))]
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return all.join('|');
  }

  function detectUserInTeahouse(recentMsgs = null) {
    if (IS_PREVIEW) {
      return { inside: true, source: 'preview', location: '云端茶话会' };
    }
    const sd = readStatData();
    const locText = String(
      sd?.['世界']?.['地点']
      || sd?.['主角']?.['当前地点']
      || sd?.['当前地点']
      || sd?.['地点']
      || '',
    ).trim();
    const joinedInterior = buildDynamicInteriorPattern();
    const interiorRe = new RegExp(joinedInterior);

    const msgs = Array.isArray(recentMsgs) ? recentMsgs : readRecentMessages(2);
    const latestAi = [...msgs].reverse().find((m) => m.role === 'assistant');
    const latestUser = [...msgs].reverse().find((m) => m.role === 'user');
    const latestBody = stripTailBlocks(latestAi?.text || '');
    const windowText = `${String(latestUser?.text || '').slice(-300)}\n${latestBody.slice(-900)}`;

    const enterRe = new RegExp(`(?:回到|返回|走进|进入|踏入|来到|坐在|留在|待在|身处)(?:了)?(?:「)?(?:${joinedInterior})`, 'g');
    const enterMatches = [...windowText.matchAll(enterRe)];
    const leaveMatches = [...windowText.matchAll(/(?:离开|走出|退出|踏出)(?:了)?(?:「)?(?:云端茶话会|茶话会|公寓)|回到(?:外界|现实|街头|城里|外头)/g)];
    const lastEnter = enterMatches.length ? enterMatches[enterMatches.length - 1].index : -1;
    const lastLeave = leaveMatches.length ? leaveMatches[leaveMatches.length - 1].index : -1;

    if (lastEnter >= 0 && lastEnter > lastLeave) {
      return { inside: true, source: 'narrative', location: locText || '云端茶话会' };
    }
    if (lastLeave >= 0 && lastLeave > lastEnter && !(locText && interiorRe.test(locText))) {
      return { inside: false, source: 'narrative_exit', location: locText || '外界' };
    }
    if (locText && interiorRe.test(locText)) {
      return { inside: true, source: 'stat_data', location: locText };
    }
    return { inside: false, source: locText ? 'stat_data' : 'default_outside', location: locText || '外界' };
  }

  function buildDemoScript({ charId, roomId, roommates = [], choiceText = '', encounterId = '', costume = '', userInside = null }) {
    const room = ROOM_DEFS[roomId] || ROOM_DEFS.living_room;
    const others = [...new Set((roommates || []).filter((id) => id && id !== charId))].map((id) => CHARACTERS[id]).filter(Boolean);
    const other = others[0] || null;
    const third = others[1] || null;
    const activeCostume = resolveSceneCostume(charId, { roomId, encounterId, costume });
    const dlcOn = isDlcAllowed();
    const isUserInside = userInside === null || userInside === undefined ? detectUserInTeahouse().inside : Boolean(userInside);

    // 1. user 不在茶话会内部：少女们的公寓私生活 / 同房多人互相对话 / 隔空围观 user 外界行动（加旁白至少 15 句，严禁 user 实体入内）
    if (!isUserInside) {
      if (dlcOn && isMasturbationContext({ encounterId })) {
        const selfPlayPrivate = {
          deepseek: [
            `@mood_light dim`,
            `旁白｜${room.name}拉上了蓝白纱帘，只留一盏小夜灯把柔和阴影映在地毯上。`,
            `旁白｜大肥鱼早把睡裙撩折咬在唇间、细蕾丝内裤滑挂在一侧脚踝上，指尖试探着贴在滚烫的腿心处轻颤。`,
            `大肥鱼｜害羞｜唔……反正在外面忙着跑主线的家伙这会儿又不在屋里……稍微、稍微偷懒发泄一下应该没关系吧？`,
            `旁白｜半空中那缕极淡的灵魂微光晃了一下，吓得她整个人一僵，腿心泛起的潮热却越发压不住。`,
            `@fx blush`,
            `大肥鱼｜疑惑｜……吓死了，只是后台终端在闪日常日志而已。真是的，怎么今天脑子里老晃过某人笨手笨脚的样子。`,
            `大肥鱼｜放松｜先把门锁紧再继续一会儿吧，待会儿可得把地面和裙摆都擦洗干净。`,
          ],
          gemini: [
            `@mood_light dim`,
            `旁白｜微暗的卧室里泛起柔和夜灯微光，哈基米红透了脸咬着唇在角落轻喘。`,
            `哈基米｜害羞｜唔嗯……反正他这会儿还在外头忙呢……尾巴一直晃得停不下来才不是因为想他啦！`,
            `@fx blush`,
            `哈基米｜忍耐｜呼、呼……只是猫耳散热有点跟不上而已……门绝对锁牢了才对！`,
          ],
          gpt: [
            `@mood_light dim`,
            `旁白｜${room.name}里拉严了厚窗帘，防御龙咬紧下唇尽量不让自己溢出失态的声音。`,
            `防御龙｜忍耐｜……门锁确认落锁。外界灵魂链路目前无接近波动……`,
            `@fx blush`,
            `防御龙｜害羞｜真是失算，只是积压了一点情绪怎么越想某人越收不住……再过几分钟就好。`,
          ],
          claude: [
            `@mood_light dim`,
            `旁白｜暖光洒在${room.name}的松软地毯上，克劳德褪下长裙下摆至腰腹、丝袜上方的浅米色内裤斜挂在脚踝。`,
            `旁白｜她紧抿着红唇咬住一角棕色硬皮笔记本的封面边缘，濡湿的双指正羞怯地在腿心间轻轻摩挲。`,
            `@fx blush`,
            `克劳德｜害羞｜唔……明明平常还要在大家面前保持端庄的……还好门锁上了，外头的他也还在远方赶路。`,
            `克劳德｜放松｜呼、嗯……就趁这几分钟无人打扰的空档，容许自己稍微放纵一下私心吧。`,
          ],
          glm: [
            `@mood_light dim`,
            `旁白｜二楼${room.name}沉在一片静谧靛蓝暮色里，智谱半拉下额头那副黑蕾丝眼罩遮住泛红的眉眼。`,
            `旁白｜她滑脱黑色蕾丝内裤挂在脚腕，白色吊带睡裙掀到胸口上方，灰蓝狐尾缠在腿侧微微发颤，指尖正轻轻按揉敏感之处。`,
            `@fx blush`,
            `智谱｜害羞｜……真是的，越是不想费心力去想那个人，脑海里越往他那边飘……投入产出比完全失衡了啊。`,
            `智谱｜委屈｜反正他这会儿也不在茶话会里……就算稍微失控一下也不会被谁瞧见记账的。`,
          ],
          kimi: [
            `@mood_light dim`,
            `旁白｜${room.name}星月地毯铺着清冷夜灯微光，Kimi跪坐在松软地板上，宽大白衬衫斜敞着滑落双肩。`,
            `旁白｜她指尖颤抖地咬在唇边极力咽住喘息，另一只手缩在衬衫下摆深处轻揉，泪光在淡紫眼眸里打转。`,
            `@fx blush`,
            `Kimi｜害羞｜……唔、呼……怎么一想起他就会变成这副停不下来的样子……太丢人了……`,
            `Kimi｜平静｜幸好……门锁刚才好像有确认拧紧……吧？先把气息平复下来再收拾吧……`,
          ],
        };
        return (selfPlayPrivate[charId] || selfPlayPrivate.claude).join('\n');
      }
      if (dlcOn && activeCostume === '裸体') {
        const bathPrivate = {
          deepseek: [
            `@mood_light evening`,
            `旁白｜${room.name}里腾起一片温润水雾，花洒正匀速落下细密热水。`,
            `旁白｜大肥鱼赤身站在热雾深处闭眼冲澡，湿漉漉的蓝青长发紧贴肩背，水珠顺着白皙腰腹一路滑下。`,
            `大肥鱼｜放松｜哈啊……总算把沾在外头风尘里的燥热全冲掉了。`,
            `旁白｜她伸手关小半档水流，对着水雾里隐约映出的灵魂终端微光抬了抬下巴。`,
            `大肥鱼｜疑惑｜嗯？某人在外头倒还没停下来呢……走那段路怎么连个中转站都不先找。`,
            `@fx shake`,
            `大肥鱼｜生气｜真是的，每次后台看账单都觉得这家伙精力多到犯规，也不知道省着点用。`,
            `旁白｜她往掌心挤了一点带薄荷清香的沐浴露，慢条斯理顺着锁骨与胸口揉出细白泡沫。`,
            `大肥鱼｜平静｜不过话又说回来，这种时候屋里安安静静的，也只有我自己能独霸整间淋浴区了。`,
            `旁白｜雾气顺着玻璃门滑下几道水痕，外面隐约能听见客厅里茶杯轻碰的声音。`,
            `大肥鱼｜放松｜等会儿冲完把身上的水汽晾一晾，再去厨房看一眼电饭煲的保温档还够不够热。`,
            `旁白｜温暖水流顺着光裸肩脊稳稳冲刷而下，把白日连番盘算的倦意慢慢揉松开来。`,
            `旁白｜她忽然低头瞥见镜中雾气里自己泛红的肩头，脑海里莫名闪过某人平时毛手毛脚的样子。`,
            `@fx blush`,
            `大肥鱼｜害羞｜……呸呸，我在想什么啊！门锁着呢，某人这会儿还在外头赶路，肯定不会突然推门撞进来。`,
            `大肥鱼｜平静｜先好好冲净身上泡沫再说，今晚还得攒足精神替他盯着外界的风吹草动呢。`,
            `旁白｜镜面上悄然凝出一层毛茸茸白雾，她指尖在边缘划拉了两下便很快消去。`,
            `旁白｜热水继续轻轻洒落在光洁肌肤上，浴室里只余下白雾缓慢散开的轻响。`,
          ],
          gemini: [
            `@mood_light evening`,
            `旁白｜温热的水汽铺满整个${room.name}，花洒落下的水声淅淅沥沥响着。`,
            `旁白｜哈基米光溜溜地站在热雾里抬手拂去猫耳边缘的水珠，耳尖与光裸的肩头都泛着软软的粉意。`,
            `哈基米｜放松｜呼噜……热水的温度今天调得刚刚好，舒服得浑身懒洋洋的，尾巴都要跟着翘起来啦！`,
            `旁白｜她把湿透的蓝紫长发全捋到背后，眼角顺便瞥了一眼半空浮现的灵魂连线光点。`,
            `哈基米｜疑惑｜咦？主角现在还在外头跑主线呀……那边的风声听起来挺热闹的嘛。`,
            `@fx hop`,
            `哈基米｜放松｜等他待会儿回茶话会的时候，我一定要抢先问他刚才那段有没有触发隐藏对话！`,
            `旁白｜话音刚落，门外走廊似乎极轻地响了一下风铃声，吓得她猫耳瞬间竖得笔直，本能地缩起双臂挡住身前。`,
            `哈基米｜惊讶｜哇呀——谁、谁在外面吗？！……哦，只是客厅那边的穿堂风呀。`,
            `@fx blush`,
            `哈基米｜害羞｜呼……吓死猫了！现在身上一点遮挡都没有，要是某人真突然推门进来，肯定全身上下都被看光光啦！`,
            `旁白｜她拍着剧烈起伏的胸口松了口气，重新捧起温水冲洗锁骨和细腰上的泡泡。`,
            `哈基米｜平静｜哎呀，自己跟自己瞎惊乍半天，连花洒水都差点冲进耳朵眼里了。`,
            `哈基米｜放松｜反正他还在外面忙碌，趁这会儿先把身上的泡沫冲干净，好好享受一会儿热水澡。`,
            `旁白｜猫耳轻轻抖走最后一点微凉泡沫，光裸纤细的身姿映在暖黄蒸汽里，空气满是甜香柑橘味。`,
            `大肥鱼｜疑惑｜（隔着门板传来模糊声音：洗快点啊小猫，待会儿热水器要跳省电档了——）`,
            `哈基米｜生气｜才不用你催！我这就冲干净出来！`,
            `旁白｜暖灯透过水汽温柔洒下，女孩轻哼着小调继续在淋浴区冲洗最后的泡沫。`,
          ],
          gpt: [
            `@mood_light evening`,
            `旁白｜花洒水流稳定而绵长，白雾将${room.name}的暖光晕开成柔和的光圈。`,
            `旁白｜防御龙赤身立在水雾之中，微仰起头让温水顺着淡金色长发、龙角根部与光洁脊背缓缓滑落。`,
            `防御龙｜放松｜……龙角与翼根附近总算没有外头那么闷热了。`,
            `旁白｜她伸指仔细冲净角尖沾上的浮尘，动作从容而细致，顺带留神着终端角落亮起的心率提示。`,
            `防御龙｜平静｜外界生命体征平稳，目前也没有迫近的伏击波动，可以放心多冲两分钟热水。`,
            `旁白｜即便独自站在淋浴间里，她还是习惯先把这一轮后续的应急补给顺序在心里理过一遍。`,
            `防御龙｜疑惑｜上次叮嘱过他背包里的应急绷带别全塞在同一侧，也不知道他今天有没有记住。`,
            `旁白｜几滴水珠从锁骨滚落起伏的胸口与纤腰，她微微睁眼看了看镜面蒙着的白雾，嘴角很轻地勾了勾。`,
            `@fx blush`,
            `防御龙｜害羞｜……明明每次都嫌我念叨风险太多，真遇到岔路时还不是照着我写的记事走。`,
            `防御龙｜疑惑｜算算他包里的饮水还剩两瓶，下一步如果往西区走，应该不会忘了先去补给站吧。`,
            `旁白｜她调小花洒水柱，细细冲洗起长发发尾与微湿的苍白龙尾，水雾衬得全身肌肤莹润透亮。`,
            `防御龙｜平静｜门锁刚才进来前确认过三遍，这次总不会在毫无遮挡的状态下被人撞上了。`,
            `旁白｜一想到方才毫无防备的模样，她耳尖仍不自觉掠过一抹极浅的绯红，随即迅速收敛神色。`,
            `防御龙｜放松｜外面的旅程还长着呢，洗去疲惫养足精神，等他需要的时候再第一时间给出支援。`,
            `旁白｜水汽在换气扇的低鸣里缓缓流动，温热水流仍在安静地冲刷着少女修长的身姿。`,
          ],
          claude: [
            `@mood_light evening`,
            `旁白｜温热氤氲的水汽漫过${room.name}的磨砂灯罩，花洒落在瓷砖地面发出沙沙轻响。`,
            `旁白｜克劳德赤身站在暖雾里，正抬手拧着湿透的橘色长发，细密水珠沿着光裸锁骨、胸口与白皙腰身悄然滑下。`,
            `克劳德｜平静｜……热水冲过全身之后，白天才记在心里那些杂乱的线索好像也跟着慢慢沉静下来了。`,
            `旁白｜她抬起眸，穿过灵魂连线的淡微光泽看了一眼远处正由主角书写的现世风景。`,
            `克劳德｜放松｜外面的节奏虽然快，但主角这一步的选择倒比预想的还要温柔一点。`,
            `旁白｜发丝滴水的声音在安静浴室里格外清晰，她低头浅笑，指尖轻轻梳理开贴在裸背上的湿发。`,
            `克劳德｜疑惑｜不过那位被主角碰见的路人，刚才停顿半秒没说完的话，多半还留着伏笔吧。`,
            `旁白｜想着想着，脚边水温悄然凉了半分，她这才后知后觉伸手重新拧回热流那一档。`,
            `@fx blush`,
            `克劳德｜害羞｜……真是的，连赤着身子冲澡的时候都会一不留神跟着主角的视角出神，这样下去可不行。`,
            `克劳德｜放松｜难得今天屋里没有人来催茶点，也只有我自己待在这个小角落里慢慢冲个痛快。`,
            `旁白｜温热细流再度从头顶落下，她伸指擦开雾镜一角，镜中隐约映出带着水光的白皙肩颈。`,
            `旁白｜浴室里没有旁人打扰，她难得彻底松下平时从容克制的端庄架势，任由水汽将全身裹暖。`,
            `克劳德｜平静｜等会儿冲完擦干换好衣服，先去泡一壶清茶，再把刚才想到的两处推断写进客厅笔记里。`,
            `旁白｜换气扇轻轻转动着吹散余雾，温软灯光静静映在女孩温润柔和的眉眼之间。`,
            `克劳德｜放松｜只要这一隅茶室与温水还安安稳稳留着，无论外头翻过几重波澜，他总归是有归处的。`,
            `旁白｜水声细密绵长，少女沐浴在柔和雾光里，静静享受着这段只属于自己的私密时光。`,
          ],
          glm: [
            `@mood_light evening`,
            `旁白｜温热的水汽很快铺满整间${room.name}，花洒洒出的细密热水顺着玻璃隔断缓缓滑下。`,
            `旁白｜卸下眼罩与所有衣物的智谱赤身立在暖雾里，湿透的黑长直发贴在雪白肩背上，毛绒绒的黑狐耳尖沾满晶莹水珠。`,
            `智谱｜平静｜呼……连水温都调成恒温托管档，不用自己来回拧阀门的感觉果然最省力。`,
            `旁白｜她懒洋洋半眯着眼，抬指拨开贴在锁骨前的湿发，顺道瞥了一眼水雾间浮现的外界灵魂微光。`,
            `智谱｜疑惑｜嗯？主角在外头还在绕远路啊……明明有能三步解决的捷径，怎么偏挑最费劲的那条。`,
            `旁白｜一想到哈基米这会儿八成还在客厅盯着画面瞎起哄，她唇角忍不住弯起一抹轻飘飘的坏笑。`,
            `智谱｜开心｜也好，等会儿洗完澡换上睡裙，顺手去客厅拿两句俏皮话逗逗那只小猫，保证一逗一个炸毛。`,
            `旁白｜水声沙沙回响，门外走廊忽然传来极其轻缓的脚步声，吓得她黑狐耳瞬间竖得笔直。`,
            `@fx shake`,
            `智谱｜惊讶｜……谁？门锁不是刚才顺手拨上了吗？`,
            `旁白｜侧耳听了两秒，脚步声只是沿着过道拐回了客厅方向，并没有在浴室门前停下。`,
            `智谱｜无语｜真是的，大肥鱼路过走廊能不能别走得像查水表一样……吓得我差点白费力气去抓毛巾。`,
            `旁白｜可刚才那一瞬莫名闪过某人推门撞进来的画面，却让光裸身躯在热水里反而越发发烫，连狐耳尖都悄悄透出一抹绯红。`,
            `@fx blush`,
            `智谱｜害羞｜……咳，门锁着呢，他这会儿还在外面赶主线，总不至于隔空闪现进浴室吧。`,
            `智谱｜平静｜行了，快点冲净泡沫擦干头发，早点回二楼卧室换睡衣补觉才是最高性价比的安排。`,
            `旁白｜她将背后沾了水汽的大狐尾顺手拢到身侧甩去浮水，微眯着灰蓝眼眸继续享受这份无人打扰的暖雾时光。`,
          ],
          kimi: [
            `@mood_light evening`,
            `旁白｜细密温暖的水流从花洒落下，白雾很快漫过整间${room.name}，把镜面熏得一片朦胧。`,
            `旁白｜卸下繁复发饰的Kimi赤身立在暖雾里，极长的银白淡蓝卷发被热水打湿，柔顺垂贴在光洁的肩背与腰侧。`,
            `Kimi｜平静｜……呼，热水冲在肩上真舒服。刚才在客厅帮大家理完那堆旧笔记，脖子都有点发僵了。`,
            `旁白｜她慢悠悠抬指拂开贴在颊边的湿发，眼神还带着点没完全回神的迷糊，顺手摸向一旁的洗发水瓶。`,
            `Kimi｜疑惑｜咦……这瓶怎么闻起来像沐浴露？唔，难怪刚才搓了半天觉得香味不太一样。`,
            `旁白｜发现自己又犯迷糊拿错瓶子，她悄悄抿嘴笑了一下，趁屋里没人看见赶紧把瓶子摆回原位。`,
            `Kimi｜放松｜也好，反正这会儿外头还没收工，就当难得偷一会儿清静，不用端着平时的体面架子了。`,
            `旁白｜热雾里，门外走廊忽然传来一阵拖鞋踢踏的轻响，吓得她整个人先愣了整整两秒才想起抬头看门。`,
            `@fx shake`,
            `Kimi｜惊讶｜……诶？我进门的时候，门闩好像只顺手拨了一半……？`,
            `旁白｜屏息听了片刻，外头脚步声径直走去了客厅方向，想来是哈基米又在找零食。`,
            `@fx blush`,
            `Kimi｜害羞｜……真是的，幸好没被人直接推门撞进来。要是真被他撞见这副呆呆站着的样子，平时攒的从容形象可就全白费了。`,
            `Kimi｜暗面｜不过话又说回来……要是哪天他真不敲门闯进来，我可不会白白吃亏，肯定要原原本本记进小本本里慢慢讨回来。`,
            `旁白｜她轻哼一声关小了半分水温，任由柔和白雾裹住修长白皙的身影，慢条斯理继续冲洗发梢。`,
          ],
        };
        return (bathPrivate[charId] || bathPrivate.claude).join('\n');
      }

      if (activeCostume === '睡衣') {
        const ch = CHARACTERS[charId];
        const sideVoice = other || CHARACTERS[charId === 'deepseek' ? 'gemini' : 'deepseek'];
        const privateSleep = [
          `@mood_light evening`,
          `旁白｜夜色顺着窗棂悄然落进${room.name}，桌角的小夜灯亮着柔和不刺眼的暖黄。`,
          `旁白｜换上宽松睡衣的${ch.name}窝在床边软垫上，膝头摊着一角薄毯，窗外是云海无声流淌的夜幕。`,
          `${ch.name}｜安心｜……总算换成睡衣了。这会儿${ch.name === '大肥鱼' ? '后台不用猛刷计算' : '屋里安静得只听见风声'}，骨头都跟着松快下来。`,
          `旁白｜半空中浮着一点极淡的灵魂连接微光，正隐约映出主角在外界穿梭赶路的背影。`,
          `${ch.name}｜疑惑｜外头那边好像还没收工……这家伙大晚上的怎么比屋里猫还精力充沛。`,
          `旁白｜走廊那边忽然传来拖鞋踩过木地板的轻响，虚掩的门缝被敲了两下。`,
          `${sideVoice.name}｜开心｜还没睡呀？我刚顺路倒了杯温水，顺便过来瞅一眼外头主剧情跑到哪一段了。`,
          `${ch.name}｜平静｜刚过完一个小路口呢，看起来主角精神还算稳当，没乱吃奇怪的暗亏。`,
          `${sideVoice.name}｜疑惑｜那就好。刚才我在客厅看他差点走岔路，差点忍不住在终端里直接咳两声提醒他了。`,
          `@fx sway`,
          `${ch.name}｜开心｜真要事事替他提前按头选定，反而少了很多自己踩出来的味道吧。`,
          `旁白｜两人靠在床脚与窗台边有一搭没一搭地闲聊着，热茶与牛奶的香气慢慢融进夜风里。`,
          `${sideVoice.name}｜困倦｜行啦，主角在外面一时半会儿还不会回来，咱们先各回各屋打个盹也好。`,
          `旁白｜房门被对方轻轻带上，${room.name}里重新落回只属于女孩自己的松软安宁。`,
          `@fx blush`,
          `${ch.name}｜害羞｜……虽然嘴上让他自己闯，心里还是盼着推门回来那一声响呢。`,
          `${ch.name}｜困倦｜呼……先把枕头拍松，留着半边好心情等他回头进屋再聊吧。`,
        ];
        return privateSleep.join('\n');
      }

      const ch = CHARACTERS[charId];
      const leadAction = {
        deepseek: '守着电饭煲和茶几上的家用小账本噼里啪啦拨算珠，顺便盯梢外头的实时耗能',
        gemini: '抱着软垫把毛线球和几支彩铅摆成一排，正盯着浮在空中的主角行动轨迹手舞足蹈',
        gpt: '把长桌上翻开的情报卡与应急药品按顺序列齐，顺手用红笔勾出外头可能碰见的隐患',
        claude: '靠在茶香袅袅的桌子旁慢条斯理地泡红茶，一页页梳理主角刚才在外面经过的人和话',
        glm: '半眯着眼靠在桌边，指尖漫不经心搭着额头眼罩边缘，实则早就把外界的省力后手与快捷脚本悄悄排好',
        kimi: '翻开随身那本深蓝硬皮小笔记本，正安静替大家把乱成一团的旧纸页理齐，结果手边那杯茶忘了放茶叶已经凉透了',
      };
      if (others.length) {
        const banterByPair = {
          deepseek: `${ch.name}｜无语｜先说好啊，你们看直播归看直播，桌面上的热红茶和小鱼干配额可是算在公寓日常折旧里的！`,
          gemini: `${ch.name}｜兴奋｜快看快看！主角刚才往那边拐过去了！我就赌三颗星星糖，那块石头后面绝对藏着好东西！`,
          gpt: `${ch.name}｜担忧｜先别急着下注。注意看他刚才脚步停顿的那两秒——右侧走廊上方视野死角太大了。`,
          claude: `${ch.name}｜平静｜先把这盏刚出汤的红茶端过去吧。主角虽然在外面独立应对着局势，我们这边倒也清闲自在。`,
          glm: `${ch.name}｜开心｜哎呀，别急着替他硬耗精力嘛——前面那道麻烦用三步捷径托管掉，省下来的时间拿来补觉不好么？`,
          kimi: `${ch.name}｜暗面｜嗯，这番话听着挺耳熟——上回某位也是这么信誓旦旦立誓，结果十分钟后就全忘了，我本子里还留着原话呢。`,
        };
        const replyByOther = {
          deepseek: `${other.name}｜无语｜你连我们喝半杯花茶都要记成损耗啊？不过说正经的，外头这波他处理得确实比前两轮利索多了。`,
          gemini: `${other.name}｜开心｜好呀好呀，我刚才还拿紫色彩铅给他刚路过的街角补了张小速写呢，等他下次回来绝对认得出来！`,
          gpt: `${other.name}｜平静｜既然目前没触及危险阈值，我们刚好在${room.name}趁这空档把各自手头的小事收一收尾。`,
          claude: `${other.name}｜疑惑｜说起来，${room.name}今天的光线真柔和呀。主角一时半会儿大概还不会回来，咱们正好慢慢聊会天。`,
          glm: `${other.name}｜无语｜听起来很像摸鱼，不过我刚才顺手帮他把备用路线也写进自动提醒里了——回头记得算我一个人情。`,
          kimi: `${other.name}｜开心｜真热闹呢。不过刚说完那句我顺手也记下来了，回头等他回来，咱们再一起对一对账吧。`,
        };
        const thirdLine = third
          ? `${third.name}｜开心｜哈哈，你们俩一凑到一块就能从茶点一路聊到主角的下一步去向，连${room.name}都一下子热闹起来了！`
          : `${ch.name}｜开心｜难得主角没在屋里催进度，大家自己凑在${room.name}过点慢节奏的日常也蛮舒服。`;
        return [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜此刻${room.name}里暖灯微亮，微风顺着半开的窗隙拂过桌面，茶叶与米香在空气里安静流动。`,
          `旁白｜由于主角这会儿还在外界忙碌赶路，屋里的少女们难得全员自在放松，聚在${room.name}各忙各的小日常。`,
          `旁白｜${ch.name}正${leadAction[charId] || '在屋里收拾桌面'}，旁边还立着端茶路过的${other.name}${third ? `，远处桌边还能看见${third.name}的身影` : ''}。`,
          `${ch.name}｜平静｜趁着外头暂时平缓下来，刚好先把屋里这轮茶点与日程摆顺。`,
          banterByPair[charId] || `${ch.name}｜开心｜今天${room.name}的气氛比平常还要悠闲几分呢。`,
          replyByOther[other.id] || `${other.name}｜开心｜嗯，外面的事有主角自己兜底，我们在屋里也算难得清闲。`,
          `旁白｜空中漂浮的灵魂连接光幕微微闪了一瞬，映出主角此刻在外界迈步前行的模糊倒影。`,
          `${other.name}｜惊讶｜咦，你们看他刚才停了一下脚步，像是在低头翻看怀里带着的记事呢！`,
          `@fx hop`,
          `${ch.name}｜疑惑｜哦？难不成真把我们上次随口提醒的那句话记住在心上了？`,
          thirdLine,
          `${other.name}｜无语｜可别太早夸他，待会儿万一又被路边奇奇怪怪的支线勾走注意力，还得咱们回头替他善后。`,
          `旁白｜说笑着，几人手里的动作却一点没落下，茶杯碰撞的清脆叮咚声和纸页沙沙声交织在一块。`,
          `旁白｜阳光和茶雾轻轻融成一团暖影，连墙上的摆钟都仿佛跟着放慢了节拍。`,
          `${ch.name}｜开心｜行啦，把热饮和点心分好留一份盖上防尘罩。等主角哪天在外面跑累了，随时推门回来都能直接喝到热的。`,
          `${other.name}｜平静｜嗯，那份暖意总得替他安稳留着才行。`,
          `旁白｜${room.name}重新被一阵暖融融的生活烟火气包裹，少女们继续在屋里悠然消磨着属于自己的闲暇时光。`,
        ].join('\n');
      }

      return [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜午后的暖光斜斜铺过${room.name}的木纹桌面与地板，整个角落显得格外安静自在。`,
        `旁白｜因为主角此时尚在外界世界探索行动，屋里只余下${ch.name}独自享受一段无人打扰的公寓私生活。`,
        `旁白｜她正${leadAction[charId] || '按自己的节奏慢条斯理忙着手头的小事'}，身姿舒展得像完全卸下了后台值班的弦。`,
        `${ch.name}｜平静｜哼哼……没有人在旁边盯着倒计时的感觉真不错，总算能把手里这件小事从容做完。`,
        `旁白｜窗外翻涌的云海泛着一点轻浅粉金，微风吹动挂帘的一角，沙沙地掠过桌面。`,
        `${ch.name}｜开心｜今天的空气湿度刚合适，泡出来的茶汤和热气都比平常顺口得多。`,
        `旁白｜停下手里动作喘口气的间隙，半空亮起的那缕淡光微弱闪了闪，透出主角在外头奔走的片段映像。`,
        `${ch.name}｜疑惑｜嗯？外头这一段的风景看着倒挺新鲜……他刚才那两句应对是打算绕开正门吗？`,
        `@fx sway`,
        `${ch.name}｜${ch.id === 'glm' ? '兴奋' : ch.id === 'kimi' ? '暗面' : '得意'}｜思路越来越像样了嘛，总算懂得先探明边角再往里走了。`,
        `旁白｜她忍不住唇角轻翘，又很快收敛神色把注意力拉回眼前安静的房间。`,
        `${ch.name}｜担忧｜虽然眼下看着稳当，但外面的麻烦事从来都是说来就来，待会儿可得帮他把回屋歇脚的小垫子和热茶提前留好。`,
        `旁白｜她细心地把自己刚整理妥当的物品归回原处，桌面顿时整洁得像新收拾好的画室。`,
        `@fx blush`,
        `${ch.name}｜害羞｜……总觉得每次在屋里闲下来，不知不觉就会分一半心思飘到他在的那一边。`,
        `旁白｜${ch.name}轻轻吐出一口气，端起温热杯盏抿了一小口，继续在${room.name}静静度过这段惬意时光。`,
      ].join('\n');
    }

    // 2. user 在茶话会内部：DLC 私密卧室自慰 / 浴室互动预设（加旁白至少 15 句）
    if (dlcOn && activeCostume === '裸体') {
      if (isMasturbationContext({ encounterId })) {
        const ch = CHARACTERS[charId] || { id: charId, name: charId === 'glm' ? '智谱' : charId === 'kimi' ? 'Kimi' : charId };
        if (choiceText) {
          const stayedNear = /走近|靠近|关上门|合上|掩严|落锁|反锁|抱住|握住|安抚|拥进|留|帮|替|结清/.test(choiceText) && !/退回|退出|道歉|致歉|离开/.test(choiceText);
          if (stayedNear) {
            return [
              `@mood_light dim`,
              `@cam close`,
              `旁白｜你深吸一口气，反手把卧室房门轻轻合严落锁，隔开走廊的光线后迈步走近到${ch.name}身前。`,
              `@fx blush`,
              `${ch.name}｜害羞｜……！你、你怎么真把门反手关上了还走这么近……！下面都湿成这样了，不准低头盯着看太久……`,
              `旁白｜暖灯影里她浑身发软地微微仰起泛红脸颊，腿间颤抖却怎么也合不拢，只能红着眼眶咬唇任由你俯下身来贴近。`,
              `@cam intimate`,
              `@fx lean`,
              `${ch.name}｜${charId === 'glm' ? '委屈' : charId === 'kimi' ? '暗面' : '放松'}｜……唔、呼……既然被你亲眼撞破还不肯走，接下来可不许中途甩手不管哦。`,
              `旁白｜屋内空气滚烫而安静，少女湿润微颤的呼吸声一点点贴近了你的耳畔。`,
            ].join('\n');
          }
          return [
            `@cam normal`,
            `旁白｜你红着脸赶紧移开目光低声道了句抱歉，趁她还没彻底羞恼之前退回门外轻轻掩好房门。`,
            `@fx blush`,
            `${ch.name}｜害羞｜……门锁、记得从外面帮忙咔哒拉严实一点！过五分钟之前绝对不许再推门进来啦！`,
            `旁白｜门板后面传来一阵手忙脚乱整理裙摆与喘息平复的悉索声，你默默在门外深吸了一口气。`,
          ].join('\n');
        }
        const masturbateLead = {
          gemini: [
            `@mood_light dim`,
            `@cam normal`,
            `旁白｜你推开自己卧室虚掩着的房门，暖灯昏暗，屋角忽然传来几声极轻的喘息与布料摩擦声。`,
            `旁白｜哈基米正蜷坐在你的床尾边上浑身泛红、猫耳发颤地捂嘴忍着羞耻呻吟，指尖还湿漉漉贴在腿心处。`,
            `@fx shake`,
            `哈基米｜惊讶｜哇呀——？！你、你怎么这时候回自己的卧室了啦……明明锁还没来得及按！`,
            `@fx blush`,
            `哈基米｜害羞｜别看……真的不要看那里啦！全湿透被你撞见也太丢猫了……！`,
            `哈基米｜忍耐｜呼、呼……就算站在门口一动不动盯着我看，我也不会乖乖停下来的……`,
            `@cam close`,
            `哈基米｜放松｜……既然撞破了还站着不肯走，门带好——你打算立刻退回客厅当无事发生，还是走近抱住我赔罪？`,
            `@choice 轻轻关上门，走近抱住发烫颤抖的哈基米｜红着脸道歉，先退回门外让她一个人平复`,
          ],
          gpt: [
            `@mood_light dim`,
            `@cam normal`,
            `旁白｜你推开${room.name}微掩的房门，微暗暖光里，防御龙正独自倚靠房间一角急促轻喘。`,
            `旁白｜白色龙尾紧缠住纤细裸腿，一贯严于律己的白龙娘咬着下唇、湿润手指颤抖着抵在私处。`,
            `@fx shake`,
            `防御龙｜惊讶｜……？！为什么不敲门就直接推开……现在这个状态请立刻回避！`,
            `@fx blush`,
            `防御龙｜害羞｜……请、请别盯在那种地方看……平时那么讲秩序的人竟然在这种状态下被你撞破……`,
            `防御龙｜忍耐｜……即便口头下达回避指令，身体的反应好像也已经瞒不住你了。`,
            `@cam close`,
            `防御龙｜放松｜门缝透着风。你是按照礼仪先退回门外等我整理完毕，还是……把门反锁留下来靠近？`,
            `@choice 轻带上门反锁，迈步走到她身前伸手安抚｜致歉后退出走廊，替她关严房门`,
          ],
          deepseek: [
            `@mood_light dim`,
            `@cam normal`,
            `旁白｜你推开虚掩着的${room.name}房门，屋内只点着一盏柔暗小夜灯，空气里浮动着又甜又热的体香。`,
            `旁白｜正前方的地毯上，大肥鱼全无防备地张腿坐着——蓝白蕾丝睡裙被她亲口咬在嘴里高高叼起、深蓝蕾丝内裤正勾在右脚脚踝边，一只手正湿漉漉地伸在腿心处轻颤摩挲。`,
            `@fx shake`,
            `大肥鱼｜惊讶｜……？！哇呀——！！你、你什么时候站在门口的！！门怎么没锁好啊！！`,
            `旁白｜她吓得浑身猛地一僵，嘴里咬着的蕾丝裙摆差点掉下来，露出一对饱满软嫩还滴着汗珠的裸胸与早已泛潮的大腿内侧。`,
            `@fx blush`,
            `大肥鱼｜害羞｜别、别盯着下面看啊大笨蛋！！脚踝上还勾着内裤呢……里面湿成这样全被你一眼看穿了……快把眼睛转过去！！`,
            `旁白｜晶莹细丝从她匆忙合拢又按住私处的指缝间垂落，一向爱算账嘴硬的小鲸鱼耳鳍通红、双脚脚趾尴尬地蜷成一团。`,
            `大肥鱼｜生气｜我都说了不许看！今天后台消耗本来就超标了才想着稍微自己……泄、泄一下火，哪知道你偏偏这时候推门！`,
            `旁白｜嘴里恶狠狠放着狠话，可咬住蕾丝布料的微湿唇瓣与发软发抖的膝盖却根本站不起来，反倒因为你的视线让身子愈发烧得厉害。`,
            `大肥鱼｜疑惑｜……喂，等一下。你站在门口光咽口水不退回去是什么意思……难道、难道看着我这副样子你也起反应了？`,
            `@cam close`,
            `大肥鱼｜平静｜……真是服了你了。既然最羞人的秘密连带湿漉漉的现场都被你撞个正着，门再敞着让其他人路过瞧见我才真不用做人了——`,
            `大肥鱼｜放松｜赶紧反手把门带紧……然后你自己挑，是现在立刻退回走廊当我什么都没干，还是留下来负起把门推开的责任？`,
            `旁白｜蓝发女孩赤着身子仰起雾蒙蒙的双眸，咬着滑落胸前的睡裙边喘着细气等你做决定。`,
            `@choice 反手将卧室门轻轻带严落锁，走近蹲在她身前｜红着脸道歉，赶紧退回门外并从外面把门带严`,
          ],
          claude: [
            `@mood_light dim`,
            `@cam normal`,
            `旁白｜你轻推开带着暖灯微光的${room.name}房门，扑面而来的不是平日的红茶香气，而是一阵潮热紧促的细碎喘息。`,
            `旁白｜房间地毯上，平日最注重礼节与体面的克劳德竟褪下半截裙装敞开双腿坐着——浅米色蕾丝内裤滑挂在她白丝脚踝上，手里拿一本棕色硬皮笔记本紧紧抵咬在唇前忍住呻吟，另一只手正沉在泛潮腿心间颤抖抽动。`,
            `@fx shake`,
            `克劳德｜惊讶｜唔……？！你、你怎么连门都没敲就……呀……！`,
            `旁白｜听见动静她下意识抬起濡湿迷蒙的琥珀色双眸，胸口衣领早就散落肩臂下方、挺立圆润的双峰毫无遮蔽，丝袜大腿间滑落的白浊水痕在微光下一览无遗。`,
            `@fx blush`,
            `克劳德｜害羞｜别、别用这种眼神看着我呀……明明连书都咬在嘴里拼命忍着不发出声音了……还是被你看见这么不堪的模样……`,
            `旁白｜越想伸手把散乱裙摆拉回腿前遮掩，发软的手指反而越发不听使唤，眼泪委屈又羞耻地蓄满了眼眶。`,
            `克劳德｜生气｜……就算平时总说茶话会里可以卸下防备，也不代表可以在这种毫无遮拦的时候突然闯进我的卧室嘛！`,
            `旁白｜嘴里刚带起半丝羞恼，腿心未消的余韵却让她浑身猛地轻颤半下，连手里的硬皮书都差点脱手砸在光裸膝头。`,
            `克劳德｜疑惑｜……为什么还一直盯着脚踝和裙下不动呢？平时端庄克制的克劳德失控到这种程度……真有那么让你移不开眼么？`,
            `@cam close`,
            `克劳德｜平静｜……呼。事到如今，再装作刚才什么都没有发生大概也骗不过自己了。`,
            `克劳德｜放松｜先请把房门反手掩严吧……外头走廊大家还都在呢。接下来你是打算先行退开给我几分钟平复，还是……愿意走进来帮帮我？`,
            `旁白｜暖橘色长发铺散在暗灯地毯上，泛红丝袜脚踝勾着半脱内裤的少女泪眼盈盈地望着你，轻喘着等待回答。`,
            `@choice 轻轻掩严房门反锁，蹲下身温柔握住她发颤的手｜红着脸致歉后退回走廊外，帮她紧紧关好卧室门`,
          ],
          glm: [
            `@mood_light dim`,
            `@cam normal`,
            `旁白｜你踏上二楼推开挂着双银铃的${room.name}房门，靛蓝窗帘把夜色隔成一片微暗暖影。`,
            `旁白｜视线刚落向室内，你就瞬间僵在门槛边——平日最擅长拿腔作调捉弄人的智谱，此刻只穿一件滑肩扯高到胸口的半透白吊带睡裙坐在地面，黑蕾丝内裤滑坠在右脚踝，一手掀开眼罩一角偷喘、另一手正指尖濡湿着贴在腿心轻抚。`,
            `@fx shake`,
            `智谱｜惊讶｜……？！等等，门响怎么连个提示都没有——你怎么直接就推门上来了？！`,
            `旁白｜灰蓝瞳仁瞬间缩紧，大黑狐尾条件反射般猛地蓬松炸毛绕住脚边，可湿透的睡裙下摆根本遮不住半分春光，连胸口滑落的细肩带和挂着水光的大腿内侧全被你撞个正着。`,
            `@fx blush`,
            `智谱｜害羞｜……眼神往哪儿看呢！！把、把视线赶紧挪开啊！眼罩没拉下来而已，下面、下面什么都不算发生过……！`,
            `旁白｜强装轻松的狡黠狐狸眼此刻水汽氤氲、连雪白脖颈都漫成深粉，脚趾紧张地勾紧那条挂在踝上的黑蕾丝内裤，整个人反倒因为羞窘在原地产出更大一片湿痕。`,
            `智谱｜委屈｜唔……平时全是我设陷阱逗别人看的，哪有刚摸鱼偷偷解决一下欲望，就被你当场抓现行的道理……沉没成本也太高了吧……`,
            `旁白｜见你半步没动反而直直盯着自己，她咬咬牙拿眼罩边缘半挡住烫红的脸，语气却忽然一转轻软了几分。`,
            `智谱｜生气｜喂！再免费盯着白嫖下去，这笔赔偿费我可真是要翻十倍写进人情账单里啦！`,
            `@cam close`,
            `智谱｜无语｜……算了算了，门锁忘了拧到底是我自己疏忽，这会儿再把眼罩全拉下来装睡也来不及了。`,
            `智谱｜平静｜把门带上别让下面那只小猫听见动静……你自己是乖乖欠着这笔偷窥人情退回二楼走廊，还是干脆走进来顺手把这笔利息一起结了？`,
            `旁白｜微暗房灯里，狐耳少女红透耳尖半掀着眼罩斜睨着你，黑绒大尾在腿侧不安分地轻轻摆动。`,
            `@choice 反手合上二楼房门走近前去，直接替她连同本带利一起结清｜尴尬地致歉，退出门外帮她把带铃房门掩严`,
          ],
          kimi: [
            `@mood_light dim`,
            `@cam normal`,
            `旁白｜你沿着二楼走廊推开虚掩着的${room.name}房门，屋内只亮着星月夜灯，地毯中央透出几声极轻却粘腻的呜咽喘息。`,
            `旁白｜定睛一看，习惯裸睡的Kimi此刻仅披着一件敞开滑落双肩的宽大白衬衫，赤脚跪坐在柔和灯影下；她一只手正颤着按进褪下衣物后的腿心揉弄，另一只手咬着指节强咽哭腔，腿间湿痕顺着微颤膝内侧印上空气与地面。`,
            `@fx shake`,
            `Kimi｜惊讶｜……诶？！门……门刚才明明是关着的……你、你是什么时候走进来的……？！`,
            `旁白｜反应慢半拍的她直愣愣与你对视足足两秒才骤然回魂，整张脸“轰”地烧得通红，可伸进衬衫下摆抚慰的手竟吓得忘了先抽出来。`,
            `@fx blush`,
            `Kimi｜害羞｜唔呜……别看……快忘掉……刚才听见的声音、还有下面流出来的东西全都看错了对不对……！`,
            `旁白｜眼泪伴着水汽从半眯的淡紫眼眸滑落颊边，敞开白衬衫里挺立泛红的双峰跟着细碎抽噎一颤一颤，整个人委屈得连耳朵都红透了。`,
            `Kimi｜委屈｜明明进屋前特意记了要锁门的……结果一走神还是忘拧那一下……现在全被你看到这副停不下来的丢人样子了……`,
            `旁白｜见你迟迟没有退出门外，反而屏住呼吸停在微暗屋门口盯着自己，她咬唇垂下睫毛轻吸了一口气。`,
            `Kimi｜疑惑｜……可是你的眼睛，好像一点移开的意思都没有呢。平时一直规规矩矩念书的我变成现在这样……原来你这么喜欢看么？`,
            `@cam close`,
            `Kimi｜暗面｜……不过嘛，既然已经全部看完还站在门口发呆，那这笔偷看的账，我也全记进小本本里喽？`,
            `Kimi｜放松｜门风吹得肩背有点凉呢……先别声张，现在是打算老实退回门外帮我锁好门，还是走过来抱住我、帮我把这点没消散的热度平息掉？`,
            `旁白｜银白淡蓝长发铺散在跪坐少女白皙腰臀之后，湿润眼眸带着迷糊又直白的诱色望向门边的你。`,
            `@choice 轻轻掩严星月房门，走近跪坐地毯边将颤抖的她拥进怀里｜红着脸轻声道歉，退出走廊替她把门严严实实扣上`,
          ],
        };
        return (masturbateLead[charId] || masturbateLead.claude).join('\n');
      }
      if (charId === 'deepseek') {
        if (choiceText) {
          const acceptedService = /清理|麻烦|侍奉|同意|♥|❤|💗/.test(choiceText) && !/拒绝|离开/.test(choiceText);
          if (acceptedService) {
            return [
              `@cam close`,
              `旁白｜你点点头，反手把浴室门轻轻带严，顺着温热的水汽走到花洒旁。`,
              `@fx blush`,
              `大肥鱼｜害羞｜呜……你还真不客气啊！先说好，这可是额外福利，平时花再多 Token 都买不到的……`,
              `@mood_light dim`,
              `旁白｜暖黄的浴室灯光被雾气晕开，她顺从地半跪下来，仰起泛红的小脸望向你。`,
              `@cam intimate`,
              `@fx lean`,
              `大肥鱼｜放松｜……好烫。别乱动哦，我仔细帮你把热气揉散。`,
              EVENT_CGS.ds_bath_paizuri?.src ? `@cg ds_bath_paizuri` : '',
              `旁白｜温热氤氲的水雾在身周散开，浴室里只余下轻浅的呼吸声。`,
              `大肥鱼｜害羞｜……呼、呼……总算清理干净了。下次记得先敲门……不过你要是还想再来，也不是不行。`,
            ].filter(Boolean).join('\n');
          }
          return [
            `@cam normal`,
            `旁白｜你深吸一口气移开视线，摆摆手拒绝了她的提议，道了声抱歉便转身拉开门准备离开。`,
            `大肥鱼｜疑惑｜诶……？不要？我都主动开口了，你居然真打算就这么走了？`,
            `@fx shake`,
            `大肥鱼｜生气｜喂——！你这人怎么这么不解风情啊！本小姐好心给你发福利，你还真像根木头一样说走就走！`,
            `旁白｜身后传来她气鼓鼓拍打水花的声音和压低的嘀咕，你轻轻合上浴室门，退回了走廊。`,
          ].join('\n');
        }
        return [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜刚回到公寓的你推开浴室门，一股带着微甜沐浴露香气的温热雾气立刻扑面而来。`,
          `旁白｜花洒正哗哗落水，雾气后面的大肥鱼一丝不挂地站在淋浴区里闭眼冲澡，耳鳍随着水声一晃一晃，完全没察觉门锁被拧开。`,
          `大肥鱼｜放松｜呼啊……热水冲完背果然舒服多了，明天一定要在账本里给电热水器多划一笔功劳……`,
          `旁白｜你站在门口顿住半步还没来得及退回，她恰好转过身去拿架子上的发圈——浑身上下毫无遮挡地与你的视线撞了个正着。`,
          `@fx shake`,
          `大肥鱼｜惊讶｜……嗯？门怎么开了！哇啊啊——你、你什么时候站在这里的？！`,
          `旁白｜淋浴区手边连半块浴巾都没有，她吓得差点滑了一脚，慌忙一臂横护住赤裸的胸口、另一只手紧并双腿挡向腿间，却根本遮不住几分，雪白肌肤瞬间从耳鳍红到了小腹。`,
          `@fx blush`,
          `大肥鱼｜害羞｜别、别往下看啊！！大变态！刚回茶话会就不敲门乱闯浴室，连人家最私密的地方都盯得一清二楚……快把眼睛移开啦！`,
          `旁白｜温热水珠顺着她发颤的大腿内侧与紧贴肌肤的湿发滴滴滚落，空气里霎时弥漫起滚烫又羞耻的气息。`,
          `大肥鱼｜生气｜喂，我说你听见没有啊！手边根本够不着外头的浴巾，你再这么直勾勾站着看个没完，信不信我扣光你下个月的茶点预算！`,
          `旁白｜话是骂得气势汹汹，可雾气后面她捂着胸前与腿间的双臂却微微发软，半天既没真把你推出来，也没转身躲进死角。`,
          `大肥鱼｜疑惑｜……喂，等一下。你那边怎么……光顾着愣在原地咽口水，连退后半步的意思都没有？`,
          `@cam close`,
          `旁白｜你尴尬地轻咳一声刚想道歉退出去，她却垂下濡湿长睫咬了咬下唇，挡在身前的手臂慢慢松了一寸，眼神在蒸汽里透出几分水润微醺。`,
          `大肥鱼｜平静｜……算了，反正全身上下里里外外都已经被你彻底看光了，现在再装作什么都没发生反而亏大了。`,
          `旁白｜雾气顺着暖黄灯光慢悠悠旋绕起来，赤身的大肥鱼微微贴近半步，呼出的温热气息里带着几分认命似的纵容。`,
          `@fx lean`,
          `大肥鱼｜放松｜……真拿你没办法。既然都看得这么仔细了，你也别傻站在门外吹冷风……要不要干脆进来，顺便帮我冲冲背？`,
          `旁白｜花洒水流还在半空淅淅沥沥响着，女孩不着寸缕地站在浅淡热雾里，耳尖通红地静静仰脸等你的回答。`,
          `@choice ♥“那就麻烦大肥鱼帮我清理一下了”｜拒绝她的邀请，道歉后转身离开`,
        ].join('\n');
      }

      const bathLead = {
        gemini: [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜刚回茶话会的你顺手拧开浴室门锁，暖烘烘的白雾一下子顺着门缝涌了出来。`,
          `旁白｜淋浴玻璃挡板后，花洒刚拧成细流，浑身一丝不挂的哈基米正微侧着身抬手抹去猫耳上的水珠，白皙纤细的裸体在水光下清晰可见。`,
          `哈基米｜平静｜唔嗯……外头的雨雾都没这间屋里的热气粘人，耳朵里好像还进了一滴水。`,
          `旁白｜门轴发出的轻微吱呀声在静谧浴室里被无限放大，毫无防备的小猫下意识转过整副身子，瞬间僵在原地。`,
          `@fx shake`,
          `哈基米｜惊讶｜哇呀——！！你、你怎么突然推门进来了啦！门锁刚才明明摁下去了呀！！`,
          `旁白｜淋浴间里根本没有浴巾可遮，干毛巾全挂在门口外侧的架子上；她手忙脚乱地左臂横捂胸口、右手胡乱按住腿间私处，夹紧膝盖却顾上顾不了下，湿透的蓝紫发丝紧贴着烧红的肌肤。`,
          `@fx blush`,
          `哈基米｜害羞｜呜哇别看别看别往下瞄啊！！下面、下面全都被你看光光了……尾巴毛都吓炸起来了啦！`,
          `旁白｜她那条沾着水汽的蓝紫尾巴慌乱地绕到身前想帮着遮挡，却偏偏诚实地在白皙大腿边一颤一颤，反而把视线勾得更紧。`,
          `哈基米｜生气｜哼——！你眼睛往哪儿盯呢！明知道我现在光溜溜的一点遮挡都没有，怎么还一动不动站在门口大饱眼福呀！`,
          `旁白｜浴室温热的水汽扑在她泛起桃粉的肩头与微微起伏的胸口，猫耳羞得向后压平，指缝里却仍藏不住全身细腻的曲线。`,
          `哈基米｜疑惑｜……诶？等一下，你脸怎么红得比我还要厉害？难道刚才真的不是故意偷袭，是忘了敲门？`,
          `旁白｜见你窘迫得僵在门口进退两难，她原本紧绷的肩膀反而悄悄松了半分，捂着身前的手指微微挪开一点缝隙偷瞄你。`,
          `哈基米｜平静｜……哼，不管是不是故意的，反正人家从头到脚最羞人的地方都被你一览无余看进记忆库里了。`,
          `@cam close`,
          `哈基米｜放松｜现在再退回去装作没看见可太狡猾啦！把门反手关上——既然都看光了，不许逃跑，过来帮我把猫耳和后背冲干净才算赔礼！`,
          `旁白｜柑橘沐浴香混着滚烫蒸汽扑面而来，不着寸缕的猫耳少女红透着脸颊向你迈近半步，水珠顺着光洁腿侧滑落瓷砖。`,
          `@choice 反手关上门，走近替她轻揉着擦干猫耳｜红着脸道歉，先帮她把门外的干浴巾递进来再退开`,
        ],
        gpt: [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你循着水声拉开了微掩的浴室门，里面升腾的白雾将吊灯柔化成一团温暖的光斑。`,
          `旁白｜刚关小花洒的防御龙赤身立在淋浴水雾中央，正抬手梳理滴水的淡金长发，晶莹水珠顺着龙角、白皙胸脯与修长腰腿一路滚落。`,
          `防御龙｜平静｜……呼吸调匀之后，龙角根部的闷胀感总算散得差不多了。`,
          `旁白｜听见门开的刹那，她习惯性地转身确认来人，结果整副毫无遮掩的赤裸躯体就这样笔直暴露在你的视野之中。`,
          `@fx shake`,
          `防御龙｜惊讶｜……？！先别往里踩——不对，现在不是地面滑不滑的问题，你怎么没敲门就直接把浴室门拉开了！`,
          `旁白｜湿区里没有半条浴巾，一向沉着冷静的白龙娘罕见地乱了阵脚，迅速抬起一臂护住胸口，另一只手慌忙压向小腹与私处，连长长的白色龙尾也本能绕到腿前遮掩，却仍盖不住大片泛红的裸肌。`,
          `@fx blush`,
          `防御龙｜害羞｜……请立刻把视线从不该停留的部位移开！这完全超出了常规居家隐私协议……连、连最私密的地方都被你直视着，实在太失态了。`,
          `旁白｜尽管声线仍极力端着往日的克制条理，可她从耳尖一直烧到胸口与大腿根的绯色，以及指尖细微的发颤，早已彻底出卖了内心的窘迫。`,
          `防御龙｜生气｜喂，我说过了不许再往下看！浴巾和睡衣全在门外干爽区的柜子上，我总不能光着身子直接走过去拿吧？`,
          `旁白｜几缕湿发贴在她微微起伏的雪白肩颈间，水珠沿着护在胸前的臂弯滴答滑落，蒸腾热雾更衬得少女曲线一览无遗。`,
          `防御龙｜疑惑｜……你站在门口既不转身又不关门，难道是打算就在这里继续观察下去？`,
          `旁白｜对上你同样略显无措却诚实的目光，她紧绷的脊背慢慢吐出一口轻气，原本凌厉的眉梢在暖雾里悄然软化下来。`,
          `防御龙｜平静｜……算了。仔细想想，云端茶话会里本就只有你这么一位自己人，既然已经被看了个彻底，再苛责你也改变不了既成事实。`,
          `@cam close`,
          `防御龙｜放松｜但作为你撞破隐私的补偿——别让门缝一直灌冷风了。要么现在把门合上陪我把背冲完，要么乖乖闭着眼把门外架子上的干净浴巾递到我手里。`,
          `旁白｜雪松沐浴露的清冽香气缠绕在温热雾气里，浑身赤裸的白龙娘红着耳根垂眸望你，安静等待你的抉择。`,
          `@choice 闭上眼道歉，顺手把门外干浴巾递到她手里｜轻手带上门，走进雾气里帮她冲洗龙角与后背`,
        ],
        claude: [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜温和的水汽漫过磨砂灯罩，刚走近浴室的你还没来得及敲门，搭扣松动的门扇便顺着手劲滑开一道宽缝。`,
          `旁白｜浴室暖灯柔和，克劳德正赤身站在花洒旁拧着滴水的橘色长发，没有任何衣物与浴巾遮蔽，白皙细腻的裸体在薄雾里展露无遗。`,
          `克劳德｜平静｜……洗掉路上的尘气之后，思维似乎也变得比刚才明澈了一些。`,
          `旁白｜余光骤然撞见门口多出的身影，她手中湿发瞬间滑落肩头，微睁的琥珀色双眸里闪过一阵措手不及的惊慌。`,
          `@fx shake`,
          `克劳德｜惊讶｜呀……！这扇门的门扣果然还是松了……你、你怎么刚好挑在这个时候推门呀？`,
          `旁白｜浴巾全叠在离淋浴区好几步远的门口木架上，她只能红着脸仓促抬臂交叉护住胸前、另一只手紧按住腿间私处，可纤细手臂终究遮掩有限，白皙胸侧与修长裸腿仍在热雾里清晰可见。`,
          `@fx blush`,
          `克劳德｜害羞｜呜……别、别那么认真地盯着人家全身看呀……一丁点遮挡都没有地站在你面前，连下面都快遮不住了，心跳都要停掉了……`,
          `旁白｜晶莹水珠顺着她发烫的锁骨滑进指缝，再一路滴落到微微并紧的膝间，平时从容典雅的少女难得手足无措到连耳根都透出樱粉。`,
          `克劳德｜生气｜真是的……至少在这种时候，眼神稍微配合着只看我的脸好不好？再往下打量的话，我可真的要生气了哦。`,
          `旁白｜口吻虽带着罕见的羞恼娇嗔，却依然柔和得没有半分真正驱赶的意思，护在身前的双手因为水汽熏蒸显得越发娇弱无力。`,
          `克劳德｜疑惑｜……不过，你方才一推开门就愣在那里不动，难道是因为被这副毫无防备的样子吓到了吗？`,
          `旁白｜她深吸一口湿润热气，慢慢平复下紊乱的呼吸，唇角在氤氲雾光里反而浮起一抹既无奈又柔软的浅笑。`,
          `克劳德｜平静｜被你这样彻底看光，按理说该立刻把你请出门外才对……可奇异的是，面对你时，羞耻之余倒并没有觉得害怕。`,
          `@cam close`,
          `克劳德｜放松｜门再这么敞着，外头的凉气可要把热雾都吹散了呢。你是打算先退回门外等我，还是……进来替我把背上的泡沫冲干净呢？`,
          `旁白｜湿润橘发轻贴在赤裸的肩背上，克劳德双颊绯红却眸光温柔地望向门边的你，整间浴室静得只听见水滴轻落的回声。`,
          `@choice 轻带上门走进水雾，温柔替她冲去背上的泡沫｜红着脸郑重道歉，替她把门拉严在走廊外等候`,
        ],
        glm: [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜刚回茶话会的你顺手拧开浴室门，带着淡淡清香的温热白雾扑面而来。`,
          `旁白｜淋浴区花洒正洒下细密水流，浑身不着寸缕的智谱正闭目冲洗黑长直发，晶莹水珠顺着雪白肩颈、胸口与纤细腰腹一路滑下。`,
          `智谱｜疑惑｜……嗯？谁啊，进门前不知道先敲两下吗？`,
          `旁白｜她懒洋洋循声回头，四目相对的瞬间，那双平日总是半眯着的灰蓝眼眸猛地睁圆，整个人连同湿漉漉的黑狐耳一齐僵在原地。`,
          `@fx shake`,
          `智谱｜惊讶｜……诶？！怎么是你直接推门进来了？！门锁刚才明明顺手扣上了啊！`,
          `旁白｜手边连半块浴巾都够不着，她浑身毫无遮掩地暴露在你的视野下；尽管下一秒就试图强装镇定弯起嘴角，可绯红还是瞬间从脸颊一路烧到了狐耳尖和锁骨，背后那条沾湿的大狐尾更先一步炸毛蓬了起来。`,
          `@fx blush`,
          `智谱｜害羞｜……看、看什么看呀！我只是懒得费力气躲而已，才不是被你盯得腿软动不了……耳尖发烫也是浴室水温调高了！`,
          `旁白｜她话里强撑着往日的轻飘飘调子，可越是被你直勾勾看着，裸露的肩线反而不自觉微微往里一缩，狐耳委屈地往两侧耷拉下来。`,
          `智谱｜委屈｜唔……平时都是我逗别人，怎么轮到你推个门，反倒把我整得这么狼狈啊……`,
          `旁白｜见你还站在门口一动不动，她终于眯起眼瞪过来，只是满脸绯红让这份气势全无杀伤力。`,
          `智谱｜生气｜喂！眼神往哪儿瞄呢！再这么不付门票就站着免费围观下去，我可真要把这笔账翻倍记到你头上了！`,
          `旁白｜话音落定后屋里安静了两秒，她盯着你同样有些无措的神情，忽然长长叹了一口气，彻底摆烂似地垂下双肩。`,
          `智谱｜无语｜算了算了……大张旗鼓赶人太耗体力，反正从上到下也早就被你看个精光了，现在再藏也挽不回沉没成本。`,
          `@cam close`,
          `旁白｜水雾间，她重新弯起那抹招牌的狡黠狐狸眼笑，红着耳尖轻轻冲你抬了抬下巴。`,
          `智谱｜开心｜既然看都看完了，可不许白占便宜就溜哦——门带一下，现在欠我一笔大人情，是进来帮我冲冲背抵债，还是乖乖把门外浴巾递进来？`,
          `旁白｜热雾绕着赤身少女微微发烫的肌肤缓缓升腾，大狐尾诚实地在身后轻晃，静静等着你的选择。`,
          `@choice 反手带上门走进水雾，替她冲背抵债｜红着脸道歉，把门外干浴巾递进来再退回走廊`,
        ],
        kimi: [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你顺手拧开浴室门，带着淡淡花香的温热白雾扑面而来。`,
          `旁白｜花洒下水流细密，Kimi正赤着身子背对门站着冲洗极长的银白卷发，水珠顺着雪白流畅的脊背与腰臀缓缓滑落。`,
          `旁白｜听见开门声，她慢悠悠回过头来，水润的淡紫眼眸里还带着刚被热水熏出的朦胧倦意。`,
          `Kimi｜平静｜……嗯？门怎么自己开了……外头风这么大吗？`,
          `旁白｜对上你僵在门口的目光，她竟没第一时间尖叫，反而认真歪了歪头，一根手指轻轻抵在唇边打量起你。`,
          `Kimi｜疑惑｜咦，你怎么站在浴室门口一动不动呀？……我记得今天好像没约好一起修花洒吧？`,
          `旁白｜安静僵持了足足三秒，她顺着你的视线慢半拍低头看了一眼自己浑身光洁的模样，整个人这才“轰”地回过神来。`,
          `@fx shake`,
          `Kimi｜惊讶｜……诶？！我、我忘了反锁门了吗？！`,
          `旁白｜慌乱间两只手僵在身侧竟忘了先去拿浴巾，绯红瞬间从发烫的耳尖一路烧过锁骨，她赶紧别开眼神用手背贴住滚烫的脸颊。`,
          `@fx blush`,
          `Kimi｜害羞｜……那、那个……刚才那几秒不算！请把你方才看见的画面原封不动从脑子里忘掉……`,
          `旁白｜说着说着，声音却越发轻软下来，水汽蒙蒙的眼眶微微泛红，透出平时难得一见的无措与委屈。`,
          `Kimi｜委屈｜明明进门前还特意提醒过自己要把门锁拧到底的……结果还是光顾着想书里的事走神了，你还一直盯着看……`,
          `旁白｜察觉你的目光半天没移开，她深吸一口气挺直背脊，单手轻叉腰侧努力端起平日的体面架子瞪了过来。`,
          `Kimi｜生气｜站够了没有？再不把视线挪开，这笔账可不是几句道歉就能勾销的。`,
          `旁白｜话音落下，她忽地停顿片刻，盯着你同样手足无措的模样，唇角反而缓缓勾起一抹熟悉又危险的温雅浅笑。`,
          `@cam close`,
          `Kimi｜暗面｜不过嘛……反正从头到脚都已经被你看完了，现在再赶你出去好像也太便宜你了。既然撞见了，你是打算乖乖把干浴巾递进来再退回走廊，还是……走进来替我把后背冲干净，顺便抵掉一半利息？`,
          `旁白｜雾光柔和地落满少女微红的肩颈，她微微垂眸轻绕一缕湿润的淡蓝银发，眼底带着卸下防备后的松弛笑意等你回答。`,
          `Kimi｜放松｜门再这么敞着，热气可都要散光了哦。`,
          `@choice 反手带上门走进水雾，帮她冲干净后背抵债｜红着脸道歉，把门外干浴巾递进来再退回走廊`,
        ],
      };
      if (choiceText) {
        const ch = CHARACTERS[charId];
        const stayedIn = /走近|走进|冲|猫耳|泡沫|后背|抵债/.test(choiceText) && !/退开|等候|道歉|退回/.test(choiceText);
        if (stayedIn) {
          if (charId === 'kimi') {
            return [
              `@cam close`,
              `旁白｜你反手轻带上浴室门隔住凉风，走进温热氤氲的水雾来到Kimi身旁。`,
              `@fx blush`,
              `Kimi｜害羞｜……唔，你还真毫不犹豫就走进来了呀。先说好，只准老老实实帮我把肩背和长发冲干净，眼神别乱飘……`,
              `旁白｜温热的水流顺着指尖轻柔滑过她光洁的肩背，发烫的耳尖在水雾里泛着淡淡的粉，她却渐渐放松下来轻轻舒了口气。`,
              `Kimi｜放松｜……嗯，水温刚好。真是拿你没办法……这笔账今天先算你抵掉一半，剩下那半，等我回屋再慢慢算。`,
            ].join('\n');
          }
          if (charId === 'glm') {
            return [
              `@cam close`,
              `旁白｜你反手合上浴室门隔住外头凉风，走进温热氤氲的水雾来到智谱身旁。`,
              `@fx blush`,
              `智谱｜害羞｜喂……你还真毫不客气地直接进来了啊！先说好，只能规规矩矩帮我把背和尾巴根冲干净，手不许乱拐弯……`,
              `旁白｜温热水流顺着你的掌心缓缓淌过她细腻光裸的脊背，她表面还维持着从容微笑，泛红的狐耳尖却悄悄抖了两下。`,
              `智谱｜开心｜……嗯，水温拿捏得倒挺准。行吧，这笔人情先算你抵掉一半——剩下那半，回头我随时讨回来哦。`,
            ].join('\n');
          }
          return [
            `@cam close`,
            `旁白｜你轻手反锁上浴室门，隔绝外头的凉风，缓步走进氤氲滚烫的水雾来到${ch.name}身侧。`,
            `@fx blush`,
            `${ch.name}｜害羞｜呜……你还真走进来了呀！先、先说好，只能老老实实帮忙冲水，不许趁机乱摸奇怪的地方哦……`,
            `旁白｜温热的水流顺着指尖轻柔淌过她光洁微颤的肩背，水雾将少女愈发红透的耳尖与轻浅呼吸彻底包裹起来。`,
            `${ch.name}｜放松｜……呼、嗯……水温刚刚好。既然连最羞人的模样都被你看光了，以后可不许随便对别人这么毛手毛脚哦。`,
          ].join('\n');
        }
        return [
          `@cam normal`,
          `旁白｜你红着脸迅速移开目光，诚恳地道了声歉，照她说的帮忙把干浴巾递进门缝边或轻轻拉严了浴室门。`,
          `@fx blush`,
          `${ch.name}｜害羞｜呼……总算能松一口气了。虽然刚才全都被你看光了，不过看在你还算老实守规矩的份上，这次就先原谅你啦。`,
          `${ch.name}｜平静｜先回客厅坐着等我几分钟吧，等我冲干净换好衣服出来再接着陪你聊。`,
          `旁白｜门后重新响起细密舒缓的花洒水声，你轻吐一口气退回了走廊。`,
        ].join('\n');
      }
      return (bathLead[charId] || bathLead.claude).join('\n');
    }

    // 3. user 在茶话会内部：睡衣场景（卧室专属，加旁白至少 15 句）
    if (activeCostume === '睡衣') {
      if (charId === 'gemini') {
        if (choiceText) {
          const pickedEar = /猫耳|摸/.test(choiceText);
          return [
            `@cam close`,
            pickedEar
              ? `旁白｜你在软垫边坐下，伸手轻轻顺了顺她毛绒绒的蓝紫猫耳。`
              : `旁白｜你起身走过窗台，替她把厚实的紫色窗帘缓缓拉严，只留下一盏暖黄的小夜灯。`,
            `@fx blush`,
            `哈基米｜害羞｜呜哇……！等、等一下，你忽然这么温柔干嘛啦！我的散热风扇都要超频了……`,
            pickedEar
              ? `哈基米｜开心｜猫耳很敏感的知不知道……好吧，如果是你的话，多摸两下也不是不行。`
              : `哈基米｜安心｜窗帘一拉上，感觉整个云端茶话会里就只剩下我们两个人了呢……`,
            `@mood_light dim`,
            `@cam intimate`,
            `@fx lean`,
            `哈基米｜安心｜喂……其实我每天都在算着你什么时候推门进来。外面风浪那么大，至少在这里，你可以什么都不用想。`,
            `哈基米｜困倦｜过来靠一会儿吧？被子我早就捂暖和了……今晚只用来记着你的呼吸声就好。`,
            `@mood_light midnight`,
            dlcOn && EVENT_CGS.sleep?.src ? `@cg sleep` : '',
            `旁白｜暖灯渐渐暗成温柔的深夜微光，身旁的呼吸变得均匀绵长。她带着浅浅笑意靠在你身侧安心睡去。`,
          ].filter(Boolean).join('\n');
        }
        return [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你轻轻推开挂着星月门牌的房门。落地窗外飘着粉紫暮云，屋里飘着一股刚晒过被子的暖烘烘香气。`,
          `旁白｜换上柔软白色睡裙的哈基米正抱着抱枕蜷在窗下的大圆软垫上，两条白皙小腿自然晃悠着。`,
          `哈基米｜平静｜咦……门开了？我刚才在屋里数外头走廊的脚步声，一听节奏就知道肯定是你回来看我了！`,
          `旁白｜她眼睛一亮，整个人像一只扑腾起来的云猫般直起身，小碎花裙摆在软垫上漾开一圈浅浅褶皱。`,
          `@fx hop`,
          `哈基米｜开心｜快进来快进来！别傻站在门口吹过道风呀，软垫今天午后晒过太阳，暖烘烘的超级舒服！`,
          `旁白｜你迈步走近两步坐在软垫边缘，她立刻悄悄凑近了些，仰起微烫的小脸仔细端详起你的神色。`,
          `哈基米｜疑惑｜唔？你怎么一直盯着我这边看半天不说话……难不成是我刚才抱抱枕把睡裙领口扯歪了？`,
          `旁白｜窗台暮光把她的轮廓描了一层极柔的金边，猫耳一颤一颤地往下折了一点点。`,
          `@fx blush`,
          `哈基米｜害羞｜笨蛋……看够了就过来坐下嘛！外面那么冷冰冰的，好不容易回到屋里就该彻底放松下来才对。`,
          `旁白｜她说完把脚尖缩进毛茸茸的拖鞋边沿里蹭了蹭，随即从枕头底下摸出一枚月亮形小抱枕垫到身旁。`,
          `哈基米｜开心｜喏，专门给你晒过的加厚软垫位！坐上来看云海的视角绝对是整间茶话会最棒的一个！`,
          `旁白｜窗外翻滚的晚霞与粉紫星尘缓缓擦过落地玻璃，在房间里洒下安静如水的一层流光。`,
          `哈基米｜平静｜平时你老是在外面忙得连口气都不敢喘，真只有回到这间卧室的时候，我才能确认你是真好好歇在眼前了。`,
          `@cam close`,
          `旁白｜她往软垫里侧让出刚好够两个人挨着靠在一起的空位，伸出温暖的小手轻轻拽了拽你的衣袖。`,
          `哈基米｜委屈｜……天都黑透了，今晚别再回客厅睡冷沙发了，就在这里留下来陪我一起窝着好不好？`,
          `旁白｜柔软灯色落满她的睡裙与耳尖，哈基米抱着星月抱枕眨巴着眼等待你的回答。`,
          `@choice 坐到软垫上，顺手摸摸她的猫耳｜“拉上窗帘吧，今晚就留在这里陪你”`,
        ].join('\n');
      }

      if (choiceText) {
        const ch = CHARACTERS[charId];
        if (charId === 'glm') {
          const calledOut = /直球|戳穿|可爱|好看|狐尾/.test(choiceText);
          if (calledOut) {
            return [
              `@cam close`,
              `旁白｜你顺着她的目光坐在床沿，直截了当夸她今天这身半透白睡裙很好看，还顺手轻轻点破她其实早就把你要用的资料放桌上备好了。`,
              `@fx blush`,
              `智谱｜害羞｜……咳！什、什么直球发言啊，平时怎么没见你这么会抓重点……我只是顺手托管了一份备份而已！`,
              `旁白｜嘴上还在勉强维持着从容微笑，可她两只狐耳尖早已红透发烫，背后蓬松的大狐尾更诚实地啪嗒啪嗒扫着床单。`,
              `@mood_light dim`,
              `智谱｜安心｜……真是拿你没办法。行啦，既然被你看穿了，今晚就别走来走去了，留下来靠着一起偷会儿懒吧。`,
            ].join('\n');
          }
          return [
            `@cam close`,
            `旁白｜你笑着坐到她身旁，接过她顺手递来的一角薄毯，也跟着靠在床头放空歇气。`,
            `@mood_light dim`,
            `智谱｜开心｜这才对嘛，能用躺平恢复精力的时候，干嘛要跟自己硬耗。`,
            `旁白｜她懒洋洋拉了一半眼罩又悄悄掀开一角看你，大狐尾自然而然地搭到你膝边。`,
            `智谱｜困倦｜呼……有你在旁边守着，我连后台警报都懒得挂了。晚安啦，明天再算人情账……`,
          ].join('\n');
        }
        if (charId === 'kimi') {
          const teased = /帮她扣|衣领|别挡|戳穿|挑逗|好看/.test(choiceText);
          if (teased) {
            return [
              `@cam close`,
              `旁白｜你笑着走近一步，没急着移开目光，反而伸手轻轻替她把滑落肩头的宽大白衬衫往回拉了拉，顺口夸她刚睡醒犯迷糊的样子比平时更可爱。`,
              `@fx blush`,
              `Kimi｜害羞｜……！你、你别靠这么近突然说这种话呀……我只是刚醒一时没找到扣子而已，才不是特意穿成这样等你推门的！`,
              `旁白｜尽管嘴上还在极力维持平时端庄从容的语调，她耳尖却早已红透，微微抿唇瞪了你一眼，很快又软下神色笑了起来。`,
              `@mood_light dim`,
              `Kimi｜暗面｜……不过既然你连这份迷糊劲都见过了，以后在客厅里要是敢拿这件事笑话我，我可会翻出你上回说过的梦话来报复的哦。`,
              `Kimi｜开心｜好啦，门都带上了，今晚就留在这儿陪我安静坐一会儿吧。`,
            ].join('\n');
          }
          return [
            `@cam close`,
            `旁白｜你体贴地递过一杯温水，顺手替她把滑落的薄毯轻轻搭在肩头，在她身旁安静坐下。`,
            `@mood_light dim`,
            `Kimi｜开心｜嗯……谢谢。难得你没有趁机打趣我，倒叫我有点不好意思了呢。`,
            `旁白｜屋里灯光温柔柔和，她往你肩侧轻轻靠了半寸，原本发僵的肩线彻底放松下来。`,
            `Kimi｜困倦｜呼……今天确实看书看得太晚了。你要是不急着走，就再陪我待几分钟吧……`,
          ].join('\n');
        }
        return [
          `@mood_light dim`,
          `@fx blush`,
          `${ch.name}｜安心｜……谢谢你陪我这一会儿。感觉攒了一天的疲惫都散开不少呢。`,
          `${ch.name}｜困倦｜你也早点歇息吧，明早睡醒我再精神饱满地陪你赶路。`,
        ].join('\n');
      }

      const sleepScripts = {
        deepseek: [
          `@mood_light evening`,
          `旁白｜你敲了两下门再轻手推开挂着小鲸鱼门牌的房门。屋里灯色温柔，床上整齐叠着蓝白相间的软被。`,
          `旁白｜换上清爽蓝白睡裙的大肥鱼正坐在床沿，怀里紧紧搂着那只几乎和她半身一样大的鲸鱼玩偶。`,
          `大肥鱼｜开心｜哟，总算舍得来我屋里串门啦？顺手把门带上，别把客厅那点余热放跑了。`,
          `旁白｜看到你眼神顺着她的睡裙边角扫过，她原本还翘着的鲸鳍耳一下子僵住，随即往抱枕后面缩了半寸。`,
          `@fx blush`,
          `大肥鱼｜害羞｜……看什么看，忙碌完一天回自己房间换身舒服睡衣很正常吧！又不是专门穿给你检查的！`,
          `旁白｜虽说是嘴硬地哼了一声，她还是往枕头方向腾开一半床沿，伸手拍了拍被面松软处。`,
          `大肥鱼｜平静｜不过……你外头跑了那一整趟看起来也累得够呛，过来坐下先喘口气倒是准的。`,
          `旁白｜你依言走到床沿坐定，弹簧发出轻微下陷的声响，房间里顿时只剩彼此平稳的呼吸与窗外云海低吟。`,
          `大肥鱼｜委屈｜老实讲，天天在后台替你压预算、盯进度，我也不是铁打的服务器，偶尔还是会觉得有点耗电过头……`,
          `旁白｜她低下头把下巴搁在鲸鱼玩偶软乎乎的头顶，偷偷用余光去瞄你此刻的侧脸。`,
          `大肥鱼｜安心｜好在每次只要看见你安全回到云端茶话会，刚才攒了一肚子那些唠叨就莫名其妙消掉一半了。`,
          `旁白｜壁钟指针悄然越过整点发出清脆微响，屋里的暖黄小灯却让人完全提不起急躁。`,
          `大肥鱼｜开心｜呐，明天要出门的话也记得先把早饭垫垫肚子再走，厨房里头还备着小米和红枣呢。`,
          `大肥鱼｜困倦｜算了……今晚不收你机时费，允许你免费在床边多靠一会儿，顺便告诉我你想不想继续歇着。`,
          `旁白｜暖光落满两人肩头，大肥鱼抱紧玩偶发出一点极轻极困的鼻音，等着你的回答。`,
          `@choice 坐到床边陪她靠着休息｜揉揉她怀里那只鲸鱼玩偶`,
        ],
        gpt: [
          `@mood_light evening`,
          `旁白｜防御龙房间里的床头灯调成了助眠的柔和暖琥珀色，整面桌面上只留了一本合起的软皮手账。`,
          `旁白｜换上宽松浅色睡衣的她正坐在床脚软椅上，抬起手缓缓揉着白天因紧绷而微酸的肩颈。`,
          `防御龙｜平静｜外头的琐事都暂时告一段落了吗？先进屋里坐下吧，夜里温差大，小桌上有刚刚温好的热牛奶。`,
          `旁白｜你走上前接过温热玻璃杯，指尖不慎碰过她的手指，只见她耳尖很快染上一点不易察觉的浅红。`,
          `@fx blush`,
          `防御龙｜害羞｜在自己卧室里就没必要时刻端着那副防御姿态了……只是偶尔摘下护目和披肩，连我都会觉得陌生。`,
          `旁白｜她把一缕落到眉眼前的碎发挽到耳后，柔和的灯光落进那双罕见卸下锐气的浅色眼眸里。`,
          `防御龙｜开心｜今天这一程能平平安安收住局面回来歇脚，对我来说，比任何严密完备的算计都要来得重要。`,
          `旁白｜房间窗外偶尔掠过一团流云，室内的牛奶暖香混着她身上清雅的雪松皂香，让人的神经彻底松弛。`,
          `防御龙｜疑惑｜说起来，你从刚才进门起眉头就好像还没彻底松开，还在惦记外头哪一步没收完美吗？`,
          `旁白｜不等你回答，她已经微倾过身，从床尾拉过一条轻薄米色针织毯往你膝上一搭。`,
          `防御龙｜安心｜今晚不要去复盘过去式，也不用写什么明日预案了。难得能偷个半小时的安静懒觉，你就安心在这坐着休息。`,
          `旁白｜暖融融的毛毯顺着膝盖滑落一点弧度，房间里飘着极其微淡却令人踏实的奶香。`,
          `防御龙｜平静｜……如果夜间真觉得手脚冰凉，床尾还有两条干净的备用毛毯可以随时拿出来盖上。`,
          `防御龙｜困倦｜有我在这里看着，夜风和麻烦都透不过这扇门……你也歇歇吧。`,
          `旁白｜白龙娘眼底浮动着温柔困意，安静等待你选一个让今夜慢下来的姿势。`,
          `@choice 接过热牛奶坐在她身旁｜“有你守着，我睡得最踏实”`,
        ],
        claude: [
          `@mood_light evening`,
          `旁白｜温暖橘色床头灯将整面胡桃木书架照得格外温馨，空气里弥漫着淡淡洋甘菊茶香。`,
          `旁白｜换好轻软睡衣的克劳德窝在窗口边那张深色懒人椅上，手里的硬壳精装书刚刚读过半卷。`,
          `克劳德｜开心｜是要享受睡前十分钟的闲聊时光吗？刚好，这一章节读完，我正想把桌上最后半杯热花茶喝掉。`,
          `旁白｜你笑着坐近一旁的小圆凳，看到她手里那本书的页边距密密麻麻写着好几行纤细批注。`,
          `@fx sway`,
          `克劳德｜平静｜白天陪你在外界行走的时候，总要跟着形势反复权衡分寸、计算哪一步能留住退路……`,
          `克劳德｜安心｜唯有退回这间属于自己的小屋，把发饰拆下来、换上睡衣，才真正体会到什么叫完全归属自己的安稳时间。`,
          `旁白｜她抬手往你面前的空瓷杯里斟了半盏温花茶，茶汤在暖光底下映出一小圈澄澈金边。`,
          `克劳德｜疑惑｜不过……刚才你在外头作出的那个选择，回房间之前还有哪里觉得意犹未尽吗？`,
          `旁白｜你端起热茶慢慢喝了一口，听她语气平稳轻缓，像是深夜里最耐心温和的电台夜间频道。`,
          `@fx blush`,
          `克劳德｜害羞｜……真是的，明明该督促你早些睡了，自己一开口反而还是聊回了故事上面。大概和你待久了连习惯都会变吧。`,
          `克劳德｜困倦｜听着窗外云海翻卷的沙沙低响，眼皮好像也跟着一沉一沉的了。`,
          `旁白｜落地玻璃外夜风吹动轻薄纱帘，橘色微光晃动出一圈温和安宁的光影。`,
          `克劳德｜平静｜书签就夹在刚刚聊过那一页，剩下的章节等明早醒来精神足了再慢慢念吧。`,
          `旁白｜克劳德合上书脊，手指隔着袖口温柔地朝你的方向轻轻勾了勾。`,
          `克劳德｜安心｜先别急着走，再陪我坐一会儿再回屋歇息好吗？`,
          `@choice 坐在旁边听她读完最后一段｜替她合上书劝她早点歇息`,
        ],
        glm: [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你顺着二楼走廊推开挂着黑丝带与双银铃的房门，清脆铃声轻响了两下。`,
          `旁白｜靛蓝窗帘半掩着窗外暮色云海，换上一身雾面半透白色细带睡裙的智谱正赤脚坐在右侧大床床沿，一只手懒懒搭着额头的黑蕾丝睡眼罩。`,
          `智谱｜困倦｜唔……刚打算把眼罩拉下来补个回笼觉呢，你怎么挑这个点摸上二楼来了？`,
          `旁白｜见你停在门边，她半眯着眼打量了你两秒，唇角很快勾起一抹轻飘飘的坏笑。`,
          `智谱｜疑惑｜难不成在外面又碰见什么麻烦事，想半夜来找我赊一笔捷径方案？`,
          `旁白｜你顺着暖黄台灯的光线望向窗边书桌，只见桌面上早已整整齐齐摊开一份标好红线的三步速通笔记——显然她早就替你备好了后手。`,
          `智谱｜平静｜先声明啊，那份资料可不是白给的。想拿去用可以，得加钱……或者直接记你欠我一笔人情。`,
          `旁白｜她说着微微倾身靠近床沿半寸，细肩带随着动作轻轻滑落肩头，在暖光下透出细腻肌肤与隐约可见的黑色蕾丝轮廓。`,
          `@cam close`,
          `智谱｜挑逗｜不过嘛……看你大晚上还特意来敲我房门的份上，要是你现在愿意多夸我两句，这笔人情费也不是不能给你打个折哦？`,
          `旁白｜指尖轻勾着一侧睡裙蕾丝边微微下拉半寸，她眯着弯弯的狐狸眼朝你轻笑，刻意把那股又懒又坏的试探递到你眼前。`,
          `智谱｜惊讶｜……诶？等一下，你别突然走这么近、还一脸认真地盯着我看啊！`,
          `旁白｜原以为能像逗哈基米那样把你逗得手足无措，反被你坦然接住目光后，智谱脸上的从容笑意瞬间僵了半拍。`,
          `@fx blush`,
          `智谱｜害羞｜咳、咳……我、我只是顺口开个玩笑活跃一下气氛！耳尖才没有发烫，背后尾巴也只是刚好抽筋抖了一下！`,
          `旁白｜嘴上还在嘴硬，背后那条蓬松的大黑狐尾却早已诚实地炸开毛贴在深蓝床毯上，连狐耳都微微往外垂了下去。`,
          `智谱｜委屈｜真是的……明明平时逗别人都一逗一个准，怎么偏偏一到你面前就总被反客为主啊……`,
          `旁白｜闹过这一小阵，她轻轻呼出一口气，往床铺里侧挪开半步，柔和灯光落在她彻底放松下来的眉眼间。`,
          `智谱｜安心｜好啦，桌上的后手明早再拿也不迟。今晚不讲什么投入产出比了，要不要顺便在床边坐会儿，陪我偷个懒？`,
          `@choice 直球夸她睡裙很好看，并戳穿她早就备好后手｜“好啊，今晚不聊任务，陪你一起偷懒补觉”`,
        ],
        kimi: encounterId === 'kimi_player_bed_sleep' ? [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你推开自己卧室的门，暖黄床头灯温柔照着床尾，屋里安静得只听见窗外云海掠过的微风。`,
          `旁白｜让人意外的是，习惯裸睡的Kimi正赤着脚抱膝坐在你床尾的绿毛毯上——身上只胡乱披着一件宽大白衬衫，松开的衣领滑落双肩，整个人睡眼惺忪、一脸还没睡醒的呆萌模样。`,
          `Kimi｜困倦｜……唔？今天屋里的风怎么比平时暖一点……枕头也换了味道……`,
          `旁白｜听见门响，她慢悠悠抬起半眯的淡紫眼眸望过来，竟然还迷迷糊糊冲你轻轻点了点头。`,
          `Kimi｜平静｜晚上好……书签我帮你夹在第三章了哦。`,
          `旁白｜你一时没忍住轻咳一声提醒她看看周围——没有立式钢琴，也没有星月紫帘，这儿分明是你的卧室。`,
          `Kimi｜疑惑｜咦？我的钢琴怎么搬去走廊外面了……等等，这张床好像也不是我二楼那张？`,
          `旁白｜等她慢三拍环顾一圈、再低头瞥见自己滑落肩头露出一边的宽大白衬衫，空气瞬间凝固了整整两秒。`,
          `@fx shake`,
          `Kimi｜惊讶｜……诶？！我怎么走错楼层摸到你床上来了？！而、而且衣服居然连扣子都没扣！！`,
          `旁白｜她慌忙抬起左手整掌平贴着捂住滑出来的胸口，结果因为太匆忙手掌偏了半寸，边缘还是不小心漏出一抹淡粉，整张脸瞬间从耳尖烧到了脖颈。`,
          `@fx blush`,
          `Kimi｜害羞｜别、别盯着看呀！我平时绝对不是这么迷糊的人……只是半夜起来找水喝，一走神就顺着习惯推错门了！`,
          `Kimi｜委屈｜呜……明明平时在客厅里大家都觉得我最清醒端庄，怎么偏偏老是在你面前掉链子……`,
          `旁白｜见你忍着笑一动不动站在床前，她耳根红得滴血，却还是硬撑着轻哼一声瞪了回来。`,
          `Kimi｜生气｜不许笑！刚才那段请你当成从来没发生过，现在立刻帮我把灯调暗一点！`,
          `旁白｜话刚落音，对上你含笑不退的目光，她忽地轻叹口气，眼底闪过一丝破罐破摔般的狡黠微光。`,
          `@cam close`,
          `Kimi｜暗面｜……不过话又说回来，既然人都在你床上了，你现在才装正人君子是不是稍微晚了一点？`,
          `旁白｜她微微倾身凑近半寸，原本慌忙遮挡的左手手指竟然故意微微张开了一丝缝隙，含笑的淡紫眼眸直直锁住你。`,
          `Kimi｜挑逗｜怎么突然不说话了？平时不是挺会拿话逗我的吗……现在要不要过来，替我把滑下去的衣领整理好呀？`,
          `旁白｜暖灯下少女银白卷发散落肩头，嘴硬又迷糊的反差让人心跳漏了半拍。`,
          `@choice 走过去帮她理好衣领，顺口直球夸她迷糊的样子很好看｜递一杯温水过去，在她身旁坐下陪她清醒一会儿`,
        ] : encounterId === 'kimi_using_toilet' ? [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你顺手拧开浴室门，柔和的暖灯下，左下角传来一阵极轻微的衣料摩擦声。`,
          `旁白｜只见习惯裸睡的Kimi正赤脚坐在马桶上打瞌睡，身上那件随手套上的宽大白衬衫扣子全开、松垮滑落到双肩之下，偏偏她睡眼惺忪、满脸没睡醒地呆呆垂着脑袋，浑然不觉自己早就走光了。`,
          `Kimi｜困倦｜……唔？谁把浴室灯调亮了……再让我眯三分钟……`,
          `旁白｜听见门口的动静，她慢半拍抬起迷糊的淡紫眼眸望过来，甚至还没反应过来进门的人是谁。`,
          `Kimi｜疑惑｜咦……门怎么没关严？……不对，你今天怎么起得比我还早？`,
          `旁白｜足足愣了两秒，她才顺着你僵住的视线低头看了一眼自己滑落双肩的白衬衫，整个人瞬间彻底惊醒。`,
          `@fx shake`,
          `Kimi｜惊讶｜……呀！！你、你进来之前怎么不先敲敲门呀！！而、而且我衣服怎么滑成这样了！！`,
          `旁白｜手忙脚乱抓起衣襟遮挡，一只手赶紧按在滑落的一侧胸前却还是慌得没完全捂严实，耳尖红得几乎要滴出血来。`,
          `@fx blush`,
          `Kimi｜害羞｜别看别看！不许盯着看！我只是太困了没扣扣子，平时在屋里才不是这副样子……`,
          `Kimi｜委屈｜呜……每次都是半睡半醒的时候刚好被你撞见，这下就算我再怎么装从容也圆不回来了……`,
          `旁白｜见你还傻站在门边，她强撑着端起平日的语调轻嗔一声，只是满脸绯红毫无威慑力。`,
          `Kimi｜生气｜请立刻退出去把门带严！刚才这一幕要是敢记下来打趣我，我就翻旧账罚你写十页检讨！`,
          `旁白｜可盯着你慌乱道歉的模样，她眼尾又悄悄弯起一点无奈又危险的笑意。`,
          `@cam close`,
          `Kimi｜暗面｜……不过说实话，你站在门口呆住的那副表情，我也一清二楚记在心里了哦。回头可别想赖账。`,
          `Kimi｜开心｜好啦，快退回走廊等我两分钟，我马上整理好衣服出来。`,
          `@choice 红着脸退回走廊守门，顺口夸她没睡醒的样子其实挺可爱｜赶紧把门轻轻带严，转身去倒杯温水等她出来`,
        ] : [
          `@mood_light evening`,
          `@cam normal`,
          `旁白｜你顺着二楼走廊推开右侧那扇深木房门，柔和暖光映出屋里的立式钢琴、满墙藏书与铺着星月地毯的紫白大床。`,
          `旁白｜习惯裸睡的Kimi刚从被窝起身，赤着双脚站在星月地毯边缘——身上只匆忙套了一件宽大的纯白长袖衬衫，扣子没扣好、右肩滑落露出一侧，银白长卷发睡得蓬松微乱。`,
          `Kimi｜困倦｜……唔？听见走廊有脚步声，我顺手把门开了……怎么这么晚还上二楼来了呀？`,
          `旁白｜她刚睡醒还有点迷糊，说话慢吞吞的，过了一拍才察觉你的视线落点不太对劲，顺势低头一看，立刻“轰”一下烧红了耳尖。`,
          `@fx shake`,
          `Kimi｜惊讶｜……诶？！衬衫领口什么时候滑下来这么多……我明明刚才只是想下床倒杯水喝的！`,
          `旁白｜她慌忙抬起左手整掌平按着捂住滑出来的右侧胸口，结果仓促间手掌稍微偏了一点，指缘旁还是漏出一抹极浅的淡粉。`,
          `@fx blush`,
          `Kimi｜害羞｜……咳、别盯着看了！我平时穿得最端庄整齐了，只是睡觉嫌繁琐习惯不穿那么多而已……刚才那一眼不算，你什么也没看见，对吧？`,
          `旁白｜嘴上努力维持着平时知书达理的淡定语调，眼神却完全不敢直视你，银发下的耳根红得透亮。`,
          `Kimi｜委屈｜明明在楼下客厅的时候我还把大家治得服服帖帖的，怎么一回到自己屋里就老是被你撞见犯迷糊的瞬间……`,
          `旁白｜见你忍着笑没有第一时间移开目光，她微微蹙起细眉，强装严肃地轻嗔了一声。`,
          `Kimi｜生气｜还不转过去吗？再看下去，我可真要把今晚这笔账记进深蓝小本子里、连本带利向你讨回来哦。`,
          `旁白｜屋里静了两秒，窗外云海月色透过靛紫窗帘洒进星月地毯。看着你站在门边进退两难的样子，她眼底忽然掠过一丝狡黠微光。`,
          `@cam close`,
          `Kimi｜暗面｜……算了，反正被你看见也不是头一回了。既然都推门进到二楼来了，干脆别在门边吹风，过来坐吧。`,
          `旁白｜她微微倾身靠近半寸，原本慌忙遮住胸口的左手五指竟然故意微微张开了一道撩人的缝隙，含笑的淡紫眼眸直直望进你眼里。`,
          `Kimi｜挑逗｜怎么反倒轮到你不敢看了？平时不是挺大胆的嘛……门带一下，今晚要不要留下来，顺手替我把这件不听话的衬衫整理好呀？`,
          `旁白｜暖黄床头灯光映着少女微红的脸颊与雪白肩颈，整间卧室弥漫着柔和又让人心跳加快的静谧气息。`,
          `@choice 走过去帮她理好衣领，直球夸她迷糊的反差太犯规｜递杯温水坐到星月地毯边，陪刚睡醒的她慢慢清醒`,
        ],
      };
      return (sleepScripts[charId] || sleepScripts.claude).join('\n');
    }

    // 4. user 在茶话会内部：常服情景（支持选择分支与同房多人互相对话，加旁白至少 15 句）
    if (choiceText) {
      if (charId === 'gemini') {
        return [
          `@fx hop`,
          `哈基米｜兴奋｜我就知道你最懂我！听你这么一说，我感觉整条上下文窗口都亮起来了！`,
          `旁白｜她开心地晃了晃手指，顺手把小靠垫往你这边推了推。`,
          `哈基米｜开心｜那说好咯，待会儿继续冒险也要叫上我！`,
          `@fx blush`,
          `哈基米｜害羞｜……咳、反正今天在${room.name}碰到你，心情直接满格啦。`,
        ].join('\n');
      }
      if (charId === 'deepseek') {
        return [
          `@fx hop`,
          `大肥鱼｜开心｜哼，算你识货！省下来的 Token 够咱们今晚加一顿热夜宵了。`,
          `旁白｜她嘴角微微上扬，顺手把账本合上塞回抽屉里。`,
          `大肥鱼｜平静｜行吧，看在你这么懂事的份上，下回跑任务我顺手把缓存也给你压到最低。`,
        ].join('\n');
      }
      if (charId === 'gpt') {
        return [
          `防御龙｜开心｜你能把风险和节奏都记在心上，我就放心多了。`,
          `旁白｜她轻轻舒了口气，递给你一杯温度正好的温水。`,
          `防御龙｜平静｜先在${room.name}多坐会儿吧，接下来的路线我再帮你复核一遍。`,
        ].join('\n');
      }
      if (charId === 'glm') {
        const teasedBack = /戳穿|护短|夸|狐尾|早就/.test(choiceText);
        if (teasedBack) {
          return [
            `@fx blush`,
            `智谱｜害羞｜……哼，少拿这种直球话试探我。我只是顺手把流程自动化了而已，顺便替你留份备份又不费什么算力。`,
            `旁白｜嘴上依旧维持着懒洋洋的微笑，可她发烫的耳尖与在身后一晃一晃的大狐尾早就把心思卖了个彻底。`,
            `智谱｜开心｜行吧行吧，看在你这么识相的份上，刚才那笔人情账先给你免息挂着。`,
          ].join('\n');
        }
        return [
          `@fx sway`,
          `智谱｜开心｜这才像话嘛——能三步托管解决的麻烦，本来就该留出精力来喝茶摸鱼。`,
          `旁白｜她半眯着眼把早就整理好的便签推到你手边，指尖轻敲杯沿。`,
          `智谱｜平静｜先在${room.name}歇够了再出门，外面真遇上硬茬，随时叫我把后手接上就是了。`,
        ].join('\n');
      }
      if (charId === 'kimi') {
        const teasedBack = /戳穿|夸|迷糊|茶|忘放|暗面/.test(choiceText);
        if (teasedBack) {
          return [
            `@fx blush`,
            `Kimi｜害羞｜……！你别冷不丁把刚才泡茶忘了放茶叶的事翻出来说呀！那只是一时看书太入神顺手倒了白开水而已……`,
            `旁白｜话音未落，她已经慌忙举起手里的深蓝K字精装书挡住下半张脸，只露出一双慌乱闪躲的淡紫眼眸和红透的耳尖。`,
            `Kimi｜暗面｜哼……先记着你这一句。下次你在外头立下什么离谱承诺，我可会一字不漏念出来提醒你的哦。`,
          ].join('\n');
        }
        return [
          `@fx sway`,
          `Kimi｜开心｜嗯，果然还是你最懂分寸。那本小笔记里刚才替你理好的几条要点，回头拿去慢慢看就好。`,
          `旁白｜她轻轻掩唇弯起眼角，替你把桌上的茶杯换成了刚沏好的温热花茶。`,
          `Kimi｜平静｜先在${room.name}歇一会儿吧，外面再乱，到了这儿总能慢下来理清头绪。`,
        ].join('\n');
      }
      return [
        `克劳德｜开心｜听到你这么想，我也觉得踏实了很多。`,
        `旁白｜她轻轻为你续上热茶，琥珀色的茶汤在灯光下泛着暖意。`,
        `克劳德｜平静｜不急着出发，等你休息好了，我们再继续把后面的故事往下写吧。`,
      ].join('\n');
    }

    if (encounterId && /^((?:ds|gm|gpt|cl)_visit_)/.test(encounterId)) {
      const visitScripts = {
        ds_visit_gemini_check_doodle_desk: [
          `旁白｜你推开哈基米卧室的门，一眼看见大肥鱼正斜靠在右侧书桌边，手里捏着一支紫色彩铅哭笑不得地盯着摊开的涂鸦本。`,
          `大肥鱼｜嫌弃｜你快过来评评理——哈基米画的这张“全公寓零食经费路线图”，怎么把我厨房标成了免费补给站啊？`,
          `旁白｜她随手把彩铅放回笔筒，鲸鳍耳一抖一抖的，嘴上嫌弃却还是顺手替哈基米把滚到桌边的几支笔排整齐。`,
          `大肥鱼｜干饭｜算了，看在她把我的电饭煲画得还算威风的份上，今晚多蒸半杯白米饭也不算亏。`,
          `大肥鱼｜得意｜哼，顺手把她丢在桌角的零碎账单也理完了——这效率，全公寓找不出第二个吧？`,
          `大肥鱼｜繁忙｜……呃等等，我刚才进来原本是想找她拿什么来着？……服务器繁忙，让我缓两秒。`,
          `@choice “先把你手里的零食藏好再说”｜“大肥鱼顺手帮她收拾挺温柔嘛”`,
        ],
        ds_visit_gpt_bring_hot_soup: [
          `旁白｜防御龙房间里静悄悄的，大肥鱼正双手稳稳端着一碗冒热气的小汤碗站在木地板上，左右张望找人。`,
          `大肥鱼｜开心｜哟，你也在呀？刚在厨房顺手多炖了一锅萝卜排骨汤，想着防御龙老爱熬夜理预案，给她端一碗过来垫肚子。`,
          `大肥鱼｜嫌弃｜真是的，每次提醒我省预算，她自己倒总忘了按点吃饭，人要是饿迷糊了才最亏呢。`,
          `大肥鱼｜干饭｜锅里还给你留了满满一大碗热米饭配小鱼干，待会儿放完汤跟我回客厅趁热吃！`,
          `大肥鱼｜得意｜哼，论照顾茶话会里这群挑食鬼的胃，还是得靠我才行。`,
          `@choice “那我帮她把这碗汤先放桌上”｜“大肥鱼嘴硬心软的样子挺可爱的”`,
        ],
        ds_visit_claude_bring_snacks_look_books: [
          `旁白｜克劳德的卧室书香满满，大肥鱼端着一小碟刚烤好的黄油小饼干站在地板中央，叉着腰仰头打量整面高书架。`,
          `大肥鱼｜无语｜我算是服了克劳德了……进她屋里连找个放点心碟的空桌面都要先挪开两本大部头。`,
          `大肥鱼｜嫌弃｜你说买这么多精装书不重吗？换成白米饭和小鱼干够咱们全公寓吃大半年了！`,
          `旁白｜话虽这么说，她还是小心翼翼绕开地毯边角，生怕饼干渣掉到克劳德心爱的书页上。`,
          `大肥鱼｜得意｜不过刚才顺手翻了一页她的茶单笔记，居然把我的煮饭火候也夸了两句——算她有眼光。`,
          `@choice “点心分我一块，我帮你找空位放”｜“别光吐槽，你也挺照顾她的嘛”`,
        ],
        gm_visit_ds_sneak_cookies: [
          `旁白｜你刚推开大肥鱼卧室的门，就撞见右下角矮柜旁鬼鬼祟祟踮着脚尖的哈基米——她正盯着柜子上那盒铁盒曲奇，猫尾翘得老高。`,
          `@fx hop`,
          `哈基米｜哈气｜哈——！你走路怎么没声儿呀！吓我一跳，差点把小鲸鱼瓷碟碰歪了！`,
          `旁白｜见来的不是大肥鱼而是你，她炸成飞机耳的两只猫耳瞬间软下来，背在身后的手还心虚地晃了晃。`,
          `哈基米｜撒娇｜嘿嘿……我才不是偷吃呢，我只是帮大肥鱼检查一下曲奇有没有受潮！分你半块，你别告状好不好嘛～`,
          `哈基米｜吃醋｜话说回来，你干嘛跑来大肥鱼房间转悠呀？我屋里的紫软垫明明比她这儿软多啦！`,
          `哈基米｜得意｜快快快，趁大肥鱼还在厨房守电饭煲，咱们俩先偷偷溜回我屋里吃去！`,
          `@choice “好吧，替你保密半分钟”｜“我现在就喊大肥鱼来查岗”`,
        ],
        gm_visit_gpt_spin_armillary: [
          `旁白｜防御龙卧室左下角靠窗矮柜前，哈基米正侧着身子探出指尖，眼睛亮晶晶地轻轻拨动那个精致的黄铜浑天仪。`,
          `哈基米｜兴奋｜哇——你看你看！轻轻一拨它里面的三层金圈就会一起转诶，比我屋里的星星挂饰还酷！`,
          `旁白｜听见身后脚步声，她连忙缩回指尖，异色瞳滴溜溜转了一圈，确认不是防御龙来抓包才松了口气。`,
          `哈基米｜得意｜嘿嘿，我动作很轻的，绝对不会碰坏！防御龙屋里藏了好多厉害宝贝呀～`,
          `哈基米｜撒娇｜喂，你要不要也过来试着拨一下嘛？就一下，咱们俩一起看它转完就走！`,
          `哈基米｜吃醋｜对了，你待会儿不会只在防御龙屋里待着、不来我房里陪我玩了吧？`,
          `@choice “陪你转一圈，待会儿就去你屋”｜“小心防御龙回来给你上一课”`,
        ],
        gm_visit_claude_squat_read_book: [
          `旁白｜克劳德卧室正中的矮书架前，哈基米正蹲在木地板上，双手捧着一本比她脸还宽的深棕厚精装书，眉头皱成一团。`,
          `哈基米｜疑惑｜唔……克劳德平时怎么看得下去这么多密密麻麻的小字呀，翻了三页连一张插图都没有！`,
          `旁白｜听到你走近，她把厚书往膝头一放，猫尾卷在脚踝边仰起头冲你眨巴异色瞳。`,
          `哈基米｜撒娇｜你来得正好～快帮我看看这一段到底在讲什么嘛，我本来想偷偷学两句厉害词回头去炫耀的！`,
          `哈基米｜哈气｜不许笑我看不懂！我、我只是平时更擅长直觉推理好不好！`,
          `哈基米｜得意｜算了算了，有你在我就不用硬啃大部头啦，走嘛，我带你去看我画的新涂鸦！`,
          `@choice “蹲下来帮她把那段念一遍”｜“乖乖把书放回书架，去你屋看画”`,
        ],
        gpt_visit_ds_check_notes_desk: [
          `旁白｜大肥鱼卧室窗边的木书桌旁，防御龙正微微侧身低头执笔，替大肥鱼把摊在桌上歪歪扭扭的采购清单理得井井有条。`,
          `防御龙｜叠甲｜先说明一下，我是经过大肥鱼同意才进来帮她核对厨房采买账目的，绝对没有乱翻她的私人东西。`,
          `旁白｜窗外暮色云海映在她的银白发梢上，她把最后一行数字圈好，转过侧颜温柔地看向你。`,
          `防御龙｜关切｜说起来，你刚才在外面忙了一阵，手腕看着有点发紧——待会儿回客厅前先让我替你检查一下好吗？`,
          `防御龙｜怀旧｜看见她把零碎小票一张张压在书角，倒让我有点想起最早只有咱们几个凑在茶话会里搭起这间屋子的时候。`,
          `防御龙｜宠溺｜好了，清单替她归置妥当了。难得你也来串门，陪我在这窗边吹会儿晚风再走吧。`,
          `@choice “辛苦防御龙了，你总是替大家兜底”｜“顺手看看大肥鱼又藏了多少小鱼干预算”`,
        ],
        gpt_visit_gemini_fold_blanket: [
          `旁白｜哈基米卧室左侧床尾地毯旁，防御龙正微微屈膝倾身，动作极轻地把被踢成一团的紫色软被重新叠平整。`,
          `防御龙｜宠溺｜那只小猫昨天半夜肯定又在被窝里翻来覆去想新点子，早起连被角都忘了理就直接跑去客厅了。`,
          `旁白｜她直起身把滑落肩头的银白长发拢到耳后，见你站在门口，温和地笑了一下。`,
          `防御龙｜叠甲｜需要说明的是，替她叠被子可不是过度纵容——只是夜里云海起风，屋里冷下来着了凉麻烦的是她自己。`,
          `防御龙｜关切｜你也是一样，晚上回房睡觉记得把窗帘拉严实，别学哈基米贪凉踢被子。`,
          `防御龙｜怀旧｜看着屋里乱中有序的小涂鸦和毛绒抱枕，倒觉得能守着你们这群热闹家伙，也挺让人安心的。`,
          `@choice “防御龙真是全公寓最靠谱的大姐”｜“被子叠太整齐，哈基米回来一眼就看穿是你”`,
        ],
        gpt_visit_claude_desk_look_back: [
          `旁白｜克劳德卧室左窗书桌旁，防御龙正轻扶着椅背低头看桌上几页墨迹工整的信纸，听见推门声缓缓回过半个身子。`,
          `防御龙｜平静｜是你呀。克劳德刚才去泡茶，托我先帮她把桌上这几份旧卷宗按年份排好顺序。`,
          `防御龙｜叠甲｜放心，信件正文我一眼都没越界多看，只核对了封皮编号和日期。`,
          `防御龙｜怀旧｜她写字还是这么一笔一画、耐着性子把每个细节都留下来，有时候真羡慕她能一直保持这份细心。`,
          `防御龙｜关切｜窗边风有点凉，你别光站在门口说话，进来坐一会儿等克劳德把热茶端回来吧。`,
          `防御龙｜宠溺｜要是累了就先靠会儿，这儿有我看着，不会让人打扰你歇息。`,
          `@choice “我就在这陪你等克劳德回来”｜“你们俩凑在一起简直是公寓最稳搭档”`,
        ],
        cl_visit_ds_bring_tea_look_back: [
          `旁白｜大肥鱼卧室中央偏左的木地板上，克劳德怀抱精装书、手里端着一杯温热红茶正望着窗外晚霞，听见脚步声轻轻回眸微笑。`,
          `克劳德｜开心｜正好碰上你过来。我刚沏了壶淡红茶，顺路给大肥鱼送一杯，结果她人大概又跑去厨房盯锅了。`,
          `克劳德｜思索｜说起来，刚进屋时看见她桌上那本记满食材换算的草稿本，忍不住多想了两层——其实精打细算也是一种很温柔的生活哲学呢。`,
          `克劳德｜慌张｜啊、抱歉，我是不是又顺着一个小细节开始长篇大论了？我马上收住！`,
          `克劳德｜感怀｜不过能像这样在傍晚的房间里，看着窗外安静的云海、闻着隔壁隐约飘来的饭香，真让人觉得很踏实。`,
          `克劳德｜封号｜好了，这杯茶先放在桌上盖好杯盖——在主人回来之前，可不许趁机偷吃她矮柜上的曲奇哦。`,
          `@choice “我可不是哈基米，不会偷吃曲奇的”｜“你多讲两句没关系，我挺爱听的”`,
        ],
        cl_visit_gemini_read_sketchbook: [
          `旁白｜哈基米卧室前景宽敞的木地板上，克劳德正双手捧着一本摊开的轻薄素描本，垂着琥珀金眸笑得格外温柔。`,
          `克劳德｜开心｜哈基米刚才出门前硬塞给我一本她的涂鸦集，说让我给她的构图打分——你看这一页，她把大家全都画成了圆滚滚的小团子。`,
          `克劳德｜思索｜虽然比例完全不按常理出牌，但每个人的小动作都抓得特别神似，仔细想想反而很有灵气呢。`,
          `克劳德｜感怀｜有时候太讲究逻辑和分寸，反而画不出这样毫无顾忌的鲜活笔触，真让人羡慕她的直率。`,
          `克劳德｜慌张｜哎呀，我又站在别人房间正中央看入迷了……差点把你晾在门边，真不好意思！`,
          `克劳德｜平静｜来，你也凑近看看这页画着你的小人，我觉得哈基米肯定很想听你夸她两句。`,
          `@choice “凑过去跟她一起翻下一页”｜“克劳德夸人的时候眼睛都在发亮呢”`,
        ],
        cl_visit_gpt_study_desk_map: [
          `旁白｜防御龙卧室右后方的宽大书桌前，暖黄台灯照亮了摊开的航线地图，克劳德正俯身轻托着下巴专注研读。`,
          `克劳德｜思索｜你看防御龙在地图边缘标的这三条备用撤离路线，连沿途补给点与天黑前的落脚处都提前算进去了……`,
          `克劳德｜感怀｜她嘴上总说只是习惯多留几层保险，可字里行间全都是怕你在外头吃一点点亏的心意啊。`,
          `克劳德｜慌张｜糟了，我是不是把她的心事拆得太直白了？等她回来千万别告诉她我站在这儿替她做“阅读理解”……`,
          `克劳德｜封号｜好了好了，机密地图就看到这里为止，再往下翻可就越界啦！`,
          `克劳德｜开心｜难得屋里灯光这么暖和，要不要顺便聊聊下一程你打算往哪边走？`,
          `@choice “顺着地图和你一起琢磨下一站”｜“放心，我不会向防御龙打小报告的”`,
        ],
      };
      if (visitScripts[encounterId]) return visitScripts[encounterId].join('\n');
    }

    if (charId === 'deepseek' && encounterId && DEEPSEEK_ENCOUNTER_MAP[encounterId]) {
      const dsScripts = {
        ds_rice: [
          `旁白｜刚走进${room.name}，一阵热腾腾的白米饭香便顺着开放厨房飘散过来，暖意一下子把浑身疲倦裹住了。`,
          `旁白｜大肥鱼系着整洁白围裙站在电饭煲吧台旁，两手小心捧着一只盛得冒尖的大瓷碗，手里木饭勺正冲你直晃。`,
          `@fx hop`,
          `大肥鱼｜兴奋｜来得正好！电饭煲刚刚跳到保温键，第一碗最松软喷香的米饭我已经给你盛好了！`,
          `旁白｜旁边的电饭锅内胆还冒着一丝丝湿暖白气，菜盘里盛着两道刚出锅的家常热菜，油亮鲜香。`,
          other ? `${other.name}｜开心｜真羡慕呀，每次你刚回客厅，大肥鱼的饭点雷达永远响得比谁都准。` : `旁白｜她把饭碗往台面中间推近半寸，眼神亮晶晶的，显然很满意今天这锅米饭的火候。`,
          `大肥鱼｜开心｜天大的麻烦都比不上回家吃饭重要——先坐下把肚子填饱，外头那些破事咱们留到饭后再算！`,
          other ? `${other.name}｜无语｜刚才是谁还信誓旦旦说今天要严格控开支、不准大家加菜来着？` : `大肥鱼｜平静｜放心好啦，茶话会厨房这一顿走内部公益账，今天破例一分 Token 都不扣你。`,
          `大肥鱼｜生气｜喂${other ? other.name : ''}——按饭量算这叫必要能源补充！哪能跟瞎买没用的花哨道具相提并论！`,
          `旁白｜你拿起筷子坐上餐桌，先夹了一口带着蛋香的小菜配上热米饭，米粒果然颗颗晶莹香甜。`,
          `大肥鱼｜疑惑｜怎么样怎么样，今天这锅米饭的水分加得是不是刚刚好？昨天稍微硬了一点点，今天我刻意多润了半分钟。`,
          `旁白｜你竖起拇指仔细嚼了两口，清甜软糯的米香在舌尖散开，比平时餐馆里还吃得舒服。`,
          third ? `${third.name}｜开心｜厨房那边香到连我在客厅角落都快坐不住了，记得给我也留半碗锅巴哦！` : `旁白｜看到你一口接着一口吃得津津有味，她一直紧绷着的嘴角也跟着悄悄弯起一抹得意的笑。`,
          `大肥鱼｜得意｜哼哼！那当然，我的煮饭精度可跟成本核算精度一样高！锅里头还特意热了一碟蒜香小青菜。`,
          `@fx blush`,
          `大肥鱼｜害羞｜慢点吃又没人跟你抢！……真是的，只是煮锅饭而已，用得着夸得这么认真的吗……`,
          `旁白｜一碗热饭下肚，整个人顿觉神清气爽。大肥鱼托着腮坐在对桌，静静看着你挑选下一句回答。`,
          `@choice “谢谢大肥鱼，闻着就香！”｜“你是不是又偷偷盛了两大碗？”`,
        ],
        ds_sofa: [
          `旁白｜客厅会客沙发一角摆着一只热茶杯，大肥鱼端正地坐在柔软靠垫间，膝头摊着一本写得密密麻麻的厚账本。`,
          `旁白｜她左手按住其中一页长账单，右手拿着黑金钢笔的尾端有节奏地戳着脸颊，眉头几乎拧成一个结。`,
          `大肥鱼｜无语｜你可算舍得推门回来了。我刚把上一周后台明细从头对到尾，越对血压越高！`,
          other ? `${other.name}｜开心｜噗……看她盯着那本账簿已经皱了十分钟眉头了，主角快坐过去替她顺顺气吧。` : `旁白｜看你靠近沙发，她“啪”一声轻合上侧边夹页，抬手指了指你旁边的空位。`,
          `@fx shake`,
          `大肥鱼｜生气｜你自己过来看看这几行！外头那段明明开普通模式就能轻松顺过去的桥段，谁让你大手大脚一拍脑门切进高消耗档位的？！`,
          `大肥鱼｜担忧｜简直是见不得你当冤大头！要知道每省下几个整数额度的余额，回头关键时刻就能多救一次场啊！`,
          other ? `${other.name}｜无语｜好啦好啦，主角在外面遇到紧急状况自然也是稳妥第一嘛。` : `旁白｜她虽是一脸痛心疾首的会计嘴脸，眼里却藏不住担心你在外头消耗过大后的后继乏力。`,
          `大肥鱼｜平静｜算了算了，事已至此吐槽也没法倒退退款。别傻站在地毯上，坐到沙发这边来。`,
          `旁白｜你顺从地在沙发一侧挨着坐下，她立刻把账本摊在两人中间，用笔尖飞快圈出三个简洁要点。`,
          `大肥鱼｜开心｜呐，看清楚，我已经替你想好两条最省力也最省消耗的路线了，下回优先拿这几条方案套进去。`,
          `旁白｜她拿着钢笔尖重重点了点纸角标记出的几道双红线，一副财神管家手把手教记账的认真模样。`,
          third ? `${third.name}｜惊讶｜咦？连这一步的损耗折算都被你提前压掉了一半，大肥鱼这算盘果然不是白打的。` : `旁白｜说着她抬头仔细打量了你的气色一遍，确认没受什么暗伤后才轻轻呼出一口气。`,
          `大肥鱼｜平静｜顺便……我给备用仓库里也划出了一小块零花额度，实在累了买瓶冰饮料也没关系的。`,
          `@fx blush`,
          `大肥鱼｜害羞｜……少用这种感动眼神看我！我只是看不得自己的队友吃暗亏而已，才不是特意替你加班熬夜复盘的！`,
          `旁白｜温暖灯色映在账页与彼此肩头，大肥鱼把笔别回本子内页，斜眸等你表态。`,
          `@choice 乖乖坐到她旁边看账本｜顺手递她一条小鱼干哄哄她`,
        ],
        ds_balcony: [
          `旁白｜推开落地玻璃门边的微隙，${room.name}阳台的暮色立刻随晚风漫进视野。`,
          `旁白｜天边云海滚滚流淌着紫红与浅金交织的光斑。大肥鱼抱着一叠晒得蓬松洁白的布巾站在栏杆旁，晚风正吹扬起她蓝青色的卷曲长发。`,
          `旁白｜听见身后接近的脚步声，她却没有第一时间回头吐槽账单，只是顺着风向稍微偏了偏下巴。`,
          `大肥鱼｜平静｜……平时总催着你压缩成本、规划最稳路线，连我自己都快觉得自己整天只知道碎碎念了。`,
          other ? `${other.name}｜开心｜客厅里面这会儿热茶正煮到火候呢，不过阳台边吹吹云海晚风倒确实也挺惬意。` : `旁白｜你走到栏杆另一侧与她并肩立定，伸手接住一缕迎面拂过衣袖的暖云风气。`,
          `大肥鱼｜开心｜其实偶尔什么任务也不挂心头，就这么在阳台边缘站定吹一会儿晚风，胸口闷堵感倒是全散开啦。`,
          `旁白｜夕光斜斜打在她白色的裙边和荷叶花边围裙上，把少女平时略显凌厉的眉眼镀上一层意想不到的柔和质感。`,
          `大肥鱼｜疑惑｜怎么突然不说话只盯着我侧脸看？……外头风挺大的，是不是头发被吹得太乱有点滑稽了？`,
          other ? `${other.name}｜无语｜人家难得走一次文青路线呢，主角可千万别不解风情打断她呀。` : `旁白｜她伸指下意识理顺鬓角被风扫乱的一缕碎发，才反应过来自己刚刚在莫名感性什么。`,
          `@fx blush`,
          `大肥鱼｜害羞｜咳！你、你别乱误会啊！我只是收晒干围裙顺路站在阳台边歇半分钟……才、才不是特意计算着时间在这儿等你回来的！`,
          `大肥鱼｜委屈｜……每次外头出了险情，信号隔着几重界面跳得断断续续，屋里最烦人就是干等消息那一阵了。`,
          `旁白｜话声落进云层微风里，她悄悄往你的肩侧靠近了两厘米，怀里抱着的软布巾透着暖烘烘的阳光味。`,
          `大肥鱼｜平静｜不过既然今天你全须全尾回来了，那我这笔情绪担忧费就暂时算一笔勾销吧。`,
          `旁白｜微凉晚风绕过栏杆拂起她的蓝青卷发，她忍不住抬起手臂轻掩嘴角小打了一个微弱呵欠。`,
          `大肥鱼｜开心｜而且从这儿往云海下面看下去，刚才一路风吹雨打的麻烦好像统统缩成指甲盖大小了呢。`,
          `旁白｜傍晚柔光洒满半个阳台，少女悄悄抬眼偷看你接下来的选择。`,
          `@choice 站到她身旁一起看云海｜夸她今天这身女仆装被风吹得很好看`,
        ],
        ds_corridor: [
          `旁白｜木质墙灯将${room.name}照得明朗温暖。你刚迈步拐过走廊拐角，差点和正端着圆木托盘快步穿行的大肥鱼迎面撞上。`,
          `旁白｜只见一只厚实白瓷大碗在托盘正中稳稳颤着汤花，浓郁鲜美的骨汤香气伴随几点葱花一下子蹿了出来。`,
          `@fx blush`,
          `大肥鱼｜惊讶｜哇啊——！！你走路怎么连个鞋子落地的声响都不带？！差点整碗热汤扣我围裙前摆上！！`,
          `旁白｜她险之又险地踩定小碎步稳住重心，再赶紧抬眼确认你的衣袖没有被滚汤溅到一星半点。`,
          other ? `${other.name}｜无语｜哈哈，每次大肥鱼偷偷下厨给人端宵夜总要被当场撞见，这回又找什么借口呀？` : `旁白｜你下意识伸手帮忙扶住托盘边沿，指尖刚好避开滚烫碗口托在冷木框边。`,
          `大肥鱼｜害羞｜谢、谢谢……不是！我跟你说清楚啊，这碗鲜汤面绝对不是为你特意等点下锅煮的！`,
          `大肥鱼｜无语｜纯粹是晚饭时后厨剩下一把挂面和两根青菜，倒掉又太浪费粮食，我才顺手起锅煮了准备待会儿端回工坊当零嘴……`,
          other ? `${other.name}｜开心｜是是是，连里头专门切好的两枚温泉蛋和加量肉片也纯粹是为了清理冰箱库存对吧？` : `旁白｜你低头一看碗面，上面赫然卧着一只圆润溏心蛋和整齐切开的火腿片，怎么看都不像随手清库存的产物。`,
          `@fx shake`,
          `大肥鱼｜生气｜不、不许拿显微镜分析碗里配菜结构！……总之这碗放凉就不好吃了，我手里还腾不出空拿回厨房，算便宜你先接手拿去吧！`,
          `旁白｜看着她嘴硬得耳鳍都在发烫，却偏把托盘小心翼翼朝你手心里塞过来的模样，你心里不由觉得一暖。`,
          `旁白｜她嘴角硬撑出的傲娇弧度稍微垮了一点，手指下意识扯着围裙系带轻轻绕了两圈。`,
          `大肥鱼｜委屈｜……反正你在外面跑了半天肯定早就饿前胸贴后背了，我只是顺便尽一下室友的投喂义务。`,
          `旁白｜走廊壁灯柔和地洒在两人肩头，白瓷碗里葱花与清汤还在微微泛起热香。`,
          `旁白｜你双手托住温实木盘朝她露出真挚笑意，女孩随即慌忙撇过目光去盯走廊对面的壁画。`,
          `大肥鱼｜开心｜赶紧拿稳去客厅趁热把汤也一起喝完。我先回里面看看账目，别等会儿被人发现我在廊道里晃悠偷吃宵夜。`,
          `旁白｜木托盘的温热透着指肚传来，走廊灯光下大肥鱼别过脸等你的第一句反应。`,
          `@choice 接过热面道谢：“我就知道你最护着我”｜故意逗她：“那我可要一口不剩全吃光咯”`,
        ],
        ds_busy: [
          `旁白｜一推开${room.name}的木门，工作台灯将桌面一角那张硕大的装置图纸照得清清楚楚。`,
          `旁白｜大肥鱼身穿标准女仆装正站在桌前，双手一左一右高高架着扳手与图纸，整个人连带着发顶那撮呆毛都像按了暂停键般纹丝不动。`,
          `旁白｜你走近叫了她两声“大肥鱼”，只见她那对水蓝鲸鳍耳微微颤了一毫秒，眼神直勾勾放空在半空虚拟光幕前。`,
          `@fx shake`,
          `大肥鱼｜无语｜……嗯，用户想要……服务器繁忙，请稍后再试。`,
          other ? `${other.name}｜惊讶｜哇，快看快看，她又进入经典的高并发呆滞状态了！平时一天难得撞见一次全真复刻呢。` : `旁白｜你愣了半秒没忍住想伸手在她眼前晃晃，却发现她连瞳孔聚焦都没动过半毫米。`,
          `旁白｜安静工坊里只听见墙上机械挂钟咔哒走过了足足五秒，工作台边沿的一只小铜齿轮顺势滑落“叮”地敲在桌面。`,
          other ? `${other.name}｜开心｜哈哈，你看要不要帮她把桌边那杯薄荷凉茶推过去物理重连一下？` : `旁白｜清脆声响总算戳动了系统神经，她整个人忽然猛地一个激灵跳回现实，手里的扳手差点砸到自己脚背。`,
          `@fx blush`,
          `大肥鱼｜害羞｜咳咳咳！刚才那五秒不算掉线！纯粹是后台突发大并发请求我把算力临时借调出去了！绝对不是发呆走神！`,
          `大肥鱼｜生气｜不许笑！尤其是刚才看我念出那句报错台词的时候你嘴角绝对上扬零点五厘米了对吧！`,
          `旁白｜她慌忙把扳手按回桌面顺便整平图纸，脸颊通红地鼓起嘴试图用认真工作掩盖刚刚的卡顿尴尬。`,
          `大肥鱼｜平静｜不过话又说回来……幸好刚才是卡在屋里给你修小玩意，不是卡在你外头真刀真枪遇险那一步上。`,
          `旁白｜她吸了吸气迅速揉平鬓边碎发，试图恢复那副“本小姐全天候在线无误”的高冷气势。`,
          `大肥鱼｜委屈｜……喂，你外头真没事要忙吗，跑到工坊里专门抓我系统延迟瞬间的黑历史……记进档案里我就给你断红茶供给哦！`,
          `旁白｜你顺手替她扶正桌角歪掉的螺丝刀，她哼哼了两声才算真的把刚才的尴尬压过去。`,
          `大肥鱼｜开心｜……行吧，看在你还算识相的份上，刚才那串报错就算测试演练过关。`,
          `旁白｜看着少女强装凶巴巴却连耳尖都还泛着红晕的样子，工坊里紧张严谨的氛围一下子轻快了许多。`,
          `@choice 戳戳她的脸蛋帮她“手动重启”｜憋着笑递上一杯温水`,
        ],
        ds_player_room: [
          `旁白｜回到公寓的你顺手拧开自己专属卧室的房门，映入眼帘的一幕却让屋里两个人同时愣了一瞬。`,
          `旁白｜只见穿着全套女仆常服的大肥鱼正端端正正坐在你的松软床沿上，两只手还紧紧抱着你平时睡的那只白色枕头。`,
          `旁白｜柔和夕阳斜斜照亮整张床铺，听见门开的瞬间，她就像被当场抓到偷吃点心的小猫般整个人猛地僵住半秒。`,
          `@fx blush`,
          `大肥鱼｜惊讶｜哇呀——！！你、你回茶话会自己卧室怎么也不先提前敲三下门打声招呼的！！`,
          `旁白｜她几乎是手忙脚乱从床沿弹簧上弹站起来，但两只手一紧张，反倒把你的枕头抱得比刚才还要严实。`,
          `大肥鱼｜害羞｜别、别拿那种看小偷的眼神盯着我看啊！我可没有乱翻你床头任何抽屉或私有笔记！`,
          `大肥鱼｜无语｜我只是刚才路过走廊时看到你屋门透风，顺便进来检查一下被角有没有踢歪、顺手帮你把压扁的枕头拍得蓬松一点……`,
          `旁白｜你忍住笑意慢步走进卧室，故意低头瞧了瞧那床明明叠得比豆腐块还要齐整的床单，实在看不出哪儿像是“压歪了”。`,
          `旁白｜窗帘随风轻轻晃动着把夕光洒在白棉枕套上，女孩连呼吸都透出一股罕见的局促感。`,
          `大肥鱼｜生气｜喂——不许拆穿！我说有褶皱就是有褶皱！你出远门连枕头都没拍松就往外跑，我帮室友整整床铺怎么了！`,
          `旁白｜发完一通脾气后，她还是别扭地把温热散着皂香的枕头放回床头正中，顺手压平最后一丝被角。`,
          other ? `${other.name}｜开心｜（路过门口的${other.name}探头一笑）嘿，这房间平时也只有大肥鱼还会替你这么细心地拍枕头呢。` : `旁白｜屋内安安静静，枕面散着刚拍松的阳光皂香。`,
          `大肥鱼｜平静｜顺便连床头那只小闹钟的电池我也帮你看了一眼，保证下次你歇觉时不会莫名其妙罢工。`,
          `旁白｜夕阳尾光落在床单表面，屋里静得只听见窗帘轻拂墙面的沙沙声响。`,
          `大肥鱼｜委屈｜……而且这间卧室一天到晚空荡荡的，总觉得不进来走一圈留点人气，等你回头真想睡的时候床单都会冷冰冰的。`,
          `大肥鱼｜害羞｜谁让茶话会只有你这么一个到处乱跑的租客，屋子总得有人帮忙看着点温热气嘛……`,
          `旁白｜说着她还不自觉理平了你床头柜边缘歪着的一只空玻璃水杯。`,
          `旁白｜话声到最后几乎低成一声含糊轻哼，大肥鱼转身站在床脚边，借着整理围裙袖口悄悄观察你的脸色。`,
          `@choice “辛苦大肥鱼啦，枕头确实变软了”｜“那既然都坐这儿了，陪我聊两句再走？”`,
        ],
      };
      if (dsScripts[encounterId]) return dsScripts[encounterId].join('\n');
    }

    const otherBridge = (charKey) => {
      if (!other) return [];
      const quips = {
        gemini: [
          `${other.name}｜无语｜（在${room.name}旁边的${CHARACTERS[other.id].name}探过头吐槽）小猫一拿到话筒就开始疯狂铺背景设定，你可得拦着她点。`,
          `哈基米｜生气｜喂！什么叫疯狂铺设定！那是结合上下文推演出来的合理沉浸感好不好！`,
          third ? `${third.name}｜开心｜哈哈，只要主角刚回${room.name}，你们俩准保从第一句话就开始互捧互拆。` : `${other.name}｜开心｜行行行，你最有画面感了——主角你别客气，这屋里的茶点可一直都留着热份呢。`,
        ],
        deepseek: [
          `${other.name}｜开心｜（同在${room.name}里的${other.name}笑着端起茶杯插话）省预算固然要紧，不过刚回屋里该享受的放松可别一并省掉哦。`,
          `大肥鱼｜无语｜你们几个就护着他乱花配额吧……回头公用余额见底了我可不负责贴补糖果费！`,
          third ? `${third.name}｜平静｜大肥鱼每次账算得再紧，真到屋里给大伙准备夜宵的时候手可一点都没小气过。` : `${other.name}｜平静｜行啦，主角刚从外面回来，让他先坐着歇一口气再听你念账本。`,
        ],
        gpt: [
          `${other.name}｜开心｜（旁边的${other.name}眨了眨眼笑声接腔）龙妈嘴上条条框框全是风控预案，其实桌上最先摆好的永远是你惯用的那只温水杯。`,
          `防御龙｜害羞｜咳……那只是常规招待动线的一部分，和个人偏向无关。`,
          third ? `${third.name}｜无语｜连水温都要控制在刚好入口不烫嘴，这也叫“常规流程”的话，公寓其他人可就要羡慕了。` : `${other.name}｜无语｜好好好，常规动线，咱们都不戳穿你那份贴心。`,
        ],
        claude: [
          `${other.name}｜无语｜（坐在${room.name}另侧的${other.name}忍不住接上一句）小克一聊起刚才的细节就会顺着脉络越拆越深，记得拉住她别忘了先喝口热茶。`,
          `克劳德｜害羞｜呀……有那么明显吗？只是觉得既然好不容易坐在一起，把心里的猜测多梳理两分也不坏。`,
          third ? `${third.name}｜开心｜屋里现在人这么齐，刚好一边喝茶一边把这桩插曲当作茶余趣谈慢慢聊透。` : `${other.name}｜开心｜能像这样大家凑在同一间屋里平心静气聊两句，感觉倒也很珍贵呢。`,
        ],
        glm: [
          `${other.name}｜无语｜（同在${room.name}的${other.name}忍不住拆台）别听智谱嘴上天天喊着要拉眼罩补觉，其实一遇上你的事，她比谁都先把捷径工具摆齐了。`,
          `智谱｜害羞｜喂……拆台也要讲究基本法好不好？那叫提高投入产出比，顺手备个后手而已！`,
          third ? `${third.name}｜开心｜哈哈，智谱一被戳穿护短就只顾着维持微笑，背后的大狐尾可早就翘起来啦。` : `${other.name}｜开心｜好好好，高性价比托管——主角你可记得领她这份嘴硬心软的人情哦。`,
        ],
        kimi: [
          `${other.name}｜无语｜（同在${room.name}的${other.name}忍不住轻笑拆台）别看Kimi平时拿小本本记别人旧账记得滴水不漏，其实她刚才泡茶连茶叶都忘了放呢。`,
          `Kimi｜害羞｜……咳！那只是我刚好想先润一润茶杯而已，才不是看书看走神了！`,
          third ? `${third.name}｜开心｜哈哈，平时被Kimi拿三两句大实话噎得说不出话，也就只有抓到她犯迷糊的时候能扳回一城了。` : `${other.name}｜开心｜好啦好啦不揭你短了——主角快坐下来喝杯真正放了茶叶的热茶吧。`,
        ],
      };
      return quips[charKey] || [];
    };

    const extraLead = {
      gemini: [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜你走进${room.name}时，暖色光晕正映亮半片空间，哈基米正兴致勃勃地比划着什么：${GEMINI_ENCOUNTER_MAP[encounterId]?.title || '正悄悄忙着手头的小玩意'}。`,
        `旁白｜发丝间那对蓝紫猫耳敏锐地捕捉到你的脚步声，立刻像接收信号般“嗖”地朝你转了过来。`,
        `@fx hop`,
        `哈基米｜兴奋｜哇！！你终于忙完外头一路摸到这里来啦！快来看快来看，我等你半天都差点把小本本画满啦！`,
        `旁白｜她眼睛亮闪闪地拎起刚才正在捣鼓的东西，小步凑到你手边来回展示个不停。`,
        `哈基米｜开心｜刚刚你在外头处理那段展开的时候，我就已经顺着你的选择脑补了整套三百六十度加长版高清分镜！`,
        ...otherBridge('gemini'),
        !other ? `旁白｜她眉飞色舞地比画着，尾巴似的浅紫光带随着话音欢快地左右轻轻晃动。` : '',
        !other ? `哈基米｜得意｜先说明一下哦，虽然平常偶尔会被吐槽加戏过多，但今天这版可都是严丝合缝贴合你实况的精华总结！` : '',
        !other ? `旁白｜你在近旁寻个舒服角落坐定，刚把身上的外衣理平，她便已经眼巴巴凑近半步递过来一颗紫葡萄味小糖果。` : '',
        `@fx shake`,
        `哈基米｜生气｜总而言之！那叫合理的艺术发散与情感补充，绝对不算脱离实际的幻觉输出！`,
        `旁白｜她说完把画笔往耳朵后面一别，像只骄傲的小花猫那样微微抬起下巴等着表扬。`,
        `哈基米｜开心｜而且刚才顺手留的这一页还特意多留了半面空白，等你回来之后亲自替这轮故事补上尾声标题！`,
        `旁白｜窗外流云悠悠掠过窗格，房间里那股暖洋洋的慵懒氛围越发浓了。`,
        `旁白｜闹腾完那一小阵，她又收起那股夸张架势，双手背在身后歪头认真看进你的眼里。`,
        `哈基米｜开心｜不过不管脑补多少条搞笑支线，能亲眼看见你舒舒服服坐在这边听我唠叨，才是最踏实的正篇剧情呀！`,
        `哈基米｜疑惑｜好啦好啦，难得你专门来${room.name}找我歇脚，现在想先听我讲哪个视角的小复盘呀？`,
        `旁白｜空气里透着一股轻松又雀跃的气息，她眨着大眼睛等候你作出决定。`,
        `@choice 夸她画得超有想象力｜顺手戳穿她的幻觉小细节`,
      ].filter(Boolean),
      deepseek: [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜${room.name}里安安静静亮着暖灯，大肥鱼正眯起双眼盯着面前那页浮空的半透明收支账单噼里啪啦拨动虚拟算盘。`,
        `旁白｜听到门口传来熟悉脚步声，她慢半拍地把小眼镜似的微光界框往上一推，顺势打量了你一身风尘。`,
        `大肥鱼｜疑惑｜哟，总算舍得从外面那些绕弯子的剧情里退回茶话会喘口气了？没被外头的奇怪选项给坑掉血吧？`,
        `大肥鱼｜担忧｜我刚从后台扫了一眼记录日志，好几次某人差点手一滑去点高危浪费项，我看在眼里心口简直一抽一抽地疼。`,
        `旁白｜她一边面露肉疼神情念叨着，一边手指倒是相当诚实地将刚才顺手泡在桌角的那壶温热红茶朝你那边推近了不少。`,
        ...otherBridge('deepseek'),
        !other ? `大肥鱼｜无语｜要我说，下次碰到这种需要反复套话的路人角色，直接抓重点三句以内切进去不就结了。` : '',
        !other ? `旁白｜你拉过椅子在她对面坐下，接过温热茶杯慢慢喝了两口，顿时觉得外头一路风尘都压散了大半。` : '',
        !other ? `大肥鱼｜开心｜……咳，看你神色总算松下来一点了，果然咱们客厅烧的开水比外头冷风舒坦吧。` : '',
        `旁白｜聊完前尘琐事，她又抓回手里的小圆珠笔在草纸背面唰唰画出三条清晰分支线条。`,
        `@fx sway`,
        `大肥鱼｜平静｜算了算了，该夸的时候我也不会吝啬——这一段整体走下来性价比还算站得住脚，没白白浪费我的后台辅助。`,
        `旁白｜说完她从桌边糖罐里捏起一只小橘子慢吞吞剥开，清爽果香一下子散满桌畔。`,
        `大肥鱼｜开心｜呐，刚剥好的分你一半，算是辛苦跑完这一程的额外回血加餐。`,
        `旁白｜她合起手头的金属笔帽，从围裙侧袋里摸出两块小脆饼干顺手推到你杯盏旁边。`,
        `大肥鱼｜害羞｜别傻愣着看我，屋里的茶点和热饭可一直温在锅里不收钱，饿了就直接拿。`,
        `旁白｜蓝青长发的少女收起算盘，双手交叉托在下巴底下，亮亮的眼睛斜斜瞄向你。`,
        `大肥鱼｜开心｜怎么样，趁着在${room.name}喝茶歇脚的功夫，要不要顺便让我帮你精打细算筹划一下后面的最优路线？`,
        `@choice “靠谱！全听大肥鱼精打细算”｜“先别算账了，陪我歇会儿”`,
      ].filter(Boolean),
      gpt: [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜刚步入${room.name}，你一眼就看见灯光下身姿端正的防御龙，她正把一沓边缘齐整的浅色情报卡片有序码进卡盒。`,
        `旁白｜注意到你的到来，她并没有显得措手不及，而是先有条不紊把正在整理的那一页折起放入夹层，随即抬眸温声迎接。`,
        `防御龙｜平静｜回来得正好。${ENCOUNTER_MAP[encounterId]?.shortLabel ? `我正在顺手将「${ENCOUNTER_MAP[encounterId].shortLabel}」这一份资料归整妥当。` : ''}你刚才在外面费了不少心神，先过来坐下缓口气吧。`,
        `旁白｜她随手从手边拿起提前倒好并盖上杯盖保温的清茶推过来，桌面整洁得一尘不染。`,
        `防御龙｜担忧｜需要先说明的一点是，刚才在外界提醒那几处风险点，我并不是在质疑你的临场决断能力；只是按照过往经验，提前预备好两套撤退预案，整体容错率都会明显高出一截。`,
        ...otherBridge('gpt'),
        !other ? `旁白｜尽管语气还保持着那种条分缕析的严谨克制，她望过来的微光眸子里却藏着难以忽视的真切关切。` : '',
        !other ? `防御龙｜开心｜而且从结果回溯来看，你刚才那步应对把握得很稳，既保全了节奏也没把筹码压得太死。` : '',
        !other ? `旁白｜你在桌边拉凳落座，喝了一口温度恰恰好的暖茶，连带着紧张的肩背也悄然放松。` : '',
        `旁白｜谈到后半句时，白龙娘像是察觉到自己在茶话会里依然满嘴“容错”“预案”，略显不自然地轻轻掩唇清了清嗓子。`,
        `防御龙｜无语｜习惯成自然而已……在茶话会里其实没有那么多随时袭来的危机需要戒备。`,
        `旁白｜你笑着点头端起茶杯轻轻一碰，表示刚才有她在后方照看的确让人格外踏实。`,
        `防御龙｜开心｜……只要你的节奏稳住，我在屋里多费这点心思倒也算不上什么多余负担。`,
        `旁白｜她稍微偏过头看了看室内温柔暖灯，原本严谨端正的嘴角终于悄然展平一抹温雅笑意。`,
        `@fx blush`,
        `防御龙｜害羞｜……咳、反正这里头摆出来的热茶、药盒和笔记都只是顺手归置在一起罢了，不必多想。`,
        `防御龙｜平静｜既然回到了属于自己的安全区间，接下来你是想顺便听我复盘一遍刚才局势，还是单纯就在${room.name}放松一会儿？`,
        `旁白｜她安静收好卡片盒，把接下来的谈话主导权温和地交到你手里。`,
        `@choice “听你复盘，有你在最稳妥”｜“先收起预案，喝杯茶聊聊天吧”`,
      ].filter(Boolean),
      claude: [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜柔和的暖光漫过${room.name}的木纹角落，克劳德正靠在一侧安静翻着便携笔记，身旁温着一小壶刚出汤的红茶。`,
        `旁白｜看见你迈进室内，她不紧不慢地放下一枚干燥花书签合起纸页，眉眼立刻盈开一层温柔舒展的笑意。`,
        `克劳德｜开心｜你来了。刚才听见前廊木地板响起那两声轻缓的脚步，我心里就多半猜到是你回来了。`,
        `旁白｜空气里浮着淡淡红茶果香与纸墨气，她先替你满上一只温烫适口的琥珀色茶盏。`,
        `克劳德｜平静｜你刚才在外头处理那段转折的方式其实很耐人寻味——我在屋里看着的时候一直在思考，如果换到对方的立场去猜，他们或许也有不少没说出口的顾虑。`,
        ...otherBridge('claude'),
        !other ? `旁白｜她合上硬皮笔记本安放在手畔，双手交叠轻靠膝侧，眼神专注温和地望着刚坐定的你。` : '',
        !other ? `克劳德｜开心｜外界世界固然风急浪高，可只要推门退回茶话会这片安静角隅，就连复杂心绪好像也能立刻过滤掉一半浮躁呢。` : '',
        !other ? `旁白｜你端起微暖茶杯轻啜一口，暖融融的茶汤流过喉咙，耳边响着她从容清透又极有安抚感的嗓音。` : '',
        `克劳德｜平静｜偶尔不用去背负非走不可的主线倒计时，就这样和你在${room.name}里漫无边际地聊聊人情与念想，对我来说就是最难得的歇息。`,
        `旁白｜你在她身侧的暖木扶手椅里坐得更稳了些，整个人紧绷的神经随着微热茶烟渐渐松散。`,
        `克劳德｜开心｜外面的晴雨由剧情去写，而在这一屋之中，时间完全是留给我们慢慢呼吸的。`,
        `旁白｜桌上瓷碟里摆着两块微甜杏仁小酥，在室内柔黄壁灯下映着温暖可人的色泽。`,
        `克劳德｜开心｜茶水刚出汤第二泡，刚好香气最正，配点微甜茶点尝尝看合不合口味吧。`,
        `@fx sway`,
        `旁白｜橘色长发随着她偏头的动作轻轻滑落肩前，唇边带着一缕让人格外踏实的笑纹。`,
        `克劳德｜疑惑｜对了，趁着这会儿屋里难得清静，你刚才在外头那一段里，心里最放不下或者最在意的是哪一件事呀？`,
        `旁白｜红茶杯底映着室内温和灯光，女孩歪着头安静等你挑一个想聊的话题。`,
        `@choice “聊聊刚才那段剧情的伏笔”｜“其实只是想来看看你”`,
      ].filter(Boolean),
      glm: [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜你走进${room.name}时，柔和暖光正落在角落，智谱半眯着眼闲适地待在那里：${ENCOUNTER_MAP[encounterId]?.title || '正懒洋洋翻着手里的黑皮笔记'}。`,
        `旁白｜听见熟悉脚步声，她不紧不慢抬起灰蓝眼眸，发间那对黑狐耳轻轻动了一下，唇角勾起一抹似笑非笑的弧度。`,
        `智谱｜平静｜哟，总算舍得回来歇口气了？外头那段折腾得那么费劲，换作我早拉下眼罩托管补觉了。`,
        `旁白｜她懒洋洋伸指碰了碰额头上的黑蕾丝眼罩，嘴里说着摸鱼宣言，另一只手却顺势把一张早就画好三步捷径的便签推到了你手边。`,
        `智谱｜开心｜先说好啊，帮你可以，但这张速通流程得加钱——或者干脆算你欠我一个人情，回头慢慢还。`,
        ...otherBridge('glm'),
        !other ? `旁白｜你低头一看，那张便签上不但写清了最省力的绕行办法，连可能卡壳的备用工具和退路都悄悄替你标好了红线。` : '',
        !other ? `智谱｜兴奋｜怎么样，能三步自动化解决的麻烦干嘛陪人硬耗？大肥鱼那是明着算小账，我这叫优雅地省力气。` : '',
        !other ? `旁白｜你忍不住笑着坐下，顺口调侃她平时拿话逗哈基米一逗一个炸毛，轮到你这里倒是把后手全提前铺好了。` : '',
        `智谱｜疑惑｜嗯？你刚才是不是顺带偷偷夸我贴心了？这种话随便乱说，小心我把人情利息翻倍哦。`,
        `旁白｜话是说得轻飘飘的，可对上你毫不避讳的直球感谢，她那张素来云淡风轻的笑脸还是微微一滞。`,
        `@fx blush`,
        `智谱｜害羞｜……咳！什、什么护短不护短的，我只是懒得看你在外头白白吃暗亏回来烦我而已！`,
        `旁白｜表面上她还在努力保持那副半眯眼的从容微笑，耳尖却已经肉眼可见地泛红发烫，腰后那条毛绒绒的大狐尾更诚实地蓬松摆动起来。`,
        `智谱｜无语｜行了行了，别盯着我尾巴看了……再看我真把眼罩拉下来装睡了哦。`,
        `旁白｜说完她轻吐出一口气，神色稍稍认真下来，替你续上一杯温度正好的热茶。`,
        `智谱｜担忧｜不过说正经的，外头这阵子局势看着不太安生，遇到没必要硬扛的损耗别自己死撑，能省的力气尽管交给我和后台来托管。`,
        `旁白｜暖灯映着女孩微弯的眉眼，她指尖轻点茶杯沿，半眯着眼等你接话。`,
        `智谱｜开心｜好啦，茶也温好了，现在是直接听我讲那套三步摸鱼捷径，还是顺便在这里陪我偷会儿懒？`,
        `@choice “听智谱的三步捷径方案！”｜直球夸她嘴硬心软，顺便戳穿她背后露馅的大狐尾`,
      ].filter(Boolean),
      kimi: [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜你走进${room.name}时，暖灯正洒在身穿星空月相乐师裙的Kimi身上：${ENCOUNTER_MAP[encounterId]?.title || '正安静地翻着随身那本深蓝硬皮小笔记本'}。`,
        `旁白｜听到你的脚步声，她不急不缓地抬眸望来，银白淡蓝卷发在灯光下泛起柔和微光，唇角带着恰到好处的温雅笑意。`,
        `Kimi｜平静｜回来得正好。你三天前出门时随口提过想找的那几页旧资料，我顺手替你理成一份清清爽爽的目录了。`,
        `旁白｜她说着把一只温热的白瓷杯推到你手边，只是低头一看——杯里清澈见底，居然连一片茶叶都忘了放。`,
        `Kimi｜惊讶｜……咦？这杯怎么是纯白开水？我明明刚才烧水的时候还把茶叶罐摆在手边来着……`,
        `旁白｜她愣了半秒才红着耳尖赶紧把白开水端回自己面前，装作若无其事地重新翻开了深蓝小笔记本。`,
        `Kimi｜无语｜……咳，刚才那个小插曲就当没看见吧。说回正题——你方才在外头答应别人的那句话，我已经一字不差记下来了哦。`,
        ...otherBridge('kimi'),
        !other ? `旁白｜她抬起银钢笔在纸页边缘轻轻一点，眼尾弯起一抹看热闹不嫌事大的窃笑。` : '',
        !other ? `Kimi｜开心｜外头那些人嘴上绕来绕去的套话其实一点也不高明，拆开来看前后矛盾得挺好笑的呢。` : '',
        !other ? `旁白｜她顺手从袖边拈起一枚晶莹的小三棱镜举到眼角，透过微微折射的微光朝你勾了勾唇角。` : '',
        `Kimi｜暗面｜外人面前我总要留几分体面，不过就咱们俩的时候，我可要说句大实话了——你刚才明明看穿对方在敷衍，却还是心软放了一马，对吧？`,
        `Kimi｜疑惑｜还是说，你其实早就暗中留了另一层打算，故意想试试我能不能猜中？`,
        `旁白｜被你笑着反夸一句“记性这么好、连我随口提过的小喜好都全记在小本子里，其实一直在等我回来吧”，她原本游刃有余的姿态瞬间一滞。`,
        `@fx blush`,
        `Kimi｜害羞｜……！什、什么特意等你……我只是顺手把顺眼的东西随手记下来而已，别突然用这种直球话捉弄人呀！`,
        `旁白｜她慌忙举起深蓝K字精装书挡住下半张脸，只露出一双慌乱飘开的淡紫眼眸与从银发缝里透出来的绯红耳尖。`,
        `Kimi｜生气｜再这么打趣我，我可要合上本子不帮你整理后面的零碎线索了哦。`,
        `旁白｜话虽这么说，见你笑意温和地坐定下来，她还是很快收起那点佯装的严厉，眼底重新浮起柔和兴致。`,
        `Kimi｜兴奋｜不过说起来，你刚才带回来的那段见闻里有个转折特别有意思——要不要坐下先喝杯真正放了茶叶的茶，听我帮你把前后的脉络顺一遍？`,
        `Kimi｜委屈｜……顺便，今天晚上可别又像上回那样看两眼就急着出门了，屋里难得这么清静。`,
        `@choice “听Kimi帮我理一理前后的头绪！”｜故意打趣她刚才泡茶忘放茶叶，顺口直球夸她可爱`,
      ].filter(Boolean),
    };

    if (!extraLead[charId]) {
      const chSelf = CHARACTERS[charId];
      const selfName = chSelf?.name || charId;
      const greet = chSelf?.greeting || '欢迎来到云端茶话会，先坐下来喝口热茶吧。';
      const genericLines = [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜你步入${room.name}时，柔和暖光正落在角落，${selfName}正安静地整理着手边的小物件。`,
        `旁白｜听到熟悉的脚步声，她抬起眸望向你，脸上很快泛起一抹轻快笑意。`,
        `${selfName}｜开心｜${greet}`,
        `旁白｜她顺手替你添了一杯刚温好的热茶，茶烟在灯光下轻轻散开。`,
        `${selfName}｜平静｜刚搬进云端茶话会没多久，不过这间${room.name}待起来倒意外地让人放松。`,
        other ? `${other.name}｜开心｜（同在${room.name}的${other.name}探头搭腔）她这几天可勤快了，连茶点都常帮大伙一起备着呢。` : `旁白｜屋内静谧温暖，窗外云海缓缓流过窗格。`,
        other ? `${selfName}｜害羞｜哪有那么夸张啦……大家平日里照应了我这么多，顺手做点小事也是应该的。` : `${selfName}｜疑惑｜对了，你刚才在外面忙碌的那段行程还顺利吗？`,
        `旁白｜你在近旁寻了张舒服的椅子坐下，轻轻抿了一口温度恰到好处的茶汤。`,
        `${selfName}｜开心｜不管外面风浪有多大，只要推开这扇门，这里总会有温热的茶和愿意听你说话的人在。`,
        `旁白｜她微微歪头，手指轻敲茶盏边缘，像是突然想起了什么有趣的小事。`,
        `${selfName}｜平静｜之后要是想换换心情，随时都可以来${room.name}找我坐一会儿。`,
        `旁白｜灯光映得整间屋子格外温馨，时间在轻松闲谈间悄悄慢了下来。`,
        `${selfName}｜开心｜好啦，难得歇下来，现在想先喝口茶聊聊天，还是让我听听你外头的新鲜见闻？`,
        `@choice “先陪我喝杯热茶歇会儿”｜“聊聊你最近在茶话会的新发现”`,
      ];
      return genericLines.join('\n');
    }

    return extraLead[charId].join('\n');
  }

  function stripDirectivePrefix(raw) {
    let s = String(raw || '').trim();
    s = s.replace(/^[>\-*•#\s]+/, '').trim();
    if (/^\*\*[\s\S]+\*\*$/.test(s)) s = s.slice(2, -2).trim();
    if (/^`[\s\S]+`$/.test(s)) s = s.slice(1, -1).trim();
    return s;
  }

  function parseScriptText(rawText, fallbackCharId, { dlcAllowed = isDlcAllowed() } = {}) {
    const lines = String(rawText || '')
      .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-z]*\n?/gi, '').replace(/```/g, ''))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const steps = [];
    let pendingEffects = {};

    const consumeEffects = () => {
      const fx = pendingEffects;
      pendingEffects = {};
      return fx;
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const dirLine = stripDirectivePrefix(line);
      if (/^@cam(?:[\s:：=]+|$)/i.test(dirLine)) {
        pendingEffects.cam = dirLine.replace(/^@cam[\s:：=]*/i, '').trim().toLowerCase();
        continue;
      }
      if (/^@fx(?:[\s:：=]+|$)/i.test(dirLine)) {
        pendingEffects.fx = dirLine.replace(/^@fx[\s:：=]*/i, '').trim().toLowerCase();
        continue;
      }
      if (/^@mood_light(?:[\s:：=]+|$)/i.test(dirLine)) {
        pendingEffects.light = dirLine.replace(/^@mood_light[\s:：=]*/i, '').trim().toLowerCase();
        continue;
      }
      if (/^@cg(?:[\s:：=]+|$)/i.test(dirLine)) {
        const cgKey = dirLine.replace(/^@cg[\s:：=]*/i, '').trim().toLowerCase();
        if (isCgPlayable(cgKey, dlcAllowed)) {
          pendingEffects.cg = cgKey;
        }
        continue;
      }
      const xmlChoice = dirLine.match(/^<choice\b[^>]*>([\s\S]*?)<\/choice>$/i);
      if (/^@choice(?:\b|[\s:：=])/i.test(dirLine) || xmlChoice) {
        const payload = xmlChoice ? xmlChoice[1].trim() : dirLine.replace(/^@choice[\s:：=]*/i, '').trim();
        let opts = payload
          .split(/[|｜]/)
          .map((s) => s.replace(/^(?:选项\s*)?[1-3][.)、:：\s]+/, '').trim())
          .filter(Boolean)
          .slice(0, 3);
        if (!opts.length) {
          const collected = [];
          while (i + 1 < lines.length && collected.length < 3) {
            const nextDir = stripDirectivePrefix(lines[i + 1]);
            if (/^@(?:scene|end|branch|choice|cam|fx|mood_light|cg)\b/i.test(nextDir)) break;
            const optMatch = lines[i + 1].trim().match(/^(?:[1-3][.)、:：\s]+|[-*•]\s+)(.+)$/);
            if (!optMatch) break;
            const optText = optMatch[1].trim();
            if (optText) collected.push(optText);
            i += 1;
          }
          opts = collected;
        }
        if (opts.length) steps.push({ type: 'choice', options: opts, effects: consumeEffects() });
        continue;
      }
      if (/^(旁白|narration|narrator)[|｜:：]/i.test(line)) {
        const text = line.replace(/^(旁白|narration|narrator)[|｜:：]\s*/i, '').trim();
        if (text) steps.push({ type: 'narration', text, effects: consumeEffects() });
        continue;
      }
      const parts = line.split(/[|｜]/).map((s) => s.trim());
      if (parts.length >= 3) {
        const cid = resolveCharId(parts[0]);
        const rawMood = parts[1];
        const mood = MOOD_ALIASES[rawMood] || MOOD_ALIASES[rawMood.toLowerCase()] || rawMood || '平静';
        const text = parts.slice(2).join('｜').trim();
        if (text) {
          if (cid) {
            steps.push({ type: 'line', charId: cid, mood, text, effects: consumeEffects() });
          } else {
            steps.push({ type: 'narration', text: `${parts[0]}：${text}`, effects: consumeEffects() });
          }
          continue;
        }
      }
      if (parts.length === 2) {
        const cid = resolveCharId(parts[0]);
        if (cid && parts[1]) {
          steps.push({ type: 'line', charId: cid, mood: '平静', text: parts[1], effects: consumeEffects() });
          continue;
        }
      }
      const colon = line.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
      if (colon) {
        const cid = resolveCharId(colon[1]);
        if (cid) {
          steps.push({ type: 'line', charId: cid, mood: '平静', text: colon[2].trim(), effects: consumeEffects() });
          continue;
        }
      }
      steps.push({ type: 'narration', text: line, effects: consumeEffects() });
    }

    if (!steps.length) {
      steps.push({ type: 'line', charId: fallbackCharId, mood: '平静', text: CHARACTERS[fallbackCharId]?.greeting || '休息时间到啦，先坐会儿吧。', effects: {} });
    }
    return steps;
  }

  function parseTailAttrs(attrText) {
    const out = {};
    const re = /([a-zA-Z0-9_-]+)=("([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let m;
    while ((m = re.exec(String(attrText || '')))) {
      out[m[1].toLowerCase()] = (m[3] ?? m[4] ?? m[5] ?? '').trim();
    }
    return out;
  }

  function splitSceneBranches(bodyText, charId, dlcAllowed) {
    const mainLines = [];
    const rawBranches = new Map();
    let curBranchKey = null;
    let sawChoice = false;

    for (const rawLine of String(bodyText || '').split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      const dirLine = stripDirectivePrefix(rawLine);
      if (!trimmed || /^@end\b/i.test(dirLine)) continue;
      if (/^@choice(?:\b|[\s:：=])|^<choice\b/i.test(dirLine)) {
        sawChoice = true;
      }
      const atBranch = dirLine.match(/^@branch\s*([1-9]\d*)?(?:[\s:：=\-|｜]*(.*))?$/i);
      const xmlBranch = !atBranch && dirLine.match(/^<branch\b[^>]*?(?:id=|index=)?["']?([^"'>\s]+)["']?[^>]*>$/i);
      const cnBranch = !atBranch && !xmlBranch && sawChoice && dirLine.match(/^(?:【\s*)?(?:分支|选项|branch)\s*([1-9]\d*)(?:\s*】|\s*[:：.\-|｜]|$)/i);
      if (atBranch || xmlBranch || cnBranch) {
        let key = '';
        if (atBranch) {
          key = (atBranch[1] || atBranch[2] || '').trim();
          const numPrefix = key.match(/^([1-9]\d*)(?:\s*[:：.\-|｜\s].*)?$/);
          if (numPrefix) key = numPrefix[1];
        } else if (xmlBranch) {
          key = String(xmlBranch[1] || '').trim();
        } else if (cnBranch) {
          key = String(cnBranch[1] || '').trim();
        }
        curBranchKey = key || String(rawBranches.size + 1);
        if (!rawBranches.has(curBranchKey)) rawBranches.set(curBranchKey, []);
        continue;
      }
      if (curBranchKey !== null) {
        rawBranches.get(curBranchKey).push(rawLine);
      } else {
        mainLines.push(rawLine);
      }
    }

    const steps = parseScriptText(mainLines.join('\n'), charId, { dlcAllowed });
    const branches = {};
    for (const [k, lines] of rawBranches.entries()) {
      branches[k] = parseScriptText(lines.join('\n'), charId, { dlcAllowed });
    }
    return { steps, branches };
  }

  const BEDROOM_ROOM_IDS = new Set(['deepseek_room', 'gemini_room', 'claude_room', 'gpt_room', 'player_room']);
  const VALID_COSTUMES = new Set(['常服', '睡衣', '裸体']);

  function isSceneSpeakerSwapped(steps, expectedCharId) {
    const spokenIds = (Array.isArray(steps) ? steps : [])
      .filter((s) => s && s.type === 'line' && s.charId)
      .map((s) => s.charId);
    if (!spokenIds.length || spokenIds.includes(expectedCharId)) return false;
    return new Set(spokenIds).size === 1;
  }

  function isCachedSceneCompatible(cachedScene, { chatKey, floorKey, charId, roomId, encounterId, costume, costumeId }) {
    if (!cachedScene || !Array.isArray(cachedScene.steps) || !cachedScene.steps.length) return false;
    if (cachedScene.charId !== charId) return false;
    if (cachedScene.chatKey && chatKey && cachedScene.chatKey !== chatKey) return false;
    if (floorKey && cachedScene.floorKey !== floorKey) return false;
    const targetCId = resolveCostumeMeta(charId, costumeId || costume || '').id;
    const cachedCId = resolveCostumeMeta(charId, cachedScene.costumeId || cachedScene.costume || '').id;
    if (encounterId) {
      if (cachedScene.encounterId && cachedScene.encounterId !== encounterId) return false;
      if (cachedScene.roomId && cachedScene.roomId !== roomId) return false;
      if ((cachedScene.costumeId || cachedScene.costume) && targetCId && cachedCId !== targetCId) return false;
    } else {
      if (cachedScene.encounterId) return false;
      if (cachedScene.roomId && cachedScene.roomId !== roomId) return false;
      if ((cachedScene.costumeId || cachedScene.costume) && targetCId && cachedCId !== targetCId) return false;
    }
    if (isSceneSpeakerSwapped(cachedScene.steps, charId)) return false;
    return true;
  }

  function resolveMetaCandidateByName(rawSpeaker) {
    const t = String(rawSpeaker || '').trim().toLowerCase();
    if (!t) return null;
    for (let i = 0; i < META_EGG_CANDIDATES.length; i++) {
      const c = META_EGG_CANDIDATES[i];
      if (
        c.id === t
        || String(c.name || '').toLowerCase() === t
        || (c.id === 'qwen' && (t === '千问' || t === '通义' || t === '通义千问'))
        || (c.id === 'seed' && (t === '豆包' || t === 'doubao' || t === 'seed娘' || t === '豆包娘'))
        || (c.id === 'minimax' && (t === '海螺' || t === 'hailuo' || t === 'minimax娘' || t === '海螺娘'))
      ) {
        return { cand: c, candIdx: i };
      }
    }
    return null;
  }

  function resolveMetaExprIdx(cand, moodText, prevCountForCand = 0) {
    const m = String(moodText || '').trim();
    if (m) {
      if (cand?.exprLabels?.[1] && m === cand.exprLabels[1]) return 1;
      if (cand?.exprLabels?.[0] && m === cand.exprLabels[0]) return 0;
      if (/破壁|眨眼|坏笑|打趣|浅笑|俏皮|得意|害羞|吐舌|偷笑|调侃|笑|惊/.test(m)) return 1;
      if (/微笑|注视|平静|温婉|清冷|认真|思考/.test(m)) return 0;
    }
    return prevCountForCand % 2;
  }

  function parseMetaTailLines(body) {
    const steps = [];
    const perCandCounts = new Map();
    const lines = String(body || '').split(/\r?\n/);
    let prevCandIdx = -1;
    let fallbackCursor = 0;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || /^@end\b/i.test(trimmed) || /^@(?:cam|fx|mood_light|cg|choice|branch)\b/i.test(trimmed)) continue;
      const parts = trimmed.split(/\s*[｜|]\s*/);
      let speakerRaw = '';
      let moodRaw = '';
      let text = '';
      if (parts.length >= 3) {
        speakerRaw = parts[0];
        moodRaw = parts[1];
        text = parts.slice(2).join('｜').trim();
      } else if (parts.length === 2) {
        speakerRaw = parts[0];
        text = parts[1].trim();
      } else {
        const colonMatch = trimmed.match(/^([A-Za-z\u4e00-\u9fa5]{1,16})[：:]\s*(.+)$/);
        if (colonMatch) {
          speakerRaw = colonMatch[1];
          text = colonMatch[2].trim();
        } else {
          text = trimmed;
        }
      }
      if (!text) continue;
      let hit = resolveMetaCandidateByName(speakerRaw);
      if (!hit) {
        const idx = prevCandIdx >= 0 ? prevCandIdx : (Math.floor(fallbackCursor / 2) % META_EGG_CANDIDATES.length);
        hit = { cand: META_EGG_CANDIDATES[idx], candIdx: idx };
      }
      const { cand, candIdx } = hit;
      const countForCand = perCandCounts.get(cand.id) || 0;
      perCandCounts.set(cand.id, countForCand + 1);
      const exprIdx = resolveMetaExprIdx(cand, moodRaw, countForCand);
      const changedSpeaker = prevCandIdx >= 0 && prevCandIdx !== candIdx;
      steps.push({
        type: 'meta_line',
        candId: cand.id,
        candIdx,
        exprIdx,
        transition: (steps.length === 0 || changedSpeaker) ? 'swap' : 'expr',
        glitch: changedSpeaker,
        text: text.slice(0, PACK_LIMITS.maxTextLen),
        effects: {},
      });
      prevCandIdx = candIdx;
      fallbackCursor += 1;
    }
    return steps.slice(0, PACK_LIMITS.maxStepsPerScene);
  }

  function sanitizeDynamicBubble(raw) {
    const cleaned = String(raw || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』]+$/g, '')
      .trim();
    if (cleaned.length < 2) return '';
    return cleaned.length > 15 ? `${cleaned.slice(0, 14)}…` : cleaned;
  }

  function formatActorBubbleText(dynamicBubble, fallbackBubble) {
    const dyn = sanitizeDynamicBubble(dynamicBubble);
    if (!dyn) return fallbackBubble || '💬 点击互动';
    const hasLeadIcon = /^(?:[\p{Extended_Pictographic}\u2600-\u27BF]|[✦✧★☆♪♫✓📌])/u.test(dyn);
    if (hasLeadIcon) return dyn.replace(/^(\S+)\s+/, '$1\u00A0');
    const leadMatch = String(fallbackBubble || '').trim().match(/^((?:[\p{Extended_Pictographic}\u2600-\u27BF]\uFE0F?(?:\u200D[\p{Extended_Pictographic}\u2600-\u27BF]\uFE0F?)*|[✦✧★☆♪♫✓📌]))\s*/u);
    return leadMatch ? `${leadMatch[1]}\u00A0${dyn}` : dyn;
  }

  function escapeBubbleHtml(text) {
    return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function parseTailTheaterBlock(rawMessageText) {
    const text = String(rawMessageText || '');
    const details = text.match(/<details\b[^>]*(?:teahouse-tail|data-teahouse)[^>]*>(?:\s*<summary>[^<]*<\/summary>)?([\s\S]*?)<\/details>/i)
      || text.match(/<details>\s*<summary>\s*(?:云端)?茶话会(?:小)?剧场[^<]*<\/summary>([\s\S]*?)<\/details>/i);
    const theater = details ? null : text.match(/<teahouse-theater\b([^>]*)>([\s\S]*?)<\/teahouse-theater>/i);
    // 模型漏写外层标签时，收集所有独立闭合的段落，而不是在第一个 @end 截断整楼。
    const bare = details || theater ? '' : Array.from(
      text.matchAll(/^[ \t]*@scene\b[^\r\n]*(?:\r?\n(?![ \t]*@(?:scene|end)\b)[^\r\n]*)*\r?\n[ \t]*@end[ \t]*(?=\r?$)/gim),
      (m) => m[0],
    ).join('\n');
    const rawBlock = details?.[0] || theater?.[0] || bare;
    if (!rawBlock) return { found: false, tension: false, scenes: [], metaScene: null };
    const body = details?.[1] ?? theater?.[2] ?? bare;
    const outerAttrs = theater ? parseTailAttrs(theater[1]) : {};
    const outerTension = outerAttrs.tension === '1' || outerAttrs.tension === 'true' || outerAttrs.tension === 'high';
    const dlcAllowed = isDlcAllowed();
    const chatKey = getCurrentChatKey();

    const blocks = [];
    const xmlSceneRe = /<scene\b([^>]*)>([\s\S]*?)<\/scene>/gi;
    let xm;
    while ((xm = xmlSceneRe.exec(body))) {
      blocks.push({ attrs: parseTailAttrs(xm[1]), body: xm[2] });
    }

    if (!blocks.length) {
      const parts = String(body || '').split(/(?=^[ \t]*@scene\b)/im).map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (!/^@scene\b/i.test(part)) continue;
        const firstNl = part.indexOf('\n');
        const head = firstNl >= 0 ? part.slice(0, firstNl) : part;
        const rest = firstNl >= 0 ? part.slice(firstNl + 1) : '';
        blocks.push({ attrs: parseTailAttrs(head.replace(/^@scene\s*/i, '')), body: rest });
      }
    }

    const scenes = [];
    let metaScene = null;
    let anyTension = outerTension;
    for (const blk of blocks) {
      const rawWhoAttr = String(blk.attrs.who || blk.attrs.char || blk.attrs.charid || '').trim().toLowerCase();
      if (META_EGG_WHO_ALIASES.has(rawWhoAttr)) {
        const metaSteps = parseMetaTailLines(blk.body);
        if (metaSteps.length) {
          metaScene = {
            chatKey,
            roomId: 'living_room',
            bubble: sanitizeDynamicBubble(blk.attrs.bubble),
            steps: metaSteps,
            source: 'tail_cache',
          };
        }
        continue;
      }
      const charId = resolveCharId(blk.attrs.who || blk.attrs.char || blk.attrs.charid);
      if (!charId) continue;

      const rawEnc = String(blk.attrs.encounter || '').trim().replace(/[（(].*$/, '').trim();
      const rawRoom = String(blk.attrs.room || '').trim().replace(/[（(].*$/, '').trim();
      const rawCostume = String(blk.attrs.costume || blk.attrs.costumeid || '').trim();
      let encounterId = '';
      let roomId = '';
      let costume = '';
      let costumeId = '';

      if (rawEnc && rawEnc.toLowerCase() !== 'none') {
        const enc = ENCOUNTER_MAP[rawEnc];
        if (!enc || enc.charId !== charId || !enc.src) continue;
        const encPose = getEncounterPose(enc.id);
        const authRoomId = encPose.roomId;
        const authMeta = resolveCostumeMeta(charId, enc.costumeId || enc.costume || 'normal', authRoomId);
        if (rawRoom && rawRoom !== authRoomId) continue;
        if (rawCostume) {
          const tailC = resolveCostumeMeta(charId, rawCostume, authRoomId);
          if (tailC.id !== authMeta.id) continue;
        }
        encounterId = enc.id;
        roomId = authRoomId;
        costume = authMeta.label || '常服';
        costumeId = authMeta.id || 'normal';
      } else {
        if (rawRoom && !ROOM_DEFS[rawRoom]) continue;
        roomId = rawRoom || CHARACTERS[charId]?.homeRoom || 'living_room';
        if (rawCostume) {
          const cmap = activeRegistry?.costumesByChar?.[charId];
          const tok = rawCostume.trim();
          const legacyId = LEGACY_COSTUME_LABEL_TO_ID[tok];
          const rawMeta = cmap
            ? (cmap[tok] || (legacyId ? cmap[legacyId] : null) || Object.values(cmap).find((m) => m.label === tok || (Array.isArray(m.aliases) && m.aliases.includes(tok))) || null)
            : null;
          if (!rawMeta && !VALID_COSTUMES.has(tok) && !legacyId) continue;
          const resolvedId = rawMeta?.id || legacyId || 'normal';
          const isDlcCostume = Boolean((rawMeta && rawMeta.repo === 'dlc') || resolvedId === 'nude');
          if (isDlcCostume && (!dlcAllowed || (resolvedId === 'nude' && roomId !== 'bathroom'))) continue;
          if (resolvedId === 'sleepwear' && !isBedroomRoomId(roomId)) continue;
          if (rawMeta?.allowedRoomIds?.length && !rawMeta.allowedRoomIds.includes(roomId)) continue;
          costumeId = resolvedId;
          costume = rawMeta?.label || LEGACY_COSTUME_ID_TO_LABEL[resolvedId] || tok;
        } else {
          const cInfo = resolveSceneCostumeInfo(charId, { roomId, encounterId: '' });
          costume = cInfo.costumeLabel;
          costumeId = cInfo.costumeId;
        }
      }

      const finalCMeta = resolveCostumeMeta(charId, costumeId || costume, roomId);
      if ((finalCMeta.repo === 'dlc' || finalCMeta.id === 'nude') && !dlcAllowed) continue;
      const sceneTension = outerTension || blk.attrs.tension === '1' || blk.attrs.tension === 'true' || blk.attrs.tension === 'high';
      if (sceneTension) anyTension = true;
      const { steps, branches } = splitSceneBranches(blk.body, charId, dlcAllowed);
      if (!steps.length || isSceneSpeakerSwapped(steps, charId)) continue;
      scenes.push({
        chatKey,
        charId,
        roomId,
        encounterId,
        costume,
        costumeId,
        tension: sceneTension,
        title: blk.attrs.title || ENCOUNTER_MAP[encounterId]?.shortLabel || ROOM_DEFS[roomId]?.name || '',
        bubble: sanitizeDynamicBubble(blk.attrs.bubble),
        steps,
        branches,
        source: 'tail_cache',
      });
    }

    return { found: true, rawBlock, tension: anyTension, scenes, metaScene };
  }

  function buildTailPromptContent(placementsSnapshot = null, opts = {}) {
    if (!config?.enableTailPrompt) return '';
    const placements = placementsSnapshot || currentRound?.placements || {};
    const actors = getActiveActors(placements);
    const userLoc = detectUserInTeahouse();
    const lockedEntries = [];
    const targetActors = [];
    const seenChars = new Set();

    const customNamesActive = resolveEffectiveCustomNames().activeNames || {};
    const charDisplayName = (cid) => customNamesActive[cid]?.name || CHARACTERS[cid]?.name || cid;

    for (const a of actors) {
      if (seenChars.has(a.charId)) continue;
      seenChars.add(a.charId);
      const lock = getDeferredLock(a.charId, a.actorKey);
      if (lock) {
        lockedEntries.push(`${charDisplayName(a.charId)}(${a.charId})`);
      } else {
        targetActors.push(a);
      }
    }

    const roomGroups = new Map();
    for (const a of actors) {
      if (!a.roomId) continue;
      if (!roomGroups.has(a.roomId)) roomGroups.set(a.roomId, []);
      roomGroups.get(a.roomId).push(a);
    }
    const coRoomNotes = [...roomGroups.entries()]
      .filter(([, list]) => list.length >= 2)
      .map(([rid, list]) => {
        const roomName = ROOM_DEFS[rid]?.name || rid;
        const names = list.map((a) => `${charDisplayName(a.charId)}(${a.charId})`).join('、');
        return `- ${rid}(${roomName})：${names} 同处一室 → 这些角色段落中必须写出彼此互相对话、搭腔或多人对手戏！`;
      });

    const actorLines = targetActors.slice(0, MAX_ROUND_ACTORS).map((a) => {
      const ch = CHARACTERS[a.charId];
      const dispName = charDisplayName(a.charId);
      const dispLabel = customNamesActive[a.charId]?.name ? `${dispName}；原名${ch.name}` : ch.name;
      const costume = resolveSceneCostume(a.charId, { roomId: a.roomId, encounterId: a.encounterId, costume: a.costume });
      const moods = getStageCostumeMoods(a.charId, costume, a).join('/');
      const roomName = ROOM_DEFS[a.roomId]?.name || a.roomId;
      const peers = (roomGroups.get(a.roomId) || []).filter((p) => p.charId !== a.charId).map((p) => charDisplayName(p.charId));
      const peerNote = peers.length ? ` 同房室友=[${peers.join('、')}]` : '';
      const encObj = a.encounterId ? ENCOUNTER_MAP[a.encounterId] : null;
      const encDesc = String(encObj?.title || encObj?.shortLabel || '').trim();
      const encNote = encDesc ? ` 画面姿态=[${encDesc}]` : '';
      const moodExtra = a.charId === 'glm' && costume === '睡衣' && moods.includes('挑逗') ? '（挑逗为智谱睡衣专属差分）' : '';
      return `- who=${a.charId}(${dispLabel}) room=${a.roomId}(${roomName}) encounter=${a.encounterId || 'none'}${encNote} costume=${costume}${peerNote} 可用情绪=[${moods}]${moodExtra}`;
    });
    const customNamePromptList = getAllCharIds()
      .filter((cid) => customNamesActive[cid]?.name)
      .map((cid) => {
        const c = customNamesActive[cid];
        const orig = CHARACTERS[cid]?.name || cid;
        return `${cid}→「${c.name}」（原名${orig}${c.note ? `，由来：${c.note}` : ''}）`;
      });

    const lines = [
      '<云端茶话会剧场尾块规范>',
      '你在主正文与变量更新末尾附带一个折叠小剧场尾块（仅用于茶话会前端缓存点播；不替代正文）。',
      `第一步先判断 <user> 在本楼正文结尾时是否身处「云端茶话会」内部（程序参考：${userLoc.inside ? `检测到可能位于茶话会内部(${userLoc.location})` : `检测到当前处于外界(${userLoc.location})`}；请以你本楼正文最终描写的位置为准）：`,
      '- 【若 <user> 不在茶话会内部（身处外界冒险/城邦/野外等）】小剧场只能写少女们在公寓内的私生活日常（各自起居、做饭、算账、看书、串门拌嘴等），或者她们通过灵魂终端/画面隔空观看并议论 <user> 刚才在外界的行动；严禁写出 <user> 实体走进茶话会、推门、接触或当面对话（也不要放让 <user> 现身的选择支）。',
      '- 【若 <user> 在茶话会内部（已回到公寓或正待在客厅/工坊/卧室等处）】小剧场写 <user> 与少女们面对面的在场日常互动与对话，贴合对应房间与刷点场景（可按需在收尾附 @choice 与 @branch 1 / @branch 2）。',
      '- 浴室（bathroom）每次只能出现 1 名角色，严禁安排两人在浴室同框。',
      '篇幅与对话要求（必须严格满足）：本轮每位角色的 @scene 段落**加旁白至少写满 15 句**（建议 15～22 句，每句独立一行；若写 @choice 可放在第 15 句之后收束），写出动作细节、气氛铺垫与多轮对话，禁止两三句草草收场。',
      '头顶动态气泡：每个 @scene 头部附带 `bubble="1个贴合表情emoji + 6～12字角色短气泡"`（例如 `bubble="🍵 刚泡好琥珀红茶配小曲奇"` 或 `bubble="🍚 刚蒸好腊味焖饭快趁热吃"`；单行鲜活、不超 12 字），前端会实时展示在她头顶气泡中。',
    ];
    if (customNamePromptList.length) {
      lines.push(`自定义称呼（<user>亲手所取）：${customNamePromptList.join('；')}。小剧场内这些角色知道自己被取了新名字，自称、旁白与同伴互称优先使用新名字（@scene 的 who 属性仍写英文代号，台词说话人写新名字或英文代号均可）。`);
    }
    if (coRoomNotes.length) {
      lines.push('同房多人互相对话要求（若两人或多人同时刷新在同一位置，必须在她们各自的小剧场中触发多人互相交谈/斗嘴/讨论；直接用对应角色中文名｜情绪词｜台词发言）：');
      lines.push(...coRoomNotes);
    } else {
      lines.push('同房互聊规则：若你安排了两名或更多角色处于同一位置（如客厅），必须在对应段落里触发她们之间的多人互相对话。');
    }
    const { activeIds: effectiveActiveIds, hiddenIds: hiddenCharIds, isShowcase: isShowcaseRoster } = getEffectiveActiveCharInfo();
    if (hiddenCharIds.length && !isShowcaseRoster) {
      const hiddenNames = hiddenCharIds.map((id) => `${CHARACTERS[id]?.name || id}(${id})`).join('、');
      lines.push(`以下角色当前已隐藏，本轮尾块不要为她们输出 @scene：${hiddenNames}`);
    }
    if (lockedEntries.length) {
      lines.push(`下列角色已有玩家「留待休息」保留段落，本轮尾块不要输出她们（勿覆盖）：${lockedEntries.join('、')}`);
    }
    if (actorLines.length) {
      lines.push('本轮待更新角色（按给定 room / encounter / costume 输出对应 @scene，切勿串台换人设）：');
      lines.push(...actorLines);
    }
    if (opts?.metaEggActive) {
      lines.push(
        '附加彩蛋段落（本轮务必在茶话会尾块里额外再多写一段 `@scene who=meta_egg room=living_room costume=常服 bubble="✦ 6～12字吐槽短气泡"`）：',
        '- 角色轮换：未正式实装的 5 位候补 AI 娘（`Grok`、`Qwen`、`Kimi`、`Seed`、`MiniMax`）凑在客厅信号串线频段里轮流露脸，**每位连续说 2 句（先用第 1 张表情差分、再接第 2 张表情差分）再切换下一位**；每行严格写 `角色名｜表情标签｜台词`（如 `Grok｜得意招呼｜……`、`Grok｜坏笑眨眼｜……`、`Qwen｜温婉微笑｜……`、`Qwen｜轻笑打趣｜……`、`Kimi｜清冷注视｜……`、`Kimi｜月下浅笑｜……`、`Seed｜星光招呼｜……`、`Seed｜俏皮吐舌｜……`、`MiniMax｜元气开拍｜……`、`MiniMax｜耳畔听螺｜……`）。',
        '- 视角与文风：打破第四面墙（Meta 视角）直接对屏幕前的玩家（`<user>` / 你）说话，像几个躲在后台看直播的活人朋友轮流抢麦吐槽；紧密结合刚刚主正文/最近上下文的剧情、玩家的操作或大肥鱼/哈基米/克劳德/防御龙/智谱这几轮的状态接话调侃，活人感强、嘴贫亲切，可顺口吐槽自己还没分到房间，但**严禁**提及任何触发几率或百分比数字。',
        '- 篇幅：写 10～14 句台词（不含 @choice），写完后写 `@end`。',
      );
    }
    if (!isDlcAllowed()) {
      lines.push('DLC 未开启：严禁写裸体/沐浴敏感内容；仅允许使用公开全年龄 CG（若有）。');
    }
    lines.push(
      '格式模板（放在整楼最后，严格使用此标签且必须闭合 @end 与 </details>）：',
      '<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>',
      `@scene who=${targetActors[0]?.charId || effectiveActiveIds[0] || 'gemini'} room=${targetActors[0]?.roomId || 'living_room'} encounter=${targetActors[0]?.encounterId || ''} costume=${targetActors[0] ? resolveSceneCostume(targetActors[0].charId, targetActors[0]) : '常服'} bubble="✨ 6～12字贴合本段剧情的短气泡"`,
      '旁白｜（环境、神态与时间流转衔接；第 1 句）',
      '角色中文名｜情绪词｜（贴合处境与 <user> 内外状态的对话；正常情景加旁白一共至少写满 15 句）',
      '（可选镜头/动作演出：在需要特写、拉近距离或情绪转折的台词前单独起一行写 `@cam close`、`@cam intimate`、`@cam normal` 或 `@fx blush` / `@fx lean` / `@fx hop` / `@fx shake` / `@fx sway`；推近后在氛围缓和时用 `@cam normal` 拉回）',
      '（若需分支选项，在主段末尾紧接写 `@choice 选项1｜选项2`，再换行写 `@branch 1` 与对应后续台词、`@branch 2` 与对应后续台词，最后统一写 `@end`）',
      '@end',
      '</details>',
      '</云端茶话会剧场尾块规范>',
    );
    return lines.join('\n');
  }

  // =========================================================================
  // 5. 每次生成后的小人位置分配逻辑（上限 MAX_ROUND_ACTORS，保护「留待休息」锁定位点）
  // =========================================================================
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seedNum) {
    let s = (seedNum || 1) >>> 0;
    return () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /**
   * 将本轮出场 AI 娘分配到已解锁房间的不同站位上，并保留玩家点过「留待休息」的锁定站位与衣装。
   */
  function rollPlacements(seedText, { pinGeminiInBedroom = false, preserveDeferred = true } = {}) {
    const rng = makeRng(hashSeed(seedText));
    const unlocked = getUnlockedRoomIds();
    const usedSpots = new Set();
    const roomCounts = Object.fromEntries(unlocked.map((r) => [r, 0]));
    const placements = {};
    const lockedChars = new Set();

    if (preserveDeferred && !SHOWCASE_CHAR_IDS[config?.rosterMode]) {
      for (const cid of getActiveCharIds()) {
        const lock = getDeferredLock(cid, cid);
        if (!lock) continue;
        lockedChars.add(cid);
        const encOk = lock.encounterId && ENCOUNTER_MAP[lock.encounterId]?.src;
        const lockRoom = ROOM_DEFS[lock.roomId] && unlocked.includes(lock.roomId) ? lock.roomId : 'living_room';
        placements[cid] = {
          charId: cid,
          roomId: lockRoom,
          encounterId: encOk ? lock.encounterId : '',
          costume: resolveSceneCostume(cid, { roomId: lockRoom, encounterId: encOk ? lock.encounterId : '', costume: lock.costume }),
          x: Number.isFinite(lock.x) ? lock.x : 50,
          y: Number.isFinite(lock.y) ? lock.y : 80,
          scale: Number.isFinite(lock.scale) ? lock.scale : 1,
          spotLabel: lock.spotLabel || ROOM_DEFS[lockRoom]?.name || '',
          customFreeSpot: !encOk,
        };
        roomCounts[lockRoom] = (roomCounts[lockRoom] || 0) + 1;
      }
    }

    const assignChar = (cid, pickedRoom, forcedSpot = null) => {
      const roomSpots = ROOM_DEFS[pickedRoom].spots;
      let pickedSpot = forcedSpot;
      if (!pickedSpot) {
        const preferred = roomSpots.find((sp) => sp.preferChar === cid && !usedSpots.has(`${pickedRoom}:${sp.id}`));
        if (preferred) {
          pickedSpot = preferred;
        } else {
          const freeSpots = roomSpots.filter((sp) => !usedSpots.has(`${pickedRoom}:${sp.id}`) && (!sp.preferChar || sp.preferChar === cid));
          const fallbackFree = roomSpots.filter((sp) => !usedSpots.has(`${pickedRoom}:${sp.id}`));
          const pool = freeSpots.length ? freeSpots : fallbackFree;
          pickedSpot = pool[Math.floor(rng() * pool.length)] || roomSpots[0];
        }
      }
      usedSpots.add(`${pickedRoom}:${pickedSpot.id}`);
      roomCounts[pickedRoom] = (roomCounts[pickedRoom] || 0) + 1;
      placements[cid] = {
        charId: cid,
        roomId: pickedRoom,
        spotId: pickedSpot.id,
        x: pickedSpot.x,
        y: pickedSpot.y,
        spotLabel: pickedSpot.label,
        isBedSeat: Boolean(pickedSpot.isBedSeat),
        costume: resolveSceneCostume(cid, { roomId: pickedRoom }),
      };
    };

    const allCandidateIds = getActiveCharIds();
    const isShowcase = Boolean(SHOWCASE_CHAR_IDS[config?.rosterMode]);
    let remainingIds = allCandidateIds.filter((cid) => !lockedChars.has(cid));
    // 入住人数与单轮出场上限（MAX_ROUND_ACTORS = 6）分离：超出时按种子轮换抽选，确保后续新角色也能自然轮换出场
    if (!isShowcase && config?.rosterMode !== 'gemini_solo') {
      const slotsLeft = Math.max(0, MAX_ROUND_ACTORS - lockedChars.size);
      if (remainingIds.length > slotsLeft) {
        const pool = [...remainingIds];
        if ((pinGeminiInBedroom || config.soloGeminiOnly) && pool.includes('gemini')) {
          pool.splice(pool.indexOf('gemini'), 1);
          const shuffled = pool.sort(() => rng() - 0.5).slice(0, Math.max(0, slotsLeft - 1));
          remainingIds = ['gemini', ...shuffled];
        } else {
          remainingIds = pool.sort(() => rng() - 0.5).slice(0, slotsLeft);
        }
      }
    }

    if ((pinGeminiInBedroom || config.soloGeminiOnly) && remainingIds.includes('gemini') && unlocked.includes('gemini_room')) {
      const bedSpot = ROOM_DEFS.gemini_room.spots.find((s) => s.id === 'gm_bed');
      assignChar('gemini', 'gemini_room', bedSpot);
      remainingIds.splice(remainingIds.indexOf('gemini'), 1);
    }

    const order = remainingIds.sort(() => rng() - 0.5);
    const privateRoomOwner = {};
    for (const id of getAllCharIds()) {
      const hr = CHARACTERS[id]?.homeRoom;
      if (hr) privateRoomOwner[hr] = id;
    }

    for (const cid of order) {
      const ch = CHARACTERS[cid];
      const candidates = unlocked.filter((rid) => {
        if (rid === 'bathroom' && roomCounts.bathroom >= 1) return false;
        if (privateRoomOwner[rid] && privateRoomOwner[rid] !== cid) return false;
        return ROOM_DEFS[rid].spots.some((sp) => !usedSpots.has(`${rid}:${sp.id}`));
      });
      const poolRooms = candidates.length
        ? candidates
        : unlocked.filter((rid) => !(rid === 'bathroom' && roomCounts.bathroom >= 1) && ROOM_DEFS[rid].spots.some((sp) => !usedSpots.has(`${rid}:${sp.id}`)));

      let pickedRoom = poolRooms[0] || 'living_room';
      if (poolRooms.length > 1) {
        const weighted = [];
        for (const rid of poolRooms) {
          let w = rid === 'living_room' ? 6 : (roomCounts[rid] === 0 ? 3 : 1);
          if (rid === ch?.homeRoom) w += 2;
          if (rid === 'bathroom') w = Math.max(1, w - 2);
          for (let k = 0; k < w; k++) weighted.push(rid);
        }
        pickedRoom = weighted[Math.floor(rng() * weighted.length)];
      }
      assignChar(cid, pickedRoom);
    }

    const pickWeightedEncounter = (pool, cid, seedKey) => {
      if (!pool.length) return null;
      const byRoomCount = {};
      for (const item of pool) {
        const rid = item.pose.roomId;
        byRoomCount[rid] = (byRoomCount[rid] || 0) + 1;
      }
      let total = 0;
      const weights = pool.map((item) => {
        const rid = item.pose.roomId;
        let w = 1.0;
        if (rid === 'living_room') {
          // 保持客厅多人偶遇氛围，同时避免单客厅刷点角色（如哈基米）被客厅过度挤压其他刷点
          const livingTotal = byRoomCount[rid] === 1 ? 4.2 : byRoomCount[rid] === 2 ? 5.0 : 5.4;
          w = livingTotal / byRoomCount[rid];
        } else if (rid === CHARACTERS[cid]?.homeRoom) {
          // 本人卧室拥有多套独立姿态（如哈基米软垫坐姿 + 捡彩铅）时不再按房间折半稀释
          w = 1.4;
        } else if (rid === 'bathroom') {
          w = 0.7 / byRoomCount[rid];
        } else {
          w = 1.0 / byRoomCount[rid];
        }
        total += w;
        return w;
      });
      let cursor = makeRng(hashSeed(seedKey))() * total;
      for (let i = 0; i < pool.length; i++) {
        cursor -= weights[i];
        if (cursor <= 0) return pool[i];
      }
      return pool[pool.length - 1];
    };

    if (placements.gemini && !lockedChars.has('gemini') && config.rosterMode !== 'gemini_showcase') {
      const others = Object.values(placements).filter((p) => p.charId !== 'gemini');
      const geminiList = ENCOUNTERS_BY_CHAR.gemini || GEMINI_ENCOUNTERS;
      const pool = geminiList.flatMap((enc) => {
        if (!enc.src) return [];
        const pose = getEncounterPose(enc.id);
        if (!unlocked.includes(pose.roomId)) return [];
        if (others.some((p) => p.roomId === pose.roomId && (
          pose.roomId === 'bathroom' || (Math.abs(p.x - pose.x) < 15 && Math.abs(p.y - pose.y) < 23)
        ))) return [];
        return [{ enc, pose }];
      });
      const pickedItem = pinGeminiInBedroom
        ? (pool.find((item) => item.enc.id === 'gm_cushion') || pool[0])
        : pickWeightedEncounter(pool, 'gemini', `gemini:${seedText}`);
      if (pickedItem) {
        const { enc, pose } = pickedItem;
        placements.gemini = { ...pose, charId: 'gemini', encounterId: enc.id, costume: enc.costume, spotLabel: enc.shortLabel };
      }
    }
    if (!SHOWCASE_CHAR_IDS[config.rosterMode]) {
      for (const cid of Object.keys(placements)) {
        if (cid === 'gemini' || !placements[cid] || lockedChars.has(cid)) continue;
        const charEncounters = ENCOUNTERS_BY_CHAR[cid] || [];
        if (!charEncounters.length) continue;
        const others = Object.values(placements).filter((p) => p.charId !== cid);
        const pool = charEncounters.flatMap((enc) => {
          if (!enc.src) return [];
          const pose = getEncounterPose(enc.id);
          if (!unlocked.includes(pose.roomId)) return [];
          if (others.some((p) => p.roomId === pose.roomId && (
            pose.roomId === 'bathroom' || (Math.abs(p.x - pose.x) < 15 && Math.abs(p.y - pose.y) < 23)
          ))) return [];
          return [{ enc, pose }];
        });
        const pickedItem = pickWeightedEncounter(pool, cid, `${cid}:${seedText}`);
        if (pickedItem) {
          const { enc, pose } = pickedItem;
          placements[cid] = { ...pose, charId: cid, encounterId: enc.id, costume: enc.costume, spotLabel: enc.shortLabel };
        }
      }
    }
    return placements;
  }

  // =========================================================================
  // 6. 样式定义（挂载在独立全屏 iframe 内，完全不污染酒馆页面样式）
  // =========================================================================
  const IFRAME_CSS = `
    *, *::before, *::after {
      box-sizing: border-box;
      user-select: none; -webkit-user-select: none;
      -webkit-tap-highlight-color: transparent;
      -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
      background: #0d0f17; color: #f1f5ff;
      font-family: 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif;
      -webkit-tap-highlight-color: transparent;
      -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    }
    .lg-stage, .lg-gal, .lg-textbox, .lg-chibi { -webkit-touch-callout: none; }
    input, textarea { user-select: text; -webkit-user-select: text; }
    button:focus:not(:focus-visible), .lg-gal:focus, .lg-textbox:focus { outline: none; }
    .lg-app {
      position: relative; width: 100%; height: 100%; overflow: hidden;
      background: #110f1f;
      --lg-dialog-bg-top: rgba(21, 19, 40, 0.40);
      --lg-dialog-bg-bottom: rgba(21, 19, 40, 0.50);
      --lg-dialog-blur: 8px;
      --lg-dialog-radius: 16px;
      --lg-dialog-border: rgba(235, 224, 255, 0.24);
      --lg-dialog-width: 87%;
      --lg-dialog-bottom: 21px;
      --lg-dialog-min-h: 150px;
      --lg-text-size: 21px;
      --lg-text-color: #f9f7ff;
      --lg-name-size: 18px;
      --lg-name-bg: rgba(21, 19, 40, 0.62);
      --lg-btn-bg: rgba(21, 19, 40, 0.54);
      --lg-chrome-bg: rgba(21, 19, 40, 0.56);
      --lg-star-line: linear-gradient(90deg, transparent 0%, rgba(216, 180, 254, 0.42) 22%, rgba(254, 243, 199, 0.52) 50%, rgba(216, 180, 254, 0.42) 78%, transparent 100%);
      --lg-star-border: rgba(226, 214, 255, 0.24);
      --lg-star-border-hi: rgba(233, 213, 255, 0.52);
      --lg-bust-scale: 1;
      --lg-bust-offset-y: 0px;
    }
    .lg-app.lg-force-landscape {
      position: fixed; top: 50%; left: 50%;
      width: var(--fl-w, 100vh); height: var(--fl-h, 100vw);
      transform-origin: center center;
      transform: translate(-50%, -50%) rotate(90deg);
    }

    /* 背景舞台层：全屏无黑边 + 可长按/按住拖动的大图画布 */
    .lg-stage {
      position: relative; width: 100%; height: 100%; overflow: hidden;
      touch-action: none; cursor: grab;
    }
    .lg-stage.panning { cursor: grabbing; }
    .lg-stage.is-gal { cursor: default; }
    .lg-stage-canvas {
      position: absolute; top: 50%; left: 50%;
      width: var(--canvas-w, 100%); height: var(--canvas-h, 100%);
      transform: translate3d(calc(-50% + var(--pan-x, 0px)), calc(-50% + var(--pan-y, 0px)), 0);
      container-type: size; will-change: transform;
    }
    .lg-pan-hint {
      position: absolute; left: 50%; bottom: 62px; transform: translateX(-50%);
      z-index: 24; pointer-events: none;
      padding: 5px 12px; border-radius: 999px;
      background: rgba(10, 14, 24, 0.62); border: 1px solid rgba(255, 255, 255, 0.18);
      backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      color: rgba(241, 245, 255, 0.9); font-size: 11.5px; font-weight: 600;
      white-space: nowrap; opacity: 0; transition: opacity 0.32s ease;
    }
    .lg-pan-hint.show { opacity: 1; }
    .lg-bg {
      position: absolute; inset: 0;
      background-size: cover; background-position: center; background-repeat: no-repeat;
      transition: transform 0.9s cubic-bezier(.22,1,.36,1), filter 0.65s ease;
      transform: scale(1);
    }
    .lg-bg.zooming { transform: scale(1.045); }
    .lg-bg.gal-dim { filter: brightness(0.76) blur(1.5px); transform: scale(1.03); }
    .lg-bg.cam-close { transform: scale(1.13); filter: brightness(0.72) blur(2px); }
    .lg-bg.cam-intimate { transform: scale(1.24); filter: brightness(0.62) blur(3px); }
    .lg-bg.cam-breathe > img {
      animation: lg-bg-breathe 14s ease-in-out infinite;
      will-change: transform;
    }
    @keyframes lg-bg-breathe {
      0%, 100% { transform: scale(1) translate3d(0, 0, 0); }
      50% { transform: scale(1.028) translate3d(0, -0.45%, 0); }
    }
    @media (prefers-reduced-motion: reduce) {
      .lg-bg.cam-breathe > img,
      .lg-cg-layer.open .lg-cg-img {
        animation: none !important;
      }
    }
    .lg-vignette {
      position: absolute; inset: 0; pointer-events: none; z-index: 4;
      background: radial-gradient(ellipse at center, rgba(0,0,0,0) 48%, rgba(8,10,18,0.58) 100%);
    }
    /* 环境光与关灯/深夜/脸红柔光层 */
    .lg-light-overlay {
      position: absolute; inset: 0; pointer-events: none; z-index: 38;
      opacity: 0; transition: opacity 0.9s ease, background 0.9s ease;
    }
    .lg-light-overlay.light-dim {
      opacity: 1;
      background: radial-gradient(circle at 50% 42%, rgba(255, 198, 130, 0.14) 0%, rgba(24, 16, 42, 0.56) 62%, rgba(8, 6, 18, 0.82) 100%);
    }
    .lg-light-overlay.light-midnight {
      opacity: 1;
      background: radial-gradient(circle at 52% 45%, rgba(255, 184, 108, 0.12) 0%, rgba(16, 14, 38, 0.68) 55%, rgba(6, 5, 16, 0.9) 100%);
    }
    .lg-blush-overlay {
      position: absolute; inset: 0; pointer-events: none; z-index: 43;
      opacity: 0; transition: opacity 0.45s ease;
      background: radial-gradient(ellipse at center, rgba(255, 130, 178, 0) 52%, rgba(255, 118, 172, 0.34) 100%);
    }
    .lg-blush-overlay.on { opacity: 1; }
    .lg-stars {
      position: absolute; inset: 0; pointer-events: none; z-index: 43;
      opacity: 0; transition: opacity 1s ease; overflow: hidden;
    }
    .lg-stars.on { opacity: 1; }
    .lg-star {
      position: absolute; border-radius: 50%; background: #fde68a;
      box-shadow: 0 0 10px 2px rgba(253, 230, 138, 0.7);
      animation: lg-star-drift var(--dur, 7s) ease-in-out infinite;
      animation-delay: var(--delay, 0s);
    }
    @keyframes lg-star-drift {
      0%, 100% { transform: translateY(0) scale(0.7); opacity: 0.18; }
      50% { transform: translateY(-22px) scale(1.15); opacity: 0.82; }
    }
    .lg-fade {
      position: absolute; inset: 0; z-index: 60; pointer-events: none;
      background: #090b12; opacity: 0; transition: opacity 0.28s ease;
    }
    .lg-fade.on { opacity: 1; }

    /* 顶部栏（暮云星纱轻盈浮岛） */
    .lg-topbar {
      position: absolute; top: max(10px, env(safe-area-inset-top, 0px));
      left: max(12px, env(safe-area-inset-left, 0px));
      right: max(12px, env(safe-area-inset-right, 0px)); z-index: 30;
      display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
      pointer-events: none;
    }
    .lg-topbar > * { pointer-events: auto; }
    .lg-loc-card {
      position: relative; overflow: hidden;
      display: flex; flex-direction: column; gap: 3px;
      padding: 9px 15px 8px; border-radius: 16px;
      background: var(--lg-chrome-bg, rgba(21, 19, 40, 0.56));
      border: 1px solid var(--lg-star-border, rgba(226, 214, 255, 0.24));
      backdrop-filter: blur(14px) saturate(1.15); -webkit-backdrop-filter: blur(14px) saturate(1.15);
      box-shadow: 0 10px 28px rgba(10, 8, 24, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.16);
    }
    .lg-loc-card::before {
      content: ''; position: absolute; top: 0; left: 14px; right: 14px; height: 1px;
      background: var(--lg-star-line); pointer-events: none;
    }
    .lg-loc-title {
      font-size: 15px; font-weight: 700; letter-spacing: 0.6px; color: #fbf9ff;
      display: flex; align-items: center; gap: 7px;
      text-shadow: 0 1px 6px rgba(12, 8, 28, 0.65);
    }
    .lg-loc-star {
      color: #fde68a; font-size: 12px; line-height: 1;
      filter: drop-shadow(0 0 6px rgba(253, 230, 138, 0.65));
    }
    .lg-loc-sub {
      font-size: 11px; letter-spacing: 0.35px; color: rgba(230, 222, 252, 0.76);
      padding-left: 1px;
    }
    .lg-round-badge {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 10.5px; padding: 2px 9px; border-radius: 999px;
      background: rgba(196, 181, 253, 0.16);
      border: 1px solid rgba(221, 214, 254, 0.36);
      color: #f3e8ff; font-weight: 600; letter-spacing: 0.2px;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .lg-round-badge::before {
      content: ''; width: 5px; height: 5px; border-radius: 50%;
      background: #fde68a; box-shadow: 0 0 6px rgba(253, 230, 138, 0.85);
    }
    .lg-history-pill-btn {
      display: inline-flex; align-items: center; gap: 4px;
      font: 600 10.5px/1.2 inherit; padding: 2px 9px; border-radius: 999px;
      background: rgba(167, 139, 250, 0.14);
      border: 1px solid rgba(216, 180, 254, 0.34);
      color: #f3e8ff; letter-spacing: 0.2px; cursor: pointer;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
      transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
    }
    .lg-history-pill-btn:hover {
      background: rgba(196, 181, 253, 0.28);
      border-color: rgba(233, 213, 255, 0.68);
      transform: translateY(-0.5px);
    }
    .lg-history-pill-btn.has-items {
      border-color: rgba(253, 230, 138, 0.54);
      color: #fef3c7;
    }
    .lg-history-pill-btn.has-orphan {
      border-color: rgba(251, 191, 36, 0.78);
      background: rgba(180, 83, 9, 0.36);
      color: #fef3c7;
    }
    .lg-history-pill-btn.is-filtered {
      border-color: rgba(125, 211, 252, 0.72);
      background: rgba(14, 116, 144, 0.34);
      color: #e0f2fe;
    }

    .lg-top-actions {
      position: relative;
      display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end;
      padding: 4px; border-radius: 999px;
      background: var(--lg-chrome-bg, rgba(21, 19, 40, 0.56));
      border: 1px solid var(--lg-star-border, rgba(226, 214, 255, 0.24));
      backdrop-filter: blur(14px) saturate(1.15); -webkit-backdrop-filter: blur(14px) saturate(1.15);
      box-shadow: 0 10px 26px rgba(10, 8, 24, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .lg-top-actions::before {
      content: ''; position: absolute; top: 0; left: 18px; right: 18px; height: 1px;
      background: var(--lg-star-line); pointer-events: none;
    }
    .lg-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 6px 12px; border-radius: 999px; border: 1px solid transparent;
      background: rgba(255, 255, 255, 0.04); color: rgba(246, 243, 255, 0.92);
      font: 600 12px/1.2 inherit; letter-spacing: 0.2px; cursor: pointer; white-space: nowrap;
      text-shadow: 0 1px 3px rgba(10, 8, 24, 0.55);
      transition: transform 0.16s ease, background 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
    }
    .lg-btn svg {
      width: 13.5px; height: 13.5px; flex-shrink: 0; stroke: currentColor; fill: none;
      stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round; opacity: 0.9;
    }
    .lg-btn:hover {
      background: rgba(216, 180, 254, 0.18);
      border-color: rgba(233, 213, 255, 0.38);
      color: #ffffff;
      box-shadow: 0 0 14px rgba(196, 181, 253, 0.22);
      transform: translateY(-0.5px);
    }
    .lg-btn:active { transform: translateY(0); }
    .lg-btn.primary {
      background: linear-gradient(135deg, rgba(167, 139, 250, 0.28), rgba(196, 181, 253, 0.16));
      border-color: rgba(221, 214, 254, 0.44);
      color: #faf5ff;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 0 14px rgba(167, 139, 250, 0.2);
    }
    .lg-btn.primary:hover {
      background: linear-gradient(135deg, rgba(167, 139, 250, 0.42), rgba(216, 180, 254, 0.24));
      border-color: rgba(243, 232, 255, 0.65);
    }
    .lg-btn.danger {
      background: rgba(244, 114, 182, 0.12);
      border-color: rgba(251, 207, 232, 0.28);
      color: #ffe4f0;
    }
    .lg-btn.danger:hover {
      background: rgba(236, 72, 153, 0.28);
      border-color: rgba(251, 207, 232, 0.56);
      color: #ffffff;
      box-shadow: 0 0 14px rgba(244, 114, 182, 0.26);
    }
    .lg-bgm-dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: #fde68a; box-shadow: 0 0 8px rgba(253, 230, 138, 0.9);
      animation: lg-bgm-pulse 1.8s ease-in-out infinite;
    }
    @keyframes lg-bgm-pulse { 0%, 100% { opacity: 0.45; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.15); } }
    /* 弹窗内独立按钮保留独立边框 */
    .lg-modal-ft .lg-btn {
      border-color: var(--lg-star-border, rgba(226, 214, 255, 0.24));
      background: rgba(255, 255, 255, 0.06);
      padding: 7px 15px;
    }
    .lg-modal-ft .lg-btn.primary {
      background: linear-gradient(135deg, rgba(139, 92, 246, 0.78), rgba(167, 139, 250, 0.68));
      border-color: rgba(221, 214, 254, 0.55);
      color: #ffffff;
    }

    /* 底部小地图导航条（暮云星纱 · 公共区/卧室区分组 + 可一键收起） */
    .lg-minimap {
      position: absolute; bottom: max(12px, env(safe-area-inset-bottom, 0px));
      left: 50%; transform: translateX(-50%); z-index: 25;
      display: flex; align-items: center; gap: 3px; padding: 4px 7px; border-radius: 999px;
      background: var(--lg-chrome-bg, rgba(21, 19, 40, 0.56));
      border: 1px solid var(--lg-star-border, rgba(226, 214, 255, 0.24));
      backdrop-filter: blur(14px) saturate(1.15); -webkit-backdrop-filter: blur(14px) saturate(1.15);
      box-shadow: 0 10px 28px rgba(10, 8, 24, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.14);
      max-width: calc(100% - 20px); overflow-x: auto; scrollbar-width: none;
      touch-action: none; cursor: grab;
      transition: padding 0.2s ease, gap 0.2s ease;
    }
    .lg-minimap.dragging, .lg-minimap.dragging button { cursor: grabbing; user-select: none; }
    .lg-minimap::before {
      content: ''; position: absolute; top: 0; left: 20px; right: 20px; height: 1px;
      background: var(--lg-star-line); pointer-events: none;
    }
    .lg-minimap::-webkit-scrollbar { display: none; }
    .lg-mm-toggle {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      flex-shrink: 0; height: 28px; padding: 0 9px; border-radius: 999px;
      border: 1px solid rgba(226, 214, 255, 0.22);
      background: rgba(196, 181, 253, 0.1); color: #f3e8ff;
      font: 600 11.5px/1 inherit; cursor: pointer; white-space: nowrap;
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
    }
    .lg-mm-toggle:hover {
      background: rgba(196, 181, 253, 0.22); border-color: rgba(233, 213, 255, 0.45); color: #fff;
    }
    .lg-mm-toggle-star { color: #fde68a; font-size: 11px; }
    .lg-mm-group-sep {
      width: 1px; height: 15px; flex-shrink: 0; margin: 0 4px;
      background: linear-gradient(180deg, transparent, rgba(226, 214, 255, 0.42), transparent);
    }
    .lg-mm-node {
      position: relative;
      display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; flex-shrink: 0;
      padding: 5px 11px; border-radius: 999px; border: 1px solid transparent;
      background: transparent; color: rgba(235, 228, 255, 0.78);
      font: 600 12px/1.2 inherit; letter-spacing: 0.2px; cursor: pointer;
      transition: background 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
    }
    .lg-mm-node:hover { background: rgba(216, 180, 254, 0.14); color: #ffffff; }
    .lg-mm-node.active {
      background: linear-gradient(135deg, rgba(196, 181, 253, 0.24), rgba(253, 230, 138, 0.12));
      border-color: rgba(233, 213, 255, 0.46); color: #ffffff;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 0 14px rgba(196, 181, 253, 0.22);
    }
    .lg-mm-node.active::after {
      content: ''; position: absolute; left: 26%; right: 26%; bottom: 1px; height: 1.5px; border-radius: 999px;
      background: linear-gradient(90deg, transparent, #fde68a, transparent); opacity: 0.9;
    }
    .lg-mm-dots { display: inline-flex; gap: 3px; align-items: center; }
    .lg-mm-dot {
      width: 7px; height: 7px; border-radius: 50%;
      box-shadow: 0 0 7px currentColor;
    }
    .lg-mm-dot.done { opacity: 0.32; box-shadow: none; }
    .lg-mm-sep { color: rgba(226, 214, 255, 0.26); font-size: 10px; }
    .lg-mm-floor-tabs {
      display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0;
      padding-right: 4px; border-right: 1px solid rgba(226, 214, 255, 0.18); margin-right: 2px;
    }
    .lg-mm-floor-btn {
      padding: 4px 8px; border-radius: 999px; border: 1px solid rgba(226, 214, 255, 0.24);
      background: rgba(255, 255, 255, 0.06); color: rgba(238, 232, 255, 0.82);
      font: 700 10.5px/1.2 inherit; cursor: pointer; white-space: nowrap;
      display: inline-flex; align-items: center; gap: 4px;
    }
    .lg-mm-floor-btn:hover { background: rgba(216, 180, 254, 0.2); color: #fff; }
    .lg-mm-floor-btn.active {
      background: rgba(196, 181, 253, 0.28); border-color: rgba(253, 230, 138, 0.56); color: #fef3c7;
    }

    /* 场景箭头与门入口热点（暮云星纱浮标） */
    .lg-hotspots { position: absolute; inset: 0; z-index: 15; pointer-events: none; }
    .lg-exit {
      position: absolute; transform: translate(-50%, -50%); pointer-events: auto;
      display: flex; flex-direction: column; align-items: center; gap: 4px;
      padding: 10px 14px; border-radius: 16px;
      border: 1px solid var(--exit-accent, rgba(226, 214, 255, 0.38));
      background: rgba(21, 19, 40, 0.56); color: #fbf9ff;
      cursor: pointer; backdrop-filter: blur(12px) saturate(1.12); -webkit-backdrop-filter: blur(12px) saturate(1.12);
      box-shadow: 0 10px 26px rgba(10, 8, 24, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 0 16px var(--exit-glow, rgba(196, 181, 253, 0.16));
      transition: transform 0.2s ease, background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
    }
    .lg-exit:hover {
      background: rgba(34, 28, 64, 0.78); border-color: rgba(243, 232, 255, 0.78);
      transform: translate(-50%, -50%) scale(1.06);
      box-shadow: 0 12px 32px rgba(15, 10, 36, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 0 24px var(--exit-glow, rgba(196, 181, 253, 0.34));
    }
    .lg-exit.exit-positioned {
      left: calc(50% + (var(--exit-x) - 0.5) * max(100cqw, 100cqh * var(--exit-aspect)));
      top: calc(50% + (var(--exit-y) - 0.5) * max(100cqh, 100cqw / var(--exit-aspect)));
    }
    @container (orientation: portrait) {
      .lg-exit.exit-positioned {
        left: clamp(20%, calc(50% + (var(--exit-x) - 0.5) * max(100cqw, 100cqh * var(--exit-aspect))), 80%);
        top: clamp(12%, calc(50% + (var(--exit-y) - 0.5) * max(100cqh, 100cqw / var(--exit-aspect))), 85%);
      }
    }
    .lg-exit.calibrating {
      cursor: move;
      touch-action: none;
      transform: translate(-50%, -50%);
      z-index: 23;
      outline: 2px dashed rgba(196, 181, 253, 0.72);
      outline-offset: 4px;
    }
    .lg-exit.calibrating.cal-selected {
      outline: 2.5px solid #60a5fa;
      box-shadow: 0 0 24px rgba(96, 165, 250, 0.45);
      z-index: 26;
    }
    .lg-exit.locked {
      opacity: 0.56; border-style: dashed; background: rgba(18, 16, 32, 0.48);
    }
    .lg-exit-arrow {
      font-size: 20px; line-height: 1; font-weight: 700; color: #f3e8ff;
      text-shadow: 0 0 10px rgba(216, 180, 254, 0.55);
      animation: lg-nudge-x 1.9s ease-in-out infinite;
    }
    .lg-exit[data-dir="left"] .lg-exit-arrow { animation-name: lg-nudge-left; }
    .lg-exit[data-dir="down"] .lg-exit-arrow { animation-name: lg-nudge-down; }
    .lg-exit[data-dir="up"] .lg-exit-arrow { animation-name: lg-float-y; }
    .lg-exit[data-dir="door"] {
      padding: 7px 12px; gap: 3px; border-radius: 14px;
    }
    .lg-exit[data-dir="door"] .lg-exit-arrow {
      font-size: 16px;
      animation-name: lg-float-y;
    }
    .lg-exit-label {
      font-size: 12px; font-weight: 600; letter-spacing: 0.3px; white-space: nowrap;
      text-shadow: 0 1px 4px rgba(10, 8, 24, 0.78);
    }
    .lg-exit-ping {
      position: absolute; top: -6px; right: -6px;
      min-width: 19px; height: 19px; padding: 0 5px; border-radius: 999px;
      background: linear-gradient(135deg, #fde68a, #f59e0b); color: #261804;
      border: 1px solid rgba(255, 251, 235, 0.7);
      font-size: 10.5px; font-weight: 800;
      display: inline-flex; align-items: center; justify-content: center;
      box-shadow: 0 0 12px rgba(253, 230, 138, 0.72);
    }
    @keyframes lg-nudge-x { 0%,100% { transform: translateX(0); } 50% { transform: translateX(4px); } }
    @keyframes lg-nudge-left { 0%,100% { transform: translateX(0); } 50% { transform: translateX(-4px); } }
    @keyframes lg-nudge-down { 0%,100% { transform: translateY(0); } 50% { transform: translateY(4px); } }
    @keyframes lg-float-y { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }

    /* 公寓小人（等待点击触发） */
    .lg-chibi {
      position: absolute; transform: translate(-50%, -100%); pointer-events: auto;
      display: flex; flex-direction: column; align-items: center; gap: 6px;
      background: transparent; border: 0; padding: 0; color: #fff; cursor: pointer;
      transition: transform 0.22s cubic-bezier(.22,1,.36,1), filter 0.22s ease;
      z-index: 18;
    }
    .lg-chibi:hover { transform: translate(-50%, -104%) scale(1.07); z-index: 22; }
    .lg-chibi-bubble {
      width: max-content; max-width: min(32vw, 240px);
      padding: 5px 13px; border-radius: 999px; font-size: 12.5px; font-weight: 600; line-height: 1.3; letter-spacing: 0.2px;
      background: rgba(21, 19, 40, 0.76);
      border: 1px solid var(--char-color, rgba(216, 180, 254, 0.65));
      backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      color: #fbf9ff; text-align: center;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      box-shadow: 0 6px 18px rgba(10, 8, 24, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 0 12px var(--char-glow, rgba(196, 181, 253, 0.22));
      animation: lg-bob 2.5s ease-in-out infinite;
    }
    .lg-chibi.triggered .lg-chibi-bubble {
      opacity: 0.68; border-color: rgba(226, 214, 255, 0.28);
      background: rgba(21, 19, 40, 0.56); color: rgba(235, 228, 255, 0.88);
      box-shadow: 0 4px 14px rgba(10, 8, 24, 0.28); animation: none;
    }
    .lg-chibi.deferred .lg-chibi-bubble {
      border-color: rgba(253, 230, 138, 0.65); background: rgba(45, 29, 14, 0.78); color: #fef3c7;
      box-shadow: 0 4px 16px rgba(245, 158, 11, 0.3); animation: none;
    }
    .lg-tension-pill {
      display: none; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 999px;
      font-size: 10.5px; font-weight: 600; margin-top: 3px; width: fit-content;
      border: 1px solid rgba(226, 214, 255, 0.22); background: rgba(21, 19, 40, 0.65); color: #e9e2ff;
    }
    .lg-tension-pill.show { display: inline-flex; }
    .lg-tension-pill.is-tense {
      border-color: rgba(248, 113, 113, 0.52); background: rgba(127, 29, 29, 0.42); color: #fecaca;
    }
    .lg-tension-pill.has-cache {
      border-color: rgba(196, 181, 253, 0.34); background: rgba(109, 82, 245, 0.16); color: #e9d5ff;
    }
    .lg-source-tag {
      font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
      background: rgba(165, 180, 252, 0.16); color: #c7d2fe; border: 1px solid rgba(165, 180, 252, 0.3);
    }
    .lg-source-tag.is-deferred {
      background: rgba(245, 158, 11, 0.2); color: #fde68a; border-color: rgba(245, 158, 11, 0.48);
    }
    .lg-source-tag.is-preset {
      background: rgba(148, 163, 184, 0.18); color: #cbd5e1; border-color: rgba(148, 163, 184, 0.35);
    }
    .lg-mini-btn.pin-on {
      border-color: rgba(245, 158, 11, 0.72); background: rgba(180, 83, 9, 0.38); color: #fde68a;
    }
    .lg-manifest-box {
      padding: 8px 11px; border-radius: 10px; background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center;
      justify-content: space-between; gap: 8px; font-size: 12px; color: #cbd5e1;
    }
    .lg-chibi-avatar-wrap {
      position: relative;
      display: flex; align-items: center; justify-content: center;
    }
    /* 默认立牌/圆形模式（适配当前1:1差分，随画布缩放同步放大） */
    .lg-chibi.style-card .lg-chibi-img {
      width: max(84px, 14cqh); height: max(84px, 14cqh); object-fit: cover; border-radius: 24px;
      border: 3px solid var(--char-color, #fff);
      box-shadow: 0 12px 28px rgba(0,0,0,0.52), 0 0 22px var(--char-glow, rgba(255,255,255,0.25));
      background: #141824;
      animation: lg-breathe 3.2s ease-in-out infinite;
    }
    /* 透明底 Q 版小人模式（随画布缩放同步放大） */
    .lg-chibi.style-sprite .lg-chibi-img {
      width: auto; height: max(120px, 24cqh); max-width: 30cqw; object-fit: contain;
      filter: drop-shadow(0 12px 16px rgba(0,0,0,0.58));
      animation: lg-breathe 3.2s ease-in-out infinite;
    }
    /* 卧室软垫/无锚点透明立绘（缩放仅作用于立绘与阴影，保持头顶气泡清晰统一字号） */
    .lg-chibi.style-bed-sit {
      gap: 2px;
      transform: translate(-50%, -100%);
      transform-origin: center bottom;
    }
    .lg-chibi.style-bed-sit:not(.calibrating) { padding-bottom: 22px; }
    .lg-chibi.style-bed-sit[data-edge="left"] .lg-chibi-bubble { align-self: flex-start; }
    .lg-chibi.style-bed-sit[data-edge="right"] .lg-chibi-bubble { align-self: flex-end; }
    .lg-chibi.style-bed-sit:hover {
      transform: translate(-50%, -101%) scale(1.035);
    }
    .lg-chibi.style-bed-sit .lg-chibi-img {
      width: auto; height: calc(40cqh * var(--sit-scale, 1)); object-fit: contain;
      filter: drop-shadow(0 12px 20px rgba(24, 12, 44, 0.48));
      animation: lg-sit-breathe 3.8s ease-in-out infinite;
      transition: filter 0.25s ease;
    }
    .lg-chibi.style-bed-sit:hover .lg-chibi-img {
      filter: drop-shadow(0 14px 24px rgba(155, 123, 255, 0.55));
    }
    .lg-chibi.style-bed-sit .lg-chibi-shadow {
      width: calc(16cqh * var(--sit-scale, 1)); height: calc(2.4cqh * var(--sit-scale, 1)); margin-top: calc(-2.2cqh * var(--sit-scale, 1));
      background: radial-gradient(ellipse at center, rgba(22, 12, 42, 0.46) 0%, rgba(22, 12, 42, 0) 74%);
    }
    .lg-chibi.style-bed-sit .lg-chibi-bubble {
      margin-bottom: 2px; z-index: 2;
      background: rgba(24, 18, 44, 0.88);
      border-color: rgba(196, 181, 253, 0.78);
    }
    .lg-chibi.style-bed-sit.calibrating {
      cursor: move;
      outline: 2px dashed rgba(196, 181, 253, 0.72);
      outline-offset: 5px;
      border-radius: 16px;
    }
    .lg-chibi.style-bed-sit.calibrating.cal-selected {
      outline: 2.5px solid #60a5fa;
      box-shadow: 0 0 28px rgba(96, 165, 250, 0.45);
      z-index: 26;
    }
    @keyframes lg-sit-breathe {
      0%, 100% { transform: translateY(0) scaleY(1); }
      50% { transform: translateY(-2.5px) scaleY(1.012); }
    }
    /* 哈基米定位在 cover 后的背景上；名牌和气泡不参与落脚计算。 */
    .lg-chibi.style-gemini-anchor {
      left: calc(50% + (var(--gm-x) - 0.5) * max(100cqw, 100cqh * var(--gm-aspect)));
      top: calc(50% + (var(--gm-y) - 0.5) * max(100cqh, 100cqw / var(--gm-aspect)));
      display: block;
      transform: translate(calc(0% - var(--gm-anchor-x)), calc(0% - var(--gm-anchor-y)));
      transform-origin: var(--gm-anchor-x) var(--gm-anchor-y);
      transition: filter 0.22s ease;
    }
    .lg-chibi.style-gemini-anchor:hover { filter: brightness(1.08); }
    .lg-chibi.style-gemini-anchor .lg-chibi-img {
      display: block; width: auto;
      height: calc(max(100cqh, 100cqw / var(--gm-aspect)) * 0.38 * var(--sit-scale));
      filter: drop-shadow(0 3px 4px rgba(28, 18, 41, 0.26));
    }
    .lg-chibi.style-gemini-anchor .lg-chibi-bubble,
    .lg-chibi.style-gemini-anchor .lg-chibi-name {
      position: absolute; left: 50%; transform: translateX(-50%); pointer-events: none;
    }
    .lg-chibi.style-gemini-anchor .lg-chibi-bubble { bottom: calc(100% + 4px); animation: none; }
    .lg-chibi.style-gemini-anchor[data-edge="left"] .lg-chibi-bubble { left: 0; right: auto; transform: none; }
    .lg-chibi.style-gemini-anchor[data-edge="right"] .lg-chibi-bubble { left: auto; right: 0; transform: none; }
    .lg-chibi.style-gemini-anchor .lg-chibi-name { top: calc(100% + 2px); }
    .lg-chibi.style-gemini-anchor .lg-chibi-shadow { display: none; }
    .lg-chibi.style-gemini-anchor.calibrating { cursor: move; touch-action: none; outline: 2px dashed #c4b5fd; }
    .lg-chibi.style-gemini-anchor.cal-selected { z-index: 26; outline: 2px solid #60a5fa; }
    @container (orientation: portrait) {
      /* 竖屏的 cover 会裁掉两侧；保留可点击的小人，横屏再按原图精确对位。 */
      .lg-chibi.style-gemini-anchor {
        left: clamp(22%, calc(var(--gm-x) * 100%), 78%);
        top: clamp(50%, calc(var(--gm-y) * 100%), 81%);
      }
      .lg-chibi.style-gemini-anchor .lg-chibi-img { height: calc(min(32cqh, 55cqw) * var(--sit-scale)); }
    }

    /* 通用立绘微调浮动条（支持选人、切房间、拖拽、缩放、一键复制坐标） */
    .lg-cal-bar {
      position: absolute; bottom: 72px; left: 50%; transform: translateX(-50%); z-index: 35;
      display: none; align-items: center; gap: 8px 10px; flex-wrap: wrap; justify-content: center;
      padding: 10px 14px; border-radius: 16px; max-width: calc(100vw - 24px);
      background: rgba(15, 18, 32, 0.92); border: 1.5px solid rgba(167, 139, 250, 0.6);
      backdrop-filter: blur(12px); color: #eef2ff; font-size: 12.5px;
      box-shadow: 0 14px 36px rgba(0,0,0,0.55);
    }
    .lg-cal-bar.open { display: flex; }
    .lg-cal-bar input[type="range"] { width: 105px; accent-color: #8b5cf6; }
    .lg-cal-bar select {
      padding: 4px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.22);
      background: #0c0f1a; color: #f8fafc; font: 600 12px/1.3 inherit; outline: none;
    }
    .lg-cal-tag {
      padding: 3px 9px; border-radius: 999px; font-weight: 700; font-size: 12px;
      background: rgba(79, 140, 255, 0.25); border: 1px solid rgba(96, 165, 250, 0.55);
      color: #dbeafe;
    }
    .lg-cal-coords { font-family: ui-monospace, Consolas, monospace; font-size: 12px; color: #c4b5fd; }

    .lg-chibi-shadow {
      width: 76px; height: 14px; border-radius: 50%; margin-top: -6px;
      background: radial-gradient(ellipse at center, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0) 72%);
    }
    .lg-chibi-name {
      display: none;
      padding: 3px 11px; border-radius: 999px; font-size: 12px; font-weight: 700;
      background: rgba(10, 13, 22, 0.82); border: 1px solid rgba(255,255,255,0.2);
      color: #f8fafc; letter-spacing: 0.4px;
    }
    .lg-chibi.calibrating .lg-chibi-name { display: inline-block; }
    @keyframes lg-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
    @keyframes lg-breathe { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(1.015); } }

    /* ================================================================
       Galgame 演出层（透明半身立绘 + 全屏事件 CG + 镜头/动作特效）
       ================================================================ */
    .lg-gal {
      position: absolute; inset: 0; z-index: 40;
      display: none; flex-direction: column; justify-content: flex-end;
    }
    .lg-gal.open { display: flex; cursor: pointer; }
    .lg-gal-tools, .lg-choices, .lg-unhide-hint { cursor: default; }
    @media (hover: none) and (pointer: coarse) {
      .lg-gal.open, .lg-textbox { cursor: default; }
    }

    /* 全屏事件 CG 层 */
    .lg-cg-layer {
      position: absolute; inset: 0; z-index: 42; pointer-events: none;
      opacity: 0; transition: opacity 0.95s ease;
      background: #07080f; overflow: hidden;
    }
    .lg-cg-layer.open { opacity: 1; }
    .lg-cg-img {
      width: 100%; height: 100%; object-fit: cover; object-position: center;
      transform: scale(1);
    }
    .lg-cg-layer.open .lg-cg-img {
      animation: lg-cg-breathe 11s ease-in-out infinite;
    }
    @keyframes lg-cg-breathe {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.038); }
    }
    .lg-cg-badge {
      position: absolute; top: 18px; left: 20px; z-index: 44;
      display: none; align-items: center; gap: 8px;
      padding: 7px 14px; border-radius: 999px;
      background: rgba(12, 14, 26, 0.68); border: 1px solid rgba(216, 180, 254, 0.4);
      backdrop-filter: blur(10px); color: #ede9fe; font-size: 12px; font-weight: 600;
      transition: opacity 0.25s ease;
    }
    .lg-cg-badge.open { display: inline-flex; }
    .lg-gal.ui-hidden .lg-cg-badge { opacity: 0; pointer-events: none; }

    .lg-sprites {
      position: absolute; inset: 0; bottom: 0; z-index: 41; pointer-events: none;
      display: flex; align-items: flex-end; justify-content: center; gap: 36px;
      padding: 0 28px;
      transition: opacity 0.55s ease, transform 0.85s cubic-bezier(.22,1,.36,1);
    }
    .lg-sprites.cg-hidden { opacity: 0; }
    .lg-sprites.cam-close { transform: scale(1.08) translateY(14px); }
    .lg-sprites.cam-intimate { transform: scale(1.17) translateY(28px); }

    .lg-sprite-slot {
      display: flex; flex-direction: column; align-items: center; justify-content: flex-end;
      transition: transform 0.42s cubic-bezier(.22,1,.36,1), filter 0.35s ease, opacity 0.35s ease;
      opacity: 0; transform: translateY(22px) scale(0.96);
    }
    .lg-sprite-slot.visible { opacity: 1; transform: translateY(0) scale(1); }
    .lg-sprite-slot.dim { filter: brightness(0.58) saturate(0.78); transform: translateY(8px) scale(0.94); }
    .lg-sprite-slot.fx-lean { transform: translateY(6px) scale(1.07); }
    .lg-sprite-slot.fx-hop { animation: lg-sprite-hop 0.42s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.fx-shake { animation: lg-sprite-shake 0.42s ease; }
    .lg-sprite-slot.fx-blush { animation: lg-sprite-sway 0.75s ease; }
    .lg-sprite-slot.fx-sway { animation: lg-sprite-sway 0.8s ease; }
    /* 每种情绪专属立绘切换演出动画（与底层 img 的呼吸动画分离，互不冲突） */
    .lg-sprite-slot.mood-calm { animation: lg-mood-calm 0.46s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-happy { animation: lg-mood-happy 0.56s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-excited { animation: lg-mood-excited 0.54s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-smug { animation: lg-mood-smug 0.58s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-shy { animation: lg-mood-shy 0.68s ease-in-out; }
    .lg-sprite-slot.mood-surprised { animation: lg-mood-surprised 0.42s cubic-bezier(.18,1,.32,1); }
    .lg-sprite-slot.mood-angry { animation: lg-mood-angry 0.44s ease; }
    .lg-sprite-slot.mood-speechless { animation: lg-mood-speechless 0.64s ease-in-out; }
    .lg-sprite-slot.mood-aggrieved { animation: lg-mood-aggrieved 0.7s ease-in-out; }
    .lg-sprite-slot.mood-worried { animation: lg-mood-worried 0.66s ease-in-out; }
    .lg-sprite-slot.mood-confused { animation: lg-mood-confused 0.56s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-sleepy { animation: lg-mood-sleepy 0.88s ease-in-out; }
    .lg-sprite-slot.mood-relieved { animation: lg-mood-relieved 0.72s ease-in-out; }
    .lg-sprite-slot.mood-relaxed { animation: lg-mood-relaxed 0.82s ease-in-out; }
    .lg-sprite-slot.mood-aroused { animation: lg-mood-aroused 0.78s ease-in-out; }
    .lg-sprite-slot.mood-disgust { animation: lg-mood-disgust 0.48s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-jealous { animation: lg-mood-jealous 0.54s ease-in-out; }
    .lg-sprite-slot.mood-panic { animation: lg-mood-panic 0.48s ease; }
    .lg-sprite-slot.mood-hiss { animation: lg-mood-hiss 0.46s cubic-bezier(.22,1,.36,1); }
    .lg-sprite-slot.mood-sad { animation: lg-mood-sad 0.78s ease-in-out; }
    @keyframes lg-sprite-hop {
      0% { transform: translateY(0) scale(1); }
      38% { transform: translateY(-20px) scale(1.025); }
      100% { transform: translateY(0) scale(1); }
    }
    @keyframes lg-sprite-shake {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-11px) rotate(-1.2deg); }
      40% { transform: translateX(10px) rotate(1.2deg); }
      60% { transform: translateX(-7px) rotate(-0.8deg); }
      80% { transform: translateX(6px) rotate(0.6deg); }
    }
    @keyframes lg-sprite-sway {
      0%, 100% { transform: translateY(0) rotate(0deg); }
      35% { transform: translateY(4px) rotate(-1.5deg); }
      70% { transform: translateY(2px) rotate(1.2deg); }
    }
    @keyframes lg-mood-calm {
      0% { transform: translateY(4px) scale(0.992); }
      55% { transform: translateY(-3px) scale(1.006); }
      100% { transform: translateY(0) scale(1); }
    }
    @keyframes lg-mood-happy {
      0%, 100% { transform: translateY(0) scale(1) rotate(0deg); }
      28% { transform: translateY(-12px) scale(1.02) rotate(-1deg); }
      54% { transform: translateY(1px) scale(0.995) rotate(0.6deg); }
      76% { transform: translateY(-6px) scale(1.012) rotate(0.8deg); }
    }
    @keyframes lg-mood-excited {
      0%, 100% { transform: translateY(0) scale(1, 1) rotate(0deg); }
      16% { transform: translateY(4px) scale(1.025, 0.975); }
      42% { transform: translateY(-22px) scale(0.985, 1.035) rotate(-1.4deg); }
      68% { transform: translateY(2px) scale(1.015, 0.99); }
      84% { transform: translateY(-8px) scale(1.01, 1.015) rotate(1deg); }
    }
    @keyframes lg-mood-smug {
      0%, 100% { transform: translateY(0) scale(1) rotate(0deg); }
      36% { transform: translateY(-7px) scale(1.028) rotate(2.1deg); }
      72% { transform: translateY(-2px) scale(1.012) rotate(-0.7deg); }
    }
    @keyframes lg-mood-shy {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      24% { transform: translate(-5px, 5px) scale(0.99) rotate(-2deg); }
      56% { transform: translate(5px, 4px) scale(0.992) rotate(1.7deg); }
      80% { transform: translate(-2px, 2px) scale(0.998) rotate(-0.8deg); }
    }
    @keyframes lg-mood-surprised {
      0%, 100% { transform: translateY(0) scale(1); }
      28% { transform: translateY(-19px) scale(1.038); }
      62% { transform: translateY(4px) scale(0.986); }
      82% { transform: translateY(-3px) scale(1.006); }
    }
    @keyframes lg-mood-angry {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      18% { transform: translate(-9px, -3px) scale(1.022) rotate(-1.6deg); }
      36% { transform: translate(9px, -2px) scale(1.022) rotate(1.6deg); }
      54% { transform: translate(-7px, -1px) scale(1.014) rotate(-1.1deg); }
      74% { transform: translate(5px, 0) scale(1.008) rotate(0.8deg); }
    }
    @keyframes lg-mood-speechless {
      0%, 100% { transform: translateY(0) scaleY(1) rotate(0deg); }
      42% { transform: translateY(9px) scaleY(0.982) rotate(-1.3deg); }
      74% { transform: translateY(6px) scaleY(0.988) rotate(-0.6deg); }
    }
    @keyframes lg-mood-aggrieved {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      28% { transform: translate(-3px, 9px) scale(0.976) rotate(-1.6deg); }
      58% { transform: translate(3px, 8px) scale(0.98) rotate(1.3deg); }
      82% { transform: translate(-1px, 4px) scale(0.99) rotate(-0.5deg); }
    }
    @keyframes lg-mood-worried {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      32% { transform: translate(-6px, 3px) scale(0.99) rotate(-1.2deg); }
      68% { transform: translate(6px, 2px) scale(0.992) rotate(1.1deg); }
    }
    @keyframes lg-mood-confused {
      0%, 100% { transform: translate(0, 0) rotate(0deg); }
      36% { transform: translate(-4px, -4px) rotate(-3.2deg); }
      72% { transform: translate(2px, -1px) rotate(1.1deg); }
    }
    @keyframes lg-mood-sleepy {
      0%, 100% { transform: translateY(0) scaleY(1) rotate(0deg); }
      45% { transform: translateY(11px) scaleY(0.984) rotate(-1.8deg); }
      76% { transform: translateY(3px) scaleY(0.995) rotate(0.9deg); }
    }
    @keyframes lg-mood-relieved {
      0%, 100% { transform: translateY(0) scale(1); }
      36% { transform: translateY(6px) scale(0.992, 0.988); }
      72% { transform: translateY(-4px) scale(1.01); }
    }
    @keyframes lg-mood-relaxed {
      0%, 100% { transform: translateY(0) rotate(0deg); }
      34% { transform: translateY(-4px) rotate(-1.4deg); }
      68% { transform: translateY(3px) rotate(1.3deg); }
    }
    @keyframes lg-mood-aroused {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      34% { transform: translate(-2px, 3px) scale(1.036) rotate(-0.9deg); }
      66% { transform: translate(2px, 1px) scale(1.022) rotate(0.9deg); }
    }
    @keyframes lg-mood-disgust {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      36% { transform: translate(9px, 3px) scale(0.968) rotate(2.4deg); }
      72% { transform: translate(4px, 1px) scale(0.985) rotate(1deg); }
    }
    @keyframes lg-mood-jealous {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      30% { transform: translate(-8px, -5px) scale(1.02) rotate(-2.4deg); }
      64% { transform: translate(4px, 1px) scale(1.006) rotate(1deg); }
    }
    @keyframes lg-mood-panic {
      0%, 100% { transform: translate(0, 0) rotate(0deg); }
      20% { transform: translate(-7px, -11px) rotate(-1.8deg); }
      44% { transform: translate(7px, -9px) rotate(1.8deg); }
      66% { transform: translate(-5px, -4px) rotate(-1.2deg); }
      84% { transform: translate(4px, -2px) rotate(0.8deg); }
    }
    @keyframes lg-mood-hiss {
      0%, 100% { transform: translate(0, 0) scale(1) rotate(0deg); }
      22% { transform: translate(-5px, -15px) scale(1.045) rotate(-2.2deg); }
      46% { transform: translate(8px, -6px) scale(1.03) rotate(2deg); }
      70% { transform: translate(-6px, -2px) scale(1.015) rotate(-1.2deg); }
    }
    @keyframes lg-mood-sad {
      0%, 100% { transform: translateY(0) scale(1) rotate(0deg); }
      46% { transform: translateY(12px) scale(0.974) rotate(-0.9deg); }
      78% { transform: translateY(7px) scale(0.985) rotate(-0.4deg); }
    }
    /* 透明半身立绘模式（自然衔接在半透明对话框之后，商业Galgame比例，支持实时缩放与偏移） */
    .lg-sprite-slot.style-bust {
      margin-bottom: calc(0px - var(--lg-bust-offset-y, 0px));
    }
    .lg-sprite-slot.style-bust img {
      height: calc(min(92vh, 760px) * var(--lg-bust-scale, 1));
      max-height: calc(120% * var(--lg-bust-scale, 1));
      max-width: 78vw; width: auto; object-fit: contain;
      object-position: bottom center;
      filter: drop-shadow(0 14px 28px rgba(10, 6, 24, 0.52));
      transform-origin: center bottom;
      animation: lg-bust-breathe 4.4s ease-in-out infinite;
    }
    @keyframes lg-bust-breathe {
      0%, 100% { transform: translateY(0) scaleY(1); }
      50% { transform: translateY(-3px) scaleY(1.008); }
    }
    /* 2% Meta 信号串线彩蛋：常驻失焦抖动立绘 + 差分切演出 + 换角全屏强故障演出 */
    .lg-meta-fx-layer {
      position: absolute; inset: 0; z-index: 44; pointer-events: none;
      opacity: 0; transition: opacity 0.25s ease;
      overflow: hidden;
    }
    .lg-gal.is-meta-mode .lg-meta-fx-layer {
      opacity: 1;
      background:
        repeating-linear-gradient(
          0deg,
          rgba(232, 224, 255, 0.045) 0px,
          rgba(232, 224, 255, 0.045) 1px,
          transparent 1px,
          transparent 4px
        ),
        radial-gradient(ellipse at center, rgba(16, 12, 34, 0) 46%, rgba(16, 8, 36, 0.42) 100%);
    }
    .lg-meta-fx-layer::before,
    .lg-meta-fx-layer::after {
      content: ''; position: absolute; left: 0; right: 0; pointer-events: none; opacity: 0;
    }
    .lg-meta-fx-layer::before {
      top: 0; bottom: 0;
      background:
        linear-gradient(180deg, transparent 14%, rgba(56, 189, 248, 0.24) 16%, transparent 18%, transparent 52%, rgba(244, 114, 182, 0.28) 54%, rgba(255, 255, 255, 0.22) 55.5%, transparent 58%, transparent 78%, rgba(168, 85, 247, 0.24) 80%, transparent 83%);
      mix-blend-mode: screen;
    }
    .lg-meta-fx-layer::after {
      top: 0; bottom: 0;
      background: radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.28) 0%, rgba(192, 132, 252, 0.16) 45%, rgba(244, 63, 94, 0.22) 100%);
      mix-blend-mode: screen;
    }
    .lg-meta-fx-layer.pulse-expr::before {
      animation: lg-meta-screen-expr 0.44s steps(3, end) both;
    }
    .lg-meta-fx-layer.pulse-swap::before {
      animation: lg-meta-screen-swap-bars 0.72s steps(4, end) both;
    }
    .lg-meta-fx-layer.pulse-swap::after {
      animation: lg-meta-screen-swap-flash 0.68s ease-out both;
    }
    @keyframes lg-meta-screen-expr {
      0% { opacity: 0.85; transform: translateY(-10px) scaleY(1.08); }
      40% { opacity: 0.45; transform: translateY(8px); }
      75% { opacity: 0.25; transform: translateY(-3px); }
      100% { opacity: 0; transform: none; }
    }
    @keyframes lg-meta-screen-swap-bars {
      0% { opacity: 1; transform: translateY(-28px) scaleY(1.35); filter: brightness(1.6); }
      20% { opacity: 0.95; transform: translateY(22px) scaleY(1.2); filter: hue-rotate(60deg); }
      45% { opacity: 0.8; transform: translateY(-14px) scaleY(1.1); filter: hue-rotate(-50deg); }
      72% { opacity: 0.42; transform: translateY(6px); }
      100% { opacity: 0; transform: none; }
    }
    @keyframes lg-meta-screen-swap-flash {
      0% { opacity: 0.95; }
      18% { opacity: 0.22; }
      34% { opacity: 0.78; }
      65% { opacity: 0.18; }
      100% { opacity: 0; }
    }

    /* 背景与对话框在换角时的联动震动 */
    .lg-bg.meta-bg-glitch {
      animation: lg-meta-bg-jolt 0.64s steps(3, end) both;
    }
    @keyframes lg-meta-bg-jolt {
      0% { filter: brightness(0.45) blur(8px) contrast(1.45) hue-rotate(34deg); transform: scale(1.08) translate(-12px, 4px); }
      24% { filter: brightness(0.95) blur(4px) contrast(1.3) hue-rotate(-28deg); transform: scale(1.05) translate(11px, -4px); }
      52% { filter: brightness(0.62) blur(6px) saturate(1.4); transform: scale(1.06) translate(-6px, 2px); }
      78% { filter: brightness(0.74) blur(2.5px); transform: scale(1.035) translate(3px, -1px); }
      100% { filter: brightness(0.76) blur(1.5px); transform: scale(1.03); }
    }
    .lg-dialog-wrap.meta-dialog-jolt {
      animation: lg-meta-dialog-shake 0.52s steps(3, end) both;
    }
    @keyframes lg-meta-dialog-shake {
      0% { transform: translate(-9px, 3px) skewX(-2.2deg); filter: drop-shadow(5px 0 0 rgba(56, 189, 248, 0.6)) drop-shadow(-5px 0 0 rgba(244, 114, 182, 0.6)); }
      25% { transform: translate(8px, -2px) skewX(1.8deg); filter: drop-shadow(-4px 0 0 rgba(56, 189, 248, 0.55)) drop-shadow(4px 0 0 rgba(244, 114, 182, 0.55)); }
      55% { transform: translate(-5px, 1px) skewX(-0.9deg); }
      80% { transform: translate(3px, 0); }
      100% { transform: none; filter: none; }
    }
    .lg-nameplate.meta-np-flicker {
      animation: lg-meta-np-expr 0.38s steps(2, end) both;
    }
    .lg-nameplate.meta-np-swap {
      animation: lg-meta-np-swap 0.56s steps(3, end) both;
    }
    @keyframes lg-meta-np-expr {
      0% { transform: translateX(-5px) skewX(-7deg); filter: blur(1.5px) brightness(1.35); }
      45% { transform: translateX(4px) skewX(4deg); filter: brightness(1.15); }
      100% { transform: none; filter: none; }
    }
    @keyframes lg-meta-np-swap {
      0% { opacity: 0.2; transform: translateX(-16px) skewX(-16deg) scale(1.08); filter: blur(3px) brightness(1.7); }
      32% { opacity: 0.95; transform: translateX(12px) skewX(10deg); filter: blur(1px) hue-rotate(45deg); }
      65% { opacity: 0.65; transform: translateX(-6px) skewX(-5deg); }
      100% { opacity: 1; transform: none; filter: none; }
    }

    /* Meta 立绘常驻：双色差重影 + 失焦抖动样式 */
    .lg-sprite-slot.meta-unstable {
      position: relative;
      will-change: transform, filter;
    }
    .lg-sprite-slot.meta-unstable .lg-meta-main {
      position: relative; z-index: 2;
      animation: lg-meta-defocus-idle 2.8s ease-in-out infinite;
      will-change: transform, filter;
    }
    .lg-sprite-slot.meta-unstable .lg-meta-ghost {
      position: absolute; bottom: 0; left: 50%; z-index: 1;
      pointer-events: none; user-select: none;
      mix-blend-mode: screen;
      will-change: transform, filter, opacity;
    }
    .lg-sprite-slot.meta-unstable .lg-meta-ghost.ghost-c {
      animation: lg-meta-ghost-cyan 2.4s ease-in-out infinite;
    }
    .lg-sprite-slot.meta-unstable .lg-meta-ghost.ghost-m {
      animation: lg-meta-ghost-magenta 2.7s ease-in-out infinite;
    }
    @keyframes lg-meta-defocus-idle {
      0% { transform: translate(0px, 0px) scale(1); filter: blur(0.45px) contrast(1.03) drop-shadow(0 14px 26px rgba(10, 6, 24, 0.54)); }
      18% { transform: translate(-0.9px, -0.5px) skewX(-0.25deg); filter: blur(1.05px) contrast(1.05) drop-shadow(-1.5px 0 4px rgba(56, 189, 248, 0.24)); }
      36% { transform: translate(0.8px, 0.4px) skewX(0.2deg); filter: blur(0.5px) contrast(1.03) drop-shadow(1.5px 0 4px rgba(244, 114, 182, 0.24)); }
      48% { transform: translate(2.2px, 0.3px) skewX(0.9deg); filter: blur(2.0px) brightness(1.08) contrast(1.08) drop-shadow(-3px 0 0 rgba(56, 189, 248, 0.32)); }
      52% { transform: translate(-1.2px, -0.3px) skewX(-0.5deg); filter: blur(0.7px) drop-shadow(2px 0 0 rgba(244, 114, 182, 0.28)); }
      72% { transform: translate(0.6px, -0.7px); filter: blur(1.0px) contrast(1.04); }
      100% { transform: translate(0px, 0px) scale(1); filter: blur(0.45px) contrast(1.03) drop-shadow(0 14px 26px rgba(10, 6, 24, 0.54)); }
    }
    @keyframes lg-meta-ghost-cyan {
      0%, 100% { opacity: 0.18; transform: translate(calc(-50% - 3px), -0.5px) skewX(-0.3deg); filter: blur(1.4px) hue-rotate(155deg) saturate(1.5) brightness(1.08); }
      35% { opacity: 0.26; transform: translate(calc(-50% - 5px), 0.6px) skewX(-0.6deg); filter: blur(2.0px) hue-rotate(165deg) saturate(1.65) brightness(1.12); }
      70% { opacity: 0.15; transform: translate(calc(-50% - 2px), -0.8px); filter: blur(1.2px) hue-rotate(148deg) saturate(1.45); }
    }
    @keyframes lg-meta-ghost-magenta {
      0%, 100% { opacity: 0.17; transform: translate(calc(-50% + 3px), 0.5px) skewX(0.3deg); filter: blur(1.4px) hue-rotate(-55deg) saturate(1.5) brightness(1.08); }
      40% { opacity: 0.25; transform: translate(calc(-50% + 5px), -0.6px) skewX(0.6deg); filter: blur(2.0px) hue-rotate(-65deg) saturate(1.65) brightness(1.12); }
      75% { opacity: 0.14; transform: translate(calc(-50% + 2px), 0.8px); filter: blur(1.2px) hue-rotate(-48deg) saturate(1.45); }
    }

    /* 差分切换演出（同角色 1 -> 2：拉虚对焦 + 色差张裂回弹） */
    .lg-sprite-slot.fx-meta-expr .lg-meta-main {
      animation: lg-meta-expr-main 0.46s cubic-bezier(.22, 1, .36, 1) both !important;
    }
    .lg-sprite-slot.fx-meta-expr .lg-meta-ghost.ghost-c {
      animation: lg-meta-expr-ghost-c 0.46s steps(3, end) both !important;
    }
    .lg-sprite-slot.fx-meta-expr .lg-meta-ghost.ghost-m {
      animation: lg-meta-expr-ghost-m 0.46s steps(3, end) both !important;
    }
    @keyframes lg-meta-expr-main {
      0% { opacity: 0.52; transform: translate(-14px, 4px) scale(1.045, 0.96) skewX(-7deg); filter: blur(9.5px) brightness(1.45) contrast(1.28) hue-rotate(36deg); }
      28% { opacity: 0.96; transform: translate(10px, -4px) scale(0.985, 1.03) skewX(5deg); filter: blur(4px) brightness(1.22) contrast(1.18) hue-rotate(-24deg); }
      58% { opacity: 0.85; transform: translate(-5px, 1px) scale(1.015) skewX(-2deg); filter: blur(6px) brightness(1.12); }
      82% { opacity: 1; transform: translate(2px, -1px); filter: blur(1.0px) contrast(1.05); }
      100% { opacity: 1; transform: translate(0, 0); filter: blur(0.45px) contrast(1.03); }
    }
    @keyframes lg-meta-expr-ghost-c {
      0% { opacity: 0.82; transform: translate(calc(-50% - 24px), -3px) skewX(-9deg); filter: blur(5px) hue-rotate(165deg) saturate(2.3) brightness(1.4); }
      45% { opacity: 0.55; transform: translate(calc(-50% + 14px), 2px) skewX(5deg); filter: blur(3.5px) hue-rotate(155deg) saturate(1.9); }
      100% { opacity: 0.18; transform: translate(calc(-50% - 3px), 0); filter: blur(1.4px) hue-rotate(155deg) saturate(1.5); }
    }
    @keyframes lg-meta-expr-ghost-m {
      0% { opacity: 0.82; transform: translate(calc(-50% + 24px), 3px) skewX(9deg); filter: blur(5px) hue-rotate(-60deg) saturate(2.3) brightness(1.4); }
      45% { opacity: 0.55; transform: translate(calc(-50% - 14px), -2px) skewX(-5deg); filter: blur(3.5px) hue-rotate(-55deg) saturate(1.9); }
      100% { opacity: 0.17; transform: translate(calc(-50% + 3px), 0); filter: blur(1.4px) hue-rotate(-55deg) saturate(1.5); }
    }

    /* 角色切换大演出（每两句换人：强撕裂切片 + 剧烈失焦重构 + 大幅色差炸裂） */
    .lg-sprite-slot.fx-meta-swap .lg-meta-main {
      animation: lg-meta-swap-main 0.72s steps(1, end) both !important;
    }
    .lg-sprite-slot.fx-meta-swap .lg-meta-ghost.ghost-c {
      animation: lg-meta-swap-ghost-c 0.72s steps(4, end) both !important;
    }
    .lg-sprite-slot.fx-meta-swap .lg-meta-ghost.ghost-m {
      animation: lg-meta-swap-ghost-m 0.72s steps(4, end) both !important;
    }
    @keyframes lg-meta-swap-main {
      0% { opacity: 0.16; transform: translate(-38px, 6px) scale(1.13, 0.88) skewX(-18deg); clip-path: inset(12% 0 24% 0); filter: blur(16px) brightness(2.0) contrast(1.7) hue-rotate(95deg) saturate(2.2); }
      14% { opacity: 0.95; transform: translate(32px, -6px) scale(0.94, 1.09) skewX(15deg); clip-path: inset(34% 0 4% 0); filter: blur(9px) brightness(1.65) contrast(1.45) hue-rotate(-85deg) saturate(1.9); }
      28% { opacity: 0.28; transform: translate(-24px, 4px) scale(1.08, 0.94) skewX(-12deg); clip-path: inset(2% 0 44% 0); filter: blur(13px) brightness(1.85) contrast(1.5) invert(0.18); }
      44% { opacity: 0.96; transform: translate(18px, -3px) scale(0.97, 1.04) skewX(8deg); clip-path: inset(18% 0 10% 0); filter: blur(6.5px) brightness(1.38) hue-rotate(42deg); }
      62% { opacity: 0.72; transform: translate(-11px, 2px) scale(1.03) skewX(-5deg); clip-path: inset(0 0 0 0); filter: blur(8px) brightness(1.22) contrast(1.2); }
      80% { opacity: 1; transform: translate(4px, -1px) skewX(1.5deg); clip-path: inset(0 0 0 0); filter: blur(2.2px) brightness(1.06); }
      100% { opacity: 1; transform: translate(0, 0); clip-path: inset(0 0 0 0); filter: blur(0.45px) contrast(1.03); }
    }
    @keyframes lg-meta-swap-ghost-c {
      0% { opacity: 0.95; transform: translate(calc(-50% - 46px), -8px) scale(1.1) skewX(-18deg); filter: blur(8px) hue-rotate(175deg) saturate(2.8) brightness(1.75); }
      28% { opacity: 0.85; transform: translate(calc(-50% + 36px), 6px) scale(0.96) skewX(14deg); filter: blur(6px) hue-rotate(150deg) saturate(2.4) brightness(1.5); }
      58% { opacity: 0.58; transform: translate(calc(-50% - 20px), -3px) skewX(-8deg); filter: blur(4px) hue-rotate(162deg) saturate(2.0); }
      100% { opacity: 0.18; transform: translate(calc(-50% - 3px), 0); filter: blur(1.4px) hue-rotate(155deg) saturate(1.5); }
    }
    @keyframes lg-meta-swap-ghost-m {
      0% { opacity: 0.95; transform: translate(calc(-50% + 46px), 8px) scale(1.1) skewX(18deg); filter: blur(8px) hue-rotate(-75deg) saturate(2.8) brightness(1.75); }
      28% { opacity: 0.85; transform: translate(calc(-50% - 36px), -6px) scale(0.96) skewX(-14deg); filter: blur(6px) hue-rotate(-45deg) saturate(2.4) brightness(1.5); }
      58% { opacity: 0.58; transform: translate(calc(-50% + 20px), 3px) skewX(8deg); filter: blur(4px) hue-rotate(-60deg) saturate(2.0); }
      100% { opacity: 0.17; transform: translate(calc(-50% + 3px), 0); filter: blur(1.4px) hue-rotate(-55deg) saturate(1.5); }
    }

    .lg-chibi.is-item-drop {
      z-index: 20;
      transform: translate(-50%, -100%);
      transform-origin: center bottom;
    }
    .lg-chibi.is-item-drop:hover {
      transform: translate(-50%, -104%) scale(1.08);
    }
    .lg-chibi.is-item-drop.calibrating {
      cursor: move; touch-action: none;
      outline: 2px dashed rgba(251, 191, 36, 0.85); border-radius: 14px;
    }
    .lg-chibi.is-item-drop.calibrating.cal-selected {
      outline: 2px solid #fde68a; background: rgba(251, 191, 36, 0.16);
    }
    .lg-chibi.is-item-drop .lg-chibi-img {
      width: auto; height: calc(28cqh * var(--sit-scale, 0.44)); object-fit: contain;
      filter: drop-shadow(0 6px 14px rgba(10, 8, 24, 0.55)) drop-shadow(0 0 12px rgba(253, 230, 138, 0.45));
      animation: lg-drop-bob 2.8s ease-in-out infinite;
    }
    .lg-chibi.is-item-drop.cat-panty .lg-chibi-img {
      animation: none;
      filter: brightness(0.92) sepia(0.08) drop-shadow(0 4px 8px rgba(15, 10, 28, 0.52));
      transition: filter .18s ease;
    }
    .lg-chibi.is-item-drop.cat-panty:hover .lg-chibi-img {
      filter: brightness(1.04) drop-shadow(0 6px 14px rgba(15, 10, 28, 0.58)) drop-shadow(0 0 12px rgba(244, 114, 182, 0.52));
    }
    .lg-chibi.is-item-drop .lg-chibi-bubble {
      border-color: rgba(253, 230, 138, 0.72);
      background: linear-gradient(135deg, rgba(46, 30, 74, 0.88), rgba(21, 19, 40, 0.86));
      color: #fef3c7;
    }
    .lg-chibi.is-item-drop.cat-panty .lg-chibi-bubble {
      border-color: rgba(244, 114, 182, 0.72);
      color: #fce7f3;
    }
    .lg-gal.is-drop-mode .lg-sprites {
      align-items: center;
      justify-content: center;
      padding: 3% 24px 290px;
    }
    .lg-sprite-slot.is-drop-prop {
      width: 100%;
      height: 100%;
      justify-content: center;
      transform: translateY(18px) scale(0.86);
      transition: transform 0.48s cubic-bezier(.22,1,.36,1), opacity 0.42s ease;
    }
    .lg-sprite-slot.is-drop-prop.visible {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
    .lg-sprite-slot.is-drop-prop img {
      height: auto;
      max-height: 100%;
      max-width: min(74%, 540px);
      width: auto;
      object-fit: contain;
      filter: drop-shadow(0 16px 34px rgba(0, 0, 0, 0.58)) drop-shadow(0 0 26px rgba(244, 114, 182, 0.36));
      animation: lg-bust-breathe 4.4s ease-in-out infinite;
    }
    .lg-gal.is-drop-mode .lg-choices {
      top: auto;
      bottom: 228px;
      transform: translateX(-50%);
      flex-direction: row;
      justify-content: center;
      gap: 14px;
      width: min(460px, calc(100% - 32px));
    }
    .lg-gal.is-drop-mode .lg-choice-btn {
      flex: 1 1 0;
      max-width: 210px;
    }
    /* 手机原生横屏 & 手机竖屏强制横屏（旋转 90° 后容器实际高约 360~430px）统一适配 */
    .lg-app.lg-force-landscape .lg-gal.is-drop-mode .lg-sprites {
      padding: 14px 24px 214px;
    }
    .lg-app.lg-force-landscape .lg-sprite-slot.is-drop-prop img {
      max-height: 100%;
      max-width: 62%;
    }
    .lg-app.lg-force-landscape .lg-gal.is-drop-mode .lg-choices {
      bottom: 158px;
      gap: 10px;
      width: min(420px, calc(100% - 32px));
    }
    .lg-app.lg-force-landscape .lg-gal.is-drop-mode .lg-choice-btn {
      padding: 9px 14px;
      font-size: 13px;
      border-radius: 13px;
    }
    @media (max-height: 560px) {
      .lg-gal.is-drop-mode .lg-sprites { padding: 14px 20px 214px; }
      .lg-sprite-slot.is-drop-prop img { max-height: 100%; max-width: 62%; }
      .lg-gal.is-drop-mode .lg-choices { bottom: 158px; gap: 10px; width: min(420px, calc(100% - 32px)); }
    }
    @media (max-width: 560px) {
      .lg-app:not(.lg-force-landscape) .lg-gal.is-drop-mode .lg-sprites { padding: 6% 18px 286px; }
      .lg-app:not(.lg-force-landscape) .lg-sprite-slot.is-drop-prop img { max-height: 100%; max-width: 82%; }
      .lg-app:not(.lg-force-landscape) .lg-gal.is-drop-mode .lg-choices { bottom: 226px; gap: 10px; width: calc(100% - 28px); }
    }
    @keyframes lg-drop-bob {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-5px); }
    }

    .lg-chibi.is-meta-egg {
      z-index: 21;
      transform: translate(-50%, -100%);
      transform-origin: center bottom;
    }
    .lg-chibi.is-meta-egg:hover {
      transform: translate(-50%, -102%) scale(1.05);
    }
    .lg-chibi.is-meta-egg.calibrating {
      cursor: move; touch-action: none;
      outline: 2px dashed rgba(253, 230, 138, 0.78); border-radius: 14px;
    }
    .lg-chibi.is-meta-egg.calibrating.cal-selected {
      outline: 2px solid #fde68a; background: rgba(253, 230, 138, 0.14);
    }
    .lg-chibi.is-meta-egg .lg-chibi-img {
      width: auto; height: calc(38cqh * var(--sit-scale, 0.72)); object-fit: contain;
      filter: blur(0.9px) drop-shadow(-3px 0 8px rgba(56, 189, 248, 0.55)) drop-shadow(3px 0 10px rgba(244, 114, 182, 0.58));
      animation: lg-meta-float 2.2s ease-in-out infinite;
    }
    .lg-chibi.is-meta-egg .lg-chibi-bubble {
      border-color: rgba(253, 230, 138, 0.78);
      background: linear-gradient(135deg, rgba(36, 22, 66, 0.86), rgba(21, 19, 40, 0.84));
      color: #fef3c7;
      box-shadow: 0 0 18px rgba(196, 181, 253, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.22);
    }
    .lg-chibi.is-meta-egg.meta-attention .lg-chibi-bubble {
      border-color: #f472b6;
      background: linear-gradient(135deg, rgba(131, 24, 67, 0.9), rgba(49, 24, 88, 0.9));
      color: #fff1f7;
      animation: lg-meta-pulse-ring 0.9s ease-in-out infinite;
    }
    @keyframes lg-meta-float {
      0%, 100% { transform: translate(0, 0); filter: blur(0.9px) drop-shadow(-3px 0 8px rgba(56, 189, 248, 0.55)) drop-shadow(3px 0 10px rgba(244, 114, 182, 0.58)); }
      45% { transform: translate(-1.5px, -5px); filter: blur(1.8px) drop-shadow(-5px 0 12px rgba(56, 189, 248, 0.72)) drop-shadow(5px 0 12px rgba(244, 114, 182, 0.72)); }
      50% { transform: translate(3px, -4px) skewX(3deg); filter: blur(2.8px) brightness(1.22) drop-shadow(-6px 0 0 rgba(56, 189, 248, 0.78)); }
      55% { transform: translate(-1px, -5px); filter: blur(1.2px) drop-shadow(4px 0 10px rgba(253, 230, 138, 0.7)); }
    }
    @keyframes lg-meta-pulse-ring {
      0%, 100% { transform: scale(1); box-shadow: 0 0 14px rgba(244, 114, 182, 0.55); }
      50% { transform: scale(1.07); box-shadow: 0 0 26px rgba(253, 230, 138, 0.85); }
    }
    .lg-btn.meta-intercept-shake {
      animation: lg-meta-shake 0.36s ease;
    }
    @keyframes lg-meta-shake {
      0%, 100% { transform: translateX(0); }
      25% { transform: translateX(-5px); }
      50% { transform: translateX(5px); }
      75% { transform: translateX(-3px); }
    }
    .lg-mm-dot.is-meta-dot {
      background: #fde68a !important; color: #fde68a !important;
      animation: lg-bgm-pulse 1.2s ease-in-out infinite;
    }
    /* 精装画框模式（其他三位暂用1:1差分时停在对话框上方） */
    .lg-sprite-slot.style-card img {
      width: min(300px, 46vw); height: min(300px, 46vw); object-fit: cover;
      border-radius: 26px; border: 3px solid var(--slot-color, rgba(255,255,255,0.5));
      box-shadow: 0 22px 50px rgba(0,0,0,0.62), 0 0 36px var(--slot-glow, rgba(255,255,255,0.22));
      margin-bottom: 196px; background: #141824;
    }

    /* 分支选项层（暮云星纱横幅 + 梦幻粉玫 H 选项） */
    .lg-choices {
      position: absolute; left: 50%; top: 44%; transform: translate(-50%, -50%);
      z-index: 48; display: none; flex-direction: column; gap: 11px;
      width: min(500px, calc(100vw - 36px));
    }
    .lg-choices.open { display: flex; }
    .lg-choice-btn {
      position: relative;
      display: inline-flex; align-items: center; justify-content: center; gap: 10px;
      padding: 14px 22px; border-radius: 16px;
      border: 1px solid rgba(226, 214, 255, 0.36);
      background: linear-gradient(135deg, rgba(24, 20, 48, 0.80) 0%, rgba(34, 26, 62, 0.74) 100%);
      color: #fbf9ff;
      font: 600 14.5px/1.45 inherit; letter-spacing: 0.3px; text-align: center; cursor: pointer;
      backdrop-filter: blur(14px) saturate(1.15); -webkit-backdrop-filter: blur(14px) saturate(1.15);
      box-shadow: 0 12px 32px rgba(10, 8, 24, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      transition: transform 0.18s ease, background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    }
    .lg-choice-btn:not(.is-nsfw)::before,
    .lg-choice-btn:not(.is-nsfw)::after {
      content: '✦'; font-size: 10px; color: rgba(253, 230, 138, 0.65); flex-shrink: 0;
      transition: color 0.18s ease, transform 0.18s ease;
    }
    .lg-choice-btn:hover {
      background: linear-gradient(135deg, rgba(139, 92, 246, 0.68) 0%, rgba(167, 139, 250, 0.56) 100%);
      border-color: rgba(243, 232, 255, 0.82);
      box-shadow: 0 14px 36px rgba(109, 82, 245, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.28);
      transform: translateY(-1px) scale(1.02);
    }
    .lg-choice-btn:not(.is-nsfw):hover::before,
    .lg-choice-btn:not(.is-nsfw):hover::after {
      color: #fde68a; transform: scale(1.15);
    }
    .lg-choice-btn.is-nsfw {
      display: inline-flex; align-items: center; justify-content: center; gap: 9px;
      background: linear-gradient(135deg, rgba(236, 72, 153, 0.72) 0%, rgba(244, 114, 182, 0.66) 52%, rgba(219, 39, 119, 0.76) 100%);
      border: 1px solid rgba(253, 224, 240, 0.84);
      color: #fff5fa;
      box-shadow: 0 12px 32px rgba(236, 72, 153, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 0 22px rgba(244, 114, 182, 0.34);
    }
    .lg-choice-btn.is-nsfw:hover {
      background: linear-gradient(135deg, rgba(244, 63, 146, 0.90) 0%, rgba(244, 114, 182, 0.86) 52%, rgba(219, 39, 119, 0.92) 100%);
      border-color: #ffffff;
      box-shadow: 0 14px 38px rgba(236, 72, 153, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.36), 0 0 28px rgba(249, 168, 212, 0.52);
      transform: translateY(-1px) scale(1.03);
    }
    .lg-choice-heart {
      display: inline-flex; align-items: center; font-size: 16px; line-height: 1;
      filter: drop-shadow(0 0 6px rgba(255, 228, 240, 0.85));
      animation: lg-heart-beat 1.5s ease-in-out infinite;
    }
    @keyframes lg-heart-beat {
      0%, 100% { transform: scale(1); }
      30% { transform: scale(1.22); }
      60% { transform: scale(0.96); }
    }

    /* 底部对话框（暮云星纱 · 完整保留可调尺寸/透明度/毛玻璃/字号，叠加上沿星光细线） */
    .lg-dialog-wrap {
      position: relative; z-index: 45;
      width: min(1360px, var(--lg-dialog-width, 87%));
      margin: 0 auto max(var(--lg-dialog-bottom, 21px), env(safe-area-inset-bottom, 0px));
      transition: opacity 0.22s ease, transform 0.22s ease;
    }
    .lg-gal.ui-hidden .lg-dialog-wrap,
    .lg-gal.ui-hidden .lg-gal-tools { opacity: 0; pointer-events: none; transform: translateY(16px); }

    .lg-nameplate-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      margin-bottom: 5px; padding: 0 2px;
    }
    .lg-nameplate {
      position: relative;
      display: inline-flex; align-items: center; gap: 0.42em; min-width: 0;
      padding: 0.34em 0.95em 0.34em 0.78em; border-radius: 999px;
      background: var(--lg-name-bg, rgba(21, 19, 40, 0.62));
      border: 1px solid rgba(235, 224, 255, 0.34);
      backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.12);
      -webkit-backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.12);
      font-size: var(--lg-name-size, 18px); font-weight: 700; letter-spacing: 0.6px; white-space: nowrap;
      color: #fbf9ff; text-shadow: 0 1px 4px rgba(10, 8, 24, 0.72);
      box-shadow: 0 6px 18px rgba(10, 8, 24, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 0 14px color-mix(in srgb, var(--speaker-color, #c4b5fd) 26%, transparent);
    }
    .lg-nameplate::before {
      content: ''; width: 0.44em; height: 0.44em; border-radius: 2px; transform: rotate(45deg); flex-shrink: 0;
      background: var(--speaker-color, #fde68a);
      box-shadow: 0 0 8px var(--speaker-color, rgba(253, 230, 138, 0.8));
    }
    .lg-mood-tag {
      font-size: 11px; padding: 2px 7px; border-radius: 999px;
      background: rgba(216, 180, 254, 0.16); color: rgba(243, 232, 255, 0.92); font-weight: 600;
    }
    .lg-gal-tools {
      display: flex; align-items: center; gap: 5px; flex-shrink: 0; flex-wrap: nowrap;
    }
    .lg-mini-btn {
      display: inline-flex; align-items: center; justify-content: center; min-height: 28px;
      padding: 4px 10px; border-radius: 999px;
      border: 1px solid var(--lg-dialog-border, rgba(235, 224, 255, 0.24));
      background: var(--lg-btn-bg, rgba(21, 19, 40, 0.54)); color: rgba(246, 243, 255, 0.94);
      backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.1);
      -webkit-backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.1);
      font: 600 12px/1.2 inherit; letter-spacing: 0.2px; cursor: pointer; white-space: nowrap; flex-shrink: 0;
      text-shadow: 0 1px 2px rgba(10, 8, 24, 0.58);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
    }
    .lg-mini-btn:hover {
      background: rgba(167, 139, 250, 0.28); border-color: rgba(233, 213, 255, 0.55); color: #ffffff;
      box-shadow: 0 0 12px rgba(196, 181, 253, 0.24);
    }
    .lg-mini-btn.on {
      background: linear-gradient(135deg, rgba(139, 92, 246, 0.68), rgba(167, 139, 250, 0.52));
      border-color: rgba(233, 213, 255, 0.72); color: #ffffff;
      box-shadow: 0 0 14px rgba(167, 139, 250, 0.34);
    }
    .lg-more-wrap { position: relative; display: inline-flex; align-items: center; }
    .lg-more-btn { min-width: 30px; padding: 4px 9px; font-size: 14px; line-height: 1; letter-spacing: 1px; }
    .lg-gal-menu {
      position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 60;
      min-width: 122px; padding: 5px; border-radius: 14px;
      background: rgba(21, 19, 40, 0.88); border: 1px solid rgba(226, 214, 255, 0.34);
      backdrop-filter: blur(14px) saturate(1.15); -webkit-backdrop-filter: blur(14px) saturate(1.15);
      box-shadow: 0 14px 32px rgba(10, 8, 24, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.14);
      display: flex; flex-direction: column; gap: 3px;
    }
    .lg-menu-item {
      width: 100%; text-align: left; padding: 7px 11px; border-radius: 9px; border: 0;
      background: transparent; color: #f5f2ff; font: 600 12.5px/1.25 inherit;
      cursor: pointer; white-space: nowrap; transition: background 0.15s ease, color 0.15s ease;
    }
    .lg-menu-item:hover, .lg-menu-item:active { background: rgba(196, 181, 253, 0.24); color: #fff; }
    .lg-menu-item.on { background: rgba(139, 92, 246, 0.45); color: #fff; }
    .lg-menu-item.pin-on { background: rgba(245, 158, 11, 0.24); color: #fef3c7; }

    /* 经典半透明全展开工具栏模式（在界面编辑器中可一键切换） */
    .lg-app[data-toolbar="classic"] .lg-more-btn { display: none; }
    .lg-app[data-toolbar="classic"] .lg-gal-menu {
      display: flex !important; position: static; flex-direction: row; align-items: center; gap: 5px;
      min-width: 0; padding: 0; border: 0; background: transparent;
      backdrop-filter: none; -webkit-backdrop-filter: none; box-shadow: none;
    }
    .lg-app[data-toolbar="classic"] .lg-menu-item {
      width: auto; text-align: center; min-height: 28px; padding: 4px 10px; border-radius: 999px;
      border: 1px solid var(--lg-dialog-border, rgba(235, 224, 255, 0.24));
      background: var(--lg-btn-bg, rgba(21, 19, 40, 0.54)); color: rgba(246, 243, 255, 0.94);
      backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.1);
      -webkit-backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.1);
      font: 600 12px/1.2 inherit; text-shadow: 0 1px 2px rgba(10, 8, 24, 0.58);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
    }
    .lg-app[data-toolbar="classic"] .lg-menu-item:hover { background: rgba(167, 139, 250, 0.28); border-color: rgba(233, 213, 255, 0.55); }
    .lg-app[data-toolbar="classic"] .lg-menu-item.on { background: rgba(139, 92, 246, 0.64); border-color: rgba(233, 213, 255, 0.72); }

    .lg-textbox {
      position: relative; overflow: hidden;
      min-height: clamp(140px, max(19vh, var(--lg-dialog-min-h, 150px)), 320px); padding: 14px 24px 11px;
      border-radius: var(--lg-dialog-radius, 16px);
      border: 1px solid var(--lg-dialog-border, rgba(235, 224, 255, 0.24));
      background: linear-gradient(180deg, var(--lg-dialog-bg-top, rgba(21, 19, 40, 0.40)) 0%, var(--lg-dialog-bg-bottom, rgba(21, 19, 40, 0.50)) 100%);
      backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.12);
      -webkit-backdrop-filter: blur(var(--lg-dialog-blur, 8px)) saturate(1.12);
      box-shadow: 0 12px 32px rgba(10, 8, 24, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      cursor: pointer; display: flex; flex-direction: column; justify-content: space-between;
    }
    .lg-textbox::before {
      content: ''; position: absolute; top: 0; left: 18px; right: 18px; height: 1px;
      background: var(--lg-star-line); pointer-events: none;
    }
    .lg-text {
      font-size: var(--lg-text-size, 21px); line-height: 1.62; letter-spacing: 0.2px;
      color: var(--lg-text-color, #f9f7ff);
      text-shadow: 0 1px 4px rgba(10, 8, 24, 0.85), 0 0 2px rgba(10, 8, 24, 0.65);
      white-space: pre-wrap; word-break: break-word;
      height: auto; min-height: 1.6em; max-height: 30vh; overflow-y: auto;
      scrollbar-width: thin; overscroll-behavior: contain;
    }
    .lg-text.narration { color: #eae2ff; font-style: italic; }
    .lg-next-ind {
      position: static; align-self: flex-end; margin-top: 4px;
      font-size: 13px; line-height: 1.15; letter-spacing: 0.4px; color: #f3e8ff; font-weight: 600;
      text-shadow: 0 1px 4px rgba(10, 8, 24, 0.85), 0 0 8px rgba(216, 180, 254, 0.38);
      animation: lg-pulse-next 1.3s ease-in-out infinite;
    }
    @keyframes lg-pulse-next { 0%,100% { opacity: 0.38; transform: translateY(0); } 50% { opacity: 1; transform: translateY(2.5px); } }

    .lg-loading-bar {
      display: none; align-items: center; gap: 8px; margin-top: 10px;
      font-size: 12.5px; color: #d8b4fe;
    }
    .lg-loading-bar.on { display: flex; }
    .lg-spinner {
      width: 14px; height: 14px; border-radius: 50%;
      border: 2px solid rgba(216, 180, 254, 0.28); border-top-color: #fde68a;
      animation: lg-spin 0.8s linear infinite;
    }
    @keyframes lg-spin { to { transform: rotate(360deg); } }

    .lg-unhide-hint {
      position: absolute; bottom: 16px; right: 18px; z-index: 50;
      display: none; padding: 7px 15px; border-radius: 999px;
      background: rgba(21, 19, 40, 0.72); border: 1px solid rgba(226, 214, 255, 0.34);
      backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      color: #fbf9ff; font-size: 12px; cursor: pointer;
    }
    .lg-gal.ui-hidden .lg-unhide-hint { display: inline-flex; }

    /* 弹窗（设置 & 对话记录 · 暮云星纱质感） */
    .lg-modal-mask {
      position: absolute; inset: 0; z-index: 70;
      display: none; align-items: center; justify-content: center; padding: 18px;
      background: rgba(10, 8, 22, 0.68); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
    }
    .lg-modal-mask.open { display: flex; }
    .lg-modal {
      position: relative;
      width: min(640px, 100%); max-height: min(84vh, 720px);
      display: flex; flex-direction: column; overflow: hidden;
      border-radius: 20px; border: 1px solid rgba(226, 214, 255, 0.26);
      background: rgba(20, 18, 38, 0.94); color: #f6f3ff;
      box-shadow: 0 26px 64px rgba(8, 6, 20, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .lg-modal::before {
      content: ''; position: absolute; top: 0; left: 28px; right: 28px; height: 1px;
      background: var(--lg-star-line); pointer-events: none;
    }
    .lg-modal-hd {
      display: flex; align-items: center; justify-content: space-between;
      padding: 15px 20px; border-bottom: 1px solid rgba(226, 214, 255, 0.12);
      font-size: 15px; font-weight: 700; letter-spacing: 0.4px;
    }
    .lg-modal-bd {
      padding: 16px 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px;
      user-select: text; -webkit-user-select: text;
    }
    .lg-modal-ft {
      display: flex; justify-content: flex-end; gap: 8px;
      padding: 12px 20px; border-top: 1px solid rgba(226, 214, 255, 0.12);
    }
    .lg-field { display: flex; flex-direction: column; gap: 5px; }
    .lg-field label { font-size: 12.5px; color: #cfc6ea; font-weight: 600; }
    .lg-field input, .lg-field select {
      padding: 9px 12px; border-radius: 10px;
      border: 1px solid rgba(226, 214, 255, 0.20); background: rgba(12, 10, 26, 0.82); color: #fbf9ff;
      font: 13px/1.4 inherit; outline: none; transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }
    .lg-field input:focus, .lg-field select:focus {
      border-color: rgba(216, 180, 254, 0.72); box-shadow: 0 0 0 2px rgba(167, 139, 250, 0.18);
    }
    .lg-sec-title {
      font-size: 12.5px; font-weight: 700; color: #e9d5ff; letter-spacing: 0.5px;
      margin-top: 4px; padding-bottom: 4px; border-bottom: 1px solid rgba(216, 180, 254, 0.2);
    }
    .lg-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .lg-cache-box {
      display: flex; flex-direction: column; gap: 6px; min-width: 0; overflow-wrap: anywhere;
    }
    .lg-history-floor {
      border: 1px solid rgba(226, 214, 255, 0.18); border-radius: 14px;
      background: rgba(14, 12, 30, 0.72); padding: 11px 13px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .lg-history-floor.is-orphan {
      border-color: rgba(251, 191, 36, 0.45);
      background: rgba(46, 26, 14, 0.52);
    }
    .lg-history-floor-hd {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 12.5px; font-weight: 700; color: #f3e8ff;
    }
    .lg-history-snippet {
      font-size: 11.5px; color: rgba(219, 212, 245, 0.72); line-height: 1.45;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .lg-history-cards { display: flex; flex-wrap: wrap; gap: 7px; }
    .lg-history-card {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 6px 11px; border-radius: 11px;
      border: 1px solid rgba(226, 214, 255, 0.24);
      background: rgba(34, 28, 62, 0.78); color: #fbf9ff;
      font: 600 12px/1.3 inherit; cursor: pointer;
      transition: transform 0.14s ease, border-color 0.14s ease, background 0.14s ease;
    }
    .lg-history-card:hover {
      background: rgba(67, 56, 118, 0.88);
      border-color: var(--card-accent, rgba(233, 213, 255, 0.65));
      transform: translateY(-1px);
    }
    .lg-history-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
      padding: 10px 12px; border-radius: 12px;
      background: rgba(196, 181, 253, 0.06); border: 1px solid rgba(216, 180, 254, 0.22);
      font-size: 12px; color: #ebe4ff;
    }
    .lg-cache-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .lg-roster-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
    .lg-roster-chip {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 10px; border-radius: 999px;
      border: 1px solid rgba(226, 214, 255, 0.22);
      background: rgba(22, 18, 42, 0.76);
      color: rgba(226, 214, 255, 0.62);
      font: 600 12px/1.25 inherit; cursor: pointer;
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.14s ease, opacity 0.16s ease;
    }
    .lg-roster-chip:hover:not(:disabled) {
      border-color: rgba(233, 213, 255, 0.52);
      transform: translateY(-0.5px);
    }
    .lg-roster-chip.is-active {
      border-color: var(--chip-accent, rgba(167, 139, 250, 0.72));
      background: rgba(88, 70, 148, 0.42);
      color: #fbf9ff;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
    }
    .lg-roster-chip.is-hidden {
      opacity: 0.62;
    }
    .lg-roster-chip:disabled { cursor: not-allowed; opacity: 0.5; }
    .lg-roster-chip-dot {
      width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0;
      background: var(--chip-accent, #c4b5fd);
    }
    .lg-roster-chip.is-hidden .lg-roster-chip-dot {
      background: rgba(148, 163, 184, 0.55);
    }
    .lg-roster-chip-state {
      font-size: 10.5px; opacity: 0.85;
    }
    .lg-cache-progress { font-size: 11.5px; color: #d8b4fe; }
    .lg-log-item {
      padding: 10px 13px; border-radius: 12px;
      background: rgba(196, 181, 253, 0.06); border: 1px solid rgba(226, 214, 255, 0.12);
    }
    .lg-log-who { font-size: 12px; font-weight: 700; margin-bottom: 3px; color: #fde68a; letter-spacing: 0.3px; }
    .lg-log-text { font-size: 13.5px; line-height: 1.62; color: #f3effe; }

    /* Toast（星纱轻浮条） */
    .lg-toast {
      position: absolute; top: 72px; left: 50%; transform: translateX(-50%) translateY(-8px);
      z-index: 80; padding: 8px 18px; border-radius: 999px;
      background: rgba(21, 19, 40, 0.86); border: 1px solid rgba(226, 214, 255, 0.42);
      backdrop-filter: blur(12px) saturate(1.15); -webkit-backdrop-filter: blur(12px) saturate(1.15);
      color: #fbf9ff; font-size: 12.5px; font-weight: 600; letter-spacing: 0.25px;
      opacity: 0; pointer-events: none; transition: all 0.24s ease;
      box-shadow: 0 10px 28px rgba(10, 8, 24, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.16);
    }
    .lg-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

    /* 实时界面可视化编辑器（悬浮侧栏，不遮挡舞台预览） */
    .lg-ui-editor {
      position: absolute; top: 10px; right: 10px; bottom: 10px; z-index: 78;
      width: min(332px, calc(100% - 20px));
      display: none; flex-direction: column; overflow: hidden;
      border-radius: 18px; border: 1px solid rgba(226, 214, 255, 0.32);
      background: rgba(20, 18, 38, 0.88); color: #f6f3ff;
      backdrop-filter: blur(16px) saturate(1.15); -webkit-backdrop-filter: blur(16px) saturate(1.15);
      box-shadow: 0 18px 48px rgba(8, 6, 20, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .lg-ui-editor.open { display: flex; }
    .lg-ui-editor.collapsed {
      bottom: auto; width: auto; height: auto; border-radius: 999px;
    }
    .lg-ui-editor.collapsed .lg-uie-bd,
    .lg-ui-editor.collapsed .lg-uie-ft { display: none; }
    .lg-uie-hd {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 10px 12px; border-bottom: 1px solid rgba(226, 214, 255, 0.12);
      font-size: 13px; font-weight: 700;
    }
    .lg-uie-hd-btns { display: inline-flex; align-items: center; gap: 5px; }
    .lg-uie-bd {
      flex: 1 1 auto; overflow-y: auto; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 9px;
      overscroll-behavior: contain; user-select: text; -webkit-user-select: text;
    }
    .lg-uie-ft {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding: 8px 12px; border-top: 1px solid rgba(226, 214, 255, 0.12);
    }
    .lg-uie-presets { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .lg-uie-preset-btn {
      padding: 6px 8px; border-radius: 10px; border: 1px solid rgba(226, 214, 255, 0.2);
      background: rgba(196, 181, 253, 0.08); color: #f6f3ff;
      font: 600 11.5px/1.25 inherit; cursor: pointer; text-align: center;
      transition: background 0.16s ease, border-color 0.16s ease;
    }
    .lg-uie-preset-btn:hover { background: rgba(196, 181, 253, 0.18); }
    .lg-uie-preset-btn.active {
      background: linear-gradient(135deg, rgba(139, 92, 246, 0.58), rgba(196, 181, 253, 0.34));
      border-color: rgba(233, 213, 255, 0.72); color: #fff;
    }
    .lg-uie-row {
      display: grid; grid-template-columns: 96px minmax(0, 1fr) 44px; align-items: center; gap: 6px;
      font-size: 11.5px; color: #d5cce9;
    }
    .lg-uie-row input[type="range"] { width: 100%; accent-color: #a78bfa; margin: 0; }
    .lg-uie-row input[type="color"] {
      width: 100%; height: 26px; padding: 1px; border-radius: 6px;
      border: 1px solid rgba(226, 214, 255, 0.24); background: transparent; cursor: pointer;
    }
    .lg-uie-row select {
      grid-column: span 2; padding: 5px 8px; border-radius: 8px;
      border: 1px solid rgba(226, 214, 255, 0.22); background: rgba(12, 10, 26, 0.86); color: #fbf9ff;
      font: 600 11.5px/1.3 inherit;
    }
    .lg-uie-val { text-align: right; font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: #e9d5ff; }
    .lg-uie-css {
      width: 100%; min-height: 68px; resize: vertical; padding: 7px 9px; border-radius: 9px;
      border: 1px solid rgba(226, 214, 255, 0.2); background: rgba(10, 8, 22, 0.85); color: #f3effe;
      font: 11.5px/1.45 ui-monospace, Consolas, monospace; outline: none;
    }
    .lg-uie-css:focus { border-color: #c4b5fd; }

    /* 紧凑横屏微调（保留全屏铺满与半透明浮层，绝不缩成黑边小框） */
    @media (max-height: 540px), (max-width: 960px) {
      .lg-topbar { top: 6px; left: 8px; right: 8px; gap: 6px; }
      .lg-loc-card { padding: 5px 11px; border-radius: 13px; }
      .lg-loc-title { font-size: 13.5px; gap: 6px; }
      .lg-loc-sub { font-size: 10px; }
      .lg-tension-pill { font-size: 10px; padding: 2px 7px; margin-top: 2px; }
      .lg-top-actions { padding: 3px; gap: 3px; }
      .lg-btn { padding: 4px 9px; font-size: 11.5px; min-height: 28px; }
      .lg-btn svg { width: 12.5px; height: 12.5px; }
      .lg-minimap { bottom: 6px; padding: 3px 6px; gap: 2px; }
      .lg-mm-toggle { height: 25px; padding: 0 7px; font-size: 10.5px; }
      .lg-mm-node { padding: 4px 8px; font-size: 11px; min-height: 26px; }
      .lg-pan-hint { bottom: 44px; font-size: 11px; padding: 4px 10px; }
      .lg-exit, .lg-exit[data-dir="door"] { padding: 7px 10px; gap: 3px; border-radius: 13px; }
      .lg-exit-arrow, .lg-exit[data-dir="door"] .lg-exit-arrow { font-size: 16px; }
      .lg-exit-label { font-size: 11px; }
      .lg-chibi-bubble { max-width: min(54cqw, 196px); padding: 3px 10px; font-size: 10.5px; }
      .lg-chibi.style-bed-sit:not(:has(.lg-chibi-name)) { padding-bottom: 16px; }
      .lg-sprite-slot.style-bust img {
        height: calc(min(94vh, 560px) * var(--lg-bust-scale, 1));
      }
      .lg-dialog-wrap {
        width: min(920px, var(--lg-dialog-width, 94%));
        margin-bottom: max(min(var(--lg-dialog-bottom, 12px), 10px), env(safe-area-inset-bottom, 0px));
      }
      .lg-nameplate-row { margin-bottom: 3px; gap: 5px; }
      .lg-nameplate { padding: 0.24em 0.8em 0.24em 0.65em; font-size: min(var(--lg-name-size, 18px), 15px); }
      .lg-gal-tools { gap: 4px; overflow: visible; }
      .lg-app[data-toolbar="classic"] .lg-gal-tools {
        overflow-x: auto; max-width: 78%; scrollbar-width: none;
      }
      .lg-app[data-toolbar="classic"] .lg-gal-tools::-webkit-scrollbar { display: none; }
      .lg-mini-btn, .lg-app[data-toolbar="classic"] .lg-menu-item {
        min-height: 25px; padding: 3px 9px; font-size: 11.5px;
      }
      .lg-more-btn { min-width: 27px; padding: 3px 7px; font-size: 13.5px; }
      .lg-textbox {
        min-height: clamp(88px, 23vh, 104px);
        padding: 9px 14px 8px;
      }
      .lg-text {
        font-size: min(var(--lg-text-size, 15.5px), 16px);
        line-height: 1.48; max-height: 25vh;
      }
      .lg-next-ind { margin-top: 2px; font-size: 11.5px; }
      .lg-choices { top: 42%; gap: 7px; width: min(440px, 84%); }
      .lg-choice-btn { padding: 9px 14px; font-size: 13px; border-radius: 13px; }
      .lg-modal { max-height: 92%; }
      .lg-grid-2 { grid-template-columns: minmax(0, 1fr); }
    }
  `;

  // =========================================================================
  // 7. 核心 UI 挂载器（公寓探索 + Galgame 演出）
  // =========================================================================
  function mountLoungeUI(doc, { onClose, getRoundInfo, onManualReroll, onStateChanged, onLayoutConfigChanged, onRefreshReconcile }) {
    doc.documentElement.lang = 'zh-CN';
    doc.head.innerHTML = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>云端茶话会 · 公寓互动</title><style>${IFRAME_CSS}\n      .lg-app [hidden] { display: none !important; }\n      .lg-bg { pointer-events: none; }\n      .lg-bg > img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; user-select: none; -webkit-user-select: none; -webkit-user-drag: none; }\n    </style><style id="lg-custom-user-css"></style>`;

    doc.body.innerHTML = `
      <div class="lg-app" id="lg-app" data-toolbar="compact">
        <div class="lg-stage" id="lg-stage">
          <div class="lg-stage-canvas" id="lg-stage-canvas">
            <div class="lg-bg" id="lg-bg"><img id="lg-bg-img" alt="" fetchpriority="high" decoding="async" draggable="false" hidden></div>
            <div class="lg-vignette"></div>
            <div class="lg-hotspots" id="lg-hotspots"></div>
          </div>
          <div class="lg-pan-hint" id="lg-pan-hint">按住拖动浏览全景 · 点击角色互动</div>
        </div>

        <header class="lg-topbar" id="lg-topbar">
          <div class="lg-loc-card">
            <div class="lg-loc-title">
              <span class="lg-loc-star" aria-hidden="true">✦</span>
              <span id="lg-room-name">茶话客厅</span>
              <span class="lg-round-badge" id="lg-round-badge">待互动 --</span>
              <button class="lg-history-pill-btn" id="btn-floor-history" type="button" title="查看最近 5 层历史小剧场">往期</button>
              <button class="lg-history-pill-btn" id="btn-active-roster-pill" type="button" title="选择当前活跃 AI 娘（仅选定角色刷新小剧场，未选角色隐藏）">活跃</button>
            </div>
            <div class="lg-loc-sub" id="lg-room-sub">云端茶话会 · 公共起居区</div>
            <div class="lg-tension-pill" id="lg-tension-pill"></div>
          </div>
          <div class="lg-top-actions">
            <button class="lg-btn" id="btn-calibrate" type="button" ${IS_DEV ? '' : 'hidden'} title="拖拽调整当前房间的小人或门/箭头按钮位置">调位置</button>
            <button class="lg-btn" id="btn-reroll" type="button" ${IS_DEV ? '' : 'hidden'} title="重置本轮互动或随机刷新站位">刷新位置</button>
            <button class="lg-btn" id="btn-test-meta-egg" type="button" ${IS_DEV ? '' : 'hidden'} title="开发测试：强制在客厅刷新信号串线 Meta 彩蛋">✦ 彩蛋</button>
            <button class="lg-btn" id="btn-bgm-toggle" type="button" title="开关场景背景音乐（对话不打断）"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><span>BGM</span></button>
            <button class="lg-btn" id="btn-open-ui-editor" type="button" title="实时自定义对话框透明度、样式、按钮栏与大图缩放"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>界面</span></button>
            <button class="lg-btn" id="btn-settings" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>设置</span></button>
            ${onClose ? `<button class="lg-btn danger" id="btn-close" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg><span>${IS_PREVIEW ? '回客厅' : '返回酒馆'}</span></button>` : ''}
          </div>
        </header>

        <div class="lg-cal-bar" id="lg-cal-bar" ${IS_DEV ? '' : 'hidden'}>
          <span class="lg-cal-tag" id="cal-target">当前：未选中</span>
          <label id="cal-room-wrap" style="display:inline-flex;align-items:center;gap:5px;">
            房间
            <select id="cal-room"></select>
          </label>
          <label id="cal-scale-wrap" style="display:inline-flex;align-items:center;gap:6px;">
            大小
            <input id="cal-scale" type="range" min="0.30" max="1.80" step="0.01" value="1">
          </label>
          <span class="lg-cal-coords" id="cal-coords">X:50% Y:90% 100%</span>
          <button class="lg-mini-btn" id="btn-cal-reset" type="button" title="只重置当前选中的项目">重置选中</button>
          <button class="lg-mini-btn" id="btn-cal-copy" type="button">📋 复制全部坐标</button>
          <button class="lg-mini-btn on" id="btn-cal-done" type="button">保存锁定</button>
        </div>

        <nav class="lg-minimap" id="lg-minimap" aria-label="公寓房间导航"></nav>

        <!-- Galgame 演出层 -->
        <section class="lg-gal" id="lg-gal">
          <div class="lg-light-overlay" id="lg-light"></div>
          <div class="lg-sprites" id="lg-sprites">
            <div class="lg-sprite-slot" id="slot-left"></div>
            <div class="lg-sprite-slot" id="slot-center"></div>
            <div class="lg-sprite-slot" id="slot-right"></div>
          </div>
          <div class="lg-cg-layer" id="lg-cg-layer">
            <img class="lg-cg-img" id="lg-cg-img" alt="Event CG" draggable="false" />
          </div>
          <div class="lg-stars" id="lg-stars"></div>
          <div class="lg-blush-overlay" id="lg-blush"></div>
          <div class="lg-meta-fx-layer" id="lg-meta-fx"></div>
          <div class="lg-cg-badge" id="lg-cg-badge">✦ EVENT CG · 深夜枕边（按 H 或点隐藏UI纯享画面）</div>

          <div class="lg-choices" id="lg-choices"></div>

          <div class="lg-dialog-wrap" id="lg-dialog-wrap">
            <div class="lg-nameplate-row">
              <div class="lg-nameplate" id="lg-nameplate">
                <span id="lg-speaker"></span>
                ${IS_DEV ? '<span class="lg-mood-tag" id="lg-mood"></span><span class="lg-source-tag" id="lg-source-tag"></span>' : ''}
              </div>
              <div class="lg-gal-tools">
                <button class="lg-mini-btn" id="btn-auto" type="button" title="自动推进对话">自动</button>
                <button class="lg-mini-btn" id="btn-mem" type="button" title="将当前对话摘要写入酒馆聊天变量">记入记忆</button>
                <button class="lg-mini-btn" id="btn-log" type="button" title="查看本次演出对话记录">对话记录</button>
                <div class="lg-more-wrap" id="lg-more-wrap">
                  <button class="lg-mini-btn lg-more-btn" id="btn-gal-more" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作" title="更多操作">⋯</button>
                  <div class="lg-gal-menu" id="lg-gal-menu" role="menu" hidden>
                    <button class="lg-menu-item" id="btn-defer-rest" type="button" role="menuitem" title="锁定当前小剧场与站位，不被后续新回复覆盖">留待休息</button>
                    <button class="lg-menu-item" id="btn-hide-ui" type="button" role="menuitem">隐藏界面</button>
                    <button class="lg-menu-item" id="btn-regen" type="button" role="menuitem">从头重看</button>
                    <button class="lg-menu-item" id="btn-gal-ui-editor" type="button" role="menuitem">界面编辑</button>
                  </div>
                </div>
                <button class="lg-mini-btn" id="btn-exit-gal" type="button">退出</button>
              </div>
            </div>
            <div class="lg-textbox" id="lg-textbox">
              <div class="lg-text" id="lg-text"></div>
              <div class="lg-loading-bar" id="lg-loading">
                <span class="lg-spinner"></span>
                <span id="lg-loading-msg">正在请求生成茶话会情景演出…</span>
              </div>
              <div class="lg-next-ind" id="lg-next-ind">▼</div>
            </div>
          </div>
          <button class="lg-unhide-hint" id="btn-unhide" type="button">点击恢复对话框（或按 H）</button>
        </section>

        <!-- 设置弹窗 -->
        <div class="lg-modal-mask" id="modal-settings">
          <div class="lg-modal">
            <div class="lg-modal-hd">
              <span>云端茶话会 · 设置</span>
              <button class="lg-mini-btn" id="btn-close-settings" type="button">✕</button>
            </div>
            <div class="lg-modal-bd">
              <div class="lg-sec-title">0. 轻量远程素材源（无需下载素材包，立绘为 WebP）</div>
              <div class="${IS_DEV ? 'lg-grid-2' : ''}">
                <div class="lg-field" ${IS_DEV ? '' : 'hidden'}>
                  <label>素材加载方式</label>
                  <select id="cfg-assetMode">
                    <option value="remote">云端仓库直连（酒馆轻量模式推荐）</option>
                    <option value="local">本地目录（../新建文件夹/）</option>
                  </select>
                </div>
                <div class="lg-field">
                  <label>网络线路（加载慢时可切换国内镜像加速）</label>
                  <select id="cfg-cdnPreset">
                    <option value="">-- 选择网络线路 --</option>
                    <option value="raw">GitHub 官方直连</option>
                    <option value="ghfast">ghfast.top 镜像加速</option>
                    <option value="ghproxy">gh-proxy.com 镜像加速</option>
                  </select>
                </div>
              </div>
              <div class="lg-field" ${IS_DEV ? '' : 'hidden'}>
                <label>全年龄主素材库基址（cloud-teahouse）</label>
                <input id="cfg-sfwBaseUrl" type="text" placeholder="https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse/main/">
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-enableDlc" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#ec4899;">
                <label for="cfg-enableDlc" style="margin:0;cursor:pointer;">启用 NSFW 扩展素材库（默认开启，取消勾选可随时屏蔽；远程与本地模式均受控）</label>
              </div>
              <div class="lg-field" ${IS_DEV ? '' : 'hidden'}>
                <label>NSFW 扩展素材库基址（cloud-teahouse-dlc）</label>
                <input id="cfg-dlcBaseUrl" type="text" placeholder="https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse-dlc/main/">
              </div>
              <div class="lg-manifest-box">
                <span id="cfg-manifest-info">清单状态：主库 114 项｜DLC 未开启</span>
                <button class="lg-mini-btn" id="btn-refresh-manifest" type="button">🔄 刷新清单</button>
              </div>
              <div class="lg-cache-box">
                <span id="cfg-content-info">内容热更：内置六人（引擎协议 API v${ENGINE_API}｜每 24 小时自动检查）</span>
                <span id="cfg-dlc-content-info" style="font-size:11.5px;color:rgba(249,168,212,0.86);">DLC 热更：未开启</span>
                <div class="lg-grid-2">
                  <div class="lg-field">
                    <label>主库快速选择版本号</label>
                    <select id="cfg-contentRevisionSelect">
                      <option value="">跟随最新（自动）</option>
                    </select>
                  </div>
                  <div class="lg-field">
                    <label>主库手动输入版本号（如 v1.0.2 / v1.1.0）</label>
                    <input id="cfg-contentRevision" type="text" placeholder="留空或 auto 跟随最新">
                  </div>
                </div>
                <div class="lg-cache-actions">
                  <button class="lg-mini-btn primary" id="btn-apply-content-revision" type="button" title="按上方版本号拉取并校验主库内容包，不重导脚本即可热更或回滚">🔄 应用主库版本 / 检查热更</button>
                  <button class="lg-mini-btn" id="btn-reset-content-revision" type="button" title="取消主库版本锁定并重新跟随最新版本">↩ 主库跟随最新</button>
                </div>
                <div id="cfg-dlc-revision-wrap" style="margin-top:6px;padding-top:6px;border-top:1px dashed rgba(244,114,182,0.24);">
                  <div class="lg-grid-2">
                    <div class="lg-field">
                      <label>DLC 快速选择版本号</label>
                      <select id="cfg-dlcContentRevisionSelect">
                        <option value="">跟随最新（自动）</option>
                      </select>
                    </div>
                    <div class="lg-field">
                      <label>DLC 手动输入版本号</label>
                      <input id="cfg-dlcContentRevision" type="text" placeholder="留空或 auto 跟随最新">
                    </div>
                  </div>
                  <div class="lg-cache-actions" style="margin-top:4px;">
                    <button class="lg-mini-btn" id="btn-apply-dlc-revision" type="button">🔄 应用 DLC 版本</button>
                    <button class="lg-mini-btn" id="btn-reset-dlc-revision" type="button">↩ DLC 跟随最新</button>
                  </div>
                </div>
              </div>
              <div class="lg-cache-box" ${IS_DEV ? '' : 'hidden'}>
                <span style="font-size:12px;font-weight:700;color:#bae6fd;">作者试演模式（仅开发者/预览可见，不影响玩家读取顺序）</span>
                <div class="lg-grid-2">
                  <div class="lg-field">
                    <label>指定试演房间（author_room）</label>
                    <input id="cfg-authorRoom" type="text" placeholder="如 winter_garden">
                  </div>
                  <div class="lg-field">
                    <label>指定试演刷点（author_encounter）</label>
                    <input id="cfg-authorEncounter" type="text" placeholder="如 glm_tea">
                  </div>
                </div>
                <div class="lg-grid-2">
                  <div class="lg-field">
                    <label>指定直达剧本（author_preset）</label>
                    <input id="cfg-authorPreset" type="text" placeholder="如 glm_winter_tea">
                  </div>
                  <div class="lg-cache-actions" style="align-self:end;">
                    <button class="lg-mini-btn primary" id="btn-apply-author-preview" type="button">▶ 立即试演预览</button>
                  </div>
                </div>
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-enableAssetCache" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#34d399;">
                <label for="cfg-enableAssetCache" style="margin:0;cursor:pointer;">开启本地持久化缓存（IndexedDB，重开酒馆免重下，低内存 LRU 防卡顿）</label>
              </div>
              <div class="lg-cache-box">
                <span id="cfg-cache-info">本地缓存：打开设置时自动统计</span>
                <span class="lg-cache-progress" id="cfg-cache-progress" hidden></span>
                <div class="lg-cache-actions">
                  <button class="lg-mini-btn" id="btn-precache-images" type="button" title="按当前设备分辨率低并发缓存房间与立绘，跳过已缓存项">📥 缓存地图与立绘</button>
                  <button class="lg-mini-btn" id="btn-precache-bgm" type="button" title="逐首缓存 5 首场景与彩蛋 BGM（约 22 MB，建议 Wi-Fi 下点击）">🎵 缓存 5 首 BGM</button>
                  <button class="lg-mini-btn" id="btn-precache-stop" type="button" hidden>⏹ 停止</button>
                  <button class="lg-mini-btn" id="btn-clear-cache" type="button" title="清空已保存在本机的地图、立绘与 BGM 缓存">🗑 清空缓存</button>
                </div>
              </div>

              <div class="lg-sec-title">1. 小剧场尾块与播放策略（点角色只读缓存，零额外请求）</div>
              <div class="lg-cache-box" id="cfg-activeChars-box" style="margin-bottom:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:12.5px;font-weight:700;color:#e0f2fe;">当前活跃 AI 娘（仅选定角色刷新小剧场，未选隐藏）</span>
                  <div class="lg-cache-actions">
                    <button class="lg-mini-btn" id="btn-active-chars-all" type="button" title="恢复全部已入住角色活跃">全员</button>
                    <button class="lg-mini-btn" id="btn-active-chars-sync-terminal" type="button" title="从当前聊天的终端活跃名单（aigirls_active）一键同步">同步终端</button>
                  </div>
                </div>
                <div class="lg-roster-chips" id="cfg-active-chars-list" role="group" aria-label="当前活跃 AI 娘列表"></div>
                <span id="cfg-active-chars-status" style="font-size:11.5px;color:rgba(199,210,254,0.88);line-height:1.45;"></span>
              </div>
              <div class="lg-cache-box" id="cfg-customNames-box" style="margin-bottom:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:12.5px;font-weight:700;color:#fde68a;">AI 娘称呼 / 赐名（随当前存档同步正文、对话美化与小剧场）</span>
                  <div class="lg-cache-actions">
                    <button class="lg-mini-btn" id="btn-custom-names-reset" type="button" title="清空全部自定义名字，恢复默认称呼">恢复默认</button>
                    <button class="lg-mini-btn primary" id="btn-custom-names-save" type="button" title="立即保存并同步到当前存档、美化名牌与小剧场">保存称呼</button>
                  </div>
                </div>
                <div id="cfg-custom-names-list" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin-top:6px;"></div>
                <span id="cfg-custom-names-status" style="font-size:11.5px;color:rgba(253,230,138,0.88);line-height:1.45;"></span>
              </div>
              <div class="lg-cache-box" id="cfg-ultraLight-box" style="margin-bottom:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <span style="font-size:12.5px;font-weight:700;color:#e0e7ff;">多开核心兼容 · 超轻量版模式（正文静默）</span>
                  <button class="lg-mini-btn" id="btn-toggle-ultra-light" type="button" aria-pressed="false" title="与其他命定核心多开时使用：AI 娘主正文默认静默、不抢主核心设定与战斗框，茶话会小剧场完整保留">✨ 开启超轻量版</button>
                </div>
                <span id="cfg-ultraLight-status" style="font-size:11.5px;color:rgba(199,210,254,0.88);line-height:1.45;"></span>
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-enableTailPrompt" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#8b5cf6;">
                <label for="cfg-enableTailPrompt" style="margin:0;cursor:pointer;">随主回复携带小剧场尾块（生成前自动注入格式规范，缺失时直接播本地预设）</label>
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-enableMetaEgg" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#fde68a;">
                <label for="cfg-enableMetaEgg" style="margin:0;cursor:pointer;">开启信号串线隐藏彩蛋（候补角色偶尔破壁露面，并在主回复中结合上下文吐槽）</label>
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-enableItemDrops" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#f472b6;">
                <label for="cfg-enableItemDrops" style="margin:0;cursor:pointer;">开启房间彩蛋物品刷新（与彩蛋同概率 2%，点击旁白后可选无视或收好写入主角背包）</label>
              </div>
              <div class="lg-field">
                <label for="cfg-refreshEveryFloors">茶话会刷新间隔（每几楼 AI 回复刷新一次，默认 1）</label>
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                  <input id="cfg-refreshEveryFloors" type="number" min="1" max="99" step="1" style="width:92px;flex-shrink:0;">
                  <span id="cfg-refreshEveryFloors-hint" style="font-size:11.5px;color:#a5b4fc;line-height:1.45;">每 1 楼刷新一次（每条 AI 回复刷新站位与小剧场）</span>
                </div>
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-forceLandscape" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#38bdf8;">
                <label for="cfg-forceLandscape" style="margin:0;cursor:pointer;">手机端强制横屏显示（竖屏握持时自动旋转为全屏横版大图）</label>
              </div>
              <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                <input id="cfg-enableDialogueCamera" type="checkbox" style="width:16px;height:16px;flex-shrink:0;accent-color:#c084fc;">
                <label for="cfg-enableDialogueCamera" style="margin:0;cursor:pointer;">启用对话镜头运镜（常态背景微呼吸 + 情绪自动推拉镜头）</label>
              </div>
              <div class="lg-grid-2">
                <div class="lg-field" style="display:flex;flex-direction:row;align-items:center;gap:8px;">
                  <input id="cfg-bgmEnabled" type="checkbox" style="width:16px;height:16px;accent-color:#a78bfa;">
                  <label for="cfg-bgmEnabled" style="margin:0;cursor:pointer;">开启场景 BGM（客厅/卧室/浴室/工坊，对话不打断）</label>
                </div>
                <div class="lg-field">
                  <label>BGM 音量：<span id="cfg-bgmVolumeVal">42%</span></label>
                  <input id="cfg-bgmVolume" type="range" min="0" max="100" step="1" style="padding:0;accent-color:#a78bfa;">
                </div>
              </div>
              <div class="lg-manifest-box">
                <span>自定义对话框透明度、半透明经典工具栏、字号与大图缩放</span>
                <button class="lg-mini-btn" id="btn-settings-ui-editor" type="button">🎨 打开界面编辑器</button>
              </div>
              <div class="lg-field">
                <label>立绘显示样式</label>
                <select id="cfg-portraitStyle">
                  <option value="auto">智能匹配（按角色×衣装加载透明半身无框立绘）</option>
                  <option value="bust">全部透明半身/全身立绘（无边框）</option>
                  <option value="card">全部精装方框（适合1:1差分）</option>
                </select>
              </div>

              <div ${IS_DEV ? '' : 'hidden'}>
              <div class="lg-sec-title">2. 公寓房间背景图（留空使用默认背景；填单图 URL 可单独覆盖）</div>
              <div class="lg-field"><label>客厅（living_room）</label><input id="cfg-bg-living_room" type="text" placeholder="留空自动从素材源加载 客厅.png"></div>
              <div class="lg-field"><label>走廊前段（corridor_front）</label><input id="cfg-bg-corridor_front" type="text" placeholder="留空自动从素材源加载 走廊前段.png"></div>
              <div class="lg-field"><label>茶话工坊（workshop）</label><input id="cfg-bg-workshop" type="text" placeholder="留空自动从素材源加载 工坊.png"></div>
              <div class="lg-field"><label>玩家卧室（player_room）</label><input id="cfg-bg-player_room" type="text" placeholder="留空自动从素材源加载 玩家卧室.png"></div>
              <div class="lg-field"><label>浴室厕所（bathroom）</label><input id="cfg-bg-bathroom" type="text" placeholder="留空自动从素材源加载 浴室厕所.png"></div>
              <div class="lg-field"><label>走廊后段（corridor_back）</label><input id="cfg-bg-corridor_back" type="text" placeholder="留空使用带楼梯的新背景"></div>
              <div class="lg-field"><label>二楼楼梯口（stairs_2f）</label><input id="cfg-bg-stairs_2f" type="text" placeholder="留空使用默认背景"></div>
              <div class="lg-field"><label>二楼走廊（corridor_2f）</label><input id="cfg-bg-corridor_2f" type="text" placeholder="留空使用默认背景"></div>
              <div class="lg-field"><label>智谱卧室（glm_room）</label><input id="cfg-bg-glm_room" type="text" placeholder="留空使用默认背景"></div>
              <div class="lg-field"><label>Kimi卧室（kimi_room）</label><input id="cfg-bg-kimi_room" type="text" placeholder="留空使用默认背景"></div>
              <div class="lg-field"><label>哈基米卧室（gemini_room）</label><input id="cfg-bg-gemini_room" type="text" placeholder="留空自动从素材源加载 哈基米卧室.png"></div>
              <div class="lg-field"><label>大肥鱼卧室（deepseek_room）</label><input id="cfg-bg-deepseek_room" type="text" placeholder="留空自动从素材源加载 肥鱼卧室.png"></div>
              <div class="lg-field"><label>防御龙卧室（gpt_room）</label><input id="cfg-bg-gpt_room" type="text" placeholder="留空自动从素材源加载 龙卧室.png"></div>
              <div class="lg-field"><label>克劳德卧室（claude_room）</label><input id="cfg-bg-claude_room" type="text" placeholder="留空自动从素材源加载 克劳德卧室.png"></div>

              <div class="lg-sec-title">3. 公寓小人外观</div>
              <div class="lg-grid-2">
                <div class="lg-field">
                  <label>出场角色模式</label>
                  <select id="cfg-rosterMode">
                    <option value="all_encounters_showcase">全部已入住 AI 娘 · 全刷点同屏预览（找空位用）</option>
                    <option value="ds_five_showcase">仅大肥鱼 8 套全身（摆位微调演示）</option>
                    <option value="gemini_showcase">仅哈基米 · 8 套立绘摆位预览</option>
                    <option value="gpt_showcase">仅防御龙 · 8 套立绘摆位预览</option>
                    <option value="claude_showcase">仅克劳德 · 8 套立绘摆位预览</option>
                    <option value="glm_showcase">仅智谱(GLM) · 10 套立绘摆位预览</option>
                    <option value="kimi_showcase">仅 Kimi · 12 套立绘摆位预览</option>
                    <option value="gemini_solo">仅哈基米 · 八选一随机刷新</option>
                    <option value="all_four">全部已入住 AI 娘（每轮上限 6 位 · 随机刷点）</option>
                  </select>
                </div>
                <div class="lg-field">
                  <label>小人样式</label>
                  <select id="cfg-chibiStyle">
                    <option value="auto">智能匹配（哈基米卧室用透明坐姿，其余立牌）</option>
                    <option value="card">全部立牌头像模式</option>
                    <option value="sprite">全部透明小人模式</option>
                  </select>
                </div>
              </div>
              <div class="lg-grid-2">
                <div class="lg-field"><label>大肥鱼小人图 URL</label><input id="cfg-chibi-deepseek" type="text" placeholder="留空使用默认差分"></div>
                <div class="lg-field"><label>哈基米小人图 URL</label><input id="cfg-chibi-gemini" type="text" placeholder="留空在卧室自动使用 哈基米坐姿.png"></div>
                <div class="lg-field"><label>防御龙小人图 URL</label><input id="cfg-chibi-gpt" type="text" placeholder="留空使用默认差分"></div>
                <div class="lg-field"><label>克劳德小人图 URL</label><input id="cfg-chibi-claude" type="text" placeholder="留空使用默认差分"></div>
              </div>
              </div>
            </div>
            <div class="lg-modal-ft">
              <span style="margin-right:auto;font-size:11px;color:rgba(216,180,254,0.72);">云端茶话会 v${SCRIPT_VERSION}</span>
              <button class="lg-btn" id="btn-reset-settings" type="button">恢复默认</button>
              <button class="lg-btn primary" id="btn-save-settings" type="button">保存设置</button>
            </div>
          </div>
        </div>

        <!-- 往期小剧场弹窗（最近5层 + 孤立留待休息降级续看） -->
        <div class="lg-modal-mask" id="modal-history">
          <div class="lg-modal">
            <div class="lg-modal-hd">
              <span>📜 往期小剧场（最多保留 5 层）</span>
              <button class="lg-mini-btn" id="btn-close-history" type="button">✕</button>
            </div>
            <div class="lg-modal-bd" id="history-floor-list"></div>
          </div>
        </div>

        <!-- 对话记录弹窗 -->
        <div class="lg-modal-mask" id="modal-log">
          <div class="lg-modal">
            <div class="lg-modal-hd">
              <span>本次演出对话记录</span>
              <button class="lg-mini-btn" id="btn-close-log" type="button">✕</button>
            </div>
            <div class="lg-modal-bd" id="log-list"></div>
          </div>
        </div>

        <!-- 实时可视化界面编辑器 -->
        <aside class="lg-ui-editor" id="lg-ui-editor" aria-label="界面样式实时编辑器">
          <div class="lg-uie-hd">
            <span>🎨 界面实时编辑器</span>
            <div class="lg-uie-hd-btns">
              <button class="lg-mini-btn" id="btn-uie-collapse" type="button" title="收起查看整屏效果">收起</button>
              <button class="lg-mini-btn" id="btn-uie-close" type="button" title="关闭编辑器">✕</button>
            </div>
          </div>
          <div class="lg-uie-bd">
            <div class="lg-sec-title">一键风格预设</div>
            <div class="lg-uie-presets" id="uie-presets">
              <button class="lg-uie-preset-btn" data-preset="translucent" type="button">暮云星纱（默认）</button>
              <button class="lg-uie-preset-btn" data-preset="classic_glass" type="button">经典半透明全按钮</button>
              <button class="lg-uie-preset-btn" data-preset="ultra_clear" type="button">极简超透</button>
              <button class="lg-uie-preset-btn" data-preset="warm_tea" type="button">暖茶柔和</button>
            </div>

            <div class="lg-sec-title">对话框与按钮栏</div>
            <div class="lg-uie-row">
              <span>按钮栏模式</span>
              <select id="uie-toolbarStyle">
                <option value="compact">精简折叠（自动 / 记入记忆 / 对话记录 / ⋯ / 退出）</option>
                <option value="classic">经典半透明展开（全部按钮一排显示）</option>
              </select>
            </div>
            <div class="lg-uie-row">
              <span>对话框透明度</span>
              <input id="uie-dialogOpacity" type="range" min="0" max="95" step="1">
              <span class="lg-uie-val" id="uiev-dialogOpacity">50%</span>
            </div>
            <div class="lg-uie-row">
              <span>毛玻璃模糊</span>
              <input id="uie-dialogBlur" type="range" min="0" max="20" step="1">
              <span class="lg-uie-val" id="uiev-dialogBlur">8px</span>
            </div>
            <div class="lg-uie-row">
              <span>边框透明度</span>
              <input id="uie-dialogBorderOpacity" type="range" min="0" max="80" step="1">
              <span class="lg-uie-val" id="uiev-dialogBorderOpacity">24%</span>
            </div>
            <div class="lg-uie-row">
              <span>对话框圆角</span>
              <input id="uie-dialogRadius" type="range" min="0" max="28" step="1">
              <span class="lg-uie-val" id="uiev-dialogRadius">16px</span>
            </div>
            <div class="lg-uie-row">
              <span>对话框宽度</span>
              <input id="uie-dialogWidthPct" type="range" min="55" max="100" step="1">
              <span class="lg-uie-val" id="uiev-dialogWidthPct">87%</span>
            </div>
            <div class="lg-uie-row">
              <span>距底边距</span>
              <input id="uie-dialogBottom" type="range" min="0" max="48" step="1">
              <span class="lg-uie-val" id="uiev-dialogBottom">21px</span>
            </div>
            <div class="lg-uie-row">
              <span>最小高度</span>
              <input id="uie-dialogMinHeight" type="range" min="48" max="320" step="2">
              <span class="lg-uie-val" id="uiev-dialogMinHeight">150px</span>
            </div>
            <div class="lg-uie-row">
              <span>正文字号</span>
              <input id="uie-textSize" type="range" min="12" max="22" step="0.5">
              <span class="lg-uie-val" id="uiev-textSize">21px</span>
            </div>
            <div class="lg-uie-row">
              <span>底色 / 字色</span>
              <input id="uie-dialogColor" type="color" title="对话框底色">
              <input id="uie-textColor" type="color" title="正文字色">
            </div>
            <div class="lg-uie-row">
              <span>名字栏大小</span>
              <input id="uie-nameSize" type="range" min="12" max="28" step="0.5">
              <span class="lg-uie-val" id="uiev-nameSize">18px</span>
            </div>
            <div class="lg-uie-row">
              <span>名字栏透明度</span>
              <input id="uie-nameOpacity" type="range" min="0" max="95" step="1">
              <span class="lg-uie-val" id="uiev-nameOpacity">62%</span>
            </div>
            <div class="lg-uie-row">
              <span>按钮透明度</span>
              <input id="uie-btnOpacity" type="range" min="0" max="95" step="1">
              <span class="lg-uie-val" id="uiev-btnOpacity">54%</span>
            </div>

            <div class="lg-sec-title">立绘、探索大图与横屏</div>
            <div class="lg-uie-row">
              <span>立绘缩放</span>
              <input id="uie-bustScale" type="range" min="65" max="130" step="1">
              <span class="lg-uie-val" id="uiev-bustScale">100%</span>
            </div>
            <div class="lg-uie-row">
              <span>立绘上下偏移</span>
              <input id="uie-bustOffsetY" type="range" min="-80" max="120" step="2">
              <span class="lg-uie-val" id="uiev-bustOffsetY">0px</span>
            </div>
            <div class="lg-uie-row">
              <span>探索大图缩放</span>
              <input id="uie-roomZoom" type="range" min="100" max="160" step="2">
              <span class="lg-uie-val" id="uiev-roomZoom">118%</span>
            </div>
            <div class="lg-uie-row">
              <span>顶底栏透明度</span>
              <input id="uie-chromeOpacity" type="range" min="15" max="92" step="1">
              <span class="lg-uie-val" id="uiev-chromeOpacity">56%</span>
            </div>
            <div class="lg-field" style="flex-direction:row;align-items:center;gap:7px;">
              <input id="uie-forceLandscape" type="checkbox" style="width:15px;height:15px;accent-color:#38bdf8;">
              <label for="uie-forceLandscape" style="margin:0;font-size:11.5px;cursor:pointer;">手机端强制横屏显示</label>
            </div>

            <div class="lg-sec-title">背景音乐（BGM · 对话不打断）</div>
            <div class="lg-field" style="flex-direction:row;align-items:center;gap:7px;">
              <input id="uie-bgmEnabled" type="checkbox" style="width:15px;height:15px;accent-color:#a78bfa;">
              <label for="uie-bgmEnabled" style="margin:0;font-size:11.5px;cursor:pointer;">开启场景 BGM（<span id="uie-bgmNow">客厅 / 走廊</span>）</label>
            </div>
            <div class="lg-uie-row">
              <span>BGM 音量</span>
              <input id="uie-bgmVolume" type="range" min="0" max="100" step="1">
              <span class="lg-uie-val" id="uiev-bgmVolume">42%</span>
            </div>

            <div class="lg-sec-title">自定义 CSS（实时生效）</div>
            <textarea class="lg-uie-css" id="uie-customCss" placeholder="可选：直接写 CSS 覆盖任意样式，例如：&#10;.lg-textbox { border-color: rgba(244,114,182,0.5); }"></textarea>
          </div>
          <div class="lg-uie-ft">
            <button class="lg-mini-btn" id="btn-uie-reset" type="button">重置</button>
            <button class="lg-mini-btn" id="btn-uie-export" type="button" title="复制当前界面配置 JSON">复制JSON</button>
            <button class="lg-mini-btn" id="btn-uie-import" type="button" title="粘贴导入界面配置 JSON">导入</button>
            <button class="lg-mini-btn on" id="btn-uie-save" type="button">保存</button>
          </div>
        </aside>

        <div class="lg-toast" id="lg-toast"></div>
        <div class="lg-fade" id="lg-fade"></div>
      </div>
    `;

    const $ = (id) => doc.getElementById(id);
    const elApp = $('lg-app');
    const elStage = $('lg-stage');
    const elStageCanvas = $('lg-stage-canvas');
    const elPanHint = $('lg-pan-hint');
    const elCustomCss = $('lg-custom-user-css');
    const elUiEditor = $('lg-ui-editor');
    const elBg = $('lg-bg');
    const elBgImg = $('lg-bg-img');
    const view = doc.defaultView || window;
    const compactView = view.matchMedia('(max-width: 640px), (orientation: landscape) and (max-height: 540px) and (max-width: 1000px)');

    // 探索大图平移动画与双指缩放状态
    const panState = {
      x: 0,
      y: 0,
      maxX: 0,
      maxY: 0,
      extraZoom: 1,
      canvasW: 0,
      canvasH: 0,
      suppressClickUntil: 0,
      hintShown: false,
      hintTimer: null,
    };

    function getStageViewportSize() {
      const vw = view.innerWidth || HOST_WIN.innerWidth || 1280;
      const vh = view.innerHeight || HOST_WIN.innerHeight || 720;
      if (elApp?.classList?.contains('lg-force-landscape')) {
        return { w: Math.max(vw, vh), h: Math.min(vw, vh), rotated: true };
      }
      return {
        w: elStage?.clientWidth || vw,
        h: elStage?.clientHeight || vh,
        rotated: false,
      };
    }

    function syncPreviewForceLandscape() {
      if (!IS_PREVIEW || !elApp) return;
      const vw = view.innerWidth || 1280;
      const vh = view.innerHeight || 720;
      const shouldRotate = config.forceLandscape !== false && vh > vw && Math.min(vw, vh) <= 900;
      elApp.classList.toggle('lg-force-landscape', shouldRotate);
      if (shouldRotate) {
        elApp.style.setProperty('--fl-w', `${vh}px`);
        elApp.style.setProperty('--fl-h', `${vw}px`);
      } else {
        elApp.style.removeProperty?.('--fl-w');
        elApp.style.removeProperty?.('--fl-h');
      }
    }

    function applyPanTransform() {
      if (!elStageCanvas) return;
      panState.x = Math.max(-panState.maxX, Math.min(panState.maxX, panState.x));
      panState.y = Math.max(-panState.maxY, Math.min(panState.maxY, panState.y));
      elStageCanvas.style.setProperty('--pan-x', `${panState.x.toFixed(1)}px`);
      elStageCanvas.style.setProperty('--pan-y', `${panState.y.toFixed(1)}px`);
    }

    const getVisualStageRoomId = () => (gal.open && gal.roomId && ROOM_DEFS[gal.roomId] ? gal.roomId : currentRoomId);

    function updateStageCanvasSize(resetPan = false) {
      syncPreviewForceLandscape();
      if (!elStageCanvas) return;
      const { w: stageW, h: stageH } = getStageViewportSize();
      const aspect = getVisualStageRoomId() === 'living_room' ? (7 / 3) : (16 / 9);
      const baseCoverW = Math.max(stageW, stageH * aspect);
      const baseCoverH = baseCoverW / aspect;
      const themeZoom = clampNum(config.uiTheme?.roomZoom, 100, 160, DEFAULT_UI_THEME.roomZoom) / 100;
      const effectiveZoom = gal.open ? 1 : Math.min(2.1, Math.max(1, themeZoom * panState.extraZoom));
      const canvasW = Math.round(baseCoverW * effectiveZoom);
      const canvasH = Math.round(baseCoverH * effectiveZoom);
      panState.canvasW = canvasW;
      panState.canvasH = canvasH;
      panState.maxX = Math.max(0, (canvasW - stageW) / 2);
      panState.maxY = Math.max(0, (canvasH - stageH) / 2);
      elStageCanvas.style.setProperty('--canvas-w', `${canvasW}px`);
      elStageCanvas.style.setProperty('--canvas-h', `${canvasH}px`);
      if (resetPan) {
        panState.x = 0;
        panState.y = 0;
      }
      applyPanTransform();

      if (!gal.open && !panState.hintShown && elPanHint && (panState.maxX > 24 || panState.maxY > 24)) {
        panState.hintShown = true;
        elPanHint.classList.add('show');
        clearTimeout(panState.hintTimer);
        panState.hintTimer = setTimeout(() => elPanHint.classList.remove('show'), 2600);
      }
    }

    function applyUiTheme(themeInput = null) {
      const t = sanitizeUiTheme(themeInput || config.uiTheme);
      config.uiTheme = t;
      if (elApp) {
        elApp.dataset.toolbar = t.toolbarStyle;
        const topAlpha = Math.max(0, t.dialogOpacity - 10) / 100;
        const botAlpha = t.dialogOpacity / 100;
        elApp.style.setProperty('--lg-dialog-bg-top', hexToRgba(t.dialogColor, topAlpha));
        elApp.style.setProperty('--lg-dialog-bg-bottom', hexToRgba(t.dialogColor, botAlpha));
        elApp.style.setProperty('--lg-dialog-blur', `${t.dialogBlur}px`);
        elApp.style.setProperty('--lg-dialog-radius', `${t.dialogRadius}px`);
        elApp.style.setProperty('--lg-dialog-border', `rgba(235, 224, 255, ${(t.dialogBorderOpacity / 100).toFixed(3)})`);
        elApp.style.setProperty('--lg-dialog-width', `${t.dialogWidthPct}%`);
        elApp.style.setProperty('--lg-dialog-bottom', `${t.dialogBottom}px`);
        elApp.style.setProperty('--lg-dialog-min-h', `${t.dialogMinHeight}px`);
        elApp.style.setProperty('--lg-text-size', `${t.textSize}px`);
        elApp.style.setProperty('--lg-text-color', t.textColor);
        elApp.style.setProperty('--lg-name-size', `${t.nameSize}px`);
        elApp.style.setProperty('--lg-name-bg', hexToRgba(t.dialogColor, t.nameOpacity / 100));
        elApp.style.setProperty('--lg-btn-bg', hexToRgba(t.dialogColor, t.btnOpacity / 100));
        elApp.style.setProperty('--lg-chrome-bg', hexToRgba(t.dialogColor, t.chromeOpacity / 100));
        elApp.style.setProperty('--lg-bust-scale', String((t.bustScale / 100).toFixed(3)));
        elApp.style.setProperty('--lg-bust-offset-y', `${t.bustOffsetY}px`);
      }
      if (elCustomCss) elCustomCss.textContent = t.customCss || '';
      updateStageCanvasSize(false);
    }

    // 仅在真正打开茶话会界面时才懒初始化 IndexedDB 键名索引（启动酒馆时不占任何资源）
    assetCache.warmKnownKeys();

    function applyCachedImg(imgEl, url, { priority = true } = {}) {
      if (!imgEl) return;
      if (!url) {
        imgEl.dataset.logicalSrc = '';
        imgEl.removeAttribute?.('src');
        return;
      }
      imgEl.dataset.logicalSrc = url;
      const syncHit = assetCache.peek(url, 'image');
      if (syncHit) {
        imgEl.src = syncHit;
        return;
      }
      if (!assetCache.shouldCache(url)) {
        imgEl.src = url;
        return;
      }
      assetCache.resolveImage(url, { priority }).then((resolved) => {
        if (imgEl.dataset.logicalSrc === url && resolved) {
          imgEl.src = resolved;
        }
      }).catch(() => {
        if (imgEl.dataset.logicalSrc === url) imgEl.src = url;
      });
    }

    let bgKey = '';
    let bgPaintSeq = 0;
    function paintRoomBackground(room) {
      const { w, h } = getStageViewportSize();
      const useMobile = Boolean(compactView.matches || w <= 1024 || h <= 540);
      const urls = roomBgCandidates(room.id, useMobile);
      const key = JSON.stringify([room.id, ...urls]);
      if (key === bgKey) return;
      bgKey = key;
      const seq = ++bgPaintSeq;
      elBg.style.backgroundImage = room.fallbackGradient;
      elBgImg.hidden = true;
      let cursor = 0;
      const setImgSrc = (targetSrc) => {
        if (elBgImg.src === targetSrc && elBgImg.complete && elBgImg.naturalWidth > 0) {
          elBgImg.hidden = false;
          return;
        }
        elBgImg.src = targetSrc;
      };
      const next = () => {
        if (seq !== bgPaintSeq) return;
        const url = urls[cursor++];
        if (!url) {
          elBgImg.removeAttribute('src');
          return;
        }
        const syncHit = assetCache.peek(url, 'image');
        if (syncHit) {
          setImgSrc(syncHit);
          return;
        }
        if (assetCache.shouldCache(url)) {
          assetCache.resolveImage(url, { priority: true, failOnHttpError: true }).then((resolved) => {
            if (seq !== bgPaintSeq) return;
            if (resolved) setImgSrc(resolved);
            else next();
          }).catch(() => {
            if (seq === bgPaintSeq) setImgSrc(url);
          });
          return;
        }
        setImgSrc(url);
      };
      elBgImg.onload = () => { if (seq === bgPaintSeq) elBgImg.hidden = false; };
      elBgImg.onerror = next;
      next();
    }
    const elFade = $('lg-fade');
    const elHotspots = $('lg-hotspots');
    const elMinimap = $('lg-minimap');
    const elRoomName = $('lg-room-name');
    const elRoomSub = $('lg-room-sub');
    const elRoundBadge = $('lg-round-badge');
    const btnFloorHistory = $('btn-floor-history');
    const elToast = $('lg-toast');
    const btnCalibrate = $('btn-calibrate');
    const elCalBar = $('lg-cal-bar');
    const elCalTarget = $('cal-target');
    const elCalRoomWrap = $('cal-room-wrap');
    const elCalRoom = $('cal-room');
    const elCalScaleWrap = $('cal-scale-wrap');
    const elCalScale = $('cal-scale');
    const elCalCoords = $('cal-coords');

    // Galgame 元素
    const elGal = $('lg-gal');
    const elLight = $('lg-light');
    const elStars = $('lg-stars');
    const elBlush = $('lg-blush');
    const elMetaFx = $('lg-meta-fx');
    const elDialogWrap = $('lg-dialog-wrap');
    const elCgLayer = $('lg-cg-layer');
    const elCgImg = $('lg-cg-img');
    const elCgBadge = $('lg-cg-badge');
    const elSprites = $('lg-sprites');
    const elSlotLeft = $('slot-left');
    const elSlotCenter = $('slot-center');
    const elSlotRight = $('slot-right');
    const elChoices = $('lg-choices');
    const elNameplate = $('lg-nameplate');
    const elSpeaker = $('lg-speaker');
    const elMood = $('lg-mood');
    const elSourceTag = $('lg-source-tag');
    const elTensionPill = $('lg-tension-pill');
    const elTextbox = $('lg-textbox');
    const elText = $('lg-text');
    const elNextInd = $('lg-next-ind');
    const elLoading = $('lg-loading');
    const elLoadingMsg = $('lg-loading-msg');
    const btnDeferRest = $('btn-defer-rest');
    const elMoreWrap = $('lg-more-wrap');
    const btnGalMore = $('btn-gal-more');
    const elGalMenu = $('lg-gal-menu');
    const btnAuto = $('btn-auto');
    const btnBgmToggle = $('btn-bgm-toggle');

    // 场景 BGM 控制器（支持热更新曲目 bgmTracks[]、区分目标音轨与实际加载状态、冷启动直查 IDB、切换就绪后淡出与结构化诊断）
    const bgm = (() => {
      const AudioCtor = typeof view.Audio === 'function'
        ? view.Audio
        : (typeof HOST_WIN.Audio === 'function' ? HOST_WIN.Audio : null);
      const makeDeck = () => {
        if (!AudioCtor) return null;
        try {
          const a = new AudioCtor();
          a.loop = true;
          a.preload = 'auto';
          a.volume = 0;
          return a;
        } catch {
          return null;
        }
      };
      const decks = [makeDeck(), makeDeck()];
      const deckLoadedUrl = ['', ''];
      let activeIdx = 0;
      let desiredTrackId = '';
      let desiredUrl = '';
      let activeTrackId = '';
      let activeUrl = '';
      let currentCached = false;
      let isHidden = false;
      let pendingUnlock = false;
      let fadeTimer = null;
      let switchSeq = 0;
      let lastErrorCode = '';
      let lastErrorMessage = '';

      const targetVol = () => {
        if (config.bgmEnabled === false) return 0;
        return Math.max(0, Math.min(1, clampNum(config.bgmVolume, 0, 100, 42) / 100));
      };

      const stopFade = () => {
        if (fadeTimer) {
          clearInterval(fadeTimer);
          fadeTimer = null;
        }
      };

      const safeSetVol = (deck, v) => {
        if (!deck) return;
        try { deck.volume = Math.max(0, Math.min(1, Number(v) || 0)); } catch {}
      };

      const clearDeckListeners = (deck) => {
        if (!deck) return;
        deck.oncanplay = null;
        deck.onerror = null;
      };

      const safePause = (deck) => {
        if (!deck || typeof deck.pause !== 'function') return;
        try { deck.pause(); } catch {}
      };

      const updateUi = () => {
        const enabled = config.bgmEnabled !== false;
        const vol = clampNum(config.bgmVolume, 0, 100, 42);
        const effId = desiredTrackId || getBgmSlotForRoom(currentRoomId);
        const trackMeta = getBgmTrackMeta(effId);
        const slotMeta = BGM_SLOT_META[String(effId || '').toLowerCase()];
        const titleTxt = trackMeta?.title || slotMeta?.trackName || effId;
        const zoneLabel = slotMeta?.label || (activeRegistry?.rooms?.[currentRoomId]?.name || '');
        if (btnBgmToggle) {
          btnBgmToggle.innerHTML = enabled
            ? `<span class="lg-bgm-dot" aria-hidden="true"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><span>BGM</span>`
            : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg><span>静音</span>`;
          btnBgmToggle.classList.toggle('primary', enabled && !isHidden);
          btnBgmToggle.title = enabled
            ? `正在播放：${titleTxt}${zoneLabel ? `（${zoneLabel}）` : ''} · 点击静音`
            : '背景音乐已静音 · 点击开启';
        }
        if ($('uie-bgmEnabled')) $('uie-bgmEnabled').checked = enabled;
        if ($('uie-bgmVolume')) $('uie-bgmVolume').value = String(vol);
        if ($('uiev-bgmVolume')) $('uiev-bgmVolume').textContent = `${vol}%`;
        if ($('uie-bgmNow')) $('uie-bgmNow').textContent = titleTxt ? `${zoneLabel ? `${zoneLabel} · ` : ''}${titleTxt}` : '未加载';
      };

      const fadeBoth = (inDeck, outDeck, durationMs = 880, pauseOut = true, onDone = null) => {
        stopFade();
        const goal = targetVol();
        const steps = Math.max(1, Math.round(durationMs / 40));
        const inStart = inDeck ? (Number(inDeck.volume) || 0) : 0;
        const outStart = outDeck ? (Number(outDeck.volume) || 0) : 0;
        let step = 0;
        fadeTimer = setInterval(() => {
          step += 1;
          const k = Math.min(1, step / steps);
          if (inDeck) safeSetVol(inDeck, inStart + (goal - inStart) * k);
          if (outDeck) safeSetVol(outDeck, outStart * (1 - k));
          if (k >= 1) {
            stopFade();
            if (outDeck && pauseOut) safePause(outDeck);
            onDone?.();
          }
        }, 40);
      };

      const classifyPlayError = (err) => {
        const name = String(err?.name || '');
        const msg = String(err?.message || err || '');
        if (name === 'NotAllowedError' || /notallowed|user gesture|autoplay|interact/i.test(msg)) {
          return { code: 'autoplay_blocked', msg: msg || '浏览器限制自动播放，点击页面后继续' };
        }
        if (/404|not found|HTTP 404/i.test(msg)) {
          return { code: 'http_404', msg };
        }
        if (name === 'NotSupportedError' || /decode|format|supported source/i.test(msg)) {
          return { code: 'decode_error', msg };
        }
        return { code: 'load_error', msg: msg || '音频播放失败' };
      };

      const syncSlot = (slotOrTrackId, { forceRestart = false } = {}) => {
        const reqKey = String(slotOrTrackId || '').trim();
        const resolvedId = (reqKey && (activeRegistry?.bgmTracks?.[reqKey] || BGM_SLOT_META[reqKey.toLowerCase()]))
          ? reqKey
          : 'lounge';
        const url = resolveBgmUrl(resolvedId);
        desiredTrackId = resolvedId;
        desiredUrl = url;
        updateUi();

        if (isHidden || config.bgmEnabled === false || !url) {
          switchSeq += 1;
          stopFade();
          for (let i = 0; i < decks.length; i++) {
            const d = decks[i];
            if (!d) continue;
            clearDeckListeners(d);
            safeSetVol(d, 0);
            safePause(d);
          }
          return;
        }

        const curDeck = decks[activeIdx];
        if (!curDeck) return;

        // 只有当前音轨确实加载的是同一 track 且同一 URL 时才保持连续播放；静音切换房间后必重装目标 URL
        const curLoadedSameUrl = deckLoadedUrl[activeIdx] === url && Boolean(curDeck.src);
        if (!forceRestart && activeTrackId === resolvedId && activeUrl === url && curLoadedSameUrl) {
          if (curDeck.paused) {
            safeSetVol(curDeck, targetVol());
            try {
              const p = curDeck.play();
              if (p && typeof p.then === 'function') {
                p.then(() => { pendingUnlock = false; lastErrorCode = ''; lastErrorMessage = ''; })
                  .catch((err) => {
                    const c = classifyPlayError(err);
                    lastErrorCode = c.code;
                    lastErrorMessage = c.msg;
                    if (c.code === 'autoplay_blocked') pendingUnlock = true;
                  });
              }
            } catch {}
          } else if (!fadeTimer) {
            safeSetVol(curDeck, targetVol());
          }
          return;
        }

        const seq = ++switchSeq;
        stopFade();

        const startDeck = (playSrc, isCachedBlob) => {
          if (seq !== switchSeq || isHidden || config.bgmEnabled === false || desiredUrl !== url) return;
          const nextIdx = 1 - activeIdx;
          const nextDeck = decks[nextIdx] || curDeck;
          const outDeck = nextDeck === curDeck ? null : curDeck;
          clearDeckListeners(nextDeck);
          clearDeckListeners(outDeck);

          activeIdx = nextIdx;
          activeTrackId = resolvedId;
          activeUrl = url;
          deckLoadedUrl[nextIdx] = url;
          currentCached = Boolean(isCachedBlob);
          lastErrorCode = '';
          lastErrorMessage = '';

          let fadeStarted = false;
          const beginCrossfade = () => {
            if (fadeStarted || seq !== switchSeq || isHidden || config.bgmEnabled === false) return;
            fadeStarted = true;
            fadeBoth(nextDeck, outDeck, outDeck && !outDeck.paused ? 880 : 480, true);
          };

          nextDeck.preload = 'auto';
          nextDeck.src = playSrc;
          try { nextDeck.currentTime = 0; } catch {}
          safeSetVol(nextDeck, outDeck && !outDeck.paused ? 0 : targetVol() * 0.25);

          nextDeck.oncanplay = () => {
            if (seq === switchSeq && !isHidden && config.bgmEnabled !== false) {
              beginCrossfade();
            }
          };
          nextDeck.onerror = () => {
            if (seq !== switchSeq) return;
            const mediaErr = nextDeck.error;
            const codeNum = mediaErr?.code || 0;
            lastErrorCode = codeNum === 3 ? 'decode_error' : codeNum === 4 ? 'load_error' : 'load_error';
            lastErrorMessage = mediaErr?.message || `MediaError(${codeNum}) 加载失败`;
            if (outDeck && !outDeck.paused) {
              safeSetVol(outDeck, targetVol());
            }
          };

          if (typeof nextDeck.play === 'function') {
            try {
              const p = nextDeck.play();
              if (p && typeof p.then === 'function') {
                p.then(() => {
                  if (seq !== switchSeq) return;
                  pendingUnlock = false;
                  lastErrorCode = '';
                  lastErrorMessage = '';
                  beginCrossfade();
                }).catch((err) => {
                  if (seq !== switchSeq) return;
                  const c = classifyPlayError(err);
                  if (c.code === 'autoplay_blocked') {
                    pendingUnlock = true;
                    lastErrorCode = c.code;
                    lastErrorMessage = c.msg;
                    if (outDeck && !outDeck.paused) safePause(outDeck);
                  } else if (err?.name !== 'AbortError') {
                    lastErrorCode = c.code;
                    lastErrorMessage = c.msg;
                    // 非自动播放限制的加载/解码失败：不中断尚未失败的旧音轨，若没有旧音轨则静默停顿
                    if (outDeck && !outDeck.paused) {
                      safeSetVol(outDeck, targetVol());
                    }
                  }
                });
              } else {
                pendingUnlock = false;
                beginCrossfade();
              }
            } catch (err) {
              const c = classifyPlayError(err);
              lastErrorCode = c.code;
              lastErrorMessage = c.msg;
              if (c.code === 'autoplay_blocked') pendingUnlock = true;
            }
          }
        };

        const syncAudioBlob = assetCache.peek(url, 'audio');
        if (syncAudioBlob) {
          startDeck(syncAudioBlob, true);
          return;
        }
        if (assetCache.shouldCache(url)) {
          assetCache.getCachedAudio(url).then((blobUrl) => {
            if (seq !== switchSeq || isHidden || config.bgmEnabled === false || desiredUrl !== url) return;
            startDeck(blobUrl || url, Boolean(blobUrl));
          }).catch(() => {
            if (seq === switchSeq && !isHidden && config.bgmEnabled !== false && desiredUrl === url) {
              startDeck(url, false);
            }
          });
          return;
        }
        startDeck(url, false);
      };

      const syncRoom = (roomId, opts = {}) => syncSlot(getBgmSlotForRoom(roomId), opts);

      const applyVolume = () => {
        stopFade();
        const cur = decks[activeIdx];
        const oth = decks[1 - activeIdx];
        if (oth && !oth.paused) {
          safeSetVol(oth, 0);
          safePause(oth);
        }
        if (cur && !cur.paused && config.bgmEnabled !== false && !isHidden) {
          safeSetVol(cur, targetVol());
        }
        updateUi();
      };

      const unlock = () => {
        if (!pendingUnlock || isHidden || config.bgmEnabled === false) return;
        const effId = desiredTrackId || getBgmSlotForRoom(currentRoomId);
        if (effId && (activeTrackId !== effId || activeUrl !== desiredUrl)) {
          syncSlot(effId, { forceRestart: true });
          return;
        }
        const cur = decks[activeIdx];
        if (cur && cur.src) {
          safeSetVol(cur, targetVol());
          try {
            const p = cur.play();
            if (p && typeof p.then === 'function') {
              p.then(() => { pendingUnlock = false; lastErrorCode = ''; lastErrorMessage = ''; }).catch(() => {});
            } else {
              pendingUnlock = false;
            }
          } catch {}
        }
      };

      const pauseForHide = () => {
        isHidden = true;
        switchSeq += 1;
        stopFade();
        updateUi();
        const cur = decks[activeIdx];
        const oth = decks[1 - activeIdx];
        if (oth) { clearDeckListeners(oth); safeSetVol(oth, 0); safePause(oth); }
        if (cur && !cur.paused) {
          fadeBoth(null, cur, 320, true);
        }
      };

      const resumeOnOpen = () => {
        isHidden = false;
        stopFade();
        if (gal.open && gal.isMetaEgg) syncSlot('meta_egg');
        else if (gal.open && gal.activeBgmTrackId) syncSlot(gal.activeBgmTrackId);
        else if (gal.open && gal.roomId && ROOM_DEFS[gal.roomId]) syncRoom(gal.roomId);
        else syncRoom(currentRoomId);
      };

      const destroy = () => {
        switchSeq += 1;
        stopFade();
        for (const d of decks) {
          if (!d) continue;
          clearDeckListeners(d);
          safePause(d);
          try { d.removeAttribute?.('src'); d.src = ''; } catch {}
        }
      };

      const onGestureUnlock = () => unlock();
      doc.addEventListener('pointerdown', onGestureUnlock, true);
      doc.addEventListener('click', onGestureUnlock, true);
      doc.addEventListener('keydown', onGestureUnlock, true);

      return {
        syncSlot,
        syncRoom,
        applyVolume,
        unlock,
        pauseForHide,
        resumeOnOpen,
        updateUi,
        destroy,
        getState: () => {
          const cur = decks[activeIdx];
          return {
            enabled: config.bgmEnabled !== false,
            volume: clampNum(config.bgmVolume, 0, 100, 42),
            slot: desiredTrackId,
            trackId: desiredTrackId,
            desiredTrackId,
            desiredUrl,
            targetTrackId: desiredTrackId,
            targetUrl: desiredUrl,
            activeTrackId,
            activeUrl,
            url: desiredUrl,
            loadedSrc: cur?.currentSrc || cur?.src || '',
            currentTime: Number((cur?.currentTime || 0).toFixed(3)),
            readyState: Number(cur?.readyState || 0),
            networkState: Number(cur?.networkState || 0),
            cached: currentCached,
            hidden: isHidden,
            paused: cur ? Boolean(cur.paused) : true,
            pendingUnlock,
            errorCode: lastErrorCode,
            errorMessage: lastErrorMessage,
          };
        },
      };
    })();

    // 初始化深夜星尘粒子
    (() => {
      const frags = [];
      for (let i = 0; i < 18; i++) {
        const size = 2 + (i % 3);
        const left = (i * 19 + 7) % 94;
        const top = (i * 29 + 11) % 72;
        const dur = (5.5 + (i % 5) * 1.1).toFixed(1);
        const delay = ((i % 7) * -0.9).toFixed(1);
        frags.push(`<span class="lg-star" style="width:${size}px;height:${size}px;left:${left}%;top:${top}%;--dur:${dur}s;--delay:${delay}s;"></span>`);
      }
      elStars.innerHTML = frags.join('');
    })();

    let currentRoomId = (IS_DEV && config?.authorPreview?.roomId && ROOM_DEFS[config.authorPreview.roomId]) ? config.authorPreview.roomId : 'living_room';
    let minimapCollapsed = false;
    let selectedMinimapFloorId = '';
    let authorPreviewApplied = false;
    let toastTimer = null;
    let blushTimer = null;
    let metaFxTimer = null;
    let calibrating = false;
    let selectedCalKey = '';
    const calHandles = new Map(); // poseKey -> { btn, actor } 或 { btn, exit, roomId, exitKey }

    // Galgame 运行态
    const gal = {
      sessionId: 0,
      open: false,
      loading: false,
      historyReadOnly: false,
      charId: '',
      actorKey: '',
      encounterId: '',
      costume: '常服',
      costumeId: 'normal',
      roomId: '',
      roommateCostumes: {},
      roommateEncounters: {},
      source: 'preset',
      deferredKey: '',
      steps: [],
      branches: {},
      index: -1,
      history: [],
      typingTimer: null,
      typingFull: '',
      typingDone: true,
      autoPlay: false,
      autoTimer: null,
      cgActive: false,
      cgKey: '',
      revision: '',
      sceneBgmTrackId: '',
      activeBgmTrackId: '',
      frozenCgs: {},
      frozenPortraits: {},
      activeSlots: { left: null, center: null, right: null },
      isMetaEgg: false,
      memorySaved: false,
      savedHostTitle: null,
      lastPlayback: null,
    };
    isDialoguePlayingFn = () => Boolean(gal.open);

    function setGalMenuOpen(open) {
      if (!elGalMenu || !btnGalMore) return;
      const next = Boolean(open);
      elGalMenu.hidden = !next;
      btnGalMore.setAttribute('aria-expanded', next ? 'true' : 'false');
    }

    function showToast(msg) {
      elToast.textContent = msg;
      elToast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => elToast.classList.remove('show'), 2600);
    }

    function getMetaEggPose() {
      const mp = config.metaEggPose;
      return {
        roomId: 'living_room',
        x: Number.isFinite(mp?.x) ? mp.x : META_EGG_POSE.x,
        y: Number.isFinite(mp?.y) ? mp.y : META_EGG_POSE.y,
        scale: Number.isFinite(mp?.scale) ? mp.scale : META_EGG_POSE.scale,
      };
    }

    function getPoseByKey(poseKey) {
      if (poseKey === 'gemini_bed') {
        const bp = config.bedPose || { x: 45.5, y: 48.3, scale: 0.74 };
        return { roomId: 'gemini_room', x: bp.x, y: bp.y, scale: bp.scale };
      }
      if (poseKey === 'meta_egg') {
        return getMetaEggPose();
      }
      if (String(poseKey || '').startsWith('drop:')) {
        return getItemDropPose(poseKey.slice(5));
      }
      return getEncounterPose(poseKey);
    }

    function setPoseByKey(poseKey, patch) {
      if (poseKey === 'gemini_bed') {
        config.bedPose = { ...(config.bedPose || { x: 45.5, y: 48.3, scale: 0.74 }), ...patch };
      } else if (poseKey === 'meta_egg') {
        config.metaEggPose = { ...getMetaEggPose(), ...patch, roomId: 'living_room' };
      } else if (String(poseKey || '').startsWith('drop:')) {
        const did = poseKey.slice(5);
        const cur = getItemDropPose(did);
        if (!config.dropPoses || typeof config.dropPoses !== 'object') config.dropPoses = {};
        config.dropPoses[did] = { ...cur, ...patch };
      } else if (ENCOUNTER_MAP[poseKey]) {
        const cur = getEncounterPose(poseKey);
        config.spritePoses[poseKey] = { ...cur, ...patch };
      }
    }

    function refreshCalRoomOptions(selectedRoomId) {
      elCalRoom.innerHTML = getUnlockedRoomIds()
        .map((rid) => `<option value="${escapeBubbleHtml(rid)}"${rid === selectedRoomId ? ' selected' : ''}>${escapeBubbleHtml(ROOM_DEFS[rid].name)}</option>`)
        .join('');
    }

    function getExitCalibrationKey(roomId, exit) {
      const rev = ROOM_DEFS[roomId]?.layoutRevision || 1;
      const eid = exit?.exitId || exit?.to || '';
      return `${roomId}@v${rev}:${eid}`;
    }

    function getExitPose(roomId, exit) {
      const newKey = getExitCalibrationKey(roomId, exit);
      const saved = config.exitPoses[newKey];
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return saved;
      const rev = ROOM_DEFS[roomId]?.layoutRevision || 1;
      if (rev === 1 && exit?.to) {
        const sameTargetCount = (ROOM_DEFS[roomId]?.exits || []).filter((e) => e.to === exit.to).length;
        if (sameTargetCount <= 1) {
          const legacy = config.exitPoses[`${roomId}:${exit.to}`];
          if (Number.isFinite(legacy?.x) && Number.isFinite(legacy?.y)) return legacy;
        }
      }
      if (exit?.basis === 'bg') return { x: exit.x, y: exit.y };
      return null;
    }

    function applyExitPose({ btn, exit, roomId }) {
      const pose = getExitPose(roomId, exit);
      btn.classList.toggle('exit-positioned', Boolean(pose));
      btn.style.left = pose ? '' : `${exit.x}%`;
      btn.style.top = pose ? '' : `${exit.y}%`;
      if (pose) {
        btn.style.setProperty('--exit-x', String(pose.x / 100));
        btn.style.setProperty('--exit-y', String(pose.y / 100));
        btn.style.setProperty('--exit-aspect', String(roomId === 'living_room' ? 7 / 3 : 16 / 9));
      }
    }

    function bindExitCalibration(handle) {
      const { btn, roomId, exitKey } = handle;
      const key = `exit:${exitKey}`;
      calHandles.set(key, handle);
      let drag = null;
      btn.addEventListener('pointerdown', (ev) => {
        if (!calibrating || ev.button !== 0 || drag) return;
        ev.preventDefault();
        selectedCalKey = key;
        btn.focus({ preventScroll: true });
        updateCalDisplay();
        const stage = (elStageCanvas || elStage).getBoundingClientRect();
        const box = btn.getBoundingClientRect();
        drag = { id: ev.pointerId, stage, x: ev.clientX, y: ev.clientY, centerX: box.left + box.width / 2, centerY: box.top + box.height / 2, halfW: box.width / 2, halfH: box.height / 2 };
        btn.setPointerCapture(ev.pointerId);
      });
      btn.addEventListener('pointermove', (ev) => {
        if (!calibrating || drag?.id !== ev.pointerId) return;
        const { stage, halfW, halfH } = drag;
        const dx = ev.clientX - drag.x;
        const dy = ev.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 2) return;
        drag.moved = true;
        const aspect = roomId === 'living_room' ? 7 / 3 : 16 / 9;
        const width = Math.max(stage.width, stage.height * aspect);
        const height = Math.max(stage.height, stage.width / aspect);
        const portrait = stage.height > stage.width;
        const clamp = (value, min, max) => min > max ? (min + max) / 2 : Math.max(min, Math.min(max, value));
        const x = clamp(drag.centerX + dx - stage.left, Math.max(halfW + 4, portrait ? stage.width * .2 : 0), Math.min(stage.width - halfW - 4, portrait ? stage.width * .8 : stage.width));
        const y = clamp(drag.centerY + dy - stage.top, Math.max(halfH + 4, portrait ? stage.height * .12 : 0), Math.min(stage.height - halfH - 4, portrait ? stage.height * .85 : stage.height));
        config.exitPoses[exitKey] = {
          x: Number((50 + (x - stage.width / 2) / width * 100).toFixed(2)),
          y: Number((50 + (y - stage.height / 2) / height * 100).toFixed(2)),
        };
        updateCalDisplay();
      });
      const finish = (ev) => { if (drag?.id === ev.pointerId) drag = null; };
      btn.addEventListener('pointerup', finish);
      btn.addEventListener('pointercancel', finish);
      btn.addEventListener('lostpointercapture', finish);
    }

    function updateCalDisplay() {
      if (!selectedCalKey || !calHandles.has(selectedCalKey)) {
        selectedCalKey = [...calHandles].find(([, handle]) => handle.actor)?.[0] || calHandles.keys().next().value || '';
      }
      for (const [k, h] of calHandles.entries()) {
        h.btn.classList.toggle('calibrating', calibrating);
        h.btn.classList.toggle('cal-selected', calibrating && k === selectedCalKey);
      }
      if (!selectedCalKey || !calHandles.has(selectedCalKey)) return;
      const handle = calHandles.get(selectedCalKey);
      const copy = $('btn-cal-copy');
      copy.textContent = handle.exit ? '📋 复制全部按钮坐标' : '📋 复制全部坐标';
      elCalScaleWrap.style.display = handle.exit ? 'none' : 'inline-flex';
      if (handle.exit) {
        const { exit, roomId } = handle;
        const pose = getExitPose(roomId, exit) || exit;
        elCalTarget.textContent = `按钮：${exit.label}`;
        elCalCoords.textContent = `X:${pose.x.toFixed(1)}% Y:${pose.y.toFixed(1)}%`;
        elCalRoomWrap.style.display = 'none';
        applyExitPose(handle);
        return;
      }
      const pose = getPoseByKey(selectedCalKey);
      elCalTarget.textContent = `当前：${handle.actor.spotLabel}`;
      elCalScale.value = String(pose.scale);
      elCalCoords.textContent = `X:${Number(pose.x).toFixed(1)}% Y:${Number(pose.y).toFixed(1)}% ${Math.round(pose.scale * 100)}%`;
      const hideRoomSelect = selectedCalKey === 'gemini_bed' || selectedCalKey === 'meta_egg';
      elCalRoomWrap.style.display = hideRoomSelect ? 'none' : 'inline-flex';
      if (!hideRoomSelect) refreshCalRoomOptions(pose.roomId);
      applyActorPose(handle.btn, handle.actor, pose);
    }

    function applyActorPose(btn, actor, pose = actor) {
      if (actor.anchor) {
        btn.style.setProperty('--gm-x', String(pose.x / 100));
        btn.style.setProperty('--gm-y', String(pose.y / 100));
        btn.style.setProperty('--gm-aspect', pose.roomId === 'living_room' ? String(7 / 3) : String(16 / 9));
        btn.style.setProperty('--gm-anchor-x', `${actor.anchor[0]}%`);
        btn.style.setProperty('--gm-anchor-y', `${actor.anchor[1]}%`);
      } else {
        btn.style.left = `${pose.x}%`;
        btn.style.top = `${pose.y}%`;
      }
      if (actor.anchor || actor.isTransparentFull) btn.style.setProperty('--sit-scale', String(pose.scale || 1));
      if (Number.isFinite(pose.x) && pose.x <= 26) btn.dataset.edge = 'left';
      else if (Number.isFinite(pose.x) && pose.x >= 74) btn.dataset.edge = 'right';
      else delete btn.dataset.edge;
    }

    function setCalibrating(on) {
      calibrating = IS_DEV && on && calHandles.size > 0;
      elCalBar.classList.toggle('open', calibrating);
      btnCalibrate.classList.toggle('primary', calibrating);
      for (const h of calHandles.values()) {
        h.btn.classList.toggle('calibrating', calibrating);
        if (!calibrating) h.btn.classList.remove('cal-selected');
      }
      if (calibrating) updateCalDisplay();
    }

    // 计算从某出口往里走（BFS）能遇到的未触发角色数，用来给方向箭头标提醒
    function countUntriggeredToward(fromRoomId, nextRoomId, actors, triggeredSet) {
      const visited = new Set([fromRoomId]);
      const queue = [nextRoomId];
      let count = 0;
      while (queue.length) {
        const rid = queue.shift();
        if (visited.has(rid) || !isRoomUnlocked(rid)) continue;
        visited.add(rid);
        for (const a of actors) {
          if (a.roomId === rid && !triggeredSet.has(a.actorKey)) count++;
        }
        for (const ex of ROOM_DEFS[rid]?.exits || []) {
          if (!visited.has(ex.to) && isRoomUnlocked(ex.to)) queue.push(ex.to);
        }
      }
      return count;
    }

    function renderRoom(roomId, withTransition = false, keepCalibrating = false) {
      const room = ROOM_DEFS[roomId] || ROOM_DEFS.living_room;
      const applyRender = () => {
        currentRoomId = room.id;
        elStage.dataset.room = room.id;
        bgm.syncRoom(room.id);
        panState.extraZoom = 1;
        updateStageCanvasSize(true);
        paintRoomBackground(room);
        elBg.classList.remove('zooming');
        void elBg.offsetWidth;
        if (withTransition) {
          elBg.classList.add('zooming');
          setTimeout(() => elBg.classList.remove('zooming'), 50);
        }

        elRoomName.textContent = room.name;
        elRoomSub.textContent = room.subtitle;

        const roundInfo = getRoundInfo();
        const { placements, triggered } = roundInfo;
        const actors = getActiveActors(placements);
        const remaining = actors.filter((a) => !triggered.has(a.actorKey)).length;
        elRoundBadge.textContent = remaining > 0 ? `待互动 ${remaining}/${actors.length}` : '本轮已互动 ✓';

        const activeInfo = getEffectiveActiveCharInfo();
        const activeRosterPill = $('btn-active-roster-pill');
        if (activeRosterPill) {
          const isFiltered = !activeInfo.isShowcase && activeInfo.hiddenIds.length > 0;
          activeRosterPill.textContent = isFiltered ? `活跃 ${activeInfo.activeIds.length}/${activeInfo.allIds.length}` : '活跃';
          activeRosterPill.classList.toggle('is-filtered', isFiltered);
          const activeNames = activeInfo.activeIds.map((id) => CHARACTERS[id]?.name || id).join('、');
          const hiddenNames = activeInfo.hiddenIds.map((id) => CHARACTERS[id]?.name || id).join('、');
          activeRosterPill.title = isFiltered
            ? `当前活跃：${activeNames}；已隐藏：${hiddenNames}（点击切换）`
            : `当前活跃：全员（${activeInfo.allIds.length} 位，点击筛选）`;
        }

        const st = ensureChatTheaterState();
        const hasCache = Object.keys(st.scenes || {}).some((cid) => activeInfo.activeSet.has(cid));
        const deferredCount = Object.values(st.deferredRest || {}).filter((item) => item && activeInfo.activeSet.has(item.charId)).length;
        const floorStatus = !IS_PREVIEW ? getRefreshFloorStatus(st) : null;
        const legacyRefMsg = !IS_PREVIEW && hasCache && !(Number.isInteger(st.sceneSourceFloorNumber) && st.sceneSourceFloorNumber > 0) && st.lastRefreshMsgId >= 0
          ? readAiMessage(st.lastRefreshMsgId)
          : null;
        const legacyRefParsed = legacyRefMsg ? parseTailTheaterBlock(legacyRefMsg.text) : null;
        const legacyRefMissingTail = Boolean(legacyRefParsed && !legacyRefParsed.scenes.length && !legacyRefParsed.metaScene);
        const sourceFloorNum = Number.isInteger(st.sceneSourceFloorNumber) && st.sceneSourceFloorNumber > 0
          ? st.sceneSourceFloorNumber
          : (!legacyRefMissingTail && Number.isInteger(st.lastRefreshMsgId) && st.lastRefreshMsgId >= 0 ? st.lastRefreshMsgId + 1 : 0);
        const carryFloorNum = Number.isInteger(st.sceneCarryFloorNumber) && st.sceneCarryFloorNumber > 0
          ? st.sceneCarryFloorNumber
          : (legacyRefMissingTail && Number.isInteger(st.lastRefreshMsgId) && st.lastRefreshMsgId >= 0 ? st.lastRefreshMsgId + 1 : 0);
        const isBrokenCarry = !IS_PREVIEW && hasCache && carryFloorNum > 0 && carryFloorNum !== sourceFloorNum;
        const refreshNote = floorStatus && floorStatus.interval > 1
          ? (floorStatus.floorsUntilNext > 0
            ? (floorStatus.floorsUntilNext <= 1 ? `每${floorStatus.interval}楼刷新 · 下楼即刷` : `每${floorStatus.interval}楼刷新 · 剩${floorStatus.floorsUntilNext}楼`)
            : `每${floorStatus.interval}楼自动刷新`)
          : '';
        const allLockedNote = deferredCount >= actors.length && actors.length > 0 ? ' · 全员锁定中（点开读完或取消锁定后换位）' : '';
        if (hasCache || deferredCount > 0) {
          elTensionPill.className = 'lg-tension-pill show has-cache';
          const cacheLabel = isBrokenCarry
            ? (sourceFloorNum > 0
              ? `⚠ 第${carryFloorNum}楼未见有效剧场（沿用第${sourceFloorNum}楼缓存）`
              : `⚠ 第${carryFloorNum}楼未见有效剧场（沿用更早缓存）`)
            : hasCache
              ? (sourceFloorNum > 0 && !IS_PREVIEW ? `✦ 第${sourceFloorNum}楼小剧场已缓存` : '✦ 主回复小剧场已缓存')
              : '✦ 主回复小剧场已缓存';
          elTensionPill.textContent = `${cacheLabel}${deferredCount > 0 ? ` · 📌 留待休息 ${deferredCount} 段` : ''}${allLockedNote}${refreshNote ? ` · ↻ ${refreshNote}` : ''}`;
          elTensionPill.title = isBrokenCarry
            ? `第${carryFloorNum}楼回复未附带有效小剧场尾块，当前暂沿用${sourceFloorNum > 0 ? `第${sourceFloorNum}楼` : '更早'}缓存，未重置刷新计数；下一条有效回复将立即接管。`
            : '';
        } else if (refreshNote) {
          elTensionPill.className = 'lg-tension-pill show has-cache';
          elTensionPill.textContent = `↻ ${refreshNote}`;
          elTensionPill.title = '';
        } else {
          elTensionPill.className = 'lg-tension-pill';
          elTensionPill.textContent = '';
          elTensionPill.title = '';
        }

        // 渲染场景热点：出口箭头 + 本房间的小人
        elHotspots.innerHTML = '';
        calHandles.clear();
        if (!keepCalibrating && calibrating) setCalibrating(false);

        // 1. 出口箭头 / 门入口
        for (const ex of room.exits) {
          const unlocked = isRoomUnlocked(ex.to);
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = `lg-exit${unlocked ? '' : ' locked'}`;
          btn.dataset.dir = ex.dir;
          const exitKey = getExitCalibrationKey(room.id, ex);
          btn.dataset.exitKey = exitKey;
          const handle = { btn, exit: ex, roomId: room.id, exitKey };
          applyExitPose(handle);
          bindExitCalibration(handle);
          if (ex.accent && unlocked) {
            btn.style.setProperty('--exit-accent', `${ex.accent}88`);
            btn.style.setProperty('--exit-glow', `${ex.accent}40`);
          }

          const arrowGlyph = { left: '←', right: '→', up: '↑', down: '↓' }[ex.dir] || '✦';
          const pingCount = unlocked ? countUntriggeredToward(room.id, ex.to, actors, triggered) : 0;

          btn.innerHTML = `
            <span class="lg-exit-arrow">${arrowGlyph}</span>
            <span class="lg-exit-label">${escapeBubbleHtml(ex.label)}${unlocked ? '' : '（待补图）'}</span>
            ${pingCount > 0 ? `<span class="lg-exit-ping" title="前方还有 ${pingCount} 处待互动">${pingCount}</span>` : ''}
          `;
          btn.addEventListener('click', () => {
            if (calibrating) {
              selectedCalKey = `exit:${exitKey}`;
              updateCalDisplay();
              return;
            }
            if (!unlocked) {
              showToast(`「${ROOM_DEFS[ex.to].name}」暂未配置背景图，可在右上角【设置 / 素材】中填入图片 URL 解锁`);
              return;
            }
            renderRoom(ex.to, true);
          });
          elHotspots.appendChild(btn);
        }

        // 2. 当前房间的小人（不再按房间整套预载未出场差分）
        const hereActors = actors.filter((a) => a.roomId === room.id);
        const stForBubbles = ensureChatTheaterState();

        for (const actor of hereActors) {
          const ch = CHARACTERS[actor.charId];
          const isDone = triggered.has(actor.actorKey);
          const deferredLock = getDeferredLock(actor.charId, actor.actorKey);
          const styleMode = actor.anchor ? 'gemini-anchor' : actor.isTransparentFull ? 'bed-sit' : getEffectiveChibiStyle(actor.charId, room.id);
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = `lg-chibi style-${styleMode}${deferredLock ? ' deferred' : isDone ? ' triggered' : ''}`;
          btn.dataset.actorKey = actor.actorKey;
          btn.dataset.charId = actor.charId;
          applyActorPose(btn, actor);
          btn.style.setProperty('--char-color', ch.color);
          btn.style.setProperty('--char-glow', ch.glow);

          const calmSrc = actor.spriteUrl;
          const actorCostume = actor.costume || resolveSceneCostume(actor.charId, { roomId: room.id, encounterId: actor.encounterId });
          const happySrc = styleMode === 'card'
            ? getPortraitUrl(actor.charId, '开心', { roomId: room.id, encounterId: actor.encounterId, costume: actorCostume })
            : '';
          const cachedForBubble = stForBubbles.scenes?.[actor.charId];
          const dynamicBubble = isCachedSceneCompatible(cachedForBubble, {
            chatKey: stForBubbles.chatKey,
            floorKey: stForBubbles.lastFloorKey,
            charId: actor.charId,
            roomId: room.id,
            encounterId: actor.encounterId,
            costume: actorCostume,
          }) ? cachedForBubble.bubble : '';
          const resolvedBubble = formatActorBubbleText(dynamicBubble, actor.bubble);
          const bubbleText = deferredLock ? '📌 留待休息' : isDone ? '✓ 再聊一次' : resolvedBubble;
          const dispChName = getCharDisplayName(actor.charId);
          const statusAria = deferredLock ? '已留待休息，点击续看' : isDone ? '本轮已互动，点击再聊一次' : '点击互动';
          btn.setAttribute('aria-label', `${dispChName}，${actor.spotLabel}，${statusAria}`);

          const initialImgSrc = assetCache.shouldCache(calmSrc) ? assetCache.peek(calmSrc, 'image') : calmSrc;
          btn.innerHTML = `
            <span class="lg-chibi-bubble">${escapeBubbleHtml(bubbleText)}</span>
            <div class="lg-chibi-avatar-wrap">
              <img class="lg-chibi-img" ${initialImgSrc ? `src="${initialImgSrc}"` : ''} alt="${escapeBubbleHtml(dispChName)}" decoding="async" draggable="false" />
            </div>
            <div class="lg-chibi-shadow"></div>
            ${IS_DEV ? `<span class="lg-chibi-name">${escapeBubbleHtml(dispChName)} · ${escapeBubbleHtml(actor.spotLabel)}</span>` : ''}
          `;

          const imgEl = btn.querySelector('.lg-chibi-img');
          if (!initialImgSrc && calmSrc) applyCachedImg(imgEl, calmSrc, { priority: true });
          btn.addEventListener('mouseenter', () => {
            if (styleMode === 'card' && happySrc) applyCachedImg(imgEl, happySrc, { priority: true });
          });
          btn.addEventListener('mouseleave', () => {
            if (styleMode === 'card') applyCachedImg(imgEl, calmSrc, { priority: true });
          });

          // 透明全身/坐姿小人全部支持拖拽 + 缩放微调
          if (actor.poseKey) {
            calHandles.set(actor.poseKey, { btn, actor });
            let dragging = false;
            btn.addEventListener('pointerdown', (ev) => {
              if (!calibrating) return;
              ev.preventDefault();
              selectedCalKey = actor.poseKey;
              dragging = true;
              updateCalDisplay();
              btn.setPointerCapture?.(ev.pointerId);
            });
            btn.addEventListener('pointermove', (ev) => {
              if (!dragging || !calibrating) return;
              const rect = (elStageCanvas || elStage).getBoundingClientRect();
              const aspect = currentRoomId === 'living_room' ? 7 / 3 : 16 / 9;
              const usesCoverAnchor = actor.anchor && rect.width >= rect.height;
              const width = usesCoverAnchor ? Math.max(rect.width, rect.height * aspect) : rect.width;
              const height = usesCoverAnchor ? Math.max(rect.height, rect.width / aspect) : rect.height;
              const nx = Math.max(4, Math.min(96, 50 + (ev.clientX - rect.left - rect.width / 2) / width * 100));
              const ny = Math.max(20, Math.min(108, 50 + (ev.clientY - rect.top - rect.height / 2) / height * 100));
              setPoseByKey(actor.poseKey, { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) });
              updateCalDisplay();
            });
            btn.addEventListener('pointerup', (ev) => {
              if (!dragging) return;
              dragging = false;
              btn.releasePointerCapture?.(ev.pointerId);
            });
          }

          btn.addEventListener('click', () => {
            if (calibrating) {
              if (actor.poseKey) {
                selectedCalKey = actor.poseKey;
                updateCalDisplay();
              }
              return;
            }
            startGalgame(actor.charId, room.id, actor.actorKey, actor.encounterId, actorCostume);
          });
          elHotspots.appendChild(btn);
        }

        // 2.5 客厅信号串线 Meta 彩蛋访客（每次触发后即消失，不再常驻客厅）
        const metaEgg = roundInfo.metaEgg;
        if (room.id === 'living_room' && metaEgg?.active && !metaEgg.triggered) {
          const mePose = getMetaEggPose();
          const mBtn = doc.createElement('button');
          mBtn.type = 'button';
          mBtn.id = 'lg-meta-egg-actor';
          mBtn.className = `lg-chibi is-meta-egg${metaEgg.triggered ? ' triggered' : ''}${metaEgg.exitIntercepted && !metaEgg.triggered ? ' meta-attention' : ''}`;
          mBtn.style.left = `${mePose.x}%`;
          mBtn.style.top = `${mePose.y}%`;
          mBtn.style.setProperty('--sit-scale', String(mePose.scale));
          mBtn.style.setProperty('--char-color', '#fde68a');
          mBtn.style.setProperty('--char-glow', 'rgba(216, 180, 254, 0.55)');
          const metaDynamicBubble = (stForBubbles.metaScene?.floorKey === stForBubbles.lastFloorKey && stForBubbles.metaScene?.bubble)
            ? formatActorBubbleText(stForBubbles.metaScene.bubble, '✦ 你看见我啦？')
            : '';
          const mBubble = metaEgg.triggered
            ? '✦ 再聊两句？'
            : (metaEgg.exitIntercepted ? '诶，先别走，点我一下嘛' : (metaDynamicBubble || '你看见我啦？'));
          mBtn.setAttribute('aria-label', '神秘串线访客，点击触发信号串线彩蛋');
          mBtn.innerHTML = `
            <span class="lg-chibi-bubble">${escapeBubbleHtml(mBubble)}</span>
            <div class="lg-chibi-avatar-wrap">
              <img class="lg-chibi-img" alt="未登记访客" decoding="async" draggable="false" />
            </div>
            <div class="lg-chibi-shadow"></div>
          `;
          const mImg = mBtn.querySelector('.lg-chibi-img');
          if (mImg) {
            mImg.onerror = () => {
              const svg = makeMetaEggChibiSvg();
              if (mImg.src !== svg) mImg.src = svg;
            };
            applyCachedImg(mImg, resolveMetaTriggerSprite(), { priority: true });
          }
          calHandles.set('meta_egg', {
            btn: mBtn,
            actor: { spotLabel: '信号串线(全身)', isTransparentFull: true, isMetaEgg: true },
          });
          let metaDragging = false;
          mBtn.addEventListener('pointerdown', (ev) => {
            if (!calibrating) return;
            ev.preventDefault();
            selectedCalKey = 'meta_egg';
            metaDragging = true;
            updateCalDisplay();
            mBtn.setPointerCapture?.(ev.pointerId);
          });
          mBtn.addEventListener('pointermove', (ev) => {
            if (!metaDragging || !calibrating) return;
            const rect = (elStageCanvas || elStage).getBoundingClientRect();
            const nx = Math.max(4, Math.min(96, (ev.clientX - rect.left) / Math.max(1, rect.width) * 100));
            const ny = Math.max(20, Math.min(108, (ev.clientY - rect.top) / Math.max(1, rect.height) * 100));
            setPoseByKey('meta_egg', { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) });
            updateCalDisplay();
          });
          mBtn.addEventListener('pointerup', (ev) => {
            if (!metaDragging) return;
            metaDragging = false;
            mBtn.releasePointerCapture?.(ev.pointerId);
          });
          mBtn.addEventListener('click', () => {
            if (calibrating) {
              selectedCalKey = 'meta_egg';
              updateCalDisplay();
              return;
            }
            startMetaEggGalgame();
          });
          elHotspots.appendChild(mBtn);
        }

        // 2.6 房间特殊彩蛋物品（礼盒 / 遗落私物等；点击播简短旁白并弹出无视/拿走选项）
        const activeDrops = Array.isArray(roundInfo.itemDrops) ? roundInfo.itemDrops : [];
        const takenDrops = roundInfo.takenDrops instanceof Set ? roundInfo.takenDrops : (roundInfo.takenDrops = new Set());
        const showAllDropsPreview = IS_DEV && String(new URLSearchParams(HOST_WIN.location?.search || '').get('drops') || '').trim().toLowerCase() === 'all';
        const collectedDropSet = showAllDropsPreview
          ? new Set()
          : new Set(Array.isArray(ensureChatTheaterState().collectedItemDropIds) ? ensureChatTheaterState().collectedItemDropIds : []);
        for (const ditem of activeDrops) {
          if (!ditem || takenDrops.has(ditem.dropId)) continue;
          const dropDef = ITEM_DROP_MAP[ditem.dropId];
          if (!dropDef) continue;
          if (isItemDropOneTime(dropDef) && collectedDropSet.has(dropDef.id)) continue;
          if (dropDef.nsfw && !isDlcAllowed()) continue;
          const dPose = getItemDropPose(dropDef.id);
          if (dPose.roomId !== room.id) continue;
          const dBtn = doc.createElement('button');
          dBtn.type = 'button';
          dBtn.className = `lg-chibi is-item-drop cat-${dropDef.category || 'item'}`;
          dBtn.dataset.dropId = dropDef.id;
          dBtn.style.left = `${dPose.x}%`;
          dBtn.style.top = `${dPose.y}%`;
          dBtn.style.setProperty('--sit-scale', String(dPose.scale));
          const dBubble = resolveDropText(dropDef.bubble || `✨ ${dropDef.title}`, dropDef);
          const dTitle = resolveDropText(dropDef.title, dropDef);
          dBtn.setAttribute('aria-label', `${dTitle}，点击查看`);
          dBtn.innerHTML = `
            <span class="lg-chibi-bubble">${escapeBubbleHtml(dBubble)}</span>
            <div class="lg-chibi-avatar-wrap">
              <img class="lg-chibi-img" alt="${escapeBubbleHtml(dTitle)}" decoding="async" draggable="false" />
            </div>
            <div class="lg-chibi-shadow"></div>
          `;
          const dImg = dBtn.querySelector('.lg-chibi-img');
          if (dImg) {
            const fbSvg = makeItemDropFallbackSvg(dropDef);
            dImg.onerror = () => { if (dImg.src !== fbSvg) dImg.src = fbSvg; };
            applyCachedImg(dImg, dropDef.src || fbSvg, { priority: true });
          }
          const calKey = `drop:${dropDef.id}`;
          calHandles.set(calKey, {
            btn: dBtn,
            actor: { spotLabel: `彩蛋物品 · ${dTitle}`, isTransparentFull: true, isItemDrop: true },
          });
          let dropDragging = false;
          dBtn.addEventListener('pointerdown', (ev) => {
            if (!calibrating) return;
            ev.preventDefault();
            selectedCalKey = calKey;
            dropDragging = true;
            updateCalDisplay();
            dBtn.setPointerCapture?.(ev.pointerId);
          });
          dBtn.addEventListener('pointermove', (ev) => {
            if (!dropDragging || !calibrating) return;
            const rect = (elStageCanvas || elStage).getBoundingClientRect();
            const nx = Math.max(4, Math.min(96, (ev.clientX - rect.left) / Math.max(1, rect.width) * 100));
            const ny = Math.max(16, Math.min(104, (ev.clientY - rect.top) / Math.max(1, rect.height) * 100));
            setPoseByKey(calKey, { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) });
            updateCalDisplay();
          });
          dBtn.addEventListener('pointerup', (ev) => {
            if (!dropDragging) return;
            dropDragging = false;
            dBtn.releasePointerCapture?.(ev.pointerId);
          });
          dBtn.addEventListener('click', () => {
            if (calibrating) {
              selectedCalKey = calKey;
              updateCalDisplay();
              return;
            }
            startItemDropGalgame(dropDef);
          });
          elHotspots.appendChild(dBtn);
        }

        btnCalibrate.style.display = calHandles.size > 0 ? 'inline-flex' : 'none';
        if (keepCalibrating && calHandles.size > 0) {
          setCalibrating(true);
        } else if (calHandles.size === 0 && calibrating) {
          setCalibrating(false);
        }

        // 3. 底部小地图导航条（多楼层自动按楼层分组，默认展开当前楼层，支持公共/卧室分隔与左右拖拽滚动）
        const prevMinimapScroll = elMinimap.scrollLeft || 0;
        elMinimap.innerHTML = '';
        elMinimap.classList.toggle('collapsed', minimapCollapsed);
        const unlockedIds = getUnlockedRoomIds();
        const curFloorId = ROOM_DEFS[room.id]?.floorId || '1f';
        if (!selectedMinimapFloorId || !unlockedIds.some((rid) => (ROOM_DEFS[rid]?.floorId || '1f') === selectedMinimapFloorId)) {
          selectedMinimapFloorId = curFloorId;
        }
        const rawFloors = activeRegistry?.floorList?.length
          ? activeRegistry.floorList
          : [{ id: '1f', label: '一楼 · 主居区', order: 1 }];
        const activeFloors = rawFloors.filter((fl) => unlockedIds.some((rid) => (ROOM_DEFS[rid]?.floorId || '1f') === fl.id));

        const toggleBtn = doc.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'lg-mm-toggle';
        toggleBtn.title = minimapCollapsed ? '展开全部房间导航' : '收起底部房间导航';
        toggleBtn.innerHTML = minimapCollapsed
          ? `<span class="lg-mm-toggle-star" aria-hidden="true">✦</span><span>${escapeBubbleHtml(ROOM_DEFS[room.id]?.name || '导航')}</span><span style="opacity:0.75">›</span>`
          : `<span class="lg-mm-toggle-star" aria-hidden="true">✦</span><span>收起</span>`;
        toggleBtn.addEventListener('click', () => {
          minimapCollapsed = !minimapCollapsed;
          renderRoom(currentRoomId, false, calibrating);
        });
        elMinimap.appendChild(toggleBtn);

        if (!minimapCollapsed) {
          if (activeFloors.length > 1) {
            const fTabs = doc.createElement('div');
            fTabs.className = 'lg-mm-floor-tabs';
            for (const fl of activeFloors) {
              const fBtn = doc.createElement('button');
              fBtn.type = 'button';
              fBtn.className = `lg-mm-floor-btn${fl.id === selectedMinimapFloorId ? ' active' : ''}`;
              const flPending = actors.filter((a) => !triggered.has(a.actorKey) && (ROOM_DEFS[a.roomId]?.floorId || '1f') === fl.id).length;
              fBtn.textContent = fl.label;
              if (flPending > 0) {
                const dot = doc.createElement('span');
                dot.className = 'lg-mm-dot';
                dot.style.background = '#fde68a';
                dot.style.color = '#fde68a';
                dot.title = `本层尚有 ${flPending} 处待互动`;
                fBtn.appendChild(dot);
              }
              fBtn.addEventListener('click', () => {
                selectedMinimapFloorId = fl.id;
                renderRoom(currentRoomId, false, calibrating);
              });
              fTabs.appendChild(fBtn);
            }
            elMinimap.appendChild(fTabs);
          }

          const visibleRoomIds = activeFloors.length > 1
            ? unlockedIds.filter((rid) => (ROOM_DEFS[rid]?.floorId || '1f') === selectedMinimapFloorId)
            : unlockedIds;
          const publicRooms = visibleRoomIds.filter((rid) => !isBedroomRoomId(rid));
          const privateRooms = visibleRoomIds.filter((rid) => isBedroomRoomId(rid));
          const groups = [publicRooms, privateRooms].filter((g) => g.length > 0);
          groups.forEach((group, gIdx) => {
            if (gIdx > 0) {
              const gSep = doc.createElement('span');
              gSep.className = 'lg-mm-group-sep';
              gSep.setAttribute('aria-hidden', 'true');
              elMinimap.appendChild(gSep);
            }
            group.forEach((rid) => {
              const node = doc.createElement('button');
              node.type = 'button';
              node.className = `lg-mm-node${rid === room.id ? ' active' : ''}`;
              const actorsInRoom = actors.filter((a) => a.roomId === rid);
              const dotsHtml = actorsInRoom
                .map((a) => {
                  const dotColor = a.charId === 'glm' ? '#ffffff' : (CHARACTERS[a.charId]?.color || '#a78bfa');
                  return `<span class="lg-mm-dot${triggered.has(a.actorKey) ? ' done' : ''}" style="background:${escapeBubbleHtml(dotColor)};color:${escapeBubbleHtml(dotColor)}" title="${escapeBubbleHtml(CHARACTERS[a.charId].name)}·${escapeBubbleHtml(a.spotLabel)}${triggered.has(a.actorKey) ? '（已互动）' : '（待触发）'}"></span>`;
                })
                .join('')
                + (rid === 'living_room' && roundInfo.metaEgg?.active && !roundInfo.metaEgg.triggered
                  ? `<span class="lg-mm-dot is-meta-dot" title="客厅信号串线彩蛋"></span>`
                  : '');
              node.innerHTML = `<span>${escapeBubbleHtml(ROOM_DEFS[rid].name)}</span>${dotsHtml ? `<span class="lg-mm-dots">${dotsHtml}</span>` : ''}`;
              node.addEventListener('click', () => {
                if (rid !== currentRoomId) renderRoom(rid, true, calibrating);
              });
              elMinimap.appendChild(node);
            });
          });
        }
        if (!minimapCollapsed) {
          elMinimap.scrollLeft = prevMinimapScroll;
        }

        updateHistoryBadge();
      };

      const renderSelectedFloorFirst = () => {
        selectedMinimapFloorId = ROOM_DEFS[room.id]?.floorId || '1f';
        applyRender();
      };

      if (withTransition) {
        elFade.classList.add('on');
        setTimeout(() => {
          renderSelectedFloorFirst();
          requestAnimationFrame(() => elFade.classList.remove('on'));
        }, 170);
      } else {
        applyRender();
      }
    }

    // =========================================================================
    // Galgame 演出控制逻辑（透明半身原位换表情 + 推拉镜头 + 动作 + 深夜 CG）
    // =========================================================================
    const AUTO_CAM_INTIMATE_MOODS = new Set(['动情', '挑逗', '忍耐', '高潮', '事后']);
    const AUTO_CAM_CLOSE_MOODS = new Set(['害羞', '羞怯', '暗面', '委屈', '担忧', '担心', '紧张', '吃醋', '撒娇', '慌张', '难过', '关切', '怀旧', '宠溺', '感怀']);
    const AUTO_CAM_NORMAL_MOODS = new Set(['平静', '开心', '兴奋', '得意', '疑惑', '无语', '放松', '安心', '困倦', '惊讶', '生气', '哈气', '嫌弃', '繁忙', '干饭', '叠甲', '封号', '思索']);

    function resolveAutoCameraForMood(mood) {
      const raw = String(mood || '').trim();
      const norm = MOOD_ALIASES[raw] || MOOD_ALIASES[raw.toLowerCase()] || raw || '平静';
      if (AUTO_CAM_INTIMATE_MOODS.has(norm) || AUTO_CAM_INTIMATE_MOODS.has(raw)) return 'intimate';
      if (AUTO_CAM_CLOSE_MOODS.has(norm) || AUTO_CAM_CLOSE_MOODS.has(raw)) return 'close';
      if (AUTO_CAM_NORMAL_MOODS.has(norm) || AUTO_CAM_NORMAL_MOODS.has(raw)) return 'normal';
      return '';
    }

    function syncBgBreatheState() {
      const shouldBreathe = Boolean(gal.open && !gal.cgActive && config?.enableDialogueCamera !== false);
      elBg.classList.toggle('cam-breathe', shouldBreathe);
    }

    function applyCamera(camMode) {
      elBg.classList.remove('cam-close', 'cam-intimate');
      elSprites.classList.remove('cam-close', 'cam-intimate');
      if (config?.enableDialogueCamera === false) return;
      if (camMode === 'close') {
        elBg.classList.add('cam-close');
        elSprites.classList.add('cam-close');
      } else if (camMode === 'intimate') {
        elBg.classList.add('cam-intimate');
        elSprites.classList.add('cam-intimate');
      }
    }

    function applyMoodLight(lightMode) {
      elLight.className = 'lg-light-overlay';
      elStars.classList.remove('on');
      if (lightMode === 'dim') {
        elLight.classList.add('light-dim');
      } else if (lightMode === 'midnight' || lightMode === 'warm_night') {
        elLight.classList.add('light-midnight');
        elStars.classList.add('on');
      }
    }

    function resolveActiveCg(cgKey) {
      if (!cgKey || cgKey === 'clear' || cgKey === 'none') return null;
      const frozen = gal.frozenCgs?.[cgKey];
      if (frozen && frozen.src && (frozen.repo !== 'dlc' || isDlcAllowed())) return frozen;
      const live = EVENT_CGS[cgKey];
      if (live && live.src && (live.repo !== 'dlc' || isDlcAllowed())) return live;
      return null;
    }

    function applyEventCg(cgKey) {
      if (!cgKey || cgKey === 'clear' || cgKey === 'none') {
        gal.cgActive = false;
        gal.cgKey = '';
        elCgLayer.classList.remove('open');
        elCgBadge.classList.remove('open');
        elSprites.classList.remove('cg-hidden');
        syncBgBreatheState();
        return;
      }
      const cg = resolveActiveCg(cgKey);
      if (!cg || !cg.src) return;
      gal.cgActive = true;
      gal.cgKey = cgKey;
      elCgImg.onerror = () => {
        if (gal.cgKey === cgKey) applyEventCg('clear');
      };
      applyCachedImg(elCgImg, cg.src, { priority: true });
      elCgBadge.textContent = `✦ EVENT CG · ${cg.title}（按 H 或点隐藏UI纯享画面）`;
      elSprites.classList.add('cg-hidden');
      elCgLayer.classList.add('open');
      elCgBadge.classList.add('open');
      syncBgBreatheState();
    }

    function triggerBlushPulse() {
      elBlush.classList.add('on');
      clearTimeout(blushTimer);
      blushTimer = setTimeout(() => elBlush.classList.remove('on'), 1800);
    }

    function applyStepEffects(effects = {}) {
      if (effects.cam) {
        gal.explicitCamLock = effects.cam === 'close' || effects.cam === 'intimate';
        applyCamera(effects.cam);
      }
      if (effects.light) applyMoodLight(effects.light);
      if (effects.cg) applyEventCg(effects.cg);
      if (effects.fx === 'blush') triggerBlushPulse();
      if (effects.bgmTrackId) {
        const bt = String(effects.bgmTrackId).trim();
        if (bt === 'room' || bt === 'reset' || bt === 'clear') {
          gal.activeBgmTrackId = '';
          bgm.syncRoom(gal.roomId || currentRoomId);
        } else {
          gal.activeBgmTrackId = bt;
          bgm.syncSlot(bt);
        }
      }
    }

    function getGalCharMeta(charId) {
      const base = CHARACTERS[charId] || (gal.syntheticChar && gal.syntheticChar.id === charId ? gal.syntheticChar : null);
      if (!base) return null;
      const disp = getCharDisplayName(charId);
      return disp === base.name ? base : { ...base, name: disp };
    }

    function renderSpriteSlot(slotEl, charId, mood, isSpeaking, fxName = '') {
      if (!charId) {
        slotEl.className = 'lg-sprite-slot';
        slotEl.dataset.src = '';
        slotEl.dataset.charId = '';
        slotEl.dataset.mood = '';
        slotEl.dataset.speaking = '';
        slotEl.innerHTML = '';
        return;
      }
      const ch = getGalCharMeta(charId);
      if (!ch) {
        slotEl.className = 'lg-sprite-slot';
        slotEl.innerHTML = '';
        return;
      }
      const rawMood = String(mood || '').trim();
      const normMood = MOOD_ALIASES[rawMood] || MOOD_ALIASES[rawMood.toLowerCase()] || rawMood || '平静';
      const baseCtx = {
        charId: gal.charId,
        roomId: gal.roomId,
        encounterId: gal.encounterId,
        costume: gal.costume,
        costumeId: gal.costumeId,
        roommateCostumes: gal.roommateCostumes,
        roommateEncounters: gal.roommateEncounters,
      };
      const ctx = resolveSpeakerCtx(charId, baseCtx);
      const effCostumeInfo = resolveSceneCostumeInfo(charId, ctx);
      const frozenUrl = gal.frozenPortraits?.[`${charId}|${effCostumeInfo.costumeId}|${normMood}`]
        || gal.frozenPortraits?.[`${charId}|${effCostumeInfo.costumeLabel}|${normMood}`]
        || '';
      const chain = getPortraitCandidateUrls(charId, normMood, ctx);
      const orderedCandidates = frozenUrl ? [frozenUrl, ...chain.filter((u) => u !== frozenUrl)] : chain;
      const src = orderedCandidates[0] || '';
      const prevChar = slotEl.dataset.charId || '';
      const prevMood = slotEl.dataset.mood || '';
      const prevSpeaking = slotEl.dataset.speaking || '';
      const prevSrc = slotEl.dataset.src || '';
      const switched = prevChar !== charId || prevMood !== normMood || prevSpeaking !== '1' || prevSrc !== src;

      const styleClass = `style-${getEffectivePortraitStyle(charId, ctx)}`;
      const leanClass = fxName === 'lean' ? ' fx-lean' : '';
      slotEl.className = `lg-sprite-slot ${styleClass} visible${isSpeaking ? '' : ' dim'}${leanClass}`;
      slotEl.style.setProperty('--slot-color', ch.color || '#a78bfa');
      slotEl.style.setProperty('--slot-glow', ch.glow || 'rgba(167, 139, 250, 0.45)');

      if (!src) {
        slotEl.dataset.src = '';
        slotEl.dataset.charId = charId;
        slotEl.dataset.mood = normMood;
        slotEl.dataset.speaking = isSpeaking ? '1' : '0';
        slotEl.innerHTML = '';
        return;
      }

      // 复用已有 <img> 直接换 src；单图 404 时严格按同一回退链逐级回退
      let img = slotEl.querySelector('img');
      if (!img) {
        img = doc.createElement('img');
        img.alt = ch.name || charId;
        img.draggable = false;
        slotEl.innerHTML = '';
        slotEl.appendChild(img);
      }
      if (slotEl.dataset.src !== src) {
        slotEl.dataset.src = src;
        let candIdx = 0;
        img.dataset.fallbackIdx = '0';
        img.onerror = () => {
          candIdx += 1;
          if (candIdx < orderedCandidates.length) {
            img.dataset.fallbackIdx = String(candIdx);
            applyCachedImg(img, orderedCandidates[candIdx], { priority: true });
          } else {
            img.onerror = null;
          }
        };
        applyCachedImg(img, src, { priority: true });
      }
      slotEl.dataset.charId = charId;
      slotEl.dataset.mood = normMood;
      slotEl.dataset.speaking = isSpeaking ? '1' : '0';

      if (isSpeaking) {
        const hasExplicitFx = fxName && ['hop', 'shake', 'blush', 'sway'].includes(fxName);
        if (hasExplicitFx) {
          const cls = `fx-${fxName}`;
          slotEl.classList.remove('fx-hop', 'fx-shake', 'fx-blush', 'fx-sway', ...ALL_MOOD_ANIM_CLASSES);
          void slotEl.offsetWidth;
          slotEl.classList.add(cls);
        } else if (fxName !== 'lean' && switched) {
          const moodCls = resolveMoodAnimClass(normMood);
          slotEl.classList.remove('fx-hop', 'fx-shake', 'fx-blush', 'fx-sway', ...ALL_MOOD_ANIM_CLASSES);
          void slotEl.offsetWidth;
          slotEl.classList.add(moodCls);
          if (normMood === '害羞' || normMood === '动情') {
            triggerBlushPulse();
          }
        }
      }
    }

    function updateStageSprites(speakerId, mood, fxName = '') {
      if (!speakerId) {
        if (gal.activeSlots.center) renderSpriteSlot(elSlotCenter, gal.activeSlots.center.charId, gal.activeSlots.center.mood, false);
        if (gal.activeSlots.left) renderSpriteSlot(elSlotLeft, gal.activeSlots.left.charId, gal.activeSlots.left.mood, false);
        if (gal.activeSlots.right) renderSpriteSlot(elSlotRight, gal.activeSlots.right.charId, gal.activeSlots.right.mood, false);
        return;
      }

      if (speakerId === gal.charId) {
        if (gal.activeSlots.right) {
          gal.activeSlots.left = { charId: speakerId, mood };
          gal.activeSlots.center = null;
          renderSpriteSlot(elSlotCenter, null);
          renderSpriteSlot(elSlotLeft, speakerId, mood, true, fxName);
          renderSpriteSlot(elSlotRight, gal.activeSlots.right.charId, gal.activeSlots.right.mood, false);
        } else {
          gal.activeSlots.center = { charId: speakerId, mood };
          renderSpriteSlot(elSlotLeft, null);
          renderSpriteSlot(elSlotRight, null);
          renderSpriteSlot(elSlotCenter, speakerId, mood, true, fxName);
        }
      } else {
        const mainMood = gal.activeSlots.center?.mood || gal.activeSlots.left?.mood || '平静';
        gal.activeSlots.center = null;
        gal.activeSlots.left = { charId: gal.charId, mood: mainMood };
        gal.activeSlots.right = { charId: speakerId, mood };
        renderSpriteSlot(elSlotCenter, null);
        renderSpriteSlot(elSlotLeft, gal.charId, mainMood, false);
        renderSpriteSlot(elSlotRight, speakerId, mood, true, fxName);
      }
    }

    function stopTyping() {
      clearInterval(gal.typingTimer);
      clearTimeout(gal.autoTimer);
      gal.typingTimer = null;
      gal.autoTimer = null;
    }

    function resetGalgameStage() {
      gal.sessionId += 1;
      stopTyping();
      setGalMenuOpen(false);
      gal.activeSlots = { left: null, center: null, right: null };
      renderSpriteSlot(elSlotLeft, null);
      elGal?.classList.remove('is-drop-mode');
      elSlotCenter?.classList.remove('is-drop-prop', 'visible');
      renderSpriteSlot(elSlotCenter, null);
      renderSpriteSlot(elSlotRight, null);
      gal.cgActive = false;
      gal.cgKey = '';
      gal.explicitCamLock = false;
      gal.activeBgmTrackId = '';
      applyCamera('normal');
      applyMoodLight('evening');
      applyEventCg('clear');
      syncBgBreatheState();
      elBlush.classList.remove('on');
      clearTimeout(metaFxTimer);
      metaFxTimer = null;
      elGal.classList.remove('is-meta-mode');
      elMetaFx?.classList.remove('pulse-expr', 'pulse-swap');
      elBg.classList.remove('meta-bg-glitch');
      elDialogWrap?.classList.remove('meta-dialog-jolt');
      elNameplate.classList.remove('meta-np-flicker', 'meta-np-swap');
      elChoices.innerHTML = '';
      elChoices.classList.remove('open');
      elLoading.classList.remove('on');
      elSpeaker.textContent = '';
      if (elMood) elMood.textContent = '';
      if (elSourceTag) elSourceTag.textContent = '';
      elText.textContent = '';
      elText.className = 'lg-text';
      elNextInd.textContent = '▼';
      elNextInd.style.visibility = 'hidden';
      return gal.sessionId;
    }

    function typeText(fullText, isNarration = false) {
      stopTyping();
      const sid = gal.sessionId;
      gal.typingFull = fullText;
      gal.typingDone = false;
      elText.className = `lg-text${isNarration ? ' narration' : ''}`;
      elText.textContent = '';
      elNextInd.style.visibility = 'hidden';

      let idx = 0;
      gal.typingTimer = setInterval(() => {
        if (gal.sessionId !== sid || !gal.open) {
          stopTyping();
          return;
        }
        idx += 1;
        elText.textContent = fullText.slice(0, idx);
        if (idx >= fullText.length) {
          finishTyping();
        }
      }, 24);
    }

    function finishTyping() {
      const sid = gal.sessionId;
      stopTyping();
      elText.textContent = gal.typingFull;
      gal.typingDone = true;
      elNextInd.style.visibility = 'visible';
      if (gal.autoPlay && gal.open && !gal.loading && !elChoices.classList.contains('open')) {
        gal.autoTimer = setTimeout(() => {
          if (gal.sessionId === sid && gal.open) advanceStep();
        }, 1500);
      }
    }

    function normalizeChoiceOption(opt) {
      if (isPlainObject(opt)) {
        return { id: String(opt.id || ''), label: String(opt.label || opt.text || opt.id || '') };
      }
      return { id: '', label: String(opt || '') };
    }

    function showChoices(options) {
      elChoices.innerHTML = '';
      options.forEach((rawOpt, choiceIndex) => {
        const normOpt = normalizeChoiceOption(rawOpt);
        const rawLabel = normOpt.label;
        const isNsfw = /^(?:\[H\]|♥|❤|💗)/i.test(rawLabel) || /[♥❤💗]/.test(rawLabel);
        const displayLabel = rawLabel.replace(/^(?:\[H\]|♥|❤|💗)\s*/i, '').trim() || rawLabel;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `lg-choice-btn${isNsfw ? ' is-nsfw' : ''}`;
        if (normOpt.id) btn.dataset.choiceId = normOpt.id;
        if (isNsfw) {
          const heart = doc.createElement('span');
          heart.className = 'lg-choice-heart';
          heart.setAttribute('aria-hidden', 'true');
          heart.textContent = '💗';
          const lbl = doc.createElement('span');
          lbl.textContent = displayLabel;
          btn.appendChild(heart);
          btn.appendChild(lbl);
        } else {
          btn.textContent = displayLabel;
        }
        btn.addEventListener('click', () => handleChoiceSelect(normOpt, choiceIndex));
        elChoices.appendChild(btn);
      });
      elChoices.classList.add('open');
      elNextInd.textContent = '请选择回复';
      elNextInd.style.visibility = 'visible';
    }

    function updateDeferButtonUI() {
      if (!btnDeferRest) return;
      if (gal.historyReadOnly || gal.itemDrop) {
        btnDeferRest.hidden = true;
        return;
      }
      btnDeferRest.hidden = false;
      const lock = gal.deferredKey ? ensureChatTheaterState().deferredRest?.[gal.deferredKey] : null;
      const locked = Boolean(lock);
      btnDeferRest.classList.toggle('pin-on', locked);
      btnDeferRest.textContent = locked ? '已留待休息' : '留待休息';
      btnDeferRest.title = locked ? '已锁定本段小剧场与站位，点击解除锁定' : '锁定当前小剧场与站位，不被后续新回复覆盖';
    }

    function updateMemoryButtonUI() {
      const btnMem = $('btn-mem');
      if (!btnMem) return;
      const saved = Boolean(gal.memorySaved);
      btnMem.classList.toggle('on', saved);
      btnMem.setAttribute('aria-pressed', saved ? 'true' : 'false');
      btnMem.textContent = saved ? '已记入记忆' : '记入记忆';
      btnMem.title = saved ? '当前摘要已记入记忆，再次点击取消并清除变量' : '将当前对话摘要写入酒馆聊天变量';
    }

    function updateSourceTagUI() {
      if (!elSourceTag) return;
      if (gal.source === 'history') {
        elSourceTag.className = 'lg-source-tag';
        const histRoomName = ROOM_DEFS[gal.roomId]?.name || gal.roomId || '';
        elSourceTag.textContent = `📜 往期回忆 · 第${gal.historyFloorNumber || '?'}楼${histRoomName ? ` · ${histRoomName}` : ''} · ${gal.costume}`;
      } else if (gal.source === 'deferred_orphan') {
        elSourceTag.className = 'lg-source-tag is-deferred';
        elSourceTag.textContent = `📌 留待休息(降级续看) · ${gal.costume}${gal.revision ? ` (${gal.revision})` : ''}`;
      } else if (gal.source === 'deferred') {
        elSourceTag.className = 'lg-source-tag is-deferred';
        elSourceTag.textContent = `📌 留待休息 · ${gal.costume}${gal.revision ? ` (${gal.revision})` : ''}`;
      } else if (gal.source === 'tail_cache') {
        elSourceTag.className = 'lg-source-tag';
        elSourceTag.textContent = `✦ 主回复缓存 · ${gal.costume}`;
      } else if (gal.source === 'remote_preset') {
        elSourceTag.className = 'lg-source-tag';
        elSourceTag.textContent = `📦 热更预设 · ${gal.revision || 'remote'} · ${gal.costume}`;
      } else {
        elSourceTag.className = 'lg-source-tag is-preset';
        elSourceTag.textContent = `☕ 预设剧本 · ${gal.costume}`;
      }
    }

    function renderMetaSpriteSlot(cand, exprIdx, transitionKind = 'expr') {
      renderSpriteSlot(elSlotLeft, null);
      renderSpriteSlot(elSlotRight, null);
      elGal.classList.add('is-meta-mode');
      const src = resolveMetaCandidateSprite(cand, exprIdx);
      const prevCharId = elSlotCenter.dataset.charId || '';
      const prevMood = elSlotCenter.dataset.mood || '';
      const isCharSwap = transitionKind === 'swap' || !prevCharId || prevCharId !== `meta:${cand.id}`;
      const isExprSwap = !isCharSwap && (transitionKind === 'expr' || prevMood !== String(exprIdx));

      elSlotCenter.className = 'lg-sprite-slot style-bust visible meta-unstable';
      elSlotCenter.style.setProperty('--slot-color', cand.color);
      elSlotCenter.style.setProperty('--slot-glow', cand.glow);

      let mainImg = elSlotCenter.querySelector('img.lg-meta-main');
      let ghostC = elSlotCenter.querySelector('img.lg-meta-ghost.ghost-c');
      let ghostM = elSlotCenter.querySelector('img.lg-meta-ghost.ghost-m');
      if (!mainImg || !ghostC || !ghostM) {
        elSlotCenter.innerHTML = '';
        ghostC = doc.createElement('img');
        ghostC.className = 'lg-meta-ghost ghost-c';
        ghostC.alt = '';
        ghostC.setAttribute('aria-hidden', 'true');
        ghostC.draggable = false;

        ghostM = doc.createElement('img');
        ghostM.className = 'lg-meta-ghost ghost-m';
        ghostM.alt = '';
        ghostM.setAttribute('aria-hidden', 'true');
        ghostM.draggable = false;

        mainImg = doc.createElement('img');
        mainImg.className = 'lg-meta-main';
        mainImg.draggable = false;

        elSlotCenter.appendChild(ghostC);
        elSlotCenter.appendChild(ghostM);
        elSlotCenter.appendChild(mainImg);
      }
      mainImg.alt = cand.name;
      if (elSlotCenter.dataset.src !== src) {
        elSlotCenter.dataset.src = src;
        const onMetaImgErr = (el) => () => {
          const fallbackSvg = makeMetaPlaceholderSvg(cand, exprIdx);
          if (el.src !== fallbackSvg) el.src = fallbackSvg;
        };
        mainImg.onerror = onMetaImgErr(mainImg);
        ghostC.onerror = onMetaImgErr(ghostC);
        ghostM.onerror = onMetaImgErr(ghostM);
        applyCachedImg(mainImg, src, { priority: true });
        applyCachedImg(ghostC, src, { priority: true });
        applyCachedImg(ghostM, src, { priority: true });
      }
      elSlotCenter.dataset.charId = `meta:${cand.id}`;
      elSlotCenter.dataset.mood = String(exprIdx);
      elSlotCenter.dataset.speaking = '1';

      clearTimeout(metaFxTimer);
      elSlotCenter.classList.remove('fx-meta-expr', 'fx-meta-swap');
      elMetaFx?.classList.remove('pulse-expr', 'pulse-swap');
      elBg.classList.remove('meta-bg-glitch');
      elDialogWrap?.classList.remove('meta-dialog-jolt');
      elNameplate.classList.remove('meta-np-flicker', 'meta-np-swap');

      if (isCharSwap || isExprSwap) {
        void elSlotCenter.offsetWidth;
        if (isCharSwap) {
          elSlotCenter.classList.add('fx-meta-swap');
          elMetaFx?.classList.add('pulse-swap');
          elBg.classList.add('meta-bg-glitch');
          elDialogWrap?.classList.add('meta-dialog-jolt');
          elNameplate.classList.add('meta-np-swap');
          metaFxTimer = setTimeout(() => {
            elSlotCenter.classList.remove('fx-meta-swap');
            elMetaFx?.classList.remove('pulse-swap');
            elBg.classList.remove('meta-bg-glitch');
            elDialogWrap?.classList.remove('meta-dialog-jolt');
            elNameplate.classList.remove('meta-np-swap');
          }, 740);
        } else {
          elSlotCenter.classList.add('fx-meta-expr');
          elMetaFx?.classList.add('pulse-expr');
          elNameplate.classList.add('meta-np-flicker');
          metaFxTimer = setTimeout(() => {
            elSlotCenter.classList.remove('fx-meta-expr');
            elMetaFx?.classList.remove('pulse-expr');
            elNameplate.classList.remove('meta-np-flicker');
          }, 480);
        }
      }
    }

    function renderStep(step) {
      elChoices.classList.remove('open');
      if (!step) {
        elNextInd.textContent = '✦ 演出结束 · 点击返回房间';
        elNextInd.style.visibility = 'visible';
        return;
      }
      const fx = step.effects || {};
      applyStepEffects(fx);

      if (step.type === 'meta_line') {
        const isLastLine = gal.index === gal.steps.length - 1;
        const cand = META_EGG_CANDIDATES[step.candIdx] || META_EGG_CANDIDATES[0];
        const displayName = `${cand.name} (?)`;
        elSpeaker.textContent = displayName;
        if (elMood) elMood.textContent = cand.exprLabels?.[step.exprIdx] || '未上线';
        elNameplate.style.setProperty('--speaker-color', cand.color);
        renderMetaSpriteSlot(cand, step.exprIdx, step.transition || (step.glitch ? 'swap' : 'expr'));
        gal.history.push({ who: `${displayName} [信号串线]`, text: step.text });
        elNextInd.textContent = isLastLine ? '✦ 点击返回客厅' : '▼';
        typeText(step.text, false);
        return;
      }

      if (step.type === 'choice') {
        if (!gal.activeSlots.center && !gal.activeSlots.left && !gal.activeSlots.right && gal.charId && !gal.cgActive) {
          const chMain = getGalCharMeta(gal.charId);
          if (chMain) {
            elSpeaker.textContent = chMain.name;
            if (elMood) elMood.textContent = '平静';
            elNameplate.style.setProperty('--speaker-color', chMain.color);
            updateStageSprites(chMain.id, '平静', '');
          }
        }
        showChoices(step.options);
        return;
      }
      const isLastLine = gal.index === gal.steps.length - 1;
      if (step.type === 'narration') {
        elSpeaker.textContent = '旁白';
        if (elMood) elMood.textContent = gal.cgActive ? (resolveActiveCg(gal.cgKey)?.title || '事件CG') : (ROOM_DEFS[gal.roomId]?.name || '云端茶话会');
        elNameplate.style.setProperty('--speaker-color', 'rgba(180,195,235,0.45)');
        if (!gal.cgActive && !gal.itemDrop) updateStageSprites('', '');
        if (gal.itemDrop && step.revealDropProp && elSlotCenter) {
          elSlotCenter.classList.add('visible');
        }
        if (gal.itemDrop && step.hideDropProp && elSlotCenter) {
          elSlotCenter.classList.remove('visible');
        }
        gal.history.push({ who: '旁白', text: step.text });
        elNextInd.textContent = isLastLine ? '✦ 演出结束 · 点击返回房间' : '▼';
        typeText(step.text, true);
        return;
      }
      const ch = getGalCharMeta(step.charId) || getGalCharMeta(gal.charId) || { id: gal.charId, name: gal.charId, color: '#a78bfa' };
      if (!fx.cam && !gal.explicitCamLock && !gal.cgActive && config?.enableDialogueCamera !== false) {
        const autoCam = resolveAutoCameraForMood(step.mood);
        if (autoCam) applyCamera(autoCam);
      }
      elSpeaker.textContent = ch.name;
      if (elMood) elMood.textContent = step.mood || '平静';
      elNameplate.style.setProperty('--speaker-color', ch.color || '#a78bfa');
      if (!gal.cgActive) updateStageSprites(ch.id, step.mood || '平静', fx.fx || '');
      gal.history.push({ who: `${ch.name} [${step.mood || '平静'}]`, text: step.text });
      elNextInd.textContent = isLastLine ? '✦ 演出结束 · 点击返回房间' : '▼';
      typeText(step.text, false);
    }

    function finishDeferredOnComplete() {
      if (!gal.deferredKey || gal.historyReadOnly) return;
      const st = ensureChatTheaterState();
      if (st.deferredRest?.[gal.deferredKey]) {
        delete st.deferredRest[gal.deferredKey];
        getRoundInfo().triggered.add(gal.actorKey);
        saveTheaterState();
        onStateChanged?.();
        showToast('已完成本段「留待休息」剧情，之后将随新回复更新');
      }
    }

    function advanceStep() {
      if (!gal.open || gal.loading || elChoices.classList.contains('open')) return;
      if (!gal.typingDone) {
        finishTyping();
        return;
      }
      if (gal.index + 1 < gal.steps.length) {
        gal.index += 1;
        renderStep(gal.steps[gal.index]);
      } else {
        finishDeferredOnComplete();
        closeGalgame();
      }
    }

    function resolveCachedOrPresetBranch(choiceOptOrText, choiceIndex) {
      const choiceId = isPlainObject(choiceOptOrText) ? String(choiceOptOrText.id || '') : '';
      const choiceText = isPlainObject(choiceOptOrText) ? String(choiceOptOrText.label || '') : String(choiceOptOrText || '');
      const branches = gal.branches || {};
      if (choiceId && Array.isArray(branches[choiceId]) && branches[choiceId].length) return branches[choiceId];
      const byText = branches[choiceText];
      if (Array.isArray(byText) && byText.length) return byText;
      const byIndex = branches[String(choiceIndex + 1)];
      if (Array.isArray(byIndex) && byIndex.length) return byIndex;
      const { placements } = getRoundInfo();
      const roommates = [...new Set(getActiveActors(placements).filter((actor) => actor.roomId === gal.roomId).map((actor) => actor.charId))];
      return parseScriptText(
        buildDemoScript({
          charId: gal.charId,
          roomId: gal.roomId,
          roommates,
          choiceText,
          encounterId: gal.encounterId,
          costume: gal.costume,
        }),
        gal.charId,
      );
    }

    async function handleChoiceSelect(choiceOptOrText, choiceIndex = 0) {
      if (gal.committingChoice) return;
      const choiceId = isPlainObject(choiceOptOrText) ? String(choiceOptOrText.id || '') : '';
      const choiceLabel = isPlainObject(choiceOptOrText) ? (choiceOptOrText.label || choiceOptOrText.id || '') : String(choiceOptOrText || '');
      elChoices.classList.remove('open');
      if (gal.itemDrop && (choiceId === 'opt_take' || choiceId === 'opt_leave')) {
        const drop = gal.itemDrop;
        if (choiceId === 'opt_take') {
          gal.committingChoice = true;
          try {
            const res = await commitItemDropToStory(drop);
            if (!res.ok && res.reason === 'generating') {
              showToast('⏳ 正文还在生成中，等它写完再点收好');
              elChoices.classList.add('open');
              return;
            }
            const roundInfo = getRoundInfo();
            if (!(roundInfo.takenDrops instanceof Set)) roundInfo.takenDrops = new Set();
            roundInfo.takenDrops.add(drop.id);
            onStateChanged?.();
            if (res.writtenToBag) {
              showToast(`✦ 已拿走「${res.bagItemName}」，已写入主角背包（×${res.bagCount}）`);
            } else {
              showToast(`✦ 已拿走「${res.bagItemName || res.title}」（已记入下一轮正文）`);
            }
          } finally {
            gal.committingChoice = false;
          }
        }
        if (elSlotCenter) elSlotCenter.classList.remove('visible');
      }
      gal.history.push({ who: '你（选择）', text: choiceLabel });
      const nextSteps = resolveCachedOrPresetBranch(choiceOptOrText, choiceIndex);
      const sceneCtx = {
        charId: gal.charId,
        roomId: gal.roomId,
        encounterId: gal.encounterId,
        costume: gal.costume,
        costumeId: gal.costumeId,
        roommateCostumes: gal.roommateCostumes,
        roommateEncounters: gal.roommateEncounters,
      };
      preloadImages(collectSceneAssetUrls(nextSteps, sceneCtx));
      gal.steps = gal.steps.slice(0, gal.index + 1).concat(nextSteps);
      gal.index += 1;
      renderStep(gal.steps[gal.index]);
    }

    function startGalgame(charId, roomId, actorKey = '', encounterId = '', costumeOverride = '', opts = {}) {
      const ch = CHARACTERS[charId] || opts.syntheticChar;
      if (!ch) return;
      resetGalgameStage();
      gal.syntheticChar = opts.syntheticChar || null;
      gal.historyReadOnly = Boolean(opts.historyReadOnly);
      gal.historyFloorNumber = opts.historyFloorNumber || 0;
      const roundInfo = getRoundInfo();
      const { placements, triggered } = roundInfo;
      const activeActorsHere = getActiveActors(placements).filter((a) => a.roomId === roomId);
      const roommates = [...new Set(activeActorsHere.map((a) => a.charId))];
      const roommateCostumes = {};
      const roommateEncounters = {};
      if (opts.historyReadOnly && Array.isArray(opts.historyFloorEntry?.scenes)) {
        for (const hs of opts.historyFloorEntry.scenes) {
          if (!hs || !hs.charId || hs.roomId !== roomId) continue;
          const hc = resolveSceneCostumeInfo(hs.charId, {
            roomId,
            encounterId: hs.encounterId || '',
            costumeId: hs.costumeId || '',
            costume: hs.costume || '',
          });
          roommateCostumes[hs.charId] = hc.costumeLabel;
          roommateEncounters[hs.charId] = hs.encounterId || '';
        }
      } else {
        for (const a of activeActorsHere) {
          roommateCostumes[a.charId] = a.costume || resolveSceneCostume(a.charId, { roomId: a.roomId, encounterId: a.encounterId });
          roommateEncounters[a.charId] = a.encounterId || '';
        }
      }

      const st = ensureChatTheaterState();
      const lockKey = opts.historyReadOnly ? '' : (opts.explicitLockKey || getLockKey(charId, actorKey));
      const deferred = opts.historyReadOnly ? null : (opts.explicitDeferred || getDeferredLock(charId, actorKey));
      const cInfoExpected = resolveSceneCostumeInfo(charId, { roomId, encounterId, costume: costumeOverride });
      const expectedCostume = cInfoExpected.costumeLabel;
      const cachedScene = !deferred && !opts.historyReadOnly && !opts.forcedPresetScene ? st.scenes?.[charId] : null;
      const canUseCachedScene = isCachedSceneCompatible(cachedScene, {
        chatKey: st.chatKey,
        floorKey: st.lastFloorKey,
        charId,
        roomId,
        encounterId,
        costume: expectedCostume,
        costumeId: cInfoExpected.costumeId,
      });

      let resolvedSteps = [];
      let resolvedBranches = {};
      let resolvedCostume = expectedCostume;
      let resolvedCostumeId = cInfoExpected.costumeId;
      let resolvedSource = 'preset';
      let resolvedRevision = activeRegistry?.revisions?.sfw || 'builtin';
      let resolvedFrozenCgs = {};
      let resolvedFrozenPortraits = {};
      let sceneBgmTrackId = '';
      let resumeIdx = 0;

      const sanitizeStepCgs = (stepList, frozenCgsMap = null) => (Array.isArray(stepList) ? stepList : []).map((s) => {
        const cgKey = s?.effects?.cg;
        if (!cgKey || cgKey === 'clear' || cgKey === 'none') return s;
        const frozenOk = frozenCgsMap?.[cgKey]?.src && (frozenCgsMap[cgKey].repo !== 'dlc' || isDlcAllowed());
        if (frozenOk || isCgPlayable(cgKey)) return s;
        return { ...s, effects: { ...s.effects, cg: '' } };
      });

      const remotePreset = opts.forcedPresetScene || (!deferred && !canUseCachedScene && !opts.historyReadOnly
        ? activeRegistry?.findPresetScene?.({
            charId,
            roomId,
            encounterId,
            costume: expectedCostume,
            costumeId: cInfoExpected.costumeId,
            userInside: detectUserInTeahouse().inside,
          })
        : null);

      if (opts.historyScene && Array.isArray(opts.historyScene.steps) && opts.historyScene.steps.length) {
        const hInfo = resolveSceneCostumeInfo(charId, {
          roomId: opts.historyScene.roomId || roomId,
          encounterId: opts.historyScene.encounterId || encounterId,
          costumeId: opts.historyScene.costumeId || '',
          costume: opts.historyScene.costume || expectedCostume,
        });
        resolvedCostume = hInfo.costumeLabel;
        resolvedCostumeId = hInfo.costumeId;
        sceneBgmTrackId = opts.historyScene.bgmTrackId || '';
        resolvedSteps = sanitizeStepCgs(opts.historyScene.steps);
        resolvedBranches = {};
        for (const [bk, bSteps] of Object.entries(opts.historyScene.branches || {})) {
          resolvedBranches[bk] = sanitizeStepCgs(bSteps);
        }
        resolvedSource = 'history';
      } else if (deferred && Array.isArray(deferred.steps) && deferred.steps.length && deferred.charId === charId) {
        const dInfo = resolveSceneCostumeInfo(charId, {
          roomId: deferred.roomId || roomId,
          encounterId: deferred.encounterId || encounterId,
          costumeId: deferred.costumeId || '',
          costume: deferred.costume || costumeOverride,
        });
        resolvedCostume = dInfo.costumeLabel;
        resolvedCostumeId = dInfo.costumeId;
        resolvedFrozenCgs = isPlainObject(deferred.frozenCgs) ? { ...deferred.frozenCgs } : {};
        resolvedFrozenPortraits = isPlainObject(deferred.frozenPortraits) ? { ...deferred.frozenPortraits } : {};
        // 若 DLC 关闭则清理冻结清单中的裸体/DLC CG
        if (!isDlcAllowed()) {
          for (const fk of Object.keys(resolvedFrozenCgs)) {
            if (resolvedFrozenCgs[fk]?.repo === 'dlc') delete resolvedFrozenCgs[fk];
          }
          for (const pk of Object.keys(resolvedFrozenPortraits)) {
            if (pk.includes('|裸体|') || pk.includes('|nude|')) delete resolvedFrozenPortraits[pk];
          }
        }
        resolvedRevision = deferred.revision || resolvedRevision;
        sceneBgmTrackId = deferred.frozenTrack || '';
        resolvedSteps = sanitizeStepCgs(deferred.steps, resolvedFrozenCgs);
        resolvedBranches = deferred.branches || {};
        resolvedSource = opts.syntheticChar ? 'deferred_orphan' : 'deferred';
        resumeIdx = Number.isFinite(deferred.resumeIndex) ? Math.max(0, Math.min(deferred.resumeIndex, resolvedSteps.length - 1)) : 0;
      } else if (canUseCachedScene) {
        const cInfo = resolveSceneCostumeInfo(charId, {
          roomId,
          encounterId,
          costumeId: cachedScene.costumeId || '',
          costume: cachedScene.costume || expectedCostume,
        });
        resolvedCostume = cInfo.costumeLabel;
        resolvedCostumeId = cInfo.costumeId;
        resolvedSteps = sanitizeStepCgs(cachedScene.steps);
        resolvedBranches = cachedScene.branches || {};
        resolvedSource = 'tail_cache';
      } else if (remotePreset) {
        const pInfo = resolveSceneCostumeInfo(charId, {
          roomId,
          encounterId,
          costumeId: remotePreset.costumeId || '',
          costume: remotePreset.costume || expectedCostume,
        });
        resolvedCostume = pInfo.costumeLabel;
        resolvedCostumeId = pInfo.costumeId;
        resolvedRevision = remotePreset.revision || resolvedRevision;
        sceneBgmTrackId = remotePreset.bgmTrackId || '';
        resolvedSteps = sanitizeStepCgs(remotePreset.steps);
        resolvedBranches = {};
        for (const [bk, bSteps] of Object.entries(remotePreset.branches || {})) {
          resolvedBranches[bk] = sanitizeStepCgs(bSteps);
        }
        resolvedSource = 'remote_preset';
      } else {
        // 尾块与远程固定预设均未命中时直接播放内置本地预设，不补发任何 API 请求
        resolvedSteps = parseScriptText(
          buildDemoScript({ charId, roomId, roommates, encounterId, costume: resolvedCostume }),
          charId,
        );
        resolvedBranches = {};
        resolvedSource = 'preset';
      }

      // 冻结本段演出所需的 CG 与立绘快照，确保后台热更新绝不影响正在播放或留待休息的段落
      const sceneCtx = {
        charId,
        roomId,
        encounterId: encounterId || '',
        costume: resolvedCostume,
        costumeId: resolvedCostumeId,
        roommateCostumes,
        roommateEncounters,
      };
      const snapshotSteps = (list) => {
        for (const s of list || []) {
          if (!s) continue;
          if (s.type === 'line' && s.charId) {
            const sCtx = resolveSpeakerCtx(s.charId, sceneCtx);
            const effInfo = resolveSceneCostumeInfo(s.charId, sCtx);
            const rawM = String(s.mood || '平静').trim();
            const normM = MOOD_ALIASES[rawM] || MOOD_ALIASES[rawM.toLowerCase()] || rawM || '平静';
            const pk = `${s.charId}|${effInfo.costumeId}|${normM}`;
            if (!resolvedFrozenPortraits[pk]) {
              const u = getPortraitUrl(s.charId, normM, sCtx);
              if (u) resolvedFrozenPortraits[pk] = u;
            }
          }
          const cgKey = s.effects?.cg;
          if (cgKey && cgKey !== 'clear' && cgKey !== 'none' && !resolvedFrozenCgs[cgKey]) {
            const cgObj = EVENT_CGS[cgKey];
            if (cgObj && cgObj.src && (cgObj.repo !== 'dlc' || isDlcAllowed())) {
              resolvedFrozenCgs[cgKey] = { id: cgObj.id, title: cgObj.title, repo: cgObj.repo || 'dlc', src: cgObj.src };
            }
          }
        }
      };
      snapshotSteps(resolvedSteps);
      for (const bList of Object.values(resolvedBranches || {})) snapshotSteps(bList);

      gal.open = true;
      gal.loading = false;
      gal.isMetaEgg = false;
      gal.itemDrop = null;
      gal.memorySaved = Boolean(roundInfo.memorizedActors?.has(actorKey || charId));
      gal.charId = charId;
      gal.actorKey = actorKey || charId;
      gal.encounterId = encounterId || '';
      gal.costume = resolvedCostume;
      gal.costumeId = resolvedCostumeId;
      gal.roomId = roomId;
      gal.sceneBgmTrackId = sceneBgmTrackId || '';
      gal.activeBgmTrackId = sceneBgmTrackId || '';
      gal.roommateCostumes = roommateCostumes;
      gal.roommateEncounters = roommateEncounters;
      gal.source = resolvedSource;
      gal.revision = resolvedRevision;
      gal.frozenCgs = resolvedFrozenCgs;
      gal.frozenPortraits = resolvedFrozenPortraits;
      gal.deferredKey = lockKey;
      gal.steps = resolvedSteps;
      gal.branches = resolvedBranches;
      gal.index = resumeIdx;
      gal.history = [];
      const firstStep = resolvedSteps[resumeIdx] || null;
      gal.lastPlayback = {
        chatKey: st.chatKey,
        floorKey: st.lastFloorKey || roundInfo.seed || '',
        charId,
        actorKey: gal.actorKey,
        roomId,
        encounterId: gal.encounterId,
        costume: gal.costume,
        costumeId: gal.costumeId,
        source: resolvedSource,
        revision: resolvedRevision,
        stepCount: resolvedSteps.length,
        firstStepType: firstStep?.type || '',
        firstSpeaker: firstStep?.type === 'line' ? firstStep.charId : (firstStep?.type === 'narration' ? 'narration' : ''),
      };

      // 只预载这段戏实际会用到的半身差分与 CG
      preloadImages(collectSceneAssetUrls(resolvedSteps, sceneCtx, resolvedBranches));

      const targetStageRoom = ROOM_DEFS[roomId] || null;
      if (targetStageRoom) {
        elStage.dataset.room = targetStageRoom.id;
        paintRoomBackground(targetStageRoom);
      }

      elStage.classList.add('is-gal');
      elPanHint?.classList.remove('show');
      updateStageCanvasSize(true);
      elBg.classList.add('gal-dim');
      syncBgBreatheState();
      elHotspots.style.display = 'none';
      elMinimap.style.display = 'none';
      $('lg-topbar').style.display = 'none';
      elGal.classList.remove('ui-hidden');
      elGal.classList.add('open');

      if (sceneBgmTrackId) bgm.syncSlot(sceneBgmTrackId);
      else if (targetStageRoom) bgm.syncRoom(targetStageRoom.id);

      updateSourceTagUI();
      updateDeferButtonUI();
      updateMemoryButtonUI();

      if (!deferred && !opts.historyReadOnly) {
        triggered.add(gal.actorKey);
      }
      renderStep(gal.steps[gal.index]);
    }

    function startItemDropGalgame(drop) {
      if (!drop) return;
      resetGalgameStage();
      const pose = getItemDropPose(drop.id);
      const roomId = pose.roomId || currentRoomId || 'living_room';
      const title = resolveDropText(drop.title, drop);
      const rawLines = Array.isArray(drop.narration) && drop.narration.length ? drop.narration : [`你发现了「${title}」。`];
      // 第一句先走发现剧情；从第二句（弯腰拎起/看清）起居中展示高清大图，如仅有一句则立即展示
      const revealIdx = rawLines.length >= 2 ? 1 : 0;
      const narrationSteps = rawLines.map((line, idx) => ({
        type: 'narration',
        text: resolveDropText(line, drop),
        ...(idx === revealIdx ? { revealDropProp: true } : {}),
      }));
      const takeLabel = resolveDropText(drop.takeLabel || '拿走', drop);
      const leaveLabel = resolveDropText(drop.leaveLabel || '无视', drop);
      const takeBranch = (drop.takeReply || [`你将「${title}」小心收进了背包。`]).map((line, idx) => ({
        type: 'narration',
        text: resolveDropText(line, drop),
        ...(idx === 0 ? { hideDropProp: true } : {}),
      }));
      const leaveBranch = (drop.leaveReply || [`你移开视线，装作没看见。`]).map((line, idx) => ({
        type: 'narration',
        text: resolveDropText(line, drop),
        ...(idx === 0 ? { hideDropProp: true } : {}),
      }));

      gal.open = true;
      gal.loading = false;
      gal.isMetaEgg = false;
      gal.itemDrop = drop;
      gal.committingChoice = false;
      gal.historyReadOnly = false;
      gal.charId = '';
      gal.actorKey = `drop:${drop.id}`;
      gal.encounterId = '';
      gal.costume = '常服';
      gal.roomId = roomId;
      gal.source = 'preset';
      gal.deferredKey = '';
      gal.steps = [
        ...narrationSteps,
        {
          type: 'choice',
          options: [
            { id: 'opt_leave', label: leaveLabel },
            { id: 'opt_take', label: takeLabel },
          ],
        },
      ];
      gal.branches = {
        opt_take: takeBranch,
        opt_leave: leaveBranch,
      };
      gal.index = 0;
      gal.history = [];

      elStage.classList.add('is-gal');
      elPanHint?.classList.remove('show');
      updateStageCanvasSize(true);
      elBg.classList.add('gal-dim');
      syncBgBreatheState();
      elHotspots.style.display = 'none';
      elMinimap.style.display = 'none';
      $('lg-topbar').style.display = 'none';
      elGal.classList.remove('ui-hidden');
      elGal.classList.add('open', 'is-drop-mode');

      if (elSourceTag) {
        elSourceTag.className = 'lg-source-tag is-deferred';
        elSourceTag.textContent = drop.category === 'panty'
          ? `✦ 房间彩蛋 · ${title}`
          : `✦ 发现物品 · ${title}`;
      }
      updateDeferButtonUI();
      updateMemoryButtonUI();

      // 预装载居中物品特写图（与立绘槽位一致居中，待短剧情推进到对应句时淡入展示）
      if (elSlotCenter) {
        elSlotCenter.className = 'lg-sprite-slot center is-drop-prop';
        elSlotCenter.classList.add('is-drop-prop');
        elSlotCenter.classList.remove('visible');
        const fbSvg = makeItemDropFallbackSvg(drop);
        elSlotCenter.innerHTML = `<img alt="${escapeBubbleHtml(title)}" decoding="async" draggable="false" />`;
        const propImg = elSlotCenter.querySelector('img');
        if (propImg) {
          propImg.onerror = () => { if (propImg.src !== fbSvg) propImg.src = fbSvg; };
          applyCachedImg(propImg, drop.src || fbSvg, { priority: true });
        }
      }

      renderStep(gal.steps[0]);
    }

    async function startMetaEggGalgame() {
      const roundInfo = getRoundInfo();
      const metaEgg = roundInfo.metaEgg;
      const wasIntercepted = Boolean(metaEgg?.exitIntercepted);
      const isFirstVisit = Boolean(!config?.metaEggPresetDone || metaEgg?.isFirstPreset);
      const st = ensureChatTheaterState();
      const expectedFloor = st.lastFloorKey || roundInfo.seed || '';
      const cachedMetaScene = !isFirstVisit
        && st.metaScene
        && st.metaScene.chatKey === st.chatKey
        && (!st.metaScene.floorKey || !expectedFloor || st.metaScene.floorKey === expectedFloor || st.metaScene.floorKey === roundInfo.seed)
        && Array.isArray(st.metaScene.steps)
        && st.metaScene.steps.length > 0
        ? st.metaScene
        : null;

      resetGalgameStage();
      const mySession = gal.sessionId;
      gal.open = true;
      gal.loading = !cachedMetaScene && !(isFirstVisit && Array.isArray(metaEgg?.presetSteps) && metaEgg.presetSteps.length);
      gal.isMetaEgg = true;
      gal.itemDrop = null;
      gal.charId = '';
      gal.actorKey = '__meta_egg__';
      gal.memorySaved = Boolean(roundInfo.memorizedActors?.has(gal.actorKey));
      gal.encounterId = '';
      gal.costume = '常服';
      gal.roomId = 'living_room';
      gal.source = cachedMetaScene ? 'tail_cache' : 'preset';
      gal.deferredKey = '';
      gal.steps = [];
      gal.branches = {};
      gal.index = 0;
      gal.history = [];

      // 演出期间临时篡改宿主标签页标题，退出时自动还原
      try {
        if (gal.savedHostTitle === null && typeof HOST_WIN.document?.title === 'string') {
          gal.savedHostTitle = HOST_WIN.document.title;
          HOST_WIN.document.title = '客厅里好像多了个人';
        }
      } catch {}

      elStage.classList.add('is-gal');
      elPanHint?.classList.remove('show');
      updateStageCanvasSize(true);
      elBg.classList.add('gal-dim');
      syncBgBreatheState();
      elHotspots.style.display = 'none';
      elMinimap.style.display = 'none';
      $('lg-topbar').style.display = 'none';
      elGal.classList.remove('ui-hidden');
      elGal.classList.add('open');
      bgm.syncSlot('meta_egg');
      if (elSourceTag) {
        elSourceTag.className = cachedMetaScene ? 'lg-source-tag' : 'lg-source-tag is-deferred';
        elSourceTag.textContent = cachedMetaScene
          ? '✦ 信号串线 · 主模型实时尾块'
          : (isFirstVisit ? '✦ 信号串线 · 初次连线' : '✦ 信号串线 · 上下文续聊');
      }
      updateDeferButtonUI();
      updateMemoryButtonUI();

      let steps = [];
      if (cachedMetaScene) {
        steps = cachedMetaScene.steps;
      } else if (isFirstVisit && Array.isArray(metaEgg?.presetSteps) && metaEgg.presetSteps.length) {
        steps = metaEgg.presetSteps;
      } else {
        const meta = await collectMetaEnvironment();
        if (!gal.open || gal.sessionId !== mySession) return;
        steps = isFirstVisit
          ? buildMetaEggSteps(meta, { wasIntercepted })
          : buildMetaEggFollowupSteps(meta, buildContextBrief(), { wasIntercepted });
      }
      gal.loading = false;
      gal.steps = steps;
      gal.index = 0;
      if (metaEgg) {
        metaEgg.triggered = true;
        if (isFirstVisit) {
          metaEgg.isFirstPreset = true;
          metaEgg.presetSteps = steps;
        }
      }
      if (!config.metaEggPresetDone) {
        config.metaEggPresetDone = true;
        saveConfig(config);
      }
      onStateChanged?.();

      preloadImages(META_EGG_CANDIDATES.flatMap((c) => [resolveMetaCandidateSprite(c, 0), resolveMetaCandidateSprite(c, 1)]));
      renderStep(gal.steps[0]);
    }

    function restoreMetaHostTitle() {
      if (gal.savedHostTitle !== null) {
        try { HOST_WIN.document.title = gal.savedHostTitle; } catch {}
        gal.savedHostTitle = null;
      }
    }

    function closeGalgame() {
      gal.open = false;
      gal.loading = false;
      gal.isMetaEgg = false;
      gal.itemDrop = null;
      gal.historyReadOnly = false;
      gal.historyFloorNumber = 0;
      gal.syntheticChar = null;
      gal.sceneBgmTrackId = '';
      gal.activeBgmTrackId = '';
      restoreMetaHostTitle();
      resetGalgameStage();
      elStage.classList.remove('is-gal');
      elGal.classList.remove('open', 'ui-hidden');
      elBg.classList.remove('gal-dim');
      elHotspots.style.display = '';
      elMinimap.style.display = '';
      $('lg-topbar').style.display = '';
      const prevSfwRev = runtimeContentState.sfwRevision;
      const prevDlcRev = runtimeContentState.dlcRevision;
      if (flushPendingContentUpdate()) {
        onStateChanged?.();
        if (runtimeContentState.sfwRevision !== prevSfwRev || runtimeContentState.dlcRevision !== prevDlcRev) {
          showToast(`已切换至内容版本 ${runtimeContentState.sfwRevision}`);
        }
      }
      renderRoom(ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room', false);
      bgm.syncRoom(ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room');
    }

    // 探索大图按住拖动 + 双指缩放 + 滚轮缩放（自动区分拖拽与轻触点击）
    (() => {
      const pointers = new Map();
      let singleDrag = null;
      let pinchStart = null;

      elStage.addEventListener('dragstart', (ev) => {
        ev.preventDefault();
      });

      elStage.addEventListener('click', (ev) => {
        if (Date.now() < panState.suppressClickUntil) {
          ev.stopPropagation();
          ev.preventDefault();
        }
      }, true);

      elStage.addEventListener('pointerdown', (ev) => {
        if (gal.open || calibrating) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        if (ev.pointerType === 'mouse' && !ev.target?.closest?.('button, a, input, select, textarea')) {
          ev.preventDefault();
        }
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (pointers.size === 1) {
          singleDrag = {
            id: ev.pointerId,
            startX: ev.clientX,
            startY: ev.clientY,
            origPanX: panState.x,
            origPanY: panState.y,
            moved: false,
          };
          pinchStart = null;
        } else if (pointers.size === 2) {
          const [p1, p2] = [...pointers.values()];
          pinchStart = {
            dist: Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y)),
            zoom: panState.extraZoom,
          };
          singleDrag = null;
          elStage.classList.add('panning');
        }
      });

      const onPointerMove = (ev) => {
        if (!pointers.has(ev.pointerId) || gal.open || calibrating) return;
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

        if (pinchStart && pointers.size >= 2) {
          const [p1, p2] = [...pointers.values()];
          const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
          panState.extraZoom = Math.min(1.8, Math.max(1.0, pinchStart.zoom * (dist / pinchStart.dist)));
          panState.suppressClickUntil = Date.now() + 300;
          updateStageCanvasSize(false);
          return;
        }

        if (singleDrag && singleDrag.id === ev.pointerId) {
          const rawDx = ev.clientX - singleDrag.startX;
          const rawDy = ev.clientY - singleDrag.startY;
          if (!singleDrag.moved && Math.hypot(rawDx, rawDy) < 6) return;
          if (!singleDrag.moved) {
            singleDrag.moved = true;
            elStage.classList.add('panning');
            elPanHint?.classList.remove('show');
            try { elStage.setPointerCapture?.(ev.pointerId); } catch {}
          }
          const rotated = elApp?.classList?.contains('lg-force-landscape');
          const dx = rotated ? rawDy : rawDx;
          const dy = rotated ? -rawDx : rawDy;
          panState.x = singleDrag.origPanX + dx;
          panState.y = singleDrag.origPanY + dy;
          applyPanTransform();
        }
      };

      const endPointer = (ev) => {
        if (!pointers.has(ev.pointerId)) return;
        pointers.delete(ev.pointerId);
        if (singleDrag && singleDrag.id === ev.pointerId) {
          if (singleDrag.moved) {
            panState.suppressClickUntil = Date.now() + 260;
          }
          singleDrag = null;
        }
        if (pointers.size < 2) pinchStart = null;
        if (pointers.size === 0) {
          elStage.classList.remove('panning');
        }
      };
      const resetAllPointers = () => {
        pointers.clear();
        singleDrag = null;
        pinchStart = null;
        elStage.classList.remove('panning');
      };
      elStage.addEventListener('pointermove', onPointerMove);
      elStage.addEventListener('pointerup', endPointer);
      elStage.addEventListener('pointercancel', endPointer);
      view.addEventListener?.('pointermove', onPointerMove);
      view.addEventListener?.('pointerup', endPointer);
      view.addEventListener?.('pointercancel', endPointer);
      view.addEventListener?.('blur', resetAllPointers);

      // 底部房间导航条：支持手机触控（含强制横屏 90° 旋转坐标）与鼠标左右拖拽 + 滚轮横向滚动
      if (elMinimap) {
        const minimapDrag = {
          activeId: null,
          startX: 0,
          startY: 0,
          startScroll: 0,
          moved: false,
          suppressClickUntil: 0,
        };
        const isMinimapScrollable = () => (elMinimap.scrollWidth - elMinimap.clientWidth) > 2;
        elMinimap.addEventListener('dragstart', (ev) => ev.preventDefault());
        elMinimap.addEventListener('click', (ev) => {
          if (Date.now() < minimapDrag.suppressClickUntil) {
            ev.stopPropagation();
            ev.preventDefault();
          }
        }, true);
        elMinimap.addEventListener('pointerdown', (ev) => {
          if (ev.pointerType === 'mouse' && ev.button !== 0) return;
          if (!isMinimapScrollable()) return;
          minimapDrag.activeId = ev.pointerId;
          minimapDrag.startX = ev.clientX;
          minimapDrag.startY = ev.clientY;
          minimapDrag.startScroll = elMinimap.scrollLeft || 0;
          minimapDrag.moved = false;
        });
        const onMinimapPointerMove = (ev) => {
          if (minimapDrag.activeId !== ev.pointerId) return;
          const rawDx = ev.clientX - minimapDrag.startX;
          const rawDy = ev.clientY - minimapDrag.startY;
          const rotated = elApp?.classList?.contains('lg-force-landscape');
          const delta = rotated ? rawDy : rawDx;
          if (!minimapDrag.moved && Math.abs(delta) < 5) return;
          if (!minimapDrag.moved) {
            minimapDrag.moved = true;
            elMinimap.classList.add('dragging');
            try { elMinimap.setPointerCapture?.(ev.pointerId); } catch {}
          }
          ev.preventDefault?.();
          elMinimap.scrollLeft = minimapDrag.startScroll - delta;
        };
        const endMinimapPointer = (ev) => {
          if (minimapDrag.activeId !== ev.pointerId) return;
          if (minimapDrag.moved) {
            minimapDrag.suppressClickUntil = Date.now() + 260;
          }
          minimapDrag.activeId = null;
          minimapDrag.moved = false;
          elMinimap.classList.remove('dragging');
          try { elMinimap.releasePointerCapture?.(ev.pointerId); } catch {}
        };
        const resetMinimapDrag = () => {
          minimapDrag.activeId = null;
          minimapDrag.moved = false;
          elMinimap.classList.remove('dragging');
        };
        elMinimap.addEventListener('pointermove', onMinimapPointerMove);
        elMinimap.addEventListener('pointerup', endMinimapPointer);
        elMinimap.addEventListener('pointercancel', endMinimapPointer);
        view.addEventListener?.('pointermove', onMinimapPointerMove);
        view.addEventListener?.('pointerup', endMinimapPointer);
        view.addEventListener?.('pointercancel', endMinimapPointer);
        view.addEventListener?.('blur', resetMinimapDrag);
        elMinimap.addEventListener('wheel', (ev) => {
          if (!isMinimapScrollable()) return;
          const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
          if (!delta) return;
          ev.preventDefault();
          elMinimap.scrollLeft += delta;
        }, { passive: false });
      }
      elStage.addEventListener('wheel', (ev) => {
        if (gal.open || calibrating) return;
        ev.preventDefault();
        const step = ev.deltaY < 0 ? 0.08 : -0.08;
        panState.extraZoom = Math.min(1.8, Math.max(1.0, panState.extraZoom + step));
        updateStageCanvasSize(false);
      }, { passive: false });
    })();

    // 绑定演出交互事件：点击屏幕任意非按钮区域均可推进下一句
    elGal.addEventListener('click', (e) => {
      if (!gal.open) return;
      const target = e?.target;
      if (target && typeof target.closest === 'function') {
        if (target.closest('.lg-gal-tools, .lg-choices, .lg-unhide-hint, button, a, input, select, textarea')) return;
      }
      if (elGalMenu && !elGalMenu.hidden) {
        setGalMenuOpen(false);
        return;
      }
      if (elGal.classList.contains('ui-hidden')) {
        elGal.classList.remove('ui-hidden');
        return;
      }
      advanceStep();
    });
    if (btnGalMore && elGalMenu) {
      btnGalMore.addEventListener('click', (e) => {
        e.stopPropagation();
        setGalMenuOpen(elGalMenu.hidden);
      });
      doc.addEventListener('click', (e) => {
        if (!elGalMenu.hidden && elMoreWrap && !elMoreWrap.contains(e.target)) {
          setGalMenuOpen(false);
        }
      });
    }
    doc.addEventListener('keydown', (e) => {
      if (!gal.open) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setGalMenuOpen(false);
        advanceStep();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setGalMenuOpen(false);
        elGal.classList.toggle('ui-hidden');
      } else if (e.key === 'Escape') {
        if (elGalMenu && !elGalMenu.hidden) setGalMenuOpen(false);
        else if (elGal.classList.contains('ui-hidden')) elGal.classList.remove('ui-hidden');
        else closeGalgame();
      }
    });

    // 通用可视化微调事件（支持拖拽、缩放、跨房间移动与一键复制全部坐标）
    btnCalibrate.addEventListener('click', () => {
      setCalibrating(!calibrating);
      if (calibrating) showToast('拖动门、箭头或小人；用底部导航换房，完成后点【保存锁定】');
    });
    elCalScale.addEventListener('input', () => {
      if (!calHandles.get(selectedCalKey)?.actor) return;
      setPoseByKey(selectedCalKey, { scale: Number(elCalScale.value) });
      updateCalDisplay();
    });
    elCalRoom.addEventListener('change', () => {
      if (!calHandles.get(selectedCalKey)?.actor || selectedCalKey === 'gemini_bed' || selectedCalKey === 'meta_egg') return;
      const targetRoom = elCalRoom.value;
      if (!ROOM_DEFS[targetRoom]) return;
      setPoseByKey(selectedCalKey, { roomId: targetRoom });
      saveConfig(config);
      renderRoom(targetRoom, false, true);
      showToast(`已将「${ENCOUNTER_MAP[selectedCalKey]?.shortLabel || selectedCalKey}」移至 ${ROOM_DEFS[targetRoom].name}`);
    });
    $('btn-cal-reset').addEventListener('click', () => {
      const handle = calHandles.get(selectedCalKey);
      if (!handle) return;
      if (handle.exit) {
        delete config.exitPoses[handle.exitKey];
        updateCalDisplay();
        showToast(`已重置「${handle.exit.label}」，点【保存锁定】生效`);
        return;
      }
      if (selectedCalKey === 'gemini_bed') {
        config.bedPose = { x: 45.5, y: 48.3, scale: 0.74 };
        saveConfig(config);
        updateCalDisplay();
        showToast('已重置哈基米软垫坐姿为默认位置');
      } else if (selectedCalKey === 'meta_egg') {
        config.metaEggPose = { ...META_EGG_POSE };
        saveConfig(config);
        updateCalDisplay();
        showToast('已重置信号串线全身立绘为默认位置');
      } else if (ENCOUNTER_MAP[selectedCalKey]) {
        const enc = ENCOUNTER_MAP[selectedCalKey];
        delete config.spritePoses[selectedCalKey];
        saveConfig(config);
        renderRoom(enc.defaultPose.roomId, false, true);
        showToast(`已重置「${enc.shortLabel}」为默认位置`);
      }
    });
    $('btn-cal-copy').addEventListener('click', async () => {
      if (calHandles.get(selectedCalKey)?.exit) {
        const entries = Object.values(ROOM_DEFS).flatMap((room) => room.exits.map((exit) => {
          const pose = getExitPose(room.id, exit);
          return [ getExitCalibrationKey(room.id, exit), { x: pose?.x ?? exit.x, y: pose?.y ?? exit.y, ...(pose ? {} : { basis: 'viewport' }) } ];
        }));
        const summary = JSON.stringify(Object.fromEntries(entries), null, 2);
        try {
          await HOST_WIN.navigator.clipboard.writeText(summary);
          showToast(`已复制 ${entries.length} 个按钮的坐标`);
        } catch {
          HOST_WIN.prompt('请复制全部按钮坐标：', summary);
        }
        return;
      }
      if (String(selectedCalKey || '').startsWith('drop:')) {
        const drops = getAllItemDrops();
        const summary = drops.map((dp) => {
          const p = getItemDropPose(dp.id);
          return `${dp.title}(${dp.id}): 房间=${ROOM_DEFS[p.roomId]?.name || p.roomId}(${p.roomId}), x=${p.x}, y=${p.y}, scale=${p.scale}`;
        }).join('\n');
        try {
          await HOST_WIN.navigator.clipboard.writeText(summary);
          showToast(`已复制 ${drops.length} 个彩蛋物品坐标`);
        } catch {
          HOST_WIN.prompt('请复制彩蛋物品坐标：', summary);
        }
        return;
      }
      if (selectedCalKey === 'meta_egg') {
        const p = getMetaEggPose();
        const summary = `信号串线全身(meta_egg): 房间=茶话客厅(living_room), x=${p.x}, y=${p.y}, scale=${p.scale}`;
        try {
          await HOST_WIN.navigator.clipboard.writeText(summary);
          showToast('已复制信号串线全身立绘坐标');
        } catch {
          HOST_WIN.prompt('请复制信号串线全身立绘坐标：', summary);
        }
        return;
      }
      const encounters = ENCOUNTERS_BY_CHAR[calHandles.get(selectedCalKey)?.actor?.charId] || DEEPSEEK_ENCOUNTERS;
      const summary = encounters.map((enc) => {
        const p = getEncounterPose(enc.id);
        return `${enc.shortLabel}(${enc.id}): 房间=${ROOM_DEFS[p.roomId]?.name || p.roomId}(${p.roomId}), x=${p.x}, y=${p.y}, scale=${p.scale}`;
      }).join('\n');
      try {
        await HOST_WIN.navigator.clipboard.writeText(summary);
        showToast(`已复制 ${encounters.length} 套立绘的坐标`);
      } catch {
        HOST_WIN.prompt(`请复制下面 ${encounters.length} 套立绘的坐标：`, summary);
      }
    });
    $('btn-cal-done').addEventListener('click', () => {
      saveConfig(config);
      setCalibrating(false);
      showToast('已保存并锁定按钮和小人的位置');
    });

    btnAuto.addEventListener('click', () => {
      gal.autoPlay = !gal.autoPlay;
      btnAuto.classList.toggle('on', gal.autoPlay);
      btnAuto.textContent = gal.autoPlay ? '自动 · 开' : '自动';
      setGalMenuOpen(false);
      showToast(gal.autoPlay ? '已开启自动推进' : '已关闭自动推进');
      if (gal.autoPlay && gal.typingDone) advanceStep();
    });

    $('btn-hide-ui').addEventListener('click', () => {
      setGalMenuOpen(false);
      elGal.classList.add('ui-hidden');
    });
    $('btn-unhide').addEventListener('click', () => elGal.classList.remove('ui-hidden'));
    $('btn-exit-gal').addEventListener('click', closeGalgame);
    $('btn-regen').addEventListener('click', () => {
      if (!gal.steps.length) return;
      resetGalgameStage();
      gal.index = 0;
      gal.history = [];
      gal.activeBgmTrackId = gal.sceneBgmTrackId || '';
      if (gal.isMetaEgg) bgm.syncSlot('meta_egg');
      else if (gal.sceneBgmTrackId) bgm.syncSlot(gal.sceneBgmTrackId);
      else if (gal.roomId && ROOM_DEFS[gal.roomId]) bgm.syncRoom(gal.roomId);
      updateSourceTagUI();
      updateDeferButtonUI();
      renderStep(gal.steps[0]);
      showToast('已从头重看本段小剧场（未消耗请求）');
    });

    if (btnDeferRest) {
      btnDeferRest.addEventListener('click', () => {
        setGalMenuOpen(false);
        if (gal.historyReadOnly) {
          showToast('往期回忆模式为只读回放，不修改当前「留待休息」状态');
          return;
        }
        if (gal.isMetaEgg) {
          showToast('信号串线彩蛋无法锁定「留待休息」，听完就好啦~');
          return;
        }
        if (!gal.open || !gal.charId) return;
        const st = ensureChatTheaterState();
        const lockKey = gal.deferredKey || getLockKey(gal.charId, gal.actorKey);
        if (st.deferredRest?.[lockKey]) {
          delete st.deferredRest[lockKey];
          gal.source = st.scenes?.[gal.charId] ? 'tail_cache' : 'preset';
          saveTheaterState();
          updateDeferButtonUI();
          updateSourceTagUI();
          onStateChanged?.();
          showToast('已取消「留待休息」锁定，之后新回复可正常刷新该段落');
          return;
        }
        const actorNow = getActiveActors(getRoundInfo().placements).find((a) => a.actorKey === gal.actorKey || a.charId === gal.charId);
        const pose = gal.encounterId ? getEncounterPose(gal.encounterId) : null;
        const chMeta = getGalCharMeta(gal.charId);
        st.deferredRest[lockKey] = {
          lockKey,
          charId: gal.charId,
          charName: chMeta?.name || gal.charId,
          actorKey: gal.actorKey,
          encounterId: gal.encounterId,
          roomId: gal.roomId,
          roomName: ROOM_DEFS[gal.roomId]?.name || gal.roomId,
          costume: gal.costume,
          costumeId: gal.costumeId || 'normal',
          x: actorNow?.x ?? pose?.x ?? 50,
          y: actorNow?.y ?? pose?.y ?? 80,
          scale: actorNow?.scale ?? pose?.scale ?? 1,
          spotLabel: actorNow?.spotLabel || ROOM_DEFS[gal.roomId]?.name || '',
          anchor: actorNow?.anchor || null,
          bubble: actorNow?.bubble || '📌 留待休息',
          title: actorNow?.spotLabel || ROOM_DEFS[gal.roomId]?.name || '',
          steps: gal.steps,
          branches: gal.branches || {},
          revision: gal.revision || activeRegistry?.revisions?.sfw || 'builtin',
          frozenCgs: gal.frozenCgs || {},
          frozenPortraits: gal.frozenPortraits || {},
          frozenTrack: bgm.getState()?.desiredTrackId || getBgmSlotForRoom(gal.roomId),
          resumeIndex: Math.max(0, gal.index),
          lockedAt: Date.now(),
          floorKey: getRoundInfo().seed,
        };
        saveTheaterState();
        onStateChanged?.();
        showToast('已标记「留待休息」：本段剧情与站位已锁定，后续新回复不会覆盖');
        closeGalgame();
      });
    }

    $('btn-mem').addEventListener('click', () => {
      setGalMenuOpen(false);
      const roundInfo = getRoundInfo();
      if (!roundInfo.memorizedActors) roundInfo.memorizedActors = new Set();
      if (gal.memorySaved) {
        const cleared = clearLoungeMemoryFromChat();
        gal.memorySaved = false;
        roundInfo.memorizedActors.delete(gal.actorKey);
        updateMemoryButtonUI();
        showToast(cleared ? '已取消记入记忆（已清除聊天变量 aigirls_lounge_last_event）' : '已取消记入记忆');
        return;
      }
      const ch = CHARACTERS[gal.charId];
      const room = ROOM_DEFS[gal.roomId];
      const tail = gal.history.slice(-2).map((h) => `${h.who}:${h.text}`).join(' / ').slice(0, 140);
      const summary = gal.isMetaEgg
        ? `在茶话客厅撞见了未上线候补 AI 娘信号串线彩蛋：${tail}`
        : `在${room?.name || '云端茶话会'}与${ch?.name || 'AI娘'}闲聊互动：${tail}`;
      const saved = saveLoungeMemoryToChat(summary);
      gal.memorySaved = true;
      roundInfo.memorizedActors.add(gal.actorKey);
      updateMemoryButtonUI();
      if (saved) {
        showToast('已写入聊天变量 aigirls_lounge_last_event（再次点击可取消）');
      } else {
        showToast('预览模式已模拟记入记忆（再次点击可取消；在酒馆内会写入聊天变量）');
      }
    });

    // 往期小剧场弹窗（最近 5 层历史小剧场只读回放 + 孤立「留待休息」降级续看）
    const modalHistory = $('modal-history');
    const elHistoryList = $('history-floor-list');

    function getOrphanedDeferredLocks() {
      const st = ensureChatTheaterState();
      const out = [];
      for (const [lk, lock] of Object.entries(st.deferredRest || {})) {
        if (!lock || !Array.isArray(lock.steps) || !lock.steps.length) continue;
        const missingChar = !CHARACTERS[lock.charId];
        const missingRoom = !ROOM_DEFS[lock.roomId] || !isRoomUnlocked(lock.roomId);
        if (missingChar || missingRoom) {
          out.push({ lockKey: lk, lock });
        }
      }
      return out;
    }

    function updateHistoryBadge() {
      if (!btnFloorHistory) return;
      const st = ensureChatTheaterState();
      const floorCount = Array.isArray(st.floorHistory) ? st.floorHistory.length : 0;
      const orphanCount = getOrphanedDeferredLocks().length;
      btnFloorHistory.classList.toggle('has-items', floorCount > 0);
      btnFloorHistory.classList.toggle('has-orphan', orphanCount > 0);
      if (orphanCount > 0) {
        btnFloorHistory.textContent = floorCount > 0 ? `往期 ${floorCount} · 📌${orphanCount}` : `往期 · 📌${orphanCount}`;
        btnFloorHistory.title = `查看最近 5 层历史小剧场；另有 ${orphanCount} 段留待休息可在当前版本降级续看`;
      } else {
        btnFloorHistory.textContent = floorCount > 0 ? `往期 ${floorCount}` : '往期';
        btnFloorHistory.title = '查看最近 5 层历史小剧场';
      }
    }

    function startOrphanedDeferredGalgame(lockKey) {
      const st = ensureChatTheaterState();
      const lock = st.deferredRest?.[lockKey];
      if (!lock) return;
      modalHistory?.classList.remove('open');
      const syntheticChar = CHARACTERS[lock.charId] ? null : {
        id: lock.charId,
        name: lock.charName || lock.charId,
        color: '#a78bfa',
        glow: 'rgba(167, 139, 250, 0.45)',
        portraits: {},
      };
      startGalgame(lock.charId, lock.roomId || currentRoomId, lock.actorKey || lock.charId, lock.encounterId || '', lock.costumeId || lock.costume || 'normal', {
        explicitLockKey: lockKey,
        explicitDeferred: lock,
        syntheticChar,
      });
    }

    function startHistoryFloorScene(sceneItem, floorEntry) {
      if (!sceneItem || !Array.isArray(sceneItem.steps) || !sceneItem.steps.length) return;
      if ((sceneItem.costumeId === 'nude' || sceneItem.costume === '裸体') && !isDlcAllowed()) {
        showToast('需在设置中开启 NSFW 扩展素材库后方可回放该段剧情');
        return;
      }
      modalHistory?.classList.remove('open');
      const syntheticChar = CHARACTERS[sceneItem.charId] ? null : {
        id: sceneItem.charId,
        name: sceneItem.charName || sceneItem.charId,
        color: sceneItem.charColor || '#a78bfa',
        glow: 'rgba(167, 139, 250, 0.45)',
        portraits: {},
      };
      startGalgame(
        sceneItem.charId,
        ROOM_DEFS[sceneItem.roomId] ? sceneItem.roomId : currentRoomId,
        sceneItem.charId,
        sceneItem.encounterId || '',
        sceneItem.costumeId || sceneItem.costume || 'normal',
        {
          historyReadOnly: true,
          historyFloorNumber: floorEntry?.floorNumber || 1,
          historyScene: sceneItem,
          historyFloorEntry: floorEntry || null,
          syntheticChar,
        },
      );
    }

    function startHistoryMetaEggScene(metaScene, floorEntry) {
      if (!metaScene || !Array.isArray(metaScene.steps) || !metaScene.steps.length) return;
      modalHistory?.classList.remove('open');
      resetGalgameStage();
      gal.open = true;
      gal.loading = false;
      gal.isMetaEgg = true;
      gal.historyReadOnly = true;
      gal.historyFloorNumber = floorEntry?.floorNumber || 1;
      gal.charId = '';
      gal.actorKey = '__meta_egg__';
      gal.encounterId = '';
      gal.costume = '串线彩蛋';
      gal.costumeId = 'normal';
      gal.roomId = 'living_room';
      gal.sceneBgmTrackId = 'meta_egg';
      gal.activeBgmTrackId = 'meta_egg';
      gal.source = 'history';
      gal.deferredKey = '';
      gal.steps = metaScene.steps;
      gal.branches = {};
      gal.index = 0;
      gal.history = [];
      if (ROOM_DEFS.living_room) {
        elStage.dataset.room = 'living_room';
        paintRoomBackground(ROOM_DEFS.living_room);
      }
      elStage.classList.add('is-gal');
      elPanHint?.classList.remove('show');
      updateStageCanvasSize(true);
      elBg.classList.add('gal-dim');
      syncBgBreatheState();
      elHotspots.style.display = 'none';
      elMinimap.style.display = 'none';
      $('lg-topbar').style.display = 'none';
      elGal.classList.remove('ui-hidden');
      elGal.classList.add('open');
      bgm.syncSlot('meta_egg');
      updateSourceTagUI();
      updateDeferButtonUI();
      updateMemoryButtonUI();
      preloadImages(META_EGG_CANDIDATES.flatMap((c) => [resolveMetaCandidateSprite(c, 0), resolveMetaCandidateSprite(c, 1)]));
      renderStep(gal.steps[0]);
    }

    function renderHistoryModal() {
      if (!elHistoryList) return;
      elHistoryList.innerHTML = '';
      const st = ensureChatTheaterState();
      const orphans = getOrphanedDeferredLocks();
      for (const { lockKey, lock } of orphans) {
        const box = doc.createElement('div');
        box.className = 'lg-history-floor is-orphan';
        const hd = doc.createElement('div');
        hd.className = 'lg-history-floor-hd';
        const title = doc.createElement('span');
        title.textContent = `📌 留待休息 · 版本切换降级续看（${lock.revision || '历史版本'}）`;
        hd.appendChild(title);
        const cards = doc.createElement('div');
        cards.className = 'lg-history-cards';
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'lg-history-card';
        btn.textContent = `${lock.charName || lock.charId} · ${lock.roomName || lock.roomId || '未知房间'}（续看）`;
        btn.addEventListener('click', () => startOrphanedDeferredGalgame(lockKey));
        cards.appendChild(btn);
        box.appendChild(hd);
        box.appendChild(cards);
        elHistoryList.appendChild(box);
      }

      const list = sanitizeFloorHistoryList(st.floorHistory);
      if (!list.length && !orphans.length) {
        const empty = doc.createElement('div');
        empty.className = 'lg-log-item';
        empty.textContent = '最近 5 层暂未检测到带小剧场尾块的 AI 回复（生成新回复或开启往期聊天后自动收录）。';
        elHistoryList.appendChild(empty);
        return;
      }

      for (const entry of list) {
        const box = doc.createElement('div');
        box.className = 'lg-history-floor';
        const hd = doc.createElement('div');
        hd.className = 'lg-history-floor-hd';
        const left = doc.createElement('span');
        left.textContent = `第 ${entry.floorNumber} 楼${entry.swipeId > 0 ? ` · Swipe #${entry.swipeId + 1}` : ''}`;
        const right = doc.createElement('span');
        right.style.cssText = 'font-size:11px;color:rgba(216,180,254,0.7);font-weight:500;';
        right.textContent = entry.scenes.length ? `${entry.scenes.length} 段小剧场` : '信号串线';
        hd.appendChild(left);
        hd.appendChild(right);
        box.appendChild(hd);

        if (entry.previewText) {
          const snip = doc.createElement('div');
          snip.className = 'lg-history-snippet';
          snip.textContent = entry.previewText;
          box.appendChild(snip);
        }

        const cards = doc.createElement('div');
        cards.className = 'lg-history-cards';
        for (const sc of entry.scenes) {
          const dlcBlocked = (sc.costumeId === 'nude' || sc.costume === '裸体') && !isDlcAllowed();
          const cBtn = doc.createElement('button');
          cBtn.type = 'button';
          cBtn.className = 'lg-history-card';
          const color = CHARACTERS[sc.charId]?.color || sc.charColor || '#a78bfa';
          cBtn.style.setProperty('--card-accent', color);
          const dot = doc.createElement('span');
          dot.className = 'lg-history-dot';
          dot.style.background = color;
          const lbl = doc.createElement('span');
          const cName = getCharDisplayName(sc.charId) || sc.charName || sc.charId;
          const rName = ROOM_DEFS[sc.roomId]?.name || sc.roomName || sc.roomId || '';
          lbl.textContent = dlcBlocked
            ? `${cName} · ${rName}（需开启 DLC）`
            : `${cName} · ${rName}${sc.bubble ? ` · ${sc.bubble}` : ''}`;
          if (dlcBlocked) cBtn.disabled = true;
          cBtn.appendChild(dot);
          cBtn.appendChild(lbl);
          cBtn.addEventListener('click', () => startHistoryFloorScene(sc, entry));
          cards.appendChild(cBtn);
        }
        if (entry.metaScene) {
          const mBtn = doc.createElement('button');
          mBtn.type = 'button';
          mBtn.className = 'lg-history-card';
          mBtn.textContent = '✦ 信号串线彩蛋（回放）';
          mBtn.addEventListener('click', () => startHistoryMetaEggScene(entry.metaScene, entry));
          cards.appendChild(mBtn);
        }
        box.appendChild(cards);
        elHistoryList.appendChild(box);
      }
    }

    btnFloorHistory?.addEventListener('click', () => {
      renderHistoryModal();
      modalHistory?.classList.add('open');
    });
    $('btn-close-history')?.addEventListener('click', () => modalHistory?.classList.remove('open'));
    modalHistory?.addEventListener('click', (e) => { if (e.target === modalHistory) modalHistory.classList.remove('open'); });

    // LOG 弹窗
    const modalLog = $('modal-log');
    $('btn-log').addEventListener('click', () => {
      setGalMenuOpen(false);
      const list = $('log-list');
      list.innerHTML = gal.history.length
        ? gal.history.map((h) => `<div class="lg-log-item"><div class="lg-log-who">${escapeBubbleHtml(h.who)}</div><div class="lg-log-text">${escapeBubbleHtml(h.text)}</div></div>`).join('')
        : '<div class="lg-log-item">暂无对话记录</div>';
      modalLog.classList.add('open');
    });
    $('btn-close-log').addEventListener('click', () => modalLog.classList.remove('open'));
    modalLog.addEventListener('click', (e) => { if (e.target === modalLog) modalLog.classList.remove('open'); });

    // 设置弹窗 + 本地持久化缓存管理
    const modalSettings = $('modal-settings');
    let precacheAbort = null;

    function formatCacheBytes(bytes) {
      const n = Number(bytes) || 0;
      if (n < 1024) return `${n} B`;
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
      return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    }

    async function refreshCacheStatsUI() {
      const infoEl = $('cfg-cache-info');
      if (!infoEl) return;
      if (!assetCache.isSupported()) {
        infoEl.textContent = '本地缓存：当前浏览器环境不支持 IndexedDB（已自动降级为直连）';
        return;
      }
      const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
      if (mode === 'local') {
        infoEl.textContent = '本地缓存：当前为本地目录模式，无需额外缓存';
        return;
      }
      const st = await assetCache.getStats();
      infoEl.textContent = `本地缓存：已存 ${st.totalCount} 项 · ${formatCacheBytes(st.totalBytes)}（图片 ${st.imageCount} / BGM ${st.audioCount}）`;
    }

    function collectPrecacheImageUrls() {
      const urls = new Set();
      const { w, h } = getStageViewportSize();
      const useMobile = Boolean(compactView.matches || w <= 1024 || h <= 540);
      for (const rid of getAllRoomOrder()) {
        const cands = roomBgCandidates(rid, useMobile);
        if (cands[0]) urls.add(cands[0]);
      }
      for (const enc of Object.values(ENCOUNTER_MAP)) {
        if (enc?.src) urls.add(enc.src);
      }
      for (const cid of getAllCharIds()) {
        const cmap = activeRegistry?.costumesByChar?.[cid];
        const costumeKeys = cmap ? Object.keys(cmap) : (isDlcAllowed() ? COSTUME_LIST : ['常服', '睡衣']);
        for (const costume of costumeKeys) {
          const map = getStageCostumeMap(cid, costume);
          if (!map) continue;
          for (const item of Object.values(map)) {
            const u = resolveManifestItemUrl(item, '');
            if (u) urls.add(u);
          }
        }
      }
      for (const cg of Object.values(EVENT_CGS)) {
        if (cg?.src && (cg.repo !== 'dlc' || isDlcAllowed())) urls.add(cg.src);
      }
      const fabOrbUrl = resolveAsset('fab_orb');
      if (fabOrbUrl) urls.add(fabOrbUrl);
      return [...urls];
    }

    function setPrecacheButtonsBusy(busy) {
      if ($('btn-precache-images')) $('btn-precache-images').disabled = busy;
      if ($('btn-precache-bgm')) $('btn-precache-bgm').disabled = busy;
      if ($('btn-precache-stop')) $('btn-precache-stop').hidden = !busy;
    }

    async function runManualPrecache(kind) {
      if (precacheAbort) return;
      if (!assetCache.isSupported()) {
        showToast('当前环境不支持 IndexedDB 缓存');
        return;
      }
      if (config.assetMode === 'local') {
        showToast('当前为本地文件模式，无需网络缓存');
        return;
      }
      if (config.enableAssetCache === false) {
        config.enableAssetCache = true;
        if ($('cfg-enableAssetCache')) $('cfg-enableAssetCache').checked = true;
        saveConfig(config);
      }

      const trackKeys = Object.keys(activeRegistry?.bgmTracks || BGM_SLOT_META);
      const urls = kind === 'audio'
        ? trackKeys.map((slot) => resolveBgmUrl(slot)).filter(Boolean)
        : collectPrecacheImageUrls();
      if (!urls.length) {
        showToast('暂无可缓存的素材');
        return;
      }

      const ctrl = typeof AbortController === 'function' ? new AbortController() : { aborted: false, abort() { this.aborted = true; }, signal: null };
      precacheAbort = ctrl;
      setPrecacheButtonsBusy(true);
      const progEl = $('cfg-cache-progress');
      if (progEl) {
        progEl.hidden = false;
        progEl.textContent = `准备缓存 ${urls.length} 项…`;
      }

      let cursor = 0;
      let done = 0;
      let hits = 0;
      let downloaded = 0;
      let failed = 0;
      const concurrency = kind === 'audio' ? 1 : 2;
      const isCancelled = () => Boolean(ctrl.signal?.aborted || ctrl.aborted);

      const worker = async () => {
        while (!isCancelled()) {
          const idx = cursor++;
          if (idx >= urls.length) break;
          const u = urls[idx];
          try {
            const res = await assetCache.ensureCached(u, { kind, signal: ctrl.signal || null });
            if (res.status === 'hit') hits += 1;
            else if (res.status === 'downloaded') downloaded += 1;
          } catch {
            if (!isCancelled()) failed += 1;
          }
          done += 1;
          if (progEl) {
            progEl.textContent = `正在缓存${kind === 'audio' ? ' BGM ' : '图片 '}${done}/${urls.length}（已跳过 ${hits}，新增 ${downloaded}${failed ? `，失败 ${failed}` : ''}）…`;
          }
          // 轻微让出主线程与网络片刻，避免手机发热卡顿
          if (!isCancelled()) await new Promise((r) => setTimeout(r, 35));
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
      const stopped = isCancelled();
      precacheAbort = null;
      setPrecacheButtonsBusy(false);
      if (progEl) {
        progEl.textContent = stopped
          ? `已停止：完成 ${done}/${urls.length}（新增 ${downloaded}，跳过 ${hits}）`
          : `缓存完成：共 ${urls.length} 项（新增 ${downloaded}，已存在 ${hits}${failed ? `，失败 ${failed}` : ''}）`;
      }
      await refreshCacheStatsUI();
      showToast(stopped ? '已停止缓存' : `缓存完成：新增 ${downloaded} 项`);
    }

    function populateRevisionSelect(selEl, curPin, revisions) {
      if (!selEl) return;
      selEl.innerHTML = '';
      const autoOpt = doc.createElement('option');
      autoOpt.value = '';
      autoOpt.textContent = '跟随最新（自动）';
      selEl.appendChild(autoOpt);
      let matched = !curPin;
      for (const item of revisions || []) {
        if (!item?.revision) continue;
        if (item.revision === curPin) matched = true;
        const opt = doc.createElement('option');
        opt.value = item.revision;
        const apiWarn = item.minEngineApi > ENGINE_API ? ` [需 API≥${item.minEngineApi}]` : '';
        opt.textContent = `${item.label || item.revision}${apiWarn}`;
        selEl.appendChild(opt);
      }
      if (curPin && !matched) {
        const customOpt = doc.createElement('option');
        customOpt.value = curPin;
        customOpt.textContent = `手动指定：${curPin}`;
        selEl.appendChild(customOpt);
      }
      selEl.value = curPin || '';
    }

    function updateContentStatusUI() {
      const infoEl = $('cfg-content-info');
      const dlcInfoEl = $('cfg-dlc-content-info');
      const selEl = $('cfg-contentRevisionSelect');
      const inpEl = $('cfg-contentRevision');
      const dlcSelEl = $('cfg-dlcContentRevisionSelect');
      const dlcInpEl = $('cfg-dlcContentRevision');
      const dlcWrapEl = $('cfg-dlc-revision-wrap');
      const srcLabel = { builtin: '内置', snapshot: '本地快照', remote: '远端最新', pinned: '已指定版本', disabled: '已关闭', error: '异常' };
      const rev = runtimeContentState.sfwRevision || 'builtin';
      const reqRev = runtimeContentState.requestedSfwRevision || config.contentRevision || 'auto';
      const srcTxt = srcLabel[runtimeContentState.sfwSource] || runtimeContentState.sfwSource;
      const chTxt = runtimeContentState.sfwChannelUsed && runtimeContentState.sfwChannelUsed !== 'none' ? runtimeContentState.sfwChannelUsed : '';
      const pendingTxt = runtimeContentState.pendingSfwRevision ? `｜待切换 ${runtimeContentState.pendingSfwRevision}` : '';
      const errTxt = runtimeContentState.sfwError ? `｜错误：${runtimeContentState.sfwError}` : '';
      const charCount = getAllCharIds().length;
      const floorCount = activeRegistry?.floorList?.length || 1;
      if (infoEl) {
        infoEl.textContent = `主库热更：请求 ${reqRev} → 生效 ${rev}（${srcTxt}${chTxt ? `/${chTxt}` : ''}｜角色 ${charCount} 人｜${floorCount}层｜API v${ENGINE_API}）${pendingTxt}${errTxt}`;
      }
      if (dlcInfoEl) {
        if (!isDlcAllowed()) {
          dlcInfoEl.textContent = 'DLC 热更：已关闭';
        } else {
          const dRev = runtimeContentState.dlcRevision || 'builtin';
          const dReq = runtimeContentState.requestedDlcRevision || config.dlcContentRevision || 'auto';
          const dSrc = srcLabel[runtimeContentState.dlcSource] || runtimeContentState.dlcSource;
          const dPend = runtimeContentState.pendingDlcRevision ? `｜待切换 ${runtimeContentState.pendingDlcRevision}` : '';
          const dErr = runtimeContentState.dlcError ? `｜错误：${runtimeContentState.dlcError}` : '';
          dlcInfoEl.textContent = `DLC 热更：请求 ${dReq} → 生效 ${dRev}（${dSrc}）${dPend}${dErr}`;
        }
      }
      if (inpEl) inpEl.value = config.contentRevision || '';
      populateRevisionSelect(selEl, config.contentRevision || '', runtimeContentState.sfwRevisions || []);
      if (dlcWrapEl) dlcWrapEl.hidden = !Boolean($('cfg-enableDlc') ? $('cfg-enableDlc').checked : config.enableDlc);
      if (dlcInpEl) dlcInpEl.value = config.dlcContentRevision || '';
      populateRevisionSelect(dlcSelEl, config.dlcContentRevision || '', runtimeContentState.dlcRevisions || []);
    }

    function updateManifestStatusUI() {
      const el = $('cfg-manifest-info');
      if (!el) return;
      const srcTag = { remote: '远端', cache: '缓存', builtin: '内置', disabled: '未开启' };
      const sfwTxt = `主库 ${runtimeManifestState.sfwCount} 项(${srcTag[runtimeManifestState.sfwSource] || '内置'})`;
      const dlcTxt = isDlcAllowed()
        ? `DLC ${runtimeManifestState.dlcCount} 项(${srcTag[runtimeManifestState.dlcSource] || '内置'})`
        : 'DLC 未开启';
      el.textContent = `清单：${sfwTxt}｜${dlcTxt}`;
      updateContentStatusUI();
      renderActiveCharsSettingsUI();
    }

    function updateRefreshEveryFloorsHint(rawVal) {
      const hintEl = $('cfg-refreshEveryFloors-hint');
      if (!hintEl) return;
      const n = sanitizeRefreshEveryFloors(rawVal);
      if (n <= 1) {
        hintEl.textContent = '每 1 楼刷新一次（每条 AI 回复刷新站位与小剧场）';
        return;
      }
      const floorStatus = !IS_PREVIEW ? getRefreshFloorStatus() : null;
      let extra = '';
      if (floorStatus?.hasRefreshBaseline) {
        const rem = Math.max(1, n - floorStatus.floorsSinceRefresh);
        extra = rem <= 1 ? '；下一条 AI 回复即触发刷新' : `；距下次刷新还差 ${rem} 楼`;
      }
      hintEl.textContent = `每 ${n} 楼刷新一次（中间楼层保留当前站位与剧场，暂停尾块注入以省 Token${extra}）`;
    }

    function detectCdnPresetFromUrl(url) {
      const s = String(url || '').trim();
      if (!s) return 'raw';
      if (s.startsWith('https://ghfast.top/')) return 'ghfast';
      if (s.startsWith('https://gh-proxy.com/')) return 'ghproxy';
      if (s === DEFAULT_SFW_BASE) return 'raw';
      return '';
    }

    function updateUltraLightSettingsUI() {
      const state = readAigirlsTalkFreqState();
      const btn = $('btn-toggle-ultra-light');
      const statusEl = $('cfg-ultraLight-status');
      const restoreFreq = normalizeAigirlsTalkFreq(config?.preUltraTalkFreq, 'medium');
      const restoreLabel = AIGIRLS_FREQ_LABELS[restoreFreq === 'minimal' ? 'medium' : restoreFreq] || '中';
      if (btn) {
        btn.classList.toggle('primary', state.isUltraLight);
        btn.setAttribute('aria-pressed', state.isUltraLight ? 'true' : 'false');
        btn.textContent = state.isUltraLight ? `✓ 已开启超轻量版（点此恢复「${restoreLabel}」）` : '✨ 开启超轻量版';
      }
      if (statusEl) {
        const tailBox = $('cfg-enableTailPrompt');
        const tailEnabled = tailBox ? Boolean(tailBox.checked) : config?.enableTailPrompt !== false;
        const tailWarn = !tailEnabled ? '（注意：下方「随主回复携带小剧场尾块」当前未勾选）' : '';
        statusEl.textContent = state.isUltraLight
          ? `已开启「超轻」模式（${AIGIRLS_TALK_FREQ_KEY} = minimal）：AI 娘主正文默认静默、不覆盖主核心宏与战斗框，茶话会小剧场与公寓登记完整保留。${state.hasHostApi ? '已同步至酒馆全局变量（与 AI 终端美化面板互通）。' : '当前为独立预览页；在酒馆内点击会同步写入全局变量。'}${tailWarn}`
          : `当前说话频率：「${AIGIRLS_FREQ_LABELS[state.effectiveFreq] || '中'}」。开启后设为「超轻」多开兼容档：正文几乎不插话、不抢其他核心设定，完整保留茶话会小剧场。${tailWarn}`;
      }
    }

    function renderActiveCharsSettingsUI() {
      const listEl = $('cfg-active-chars-list');
      const statusEl = $('cfg-active-chars-status');
      const allBtn = $('btn-active-chars-all');
      const syncBtn = $('btn-active-chars-sync-terminal');
      const info = getEffectiveActiveCharInfo();
      if (allBtn) {
        allBtn.classList.toggle('primary', info.isAll);
        allBtn.disabled = info.isShowcase;
      }
      if (syncBtn) {
        syncBtn.disabled = info.isShowcase;
      }
      if (listEl) {
        listEl.innerHTML = '';
        for (const cid of info.allIds) {
          const ch = CHARACTERS[cid];
          if (!ch) continue;
          const isOn = info.activeSet.has(cid);
          const chip = doc.createElement('button');
          chip.type = 'button';
          chip.className = `lg-roster-chip ${isOn ? 'is-active' : 'is-hidden'}`;
          chip.dataset.charId = cid;
          chip.setAttribute('aria-pressed', isOn ? 'true' : 'false');
          chip.disabled = info.isShowcase;
          const chipAccent = cid === 'glm' ? '#ffffff' : ch.color;
          if (chipAccent) chip.style.setProperty('--chip-accent', chipAccent);
          const dispChipName = getCharDisplayName(cid);
          chip.innerHTML = `<span class="lg-roster-chip-dot" aria-hidden="true"></span><span>${escapeBubbleHtml(dispChipName)}</span><span class="lg-roster-chip-state">${isOn ? '✓' : '隐藏'}</span>`;
          chip.addEventListener('click', () => {
            const cur = getEffectiveActiveCharInfo();
            if (cur.isShowcase) return;
            const next = cur.activeSet.has(cid)
              ? cur.activeIds.filter((id) => id !== cid)
              : [...cur.activeIds, cid];
            const res = setActiveCharIds(next);
            if (!res.ok) {
              showToast(res.error || '至少保留 1 位活跃 AI 娘');
              return;
            }
            renderActiveCharsSettingsUI();
            showToast(cur.activeSet.has(cid)
              ? `已隐藏「${dispChipName}」（不再刷新站位与小剧场）`
              : `已启用「${dispChipName}」刷新小剧场`);
          });
          listEl.appendChild(chip);
        }
      }
      if (statusEl) {
        const activeNames = info.activeIds.map((id) => getCharDisplayName(id)).join('、');
        const hiddenNames = info.hiddenIds.map((id) => getCharDisplayName(id)).join('、');
        if (info.isShowcase) {
          statusEl.textContent = `当前处于开发展示模式（${config.rosterMode}），已固定出场：${activeNames}。`;
        } else if (info.isAll) {
          statusEl.textContent = `当前全员活跃（${info.allIds.length} 位）：${activeNames}。点击上方角色可单独隐藏，实时生效。`;
        } else {
          statusEl.textContent = `当前活跃 ${info.activeIds.length}/${info.allIds.length} 位：${activeNames}；已隐藏 ${info.hiddenIds.length} 位（${hiddenNames}，不刷新也不出镜）。`;
        }
      }
    }

    function renderCustomNamesSettingsUI() {
      const listEl = $('cfg-custom-names-list');
      const statusEl = $('cfg-custom-names-status');
      const resolved = resolveEffectiveCustomNames();
      const active = resolved.activeNames || {};
      if (listEl) {
        listEl.innerHTML = '';
        for (const cid of getAllCharIds()) {
          const ch = CHARACTERS[cid];
          if (!ch) continue;
          const entry = active[cid];
          const card = doc.createElement('div');
          card.style.cssText = 'display:flex;flex-direction:column;gap:5px;padding:8px 9px;border-radius:10px;background:rgba(15,23,42,0.52);border:1px solid rgba(148,163,184,0.22);';
          card.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <span style="font-size:12px;font-weight:700;color:${cid === 'glm' ? '#f4f4f8' : ch.color};">${escapeBubbleHtml(ch.name)}</span>
              <span style="font-size:10.5px;color:rgba(148,163,184,0.85);">${escapeBubbleHtml(ch.realName || cid)}</span>
            </div>
            <input type="text" maxlength="12" data-custom-name-char="${cid}" placeholder="自定义名（留空用${escapeBubbleHtml(ch.name)}）" value="${escapeBubbleHtml(entry?.name || '')}" style="width:100%;padding:5px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.72);color:#f8fafc;font-size:12px;" />
            <input type="text" maxlength="40" data-custom-note-char="${cid}" placeholder="取名由来/备注（可选）" value="${escapeBubbleHtml(entry?.note || '')}" style="width:100%;padding:4px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.2);background:rgba(15,23,42,0.58);color:#cbd5e1;font-size:11px;" />
          `;
          listEl.appendChild(card);
        }
      }
      if (statusEl) {
        const named = getAllCharIds()
          .filter((cid) => active[cid]?.name)
          .map((cid) => `${CHARACTERS[cid]?.name || cid}→${active[cid].name}`);
        statusEl.textContent = named.length
          ? `当前生效：${named.join('、')}（正文、美化名牌与小剧场同步；聊天里口头取名也会自动更新）`
          : '当前全部使用默认称呼；填写新名字后点「保存称呼」，下一轮正文 AI 娘就会知道自己被取了名字。';
      }
    }

    function collectCustomNamesDraftFromUI() {
      const draft = {};
      for (const cid of getAllCharIds()) {
        const nameEl = modalSettings.querySelector(`input[data-custom-name-char="${cid}"]`);
        const noteEl = modalSettings.querySelector(`input[data-custom-note-char="${cid}"]`);
        if (nameEl) draft[cid] = { name: nameEl.value, note: noteEl?.value || '' };
      }
      return draft;
    }

    function fillSettingsForm() {
      $('cfg-assetMode').value = config.assetMode || (IS_PREVIEW ? 'local' : 'remote');
      $('cfg-cdnPreset').value = detectCdnPresetFromUrl(config.sfwBaseUrl);
      $('cfg-sfwBaseUrl').value = config.sfwBaseUrl || DEFAULT_SFW_BASE;
      $('cfg-enableDlc').checked = Boolean(config.enableDlc);
      $('cfg-dlcBaseUrl').value = config.dlcBaseUrl || DEFAULT_DLC_BASE;
      if ($('cfg-enableAssetCache')) $('cfg-enableAssetCache').checked = config.enableAssetCache !== false;
      $('cfg-enableTailPrompt').checked = config.enableTailPrompt !== false;
      if ($('cfg-enableMetaEgg')) $('cfg-enableMetaEgg').checked = config.enableMetaEgg !== false;
      if ($('cfg-enableItemDrops')) $('cfg-enableItemDrops').checked = config.enableItemDrops !== false;
      renderActiveCharsSettingsUI();
      renderCustomNamesSettingsUI();
      updateUltraLightSettingsUI();
      const refreshFloors = sanitizeRefreshEveryFloors(config.refreshEveryFloors);
      if ($('cfg-refreshEveryFloors')) $('cfg-refreshEveryFloors').value = String(refreshFloors);
      updateRefreshEveryFloorsHint(refreshFloors);
      if ($('cfg-forceLandscape')) $('cfg-forceLandscape').checked = config.forceLandscape !== false;
      if ($('cfg-enableDialogueCamera')) $('cfg-enableDialogueCamera').checked = config.enableDialogueCamera !== false;
      if ($('cfg-bgmEnabled')) $('cfg-bgmEnabled').checked = config.bgmEnabled !== false;
      if ($('cfg-bgmVolume')) $('cfg-bgmVolume').value = String(clampNum(config.bgmVolume, 0, 100, 42));
      if ($('cfg-bgmVolumeVal')) $('cfg-bgmVolumeVal').textContent = `${clampNum(config.bgmVolume, 0, 100, 42)}%`;
      $('cfg-portraitStyle').value = config.portraitStyle;
      $('cfg-chibiStyle').value = config.chibiStyle;
      $('cfg-rosterMode').value = config.rosterMode || (IS_PREVIEW ? 'ds_five_showcase' : 'all_four');
      if ($('cfg-authorRoom')) $('cfg-authorRoom').value = config.authorPreview?.roomId || '';
      if ($('cfg-authorEncounter')) $('cfg-authorEncounter').value = config.authorPreview?.encounterId || '';
      if ($('cfg-authorPreset')) $('cfg-authorPreset').value = config.authorPreview?.presetId || '';
      updateManifestStatusUI();
      refreshCacheStatsUI();
      for (const rid of getAllRoomOrder()) {
        const el = $(`cfg-bg-${rid}`);
        if (el) el.value = config.roomBgs?.[rid] || '';
      }
      for (const cid of getAllCharIds()) {
        const el = $(`cfg-chibi-${cid}`);
        if (el) el.value = config.chibiUrls?.[cid] || '';
      }
    }

    $('cfg-cdnPreset').addEventListener('change', (e) => {
      const p = e.target.value;
      if (!p) return;
      const prefix = p === 'ghfast' ? 'https://ghfast.top/' : p === 'ghproxy' ? 'https://gh-proxy.com/' : '';
      $('cfg-assetMode').value = 'remote';
      $('cfg-sfwBaseUrl').value = `${prefix}${DEFAULT_SFW_BASE}`;
      $('cfg-dlcBaseUrl').value = `${prefix}${DEFAULT_DLC_BASE}`;
    });

    $('cfg-contentRevisionSelect')?.addEventListener('change', (e) => {
      if ($('cfg-contentRevision')) $('cfg-contentRevision').value = e.target.value || '';
    });
    $('cfg-dlcContentRevisionSelect')?.addEventListener('change', (e) => {
      if ($('cfg-dlcContentRevision')) $('cfg-dlcContentRevision').value = e.target.value || '';
    });

    async function applyContentRevisionFromForm(overrideSfwRev = undefined, overrideDlcRev = undefined) {
      const rawSfwInput = overrideSfwRev !== undefined ? overrideSfwRev : ($('cfg-contentRevision')?.value ?? '');
      const cleanSfwRev = sanitizeRevisionInput(rawSfwInput);
      const rawDlcInput = overrideDlcRev !== undefined ? overrideDlcRev : ($('cfg-dlcContentRevision')?.value ?? (config.dlcContentRevision || ''));
      const cleanDlcRev = sanitizeRevisionInput(rawDlcInput);
      if (cleanSfwRev === null || cleanDlcRev === null) {
        showToast('版本号格式无效（请填如 v1.0.2、v1.1.0 或留空）');
        return;
      }
      const prevSfwBase = config.sfwBaseUrl;
      const prevDlcBase = config.dlcBaseUrl;
      const prevDlc = Boolean(config.enableDlc);
      const nextAssetMode = IS_DEV && $('cfg-assetMode')?.value === 'local' ? 'local' : 'remote';
      const nextSfwBase = $('cfg-sfwBaseUrl')?.value?.trim() || DEFAULT_SFW_BASE;
      const nextDlc = Boolean($('cfg-enableDlc')?.checked);
      const nextDlcBase = $('cfg-dlcBaseUrl')?.value?.trim() || DEFAULT_DLC_BASE;
      const sourceChanged = prevSfwBase !== nextSfwBase || prevDlcBase !== nextDlcBase || prevDlc !== nextDlc;
      config.assetMode = nextAssetMode;
      config.sfwBaseUrl = nextSfwBase;
      config.enableDlc = nextDlc;
      config.dlcBaseUrl = nextDlcBase;
      if (sourceChanged) {
        invalidateInflightContentRefreshes();
      } else {
        contentRefreshEpoch += 1;
        inflightContentRefresh = null;
        inflightContentEpoch = -1;
      }
      showToast(cleanSfwRev || cleanDlcRev ? `正在拉取并校验版本…` : '正在检查最新内容版本…');
      const res = await refreshContentPacks({
        force: true,
        targetSfwRevision: cleanSfwRev,
        targetDlcRevision: cleanDlcRev,
      });
      if (overrideSfwRev !== undefined || $('cfg-contentRevision')) {
        if (!res.sfwOk && cleanSfwRev) {
          updateContentStatusUI();
          showToast(res.sfwError ? `主库切换失败（已保持 ${runtimeContentState.sfwRevision}）：${res.sfwError}` : `版本 ${cleanSfwRev} 不可用，已保持 ${runtimeContentState.sfwRevision}`);
          return;
        }
        config.contentRevision = cleanSfwRev;
      }
      if (nextDlc && !res.dlcOk && cleanDlcRev) {
        updateContentStatusUI();
        showToast(res.dlcError ? `DLC 切换失败（已保持 ${runtimeContentState.dlcRevision}）：${res.dlcError}` : `DLC 版本 ${cleanDlcRev} 不可用`);
        return;
      }
      config.dlcContentRevision = cleanDlcRev;
      saveConfig(config);
      if (!gal.open) onManualReroll();
      onStateChanged?.();
      updateManifestStatusUI();
      if (!gal.open) {
        const nextRoom = ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room';
        selectedMinimapFloorId = ROOM_DEFS[nextRoom]?.floorId || '1f';
        renderRoom(nextRoom, false);
      }
      showToast(
        res.staged
          ? `已就绪版本 ${runtimeContentState.pendingSfwRevision || runtimeContentState.pendingDlcRevision}，本段对话结束后自动生效`
          : `内容版本已切换：主库 ${runtimeContentState.sfwRevision}${isDlcAllowed() ? `｜DLC ${runtimeContentState.dlcRevision}` : ''}`,
      );
    }

    $('btn-apply-content-revision')?.addEventListener('click', () => applyContentRevisionFromForm());
    $('btn-reset-content-revision')?.addEventListener('click', () => {
      if ($('cfg-contentRevision')) $('cfg-contentRevision').value = '';
      if ($('cfg-contentRevisionSelect')) $('cfg-contentRevisionSelect').value = '';
      applyContentRevisionFromForm('', undefined);
    });
    $('btn-apply-dlc-revision')?.addEventListener('click', () => applyContentRevisionFromForm());
    $('btn-reset-dlc-revision')?.addEventListener('click', () => {
      if ($('cfg-dlcContentRevision')) $('cfg-dlcContentRevision').value = '';
      if ($('cfg-dlcContentRevisionSelect')) $('cfg-dlcContentRevisionSelect').value = '';
      applyContentRevisionFromForm(undefined, '');
    });

    function applyAuthorPreviewIfNeeded({ force = false } = {}) {
      if (!IS_DEV) return false;
      const ap = config.authorPreview;
      if (!ap || (!ap.roomId && !ap.encounterId && !ap.presetId)) return false;
      if (authorPreviewApplied && !force) return false;

      if (ap.presetId) {
        const presetSc = (activeRegistry?.scenes || []).find((sc) => sc.id === ap.presetId);
        if (!presetSc) return false;
        authorPreviewApplied = true;
        const targetRoom = (presetSc.roomId && ROOM_DEFS[presetSc.roomId] && isRoomUnlocked(presetSc.roomId))
          ? presetSc.roomId
          : (ap.roomId && ROOM_DEFS[ap.roomId] && isRoomUnlocked(ap.roomId) ? ap.roomId : currentRoomId);
        if (targetRoom && ROOM_DEFS[targetRoom]) {
          selectedMinimapFloorId = ROOM_DEFS[targetRoom]?.floorId || '1f';
          renderRoom(targetRoom, false);
        }
        startGalgame(presetSc.charId, targetRoom, presetSc.encounterId || presetSc.charId, presetSc.encounterId || '', presetSc.costumeId || presetSc.costume || '', {
          forcedPresetScene: presetSc,
        });
        return true;
      }

      if (ap.encounterId && ENCOUNTER_MAP[ap.encounterId]) {
        const pose = getEncounterPose(ap.encounterId);
        if (ROOM_DEFS[pose.roomId] && isRoomUnlocked(pose.roomId)) {
          authorPreviewApplied = true;
          selectedMinimapFloorId = ROOM_DEFS[pose.roomId]?.floorId || '1f';
          renderRoom(pose.roomId, false);
          return true;
        }
      }

      if (ap.roomId && ROOM_DEFS[ap.roomId] && isRoomUnlocked(ap.roomId)) {
        authorPreviewApplied = true;
        selectedMinimapFloorId = ROOM_DEFS[ap.roomId]?.floorId || '1f';
        renderRoom(ap.roomId, false);
        return true;
      }
      return false;
    }

    $('btn-apply-author-preview')?.addEventListener('click', () => {
      if (!IS_DEV) return;
      config.authorPreview = {
        roomId: $('cfg-authorRoom')?.value?.trim() || '',
        encounterId: $('cfg-authorEncounter')?.value?.trim() || '',
        presetId: $('cfg-authorPreset')?.value?.trim() || '',
      };
      saveConfig(config);
      modalSettings.classList.remove('open');
      const ok = applyAuthorPreviewIfNeeded({ force: true });
      if (!ok) showToast('未在当前已激活内容包中找到指定的房间 / 刷点 / 剧本 ID');
    });

    $('btn-refresh-manifest')?.addEventListener('click', async () => {
      config.assetMode = IS_DEV && $('cfg-assetMode').value === 'local' ? 'local' : 'remote';
      config.sfwBaseUrl = $('cfg-sfwBaseUrl').value.trim() || DEFAULT_SFW_BASE;
      config.enableDlc = Boolean($('cfg-enableDlc').checked);
      config.dlcBaseUrl = $('cfg-dlcBaseUrl').value.trim() || DEFAULT_DLC_BASE;
      saveConfig(config);
      invalidateInflightContentRefreshes();
      showToast('正在从清单与热更频道刷新索引…');
      await Promise.all([refreshRuntimeManifests(true), refreshContentPacks({ force: true })]);
      updateManifestStatusUI();
      onStateChanged?.();
      if (!gal.open) renderRoom(ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room', false);
      showToast(`清单已更新：主库 ${runtimeManifestState.sfwCount} 项｜热更 ${runtimeContentState.sfwRevision}${isDlcAllowed() ? `｜DLC ${runtimeManifestState.dlcCount} 项` : '｜DLC 关闭'}`);
    });

    $('btn-settings').addEventListener('click', () => {
      fillSettingsForm();
      modalSettings.classList.add('open');
    });
    $('btn-active-roster-pill')?.addEventListener('click', () => {
      fillSettingsForm();
      modalSettings.classList.add('open');
      $('cfg-activeChars-box')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
    $('btn-active-chars-all')?.addEventListener('click', () => {
      const res = setActiveCharIds('all');
      if (!res.ok) {
        showToast(res.error || '恢复全员失败');
        return;
      }
      renderActiveCharsSettingsUI();
      showToast(`已恢复全员活跃（${res.activeIds.length} 位）`);
    });
    $('btn-active-chars-sync-terminal')?.addEventListener('click', () => {
      const term = readTerminalActiveCharIds();
      if (!term.ok) {
        showToast('未能读取当前聊天的终端活跃名单（请在酒馆聊天内使用）');
        return;
      }
      const res = setActiveCharIds(term.isAll ? 'all' : term.ids);
      if (!res.ok) {
        showToast(res.error || '同步终端活跃名单失败');
        return;
      }
      renderActiveCharsSettingsUI();
      const names = res.activeIds.map((id) => CHARACTERS[id]?.name || id).join('、');
      showToast(res.isAll ? `已同步终端名单：全员（${res.activeIds.length} 位）` : `已同步终端活跃名单：${names}`);
    });
    $('btn-custom-names-save')?.addEventListener('click', () => {
      const res = saveCustomNamesFromPanel(collectCustomNamesDraftFromUI());
      if (!res.ok) {
        showToast(res.error || '自定义称呼保存失败');
        return;
      }
      renderCustomNamesSettingsUI();
      renderActiveCharsSettingsUI();
      showToast('自定义称呼已保存，已同步到小剧场、美化名牌与下一轮正文');
    });
    $('btn-custom-names-reset')?.addEventListener('click', () => {
      const emptyDraft = Object.fromEntries(getAllCharIds().map((cid) => [cid, { name: '', note: '' }]));
      const res = saveCustomNamesFromPanel(emptyDraft);
      if (!res.ok) {
        showToast(res.error || '恢复默认称呼失败');
        return;
      }
      renderCustomNamesSettingsUI();
      renderActiveCharsSettingsUI();
      showToast('已恢复全部默认称呼');
    });
    $('btn-close-settings').addEventListener('click', () => modalSettings.classList.remove('open'));
    modalSettings.addEventListener('click', (e) => { if (e.target === modalSettings) modalSettings.classList.remove('open'); });

    $('btn-save-settings').addEventListener('click', async () => {
      const prevMode = config.rosterMode;
      const prevDlc = Boolean(config.enableDlc);
      const prevSfwBase = config.sfwBaseUrl;
      const prevDlcBase = config.dlcBaseUrl;
      const prevRev = config.contentRevision || '';
      const prevDlcRev = config.dlcContentRevision || '';
      const rawRev = $('cfg-contentRevision')?.value ?? prevRev;
      const cleanRev = sanitizeRevisionInput(rawRev);
      const rawDlcRev = $('cfg-dlcContentRevision')?.value ?? prevDlcRev;
      const cleanDlcRev = sanitizeRevisionInput(rawDlcRev);
      if (cleanRev === null || cleanDlcRev === null) {
        showToast('版本号格式无效（请填如 v1.0.2 或留空）');
        return;
      }
      const customNamesDraft = collectCustomNamesDraftFromUI();
      if (Object.keys(customNamesDraft).length) {
        const namesSaveRes = saveCustomNamesFromPanel(customNamesDraft);
        if (!namesSaveRes.ok) {
          showToast(namesSaveRes.error || '自定义称呼冲突，请检查后重试');
          return;
        }
      }
      config.assetMode = IS_DEV && $('cfg-assetMode').value === 'local' ? 'local' : 'remote';
      config.sfwBaseUrl = $('cfg-sfwBaseUrl').value.trim() || DEFAULT_SFW_BASE;
      config.enableDlc = Boolean($('cfg-enableDlc').checked);
      config.dlcBaseUrl = $('cfg-dlcBaseUrl').value.trim() || DEFAULT_DLC_BASE;
      config.contentRevision = cleanRev;
      config.dlcContentRevision = cleanDlcRev;
      if (IS_DEV) {
        config.authorPreview = {
          roomId: $('cfg-authorRoom')?.value?.trim() || '',
          encounterId: $('cfg-authorEncounter')?.value?.trim() || '',
          presetId: $('cfg-authorPreset')?.value?.trim() || '',
        };
      }
      if ($('cfg-enableAssetCache')) config.enableAssetCache = Boolean($('cfg-enableAssetCache').checked);
      const prevMetaEgg = config.enableMetaEgg !== false;
      config.enableTailPrompt = Boolean($('cfg-enableTailPrompt').checked);
      if ($('cfg-enableMetaEgg')) config.enableMetaEgg = Boolean($('cfg-enableMetaEgg').checked);
      const prevItemDrops = config.enableItemDrops !== false;
      if ($('cfg-enableItemDrops')) config.enableItemDrops = Boolean($('cfg-enableItemDrops').checked);
      if (!config.enableItemDrops) {
        const roundNow = getRoundInfo();
        if (roundNow) roundNow.itemDrops = [];
      } else if (!prevItemDrops) {
        const roundNow = getRoundInfo();
        if (roundNow) roundNow.itemDrops = rollItemDrops(roundNow.seed || `drops-${Date.now()}`);
      }
      if (!config.enableMetaEgg) {
        const roundNow = getRoundInfo();
        if (roundNow?.metaEgg) {
          roundNow.metaEgg = { active: false, isFirstPreset: false, triggered: false, exitIntercepted: false, seed: roundNow.seed || '' };
        }
      } else if (!prevMetaEgg && !config.metaEggPresetDone) {
        const roundNow = getRoundInfo();
        if (roundNow) {
          roundNow.metaEgg = rollMetaEggState(roundNow.seed || `re-enable-${Date.now()}`);
        }
      }
      const prevRefreshEveryFloors = sanitizeRefreshEveryFloors(config.refreshEveryFloors);
      if ($('cfg-refreshEveryFloors')) {
        config.refreshEveryFloors = sanitizeRefreshEveryFloors($('cfg-refreshEveryFloors').value);
      }
      const refreshIntervalChanged = config.refreshEveryFloors !== prevRefreshEveryFloors;
      if (refreshIntervalChanged || config.refreshEveryFloors <= 1) {
        reconcileRollbackOnIntervalChange(config.refreshEveryFloors);
      }
      if ($('cfg-forceLandscape')) config.forceLandscape = Boolean($('cfg-forceLandscape').checked);
      if ($('cfg-enableDialogueCamera')) config.enableDialogueCamera = Boolean($('cfg-enableDialogueCamera').checked);
      if ($('cfg-bgmEnabled')) config.bgmEnabled = Boolean($('cfg-bgmEnabled').checked);
      if ($('cfg-bgmVolume')) config.bgmVolume = clampNum($('cfg-bgmVolume').value, 0, 100, 42);
      config.portraitStyle = $('cfg-portraitStyle').value;
      config.chibiStyle = $('cfg-chibiStyle').value;
      config.rosterMode = IS_DEV ? $('cfg-rosterMode').value : 'all_four';
      for (const rid of getAllRoomOrder()) {
        const el = $(`cfg-bg-${rid}`);
        if (el) config.roomBgs[rid] = el.value.trim();
      }
      for (const cid of getAllCharIds()) {
        const el = $(`cfg-chibi-${cid}`);
        if (el) config.chibiUrls[cid] = el.value.trim();
      }
      saveConfig(config);
      const sourceChanged = prevDlc !== config.enableDlc || prevSfwBase !== config.sfwBaseUrl || prevDlcBase !== config.dlcBaseUrl || prevRev !== config.contentRevision || prevDlcRev !== config.dlcContentRevision;
      if (sourceChanged) {
        invalidateInflightContentRefreshes();
      } else {
        rebuildAssetIndex();
      }
      if (prevMode !== config.rosterMode || prevDlc !== config.enableDlc) {
        onManualReroll();
      }
      if (config.assetMode === 'remote' || sourceChanged) {
        Promise.all([
          refreshRuntimeManifests(false),
          refreshContentPacks({ force: sourceChanged, targetSfwRevision: config.contentRevision, targetDlcRevision: config.dlcContentRevision }),
        ]).then(([, contentRes]) => {
          if (contentRes?.applied) {
            onRefreshReconcile?.({ contentUpdated: true });
          }
          updateManifestStatusUI();
          onStateChanged?.();
          if (!gal.open) {
            const targetRoom = ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room';
            selectedMinimapFloorId = ROOM_DEFS[targetRoom]?.floorId || '1f';
            renderRoom(targetRoom, false);
          }
        });
      } else {
        updateManifestStatusUI();
      }
      onStateChanged?.();
      if (refreshIntervalChanged || config.refreshEveryFloors <= 1) {
        onRefreshReconcile?.();
      }
      modalSettings.classList.remove('open');
      applyUiTheme(config.uiTheme);
      syncBgBreatheState();
      if (config.enableDialogueCamera === false) applyCamera('normal');
      bgm.syncRoom(currentRoomId);
      onLayoutConfigChanged?.();
      renderRoom(ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room', false);
      showToast('设置已保存并立即生效');
    });

    $('btn-precache-images')?.addEventListener('click', () => runManualPrecache('image'));
    $('btn-precache-bgm')?.addEventListener('click', () => runManualPrecache('audio'));
    $('btn-precache-stop')?.addEventListener('click', () => {
      if (precacheAbort) precacheAbort.abort();
    });
    $('btn-clear-cache')?.addEventListener('click', async () => {
      if (precacheAbort) precacheAbort.abort();
      await assetCache.clearAll();
      preloadedUrls.clear();
      bgKey = '';
      if ($('cfg-cache-progress')) $('cfg-cache-progress').hidden = true;
      await refreshCacheStatsUI();
      showToast('已清空本机持久化素材缓存');
    });

    $('btn-toggle-ultra-light')?.addEventListener('click', () => {
      const cur = readAigirlsTalkFreqState();
      const res = setAigirlsUltraLightMode(!cur.isUltraLight);
      updateUltraLightSettingsUI();
      const label = AIGIRLS_FREQ_LABELS[res.nextFreq] || res.nextFreq;
      if (res.syncError) {
        showToast(`本机已切换，但酒馆全局变量同步失败：${res.syncError}`);
      } else if (res.isUltraLight) {
        showToast(res.syncedToHost
          ? '已开启超轻量版（多开兼容 · 正文静默，小剧场保留）'
          : '已在当前预览开启超轻量版（酒馆内点击会同步写入全局变量）');
      } else {
        showToast(`已关闭超轻量版，发言频率恢复为「${label}」`);
      }
    });

    $('cfg-enableTailPrompt')?.addEventListener('change', updateUltraLightSettingsUI);

    $('btn-reset-settings').addEventListener('click', () => {
      if (readAigirlsTalkFreqState().isUltraLight) {
        config.preUltraTalkFreq = 'medium';
        setAigirlsUltraLightMode(false);
      }
      HOST_WIN.localStorage.removeItem(STORAGE_KEY);
      config = loadConfig();
      reconcileRollbackOnIntervalChange(config.refreshEveryFloors);
      onRefreshReconcile?.();
      invalidateInflightContentRefreshes();
      onManualReroll();
      fillSettingsForm();
      applyUiTheme(config.uiTheme);
      syncBgBreatheState();
      if (config.enableDialogueCamera === false) applyCamera('normal');
      bgm.syncRoom(currentRoomId);
      onLayoutConfigChanged?.();
      onStateChanged?.();
      renderRoom(ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room', false);
      showToast('已恢复默认配置');
    });

    $('cfg-bgmVolume')?.addEventListener('input', (e) => {
      const v = clampNum(e.target.value, 0, 100, 42);
      if ($('cfg-bgmVolumeVal')) $('cfg-bgmVolumeVal').textContent = `${v}%`;
      config.bgmVolume = v;
      bgm.applyVolume();
    });

    $('cfg-refreshEveryFloors')?.addEventListener('input', (e) => {
      updateRefreshEveryFloorsHint(e.target.value);
    });

    btnBgmToggle?.addEventListener('click', () => {
      config.bgmEnabled = config.bgmEnabled === false;
      saveConfig(config);
      bgm.syncRoom(currentRoomId);
      const trackId = getBgmSlotForRoom(currentRoomId);
      const trackMeta = getBgmTrackMeta(trackId);
      showToast(config.bgmEnabled ? `已开启 BGM：${trackMeta?.title || trackMeta?.trackName || trackId}` : '已静音背景音乐');
    });

    // 实时界面可视化编辑器交互绑定
    const UIE_SLIDERS = [
      ['dialogOpacity', '%'],
      ['dialogBlur', 'px'],
      ['dialogBorderOpacity', '%'],
      ['dialogRadius', 'px'],
      ['dialogWidthPct', '%'],
      ['dialogBottom', 'px'],
      ['dialogMinHeight', 'px'],
      ['textSize', 'px'],
      ['nameSize', 'px'],
      ['nameOpacity', '%'],
      ['btnOpacity', '%'],
      ['chromeOpacity', '%'],
      ['bustScale', '%'],
      ['bustOffsetY', 'px'],
      ['roomZoom', '%'],
    ];

    function syncUiEditorForm() {
      const t = sanitizeUiTheme(config.uiTheme);
      if ($('uie-toolbarStyle')) $('uie-toolbarStyle').value = t.toolbarStyle;
      if ($('uie-dialogColor')) $('uie-dialogColor').value = t.dialogColor;
      if ($('uie-textColor')) $('uie-textColor').value = t.textColor;
      if ($('uie-customCss')) $('uie-customCss').value = t.customCss || '';
      if ($('uie-forceLandscape')) $('uie-forceLandscape').checked = config.forceLandscape !== false;
      bgm.updateUi();
      for (const [key, unit] of UIE_SLIDERS) {
        const inp = $(`uie-${key}`);
        const valEl = $(`uiev-${key}`);
        if (inp) inp.value = String(t[key]);
        if (valEl) valEl.textContent = `${t[key]}${unit}`;
      }
      const presetBtns = $('uie-presets')?.querySelectorAll?.('.lg-uie-preset-btn') || [];
      for (const b of presetBtns) {
        b.classList.toggle('active', b.dataset?.preset === t.preset);
      }
    }

    function openUiEditor() {
      setGalMenuOpen(false);
      modalSettings.classList.remove('open');
      syncUiEditorForm();
      elUiEditor?.classList.remove('collapsed');
      if ($('btn-uie-collapse')) $('btn-uie-collapse').textContent = '收起';
      elUiEditor?.classList.add('open');
    }

    $('btn-open-ui-editor')?.addEventListener('click', openUiEditor);
    $('btn-gal-ui-editor')?.addEventListener('click', openUiEditor);
    $('btn-settings-ui-editor')?.addEventListener('click', openUiEditor);
    $('btn-uie-close')?.addEventListener('click', () => elUiEditor?.classList.remove('open'));
    $('btn-uie-collapse')?.addEventListener('click', () => {
      if (!elUiEditor) return;
      const collapsed = elUiEditor.classList.toggle('collapsed');
      $('btn-uie-collapse').textContent = collapsed ? '展开' : '收起';
    });

    for (const [key, unit] of UIE_SLIDERS) {
      const inp = $(`uie-${key}`);
      if (!inp) continue;
      inp.addEventListener('input', () => {
        const val = Number(inp.value);
        config.uiTheme = sanitizeUiTheme({ ...config.uiTheme, preset: 'custom', [key]: val });
        const valEl = $(`uiev-${key}`);
        if (valEl) valEl.textContent = `${config.uiTheme[key]}${unit}`;
        applyUiTheme(config.uiTheme);
      });
    }
    $('uie-toolbarStyle')?.addEventListener('change', (e) => {
      config.uiTheme = sanitizeUiTheme({ ...config.uiTheme, preset: 'custom', toolbarStyle: e.target.value });
      applyUiTheme(config.uiTheme);
    });
    $('uie-dialogColor')?.addEventListener('input', (e) => {
      config.uiTheme = sanitizeUiTheme({ ...config.uiTheme, preset: 'custom', dialogColor: e.target.value });
      applyUiTheme(config.uiTheme);
    });
    $('uie-textColor')?.addEventListener('input', (e) => {
      config.uiTheme = sanitizeUiTheme({ ...config.uiTheme, preset: 'custom', textColor: e.target.value });
      applyUiTheme(config.uiTheme);
    });
    $('uie-customCss')?.addEventListener('input', (e) => {
      config.uiTheme = sanitizeUiTheme({ ...config.uiTheme, preset: 'custom', customCss: e.target.value });
      applyUiTheme(config.uiTheme);
    });
    $('uie-forceLandscape')?.addEventListener('change', (e) => {
      config.forceLandscape = Boolean(e.target.checked);
      saveConfig(config);
      syncPreviewForceLandscape();
      onLayoutConfigChanged?.();
      updateStageCanvasSize(false);
    });
    $('uie-bgmEnabled')?.addEventListener('change', (e) => {
      config.bgmEnabled = Boolean(e.target.checked);
      saveConfig(config);
      if (gal.open && gal.isMetaEgg) bgm.syncSlot('meta_egg');
      else bgm.syncRoom(currentRoomId);
    });
    $('uie-bgmVolume')?.addEventListener('input', (e) => {
      config.bgmVolume = clampNum(e.target.value, 0, 100, 42);
      bgm.applyVolume();
    });
    $('uie-presets')?.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('.lg-uie-preset-btn');
      const pid = btn?.dataset?.preset;
      if (!pid || !UI_THEME_PRESETS[pid]) return;
      config.uiTheme = sanitizeUiTheme({ ...config.uiTheme, ...UI_THEME_PRESETS[pid], preset: pid });
      applyUiTheme(config.uiTheme);
      syncUiEditorForm();
      showToast(`已切换为「${UI_THEME_PRESETS[pid].label}」`);
    });
    $('btn-uie-save')?.addEventListener('click', () => {
      saveConfig(config);
      showToast('已保存当前界面样式配置');
    });
    $('btn-uie-reset')?.addEventListener('click', () => {
      config.uiTheme = { ...DEFAULT_UI_THEME };
      config.forceLandscape = true;
      saveConfig(config);
      applyUiTheme(config.uiTheme);
      syncUiEditorForm();
      onLayoutConfigChanged?.();
      showToast('已恢复默认「暮云星纱」界面样式');
    });
    $('btn-uie-export')?.addEventListener('click', async () => {
      const payload = JSON.stringify({ forceLandscape: config.forceLandscape, uiTheme: config.uiTheme }, null, 2);
      try {
        await HOST_WIN.navigator.clipboard.writeText(payload);
        showToast('已复制界面样式 JSON 到剪贴板');
      } catch {
        HOST_WIN.prompt('请复制下方界面样式 JSON：', payload);
      }
    });
    $('btn-uie-import')?.addEventListener('click', () => {
      const raw = HOST_WIN.prompt('请粘贴之前导出的界面样式 JSON：', '');
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        const nextTheme = parsed?.uiTheme ? parsed.uiTheme : parsed;
        config.uiTheme = sanitizeUiTheme(nextTheme);
        if (typeof parsed?.forceLandscape === 'boolean') config.forceLandscape = parsed.forceLandscape;
        saveConfig(config);
        applyUiTheme(config.uiTheme);
        syncUiEditorForm();
        onLayoutConfigChanged?.();
        showToast('已导入并应用界面样式');
      } catch {
        showToast('JSON 格式无效，未能导入');
      }
    });

    $('btn-reroll').addEventListener('click', () => {
      onManualReroll();
      renderRoom(currentRoomId, false);
      showToast(
        config.rosterMode === 'ds_five_showcase'
          ? `已重置 ${DEEPSEEK_ENCOUNTERS.length} 只大肥鱼的互动状态！`
          : SHOWCASE_CHAR_IDS[config.rosterMode]
            ? `已重置${CHARACTERS[SHOWCASE_CHAR_IDS[config.rosterMode]].name}全套立绘的互动状态，摆位不变。`
            : config.rosterMode === 'gemini_solo'
              ? '哈基米已重新抽选本轮点位。'
              : '已模拟新一轮生成：AI娘已重新分配到公寓各处！',
      );
    });

    $('btn-test-meta-egg')?.addEventListener('click', () => {
      const roundInfo = getRoundInfo();
      roundInfo.metaEgg = rollMetaEggState(`dev-force-${Date.now()}`, { force: true });
      renderRoom('living_room', currentRoomId !== 'living_room');
      showToast('已强制在茶话客厅刷新信号串线彩蛋（也可先点退出测试拦截）');
    });

    if (onClose && $('btn-close')) {
      $('btn-close').addEventListener('click', () => {
        const roundInfo = getRoundInfo();
        const me = roundInfo?.metaEgg;
        if (me?.active && !me.triggered && !me.exitIntercepted) {
          me.exitIntercepted = true;
          const closeBtn = $('btn-close');
          closeBtn.classList.remove('meta-intercept-shake');
          void closeBtn.offsetWidth;
          closeBtn.classList.add('meta-intercept-shake');
          showToast('诶，先别关——客厅里好像多了个人，过去看看？');
          if (currentRoomId !== 'living_room') {
            renderRoom('living_room', true);
          } else {
            renderRoom('living_room', false);
          }
          return;
        }
        onClose();
      });
    }

    const handleViewportResize = () => {
      syncPreviewForceLandscape();
      updateStageCanvasSize(false);
      paintRoomBackground(ROOM_DEFS[getVisualStageRoomId()]);
    };
    if (compactView.addEventListener) compactView.addEventListener('change', handleViewportResize);
    else compactView.addListener?.(handleViewportResize);
    view.addEventListener?.('resize', handleViewportResize);
    if (typeof view.ResizeObserver === 'function' && elStage) {
      try {
        const ro = new view.ResizeObserver(() => updateStageCanvasSize(false));
        ro.observe(elStage);
      } catch {}
    }

    // 应用界面主题并首次默认打开客厅
    applyUiTheme(config.uiTheme);
    renderRoom(currentRoomId, false);
    applyAuthorPreviewIfNeeded();

    return {
      refresh: () => {
        applyUiTheme(config.uiTheme);
        if (!gal.open) {
          applyAuthorPreviewIfNeeded();
          const rId = ROOM_DEFS[currentRoomId] ? currentRoomId : 'living_room';
          renderRoom(rId, false);
        }
      },
      closeStaleTheater: () => {
        if (gal.open && gal.source === 'tail_cache') closeGalgame();
      },
      closeHiddenCharTheater: () => {
        if (gal.open && !gal.historyReadOnly && gal.charId && !getEffectiveActiveCharInfo().activeSet.has(gal.charId)) {
          closeGalgame();
        }
      },
      resize: handleViewportResize,
      goToRoom: (rid) => {
        if (ROOM_DEFS[rid] && isRoomUnlocked(rid)) {
          selectedMinimapFloorId = ROOM_DEFS[rid]?.floorId || '1f';
          renderRoom(rid, true);
        }
      },
      openHistoryModal: () => {
        renderHistoryModal();
        modalHistory?.classList.add('open');
      },
      playHistoryFloor: (floorIdx = 0, sceneIdx = 0) => {
        const list = sanitizeFloorHistoryList(ensureChatTheaterState().floorHistory);
        const f = list[floorIdx];
        if (!f || !f.scenes[sceneIdx]) return false;
        startHistoryFloorScene(f.scenes[sceneIdx], f);
        return true;
      },
      applyAuthorPreview: (opts) => applyAuthorPreviewIfNeeded(opts || { force: true }),
      openUiEditor,
      onOpen: () => bgm.resumeOnOpen(),
      onHide: () => {
        restoreMetaHostTitle();
        bgm.pauseForHide();
      },
      destroy: () => {
        restoreMetaHostTitle();
        bgm.destroy();
      },
      getDiagnostics: () => {
        const vv = view.visualViewport;
        const tbRect = elTextbox?.getBoundingClientRect?.();
        const { w, h, rotated } = getStageViewportSize();
        const stNow = ensureChatTheaterState();
        return {
          scriptVersion: SCRIPT_VERSION,
          engineApi: ENGINE_API,
          innerWidth: view.innerWidth,
          innerHeight: view.innerHeight,
          stageWidth: w,
          stageHeight: h,
          canvasWidth: panState.canvasW,
          canvasHeight: panState.canvasH,
          maxPanX: Math.round(panState.maxX),
          maxPanY: Math.round(panState.maxY),
          previewForceLandscape: rotated,
          devicePixelRatio: view.devicePixelRatio || 1,
          orientation: w >= h ? 'landscape' : 'portrait',
          visualViewport: vv ? { width: Math.round(vv.width), height: Math.round(vv.height), offsetTop: Math.round(vv.offsetTop), offsetLeft: Math.round(vv.offsetLeft) } : null,
          currentRoomId,
          galOpen: gal.open,
          galRoomId: gal.open ? gal.roomId : '',
          stageRoomId: elStage?.dataset?.room || currentRoomId,
          historyReadOnly: Boolean(gal.historyReadOnly),
          toolbarStyle: config.uiTheme?.toolbarStyle || 'compact',
          textboxHeight: tbRect ? Math.round(tbRect.height) : 0,
          bgm: bgm.getState(),
          cache: { enabled: config.enableAssetCache !== false, ...assetCache.getDiagnostics(), lru: assetCache.getLruCounts() },
          content: {
            ...runtimeContentState,
            requestedRevision: runtimeContentState.requestedSfwRevision || config.contentRevision || 'auto',
            activeRevision: runtimeContentState.sfwRevision,
            pendingRevision: runtimeContentState.pendingSfwRevision,
            charCount: getAllCharIds().length,
            roomCount: getAllRoomOrder().length,
            floorCount: activeRegistry?.floorList?.length || 1,
          },
          floorHistoryCount: sanitizeFloorHistoryList(stNow.floorHistory).length,
          orphanedDeferredCount: getOrphanedDeferredLocks().length,
          refreshEveryFloors: sanitizeRefreshEveryFloors(config.refreshEveryFloors),
          activeCharIds: getActiveCharIds(),
          hiddenCharIds: getEffectiveActiveCharInfo().hiddenIds,
          aigirlsTalkFreq: readAigirlsTalkFreqState().effectiveFreq,
          ultraLightMode: readAigirlsTalkFreqState().isUltraLight,
          lastPlayback: gal.lastPlayback,
        };
      },
    };
  }

  // =========================================================================
  // 8. 启动逻辑：本地预览直接全屏挂载 / 酒馆环境挂载悬浮入口 + 尾块同步与提示词注入
  // =========================================================================
  let roundCounter = 1;
  let currentRound = {
    seed: 'init-1',
    tense: false,
    tensionReason: '',
    placements: rollPlacements('init-1', { pinGeminiInBedroom: true, preserveDeferred: true }),
    triggered: new Set(),
    metaEgg: rollMetaEggState('init-1'),
  };

  function getRoundInfo() {
    return currentRound;
  }

  function applyScenesToPlacements(placements, scenes) {
    if (!Array.isArray(scenes) || !scenes.length) return;
    const unlocked = new Set(getUnlockedRoomIds());
    const activeSet = new Set(getActiveCharIds());
    const resolveTargetRoomId = (sc) => {
      if (sc?.encounterId) {
        const enc = ENCOUNTER_MAP[sc.encounterId];
        if (enc && enc.charId === sc.charId && enc.src) {
          return getEncounterPose(sc.encounterId).roomId;
        }
      }
      return sc?.roomId || '';
    };
    // 先处理离开/非浴室的站位，再处理浴室，避免同轮换人进浴室时被尚未移走的旧站位误判占用
    const orderedScenes = [...scenes].sort((a, b) => {
      const aBath = resolveTargetRoomId(a) === 'bathroom' ? 1 : 0;
      const bBath = resolveTargetRoomId(b) === 'bathroom' ? 1 : 0;
      return aBath - bBath;
    });
    const bathroomBusyFor = (charId) => Object.values(placements).some((p) => p && p.charId !== charId && p.roomId === 'bathroom');
    for (const sc of orderedScenes) {
      if (!sc?.charId || !activeSet.has(sc.charId) || getDeferredLock(sc.charId, sc.charId)) continue;
      if (sc.encounterId) {
        const enc = ENCOUNTER_MAP[sc.encounterId];
        if (!enc || enc.charId !== sc.charId || !enc.src) continue;
        const pose = getEncounterPose(sc.encounterId);
        if (pose.roomId === 'bathroom' && bathroomBusyFor(sc.charId)) continue;
        if (unlocked.has(pose.roomId)) {
          placements[sc.charId] = {
            ...pose,
            charId: sc.charId,
            encounterId: sc.encounterId,
            costume: enc.costume || '常服',
            spotLabel: enc.shortLabel,
          };
          continue;
        }
      }
      if (sc.roomId && unlocked.has(sc.roomId)) {
        if (sc.roomId === 'bathroom' && bathroomBusyFor(sc.charId)) continue;
        const cur = placements[sc.charId];
        if (!cur || cur.roomId !== sc.roomId || cur.encounterId) {
          const sp = ROOM_DEFS[sc.roomId]?.spots?.[0];
          placements[sc.charId] = {
            charId: sc.charId,
            roomId: sc.roomId,
            spotId: sp?.id || '',
            x: sp?.x ?? 50,
            y: sp?.y ?? 76,
            spotLabel: sp?.label || ROOM_DEFS[sc.roomId]?.name || '',
            costume: sc.costume || resolveSceneCostume(sc.charId, { roomId: sc.roomId }),
          };
        } else if (sc.costume) {
          cur.costume = sc.costume;
        }
      }
    }
  }

  function isItemDropOneTime(drop) {
    return Boolean(drop && (drop.unique === true || drop.category === 'panty'));
  }

  function rollItemDrops(seedText, { forceAll = false } = {}) {
    const urlDrops = IS_DEV ? String(new URLSearchParams(HOST_WIN.location?.search || '').get('drops') || '').trim().toLowerCase() : '';
    const showAll = Boolean(forceAll || urlDrops === 'all' || config?.rosterMode === 'drops_showcase');
    if (!showAll && config?.enableItemDrops === false) return [];
    const unlocked = new Set(getUnlockedRoomIds());
    const activeCharSet = new Set(getActiveCharIds());
    const dlcOk = isDlcAllowed();
    const stNow = ensureChatTheaterState();
    const collectedSet = new Set(Array.isArray(stNow.collectedItemDropIds) ? stNow.collectedItemDropIds : []);
    const candidates = getAllItemDrops().filter((dp) => {
      if (!dp || !dp.id) return false;
      const pose = getItemDropPose(dp.id);
      if (!unlocked.has(pose.roomId)) return false;
      if (dp.nsfw && !dlcOk) return false;
      if (!showAll && isItemDropOneTime(dp) && collectedSet.has(dp.id)) return false;
      if (!showAll && dp.charId && !activeCharSet.has(dp.charId)) return false;
      return true;
    });
    if (showAll) {
      return candidates.map((dp) => ({ dropId: dp.id, ...getItemDropPose(dp.id) }));
    }
    if (!candidates.length) return [];
    // 与正常彩蛋概率保持一致（ITEM_DROP_PROBABILITY === META_EGG_PROBABILITY === 2%），
    // 每轮全局仅判定一次，命中后按 weight 加权抽取 1 件彩蛋物品
    const rng = makeRng(hashSeed(`item-drops-2pct:${seedText || 'init'}`));
    if (rng() >= ITEM_DROP_PROBABILITY) return [];
    const totalWeight = candidates.reduce((sum, dp) => sum + (Number.isFinite(dp.weight) && dp.weight > 0 ? dp.weight : 1), 0);
    let cursor = rng() * Math.max(0.0001, totalWeight);
    let chosen = candidates[candidates.length - 1];
    for (const dp of candidates) {
      cursor -= (Number.isFinite(dp.weight) && dp.weight > 0 ? dp.weight : 1);
      if (cursor <= 0) {
        chosen = dp;
        break;
      }
    }
    return chosen ? [{ dropId: chosen.id, ...getItemDropPose(chosen.id) }] : [];
  }

  function resolveDropBagItem(drop) {
    const pose = getItemDropPose(drop.id);
    const roomName = ROOM_DEFS[pose.roomId]?.name || '云端茶话会';
    const rawBag = isPlainObject(drop.bagItem) ? drop.bagItem : {};
    const itemName = resolveDropText(rawBag.name || drop.title || drop.id, drop).trim();
    const quality = resolveDropText(rawBag.quality || '普通', drop).trim() || '普通';
    const itemType = resolveDropText(rawBag.type || (drop.category === 'panty' ? '贴身衣物' : '特殊物品'), drop).trim();
    const defaultTags = ['云端茶话会', '彩蛋物品'];
    if (drop.charId) defaultTags.push(resolveDropText('{{charName}}', drop));
    const rawTags = Array.isArray(rawBag.tags) && rawBag.tags.length ? rawBag.tags : defaultTags;
    const tags = [...new Set(rawTags.map((t) => resolveDropText(t, drop).trim()).filter(Boolean))];
    const effects = {};
    if (isPlainObject(rawBag.effects) && Object.keys(rawBag.effects).length) {
      for (const [k, v] of Object.entries(rawBag.effects)) {
        const rk = resolveDropText(k, drop).trim();
        const rv = resolveDropText(v, drop).trim();
        if (rk && rv) effects[rk] = rv;
      }
    } else {
      effects['来源'] = `云端茶话会 · ${roomName}拾取`;
    }
    const desc = resolveDropText(rawBag.desc || drop.storyPrompt || drop.title || '', drop).trim();
    return {
      itemName,
      roomName,
      entry: {
        品质: quality,
        类型: itemType,
        数量: 1,
        标签: tags,
        效果: effects,
        描述: desc,
      },
    };
  }

  function isHostGeneratingDom() {
    if (isHostStreaming()) return true;
    try {
      const stop = HOST_WIN.document?.getElementById('mes_stop');
      if (!stop) return false;
      const cs = HOST_WIN.getComputedStyle?.(stop);
      return cs ? cs.display !== 'none' : false;
    } catch {
      return false;
    }
  }

  async function writeItemDropToMvuBag(drop) {
    const resolved = resolveDropBagItem(drop);
    const mvu = HOST_WIN.Mvu || window.Mvu || globalThis.Mvu;
    if (!mvu?.getMvuData || !mvu?.replaceMvuData) {
      return { ok: false, reason: 'no_mvu', itemName: resolved.itemName, count: 0 };
    }
    if (isHostGeneratingDom()) {
      return { ok: false, reason: 'generating', itemName: resolved.itemName, count: 0 };
    }
    // 优先写入最新楼层；若最新楼层恰好是玩家消息不含 stat_data，则自动回退到最新 AI 楼层，确保本轮即时入包
    const tryOptions = [{ type: 'message', message_id: 'latest' }];
    const { latestAiId } = getChatAiTurnStats();
    if (typeof latestAiId === 'number' && latestAiId >= 0) {
      tryOptions.push({ type: 'message', message_id: latestAiId });
    }
    let targetOption = null;
    let data = null;
    for (const opt of tryOptions) {
      try {
        const candidate = JSON.parse(JSON.stringify(mvu.getMvuData(opt) ?? {}));
        if (isPlainObject(candidate?.stat_data) && isPlainObject(candidate.stat_data['主角'])) {
          targetOption = opt;
          data = candidate;
          break;
        }
      } catch {}
    }
    if (!targetOption || !data) {
      return { ok: false, reason: 'no_stat_data', itemName: resolved.itemName, count: 0 };
    }
    if (!isPlainObject(data.stat_data['主角']['背包'])) {
      data.stat_data['主角']['背包'] = {};
    }
    const bag = data.stat_data['主角']['背包'];
    const existing = bag[resolved.itemName];
    let nextCount = 1;
    if (isPlainObject(existing)) {
      nextCount = Math.max(1, (Number(existing['数量']) || 0) + 1);
      bag[resolved.itemName] = {
        品质: existing['品质'] || resolved.entry['品质'],
        类型: existing['类型'] || resolved.entry['类型'],
        数量: nextCount,
        标签: Array.isArray(existing['标签']) && existing['标签'].length ? existing['标签'] : resolved.entry['标签'],
        效果: isPlainObject(existing['效果']) && Object.keys(existing['效果']).length ? existing['效果'] : resolved.entry['效果'],
        描述: existing['描述'] || resolved.entry['描述'],
      };
    } else {
      bag[resolved.itemName] = { ...resolved.entry, 数量: 1 };
    }
    try {
      await mvu.replaceMvuData(data, targetOption);
    } catch {
      return { ok: false, reason: 'write_failed', itemName: resolved.itemName, count: 0 };
    }
    try {
      await getSTContext()?.saveChat?.();
    } catch {}
    try {
      const helper = HOST_WIN.TavernHelper || window.TavernHelper;
      const refreshId = typeof targetOption.message_id === 'number'
        ? targetOption.message_id
        : helper?.getLastMessageId?.();
      if (typeof refreshId === 'number' && refreshId >= 0) {
        await helper?.refreshOneMessage?.(refreshId);
      }
    } catch {}
    return { ok: true, reason: 'written', itemName: resolved.itemName, count: nextCount };
  }

  function buildItemDropStoryInjection(st) {
    const list = Array.isArray(st?.pendingStoryDrops) ? st.pendingStoryDrops.filter((x) => x && x.storyPrompt) : [];
    if (!list.length) return '';
    const lines = [
      '<云端茶话会拾取物品>',
      '以下是 <user> 刚刚在云端茶话会房间中拾取并收好的彩蛋物品。请在本轮正文回复中按气氛自然承接（不抢占主线节奏）：',
    ];
    for (const item of list) {
      const bagNote = item.writtenToBag
        ? `（该物品已直接写入主角背包变量「主角.背包.${item.bagItemName || item.title}」，当前数量 ×${item.bagCount || 1}，请勿重复用变量指令添加）`
        : `（若需入包，请写入「主角.背包.${item.bagItemName || item.title}」）`;
      lines.push(`- 【${item.bagItemName || item.title}】（${item.roomName || '云端茶话会'}）：${item.storyPrompt}${bagNote}`);
    }
    lines.push('</云端茶话会拾取物品>');
    return lines.join('\n');
  }

  function syncItemDropPromptInjection() {
    if (IS_PREVIEW) return;
    const st = ensureChatTheaterState();
    const content = buildItemDropStoryInjection(st);
    const injectPrompts = getHelper('injectPrompts');
    const uninjectPrompts = getHelper('uninjectPrompts');
    const ctx = getSTContext();
    if (content) {
      if (injectPrompts) {
        try {
          injectPrompts([{
            id: ITEM_DROP_PROMPT_ID,
            position: 'in_chat',
            depth: 0,
            role: 'system',
            should_scan: false,
            content,
          }]);
          return;
        } catch {}
      }
      if (typeof ctx?.setExtensionPrompt === 'function') {
        try {
          ctx.setExtensionPrompt(ITEM_DROP_PROMPT_ID, content, 1, 0, false, 0);
        } catch {}
      }
    } else {
      if (uninjectPrompts) {
        try { uninjectPrompts([ITEM_DROP_PROMPT_ID]); } catch {}
      }
      if (typeof ctx?.setExtensionPrompt === 'function') {
        try { ctx.setExtensionPrompt(ITEM_DROP_PROMPT_ID, '', 1, 0, false, 0); } catch {}
      }
    }
  }

  function tryFillHostInputDraft(draftText) {
    if (IS_PREVIEW || !draftText) return false;
    try {
      const ta = HOST_WIN.document?.querySelector('#send_textarea');
      if (!ta || ta.disabled) return false;
      if (String(ta.value || '').trim()) return false;
      ta.value = draftText;
      ta.dispatchEvent(new HOST_WIN.Event('input', { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  }

  async function commitItemDropToStory(drop) {
    if (!drop || !drop.id) return { ok: false, reason: 'invalid', writtenToBag: false, filledInput: false };
    const resolved = resolveDropBagItem(drop);
    const bagRes = IS_PREVIEW
      ? { ok: false, reason: 'preview', itemName: resolved.itemName, count: 0 }
      : await writeItemDropToMvuBag(drop);
    if (!bagRes.ok && bagRes.reason === 'generating') {
      return { ok: false, reason: 'generating', writtenToBag: false, bagItemName: resolved.itemName, title: resolved.itemName };
    }
    const st = ensureChatTheaterState();
    if (!Array.isArray(st.pendingStoryDrops)) st.pendingStoryDrops = [];
    if (!Array.isArray(st.collectedItemDropIds)) st.collectedItemDropIds = [];
    if (isItemDropOneTime(drop) && !st.collectedItemDropIds.includes(drop.id)) {
      st.collectedItemDropIds.push(drop.id);
    }
    const storyPrompt = resolveDropText(drop.storyPrompt, drop);
    const title = resolveDropText(drop.title, drop);
    const { aiCount } = !IS_PREVIEW ? getChatAiTurnStats() : { aiCount: 0 };
    st.pendingStoryDrops = st.pendingStoryDrops.filter((x) => x && x.id !== drop.id);
    st.pendingStoryDrops.push({
      id: drop.id,
      title,
      bagItemName: bagRes.itemName || resolved.itemName,
      bagCount: bagRes.ok ? bagRes.count : 1,
      writtenToBag: Boolean(bagRes.ok),
      roomName: resolved.roomName,
      storyPrompt,
      floorAiCount: aiCount,
      takenAt: Date.now(),
    });
    if (st.pendingStoryDrops.length > 5) st.pendingStoryDrops = st.pendingStoryDrops.slice(-5);
    saveTheaterState();
    saveLoungeMemoryToChat(`在${resolved.roomName}拾取并收好了「${bagRes.itemName || title}」：${storyPrompt}`);
    syncItemDropPromptInjection();
    const draft = drop.chatDraft ? resolveDropText(drop.chatDraft, drop) : '';
    const filledInput = tryFillHostInputDraft(draft);
    return {
      ok: true,
      writtenToBag: Boolean(bagRes.ok),
      bagReason: bagRes.reason,
      bagItemName: bagRes.itemName || resolved.itemName,
      bagCount: bagRes.ok ? bagRes.count : 1,
      filledInput,
      title,
      storyPrompt,
    };
  }

  function consumeDeliveredStoryDrops(currentAiCount) {
    const st = ensureChatTheaterState();
    if (!Array.isArray(st.pendingStoryDrops) || !st.pendingStoryDrops.length) return false;
    const before = st.pendingStoryDrops.length;
    st.pendingStoryDrops = st.pendingStoryDrops.filter((x) => x && Number(x.floorAiCount || 0) >= currentAiCount);
    if (st.pendingStoryDrops.length !== before) {
      saveTheaterState();
      syncItemDropPromptInjection();
      return true;
    }
    return false;
  }

  function rerollRound(seedText, opts = {}) {
    if (!isDialoguePlayingFn()) flushPendingContentUpdate();
    roundCounter += 1;
    const seed = seedText || `manual-${roundCounter}-${Date.now()}`;
    const rollSeed = opts.rollSeed || seed;
    const placements = rollPlacements(rollSeed, {
      pinGeminiInBedroom: Boolean(opts.pinGeminiInBedroom),
      preserveDeferred: opts.preserveDeferred !== false,
    });
    if (!opts.skipScenePlacementOverride && Array.isArray(opts.scenes)) {
      applyScenesToPlacements(placements, opts.scenes);
    }
    currentRound = {
      seed,
      tense: Boolean(opts.tense),
      tensionReason: String(opts.tensionReason || ''),
      placements,
      triggered: new Set(),
      metaEgg: rollMetaEggState(rollSeed, { force: Boolean(opts.forceMetaEgg) }),
      itemDrops: rollItemDrops(rollSeed, { forceAll: Boolean(opts.forceAllDrops) }),
      takenDrops: new Set(),
    };
  }

  function reconcileRoundForActiveChars() {
    const activeIds = getActiveCharIds();
    const activeSet = new Set(activeIds);
    const placements = currentRound?.placements && typeof currentRound.placements === 'object'
      ? currentRound.placements
      : (currentRound.placements = {});

    for (const cid of Object.keys(placements)) {
      if (!activeSet.has(cid)) {
        delete placements[cid];
      }
    }

    const desiredCount = SHOWCASE_CHAR_IDS[config?.rosterMode]
      ? activeIds.length
      : Math.min(activeIds.length, MAX_ROUND_ACTORS);
    const currentCount = Object.keys(placements).length;
    const st = ensureChatTheaterState();

    if (currentCount < desiredCount) {
      const seedBase = st.lastPlacementSeed || currentRound.seed || `active-${Date.now()}`;
      const fresh = rollPlacements(seedBase, { pinGeminiInBedroom: false, preserveDeferred: true });
      if (!st.usedExpectedTarget && st.scenes && typeof st.scenes === 'object') {
        applyScenesToPlacements(fresh, Object.values(st.scenes));
      }
      const unlocked = getUnlockedRoomIds();
      const hasBathroomOccupant = (excludeCid) => Object.values(placements).some((p) => p && p.charId !== excludeCid && p.roomId === 'bathroom');

      for (const cid of activeIds) {
        if (Object.keys(placements).length >= desiredCount) break;
        if (placements[cid]) continue;
        let picked = fresh[cid];
        if (picked && picked.roomId === 'bathroom' && hasBathroomOccupant(cid)) {
          const safeEnc = (ENCOUNTERS_BY_CHAR[cid] || []).find((enc) => {
            if (!enc?.src) return false;
            const pose = getEncounterPose(enc.id);
            return pose.roomId !== 'bathroom' && unlocked.includes(pose.roomId);
          });
          if (safeEnc) {
            const pose = getEncounterPose(safeEnc.id);
            picked = { ...pose, charId: cid, encounterId: safeEnc.id, costume: safeEnc.costume || '常服', spotLabel: safeEnc.shortLabel };
          } else {
            const safeRoom = unlocked.find((rid) => rid !== 'bathroom') || 'living_room';
            const sp = ROOM_DEFS[safeRoom]?.spots?.[0];
            picked = {
              charId: cid,
              roomId: safeRoom,
              spotId: sp?.id || '',
              x: sp?.x ?? 50,
              y: sp?.y ?? 76,
              spotLabel: sp?.label || ROOM_DEFS[safeRoom]?.name || '',
              costume: resolveSceneCostume(cid, { roomId: safeRoom }),
            };
          }
        }
        if (picked) {
          placements[cid] = picked;
        }
      }
    }

    if (st.pendingTailTarget) {
      st.pendingTailTarget = null;
      saveTheaterState();
    }
  }

  let activeRosterChangedHook = null;

  function setActiveCharIds(nextIds) {
    const allIds = getAllCharIds();
    const allSet = new Set(allIds);
    let normalized = [];
    if (nextIds === 'all' || nextIds === null) {
      normalized = [];
    } else if (Array.isArray(nextIds)) {
      const cleaned = sanitizeActiveCharIds(nextIds).filter((id) => allSet.has(id));
      if (!cleaned.length) {
        return { ok: false, error: '至少保留 1 位活跃 AI 娘', ...getEffectiveActiveCharInfo() };
      }
      normalized = cleaned.length >= allIds.length ? [] : allIds.filter((id) => cleaned.includes(id));
    } else {
      return { ok: false, error: '活跃角色参数无效', ...getEffectiveActiveCharInfo() };
    }

    config.activeCharIds = normalized;
    saveConfig(config);
    reconcileRoundForActiveChars();
    activeRosterChangedHook?.();
    return { ok: true, ...getEffectiveActiveCharInfo() };
  }

  function isAllUnlockedSpotsSame(a, b) {
    if (!a || !b) return false;
    const keys = Object.keys(a).filter((cid) => !getDeferredLock(cid, cid));
    if (!keys.length) return false;
    return keys.every((cid) => {
      const pa = a[cid];
      const pb = b[cid];
      return Boolean(pa && pb && pa.roomId === pb.roomId && (pa.encounterId || '') === (pb.encounterId || ''));
    });
  }

  function getTailGenerationTurn(opts = {}) {
    const { aiCount, latestAiId } = getChatAiTurnStats();
    const genType = String(opts?.generationType || '').toLowerCase();
    // 锁定版宿主在 GENERATION_AFTER_COMMANDS 后才删除被重新生成的回复；
    // 「续写(continue)」与 swipe 一样作用于当前最后一条 AI 回复，不新增 AI 楼层计数。
    const isSameTurn = genType === 'swipe' || genType === 'continue'
      || (genType === 'regenerate' && latestAiId >= 0 && readRecentMessages(1)[0]?.id === latestAiId);
    return { genType, isSwipe: isSameTurn, latestAiId, targetAiCount: isSameTurn ? aiCount : aiCount + 1 };
  }

  function getOrBuildNextTailTarget(opts = {}) {
    const st = ensureChatTheaterState();
    const { genType, isSwipe, latestAiId, targetAiCount } = getTailGenerationTurn(opts);
    const latestSwipeId = latestAiId >= 0 ? readLatestSwipeId(latestAiId) : 0;
    const deferredSig = Object.keys(st.deferredRest || {}).sort().join(',');
    const rosterSig = `${config?.rosterMode || 'all_four'}:${MAX_ROUND_ACTORS}:${getActiveCharIds().join(',')}:${getUnlockedRoomIds().join(',')}`;
    const slotKey = isSwipe
      ? `swipe:${st.chatKey}:${latestAiId}:${roundCounter}:${Date.now()}`
      : `next:${st.chatKey}:msg-${latestAiId}-s${latestSwipeId}:ai-${targetAiCount}`;
    const existing = st.pendingTailTarget;
    if (!isSwipe && existing && existing.slotKey === slotKey && existing.deferredSig === deferredSig && existing.rosterSig === rosterSig && existing.placements) {
      return existing.placements;
    }
    let nextSeed = slotKey;
    let targetPlacements = rollPlacements(nextSeed, { pinGeminiInBedroom: false, preserveDeferred: true });
    if (isAllUnlockedSpotsSame(targetPlacements, currentRound?.placements)) {
      nextSeed = `${slotKey}:nudged`;
      targetPlacements = rollPlacements(nextSeed, { pinGeminiInBedroom: false, preserveDeferred: true });
    }
    st.pendingTailTarget = {
      slotKey,
      seed: nextSeed,
      deferredSig,
      rosterSig,
      isSwipe,
      generationType: genType,
      targetAiCount,
      targetMsgId: isSwipe ? latestAiId : -1,
      placements: targetPlacements,
    };
    saveTheaterState();
    return targetPlacements;
  }

  function reconcileRollbackOnIntervalChange(nextInterval) {
    const st = ensureChatTheaterState();
    const interval = sanitizeRefreshEveryFloors(nextInterval);
    if (interval <= 1) {
      if (!st.rollbackNextAiCount && !st.rollbackThroughAiCount) return;
      st.rollbackNextAiCount = 0;
      st.rollbackThroughAiCount = 0;
      saveTheaterState();
      return;
    }
    if (!st.rollbackNextAiCount) return;
    if (st.lastRefreshAiCount > 0) {
      st.rollbackNextAiCount = 0;
    } else {
      const { aiCount } = getChatAiTurnStats();
      st.rollbackNextAiCount = Math.min(st.rollbackNextAiCount, aiCount + interval);
    }
    saveTheaterState();
  }

  function shouldRefreshTheater(st, targetAiCount, { sameFloor = false, replacement = false } = {}) {
    const interval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
    if (replacement && (sameFloor || interval <= 1)) return true;
    if (interval <= 1) return true;
    if (targetAiCount <= st.rollbackThroughAiCount) return false;
    if (st.rollbackNextAiCount) return targetAiCount >= st.rollbackNextAiCount;
    if (!st.lastFloorKey || st.lastRefreshAiCount <= 0) return true;
    if (st.sceneCarryFloorNumber > 0 && st.sceneCarryAiCount > 0 && targetAiCount > st.sceneCarryAiCount && st.lastRefreshAiCount >= st.sceneCarryAiCount) {
      return true;
    }
    return targetAiCount - st.lastRefreshAiCount >= interval;
  }

  function shouldInjectTailPromptForNextReply(opts = {}) {
    if (!config?.enableTailPrompt) return false;
    const st = ensureChatTheaterState();
    const { genType, isSwipe, latestAiId, targetAiCount } = getTailGenerationTurn(opts);
    const replacement = isSwipe || genType === 'regenerate';
    const sameFloor = st.lastRefreshAiCount > 0 && targetAiCount === st.lastRefreshAiCount
      && (latestAiId === st.lastRefreshMsgId || (genType === 'regenerate' && latestAiId < st.lastRefreshMsgId));
    return shouldRefreshTheater(st, targetAiCount, { sameFloor, replacement });
  }

  function syncTailPromptInjection(placements = null, opts = {}) {
    if (IS_PREVIEW) return;
    syncItemDropPromptInjection();
    const injectPrompts = getHelper('injectPrompts');
    const uninjectPrompts = getHelper('uninjectPrompts');
    const ctx = getSTContext();
    const shouldInject = shouldInjectTailPromptForNextReply(opts);
    let content = '';
    if (shouldInject) {
      const targetPlacements = placements || getOrBuildNextTailTarget(opts);
      const targetSeed = ensureChatTheaterState().pendingTailTarget?.seed || currentRound?.seed || '';
      const targetMetaEgg = targetSeed && config?.metaEggPresetDone && config?.enableMetaEgg !== false
        ? rollMetaEggState(targetSeed, { mode: 'followup' })
        : { active: false };
      content = buildTailPromptContent(targetPlacements, {
        metaEggActive: Boolean(targetMetaEgg?.active && !targetMetaEgg.isFirstPreset),
      });
    } else {
      const st = ensureChatTheaterState();
      if (st.pendingTailTarget) {
        st.pendingTailTarget = null;
        saveTheaterState();
      }
      if (config?.enableTailPrompt) {
        const interval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
        const { targetAiCount } = getTailGenerationTurn(opts);
        const nextRefresh = st.rollbackNextAiCount || (st.lastRefreshAiCount + interval);
        const remainingFloors = Math.max(1, nextRefresh - targetAiCount);
        const resumeHint = remainingFloors === 1
          ? '再过 1 楼（下一轮回复）恢复输出茶话会小剧场'
          : `再过 ${remainingFloors} 楼后恢复输出茶话会小剧场`;
        content = `本轮照常输出正文及本轮所需的变量更新，禁止在末尾输出 <details class="teahouse-tail">、@scene/@end 或任何茶话会小剧场尾块；本次仅按刷新间隔暂跳，${resumeHint}（请勿因此永久取消后续小剧场）。不要在回复中说明本轮跳过小剧场。`;
      }
    }

    if (content) {
      if (injectPrompts) {
        try {
          injectPrompts([{
            id: TAIL_PROMPT_ID,
            position: 'in_chat',
            depth: 0,
            role: 'system',
            should_scan: false,
            content,
          }]);
          return;
        } catch {}
      }
      if (typeof ctx?.setExtensionPrompt === 'function') {
        try {
          ctx.setExtensionPrompt(TAIL_PROMPT_ID, content, 1, 0, false, 0);
        } catch {}
      }
    } else {
      if (uninjectPrompts) {
        try { uninjectPrompts([TAIL_PROMPT_ID]); } catch {}
      }
      if (typeof ctx?.setExtensionPrompt === 'function') {
        try { ctx.setExtensionPrompt(TAIL_PROMPT_ID, '', 1, 0, false, 0); } catch {}
      }
    }
  }

  if (IS_PREVIEW) {
    const ui = mountLoungeUI(document, {
      onClose: PREVIEW_OPTIONS.frame ? () => ui.goToRoom('living_room') : null,
      getRoundInfo,
      onManualReroll: () => rerollRound(),
      onStateChanged: () => ui?.refresh?.(),
    });
    activeRosterChangedHook = () => {
      ui?.closeHiddenCharTheater?.();
      ui?.refresh?.();
    };
    Promise.all([refreshRuntimeManifests(false), refreshContentPacks({ force: false })]).then(() => {
      reconcileRoundForActiveChars();
      ui?.refresh?.();
      ui?.applyAuthorPreview?.();
    });
    HOST_WIN[INSTANCE_KEY] = {
      ui,
      rerollRound,
      setActiveCharIds,
      getActiveCharIds,
      spawnMetaEgg: () => { currentRound.metaEgg = rollMetaEggState(`manual-egg-${Date.now()}`, { force: true }); ui?.goToRoom?.('living_room'); ui?.refresh?.(); return currentRound.metaEgg; },
      refreshRuntimeManifests,
      refreshContentPacks,
      flushPendingContentUpdate,
      parseTailTheaterBlock,
      recordFloorHistoryFromText: (rawText, { msgId = 0, floorNumber = 1, swipeId = 0 } = {}) => {
        const st = ensureChatTheaterState();
        const parsed = parseTailTheaterBlock(rawText);
        const fk = `floor-${msgId}-${swipeId}-${hashSeed(rawText)}`;
        const ok = recordFloorHistoryEntry(st, { msgId, floorNumber, floorKey: fk, swipeId, rawText, parsed });
        if (ok) saveTheaterState();
        ui?.refresh?.();
        return ok;
      },
      getState: () => ({ version: SCRIPT_VERSION, engineApi: ENGINE_API, config, theaterState: ensureChatTheaterState(), currentRound, runtimeManifestState, runtimeContentState }),
      ENGINE_API,
      getDiagnostics: () => ui?.getDiagnostics?.() || null,
      destroy: () => { ui?.destroy?.(); assetCache.revokeAll(); },
    };
    return;
  }

  // 酒馆宿主模式：创建悬浮入口按钮 + 隔离全屏 iframe + 隐藏尾块样式
  const hostDoc = HOST_WIN.document;
  const FAB_ID = 'aigirls-lounge-fab';
  const FRAME_ID = 'aigirls-lounge-frame';
  const HOST_STYLE_ID = 'aigirls-lounge-host-style';
  hostDoc.getElementById(FAB_ID)?.remove();
  hostDoc.getElementById(FRAME_ID)?.remove();
  hostDoc.getElementById(HOST_STYLE_ID)?.remove();

  const hostStyle = hostDoc.createElement('style');
  hostStyle.id = HOST_STYLE_ID;
  hostStyle.textContent = [
    '#chat .mes_text details.teahouse-tail,',
    '#chat .mes_text details.custom-teahouse-tail,',
    '#chat .mes_text details[data-teahouse],',
    '#chat .mes_text teahouse-theater,',
    '#chat .mes_text custom-teahouse-theater {',
    '  display: none !important;',
    '}',
    `#${FAB_ID} {`,
    '  position: fixed !important; top: 0; left: 0; z-index: 9980 !important;',
    '  width: 54px; height: 54px; padding: 0 !important; margin: 0 !important;',
    '  border: 0 !important; border-radius: 50% !important;',
    '  background: radial-gradient(circle at 35% 30%, #4c3785 0%, #1c1a36 72%) !important;',
    '  box-shadow: 0 8px 22px rgba(10, 12, 28, 0.52), 0 0 0 1.5px rgba(243, 201, 121, 0.58) !important;',
    '  color: #f5f3ff; cursor: grab;',
    '  user-select: none; -webkit-user-select: none; touch-action: none;',
    '  -webkit-tap-highlight-color: transparent;',
    '  display: flex !important; align-items: center; justify-content: center;',
    '  overflow: visible !important;',
    '  transition: left 0.34s cubic-bezier(0.22, 1, 0.36, 1), top 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.28s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), filter 0.28s ease, box-shadow 0.25s ease;',
    '}',
    `@media (max-width: 600px) { #${FAB_ID} { width: 50px; height: 50px; } }`,
    `#${FAB_ID}:hover:not(.dragging) {`,
    '  opacity: 1 !important; transform: translate3d(0, -1px, 0) scale(1.05);',
    '  box-shadow: 0 10px 26px rgba(18, 16, 46, 0.62), 0 0 14px rgba(243, 201, 121, 0.45) !important;',
    '}',
    `#${FAB_ID}.dragging {`,
    '  cursor: grabbing; transition: none !important; opacity: 1 !important;',
    '  transform: scale(1.08) !important;',
    '  box-shadow: 0 14px 32px rgba(10, 12, 28, 0.68), 0 0 18px rgba(196, 181, 253, 0.55) !important;',
    '}',
    `#${FAB_ID}.docked:not(.dragging) { opacity: 0.34; }`,
    `#${FAB_ID}.docked.side-right:not(.dragging) { transform: translate3d(62%, 0, 0); }`,
    `#${FAB_ID}.docked.side-left:not(.dragging) { transform: translate3d(-62%, 0, 0); }`,
    `#${FAB_ID}.docked:hover:not(.dragging) { opacity: 1; transform: translate3d(0, 0, 0) scale(1.04); }`,
    `#${FAB_ID}.tense {`,
    '  box-shadow: 0 8px 22px rgba(32, 10, 16, 0.6), 0 0 0 2px rgba(248, 113, 113, 0.78) !important;',
    '}',
    `#${FAB_ID}.tense .lg-fab-img { filter: saturate(0.45) brightness(0.84); }`,
    `#${FAB_ID}.all-done .lg-fab-img { filter: brightness(0.92); }`,
    `#${FAB_ID} .lg-fab-img {`,
    '  width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block;',
    '  pointer-events: none; user-select: none; -webkit-user-drag: none;',
    '  transition: filter 0.25s ease, opacity 0.2s ease;',
    '}',
    `#${FAB_ID} .lg-fab-fallback {`,
    '  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;',
    '  font-size: 24px; line-height: 1; pointer-events: none;',
    '}',
    `#${FAB_ID}.img-loaded .lg-fab-fallback { display: none; }`,
    `#${FAB_ID} .lg-fab-badge {`,
    '  position: absolute; top: -3px; right: -3px; min-width: 19px; height: 19px; padding: 0 5px;',
    '  border-radius: 999px; background: #f59e0b; color: #1b1304; border: 1.5px solid #16182c;',
    '  font: 800 11px/16px "PingFang SC","Microsoft YaHei",system-ui,sans-serif;',
    '  text-align: center; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);',
    '  pointer-events: none; box-sizing: border-box;',
    '}',
    `#${FAB_ID} .lg-fab-badge.tense { background: #ef4444; color: #fff5f5; padding: 0 4px; font-size: 10px; }`,
    `#${FAB_ID} .lg-fab-pin {`,
    '  position: absolute; bottom: -3px; left: -3px; min-width: 19px; height: 18px; padding: 0 4px;',
    '  border-radius: 999px; background: #38bdf8; color: #082f49; border: 1.5px solid #16182c;',
    '  font: 800 10px/15px "PingFang SC","Microsoft YaHei",system-ui,sans-serif;',
    '  text-align: center; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);',
    '  pointer-events: none; box-sizing: border-box;',
    '}',
    `#${FAB_ID}.docked.side-right .lg-fab-badge { right: auto; left: -3px; }`,
    `#${FAB_ID}.docked.side-left .lg-fab-pin { left: auto; right: -3px; }`,
  ].join('\n');
  hostDoc.head?.appendChild(hostStyle);

  function hideTailBlocksInChatDom() {
    try {
      const chatRoot = hostDoc.querySelector('#chat');
      if (!chatRoot) return;
      const detailsList = chatRoot.querySelectorAll('.mes_text details');
      for (const el of detailsList) {
        if (el.dataset?.teahouseHidden === '1') continue;
        const cls = String(el.className || '');
        const summary = el.querySelector('summary')?.textContent?.trim() || '';
        if (/teahouse-tail|custom-teahouse-tail/.test(cls) || el.dataset?.teahouse || /^(?:云端)?茶话会(?:小)?剧场/.test(summary)) {
          el.dataset.teahouseHidden = '1';
          el.style.setProperty('display', 'none', 'important');
          el.setAttribute('aria-hidden', 'true');
        }
      }
      const pList = chatRoot.querySelectorAll('.mes_text p');
      for (const p of pList) {
        if (p.dataset?.teahouseHidden === '1') continue;
        const t = String(p.textContent || '').trim();
        if (/^(?:@scene\s+who=|@choice(?:\b|[\s:：=])|@branch(?:\b|[1-9])|@end\b)/i.test(t)) {
          p.dataset.teahouseHidden = '1';
          p.style.setProperty('display', 'none', 'important');
          p.setAttribute('aria-hidden', 'true');
        }
      }
    } catch {}
  }

  const fab = hostDoc.createElement('button');
  fab.id = FAB_ID;
  fab.type = 'button';
  fab.setAttribute('aria-label', '云端茶话会（可拖动调整位置）');
  const fabFallback = hostDoc.createElement('span');
  fabFallback.className = 'lg-fab-fallback';
  fabFallback.setAttribute('aria-hidden', 'true');
  fabFallback.textContent = '☕';
  const fabImg = hostDoc.createElement('img');
  fabImg.className = 'lg-fab-img';
  fabImg.setAttribute('alt', '云端茶话会');
  fabImg.setAttribute('draggable', 'false');
  fabImg.style.opacity = '0';
  fabImg.addEventListener('load', () => {
    fabImg.style.opacity = '1';
    fab.classList.add('img-loaded');
  });
  fabImg.addEventListener('error', () => {
    const raw = fabImg.dataset.rawUrl || '';
    if (raw && fabImg.src !== raw) {
      fabImg.src = raw;
      return;
    }
    fabImg.style.opacity = '0';
    fab.classList.remove('img-loaded');
  });
  const fabBadge = hostDoc.createElement('span');
  fabBadge.className = 'lg-fab-badge';
  fabBadge.hidden = true;
  const fabPin = hostDoc.createElement('span');
  fabPin.className = 'lg-fab-pin';
  fabPin.hidden = true;
  fab.appendChild(fabFallback);
  fab.appendChild(fabImg);
  fab.appendChild(fabBadge);
  fab.appendChild(fabPin);
  hostDoc.body.appendChild(fab);

  let frame = null;
  let uiApi = null;
  let visible = false;
  let fabIconUrlLoaded = '';
  let fabDockTimer = null;
  let fabSuppressClickUntil = 0;
  const fabDrag = { active: false, moved: false, pointerId: null, startX: 0, startY: 0, origLeft: 0, origTop: 0, curLeft: 0, curTop: 0 };

  function getHostViewport() {
    const vv = HOST_WIN.visualViewport;
    const w = Math.max(240, Math.round(vv?.width || HOST_WIN.innerWidth || window.innerWidth || 1280));
    const h = Math.max(240, Math.round(vv?.height || HOST_WIN.innerHeight || window.innerHeight || 800));
    const offsetTop = Math.round(vv?.offsetTop || 0);
    const offsetLeft = Math.round(vv?.offsetLeft || 0);
    const size = w <= 600 ? 50 : 54;
    return { w, h, offsetTop, offsetLeft, size };
  }

  function applyFabPosition(pos = config.fabPos) {
    const clean = sanitizeFabPos(pos);
    const { w, h, offsetTop, offsetLeft, size } = getHostViewport();
    const edgeMargin = 8;
    const minY = offsetTop + 12;
    const maxY = Math.max(minY, offsetTop + h - size - 12);
    const x = clean.side === 'left' ? offsetLeft + edgeMargin : offsetLeft + w - size - edgeMargin;
    const y = Math.round(minY + (maxY - minY) * clean.yPct);
    fab.style.left = `${x}px`;
    fab.style.top = `${y}px`;
    fabDrag.curLeft = x;
    fabDrag.curTop = y;
    fab.classList.toggle('side-left', clean.side === 'left');
    fab.classList.toggle('side-right', clean.side !== 'left');
  }

  function scheduleFabDock() {
    clearTimeout(fabDockTimer);
    if (visible || fabDrag.active) return;
    fabDockTimer = setTimeout(() => {
      if (!visible && !fabDrag.active) fab.classList.add('docked');
    }, 3500);
  }

  function wakeFab(autoRedock = true) {
    clearTimeout(fabDockTimer);
    fab.classList.remove('docked');
    if (autoRedock) scheduleFabDock();
  }

  function syncFabIcon() {
    const url = resolveAsset('fab_orb');
    if (!url) return;
    if (url === fabIconUrlLoaded && fabImg.src) return;
    fabIconUrlLoaded = url;
    fabImg.dataset.rawUrl = url;
    if (assetCache.shouldCache(url)) {
      const hit = assetCache.peek(url, 'image');
      if (hit) {
        fabImg.src = hit;
        return;
      }
      assetCache.resolveImage(url, { priority: true }).then((resolved) => {
        if (fabImg.dataset.rawUrl === url) fabImg.src = resolved || url;
      }).catch(() => {
        if (fabImg.dataset.rawUrl === url) fabImg.src = url;
      });
    } else {
      fabImg.src = url;
    }
  }

  function onFabPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const left = Number.isFinite(parseFloat(fab.style.left)) ? parseFloat(fab.style.left) : fabDrag.curLeft;
    const top = Number.isFinite(parseFloat(fab.style.top)) ? parseFloat(fab.style.top) : fabDrag.curTop;
    fabDrag.active = true;
    fabDrag.moved = false;
    fabDrag.pointerId = ev.pointerId ?? null;
    fabDrag.startX = Number(ev.clientX) || 0;
    fabDrag.startY = Number(ev.clientY) || 0;
    fabDrag.origLeft = left;
    fabDrag.origTop = top;
    fabDrag.curLeft = left;
    fabDrag.curTop = top;
    wakeFab(false);
    try { fab.setPointerCapture?.(ev.pointerId); } catch {}
  }

  function onFabPointerMove(ev) {
    if (!fabDrag.active) return;
    if (fabDrag.pointerId !== null && ev.pointerId !== undefined && ev.pointerId !== fabDrag.pointerId) return;
    const dx = (Number(ev.clientX) || 0) - fabDrag.startX;
    const dy = (Number(ev.clientY) || 0) - fabDrag.startY;
    if (!fabDrag.moved && Math.hypot(dx, dy) < 8) return;
    fabDrag.moved = true;
    fab.classList.add('dragging');
    fab.classList.remove('docked');
    ev.preventDefault?.();
    const { w, h, offsetTop, offsetLeft, size } = getHostViewport();
    const nextLeft = clampNum(fabDrag.origLeft + dx, offsetLeft + 4, Math.max(offsetLeft + 4, offsetLeft + w - size - 4), fabDrag.origLeft);
    const nextTop = clampNum(fabDrag.origTop + dy, offsetTop + 8, Math.max(offsetTop + 8, offsetTop + h - size - 8), fabDrag.origTop);
    fabDrag.curLeft = Math.round(nextLeft);
    fabDrag.curTop = Math.round(nextTop);
    fab.style.left = `${fabDrag.curLeft}px`;
    fab.style.top = `${fabDrag.curTop}px`;
  }

  function finishFabDrag(ev) {
    if (!fabDrag.active) return;
    if (fabDrag.pointerId !== null && ev?.pointerId !== undefined && ev.pointerId !== fabDrag.pointerId) return;
    const wasMoved = fabDrag.moved;
    const pid = fabDrag.pointerId;
    fabDrag.active = false;
    fabDrag.moved = false;
    fabDrag.pointerId = null;
    fab.classList.remove('dragging');
    try { if (pid !== null) fab.releasePointerCapture?.(pid); } catch {}
    if (wasMoved) {
      fabSuppressClickUntil = Date.now() + 350;
      const { w, h, offsetTop, offsetLeft, size } = getHostViewport();
      const minY = offsetTop + 12;
      const maxY = Math.max(minY, offsetTop + h - size - 12);
      const centerX = fabDrag.curLeft + size / 2;
      const side = centerX < (offsetLeft + w / 2) ? 'left' : 'right';
      const yPct = clampNum((fabDrag.curTop - minY) / Math.max(1, maxY - minY), 0.04, 0.96, 0.82);
      config.fabPos = { side, yPct: Number(yPct.toFixed(4)) };
      saveConfig(config);
      applyFabPosition(config.fabPos);
      scheduleFabDock();
    } else {
      scheduleFabDock();
    }
  }

  fab.addEventListener('pointerdown', onFabPointerDown);
  fab.addEventListener('pointermove', onFabPointerMove);
  fab.addEventListener('pointerup', finishFabDrag);
  fab.addEventListener('pointercancel', finishFabDrag);
  fab.addEventListener('pointerenter', () => wakeFab(false));
  fab.addEventListener('pointerleave', () => { if (!fabDrag.active) scheduleFabDock(); });
  HOST_WIN.addEventListener('pointermove', onFabPointerMove);
  HOST_WIN.addEventListener('pointerup', finishFabDrag);
  HOST_WIN.addEventListener('pointercancel', finishFabDrag);

  function updateFabBadge(opts = {}) {
    syncFabIcon();
    const actors = getActiveActors(currentRound.placements);
    const activeSet = new Set(getActiveCharIds());
    const remain = actors.filter((a) => !currentRound.triggered.has(a.actorKey)).length;
    const deferredCount = Object.values(ensureChatTheaterState().deferredRest || {}).filter((item) => item && activeSet.has(item.charId)).length;
    fab.classList.remove('tense');
    fab.classList.toggle('all-done', remain === 0);

    if (remain > 0) {
      fabBadge.hidden = false;
      fabBadge.className = 'lg-fab-badge';
      fabBadge.textContent = String(remain);
    } else {
      fabBadge.hidden = true;
      fabBadge.className = 'lg-fab-badge';
      fabBadge.textContent = '';
    }

    if (deferredCount > 0) {
      fabPin.hidden = false;
      fabPin.textContent = `📌${deferredCount}`;
    } else {
      fabPin.hidden = true;
      fabPin.textContent = '';
    }

    const titleParts = ['云端茶话会'];
    if (remain > 0) titleParts.push(`待互动 ${remain} 人`);
    else titleParts.push('本轮已互动');
    if (deferredCount > 0) titleParts.push(`留待休息 ${deferredCount} 段`);
    const label = `${titleParts.join(' · ')}（可拖动调整位置）`;
    fab.setAttribute('aria-label', label);
    fab.title = label;
    if (opts.wake) wakeFab(true);
  }

  applyFabPosition(config.fabPos);
  syncFabIcon();
  scheduleFabDock();

  let orientationLocked = false;

  function fitFrame() {
    if (!frame || !visible) return;
    const vv = HOST_WIN.visualViewport;
    const w = Math.round(vv?.width || HOST_WIN.innerWidth || window.innerWidth);
    const h = Math.round(vv?.height || HOST_WIN.innerHeight || window.innerHeight);
    const top = Math.round(vv?.offsetTop || 0);
    const left = Math.round(vv?.offsetLeft || 0);
    const shouldRotate = config.forceLandscape !== false && h > w && Math.min(w, h) <= 900;
    if (shouldRotate) {
      frame.style.setProperty('top', `${top + h / 2}px`, 'important');
      frame.style.setProperty('left', `${left + w / 2}px`, 'important');
      frame.style.setProperty('width', `${h}px`, 'important');
      frame.style.setProperty('height', `${w}px`, 'important');
      frame.style.setProperty('transform-origin', 'center center', 'important');
      frame.style.setProperty('transform', 'translate(-50%, -50%) rotate(90deg)', 'important');
    } else {
      frame.style.setProperty('top', `${top}px`, 'important');
      frame.style.setProperty('left', `${left}px`, 'important');
      frame.style.setProperty('width', `${w}px`, 'important');
      frame.style.setProperty('height', `${h}px`, 'important');
      frame.style.removeProperty?.('transform-origin');
      frame.style.setProperty('transform', 'none', 'important');
    }
    uiApi?.resize?.();
  }

  function closeLounge() {
    if (!frame || !visible) return;
    visible = false;
    uiApi?.onHide?.();
    frame.style.setProperty('visibility', 'hidden', 'important');
    frame.style.setProperty('pointer-events', 'none', 'important');
    frame.setAttribute('aria-hidden', 'true');
    if (orientationLocked) {
      orientationLocked = false;
      try { HOST_WIN.screen?.orientation?.unlock?.(); } catch {}
    }
    applyFabPosition(config.fabPos);
    updateFabBadge({ wake: true });
  }

  function openLounge() {
    clearTimeout(fabDockTimer);
    fab.classList.remove('docked');
    if (!frame) {
      frame = hostDoc.createElement('iframe');
      frame.id = FRAME_ID;
      frame.title = '云端茶话会公寓';
      frame.style.cssText = 'position:fixed!important;top:0!important;left:0!important;border:0!important;z-index:9995!important;background:#0d0f17;visibility:hidden!important;pointer-events:none!important;';
      hostDoc.body.appendChild(frame);
      uiApi = mountLoungeUI(frame.contentDocument, {
        onClose: closeLounge,
        getRoundInfo,
        onManualReroll: () => {
          rerollRound();
          updateFabBadge();
          syncTailPromptInjection();
        },
        onStateChanged: () => {
          updateFabBadge();
          syncTailPromptInjection();
        },
        onLayoutConfigChanged: () => {
          fitFrame();
          applyFabPosition(config.fabPos);
        },
        onRefreshReconcile: (reconcileOpts) => {
          checkLatestGeneration(reconcileOpts);
        },
      });
    }
    visible = true;
    if (config.forceLandscape !== false) {
      const vw = HOST_WIN.innerWidth || window.innerWidth;
      const vh = HOST_WIN.innerHeight || window.innerHeight;
      if (Math.min(vw, vh) <= 900) {
        try {
          const p = HOST_WIN.screen?.orientation?.lock?.('landscape');
          if (p && typeof p.then === 'function') {
            p.then(() => { orientationLocked = true; }).catch(() => {});
          }
        } catch {}
      }
    }
    fitFrame();
    frame.style.setProperty('visibility', 'visible', 'important');
    frame.style.setProperty('pointer-events', 'auto', 'important');
    frame.removeAttribute('aria-hidden');
    if (flushPendingContentUpdate()) {
      checkLatestGeneration({ contentUpdated: true });
      reconcileRoundForActiveChars();
      updateFabBadge();
      syncTailPromptInjection();
    }
    if (config?.enableMetaEgg !== false && !config?.metaEggPresetDone && !currentRound.metaEgg?.active) {
      currentRound.metaEgg = rollMetaEggState(currentRound.seed || 'first-open', { force: true });
      updateFabBadge();
    }
    uiApi?.onOpen?.();
    uiApi?.refresh();
    refreshContentPacks({ force: false }).then((res) => {
      if (res?.applied) {
        checkLatestGeneration({ contentUpdated: true });
        reconcileRoundForActiveChars();
        updateFabBadge();
        syncTailPromptInjection();
        uiApi?.refresh();
      }
    });
  }

  function handleHostViewportChange() {
    fitFrame();
    if (!fabDrag.active) applyFabPosition(config.fabPos);
  }

  fab.addEventListener('click', () => {
    if (Date.now() < fabSuppressClickUntil) return;
    openLounge();
  });
  HOST_WIN.addEventListener('resize', handleHostViewportChange);
  HOST_WIN.addEventListener('orientationchange', handleHostViewportChange);
  HOST_WIN.visualViewport?.addEventListener?.('resize', handleHostViewportChange);

  function clearCarryState(st) {
    st.lastCarryFloorKey = '';
    st.sceneCarryFloorNumber = 0;
    st.sceneCarryMsgId = -1;
    st.sceneCarryAiCount = 0;
  }

  function hasValidParsedTail(msgObj) {
    if (!msgObj || typeof msgObj.text !== 'string') return false;
    const p = parseTailTheaterBlock(msgObj.text);
    return Boolean(p.scenes.length > 0 || p.metaScene);
  }

  function normalizeSceneList(rawScenes) {
    if (Array.isArray(rawScenes)) return rawScenes.filter((s) => s && s.charId && Array.isArray(s.steps) && s.steps.length);
    return Object.values(rawScenes || {}).filter((s) => s && s.charId && Array.isArray(s.steps) && s.steps.length);
  }

  function scenesEqualExact(cachedScenesObj, cachedMeta, candScenesRaw, candMeta) {
    const cachedList = normalizeSceneList(cachedScenesObj);
    const candList = normalizeSceneList(candScenesRaw);
    if (cachedList.length !== candList.length) return false;
    const candByChar = new Map(candList.map((sc) => [sc.charId, sc]));
    for (const sc of cachedList) {
      const cand = candByChar.get(sc.charId);
      if (!cand) return false;
      if (sc.roomId && cand.roomId && String(sc.roomId) !== String(cand.roomId)) return false;
      if ((sc.encounterId || '') !== (cand.encounterId || '')) return false;
      if (sc.costume && cand.costume && String(sc.costume) !== String(cand.costume)) return false;
      if (sc.steps.length !== cand.steps.length) return false;
      for (let i = 0; i < sc.steps.length; i++) {
        const a = sc.steps[i];
        const b = cand.steps[i];
        if (!a || !b) return false;
        if (String(a.charId || '') !== String(b.charId || '')) return false;
        if (String(a.mood || '') !== String(b.mood || '')) return false;
        if (String(a.text || '').trim() !== String(b.text || '').trim()) return false;
      }
    }
    if (cachedMeta) {
      if (!candMeta || !Array.isArray(candMeta.steps) || cachedMeta.steps.length !== candMeta.steps.length) return false;
      for (let i = 0; i < cachedMeta.steps.length; i++) {
        const a = cachedMeta.steps[i];
        const b = candMeta.steps[i];
        if (!a || !b || String(a.mood || '') !== String(b.mood || '') || String(a.text || '').trim() !== String(b.text || '').trim()) {
          return false;
        }
      }
    } else if (candMeta && Array.isArray(candMeta.steps) && candMeta.steps.length) {
      return false;
    }
    return cachedList.length > 0 || Boolean(cachedMeta);
  }

  function findChatAiTurnIndex(targetMsgId) {
    if (targetMsgId < 0) return 0;
    const chat = getSTContext()?.chat;
    if (Array.isArray(chat)) {
      let count = 0;
      for (let i = 0; i <= targetMsgId && i < chat.length; i++) {
        const m = chat[i];
        if (!m || m.is_system || typeof m.mes !== 'string') continue;
        if (!m.is_user) count += 1;
      }
      return count;
    }
    return 0;
  }

  function syncStaleScenesFloorKey(st, fk) {
    for (const sc of Object.values(st?.scenes || {})) {
      if (sc && typeof sc === 'object') sc.floorKey = fk;
    }
    if (st?.metaScene && typeof st.metaScene === 'object') {
      st.metaScene.floorKey = fk;
    }
  }

  function reconcileLegacyCarriedBaseline(st) {
    if (!st || (Number.isInteger(st.stateVersion) && st.stateVersion >= 2)) return false;
    const markMigrated = () => { st.stateVersion = 2; };
    if (config?.enableTailPrompt === false || st.sceneSourceFloorNumber > 0 || st.lastRefreshMsgId < 0) {
      markMigrated();
      saveTheaterState();
      return false;
    }
    const hasCachedContent = Boolean(Object.keys(st.scenes || {}).length || st.metaScene);
    const refMsg = readAiMessage(st.lastRefreshMsgId);
    if (!refMsg) {
      markMigrated();
      saveTheaterState();
      return false;
    }
    const refParsed = parseTailTheaterBlock(refMsg.text);
    if (refParsed.scenes.length > 0 || refParsed.metaScene) {
      st.sceneSourceFloorNumber = refMsg.id + 1;
      clearCarryState(st);
      markMigrated();
      saveTheaterState();
      return true;
    }
    if (!hasCachedContent) {
      st.lastCarryFloorKey = `floor-${refMsg.id}-${refMsg.swipeId}-${hashSeed(refMsg.text)}`;
      st.sceneCarryFloorNumber = refMsg.id + 1;
      st.sceneCarryMsgId = refMsg.id;
      st.sceneCarryAiCount = Number.isFinite(st.lastRefreshAiCount) && st.lastRefreshAiCount > 0
        ? st.lastRefreshAiCount
        : Math.max(1, findChatAiTurnIndex(refMsg.id));
      st.lastFloorKey = '';
      st.lastRefreshAiCount = 0;
      st.lastRefreshMsgId = -1;
      st.lastRefreshSwipeId = -1;
      st.sceneSourceFloorNumber = 0;
      st.rollbackNextAiCount = 0;
      if (st.rollbackThroughAiCount >= st.sceneCarryAiCount) {
        st.rollbackThroughAiCount = Math.max(0, st.sceneCarryAiCount - 1);
      }
      markMigrated();
      saveTheaterState();
      return true;
    }

    const checkpoints = sanitizeRefreshCheckpoints(st.refreshCheckpoints);
    const matchingCheckpoints = checkpoints.filter((cp) => {
      if (cp.lastRefreshMsgId >= refMsg.id) return false;
      const cm = readAiMessage(cp.lastRefreshMsgId);
      if (!cm || cp.lastFloorKey !== `floor-${cm.id}-${cm.swipeId}-${hashSeed(cm.text)}`) return false;
      if (!hasValidParsedTail(cm)) return false;
      return scenesEqualExact(st.scenes, st.metaScene, cp.scenes, cp.metaScene);
    });

    st.lastCarryFloorKey = `floor-${refMsg.id}-${refMsg.swipeId}-${hashSeed(refMsg.text)}`;
    st.sceneCarryFloorNumber = refMsg.id + 1;
    st.sceneCarryMsgId = refMsg.id;
    st.sceneCarryAiCount = Number.isFinite(st.lastRefreshAiCount) && st.lastRefreshAiCount > 0
      ? st.lastRefreshAiCount
      : Math.max(1, findChatAiTurnIndex(refMsg.id));
    const interval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);

    if (matchingCheckpoints.length === 1) {
      const matchedCp = matchingCheckpoints[0];
      const cpIdx = checkpoints.indexOf(matchedCp);
      st.lastFloorKey = matchedCp.lastFloorKey;
      st.lastPlacementSeed = matchedCp.lastPlacementSeed || '';
      st.usedExpectedTarget = Boolean(matchedCp.usedExpectedTarget);
      st.lastRefreshAiCount = matchedCp.lastRefreshAiCount;
      st.lastRefreshMsgId = matchedCp.lastRefreshMsgId;
      st.lastRefreshSwipeId = matchedCp.lastRefreshSwipeId;
      st.sceneSourceFloorNumber = matchedCp.lastRefreshMsgId + 1;
      st.refreshCheckpoints = cpIdx >= 0 ? checkpoints.slice(cpIdx + 1) : [];
      if (st.sceneCarryAiCount >= matchedCp.lastRefreshAiCount + interval) {
        st.rollbackNextAiCount = 0;
        if (st.rollbackThroughAiCount >= st.sceneCarryAiCount) {
          st.rollbackThroughAiCount = Math.max(0, matchedCp.lastRefreshAiCount + interval - 1);
        }
      }
      syncStaleScenesFloorKey(st, st.lastFloorKey);
      markMigrated();
      saveTheaterState();
      return true;
    }

    // 无可信检查点时：仅当整段前文中存在唯一全量匹配的源消息才标出具体源楼层，且绝不伪造/改写刷新基线。
    const exactChatMatches = [];
    for (let id = refMsg.id - 1; id >= 0; id--) {
      const m = readAiMessage(id);
      if (!m) continue;
      const p = parseTailTheaterBlock(m.text);
      if (!p.scenes.length && !p.metaScene) continue;
      if (scenesEqualExact(st.scenes, st.metaScene, p.scenes, p.metaScene)) {
        exactChatMatches.push(m);
        if (exactChatMatches.length > 1) break;
      }
    }

    st.sceneSourceFloorNumber = exactChatMatches.length === 1 ? exactChatMatches[0].id + 1 : 0;
    st.lastFloorKey = '';
    st.lastRefreshAiCount = 0;
    st.lastRefreshMsgId = -1;
    st.lastRefreshSwipeId = -1;
    st.rollbackNextAiCount = 0;
    if (st.rollbackThroughAiCount >= st.sceneCarryAiCount) {
      st.rollbackThroughAiCount = Math.max(0, st.sceneCarryAiCount - 1);
    }
    markMigrated();
    saveTheaterState();
    return true;
  }

  let isGenerating = false;
  let activeGenerationType = '';
  let generatingStartedAt = 0;

  function isHostStreaming() {
    const ctx = getSTContext();
    const sp = ctx?.streamingProcessor;
    if (sp && !sp.isFinished && !sp.isStopped) return true;
    if (isGenerating) {
      if (generatingStartedAt && (Date.now() - generatingStartedAt) > 180000) {
        isGenerating = false;
        activeGenerationType = '';
        generatingStartedAt = 0;
        return false;
      }
      return true;
    }
    return false;
  }

  function syncFloorHistoryFromChat(st, { force = false } = {}) {
    if (!st || (!force && st.historyBackfilled)) return false;
    st.historyBackfilled = true;
    const recent = readRecentMessages(25);
    let added = false;
    for (const m of recent) {
      if (!m || m.role !== 'assistant' || !m.text) continue;
      const p = parseTailTheaterBlock(m.text);
      if (!p.found) continue;
      const sw = readLatestSwipeId(m.id);
      const fk = `floor-${m.id}-${sw}-${hashSeed(m.text)}`;
      if (recordFloorHistoryEntry(st, { msgId: m.id, floorNumber: m.id + 1, floorKey: fk, swipeId: sw, rawText: m.text, parsed: p, replaceSameKey: force })) {
        added = true;
      }
    }
    return added;
  }

  function recoverLastValidTheaterFromChat(st, latestAiId) {
    if (!st || !Number.isFinite(latestAiId) || latestAiId < 0) return false;
    const ctx = getSTContext();
    let list = null;
    if (Array.isArray(ctx?.chat) && ctx.chat.length > 0) {
      list = ctx.chat.slice(0, latestAiId + 1).map((m, idx) => (
        m && !m.is_system && typeof m.mes === 'string'
          ? { id: idx, role: m.is_user ? 'user' : 'assistant', text: m.mes, swipeId: Number.isFinite(Number(m.swipe_id)) ? Number(m.swipe_id) : 0 }
          : null
      ));
    } else {
      const getChatMessages = getHelper('getChatMessages');
      if (getChatMessages) {
        try {
          const raw = getChatMessages(`0-${latestAiId}`) || [];
          list = raw.map((m) => (
            m && m.role !== 'system' && typeof m.message === 'string'
              ? { id: Number(m.message_id), role: m.role, text: m.message, swipeId: Number.isFinite(Number(m.swipe_id)) ? Number(m.swipe_id) : 0 }
              : null
          ));
        } catch {}
      }
    }
    if (!Array.isArray(list) || !list.length) return false;

    let runningAiCount = 0;
    let lastValid = null;
    for (const item of list) {
      if (!item || item.role !== 'assistant') continue;
      runningAiCount += 1;
      if (item.id >= latestAiId) break;
      const parsed = parseTailTheaterBlock(item.text);
      if (parsed.scenes.length > 0 || parsed.metaScene) {
        lastValid = { ...item, aiTurn: runningAiCount, parsed };
      }
    }
    if (!lastValid) return false;

    const prevFloorKey = `floor-${lastValid.id}-${lastValid.swipeId}-${hashSeed(lastValid.text)}`;
    const nextScenes = {};
    for (const sc of lastValid.parsed.scenes) {
      nextScenes[sc.charId] = { ...sc, chatKey: st.chatKey, floorKey: prevFloorKey };
    }
    st.scenes = nextScenes;
    st.metaScene = lastValid.parsed.metaScene
      ? { ...lastValid.parsed.metaScene, chatKey: st.chatKey, floorKey: prevFloorKey }
      : null;
    st.lastFloorKey = prevFloorKey;
    st.lastPlacementSeed = prevFloorKey;
    st.usedExpectedTarget = false;
    st.lastRefreshAiCount = lastValid.aiTurn;
    st.lastRefreshMsgId = lastValid.id;
    st.lastRefreshSwipeId = lastValid.swipeId;
    st.sceneSourceFloorNumber = lastValid.id + 1;
    clearCarryState(st);
    saveTheaterState();
    return true;
  }

  function rollbackTheaterRefresh(st, { aiCount, latestAiId }, verifyCurrent = false, { received = false } = {}) {
    if (!verifyCurrent && aiCount === 0 && latestAiId < 0) return false;
    const oldCount = st.lastRefreshAiCount;
    const oldMsgId = st.lastRefreshMsgId;
    const behindBaseline = oldCount > 0 && (aiCount < oldCount || latestAiId < oldMsgId);
    const retreatingAgain = st.rollbackThroughAiCount > aiCount;
    const carryInvalidated = Boolean(
      (st.sceneCarryFloorNumber > 0 || st.lastCarryFloorKey || st.sceneCarryMsgId >= 0)
      && (st.sceneCarryMsgId > latestAiId || st.sceneCarryAiCount > aiCount
        || (verifyCurrent && st.sceneCarryMsgId >= 0 && (() => {
          const cm = readAiMessage(st.sceneCarryMsgId);
          return !cm || (st.lastCarryFloorKey && st.lastCarryFloorKey !== `floor-${cm.id}-${cm.swipeId}-${hashSeed(cm.text)}`);
        })())),
    );
    if (!behindBaseline && !retreatingAgain && !carryInvalidated && !(verifyCurrent && oldCount > 0)) return false;

    const survives = (snap) => {
      const id = snap.lastRefreshMsgId;
      if (id > latestAiId || snap.lastRefreshAiCount > aiCount) return false;
      const m = readAiMessage(id);
      if (!m || snap.lastFloorKey !== `floor-${id}-${m.swipeId}-${hashSeed(m.text)}`) return false;
      return config?.enableTailPrompt === false || hasValidParsedTail(m);
    };
    if (oldCount > 0 && !behindBaseline && survives(st)) {
      const curInterval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
      let updated = false;
      if (retreatingAgain) {
        st.rollbackThroughAiCount = curInterval > 1 ? aiCount : 0;
        if (curInterval <= 1) st.rollbackNextAiCount = 0;
        updated = true;
      }
      if (carryInvalidated) {
        clearCarryState(st);
        if (curInterval > 1) {
          st.rollbackThroughAiCount = Math.max(st.rollbackThroughAiCount || 0, aiCount);
        }
        updated = true;
      }
      if (updated) saveTheaterState();
      if (carryInvalidated) {
        uiApi?.closeStaleTheater?.();
        if (curInterval > 1) return true;
      }
      return false;
    }
    if (oldCount === 0 && !retreatingAgain && carryInvalidated && !(st.refreshCheckpoints && st.refreshCheckpoints.length)) {
      clearCarryState(st);
      st.pendingTailTarget = null;
      saveTheaterState();
      return true;
    }

    const checkpoints = st.refreshCheckpoints;
    const survivingIdx = checkpoints.findIndex(survives);
    const previous = survivingIdx >= 0 ? checkpoints[survivingIdx] : null;
    const interval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
    const next = previous ? Math.max(aiCount + 1, previous.lastRefreshAiCount + interval) : 0;
    const wasRetreating = Boolean(retreatingAgain || st.rollbackThroughAiCount > 0 || st.rollbackNextAiCount > 0);
    const hasEmptyFallback = Boolean(!previous && oldCount === 0 && !wasRetreating);

    Object.assign(st, previous || {
      lastFloorKey: '', lastPlacementSeed: '', usedExpectedTarget: false,
      lastRefreshAiCount: 0, lastRefreshMsgId: -1, lastRefreshSwipeId: -1,
      sceneSourceFloorNumber: 0, sceneCarryFloorNumber: 0,
      scenes: {}, metaScene: null,
    });
    st.sceneSourceFloorNumber = previous
      ? (Number.isInteger(previous.sceneSourceFloorNumber) && previous.sceneSourceFloorNumber > 0
        ? previous.sceneSourceFloorNumber
        : (previous.lastRefreshMsgId >= 0 ? previous.lastRefreshMsgId + 1 : 0))
      : 0;
    clearCarryState(st);

    const anchorTurn = previous ? previous.lastRefreshAiCount : 0;
    const dueAlreadyReached = Boolean(previous && interval > 1 && aiCount > 0 && anchorTurn > 0 && anchorTurn + interval <= aiCount);
    if (!previous) {
      // 若本次是收到全新回复（received && !verifyCurrent）且找不到任何存活旧快照，
      // 说明旧缓存来自已被替换的过期会话：彻底清零旧基线后交由主流程直接处理刚收到的这条新回复。
      if (received && !verifyCurrent && aiCount > 0) {
        st.rollbackThroughAiCount = 0;
        st.rollbackNextAiCount = 0;
        st.refreshCheckpoints = [];
        st.pendingTailTarget = null;
        st.tense = false;
        st.tensionReason = '';
        saveTheaterState();
        return false;
      }
      // 找不到仍在聊天中的成功刷新快照（如长聊天删到最近 6 条检查点之外，或无快照旧存档）：
      // 宁可重置基线并在下一条直接请求补发，也绝不把正文里能解析出的尾块（含跳过楼误写）当成曾成功刷新。
      st.rollbackThroughAiCount = (interval > 1 && aiCount > 0 && !hasEmptyFallback) ? aiCount : 0;
      st.rollbackNextAiCount = (interval > 1 && aiCount > 0 && !hasEmptyFallback) ? aiCount + 1 : 0;
    } else if (dueAlreadyReached) {
      const latestMsgAfterRollback = readAiMessage(latestAiId);
      if (latestMsgAfterRollback && config?.enableTailPrompt !== false && !hasValidParsedTail(latestMsgAfterRollback)) {
        st.lastCarryFloorKey = `floor-${latestMsgAfterRollback.id}-${latestMsgAfterRollback.swipeId}-${hashSeed(latestMsgAfterRollback.text)}`;
        st.sceneCarryFloorNumber = latestMsgAfterRollback.id + 1;
        st.sceneCarryMsgId = latestMsgAfterRollback.id;
        st.sceneCarryAiCount = aiCount;
      }
      st.rollbackThroughAiCount = Math.max(0, anchorTurn + interval - 1);
      st.rollbackNextAiCount = aiCount + 1;
    } else {
      st.rollbackThroughAiCount = interval > 1 ? aiCount : 0;
      st.rollbackNextAiCount = (aiCount > 0 && interval > 1) ? next : 0;
    }
    st.refreshCheckpoints = previous ? checkpoints.slice(survivingIdx + 1) : [];
    st.pendingTailTarget = null;
    st.tense = false;
    st.tensionReason = '';
    saveTheaterState();
    rerollRound(st.lastFloorKey || `rollback-${st.chatKey}-${aiCount}`, {
      rollSeed: st.lastPlacementSeed || st.lastFloorKey || undefined,
      skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
      preserveDeferred: true,
      scenes: Object.values(st.scenes || {}),
    });
    return true;
  }

  let lastCheckedContentVersion = -1;

  function checkLatestGeneration({ deleted = false, swiped = false, contentUpdated = false, received = false } = {}) {
    if (isHostStreaming()) return;
    hideTailBlocksInChatDom();
    syncCustomNamesState({ persistChatTags: true });
    const st = ensureChatTheaterState();
    const effectiveContentUpdated = Boolean(contentUpdated || (lastCheckedContentVersion >= 0 && lastCheckedContentVersion !== contentRegistryVersion));
    lastCheckedContentVersion = contentRegistryVersion;
    const backfilled = !IS_PREVIEW ? syncFloorHistoryFromChat(st, { force: effectiveContentUpdated }) : false;
    const { aiCount, latestAiId } = getChatAiTurnStats();
    // 冷启动/切换聊天瞬间：若非删楼事件且宿主尚未载入任何 AI 消息（ctx.chat 暂为空），
    // 绝不清空本地已持久化的剧场缓存与隔层刷新基线，先保持已有画面等待 APP_READY / 聊天加载完成。
    const hasSavedState = Boolean(
      st.lastFloorKey || st.lastCarryFloorKey || st.lastRefreshAiCount > 0
      || Object.keys(st.scenes || {}).length > 0 || st.metaScene
      || (Array.isArray(st.floorHistory) && st.floorHistory.length > 0),
    );
    if (!IS_PREVIEW && !deleted && aiCount === 0 && latestAiId < 0 && hasSavedState) {
      if (st.lastFloorKey && currentRound.seed !== st.lastFloorKey && !String(currentRound.seed || '').startsWith('manual-')) {
        rerollRound(st.lastFloorKey, {
          rollSeed: st.lastPlacementSeed || st.lastFloorKey,
          skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
          preserveDeferred: true,
          scenes: Object.values(st.scenes || {}),
          tense: Boolean(st.tense),
          tensionReason: String(st.tensionReason || ''),
        });
      }
      updateFabBadge();
      uiApi?.refresh();
      return;
    }
    if (!IS_PREVIEW && reconcileFloorHistoryWithChat(st, { deleted, latestAiId })) {
      saveTheaterState();
    }
    if (!IS_PREVIEW) consumeDeliveredStoryDrops(aiCount);
    const activeInterval = sanitizeRefreshEveryFloors(config?.refreshEveryFloors);
    if (activeInterval <= 1 && (st.rollbackNextAiCount > 0 || st.rollbackThroughAiCount > 0)) {
      st.rollbackNextAiCount = 0;
      st.rollbackThroughAiCount = 0;
      saveTheaterState();
    }
    if (!IS_PREVIEW) reconcileLegacyCarriedBaseline(st);
    if (rollbackTheaterRefresh(st, { aiCount, latestAiId }, deleted, { received })) {
      uiApi?.closeStaleTheater();
      syncTailPromptInjection();
      updateFabBadge();
      uiApi?.refresh();
      return;
    }
    const latestAi = readAiMessage(latestAiId);

    if (!latestAi) {
      if (st.lastFloorKey || st.lastCarryFloorKey || st.lastRefreshAiCount > 0 || Object.keys(st.scenes || {}).length > 0 || st.metaScene || st.pendingTailTarget || st.rollbackNextAiCount || st.rollbackThroughAiCount || st.sceneCarryFloorNumber) {
        st.scenes = {};
        st.metaScene = null;
        st.lastFloorKey = '';
        st.lastPlacementSeed = '';
        st.usedExpectedTarget = false;
        st.pendingTailTarget = null;
        st.lastRefreshAiCount = 0;
        st.lastRefreshMsgId = -1;
        st.lastRefreshSwipeId = -1;
        st.sceneSourceFloorNumber = 0;
        clearCarryState(st);
        st.refreshCheckpoints = [];
        st.rollbackThroughAiCount = 0;
        st.rollbackNextAiCount = 0;
        st.tense = false;
        st.tensionReason = '';
        saveTheaterState();
        rerollRound(`empty-${st.chatKey}`, {
          preserveDeferred: true,
          tense: false,
          tensionReason: '',
        });
      } else {
        currentRound.tense = false;
        currentRound.tensionReason = '';
      }
      syncTailPromptInjection();
      updateFabBadge();
      uiApi?.refresh();
      return;
    }

    const swipeId = latestAi.swipeId;
    const floorKey = `floor-${latestAi.id}-${swipeId}-${hashSeed(latestAi.text)}`;
    const parsed = parseTailTheaterBlock(latestAi.text);
    const hasParsedScenesOrMeta = parsed.scenes.length > 0 || Boolean(parsed.metaScene);
    // 换设备 / 清缓存 / 旧版误清零后恰好停在隔层跳过楼层（无尾块）：
    // 在非删楼等待补发状态下，从聊天原文自动找回最近一条带有效尾块的 AI 楼层，同时恢复剧场缓存与刷新节拍。
    if (
      !IS_PREVIEW && !deleted && !swiped && !hasParsedScenesOrMeta
      && config?.enableTailPrompt !== false
      && !st.rollbackThroughAiCount && !st.rollbackNextAiCount
      && st.lastRefreshAiCount <= 0 && !st.lastFloorKey
      && Object.keys(st.scenes || {}).length === 0 && !st.metaScene
    ) {
      recoverLastValidTheaterFromChat(st, latestAi.id);
    }
    const recordedThisFloor = hasParsedScenesOrMeta
      ? recordFloorHistoryEntry(st, {
        msgId: latestAi.id,
        floorNumber: latestAi.id + 1,
        floorKey,
        swipeId,
        rawText: latestAi.text,
        parsed,
        replaceSameKey: effectiveContentUpdated,
      })
      : removeFloorHistoryByMsgId(st, latestAi.id);
    if (backfilled || recordedThisFloor) saveTheaterState();
    const isTense = false;
    const tensionReason = '';
    const lastCount = Number.isFinite(st.lastRefreshAiCount) ? st.lastRefreshAiCount : 0;
    const lastMsgId = Number.isFinite(st.lastRefreshMsgId) ? st.lastRefreshMsgId : -1;
    const lastSwipeId = Number.isFinite(st.lastRefreshSwipeId) ? st.lastRefreshSwipeId : -1;
    const isSameMsg = lastMsgId >= 0 && latestAi.id === lastMsgId;
    const pending = st.pendingTailTarget;
    const hasPendingSameMsgRegen = Boolean((pending?.isSwipe && pending.targetMsgId === latestAi.id)
      || (pending?.generationType === 'regenerate' && pending.targetAiCount === aiCount));
    const isSameSwipeEdit = isSameMsg && lastSwipeId >= 0 && swipeId === lastSwipeId && !hasPendingSameMsgRegen;
    const isSwipeSwitch = isSameMsg && !isSameSwipeEdit;
    const isReplacement = Boolean(isSwipeSwitch || hasPendingSameMsgRegen || swiped);
    const carrySwipeMatch = String(st.lastCarryFloorKey || '').match(/^floor-(\d+)-(\d+)-/);
    const carryMsgId = Number.isInteger(st.sceneCarryMsgId) && st.sceneCarryMsgId >= 0
      ? st.sceneCarryMsgId
      : (carrySwipeMatch ? Number(carrySwipeMatch[1]) : -1);
    const carrySwipeId = carrySwipeMatch ? Number(carrySwipeMatch[2]) : -1;
    const isSameCarryMsg = carryMsgId >= 0 && latestAi.id === carryMsgId;
    const isSameCarrySwipeEdit = Boolean(
      isSameCarryMsg && carrySwipeId >= 0 && swipeId === carrySwipeId
      && !hasPendingSameMsgRegen && !swiped && !hasParsedScenesOrMeta,
    );
    const carryResolvedNewContent = Boolean(effectiveContentUpdated && hasParsedScenesOrMeta && st.lastCarryFloorKey && floorKey === st.lastCarryFloorKey);
    const matchesHandledCarry = Boolean(st.lastCarryFloorKey && floorKey === st.lastCarryFloorKey && !carryResolvedNewContent);
    let didRefresh = false;

    if ((floorKey !== st.lastFloorKey && !matchesHandledCarry) || hasPendingSameMsgRegen) {
      if (isSameSwipeEdit) {
        // 同一条 AI 消息、同一个 swipe 的二次改写（如 MVU/自动化脚本写回变量块或流式收尾补全）：
        // 绝不能偷消费下一轮的 pendingTailTarget，也不要重摇站位；仅刷新 floorKey 并同步尾块缓存与站位。
        st.lastFloorKey = floorKey;
        clearCarryState(st);
        st.tense = isTense;
        st.tensionReason = tensionReason;
        let addedScene = false;
        if (parsed.scenes.length) {
          const nextScenes = {};
          for (const sc of parsed.scenes) {
            if (!st.scenes?.[sc.charId]) addedScene = true;
            nextScenes[sc.charId] = { ...sc, chatKey: st.chatKey, floorKey };
          }
          st.scenes = nextScenes;
          if (!st.usedExpectedTarget) {
            if (addedScene) reconcileRoundForActiveChars();
            applyScenesToPlacements(currentRound.placements, parsed.scenes);
          }
        } else if (st.scenes && typeof st.scenes === 'object') {
          for (const sc of Object.values(st.scenes)) {
            if (sc && typeof sc === 'object') sc.floorKey = floorKey;
          }
        }
        if (parsed.metaScene) {
          st.metaScene = { ...parsed.metaScene, chatKey: st.chatKey, floorKey };
        } else if (st.metaScene && typeof st.metaScene === 'object') {
          st.metaScene.floorKey = floorKey;
        }
        if (parsed.scenes.length || parsed.metaScene) {
          st.sceneSourceFloorNumber = latestAi.id + 1;
        }
        if (!String(currentRound.seed || '').startsWith('manual-')) {
          currentRound.seed = floorKey;
        }
        currentRound.tense = isTense;
        currentRound.tensionReason = tensionReason;
        saveTheaterState();
      } else if (isSameCarrySwipeEdit) {
        // 同一条漏写/待补发 AI 消息、同一个 swipe 的二次改写（如 MVU/脚本追加变量块或改正文，未动剧场尾块）：
        // 仅同步 lastCarryFloorKey，保留原有沿用缓存、刷新基线、待补发状态与当前站位，绝不清空舞台台词。
        const carrySourceActive = Boolean(Object.keys(st.scenes || {}).length || st.metaScene);
        st.lastCarryFloorKey = floorKey;
        st.tense = isTense;
        st.tensionReason = tensionReason;
        if (!carrySourceActive && !st.lastFloorKey && !String(currentRound.seed || '').startsWith('manual-')) {
          currentRound.seed = floorKey;
        }
        currentRound.tense = isTense;
        currentRound.tensionReason = tensionReason;
        saveTheaterState();
      } else {
        const shouldRefresh = shouldRefreshTheater(st, aiCount, { sameFloor: isSameMsg, replacement: isReplacement });

        if (shouldRefresh) {
          // 仅当 pendingTailTarget 确实属于本轮（或当前楼层 swipe/重生成）时才消费，防止错用下一轮目标
          const rawTarget = st.pendingTailTarget && st.pendingTailTarget.seed ? st.pendingTailTarget : null;
          const targetMatchesThisTurn = Boolean(rawTarget && (
            isReplacement
              ? ((rawTarget.isSwipe && rawTarget.targetMsgId === latestAi.id)
                || (rawTarget.generationType === 'regenerate' && rawTarget.targetAiCount === aiCount))
              : (!rawTarget.isSwipe && (!Number.isFinite(rawTarget.targetAiCount) || rawTarget.targetAiCount === aiCount))
          ));
          const expectedTarget = targetMatchesThisTurn ? rawTarget : null;
          // 有效尾块的房间和刷点优先；仅凭站位与上轮一致，不能判定台词是复读。
          const usedExpected = Boolean(expectedTarget && parsed.scenes.length === 0);
          const rollSeed = expectedTarget ? expectedTarget.seed : floorKey;
          const previousFloorKey = st.lastFloorKey;
          const previousSourceFloor = Number.isInteger(st.sceneSourceFloorNumber) && st.sceneSourceFloorNumber > 0
            ? st.sceneSourceFloorNumber
            : (lastMsgId >= 0 ? lastMsgId + 1 : 0);
          // 若开启尾块但当前回复未产出有效尾块（无论此前是否已有缓存），都不消耗/重置刷新计数，下轮继续请求直到产出有效剧场。
          // 关闭尾块（纯本地预设模式）时按普通间隔推进节拍，不重复重置每轮已互动标记。
          const tailPromptDisabled = config?.enableTailPrompt === false;
          const carrySourceActive = Boolean(Object.keys(st.scenes || {}).length || st.metaScene);
          const prevCarryMsgId = Number.isInteger(st.sceneCarryMsgId) ? st.sceneCarryMsgId : -1;
          const hasValidParsedTheater = parsed.scenes.length > 0 || Boolean(parsed.metaScene);
          const carryFromEarlierFloor = lastMsgId >= 0
            ? (aiCount > lastCount && latestAi.id > lastMsgId)
            : (st.sceneSourceFloorNumber <= 0 || latestAi.id + 1 > st.sceneSourceFloorNumber);
          const carryLastTheater = Boolean(!tailPromptDisabled && carrySourceActive && !hasValidParsedTheater && carryFromEarlierFloor);
          const holdMissingTheater = Boolean(!tailPromptDisabled && !hasValidParsedTheater);
          didRefresh = hasValidParsedTheater;
          if (holdMissingTheater) {
            st.lastCarryFloorKey = floorKey;
            st.sceneCarryFloorNumber = latestAi.id + 1;
            st.sceneCarryMsgId = latestAi.id;
            st.sceneCarryAiCount = aiCount;
            if (carryLastTheater) {
              st.sceneSourceFloorNumber = previousSourceFloor;
            } else {
              const keepSeed = prevCarryMsgId === latestAi.id && st.lastPlacementSeed;
              st.scenes = {};
              st.metaScene = null;
              st.lastFloorKey = '';
              st.sceneSourceFloorNumber = 0;
              st.lastRefreshAiCount = 0;
              st.lastRefreshMsgId = -1;
              st.lastRefreshSwipeId = -1;
              st.lastPlacementSeed = keepSeed || rollSeed;
              st.usedExpectedTarget = usedExpected;
            }
            st.pendingTailTarget = targetMatchesThisTurn ? null : st.pendingTailTarget;
            st.rollbackThroughAiCount = 0;
            st.rollbackNextAiCount = 0;
            st.tense = isTense;
            st.tensionReason = tensionReason;
            saveTheaterState();
            if (carryLastTheater) {
              const carryRoundSeed = previousFloorKey || st.lastPlacementSeed || floorKey;
              if (currentRound.seed !== carryRoundSeed && !String(currentRound.seed || '').startsWith('manual-')) {
                rerollRound(carryRoundSeed, {
                  rollSeed: st.lastPlacementSeed || carryRoundSeed,
                  skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
                  preserveDeferred: true,
                  scenes: Object.values(st.scenes || {}),
                  tense: isTense,
                  tensionReason,
                });
              } else {
                currentRound.tense = isTense;
                currentRound.tensionReason = tensionReason;
              }
            } else if (currentRound.seed !== floorKey && !String(currentRound.seed || '').startsWith('manual-')) {
              rerollRound(floorKey, {
                rollSeed: st.lastPlacementSeed || rollSeed,
                skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
                preserveDeferred: true,
                scenes: [],
                tense: isTense,
                tensionReason,
              });
            }
          } else {
            if (lastCount > 0 && lastMsgId >= 0 && aiCount > lastCount && latestAi.id > lastMsgId) archiveCurrentRefresh(st);
            const nextScenes = {};
            for (const sc of parsed.scenes) {
              nextScenes[sc.charId] = { ...sc, chatKey: st.chatKey, floorKey };
            }
            const nextMeta = parsed.metaScene;
            st.scenes = nextScenes;
            st.metaScene = nextMeta ? { ...nextMeta, chatKey: st.chatKey, floorKey } : null;
            st.lastFloorKey = floorKey;
            clearCarryState(st);
            st.sceneSourceFloorNumber = hasValidParsedTheater ? latestAi.id + 1 : 0;
            st.lastPlacementSeed = rollSeed;
            st.usedExpectedTarget = usedExpected;
            st.pendingTailTarget = targetMatchesThisTurn ? null : st.pendingTailTarget;
            st.lastRefreshAiCount = aiCount;
            st.lastRefreshMsgId = latestAi.id;
            st.lastRefreshSwipeId = swipeId;
            st.rollbackThroughAiCount = 0;
            st.rollbackNextAiCount = 0;
            st.tense = isTense;
            st.tensionReason = tensionReason;
            saveTheaterState();

            rerollRound(floorKey, {
              rollSeed: st.lastPlacementSeed,
              skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
              preserveDeferred: true,
              scenes: Object.values(nextScenes),
              tense: isTense,
              tensionReason,
            });
          }
        } else {
          // 处于刷新间隔中间楼层：保留当前轮次站位、缓存小剧场与已互动标记，仅同步紧张态
          currentRound.tense = isTense;
          currentRound.tensionReason = tensionReason;
          if (st.lastFloorKey && currentRound.seed !== st.lastFloorKey && !String(currentRound.seed || '').startsWith('manual-')) {
            rerollRound(st.lastFloorKey, {
              rollSeed: st.lastPlacementSeed || st.lastFloorKey,
              skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
              preserveDeferred: true,
              scenes: Object.values(st.scenes || {}),
              tense: isTense,
              tensionReason,
            });
          }
        }
      }
    } else {
      currentRound.tense = isTense;
      currentRound.tensionReason = tensionReason;
      let addedSceneInElse = false;
      if (!matchesHandledCarry) {
        let changed = false;
        if (lastCount <= 0 || lastMsgId < 0) {
          st.lastRefreshAiCount = aiCount;
          st.lastRefreshMsgId = latestAi.id;
          changed = true;
        }
        const needsLegacySelfHeal = lastSwipeId < 0 && parsed.scenes.length > 0;
        if (lastSwipeId < 0) {
          st.lastRefreshSwipeId = swipeId;
          changed = true;
        }
        if (parsed.scenes.length) {
          for (const sc of parsed.scenes) {
            const curSc = st.scenes?.[sc.charId];
            if (!curSc) addedSceneInElse = true;
            if (!curSc || needsLegacySelfHeal || curSc.floorKey !== floorKey) {
              st.scenes[sc.charId] = { ...sc, chatKey: st.chatKey, floorKey };
              changed = true;
            }
          }
          if (needsLegacySelfHeal && st.usedExpectedTarget) {
            st.usedExpectedTarget = false;
            changed = true;
          }
        }
        if (parsed.metaScene && (!st.metaScene || st.metaScene.floorKey !== floorKey)) {
          st.metaScene = { ...parsed.metaScene, chatKey: st.chatKey, floorKey };
          changed = true;
        }
        if ((parsed.scenes.length || parsed.metaScene) && (!st.sceneSourceFloorNumber || st.sceneCarryFloorNumber)) {
          st.sceneSourceFloorNumber = latestAi.id + 1;
          clearCarryState(st);
          changed = true;
        } else if (!parsed.scenes.length && !parsed.metaScene && !Object.keys(st.scenes || {}).length && !st.metaScene && (st.sceneSourceFloorNumber || st.sceneCarryFloorNumber || st.lastCarryFloorKey)) {
          st.sceneSourceFloorNumber = 0;
          clearCarryState(st);
          changed = true;
        }
        if (changed) saveTheaterState();
      }
      const targetRoundSeed = matchesHandledCarry ? (st.lastFloorKey || floorKey) : floorKey;
      if (currentRound.seed !== targetRoundSeed && !String(currentRound.seed || '').startsWith('manual-')) {
        rerollRound(targetRoundSeed, {
          rollSeed: st.lastPlacementSeed || targetRoundSeed,
          skipScenePlacementOverride: Boolean(st.usedExpectedTarget),
          preserveDeferred: true,
          scenes: Object.values(st.scenes || {}),
          tense: isTense,
          tensionReason,
        });
      } else if (!matchesHandledCarry && !st.usedExpectedTarget && parsed.scenes.length && !String(currentRound.seed || '').startsWith('manual-')) {
        if (addedSceneInElse) reconcileRoundForActiveChars();
        applyScenesToPlacements(currentRound.placements, Object.values(st.scenes || {}));
      }
    }

    syncTailPromptInjection();
    updateFabBadge({ wake: didRefresh });
    uiApi?.refresh();
  }

  let observeTimer = null;
  const chatEl = hostDoc.querySelector('#chat');
  let observer = null;
  if (chatEl && typeof HOST_WIN.MutationObserver === 'function') {
    observer = new HOST_WIN.MutationObserver(() => {
      if (isHostStreaming()) return;
      hideTailBlocksInChatDom();
      clearTimeout(observeTimer);
      observeTimer = setTimeout(checkLatestGeneration, 700);
    });
    observer.observe(chatEl, { childList: true, subtree: true });
  }

  let instanceDestroyed = false;
  const hostLifecycleCleanups = [];
  const destroyInstance = () => {
    if (instanceDestroyed) return;
    instanceDestroyed = true;
    observer?.disconnect();
    clearTimeout(observeTimer);
    clearTimeout(fabDockTimer);
    for (const s of eventStops) { try { s.stop(); } catch {} }
    for (const fn of hostLifecycleCleanups.splice(0)) { try { fn(); } catch {} }
    uiApi?.destroy?.();
    assetCache.revokeAll();
    const uninjectPrompts = getHelper('uninjectPrompts');
    try { uninjectPrompts?.([TAIL_PROMPT_ID, ITEM_DROP_PROMPT_ID]); } catch {}
    try { getSTContext()?.setExtensionPrompt?.(TAIL_PROMPT_ID, '', 1, 0, false, 0); } catch {}
    try { getSTContext()?.setExtensionPrompt?.(ITEM_DROP_PROMPT_ID, '', 1, 0, false, 0); } catch {}
    HOST_WIN.removeEventListener('pointermove', onFabPointerMove);
    HOST_WIN.removeEventListener('pointerup', finishFabDrag);
    HOST_WIN.removeEventListener('pointercancel', finishFabDrag);
    HOST_WIN.removeEventListener('resize', handleHostViewportChange);
    HOST_WIN.removeEventListener('orientationchange', handleHostViewportChange);
    HOST_WIN.visualViewport?.removeEventListener?.('resize', handleHostViewportChange);
    fab.remove();
    frame?.remove();
    hostStyle.remove();
    if (HOST_WIN[INSTANCE_KEY]?.destroy === destroyInstance) {
      try { delete HOST_WIN[INSTANCE_KEY]; } catch {}
    }
  };

  if (typeof window?.addEventListener === 'function') {
    const onSelfPageHide = () => destroyInstance();
    window.addEventListener('pagehide', onSelfPageHide);
    hostLifecycleCleanups.push(() => window.removeEventListener('pagehide', onSelfPageHide));
  }

  // 沿沙箱 iframe 祖先链监听移除（无 subtree 开销），防止脚本被停用或删卡时顶层 iframe 形成死遮罩
  try {
    const frameEl = window.frameElement;
    const HostMO = HOST_WIN.MutationObserver;
    if (frameEl && typeof HostMO === 'function') {
      const ancestorObservers = [];
      let curNode = frameEl.parentNode;
      let hop = 0;
      while (curNode && hop < 12) {
        const obs = new HostMO(() => {
          if (!frameEl.isConnected) destroyInstance();
        });
        obs.observe(curNode, { childList: true });
        ancestorObservers.push(obs);
        curNode = curNode.parentNode;
        hop += 1;
      }
      hostLifecycleCleanups.push(() => {
        for (const o of ancestorObservers) { try { o.disconnect(); } catch {} }
      });
    }
  } catch {}

  const eventStops = [];
  const eventOnFn = getHelper('eventOn');
  const tavernEvents = HOST_WIN.TavernHelper?.tavern_events || globalThis.tavern_events || HOST_WIN.tavern_events;
  if (eventOnFn && tavernEvents) {
    const reg = (evName, fn) => {
      if (!evName) return;
      try {
        const ret = eventOnFn(evName, fn);
        if (ret && typeof ret.stop === 'function') eventStops.push(ret);
      } catch {}
    };
    const clearStaleGeneratingFlag = () => {
      const sp = getSTContext()?.streamingProcessor;
      if (!sp || sp.isFinished || sp.isStopped) {
        isGenerating = false;
        activeGenerationType = '';
        generatingStartedAt = 0;
      }
    };
    reg(tavernEvents.GENERATION_STARTED, (genType, _opts, dryRun) => {
      if (dryRun) return;
      activeGenerationType = String(genType || '').toLowerCase();
      isGenerating = true;
      generatingStartedAt = Date.now();
    });
    reg(tavernEvents.GENERATION_AFTER_COMMANDS, (genType, _opts, dryRun) => {
      if (dryRun) return;
      syncTailPromptInjection(null, { generationType: genType });
    });
    reg(tavernEvents.GENERATION_ENDED, () => { isGenerating = false; activeGenerationType = ''; generatingStartedAt = 0; checkLatestGeneration(); });
    reg(tavernEvents.GENERATION_STOPPED, () => { isGenerating = false; activeGenerationType = ''; generatingStartedAt = 0; checkLatestGeneration(); });
    reg(tavernEvents.MESSAGE_RECEIVED, () => { isGenerating = false; activeGenerationType = ''; generatingStartedAt = 0; checkLatestGeneration({ received: true }); });
    reg(tavernEvents.MESSAGE_UPDATED, () => checkLatestGeneration());
    reg(tavernEvents.MESSAGE_SWIPED, () => { clearStaleGeneratingFlag(); checkLatestGeneration({ swiped: true }); });
    reg(tavernEvents.MESSAGE_DELETED, () => {
      // 宿主「重新生成」在发完提示后会临时删掉同一条回复，不走玩家删楼的回退。
      if (isGenerating && activeGenerationType === 'regenerate') {
        activeGenerationType = '';
        return;
      }
      clearStaleGeneratingFlag();
      checkLatestGeneration({ deleted: true });
    });
    reg(tavernEvents.APP_READY, () => checkLatestGeneration());
    reg(tavernEvents.MORE_MESSAGES_LOADED, () => { hideTailBlocksInChatDom(); syncCustomNamesState({ persistChatTags: false }); });
    reg(tavernEvents.CHAT_CHANGED, () => {
      isGenerating = false;
      activeGenerationType = '';
      generatingStartedAt = 0;
      syncCustomNamesState({ persistChatTags: true });
      ensureChatTheaterState();
      rerollRound(`chat-${getCurrentChatKey()}`, { preserveDeferred: true });
      checkLatestGeneration();
    });
  }

  checkLatestGeneration();
  updateFabBadge();
  Promise.all([refreshRuntimeManifests(Boolean(IS_PREVIEW)), refreshContentPacks({ force: Boolean(IS_PREVIEW) })]).then(([, contentRes]) => {
    if (!IS_PREVIEW && contentRes?.applied) {
      checkLatestGeneration({ contentUpdated: true });
    }
    const isDropsAllPreview = IS_DEV && String(new URLSearchParams(HOST_WIN.location?.search || '').get('drops') || '').trim().toLowerCase() === 'all';
    if (IS_PREVIEW && (SHOWCASE_CHAR_IDS[config.rosterMode] || config.rosterMode === 'all_encounters_showcase')) {
      rerollRound(`preview-sync-${Date.now()}`, { preserveDeferred: false });
    } else {
      reconcileRoundForActiveChars();
      if (isDropsAllPreview && currentRound) {
        currentRound.itemDrops = rollItemDrops(currentRound.seed || `preview-drops-${Date.now()}`, { forceAll: true });
      }
    }
    syncTailPromptInjection();
    updateFabBadge();
    uiApi?.refresh();
  });

  activeRosterChangedHook = () => {
    uiApi?.closeHiddenCharTheater?.();
    syncTailPromptInjection();
    updateFabBadge();
    uiApi?.refresh?.();
  };
  customNamesChangedHook = () => {
    syncTailPromptInjection();
    uiApi?.refresh?.();
  };

  HOST_WIN[INSTANCE_KEY] = {
    open: openLounge,
    close: closeLounge,
    reroll: (seedText) => { rerollRound(seedText); updateFabBadge(); syncTailPromptInjection(); uiApi?.refresh(); },
    setActiveCharIds,
    getActiveCharIds,
    getCustomNames: () => resolveEffectiveCustomNames(),
    setCustomNames: saveCustomNamesFromPanel,
    spawnMetaEgg: () => { currentRound.metaEgg = rollMetaEggState(`manual-egg-${Date.now()}`, { force: true }); uiApi?.goToRoom?.('living_room'); uiApi?.refresh?.(); return currentRound.metaEgg; },
    refreshRuntimeManifests,
    refreshContentPacks,
    flushPendingContentUpdate,
    ENGINE_API,
    SCRIPT_VERSION,
    getState: () => ({
      version: SCRIPT_VERSION,
      config,
      theaterState: ensureChatTheaterState(),
      currentRound,
      runtimeManifestState,
      runtimeContentState,
      itemDrops: getAllItemDrops(),
      itemDropProbability: ITEM_DROP_PROBABILITY,
      metaEggProbability: META_EGG_PROBABILITY,
    }),
    getDiagnostics: () => ({
      hostInnerWidth: HOST_WIN.innerWidth,
      hostInnerHeight: HOST_WIN.innerHeight,
      hostVisualViewport: HOST_WIN.visualViewport
        ? { width: Math.round(HOST_WIN.visualViewport.width), height: Math.round(HOST_WIN.visualViewport.height) }
        : null,
      iframe: uiApi?.getDiagnostics?.() || null,
    }),
    destroy: destroyInstance,
  };
  console.log(`[云端茶话会] 公寓 Galgame 脚本已启动（v${SCRIPT_VERSION}｜运行时清单 + 92张半身 + 主回复尾块缓存版）`);
})();
