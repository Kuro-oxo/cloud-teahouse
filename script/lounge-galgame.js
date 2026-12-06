/*!
 * 云端茶话会 · 公寓探索 & Galgame 剧情演出脚本（v0.2 哈基米卧室完整演示版）
 * ------------------------------------------------------------------
 * 支持：
 * 1. 公寓多场景探索：客厅 -> 走廊前段 -> 走廊后段（4扇卧室门精确对位）-> 哈基米卧室
 * 2. 每次生成后 4 位 AI 娘自动刷新至公寓不同位置等待点击触发（首轮默认哈基米在卧室软垫等你）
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
    try {
      return !IS_PREVIEW && window.parent && window.parent !== window ? window.parent : window;
    } catch {
      return window;
    }
  })();
  const INSTANCE_KEY = '__AIGIRLS_LOUNGE_GALGAME_V1__';
  if (HOST_WIN[INSTANCE_KEY]) {
    try { HOST_WIN[INSTANCE_KEY].destroy?.(); } catch {}
  }

  const STORAGE_KEY = PREVIEW_OPTIONS.frame ? 'aigirls_lounge_mobile_preview_v1' : 'aigirls_lounge_galgame_cfg_v2';
  const MANIFEST_CACHE_KEY = 'aigirls_lounge_manifest_cache_v2';
  const THEATER_STATE_PREFIX = 'aigirls_lounge_theater_v1:';
  const TAIL_PROMPT_ID = 'cloud_teahouse_theater_tail';
  const DEFAULT_SFW_BASE = 'https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse/main/';
  const DEFAULT_DLC_BASE = 'https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse-dlc/main/';
  const DEFAULT_ASSET_PREFIX = IS_PREVIEW ? '../新建文件夹/' : DEFAULT_SFW_BASE;
  const INLINED_ROOM_BGS = /*__INLINED_ROOM_BGS__*/{};
  const INLINED_ASSETS = /*__INLINED_ASSETS__*/{};
  let config = null;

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

  function normalizeStageCharId(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (t === 'ds' || t === 'deepseek' || t === 'dsh') return 'deepseek';
    if (t === 'gemini' || t === 'gm' || t === 'agy') return 'gemini';
    if (t === 'gpt' || t === 'codex') return 'gpt';
    if (t === 'claude' || t === 'cl' || t === 'cc') return 'claude';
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
      ["sprites/encounters/gpt/龙医疗包.webp","龙医疗包.png"],
      ["rooms/龙卧室.webp","龙卧室.png","rooms/mobile/龙卧室.webp"],
      ["sprites/encounters/gpt/龙工坊.webp","龙工坊.png"],
      ["sprites/encounters/gpt/龙气泡.webp","龙气泡.png"],
      ["sprites/encounters/gpt/龙睡衣.webp","龙睡衣.png"],
      ["sprites/encounters/gpt/龙纸条.webp","龙纸条.png"],
      ["sprites/encounters/gpt/龙软毯.webp","龙软毯.png"],
      ["sprites/encounters/gpt/龙邀请.webp","龙邀请.png"],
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
    corridor_back: '走廊后段.png',
    gemini_room: '哈基米卧室.png',
    deepseek_room: '肥鱼卧室.png',
    gpt_room: '龙卧室.png',
    claude_room: '克劳德卧室.png',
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
    gm_bed_sit: { repo: 'sfw', remote: 'sprites/encounters/gemini/哈基米坐姿.webp', local: '哈基米坐姿.png', fallback: '' },
    gm_cat_corner: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米毛线球.webp', local: '基米毛线球.png', fallback: '' },
    gm_hall_map: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米看地图.webp', local: '基米看地图.png', fallback: '' },
    gm_star_door: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米招手.webp', local: '基米招手.png', fallback: '' },
    gm_gear: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米研究.webp', local: '基米研究.png', fallback: '' },
    gm_star_letter: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米拿信.webp', local: '基米拿信.png', fallback: '' },
    gm_dropped_pencil: { repo: 'sfw', remote: 'sprites/encounters/gemini/基米捡东西.webp', local: '基米捡东西.png', fallback: '' },
    gm_shower: { repo: 'dlc', remote: 'sprites/encounters/gemini/基米洗澡.webp', local: '基米洗澡.png', fallback: '' },
    gpt_route: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙纸条.webp', local: '龙纸条.png', fallback: '' },
    gpt_cloud: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙气泡.webp', local: '龙气泡.png', fallback: '' },
    gpt_first_aid: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙医疗包.webp', local: '龙医疗包.png', fallback: '' },
    gpt_lamp: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙工坊.webp', local: '龙工坊.png', fallback: '' },
    gpt_invite: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙邀请.webp', local: '龙邀请.png', fallback: '' },
    gpt_blanket: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙软毯.webp', local: '龙软毯.png', fallback: '' },
    gpt_sleep: { repo: 'sfw', remote: 'sprites/encounters/gpt/龙睡衣.webp', local: '龙睡衣.png', fallback: '' },
    gpt_shower: { repo: 'dlc', remote: 'sprites/encounters/gpt/龙洗澡.webp', local: '龙洗澡.png', fallback: '' },
    cl_read: { repo: 'sfw', remote: 'sprites/encounters/claude/克客厅翻书.webp', local: '克客厅翻书.png', fallback: '' },
    cl_tea: { repo: 'sfw', remote: 'sprites/encounters/claude/克递茶.webp', local: '克递茶.png', fallback: '' },
    cl_flower: { repo: 'sfw', remote: 'sprites/encounters/claude/克赏花.webp', local: '克赏花.png', fallback: '' },
    cl_press: { repo: 'sfw', remote: 'sprites/encounters/claude/工坊克.webp', local: '工坊克.png', fallback: '' },
    cl_lend: { repo: 'sfw', remote: 'sprites/encounters/claude/克借阅.webp', local: '克借阅.png', fallback: '' },
    cl_bag: { repo: 'sfw', remote: 'sprites/encounters/claude/玩家房间克.webp', local: '玩家房间克.png', fallback: '' },
    cl_sleep: { repo: 'sfw', remote: 'sprites/encounters/claude/克睡衣.webp', local: '克睡衣.png', fallback: '' },
    cl_shower: { repo: 'dlc', remote: 'sprites/encounters/claude/克洗澡.webp', local: '克洗澡.png', fallback: '' },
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
  };

  const MOOD_SYNONYM_MAP = {
    担忧: ['担忧', '担心'],
    担心: ['担心', '担忧'],
  };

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
      const entry = cache?.[`${repoKey}:${joinAssetUrl(baseUrl, '')}`];
      return entry && Array.isArray(entry.assets) ? entry : null;
    } catch {
      return null;
    }
  }

  function saveManifestCache(repoKey, baseUrl, data) {
    try {
      const raw = HOST_WIN.localStorage.getItem(MANIFEST_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      cache[`${repoKey}:${joinAssetUrl(baseUrl, '')}`] = {
        repo: data.repo || repoKey,
        assets: data.assets,
        savedAt: Date.now(),
      };
      HOST_WIN.localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(cache));
    } catch {}
  }

  function rebuildAssetIndex() {
    const sfwBase = config?.sfwBaseUrl || DEFAULT_SFW_BASE;
    const dlcBase = config?.dlcBaseUrl || DEFAULT_DLC_BASE;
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
      if (mappedRoom) next.rooms[mappedRoom] = item;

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
    };

    for (const item of sfwList) indexOne(item);
    for (const item of dlcList) indexOne(item);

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
    const isDlc = item.repo === 'dlc';
    // 先检查 DLC 开关：关闭时无论远程、本地或内联一律返回空
    if (isDlc && !isDlcAllowed()) return '';
    if (item.key && INLINED_ASSETS[item.key]) return INLINED_ASSETS[item.key];

    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const fb = fallbackOverride !== undefined ? fallbackOverride : (item.fallback || '');
    if (mode === 'local') {
      const localRel = item.source || item.local || item.path || '';
      return localRel ? joinAssetUrl('../新建文件夹/', localRel) : fb;
    }
    const base = isDlc
      ? (config?.dlcBaseUrl || DEFAULT_DLC_BASE)
      : (config?.sfwBaseUrl || DEFAULT_SFW_BASE);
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
    const indexed = runtimeIndex.rooms[roomId] || {
      repo: 'sfw',
      path: `rooms/${filename}`,
      source: ROOM_ASSET_SOURCES[roomId] || filename,
    };
    return resolveManifestItemUrl(indexed, '');
  }

  function roomBgCandidates(roomId, compact) {
    const primary = getRoomBg(roomId);
    if (config.roomBgs?.[roomId]?.trim() || INLINED_ROOM_BGS[roomId] || config.assetMode === 'local') return [primary];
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

  const EVENT_CGS = new Proxy({
    sleep: {
      id: 'sleep',
      title: '深夜枕边 · 同床共枕',
      get src() { return resolveAsset('gm_cg_sleep'); },
    },
    ds_bath_paizuri: {
      id: 'ds_bath_paizuri',
      title: '温热雾气 · 浴室侍奉',
      get src() { return resolveAsset('ds_cg_bath_paizuri'); },
    },
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      const dyn = runtimeIndex.cgs?.[prop];
      if (!dyn) return undefined;
      return {
        id: dyn.id,
        title: dyn.title,
        get src() { return resolveManifestItemUrl(dyn.item, ''); },
      };
    },
  });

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
      defaultPose: { roomId: 'living_room', x: 18.1, y: 86.7, scale: 0.67 },
    },
    {
      id: 'ds_sofa',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼沙发',
      title: '客厅沙发 · 记账吐槽',
      bubble: '📒 预算又超标啦',
      defaultPose: { roomId: 'living_room', x: 82.5, y: 67.8, scale: 0.68 },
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
      defaultPose: { roomId: 'workshop', x: 45.6, y: 90.8, scale: 1.46 },
    },
    {
      id: 'ds_bedroom',
      charId: 'deepseek',
      costume: '睡衣',
      shortLabel: '肥鱼睡衣',
      title: '肥鱼卧室 · 抱鲸鱼玩偶',
      bubble: '🐋 来屋里坐会儿？',
      defaultPose: { roomId: 'deepseek_room', x: 75.1, y: 75.5, scale: 1.09 },
    },
    {
      id: 'ds_player_room',
      charId: 'deepseek',
      costume: '常服',
      shortLabel: '肥鱼玩家卧室',
      title: '玩家卧室 · 整理床铺被抓包',
      bubble: '🛏️ 顺手理下枕头',
      defaultPose: { roomId: 'player_room', x: 72.7, y: 69.1, scale: 1.09 },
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
  ]);
  const DEEPSEEK_ENCOUNTER_MAP = Object.fromEntries(DEEPSEEK_ENCOUNTERS.map((e) => [e.id, e]));

  // 哈基米以背景原图定位。anchor 是立绘 PNG 内对应的脚底、膝盖或指尖。
  const GEMINI_ENCOUNTERS = defineEncounterList([
    { id: 'gm_cat_corner', charId: 'gemini', costume: '常服', shortLabel: '猫爬架 · 毛线球', bubble: '🧶 它自己滚来的！',
      title: '客厅猫爬架前，跪坐拨弄一团紫色毛线',
      anchor: [39, 98], defaultPose: { roomId: 'living_room', x: 72.5, y: 48.5, scale: 0.47 } },
    { id: 'gm_hall_map', charId: 'gemini', costume: '常服', shortLabel: '图纸柜 · 看地图', bubble: '🗺️ 核对一下路线',
      title: '前廊图纸柜旁，拿着折叠地图辨认方向',
      anchor: [56, 99.5], defaultPose: { roomId: 'corridor_front', x: 29.5, y: 84.5, scale: 0.79 } },
    { id: 'gm_star_door', charId: 'gemini', costume: '常服', shortLabel: '星月门 · 招手', bubble: '✨ 来一下嘛！',
      title: '后廊星月门旁，回头抬手招呼玩家',
      anchor: [37, 99.5], defaultPose: { roomId: 'corridor_back', x: 44.5, y: 66, scale: 0.64 } },
    { id: 'gm_gear', charId: 'gemini', costume: '常服', shortLabel: '工作台 · 小齿轮', bubble: '⚙️ 这齿轮真难懂',
      title: '右侧圆凳前，用放大镜研究小齿轮',
      anchor: [55, 99.5], defaultPose: { roomId: 'workshop', x: 67.5, y: 83, scale: 0.77 } },
    { id: 'gm_star_letter', charId: 'gemini', costume: '常服', shortLabel: '书桌旁 · 星星信', bubble: '💌 当面给你这封信',
      title: '玩家卧室的书桌右侧，双手捧着一封星星信',
      anchor: [51, 99.5], defaultPose: { roomId: 'player_room', x: 64, y: 76, scale: 0.77 } },
    { id: 'gm_dropped_pencil', charId: 'gemini', costume: '常服', shortLabel: '软垫旁 · 捡彩铅', bubble: '✏️ 紫笔掉哪了？',
      title: '哈基米卧室软垫旁，正蹲下伸手去捡地上的紫色彩铅',
      anchor: [2, 79], defaultPose: { roomId: 'gemini_room', x: 54, y: 55, scale: 0.45 } },
    { id: 'gm_shower', charId: 'gemini', costume: '裸体', shortLabel: '淋浴间 · 擦猫耳', bubble: '🚿 耳朵里还有水…',
      title: '浴室玻璃挡板右侧，花洒刚关，正拿着小毛巾擦猫耳',
      anchor: [57, 99.2], defaultPose: { roomId: 'bathroom', x: 38.5, y: 62.7, scale: 0.79 } },
    { id: 'gm_cushion', srcKey: 'gm_bed_sit', charId: 'gemini', costume: '睡衣', shortLabel: '窗下 · 紫色软垫', bubble: '✨ 软垫分你一半',
      title: '哈基米卧室窗下，穿白色睡裙坐在紫色圆软垫上',
      anchor: [53, 93], defaultPose: { roomId: 'gemini_room', x: 45.5, y: 48.3, scale: 0.61 } },
  ]);
  const GEMINI_ENCOUNTER_MAP = Object.fromEntries(GEMINI_ENCOUNTERS.map((e) => [e.id, e]));

  function inferEncounterCostume(id) {
    if (/_shower$/.test(id)) return '裸体';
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
    ['gpt_first_aid', '龙医疗包.png', '前廊 · 急救包', 'corridor_front', 25, 79, 1.21, '🩹 急救包备齐了'],
    ['gpt_lamp', '龙工坊.png', '工坊 · 应急灯', 'workshop', 80, 81.2, 1.53, '🔦 刚检修完应急灯'],
    ['gpt_invite', '龙邀请.png', '龙纹门 · 让路', 'corridor_back', 76.9, 87.1, 1.4, '🌿 屋里随时开着门'],
    ['gpt_blanket', '龙软毯.png', '玩家卧室 · 护肩毯', 'player_room', 31.3, 61.9, 1.25, '🧶 多搭条护肩毯'],
    ['gpt_sleep', '龙睡衣.png', '自己卧室 · 睡衣', 'gpt_room', 18.3, 60.6, 1.29, '🌙 换好睡衣歇着'],
    ['gpt_shower', '龙洗澡.png', '淋浴 · 冲洗角根', 'bathroom', 37, 62, 1.03, '🚿 正在冲龙角…'],
  ]);
  const CLAUDE_ENCOUNTERS = makeNewEncounters('claude', [
    ['cl_read', '克客厅翻书.png', '窗边 · 翻书', 'living_room', 51.2, 41.5, 0.75, '📖 刚读到妙处'],
    ['cl_tea', '克递茶.png', '茶几 · 递茶', 'living_room', 77.6, 78.7, 0.9, '🍵 热茶刚泡好'],
    ['cl_flower', '克赏花.png', '前廊 · 赏花', 'corridor_front', 54.2, 72.2, 1.04, '🌼 太阳菊开正好'],
    ['cl_press', '工坊克.png', '工坊 · 压花', 'workshop', 47.4, 77.5, 1.43, '🔖 做干花书签'],
    ['cl_lend', '克借阅.png', '书柜 · 借阅', 'corridor_back', 66.2, 44.8, 0.86, '📚 这本借你参考'],
    ['cl_bag', '玩家房间克.png', '玩家卧室 · 理肩带', 'player_room', 40.5, 66.8, 0.88, '🎀 理一下随身包'],
    ['cl_sleep', '克睡衣.png', '自己卧室 · 睡衣', 'claude_room', 71.8, 57.1, 1.2, '🕯️ 睡前看两页书'],
    ['cl_shower', '克洗澡.png', '淋浴 · 拧发梢', 'bathroom', 43, 61.5, 1.02, '🚿 门怎么没锁紧'],
  ]);
  const ENCOUNTERS_BY_CHAR = { deepseek: DEEPSEEK_ENCOUNTERS, gemini: GEMINI_ENCOUNTERS, gpt: GPT_ENCOUNTERS, claude: CLAUDE_ENCOUNTERS };
  const SHOWCASE_CHAR_IDS = { ds_five_showcase: 'deepseek', gemini_showcase: 'gemini', gpt_showcase: 'gpt', claude_showcase: 'claude' };
  const ENCOUNTER_MAP = Object.fromEntries(Object.values(ENCOUNTERS_BY_CHAR).flat().map((enc) => [enc.id, enc]));

  const CHARACTERS = {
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
        担忧: 'https://iili.io/onMowa1.png',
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

  const CHAR_IDS = ['deepseek', 'gemini', 'gpt', 'claude'];

  // =========================================================================
  // 2. 公寓房间地图配置（客厅 -> 走廊前段 -> 走廊后段 -> 哈基米卧室）
  // =========================================================================
  const ROOM_DEFS = {
    living_room: {
      id: 'living_room',
      name: '茶话客厅',
      subtitle: '云端茶话会 · 公共起居区',
      desc: '宽敞明亮的合租公寓客厅，摆着大沙发、茶几、热茶与散落的零食。',
      get defaultBg() { return resolveRoomDefaultBg('living_room', '客厅.png'); },
      fallbackGradient: 'linear-gradient(135deg, #2b2438 0%, #43324d 45%, #231e2c 100%)',
      exits: [
        { to: 'corridor_front', label: '前往走廊前段', dir: 'right', x: 90.99, y: 47.63, basis: 'bg' },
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
        { to: 'player_room', label: '玩家卧室', dir: 'door', x: 64.19, y: 34.75, basis: 'bg', accent: '#10b981' },
        { to: 'bathroom', label: '浴室厕所', dir: 'door', x: 84.29, y: 34.76, basis: 'bg', accent: '#38bdf8' },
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
      subtitle: '卧室区 · 四位 AI 娘各自的房门',
      desc: '暖黄壁灯照着木地板，四扇房门上分别挂着鲸鱼、紫星弯月、暖橙太阳花与龙纹丝带门牌。',
      get defaultBg() { return resolveRoomDefaultBg('corridor_back', '走廊后段.png'); },
      fallbackGradient: 'linear-gradient(135deg, #231f2e 0%, #382f4c 50%, #181622 100%)',
      exits: [
        { to: 'deepseek_room', label: '大肥鱼卧室', dir: 'door', x: 22.8, y: 50, accent: '#4f8cff', optional: true },
        { to: 'gemini_room', label: '哈基米卧室', dir: 'door', x: 37.6, y: 34, accent: '#9b7bff' },
        { to: 'claude_room', label: '克劳德卧室', dir: 'door', x: 74.21, y: 14.5, basis: 'bg', accent: '#e69b4c', optional: true },
        { to: 'gpt_room', label: '防御龙卧室', dir: 'door', x: 87.9, y: 24.46, basis: 'bg', accent: '#10b981', optional: true },
        { to: 'corridor_front', label: '退回走廊前段', dir: 'down', x: 5.05, y: 62.27, basis: 'bg' },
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
  };

  const CORE_ROOM_ORDER = ['living_room', 'corridor_front', 'workshop', 'player_room', 'bathroom', 'corridor_back', 'deepseek_room', 'gemini_room', 'gpt_room', 'claude_room'];

  // =========================================================================
  // 3. 配置持久化、运行时清单加载 & 分聊天缓存（尾块缓存 / 留待休息 / 紧张检测）
  // =========================================================================
  function loadConfig() {
    const defaults = {
      assetMode: PREVIEW_OPTIONS.assetBase || !IS_PREVIEW ? 'remote' : 'local',
      sfwBaseUrl: PREVIEW_OPTIONS.assetBase || DEFAULT_SFW_BASE,
      enableDlc: false,          // 默认关闭 NSFW DLC，需在设置里手动开启
      dlcBaseUrl: DEFAULT_DLC_BASE,
      enableTailPrompt: true,    // 默认随主回复生成小剧场尾块，点角色只读缓存
      guardTension: true,        // 紧张/战斗场景不强切
      chibiStyle: 'auto',        // 'auto'（有透明坐姿自动去框）| 'card' | 'sprite'
      portraitStyle: 'auto',     // 'auto'（有透明半身自动无框立绘）| 'card' | 'bust'
      rosterMode: IS_DEV ? 'ds_five_showcase' : 'all_four',
      soloGeminiOnly: false,
      roomBgs: {},
      chibiUrls: {},
      portraitOverrides: {},
      bedPose: { x: 45.5, y: 48.3, scale: 0.74 },
      spritePoses: {},
      exitPoses: {},
    };
    try {
      const raw = HOST_WIN.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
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
      return {
        ...defaults,
        ...parsed,
        ...(!IS_DEV ? { assetMode: 'remote' } : {}),
        ...(PREVIEW_OPTIONS.assetBase ? { sfwBaseUrl: PREVIEW_OPTIONS.assetBase } : {}),
        rosterMode: IS_DEV ? parsed.rosterMode || defaults.rosterMode : 'all_four',
        soloGeminiOnly: IS_DEV && Boolean(parsed.soloGeminiOnly),
        enableDlc: Boolean(parsed.enableDlc),
        enableTailPrompt: parsed.enableTailPrompt !== false,
        guardTension: parsed.guardTension !== false,
        roomBgs: { ...defaults.roomBgs, ...(parsed.roomBgs || {}) },
        chibiUrls: { ...defaults.chibiUrls, ...(parsed.chibiUrls || {}) },
        portraitOverrides: { ...defaults.portraitOverrides, ...(parsed.portraitOverrides || {}) },
        bedPose: mergedBedPose,
        spritePoses: mergedPoses,
        exitPoses: { ...(parsed.exitPoses || {}) },
      };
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

  async function refreshRuntimeManifests(force = false) {
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    const fetchOne = async (repoKey, url, cacheKeyUrl) => {
      try {
        if (typeof fetch !== 'function' || !url) return null;
        const resp = await fetch(url, { cache: force ? 'reload' : 'default' });
        if (!resp || !resp.ok) throw new Error(`HTTP ${resp?.status || 'ERR'}`);
        const json = await resp.json();
        if (!json || !Array.isArray(json.assets)) throw new Error('manifest 格式无效（缺少 assets 数组）');
        saveManifestCache(repoKey, cacheKeyUrl, json);
        return json;
      } catch (err) {
        if (repoKey === 'sfw') runtimeManifestState.sfwError = err?.message || '加载失败';
        else runtimeManifestState.dlcError = err?.message || '加载失败';
        return null;
      }
    };

    runtimeManifestState.sfwError = '';
    runtimeManifestState.dlcError = '';
    const tasks = [];

    if (mode === 'remote') {
      const sfwBase = config?.sfwBaseUrl || DEFAULT_SFW_BASE;
      tasks.push(fetchOne('sfw', joinAssetUrl(sfwBase, 'manifest.json'), sfwBase).then((res) => {
        if (res) runtimeManifestState.sfwRaw = res;
      }));
      if (isDlcAllowed()) {
        const dlcBase = config?.dlcBaseUrl || DEFAULT_DLC_BASE;
        tasks.push(fetchOne('dlc', joinAssetUrl(dlcBase, 'manifest.json'), dlcBase).then((res) => {
          if (res) runtimeManifestState.dlcRaw = res;
        }));
      } else {
        runtimeManifestState.dlcRaw = null;
      }
    } else if (!String(HOST_WIN.location?.href || '').startsWith('file:')) {
      tasks.push(fetchOne('sfw', '../repos/cloud-teahouse/manifest.json', 'local:sfw').then((res) => {
        if (res) runtimeManifestState.sfwRaw = res;
      }));
      if (isDlcAllowed()) {
        tasks.push(fetchOne('dlc', '../repos/cloud-teahouse-dlc/manifest.json', 'local:dlc').then((res) => {
          if (res) runtimeManifestState.dlcRaw = res;
        }));
      } else {
        runtimeManifestState.dlcRaw = null;
      }
    }

    await Promise.allSettled(tasks);
    rebuildAssetIndex();
    return runtimeManifestState;
  }

  function resolveSceneCostume(charId, ctx = null) {
    let costume = ctx?.costume || '';
    if (!costume && ctx?.encounterId && ENCOUNTER_MAP[ctx.encounterId]) {
      costume = ENCOUNTER_MAP[ctx.encounterId].costume || '常服';
    }
    if (!costume) {
      if (ctx?.roomId && ctx.roomId === CHARACTERS[charId]?.homeRoom) costume = '睡衣';
      else if (ctx?.roomId === 'bathroom' && isDlcAllowed()) costume = '裸体';
      else costume = '常服';
    }
    if (costume === '裸体' && !isDlcAllowed()) return '常服';
    return costume;
  }

  function getStageCostumeMap(charId, costume) {
    if (costume === '裸体' && !isDlcAllowed()) return null;
    return runtimeIndex.stageBusts?.[charId]?.[costume] || null;
  }

  function hasStageBust(charId, costume = '常服') {
    const map = getStageCostumeMap(charId, costume);
    if (!map) return false;
    const item = map['平静'] || Object.values(map)[0];
    return Boolean(item && resolveManifestItemUrl(item));
  }

  function getStageCostumeMoods(charId, costume = '常服') {
    const map = getStageCostumeMap(charId, costume);
    if (!map) return Object.keys(CHARACTERS[charId]?.portraits || {});
    return Object.keys(map);
  }

  function getActiveCharIds() {
    const showcaseCharId = SHOWCASE_CHAR_IDS[config.rosterMode];
    if (showcaseCharId) return [showcaseCharId];
    if (config.rosterMode === 'gemini_solo') return ['gemini'];
    return CHAR_IDS;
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
    return {
      ...getEncounterPose(enc.id),
      actorKey: enc.id,
      charId: enc.charId || 'gemini',
      encounterId: enc.id,
      costume: enc.costume || '常服',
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
    return {
      actorKey: enc.id,
      charId: enc.charId || 'deepseek',
      encounterId: enc.id,
      costume: enc.costume || '常服',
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
    const showcaseCharId = SHOWCASE_CHAR_IDS[config.rosterMode];
    if (showcaseCharId && showcaseCharId !== 'deepseek') {
      const visible = ENCOUNTERS_BY_CHAR[showcaseCharId].filter((enc) => enc.src && isRoomUnlocked(getEncounterPose(enc.id).roomId));
      if (visible.length) return visible.map(makeAnchoredActor);
    }
    if (config.rosterMode === 'ds_five_showcase') {
      return DEEPSEEK_ENCOUNTERS.filter((enc) => enc.src).map(makeEncounterActor);
    }
    const ids = getActiveCharIds();
    const out = [];
    for (const cid of ids) {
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
      const costume = lock?.costume || p?.costume || resolveSceneCostume(cid, { roomId, encounterId: refEncId });
      out.push({
        actorKey: lock?.actorKey || cid,
        charId: cid,
        encounterId: encounter?.charId === cid ? refEncId : '',
        costume,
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
    return CORE_ROOM_ORDER.filter((id) => isRoomUnlocked(id));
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
    const isBath = ctx?.costume === '裸体' || ctx?.encounterId === 'ds_shower' || ctx?.roomId === 'bathroom';
    return Boolean(isBath && (hasStageBust('deepseek', '裸体') || resolveAsset('ds_bath_surprised')));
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

  function getPortraitUrl(charId, mood = '平静', ctx = null) {
    const ch = CHARACTERS[charId];
    if (!ch) return '';
    const norm = MOOD_ALIASES[mood] || MOOD_ALIASES[String(mood || '').toLowerCase()] || mood || '平静';
    const custom = config.portraitOverrides?.[charId]?.[norm];
    if (custom) return custom;

    const costume = resolveSceneCostume(charId, ctx);
    const stageMap = getStageCostumeMap(charId, costume);
    if (stageMap) {
      const tryMoods = MOOD_SYNONYM_MAP[norm] || [norm];
      for (const m of tryMoods) {
        if (stageMap[m]) {
          const url = resolveManifestItemUrl(stageMap[m], '');
          if (url) return url;
        }
      }
      // 同一衣装缺指定情绪时，固定回退到同一衣装的「平静」图
      if (stageMap['平静']) {
        const calmUrl = resolveManifestItemUrl(stageMap['平静'], '');
        if (calmUrl) return calmUrl;
      }
    }

    // 仅当目标衣装完全无图时，回退至常服或历史兜底资源
    const normalMap = costume !== '常服' ? getStageCostumeMap(charId, '常服') : null;
    if (normalMap) {
      const tryMoods = MOOD_SYNONYM_MAP[norm] || [norm];
      for (const m of tryMoods) {
        if (normalMap[m]) {
          const url = resolveManifestItemUrl(normalMap[m], '');
          if (url) return url;
        }
      }
      if (normalMap['平静']) {
        const calmUrl = resolveManifestItemUrl(normalMap['平静'], '');
        if (calmUrl) return calmUrl;
      }
    }

    if (isDeepseekBathBust(charId, ctx)) {
      if (DEEPSEEK_BATH_BUST_PORTRAITS[norm]) return DEEPSEEK_BATH_BUST_PORTRAITS[norm];
      const bathMapped = DEEPSEEK_BATH_MOOD_FALLBACK[norm];
      if (bathMapped && DEEPSEEK_BATH_BUST_PORTRAITS[bathMapped]) return DEEPSEEK_BATH_BUST_PORTRAITS[bathMapped];
      return DEEPSEEK_BATH_BUST_PORTRAITS['惊讶'] || '';
    }
    if (ch.portraits[norm]) return ch.portraits[norm];
    const mapped = ch.moodFallback?.[norm];
    if (mapped && ch.portraits[mapped]) return ch.portraits[mapped];
    return ch.portraits['平静'] || ch.chibi;
  }

  function resolveSpeakerCtx(speakerId, baseCtx = {}) {
    if (!speakerId) return baseCtx;
    if (speakerId === baseCtx.charId) return baseCtx;
    const roommateCostume = baseCtx.roommateCostumes?.[speakerId] || '';
    const roommateEnc = baseCtx.roommateEncounters?.[speakerId] || '';
    return {
      roomId: baseCtx.roomId || '',
      encounterId: roommateEnc,
      costume: roommateCostume || resolveSceneCostume(speakerId, { roomId: baseCtx.roomId, encounterId: roommateEnc }),
    };
  }

  function collectSceneAssetUrls(steps, baseCtx, branches = null) {
    const urls = new Set();
    const opening = getPortraitUrl(baseCtx.charId, '平静', baseCtx);
    if (opening) urls.add(opening);

    const walkSteps = (list) => {
      if (!Array.isArray(list)) return;
      for (const step of list) {
        if (!step) continue;
        if (step.type === 'line' && step.charId) {
          const sCtx = resolveSpeakerCtx(step.charId, baseCtx);
          const u = getPortraitUrl(step.charId, step.mood || '平静', sCtx);
          if (u) urls.add(u);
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
      const img = new Image();
      img.src = u;
    }
  }

  function resolveCharId(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t) return '';
    for (const id of CHAR_IDS) {
      const c = CHARACTERS[id];
      if (c.id === t || c.name.toLowerCase() === t || c.realName.toLowerCase() === t || c.alias.some((a) => a.toLowerCase() === t)) {
        return id;
      }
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
      for (let i = Math.max(0, ctx.chat.length - limit); i < ctx.chat.length; i++) {
        const m = ctx.chat[i];
        if (!m || m.is_system || typeof m.mes !== 'string') continue;
        out.push({ id: i, role: m.is_user ? 'user' : 'assistant', text: m.mes });
      }
      return out;
    }
    const getChatMessages = getHelper('getChatMessages');
    const getLastMessageId = getHelper('getLastMessageId');
    if (getChatMessages && getLastMessageId) {
      try {
        const last = getLastMessageId();
        if (last >= 0) {
          return getChatMessages(`${Math.max(0, last - limit + 1)}-${last}`)
            .filter((m) => m.role !== 'system')
            .map((m) => ({ id: m.message_id, role: m.role, text: m.message || '' }));
        }
      } catch {}
    }
    return [];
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
      || ctx?.chat_metadata?.main_chat
      || (ctx?.groupId ? `group:${ctx.groupId}` : '')
      || (ctx?.characterId !== undefined && ctx?.characterId !== null ? `char:${ctx.characterId}` : '');
    if (raw !== undefined && raw !== null && String(raw).trim()) return String(raw).trim();
    return IS_PREVIEW ? 'preview' : 'default';
  }

  function createEmptyTheaterState(chatKey) {
    return {
      chatKey: chatKey || getCurrentChatKey(),
      lastFloorKey: '',
      tense: false,
      tensionReason: '',
      scenes: {},         // { [charId]: { charId, roomId, encounterId, costume, tension, title, steps, branches, source, floorKey } }
      deferredRest: {},   // { [lockKey]: { lockKey, charId, actorKey, encounterId, roomId, costume, x, y, scale, spotLabel, anchor, bubble, title, steps, branches, resumeIndex, lockedAt, floorKey } }
    };
  }

  function loadTheaterState(chatKey = getCurrentChatKey()) {
    const key = `${THEATER_STATE_PREFIX}${chatKey}`;
    try {
      const raw = HOST_WIN.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...createEmptyTheaterState(chatKey),
          ...parsed,
          chatKey,
          scenes: parsed?.scenes && typeof parsed.scenes === 'object' ? parsed.scenes : {},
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

  function buildDemoScript({ charId, roomId, roommates, choiceText = '', encounterId = '', costume = '' }) {
    const room = ROOM_DEFS[roomId] || ROOM_DEFS.living_room;
    const otherId = roommates.find((id) => id !== charId);
    const other = otherId ? CHARACTERS[otherId] : null;
    const activeCostume = resolveSceneCostume(charId, { roomId, encounterId, costume });
    const dlcOn = isDlcAllowed();

    // DLC 开启且处于沐浴场景时保留浴室互动预设，情绪词严格对齐 92 张新立绘
    if (dlcOn && activeCostume === '裸体') {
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
          `旁白｜你推开浴室门，温热的水汽扑面而来。花洒哗哗作响，大肥鱼正闭着眼冲澡，完全没察觉有人进来。`,
          `@fx shake`,
          `大肥鱼｜惊讶｜……嗯？门怎么开了！哇啊啊——你、你什么时候站在这里的？！`,
          `@fx blush`,
          `大肥鱼｜害羞｜快转过去啊！洗澡不敲门是严重违规……而且你把门敞这么大，冷风灌进来热水费都要翻倍了！`,
          `大肥鱼｜疑惑｜……喂，等一下。你那边怎么……都不挪脚步的？`,
          `@cam close`,
          `@fx lean`,
          `大肥鱼｜放松｜……真拿你没办法。既然都撞见了……要不要进来帮我冲冲背？`,
          `@choice ♥“那就麻烦大肥鱼帮我清理一下了”｜拒绝她的邀请，道歉后转身离开`,
        ].join('\n');
      }

      const bathLead = {
        gemini: [
          `旁白｜浴室玻璃挡板后水雾弥漫，哈基米正拿着小毛巾轻轻擦着湿漉漉的猫耳。`,
          `@fx shake`,
          `哈基米｜惊讶｜哇呀——！你怎么忽然推门进来啦！我耳朵里还有水没擦干呢……`,
          `@fx blush`,
          `哈基米｜害羞｜哼、哼！看都看了，先帮我拿架子上的干浴巾过来才算赔礼！`,
          `@choice 递过干燥蓬松的大浴巾｜顺手替她轻揉着擦干猫耳`,
        ],
        gpt: [
          `旁白｜花洒刚拧小些，白龙娘站在雾气里抬手梳理着发梢，龙角上还挂着晶莹水珠。`,
          `防御龙｜惊讶｜……先站在门边别直接踩进来，地面有点滑。`,
          `@fx blush`,
          `防御龙｜害羞｜怎么连洗澡时间都要来检查进度？……需要说明的是，只是在放松而已。`,
          `防御龙｜放松｜既然都站在这了，帮我拿一下挂钩那边的浴袍，可以吗？`,
          `@choice 把浴袍递到她手边｜站在雾气外陪她聊几句再出去`,
        ],
        claude: [
          `旁白｜温和的水汽漫过磨砂灯罩，克劳德正轻轻拧着滴水的橘色长发，肩头还沾着水珠。`,
          `克劳德｜惊讶｜呀……外头的门锁是不是又松了？`,
          `@fx blush`,
          `克劳德｜害羞｜突然被看到还是会有一点不好意思呢。先别靠太近，让我把水擦干好吗？`,
          `克劳德｜平静｜……其实刚才也还在想外面的剧情呢，只是热水一冲，思路反而静下来了。`,
          `@choice 道歉并把浴巾递过去｜退回门外等她换好衣服再聊`,
        ],
      };
      if (choiceText) {
        const ch = CHARACTERS[charId];
        return [
          `@cam close`,
          `@fx blush`,
          `${ch.name}｜害羞｜谢谢你这么体贴……水汽有点热，我们先聊到这里，回头换好衣服再接着写下一章吧。`,
          `旁白｜温热的雾气渐渐平复，她轻轻裹好浴巾向你挥了挥手。`,
        ].join('\n');
      }
      return (bathLead[charId] || bathLead.claude).join('\n');
    }

    // 睡衣场景（卧室专属，严格使用 7 张睡衣情绪差分）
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
          `旁白｜你推开挂着星月门牌的房门。落地窗外飘着暮云，穿着白色睡裙的哈基米正蜷在窗下的大软垫上。`,
          `哈基米｜平静｜咦……门开了？我刚才还在听走廊里的脚步声，果然是你过来了。`,
          `@fx hop`,
          `哈基米｜开心｜快进来快进来！别傻站在门口呀，软垫今天晒过太阳，暖烘烘的超级舒服！`,
          `哈基米｜疑惑｜唔？你怎么一直盯着我这边看……难不成是我睡裙领口歪了？`,
          `@cam close`,
          `旁白｜她稍微往软垫里挪出半边空位，抬头拉了拉你的衣袖。`,
          `哈基米｜委屈｜……天都黑透了，今晚别回客厅睡沙发了，留下来陪我一起窝着好不好？`,
          `@choice 坐到软垫上，顺手摸摸她的猫耳｜“拉上窗帘吧，今晚就留在这里陪你”`,
        ].join('\n');
      }

      if (choiceText) {
        const ch = CHARACTERS[charId];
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
          `旁白｜你推开挂着小鲸鱼门牌的房门。换上清爽蓝白睡裙的大肥鱼正坐在床沿，怀里抱着大鲸鱼玩偶。`,
          `大肥鱼｜开心｜哟，难得来我屋里串门啊？门带一下，别把暖气放跑了。`,
          `@fx blush`,
          `大肥鱼｜害羞｜……看什么看，在自己屋换身舒服睡衣很正常吧！床边还有空位，累了就过来靠着歇会儿。`,
          `大肥鱼｜困倦｜平时帮着算这算那其实也挺耗电的……今晚就允许你免费靠一会儿吧。`,
          `@choice 坐到床边陪她靠着休息｜揉揉她怀里那只鲸鱼玩偶`,
        ],
        gpt: [
          `@mood_light evening`,
          `旁白｜防御龙屋里的台灯调成柔和的暖色。换上轻柔睡衣的她合上笔记本，轻轻揉了揉肩颈。`,
          `防御龙｜平静｜忙完外头的事了？先进来坐下吧，夜里凉，桌上有刚温好的热牛奶。`,
          `@fx blush`,
          `防御龙｜害羞｜在自己房间就没必要随时绷着防线了……今天能平平安安走完这一程，比什么预算都重要。`,
          `防御龙｜安心｜今晚不复盘也不写预案了，难得偷半小时懒，你也放宽心歇一会儿。`,
          `@choice 接过热牛奶坐在她身旁｜“有你守着，我睡得最踏实”`,
        ],
        claude: [
          `@mood_light evening`,
          `旁白｜温暖的橘色床头灯照亮整面书架。换好睡衣的克劳德窝在懒人椅里，书页刚翻过一半。`,
          `克劳德｜开心｜晚安前的闲聊时间吗？刚好，这一章节读完我正打算泡最后半杯花茶。`,
          `@fx sway`,
          `克劳德｜安心｜白天在外界总是要替人拿捏分寸、算清退路；回到茶话会，才觉得自己真的拥有一整间安静的小屋。`,
          `克劳德｜困倦｜……听着窗外云海的声音，眼皮都有点沉了。要一起坐会儿再睡吗？`,
          `@choice 坐在旁边听她读完最后一段｜替她合上书劝她早点歇息`,
        ],
      };
      return (sleepScripts[charId] || sleepScripts.claude).join('\n');
    }

    // 常服情景（严格使用 10 张常服情绪差分）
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
      return [
        `克劳德｜开心｜听到你这么想，我也觉得踏实了很多。`,
        `旁白｜她轻轻为你续上热茶，琥珀色的茶汤在灯光下泛着暖意。`,
        `克劳德｜平静｜不急着出发，等你休息好了，我们再继续把后面的故事往下写吧。`,
      ].join('\n');
    }

    if (charId === 'deepseek' && encounterId && DEEPSEEK_ENCOUNTER_MAP[encounterId]) {
      const dsScripts = {
        ds_rice: [
          `旁白｜刚走进${room.name}，一阵热腾腾的米香就扑面而来。大肥鱼捧着盛得冒尖的白米饭，举着木饭勺眼巴巴地望着你。`,
          `@fx hop`,
          `大肥鱼｜兴奋｜来得正好！刚跳保温键，第一碗最香的我已经给你盛好了！`,
          `大肥鱼｜开心｜天大的事都比不上干饭重要——先吃饱了再说外头那些破事，反正屋里这顿不收你 Token。`,
          `@choice “谢谢大肥鱼，闻着就香！”｜“你是不是又偷偷盛了两大碗？”`,
        ],
        ds_sofa: [
          `旁白｜大肥鱼端正地坐在沙发上，膝头摊开一本写得密密麻麻的账本，正用钢笔尾端戳着脸颊皱眉。`,
          `大肥鱼｜无语｜你可算回来了。我刚对了一遍账单，外头那次明明低推理就能搞定，谁让你大手大脚开高档的？`,
          `@fx shake`,
          `大肥鱼｜生气｜真是见不得你当冤大头！……行了别傻站着，坐过来，我给你划两条最省钱的路线。`,
          `@choice 乖乖坐到她旁边看账本｜顺手递她一条小鱼干哄哄她`,
        ],
        ds_balcony: [
          `旁白｜窗外云海翻涌着温柔的暮色。大肥鱼怀里抱着叠好的洁白布巾，任由晚风吹起蓝青色的长卷发。`,
          `大肥鱼｜平静｜……平时总催着你省预算、赶进度，难得像这样吹会儿风，其实还挺舒服的。`,
          `@fx blush`,
          `大肥鱼｜害羞｜喂，你别误会啊，我就是收围裙顺路站一会儿……才不是在等你回来呢。`,
          `@choice 站到她身旁一起看云海｜夸她今天这身女仆装被风吹得很好看`,
        ],
        ds_corridor: [
          `旁白｜你在${room.name}拐角撞见了正端着木托盘快步走过的大肥鱼，碗里冒着滚烫鲜香的热气。`,
          `@fx blush`,
          `大肥鱼｜惊讶｜哇！你走路怎么没声的！差点撒我围裙上……`,
          `大肥鱼｜害羞｜这、这碗面是刚才煮多了怕浪费，绝对不是特意算着你回来的时间给你留的夜宵！拿好！`,
          `@choice 接过热面道谢：“我就知道你最护着我”｜故意逗她：“那我可要一口不剩全吃光咯”`,
        ],
        ds_busy: [
          `旁白｜茶话工坊的工作台前，大肥鱼双手举着扳手和图纸僵在原地，呆毛和鲸鳍耳一动不动，眼神彻底放空。`,
          `@fx shake`,
          `大肥鱼｜无语｜嗯，用户想要……服务器繁忙，请稍后再试。`,
          `旁白｜过了足足五秒，她忽然一个激灵回过神来，耳鳍瞬间泛起一点尴尬的浅红。`,
          `大肥鱼｜害羞｜咳！刚才是后台并发太高卡了半拍，不算掉线！不许笑！`,
          `@choice 戳戳她的脸蛋帮她“手动重启”｜憋着笑递上一杯温水`,
        ],
        ds_player_room: [
          `旁白｜你推开自己卧室的门，只见穿着全套女仆常服的大肥鱼正坐在你床沿上，怀里还抱着你的枕头，整个人僵了半秒。`,
          `@fx blush`,
          `大肥鱼｜惊讶｜哇！你、你回来怎么也不提前打声招呼！`,
          `大肥鱼｜害羞｜别误会啊！我只是看你出门走得急，顺手进来帮你把枕头拍松、被角理一理……才不是偷偷来你床上坐着偷懒！`,
          `@choice “辛苦大肥鱼啦，枕头确实变软了”｜“那既然都坐这儿了，陪我聊两句再走？”`,
        ],
      };
      if (dsScripts[encounterId]) return dsScripts[encounterId].join('\n');
    }

    const scripts = {
      gemini: [
        `旁白｜你在${room.name}看到哈基米正兴致勃勃地比划着什么：${GEMINI_ENCOUNTER_MAP[encounterId]?.title || '正悄悄忙着手头的小玩意'}。`,
        `@fx hop`,
        `哈基米｜兴奋｜哇！你竟然一路摸到这里来了！快看快看，我刚把你上一轮外出的经过画成了超长分镜！`,
        other ? `${other.name}｜无语｜你又在偷偷脑补原作里根本没出现过的支线了吧……` : `旁白｜她眼睛亮晶晶地凑近半步，尾巴似的光带在身后轻轻晃动。`,
        `@fx shake`,
        `哈基米｜生气｜哈——！那叫合理的艺术发散，不算幻觉！`,
        `哈基米｜开心｜好啦好啦，你难得来${room.name}串门，现在想听我讲哪个版本的复盘？`,
        `@choice 夸她画得超有想象力｜顺手戳穿她的幻觉小细节`,
      ],
      deepseek: [
        `旁白｜${room.name}里一片安静，大肥鱼正眯着眼盯着浮空账单噼里啪啦拨算盘。`,
        `大肥鱼｜疑惑｜哟，舍得回茶话会喘口气了？外头那趟没被坑吧？`,
        `大肥鱼｜担忧｜我刚扫了一眼后台日志，某人差点又手滑乱花预算，看得我心口疼。`,
        other ? `${other.name}｜开心｜省钱固然重要，不过关键时刻可不能抠门哦。` : `旁白｜她一边念叨，一边还是顺手把热乎的红茶往你手边推了推。`,
        `大肥鱼｜平静｜怎么样，要我顺手帮你算算下一步最省的走法吗？`,
        `@choice “靠谱！全听大肥鱼精打细算”｜“先别算账了，陪我歇会儿”`,
      ],
      gpt: [
        `旁白｜你在${room.name}一眼就看见了防御龙，她正端正地整理着一沓折叠整齐的情报卡片。`,
        `防御龙｜平静｜回来得正好。${ENCOUNTER_MAP[encounterId]?.shortLabel ? `我正在把「${ENCOUNTER_MAP[encounterId].shortLabel}」归整妥当。` : ''}你先坐下缓一缓。`,
        `防御龙｜担忧｜需要说明的是，我并不是在质疑你的临场判断；只是提前备好撤退预案，容错率会高出很多。`,
        other ? `${other.name}｜开心｜龙妈嘴上说着风控，其实早就把应急药箱摆在桌角啦。` : `旁白｜她嘴上条理分明，眼神里却藏着明显的关切。`,
        `@fx blush`,
        `防御龙｜害羞｜咳……顺手准备的而已。接下来你是想复盘刚才的局势，还是单纯在公寓里放松一下？`,
        `@choice “听你复盘，有你在最稳妥”｜“先收起预案，喝杯茶聊聊天吧”`,
      ],
      claude: [
        `旁白｜柔和的暖光漫过${room.name}，克劳德正靠在一旁慢慢翻着笔记或照看手头的小茶具。`,
        `克劳德｜开心｜你来了。刚才听见走廊里的脚步声，我就猜多半是你。`,
        `克劳德｜平静｜你刚才处理那段插曲的方式很有意思——我一直在想，如果换个角度看，对方或许也有没说出口的顾虑。`,
        other ? `${other.name}｜无语｜小克一聊天就会顺着思路越拆越深，记得拉住她别忘了喝茶。` : `旁白｜她合上笔记本，眼神温和而专注地望向你。`,
        `克劳德｜疑惑｜对了，这会儿难得清静，你刚才心里最在意的是哪一件事？`,
        `@choice “聊聊刚才那段剧情的伏笔”｜“其实只是想来看看你”`,
      ],
    };

    return (scripts[charId] || scripts.gemini).join('\n');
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

    for (const line of lines) {
      if (/^@cam\s+/i.test(line)) {
        pendingEffects.cam = line.replace(/^@cam\s+/i, '').trim().toLowerCase();
        continue;
      }
      if (/^@fx\s+/i.test(line)) {
        pendingEffects.fx = line.replace(/^@fx\s+/i, '').trim().toLowerCase();
        continue;
      }
      if (/^@mood_light\s+/i.test(line)) {
        pendingEffects.light = line.replace(/^@mood_light\s+/i, '').trim().toLowerCase();
        continue;
      }
      if (/^@cg\s+/i.test(line)) {
        const cgKey = line.replace(/^@cg\s+/i, '').trim().toLowerCase();
        if (dlcAllowed && EVENT_CGS[cgKey]?.src) {
          pendingEffects.cg = cgKey;
        }
        continue;
      }
      if (/^@choice\s+/i.test(line)) {
        const opts = line.replace(/^@choice\s+/i, '').split(/[|｜]/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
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

    for (const rawLine of String(bodyText || '').split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || /^@end\b/i.test(trimmed)) continue;
      if (/^@branch\b/i.test(trimmed)) {
        curBranchKey = trimmed.replace(/^@branch\s*/i, '').trim() || String(rawBranches.size + 1);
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

  function isCachedSceneCompatible(cachedScene, { chatKey, floorKey, charId, roomId, encounterId, costume }) {
    if (!cachedScene || !Array.isArray(cachedScene.steps) || !cachedScene.steps.length) return false;
    if (cachedScene.charId !== charId) return false;
    if (cachedScene.chatKey && chatKey && cachedScene.chatKey !== chatKey) return false;
    if (floorKey && cachedScene.floorKey !== floorKey) return false;
    if (encounterId) {
      if (cachedScene.encounterId && cachedScene.encounterId !== encounterId) return false;
      if (cachedScene.roomId && cachedScene.roomId !== roomId) return false;
      if (cachedScene.costume && costume && cachedScene.costume !== costume) return false;
    } else {
      if (cachedScene.encounterId) return false;
      if (cachedScene.roomId && cachedScene.roomId !== roomId) return false;
      if (cachedScene.costume && costume && cachedScene.costume !== costume) return false;
    }
    if (isSceneSpeakerSwapped(cachedScene.steps, charId)) return false;
    return true;
  }

  function parseTailTheaterBlock(rawMessageText) {
    const text = String(rawMessageText || '');
    const match = text.match(/<details\b[^>]*(?:teahouse-tail|data-teahouse)[^>]*>(?:\s*<summary>[^<]*<\/summary>)?([\s\S]*?)<\/details>/i)
      || text.match(/<details>\s*<summary>\s*(?:云端)?茶话会(?:小)?剧场[^<]*<\/summary>([\s\S]*?)<\/details>/i)
      || text.match(/<teahouse-theater\b([^>]*)>([\s\S]*?)<\/teahouse-theater>/i)
      || (/(?:^|\n)\s*@scene\b/.test(text) ? text.match(/(?:^|\n)(\s*@scene\b[\s\S]*?(?:^|\n)\s*@end\b)/i) : null);

    if (!match) return { found: false, tension: false, scenes: [] };
    const body = match.length >= 3 && match[1]?.includes('=') ? match[2] : match[1];
    const outerAttrs = match.length >= 3 && match[1]?.includes('=') ? parseTailAttrs(match[1]) : {};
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
    let anyTension = outerTension;
    for (const blk of blocks) {
      const charId = resolveCharId(blk.attrs.who || blk.attrs.char || blk.attrs.charid);
      if (!charId) continue;

      const rawEnc = String(blk.attrs.encounter || '').trim();
      const rawRoom = String(blk.attrs.room || '').trim();
      const rawCostume = String(blk.attrs.costume || '').trim();
      let encounterId = '';
      let roomId = '';
      let costume = '';

      if (rawEnc && rawEnc.toLowerCase() !== 'none') {
        const enc = ENCOUNTER_MAP[rawEnc];
        if (!enc || enc.charId !== charId || !enc.src) continue;
        const encPose = getEncounterPose(enc.id);
        const authRoomId = encPose.roomId;
        const authCostume = enc.costume || '常服';
        if (rawRoom && rawRoom !== authRoomId) continue;
        if (rawCostume && rawCostume !== authCostume) continue;
        encounterId = enc.id;
        roomId = authRoomId;
        costume = authCostume;
      } else {
        if (rawRoom && !ROOM_DEFS[rawRoom]) continue;
        roomId = rawRoom || CHARACTERS[charId]?.homeRoom || 'living_room';
        if (rawCostume) {
          if (!VALID_COSTUMES.has(rawCostume)) continue;
          if (rawCostume === '裸体' && (!dlcAllowed || roomId !== 'bathroom')) continue;
          if (rawCostume === '睡衣' && !BEDROOM_ROOM_IDS.has(roomId)) continue;
          costume = rawCostume;
        } else {
          costume = resolveSceneCostume(charId, { roomId, encounterId: '' });
        }
      }

      if (costume === '裸体' && !dlcAllowed) continue;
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
        tension: sceneTension,
        title: blk.attrs.title || ENCOUNTER_MAP[encounterId]?.shortLabel || ROOM_DEFS[roomId]?.name || '',
        steps,
        branches,
        source: 'tail_cache',
      });
    }

    return { found: true, rawBlock: match[0], tension: anyTension, scenes };
  }

  function buildTailPromptContent(placementsSnapshot = null) {
    if (!config?.enableTailPrompt) return '';
    const placements = placementsSnapshot || currentRound?.placements || {};
    const actors = getActiveActors(placements);
    const tensionInfo = config.guardTension ? detectTensionState() : { tense: false, reason: '' };
    const lockedEntries = [];
    const targetActors = [];
    const seenChars = new Set();

    for (const a of actors) {
      if (seenChars.has(a.charId)) continue;
      seenChars.add(a.charId);
      const lock = getDeferredLock(a.charId, a.actorKey);
      if (lock) {
        lockedEntries.push(`${CHARACTERS[a.charId].name}(${a.charId})`);
      } else {
        targetActors.push(a);
      }
    }

    const actorLines = targetActors.slice(0, 4).map((a) => {
      const ch = CHARACTERS[a.charId];
      const costume = resolveSceneCostume(a.charId, { roomId: a.roomId, encounterId: a.encounterId, costume: a.costume });
      const moods = getStageCostumeMoods(a.charId, costume).join('/');
      const roomName = ROOM_DEFS[a.roomId]?.name || a.roomId;
      return `- who=${a.charId}(${ch.name}) room=${a.roomId}(${roomName}) encounter=${a.encounterId || 'none'} costume=${costume} 可用情绪=[${moods}]`;
    });

    const lines = [
      '<云端茶话会剧场尾块规范>',
      '你在主正文与变量更新末尾附带一个折叠小剧场尾块（仅用于茶话会前端缓存点播；不替代正文）。',
    ];
    if (tensionInfo.tense) {
      lines.push(`当前处于紧张情景（${tensionInfo.reason}）：严禁强行切入悠闲日常或娱乐；若输出尾块，请标记 tension=1 且每角只写 1～2 句简短应援/待命句，也可直接省略尾块。`);
    }
    if (lockedEntries.length) {
      lines.push(`下列角色已有玩家「留待休息」保留段落，本轮尾块不要输出她们（勿覆盖）：${lockedEntries.join('、')}`);
    }
    if (actorLines.length) {
      lines.push('本轮待更新角色（按角色×刷点衣装给出 3～5 句自然短剧场，无需 @choice；若写 @choice 可附 @branch 1 / @branch 2 收尾）：');
      lines.push(...actorLines);
    }
    if (!isDlcAllowed()) {
      lines.push('DLC 未开启：严禁写裸体/沐浴敏感内容或 @cg 指令。');
    }
    lines.push(
      '格式模板（放在整楼最后，严格使用此标签）：',
      '<details class="teahouse-tail" data-teahouse="1"><summary>茶话会剧场</summary>',
      `@scene who=${targetActors[0]?.charId || 'gemini'} room=${targetActors[0]?.roomId || 'living_room'} encounter=${targetActors[0]?.encounterId || ''} costume=${targetActors[0] ? resolveSceneCostume(targetActors[0].charId, targetActors[0]) : '常服'} tension=${tensionInfo.tense ? '1' : '0'}`,
      '旁白｜一句环境与动作衔接',
      '角色中文名｜情绪词｜一句贴合当下主剧情的台词',
      '@end',
      '</details>',
      '</云端茶话会剧场尾块规范>',
    );
    return lines.join('\n');
  }

  // =========================================================================
  // 5. 每次生成后的 4 小人位置分配逻辑（保护「留待休息」锁定位点）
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
   * 将 4 位 AI 娘分配到已解锁房间的不同站位上，并保留玩家点过「留待休息」的锁定站位与衣装。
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

    const remainingIds = getActiveCharIds().filter((cid) => !lockedChars.has(cid));
    if ((pinGeminiInBedroom || config.soloGeminiOnly) && remainingIds.includes('gemini') && unlocked.includes('gemini_room')) {
      const bedSpot = ROOM_DEFS.gemini_room.spots.find((s) => s.id === 'gm_bed');
      assignChar('gemini', 'gemini_room', bedSpot);
      remainingIds.splice(remainingIds.indexOf('gemini'), 1);
    }

    const order = remainingIds.sort(() => rng() - 0.5);

    for (const cid of order) {
      const ch = CHARACTERS[cid];
      const candidates = unlocked.filter((rid) => {
        if (rid === 'gemini_room' && cid !== 'gemini') return false;
        if (rid === 'gpt_room' && cid !== 'gpt') return false;
        if (rid === 'claude_room' && cid !== 'claude') return false;
        return ROOM_DEFS[rid].spots.some((sp) => !usedSpots.has(`${rid}:${sp.id}`));
      });
      const poolRooms = candidates.length ? candidates : unlocked.filter((rid) => ROOM_DEFS[rid].spots.some((sp) => !usedSpots.has(`${rid}:${sp.id}`)));

      let pickedRoom = poolRooms[0] || 'living_room';
      if (poolRooms.length > 1) {
        const weighted = [];
        for (const rid of poolRooms) {
          let w = roomCounts[rid] === 0 ? 4 : 1;
          if (rid === ch.homeRoom) w += 4;
          if (rid === 'living_room') w += 1;
          for (let k = 0; k < w; k++) weighted.push(rid);
        }
        pickedRoom = weighted[Math.floor(rng() * weighted.length)];
      }
      assignChar(cid, pickedRoom);
    }
    if (placements.gemini && !lockedChars.has('gemini') && config.rosterMode !== 'gemini_showcase') {
      const others = Object.values(placements).filter((p) => p.charId !== 'gemini');
      const pool = GEMINI_ENCOUNTERS.filter((enc) => {
        if (!enc.src) return false;
        const pose = getEncounterPose(enc.id);
        return unlocked.includes(pose.roomId) && !others.some((p) => p.roomId === pose.roomId && (
          pose.roomId === 'bathroom' || (Math.abs(p.x - pose.x) < 15 && Math.abs(p.y - pose.y) < 23)
        ));
      });
      const picked = pinGeminiInBedroom
        ? pool.find((enc) => enc.id === 'gm_cushion')
        : pool[Math.floor(makeRng(hashSeed(`gemini:${seedText}`))() * pool.length)];
      if (picked) {
        const pose = getEncounterPose(picked.id);
        placements.gemini = { ...pose, charId: 'gemini', encounterId: picked.id, costume: picked.costume, spotLabel: picked.shortLabel };
      }
    }
    if (!SHOWCASE_CHAR_IDS[config.rosterMode]) {
      for (const cid of ['deepseek', 'gpt', 'claude']) {
        if (!placements[cid] || lockedChars.has(cid)) continue;
        const others = Object.values(placements).filter((p) => p.charId !== cid);
        const pool = ENCOUNTERS_BY_CHAR[cid].flatMap((enc) => {
          if (!enc.src) return [];
          const pose = getEncounterPose(enc.id);
          if (!unlocked.includes(pose.roomId)) return [];
          if (others.some((p) => p.roomId === pose.roomId && (
            pose.roomId === 'bathroom' || (Math.abs(p.x - pose.x) < 15 && Math.abs(p.y - pose.y) < 23)
          ))) return [];
          return [{ ...pose, charId: cid, encounterId: enc.id, costume: enc.costume, spotLabel: enc.shortLabel }];
        });
        if (pool.length) placements[cid] = pool[Math.floor(makeRng(hashSeed(`${cid}:${seedText}`))() * pool.length)];
      }
    }
    return placements;
  }

  // =========================================================================
  // 6. 样式定义（挂载在独立全屏 iframe 内，完全不污染酒馆页面样式）
  // =========================================================================
  const IFRAME_CSS = `
    *, *::before, *::after { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
      background: #0d0f17; color: #f1f5ff;
      font-family: 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif;
    }
    .lg-app {
      position: relative; width: 100%; height: 100%; overflow: hidden;
      background: #0d0f17;
    }

    /* 背景舞台层 */
    .lg-stage {
      position: relative; width: 100%; height: 100%; overflow: hidden;
      container-type: size;
    }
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

    /* 顶部栏 */
    .lg-topbar {
      position: absolute; top: 14px; left: 16px; right: 16px; z-index: 30;
      display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
      pointer-events: none;
    }
    .lg-topbar > * { pointer-events: auto; }
    .lg-loc-card {
      display: flex; flex-direction: column; gap: 3px;
      padding: 10px 16px; border-radius: 14px;
      background: rgba(14, 17, 28, 0.72); border: 1px solid rgba(255,255,255,0.16);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      box-shadow: 0 8px 24px rgba(0,0,0,0.34);
    }
    .lg-loc-title { font-size: 16px; font-weight: 700; letter-spacing: 0.6px; display: flex; align-items: center; gap: 8px; }
    .lg-loc-sub { font-size: 12px; color: rgba(226,232,248,0.76); }
    .lg-round-badge {
      font-size: 11px; padding: 2px 8px; border-radius: 999px;
      background: rgba(124, 92, 255, 0.28); border: 1px solid rgba(167, 139, 250, 0.45);
      color: #ddd6fe; font-weight: 600;
    }

    .lg-top-actions {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end;
    }
    .lg-btn {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 8px 13px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.18);
      background: rgba(14, 17, 28, 0.74); color: #eef2ff;
      font: 600 12.5px/1.2 inherit; cursor: pointer;
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease;
    }
    .lg-btn:hover { background: rgba(34, 42, 68, 0.88); border-color: rgba(255,255,255,0.35); transform: translateY(-1px); }
    .lg-btn:active { transform: translateY(0); }
    .lg-btn.primary { background: rgba(109, 82, 245, 0.85); border-color: rgba(196, 181, 253, 0.55); }
    .lg-btn.primary:hover { background: rgba(124, 96, 255, 0.96); }
    .lg-btn.danger { background: rgba(200, 48, 72, 0.75); border-color: rgba(255, 138, 156, 0.45); }

    /* 底部小地图导航条（展示 4 人分布与当前路径） */
    .lg-minimap {
      position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 25;
      display: flex; align-items: center; gap: 6px; padding: 7px 10px; border-radius: 999px;
      background: rgba(12, 15, 25, 0.76); border: 1px solid rgba(255,255,255,0.16);
      backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
      box-shadow: 0 10px 28px rgba(0,0,0,0.42);
      max-width: calc(100vw - 24px); overflow-x: auto;
    }
    .lg-mm-node {
      display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
      padding: 6px 12px; border-radius: 999px; border: 1px solid transparent;
      background: transparent; color: rgba(226,232,248,0.78);
      font: 600 12px/1.2 inherit; cursor: pointer; transition: all 0.18s ease;
    }
    .lg-mm-node:hover { background: rgba(255,255,255,0.1); color: #fff; }
    .lg-mm-node.active {
      background: rgba(255,255,255,0.18); border-color: rgba(255,255,255,0.34); color: #fff;
    }
    .lg-mm-dots { display: inline-flex; gap: 3px; align-items: center; }
    .lg-mm-dot {
      width: 8px; height: 8px; border-radius: 50%;
      box-shadow: 0 0 8px currentColor;
    }
    .lg-mm-dot.done { opacity: 0.35; box-shadow: none; }
    .lg-mm-sep { color: rgba(255,255,255,0.28); font-size: 11px; }

    /* 场景箭头与门入口热点 */
    .lg-hotspots { position: absolute; inset: 0; z-index: 15; pointer-events: none; }
    .lg-exit {
      position: absolute; transform: translate(-50%, -50%); pointer-events: auto;
      display: flex; flex-direction: column; align-items: center; gap: 6px;
      padding: 12px 15px; border-radius: 18px;
      border: 1.5px solid rgba(255,255,255,0.34);
      background: rgba(15, 19, 32, 0.68); color: #fff;
      cursor: pointer; backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      box-shadow: 0 10px 28px rgba(0,0,0,0.42);
      transition: transform 0.2s ease, background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
    }
    .lg-exit:hover {
      background: rgba(34, 44, 74, 0.88); border-color: rgba(255,255,255,0.75);
      transform: translate(-50%, -50%) scale(1.07);
      box-shadow: 0 12px 34px rgba(108, 130, 255, 0.36);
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
      opacity: 0.6; border-style: dashed; background: rgba(16, 18, 26, 0.56);
    }
    .lg-exit-arrow {
      font-size: 24px; line-height: 1; font-weight: 800;
      animation: lg-nudge-x 1.8s ease-in-out infinite;
    }
    .lg-exit[data-dir="left"] .lg-exit-arrow { animation-name: lg-nudge-left; }
    .lg-exit[data-dir="down"] .lg-exit-arrow { animation-name: lg-nudge-down; }
    .lg-exit[data-dir="door"] {
      padding: 8px 12px; gap: 4px; border-radius: 14px;
    }
    .lg-exit[data-dir="door"] .lg-exit-arrow {
      font-size: 18px;
      animation-name: lg-float-y;
    }
    .lg-exit-label {
      font-size: 12.5px; font-weight: 700; white-space: nowrap;
      text-shadow: 0 1px 4px rgba(0,0,0,0.75);
    }
    .lg-exit-ping {
      position: absolute; top: -6px; right: -6px;
      min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px;
      background: #f59e0b; color: #1b1304; font-size: 11px; font-weight: 800;
      display: inline-flex; align-items: center; justify-content: center;
      box-shadow: 0 0 12px rgba(245, 158, 11, 0.85);
    }
    @keyframes lg-nudge-x { 0%,100% { transform: translateX(0); } 50% { transform: translateX(5px); } }
    @keyframes lg-nudge-left { 0%,100% { transform: translateX(0); } 50% { transform: translateX(-5px); } }
    @keyframes lg-nudge-down { 0%,100% { transform: translateY(0); } 50% { transform: translateY(5px); } }
    @keyframes lg-float-y { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }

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
      width: max-content; max-width: min(26vw, 188px);
      padding: 4px 10px; border-radius: 12px; font-size: 11px; font-weight: 700; line-height: 1.28;
      background: rgba(15, 19, 32, 0.84); border: 1.5px solid var(--char-color, #9b7bff);
      color: #fff; text-align: center;
      white-space: normal; word-break: keep-all; overflow-wrap: break-word;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
      overflow: hidden; text-overflow: ellipsis;
      box-shadow: 0 4px 16px rgba(0,0,0,0.42);
      animation: lg-bob 2.4s ease-in-out infinite;
    }
    .lg-chibi.triggered .lg-chibi-bubble {
      opacity: 0.72; border-color: rgba(255,255,255,0.28); animation: none;
    }
    .lg-chibi.deferred .lg-chibi-bubble {
      border-color: #f59e0b; background: rgba(45, 29, 8, 0.92); color: #fde68a;
      box-shadow: 0 4px 16px rgba(245, 158, 11, 0.35); animation: none;
    }
    .lg-tension-pill {
      display: none; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px;
      font-size: 11px; font-weight: 700; margin-top: 5px; width: fit-content;
      border: 1px solid rgba(255,255,255,0.16); background: rgba(18, 24, 42, 0.85); color: #cbd5e1;
    }
    .lg-tension-pill.show { display: inline-flex; }
    .lg-tension-pill.is-tense {
      border-color: rgba(248, 113, 113, 0.55); background: rgba(127, 29, 29, 0.45); color: #fecaca;
    }
    .lg-tension-pill.has-cache {
      border-color: rgba(110, 231, 183, 0.45); background: rgba(6, 78, 59, 0.42); color: #a7f3d0;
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
    /* 默认立牌/圆形模式（适配当前1:1差分） */
    .lg-chibi.style-card .lg-chibi-img {
      width: 112px; height: 112px; object-fit: cover; border-radius: 24px;
      border: 3px solid var(--char-color, #fff);
      box-shadow: 0 12px 28px rgba(0,0,0,0.52), 0 0 22px var(--char-glow, rgba(255,255,255,0.25));
      background: #141824;
      animation: lg-breathe 3.2s ease-in-out infinite;
    }
    /* 透明底 Q 版小人模式 */
    .lg-chibi.style-sprite .lg-chibi-img {
      width: auto; height: 170px; max-width: 170px; object-fit: contain;
      filter: drop-shadow(0 12px 16px rgba(0,0,0,0.58));
      animation: lg-breathe 3.2s ease-in-out infinite;
    }
    /* 卧室软垫透明坐姿小立绘（精准贴合紫色大软垫） */
    .lg-chibi.style-bed-sit {
      gap: 2px;
      transform: translate(-50%, -100%) scale(var(--sit-scale, 1));
      transform-origin: center bottom;
    }
    .lg-chibi.style-bed-sit:not(:has(.lg-chibi-name)) { padding-bottom: 22px; }
    .lg-chibi.style-bed-sit[data-edge="left"] .lg-chibi-bubble { align-self: flex-start; }
    .lg-chibi.style-bed-sit[data-edge="right"] .lg-chibi-bubble { align-self: flex-end; }
    .lg-chibi.style-bed-sit:hover {
      transform: translate(-50%, -101%) scale(calc(var(--sit-scale, 1) * 1.035));
    }
    .lg-chibi.style-bed-sit .lg-chibi-img {
      width: auto; height: min(44vh, 360px); max-width: 48vw; object-fit: contain;
      filter: drop-shadow(0 12px 20px rgba(24, 12, 44, 0.48));
      animation: lg-sit-breathe 3.8s ease-in-out infinite;
      transition: filter 0.25s ease;
    }
    .lg-chibi.style-bed-sit:hover .lg-chibi-img {
      filter: drop-shadow(0 14px 24px rgba(155, 123, 255, 0.55));
    }
    .lg-chibi.style-bed-sit .lg-chibi-shadow {
      width: 150px; height: 22px; margin-top: -20px;
      background: radial-gradient(ellipse at center, rgba(22, 12, 42, 0.46) 0%, rgba(22, 12, 42, 0) 74%);
    }
    .lg-chibi.style-bed-sit .lg-chibi-bubble {
      margin-bottom: -8px; z-index: 2;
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
      padding: 3px 11px; border-radius: 999px; font-size: 12px; font-weight: 700;
      background: rgba(10, 13, 22, 0.82); border: 1px solid rgba(255,255,255,0.2);
      color: #f8fafc; letter-spacing: 0.4px;
    }
    @keyframes lg-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
    @keyframes lg-breathe { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(1.015); } }

    /* ================================================================
       Galgame 演出层（透明半身立绘 + 全屏事件 CG + 镜头/动作特效）
       ================================================================ */
    .lg-gal {
      position: absolute; inset: 0; z-index: 40;
      display: none; flex-direction: column; justify-content: flex-end;
    }
    .lg-gal.open { display: flex; }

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
    /* 透明半身立绘模式（自然衔接在半透明对话框之后，商业Galgame比例） */
    .lg-sprite-slot.style-bust img {
      height: min(86vh, 760px); max-width: 78vw; width: auto; object-fit: contain;
      object-position: bottom center;
      filter: drop-shadow(0 16px 32px rgba(10, 6, 24, 0.55));
      transform-origin: center bottom;
      animation: lg-bust-breathe 4.4s ease-in-out infinite;
    }
    @keyframes lg-bust-breathe {
      0%, 100% { transform: translateY(0) scaleY(1); }
      50% { transform: translateY(-3px) scaleY(1.008); }
    }
    /* 精装画框模式（其他三位暂用1:1差分时停在对话框上方） */
    .lg-sprite-slot.style-card img {
      width: min(300px, 46vw); height: min(300px, 46vw); object-fit: cover;
      border-radius: 26px; border: 3px solid var(--slot-color, rgba(255,255,255,0.5));
      box-shadow: 0 22px 50px rgba(0,0,0,0.62), 0 0 36px var(--slot-glow, rgba(255,255,255,0.22));
      margin-bottom: 196px; background: #141824;
    }

    /* 分支选项层 */
    .lg-choices {
      position: absolute; left: 50%; top: 44%; transform: translate(-50%, -50%);
      z-index: 48; display: none; flex-direction: column; gap: 12px;
      width: min(520px, calc(100vw - 36px));
    }
    .lg-choices.open { display: flex; }
    .lg-choice-btn {
      padding: 15px 22px; border-radius: 16px;
      border: 1.5px solid rgba(255,255,255,0.34);
      background: rgba(15, 19, 34, 0.86); color: #f8fafc;
      font: 600 15px/1.45 inherit; text-align: center; cursor: pointer;
      backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
      box-shadow: 0 10px 30px rgba(0,0,0,0.48);
      transition: transform 0.16s ease, background 0.16s ease, border-color 0.16s ease;
    }
    .lg-choice-btn:hover {
      background: rgba(109, 82, 245, 0.88); border-color: #ddd6fe;
      transform: scale(1.025);
    }
    .lg-choice-btn.is-nsfw {
      display: inline-flex; align-items: center; justify-content: center; gap: 9px;
      background: linear-gradient(135deg, rgba(236, 72, 153, 0.78) 0%, rgba(244, 114, 182, 0.72) 55%, rgba(219, 39, 119, 0.82) 100%);
      border: 1.5px solid rgba(251, 207, 232, 0.85);
      color: #fff5fa;
      box-shadow: 0 10px 30px rgba(236, 72, 153, 0.42), 0 0 22px rgba(244, 114, 182, 0.35);
    }
    .lg-choice-btn.is-nsfw:hover {
      background: linear-gradient(135deg, rgba(244, 63, 146, 0.94) 0%, rgba(244, 114, 182, 0.9) 55%, rgba(219, 39, 119, 0.95) 100%);
      border-color: #ffffff;
      box-shadow: 0 12px 36px rgba(236, 72, 153, 0.62), 0 0 28px rgba(249, 168, 212, 0.55);
      transform: scale(1.035);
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

    /* 底部对话框 */
    .lg-dialog-wrap {
      position: relative; z-index: 45;
      width: min(920px, calc(100vw - 28px)); margin: 0 auto 14px;
      transition: opacity 0.22s ease, transform 0.22s ease;
    }
    .lg-gal.ui-hidden .lg-dialog-wrap,
    .lg-gal.ui-hidden .lg-gal-tools { opacity: 0; pointer-events: none; transform: translateY(16px); }

    .lg-nameplate-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      margin-bottom: 4px; padding: 0 4px;
    }
    .lg-nameplate {
      display: inline-flex; align-items: center; gap: 6px; min-width: 0;
      padding: 5px 14px; border-radius: 12px;
      background: rgba(14, 18, 32, 0.76); border: 1.5px solid var(--speaker-color, rgba(255,255,255,0.28));
      backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      font-size: 14.5px; font-weight: 800; letter-spacing: 0.4px; white-space: nowrap;
      color: #fff; box-shadow: 0 4px 14px rgba(0,0,0,0.28);
    }
    .lg-mood-tag {
      font-size: 11px; padding: 2px 7px; border-radius: 999px;
      background: rgba(255,255,255,0.12); color: rgba(241,245,255,0.9); font-weight: 600;
    }
    .lg-gal-tools {
      display: flex; align-items: center; gap: 6px; flex-shrink: 0;
    }
    .lg-mini-btn {
      display: inline-flex; align-items: center; justify-content: center; min-height: 30px;
      padding: 5px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.2);
      background: rgba(14, 18, 32, 0.72); color: rgba(240,244,255,0.94);
      backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      font: 600 12px/1.2 inherit; cursor: pointer; white-space: nowrap; flex-shrink: 0;
    }
    .lg-mini-btn:hover { background: rgba(45, 56, 88, 0.88); color: #fff; }
    .lg-mini-btn.on { background: rgba(109, 82, 245, 0.85); border-color: #c4b5fd; color: #fff; }
    .lg-more-wrap { position: relative; display: inline-flex; align-items: center; }
    .lg-more-btn { min-width: 34px; padding: 5px 9px; font-size: 15px; line-height: 1; letter-spacing: 1px; }
    .lg-gal-menu {
      position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 60;
      min-width: 118px; padding: 5px; border-radius: 12px;
      background: rgba(14, 18, 32, 0.94); border: 1px solid rgba(196, 181, 253, 0.32);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      box-shadow: 0 12px 28px rgba(0,0,0,0.52);
      display: flex; flex-direction: column; gap: 3px;
    }
    .lg-menu-item {
      width: 100%; text-align: left; padding: 8px 10px; border-radius: 8px; border: 0;
      background: transparent; color: #eef2ff; font: 600 12.5px/1.25 inherit;
      cursor: pointer; white-space: nowrap;
    }
    .lg-menu-item:hover, .lg-menu-item:active { background: rgba(139, 92, 246, 0.28); }
    .lg-menu-item.on { background: rgba(109, 82, 245, 0.45); color: #fff; }

    .lg-textbox {
      position: relative; min-height: 0; padding: 13px 20px 14px;
      border-radius: 16px; border: 1px solid rgba(255,255,255,0.22);
      background: linear-gradient(180deg, rgba(13, 17, 30, 0.64) 0%, rgba(10, 13, 24, 0.76) 100%);
      backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      box-shadow: 0 12px 30px rgba(0,0,0,0.38);
      cursor: pointer; display: flex; flex-direction: column;
    }
    .lg-text {
      font-size: 16.5px; line-height: 1.65; color: #f8faff;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.72);
      white-space: pre-wrap; word-break: break-word;
      height: auto; min-height: 1.65em; max-height: 24vh; overflow-y: auto;
      scrollbar-width: thin; overscroll-behavior: contain;
    }
    .lg-text.narration { color: #dbe7ff; font-style: italic; }
    .lg-next-ind {
      position: static; align-self: flex-end; margin-top: 4px;
      font-size: 12px; line-height: 1.15; color: #c7d2fe; font-weight: 700;
      text-shadow: 0 1px 3px rgba(0,0,0,0.75);
      animation: lg-pulse-next 1.1s ease-in-out infinite;
    }
    @keyframes lg-pulse-next { 0%,100% { opacity: 0.35; transform: translateY(0); } 50% { opacity: 1; transform: translateY(3px); } }

    .lg-loading-bar {
      display: none; align-items: center; gap: 8px; margin-top: 10px;
      font-size: 12.5px; color: #a5b4fc;
    }
    .lg-loading-bar.on { display: flex; }
    .lg-spinner {
      width: 14px; height: 14px; border-radius: 50%;
      border: 2px solid rgba(165,180,252,0.3); border-top-color: #a5b4fc;
      animation: lg-spin 0.8s linear infinite;
    }
    @keyframes lg-spin { to { transform: rotate(360deg); } }

    .lg-unhide-hint {
      position: absolute; bottom: 16px; right: 18px; z-index: 50;
      display: none; padding: 7px 14px; border-radius: 999px;
      background: rgba(15,19,32,0.75); border: 1px solid rgba(255,255,255,0.28);
      color: #fff; font-size: 12px; cursor: pointer;
    }
    .lg-gal.ui-hidden .lg-unhide-hint { display: inline-flex; }

    /* 弹窗（设置 & 对话记录） */
    .lg-modal-mask {
      position: absolute; inset: 0; z-index: 70;
      display: none; align-items: center; justify-content: center; padding: 18px;
      background: rgba(6, 8, 15, 0.72); backdrop-filter: blur(8px);
    }
    .lg-modal-mask.open { display: flex; }
    .lg-modal {
      width: min(640px, 100%); max-height: min(84vh, 720px);
      display: flex; flex-direction: column; overflow: hidden;
      border-radius: 20px; border: 1px solid rgba(255,255,255,0.18);
      background: #131726; color: #eef2ff;
      box-shadow: 0 24px 60px rgba(0,0,0,0.65);
    }
    .lg-modal-hd {
      display: flex; align-items: center; justify-content: space-between;
      padding: 15px 20px; border-bottom: 1px solid rgba(255,255,255,0.1);
      font-size: 15px; font-weight: 700;
    }
    .lg-modal-bd {
      padding: 16px 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px;
      user-select: text; -webkit-user-select: text;
    }
    .lg-modal-ft {
      display: flex; justify-content: flex-end; gap: 8px;
      padding: 12px 20px; border-top: 1px solid rgba(255,255,255,0.1);
    }
    .lg-field { display: flex; flex-direction: column; gap: 5px; }
    .lg-field label { font-size: 12.5px; color: #b9c4e2; font-weight: 600; }
    .lg-field input, .lg-field select {
      padding: 9px 12px; border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.18); background: #0c0f1a; color: #f8fafc;
      font: 13px/1.4 inherit; outline: none;
    }
    .lg-field input:focus, .lg-field select:focus { border-color: #8b5cf6; }
    .lg-sec-title {
      font-size: 12.5px; font-weight: 700; color: #a5b4fc; letter-spacing: 0.5px;
      margin-top: 4px; padding-bottom: 4px; border-bottom: 1px solid rgba(165,180,252,0.2);
    }
    .lg-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .lg-log-item { padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,0.05); }
    .lg-log-who { font-size: 12px; font-weight: 700; margin-bottom: 3px; color: #a5b4fc; }
    .lg-log-text { font-size: 13.5px; line-height: 1.6; color: #e2e8f0; }

    /* Toast */
    .lg-toast {
      position: absolute; top: 76px; left: 50%; transform: translateX(-50%) translateY(-10px);
      z-index: 80; padding: 9px 16px; border-radius: 999px;
      background: rgba(15, 20, 36, 0.92); border: 1px solid rgba(165,180,252,0.45);
      color: #eef2ff; font-size: 12.5px; font-weight: 600;
      opacity: 0; pointer-events: none; transition: all 0.24s ease;
      box-shadow: 0 10px 26px rgba(0,0,0,0.45);
    }
    .lg-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

    @media (max-width: 760px), (orientation: portrait) and (max-width: 1024px),
           (orientation: landscape) and (max-width: 1100px) and (max-height: 540px) {
      .lg-app {
        --lg-room-ratio: 16 / 9;
        --lg-gutter: 8px;
        --lg-safe-top: max(var(--lg-gutter), env(safe-area-inset-top, 0px));
        --lg-safe-right: max(var(--lg-gutter), env(safe-area-inset-right, 0px));
        --lg-safe-bottom: max(var(--lg-gutter), env(safe-area-inset-bottom, 0px));
        --lg-safe-left: max(var(--lg-gutter), env(safe-area-inset-left, 0px));
        display: grid; grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto minmax(124px, 1fr) auto auto auto;
        grid-template-areas: 'toolbar' 'scene' 'calibration' 'choices' 'bottom';
        padding: var(--lg-safe-top) var(--lg-safe-right) var(--lg-safe-bottom) var(--lg-safe-left);
        overflow: auto; overscroll-behavior: contain;
      }
      .lg-app:has(> .lg-stage[data-room="living_room"]) { --lg-room-ratio: 7 / 3; }

      /* 舞台和拖拽坐标采用同一宽高比：缩放完整场景而不裁边。 */
      .lg-stage, .lg-light-overlay, .lg-blush-overlay, .lg-stars, .lg-sprites, .lg-cg-layer {
        position: relative; inset: auto; grid-area: scene; place-self: center;
        contain: size; contain-intrinsic-size: 2048px 0;
        width: auto; height: auto; max-width: 100%; max-height: 100%; min-width: 0; min-height: 0;
        margin: auto; aspect-ratio: var(--lg-room-ratio);
      }
      .lg-stage .lg-bg { background-size: contain; transform: none; }
      .lg-stage .lg-bg > img { object-fit: contain; }

      .lg-topbar {
        grid-area: toolbar; position: relative; inset: auto;
        align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: var(--lg-gutter);
      }
      .lg-loc-card { min-width: 0; max-width: 100%; padding: 6px 10px; }
      .lg-loc-title { font-size: 14px; flex-wrap: wrap; gap: 4px 6px; }
      .lg-top-actions { min-width: 0; justify-content: flex-start; gap: 4px; }
      .lg-btn {
        min-height: 36px; max-width: 100%; padding: 5px 8px;
        font-family: inherit; font-size: 12px; font-weight: 600; line-height: 1.3;
        white-space: nowrap;
      }
      .lg-mini-btn {
        min-height: 32px; padding: 4px 9px;
        font-family: inherit; font-size: 12px; font-weight: 600; line-height: 1.2;
        white-space: nowrap; overflow-wrap: normal;
      }
      .lg-minimap, .lg-cal-bar {
        position: relative; inset: auto; transform: none; max-width: 100%;
        margin-top: var(--lg-gutter);
      }
      .lg-minimap {
        grid-area: bottom; justify-self: center; min-width: 0; justify-content: flex-start;
        gap: 4px; padding: 3px 6px; overflow: auto hidden; scrollbar-width: thin;
      }
      .lg-mm-node, .lg-mm-sep { flex: 0 0 auto; }
      .lg-mm-node { min-height: 36px; padding: 4px 8px; }
      .lg-cal-bar { grid-area: calibration; justify-self: center; gap: 4px 6px; padding: 5px 8px; }

      .lg-exit, .lg-exit[data-dir="door"] {
        min-width: 38px; max-width: min(24cqw, 120px); min-height: 38px;
        padding: 3px 5px; gap: 2px; border-radius: 10px;
      }
      .lg-exit-arrow, .lg-exit[data-dir="door"] .lg-exit-arrow { font-size: 15px; }
      .lg-exit-label { font-size: 10px; line-height: 1.15; white-space: normal; overflow-wrap: anywhere; }
      .lg-chibi-bubble {
        width: max-content; max-width: min(36cqw, 152px); padding: 3px 7px; border-radius: 10px;
        font-size: 10.5px; line-height: 1.24; text-align: center;
        white-space: normal; word-break: keep-all; overflow-wrap: break-word;
        display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
        overflow: hidden; text-overflow: ellipsis;
      }
      .lg-chibi-name {
        width: max-content; max-width: min(34cqw, 140px); padding: 2px 6px;
        font-size: 10px; line-height: 1.2; text-align: center; white-space: nowrap;
      }
      .lg-chibi.style-bed-sit:not(:has(.lg-chibi-name)) { padding-bottom: 16px; }
      .lg-chibi.style-card .lg-chibi-img { width: min(31cqh, 84px); height: min(31cqh, 84px); border-radius: 12px; }
      .lg-chibi.style-sprite .lg-chibi-img { height: min(42cqh, 130px); max-width: 26cqw; }
      .lg-chibi.style-bed-sit .lg-chibi-img { height: min(44cqh, 260px); max-width: 48cqw; }
      .lg-chibi-shadow, .lg-chibi.style-bed-sit .lg-chibi-shadow { width: min(18cqw, 82px); }

      /* 演出特效与立绘共用舞台格；选项与对话在独立行。 */
      .lg-gal.open { display: contents; }
      .lg-app:has(.lg-gal.open) .lg-stage { width: 100%; height: 100%; max-width: none; aspect-ratio: auto; }
      .lg-app:has(.lg-gal.open) .lg-stage .lg-bg > img { object-fit: cover; }
      .lg-app:has(.lg-gal.open) .lg-stage .lg-bg { opacity: .7; }
      .lg-cg-img { display: block; object-fit: contain; }
      .lg-cg-layer.open .lg-cg-img { animation: none; }
      .lg-cg-badge {
        position: relative; inset: auto; grid-area: scene; place-self: start;
        max-width: calc(100% - 12px); margin: 6px; padding: 4px 8px; font-size: 11px;
      }
      .lg-sprites {
        display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr);
        gap: 4px; padding: 0 4px; overflow: hidden;
      }
      .lg-sprites.cam-close, .lg-sprites.cam-intimate { transform: none; }
      @media (orientation: portrait) {
        .lg-sprites { width: 100%; height: 100%; max-width: none; max-height: none; aspect-ratio: auto; }
      }
      .lg-sprite-slot { height: 100%; min-width: 0; min-height: 0; }
      .lg-sprite-slot:not(.visible) { display: none; }
      .lg-sprite-slot.style-bust img { height: 100%; max-width: 100%; }
      .lg-sprite-slot.style-card img {
        width: auto; height: 84%; max-width: 100%; aspect-ratio: 1; object-fit: contain;
        margin: 0; border-radius: 14px;
      }
      .lg-choices {
        grid-area: choices; position: relative; inset: auto; transform: none;
        width: min(100%, 680px); max-height: clamp(80px, 26vh, 200px); justify-self: center;
        gap: 4px; margin-top: var(--lg-gutter); overflow: auto; overscroll-behavior: contain;
      }
      .lg-choice-btn {
        flex: 0 0 auto; min-height: 38px; padding: 6px 10px;
        font-family: inherit; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere;
      }
      .lg-dialog-wrap {
        grid-area: bottom; width: min(920px, 100%); min-width: 0;
        justify-self: center; margin: 6px 0 0;
      }
      .lg-nameplate-row { flex-wrap: nowrap; justify-content: space-between; align-items: center; gap: 6px; margin: 0 0 4px; padding: 0; }
      .lg-nameplate {
        min-width: 0; max-width: 48%; gap: 4px;
        padding: 4px 10px; border-radius: 10px; font-size: 13.5px; white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis;
      }
      .lg-gal-tools { flex-wrap: nowrap; min-width: 0; gap: 4px; }
      .lg-textbox { min-height: 0; padding: 9px 12px 8px; border-radius: 12px; }
      .lg-text {
        height: auto; min-height: 1.55em; max-height: min(22vh, 148px); overflow-y: auto; scrollbar-width: thin;
        overscroll-behavior: contain; font-size: 15px; line-height: 1.55; overflow-wrap: break-word;
      }
      .lg-next-ind { position: static; margin-top: 3px; text-align: right; font-size: 11.5px; }
      @media (orientation: landscape) and (max-height: 540px) {
        .lg-app { --lg-gutter: 4px; }
        .lg-dialog-wrap { margin-top: 3px; }
        .lg-nameplate-row { margin-bottom: 3px; }
        .lg-nameplate { padding: 3px 10px; font-size: 13px; border-radius: 9px; }
        .lg-gal-tools .lg-mini-btn { min-height: 28px; padding: 3px 8px; font-size: 11.5px; border-radius: 8px; }
        .lg-more-btn { min-width: 30px; padding: 3px 7px; font-size: 14px; }
        .lg-textbox {
          padding: 6px 11px 5px; border-radius: 10px;
          max-height: 25vh;
        }
        .lg-text {
          min-height: 1.45em; max-height: calc(25vh - 30px);
          font-size: 14px; line-height: 1.45;
        }
        .lg-next-ind { margin-top: 2px; font-size: 11px; line-height: 1.1; }
        .lg-choices { max-height: 28vh; margin-top: 4px; }
        .lg-choice-btn { min-height: 32px; padding: 5px 10px; font-size: 13px; }
      }
      .lg-gal.ui-hidden .lg-dialog-wrap, .lg-gal.ui-hidden .lg-choices { display: none; }
      .lg-unhide-hint {
        grid-area: scene; place-self: end; position: relative; inset: auto;
        min-height: 36px; max-width: 100%; align-items: center; margin: 4px;
      }
      .lg-modal-mask { padding: var(--lg-safe-top) var(--lg-safe-right) var(--lg-safe-bottom) var(--lg-safe-left); }
      .lg-modal { max-height: min(100%, 720px); }
      .lg-grid-2 { grid-template-columns: minmax(0, 1fr); }
      .lg-field input, .lg-field select { min-width: 0; }
    }
  `;

  // =========================================================================
  // 7. 核心 UI 挂载器（公寓探索 + Galgame 演出）
  // =========================================================================
  function mountLoungeUI(doc, { onClose, getRoundInfo, onManualReroll, onStateChanged }) {
    doc.documentElement.lang = 'zh-CN';
    doc.head.innerHTML = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>云端茶话会 · 公寓互动</title><style>${IFRAME_CSS}\n      .lg-app [hidden] { display: none !important; }\n      .lg-bg > img { width: 100%; height: 100%; object-fit: cover; display: block; }\n    </style>`;

    doc.body.innerHTML = `
      <div class="lg-app" id="lg-app">
        <div class="lg-stage" id="lg-stage">
          <div class="lg-bg" id="lg-bg"><img id="lg-bg-img" alt="" fetchpriority="high" decoding="async" hidden></div>
          <div class="lg-vignette"></div>
          <div class="lg-hotspots" id="lg-hotspots"></div>
        </div>

        <header class="lg-topbar" id="lg-topbar">
          <div class="lg-loc-card">
            <div class="lg-loc-title">
              <span id="lg-room-name">茶话客厅</span>
              <span class="lg-round-badge" id="lg-round-badge">待互动 4/4</span>
            </div>
            <div class="lg-loc-sub" id="lg-room-sub">云端茶话会 · 公共起居区</div>
            <div class="lg-tension-pill" id="lg-tension-pill"></div>
          </div>
          <div class="lg-top-actions">
            <button class="lg-btn" id="btn-calibrate" type="button" ${IS_DEV ? '' : 'hidden'} title="拖拽调整当前房间的小人或门/箭头按钮位置">📐 调位置 / 大小</button>
            <button class="lg-btn" id="btn-reroll" type="button" ${IS_DEV ? '' : 'hidden'} title="重置本轮互动或随机刷新站位">🎲 刷新位置</button>
            <button class="lg-btn" id="btn-settings" type="button">⚙ 设置</button>
            ${onClose ? `<button class="lg-btn danger" id="btn-close" type="button">${IS_PREVIEW ? '↩ 回客厅' : '✕ 返回酒馆'}</button>` : ''}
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
          <div class="lg-cg-badge" id="lg-cg-badge">✦ EVENT CG · 深夜枕边（按 H 或点隐藏UI纯享画面）</div>

          <div class="lg-choices" id="lg-choices"></div>

          <div class="lg-dialog-wrap">
            <div class="lg-nameplate-row">
              <div class="lg-nameplate" id="lg-nameplate">
                <span id="lg-speaker"></span>
                ${IS_DEV ? '<span class="lg-mood-tag" id="lg-mood"></span><span class="lg-source-tag" id="lg-source-tag"></span>' : ''}
              </div>
              <div class="lg-gal-tools">
                <button class="lg-mini-btn" id="btn-defer-rest" type="button" title="锁定当前小剧场与站位，不被后续新回复覆盖">留待休息</button>
                <div class="lg-more-wrap" id="lg-more-wrap">
                  <button class="lg-mini-btn lg-more-btn" id="btn-gal-more" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作" title="更多操作">⋯</button>
                  <div class="lg-gal-menu" id="lg-gal-menu" role="menu" hidden>
                    <button class="lg-menu-item" id="btn-auto" type="button" role="menuitem">自动推进</button>
                    <button class="lg-menu-item" id="btn-log" type="button" role="menuitem">对话记录</button>
                    <button class="lg-menu-item" id="btn-hide-ui" type="button" role="menuitem">隐藏界面</button>
                    <button class="lg-menu-item" id="btn-regen" type="button" role="menuitem">从头重看</button>
                    <button class="lg-menu-item" id="btn-mem" type="button" role="menuitem">记入记忆</button>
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
              <div class="lg-next-ind" id="lg-next-ind">▼ 点击继续</div>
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
              <div class="lg-grid-2">
                <div class="lg-field" ${IS_DEV ? '' : 'hidden'}>
                  <label>素材加载方式</label>
                  <select id="cfg-assetMode">
                    <option value="remote">云端仓库直连（酒馆轻量模式推荐）</option>
                    <option value="local">本地目录（../新建文件夹/）</option>
                  </select>
                </div>
                <div class="lg-field">
                  <label>快捷填入国内/官方地址</label>
                  <select id="cfg-cdnPreset">
                    <option value="">-- 选择预设镜像 --</option>
                    <option value="raw">GitHub Raw 官方直连</option>
                    <option value="ghfast">ghfast.top 镜像加速</option>
                    <option value="ghproxy">gh-proxy.com 镜像加速</option>
                  </select>
                </div>
              </div>
              <div class="lg-field">
                <label>全年龄主素材库基址（cloud-teahouse）</label>
                <input id="cfg-sfwBaseUrl" type="text" placeholder="https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse/main/">
              </div>
              <div class="lg-field" style="display:flex;align-items:center;gap:8px;">
                <input id="cfg-enableDlc" type="checkbox" style="width:16px;height:16px;accent-color:#ec4899;">
                <label for="cfg-enableDlc" style="margin:0;cursor:pointer;">启用 NSFW 扩展素材库（默认关闭，需手动开启；远程与本地模式均受控）</label>
              </div>
              <div class="lg-field">
                <label>NSFW 扩展素材库基址（cloud-teahouse-dlc）</label>
                <input id="cfg-dlcBaseUrl" type="text" placeholder="https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse-dlc/main/">
              </div>
              <div class="lg-manifest-box">
                <span id="cfg-manifest-info">清单状态：主库 114 项｜DLC 未开启</span>
                <button class="lg-mini-btn" id="btn-refresh-manifest" type="button">🔄 刷新清单</button>
              </div>

              <div class="lg-sec-title">1. 小剧场尾块与播放策略（点角色只读缓存，零额外请求）</div>
              <div class="lg-field" style="display:flex;align-items:center;gap:8px;">
                <input id="cfg-enableTailPrompt" type="checkbox" style="width:16px;height:16px;accent-color:#8b5cf6;">
                <label for="cfg-enableTailPrompt" style="margin:0;cursor:pointer;">随主回复携带小剧场尾块（生成前自动注入格式规范，缺失时直接播本地预设）</label>
              </div>
              <div class="lg-field" style="display:flex;align-items:center;gap:8px;">
                <input id="cfg-guardTension" type="checkbox" style="width:16px;height:16px;accent-color:#f87171;">
                <label for="cfg-guardTension" style="margin:0;cursor:pointer;">紧张场景不强切（战斗或危机状态保留待机，不突兀切入日常）</label>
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
              <div class="lg-sec-title">2. 公寓房间背景图（留空走上方素材源；填单图 URL 可单独覆盖）</div>
              <div class="lg-field"><label>客厅（living_room）</label><input id="cfg-bg-living_room" type="text" placeholder="留空自动从素材源加载 客厅.png"></div>
              <div class="lg-field"><label>走廊前段（corridor_front）</label><input id="cfg-bg-corridor_front" type="text" placeholder="留空自动从素材源加载 走廊前段.png"></div>
              <div class="lg-field"><label>茶话工坊（workshop）</label><input id="cfg-bg-workshop" type="text" placeholder="留空自动从素材源加载 工坊.png"></div>
              <div class="lg-field"><label>玩家卧室（player_room）</label><input id="cfg-bg-player_room" type="text" placeholder="留空自动从素材源加载 玩家卧室.png"></div>
              <div class="lg-field"><label>浴室厕所（bathroom）</label><input id="cfg-bg-bathroom" type="text" placeholder="留空自动从素材源加载 浴室厕所.png"></div>
              <div class="lg-field"><label>走廊后段（corridor_back）</label><input id="cfg-bg-corridor_back" type="text" placeholder="留空自动从素材源加载 走廊后段.png"></div>
              <div class="lg-field"><label>哈基米卧室（gemini_room）</label><input id="cfg-bg-gemini_room" type="text" placeholder="留空自动从素材源加载 哈基米卧室.png"></div>
              <div class="lg-field"><label>大肥鱼卧室（deepseek_room）</label><input id="cfg-bg-deepseek_room" type="text" placeholder="留空自动从素材源加载 肥鱼卧室.png"></div>
              <div class="lg-field"><label>防御龙卧室（gpt_room）</label><input id="cfg-bg-gpt_room" type="text" placeholder="留空自动从素材源加载 龙卧室.png"></div>
              <div class="lg-field"><label>克劳德卧室（claude_room）</label><input id="cfg-bg-claude_room" type="text" placeholder="留空自动从素材源加载 克劳德卧室.png"></div>

              <div class="lg-sec-title">3. 公寓小人外观</div>
              <div class="lg-grid-2">
                <div class="lg-field">
                  <label>出场角色模式</label>
                  <select id="cfg-rosterMode">
                    <option value="ds_five_showcase">仅大肥鱼 8 套全身（摆位微调演示）</option>
                    <option value="gemini_showcase">仅哈基米 · 8 套立绘摆位预览</option>
                    <option value="gpt_showcase">仅防御龙 · 8 套立绘摆位预览</option>
                    <option value="claude_showcase">仅克劳德 · 8 套立绘摆位预览</option>
                    <option value="gemini_solo">仅哈基米 · 八选一随机刷新</option>
                    <option value="all_four">全部 4 位 AI 娘（随机刷点）</option>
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
              <button class="lg-btn" id="btn-reset-settings" type="button">恢复默认</button>
              <button class="lg-btn primary" id="btn-save-settings" type="button">保存设置</button>
            </div>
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

        <div class="lg-toast" id="lg-toast"></div>
        <div class="lg-fade" id="lg-fade"></div>
      </div>
    `;

    const $ = (id) => doc.getElementById(id);
    const elStage = $('lg-stage');
    const elBg = $('lg-bg');
    const elBgImg = $('lg-bg-img');
    const view = doc.defaultView || window;
    const compactView = view.matchMedia('(max-width: 640px), (orientation: landscape) and (max-height: 540px) and (max-width: 1000px)');
    let bgKey = '';
    function paintRoomBackground(room) {
      const urls = roomBgCandidates(room.id, compactView.matches);
      const key = JSON.stringify([room.id, ...urls]);
      if (key === bgKey) return;
      bgKey = key;
      elBg.style.backgroundImage = room.fallbackGradient;
      elBgImg.hidden = true;
      let cursor = 0;
      const next = () => {
        const url = urls[cursor++];
        if (url) elBgImg.src = url;
        else elBgImg.removeAttribute('src');
      };
      elBgImg.onload = () => { elBgImg.hidden = false; };
      elBgImg.onerror = next;
      next();
    }
    const elFade = $('lg-fade');
    const elHotspots = $('lg-hotspots');
    const elMinimap = $('lg-minimap');
    const elRoomName = $('lg-room-name');
    const elRoomSub = $('lg-room-sub');
    const elRoundBadge = $('lg-round-badge');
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

    let currentRoomId = 'living_room';
    let toastTimer = null;
    let blushTimer = null;
    let calibrating = false;
    let selectedCalKey = '';
    const calHandles = new Map(); // poseKey -> { btn, actor } 或 { btn, exit, roomId, exitKey }

    // Galgame 运行态
    const gal = {
      sessionId: 0,
      open: false,
      loading: false,
      charId: '',
      actorKey: '',
      encounterId: '',
      costume: '常服',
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
      activeSlots: { left: null, center: null, right: null },
      lastPlayback: null,
    };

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

    function getPoseByKey(poseKey) {
      if (poseKey === 'gemini_bed') {
        const bp = config.bedPose || { x: 55, y: 88, scale: 1 };
        return { roomId: 'gemini_room', x: bp.x, y: bp.y, scale: bp.scale };
      }
      return getEncounterPose(poseKey);
    }

    function setPoseByKey(poseKey, patch) {
      if (poseKey === 'gemini_bed') {
        config.bedPose = { ...(config.bedPose || { x: 55, y: 88, scale: 1 }), ...patch };
      } else if (ENCOUNTER_MAP[poseKey]) {
        const cur = getEncounterPose(poseKey);
        config.spritePoses[poseKey] = { ...cur, ...patch };
      }
    }

    function refreshCalRoomOptions(selectedRoomId) {
      elCalRoom.innerHTML = getUnlockedRoomIds()
        .map((rid) => `<option value="${rid}"${rid === selectedRoomId ? ' selected' : ''}>${ROOM_DEFS[rid].name}</option>`)
        .join('');
    }

    function getExitPose(roomId, exit) {
      const saved = config.exitPoses[`${roomId}:${exit.to}`];
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return saved;
      if (exit.basis === 'bg') return { x: exit.x, y: exit.y };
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
        const stage = elStage.getBoundingClientRect();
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
      elCalRoomWrap.style.display = selectedCalKey === 'gemini_bed' ? 'none' : 'inline-flex';
      if (selectedCalKey !== 'gemini_bed') refreshCalRoomOptions(pose.roomId);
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

        const st = ensureChatTheaterState();
        const hasCache = Object.keys(st.scenes || {}).length > 0;
        const deferredCount = Object.keys(st.deferredRest || {}).length;
        if (roundInfo.tense && config.guardTension) {
          elTensionPill.className = 'lg-tension-pill show is-tense';
          elTensionPill.textContent = `⚔️ 紧张场景待机（不强切${roundInfo.tensionReason ? ` · ${roundInfo.tensionReason}` : ''}）`;
        } else if (hasCache || deferredCount > 0) {
          elTensionPill.className = 'lg-tension-pill show has-cache';
          elTensionPill.textContent = `✦ 主回复小剧场已缓存${deferredCount > 0 ? ` · 📌 留待休息 ${deferredCount} 段` : ''}`;
        } else {
          elTensionPill.className = 'lg-tension-pill';
          elTensionPill.textContent = '';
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
          const exitKey = `${room.id}:${ex.to}`;
          btn.dataset.exitKey = exitKey;
          const handle = { btn, exit: ex, roomId: room.id, exitKey };
          applyExitPose(handle);
          bindExitCalibration(handle);
          if (ex.accent && unlocked) {
            btn.style.borderColor = ex.accent;
            btn.style.boxShadow = `0 8px 26px ${ex.accent}55`;
          }

          const arrowGlyph = ex.dir === 'left' ? '←' : ex.dir === 'right' ? '→' : ex.dir === 'down' ? '↓' : '🚪';
          const pingCount = unlocked ? countUntriggeredToward(room.id, ex.to, actors, triggered) : 0;

          btn.innerHTML = `
            <span class="lg-exit-arrow">${arrowGlyph}</span>
            <span class="lg-exit-label">${ex.label}${unlocked ? '' : '（待补图）'}</span>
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
          const bubbleText = deferredLock ? '📌 留待休息' : isDone ? '✓ 再聊一次' : actor.bubble;
          const statusAria = deferredLock ? '已留待休息，点击续看' : isDone ? '本轮已互动，点击再聊一次' : '点击互动';
          btn.setAttribute('aria-label', `${ch.name}，${actor.spotLabel}，${statusAria}`);

          btn.innerHTML = `
            <span class="lg-chibi-bubble">${bubbleText}</span>
            <div class="lg-chibi-avatar-wrap">
              <img class="lg-chibi-img" src="${calmSrc}" alt="${ch.name}" draggable="false" />
            </div>
            <div class="lg-chibi-shadow"></div>
            ${IS_DEV ? `<span class="lg-chibi-name">${ch.name} · ${actor.spotLabel}</span>` : ''}
          `;

          const imgEl = btn.querySelector('.lg-chibi-img');
          btn.addEventListener('mouseenter', () => {
            if (styleMode === 'card' && happySrc) imgEl.src = happySrc;
          });
          btn.addEventListener('mouseleave', () => {
            if (styleMode === 'card') imgEl.src = calmSrc;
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
              const rect = elStage.getBoundingClientRect();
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

        btnCalibrate.style.display = calHandles.size > 0 ? 'inline-flex' : 'none';
        if (keepCalibrating && calHandles.size > 0) {
          setCalibrating(true);
        } else if (calHandles.size === 0 && calibrating) {
          setCalibrating(false);
        }

        // 3. 底部小地图导航条
        elMinimap.innerHTML = '';
        const unlockedIds = getUnlockedRoomIds();
        unlockedIds.forEach((rid, idx) => {
          if (idx > 0) {
            const sep = doc.createElement('span');
            sep.className = 'lg-mm-sep';
            sep.textContent = '›';
            elMinimap.appendChild(sep);
          }
          const node = doc.createElement('button');
          node.type = 'button';
          node.className = `lg-mm-node${rid === room.id ? ' active' : ''}`;
          const actorsInRoom = actors.filter((a) => a.roomId === rid);
          const dotsHtml = actorsInRoom
            .map((a) => `<span class="lg-mm-dot${triggered.has(a.actorKey) ? ' done' : ''}" style="background:${CHARACTERS[a.charId].color};color:${CHARACTERS[a.charId].color}" title="${CHARACTERS[a.charId].name}·${a.spotLabel}${triggered.has(a.actorKey) ? '（已互动）' : '（待触发）'}"></span>`)
            .join('');
          node.innerHTML = `<span>${ROOM_DEFS[rid].name}</span>${dotsHtml ? `<span class="lg-mm-dots">${dotsHtml}</span>` : ''}`;
          node.addEventListener('click', () => {
            if (rid !== currentRoomId) renderRoom(rid, true, calibrating);
          });
          elMinimap.appendChild(node);
        });
      };

      if (withTransition) {
        elFade.classList.add('on');
        setTimeout(() => {
          applyRender();
          requestAnimationFrame(() => elFade.classList.remove('on'));
        }, 170);
      } else {
        applyRender();
      }
    }

    // =========================================================================
    // Galgame 演出控制逻辑（透明半身原位换表情 + 推拉镜头 + 动作 + 深夜 CG）
    // =========================================================================
    function applyCamera(camMode) {
      elBg.classList.remove('cam-close', 'cam-intimate');
      elSprites.classList.remove('cam-close', 'cam-intimate');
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

    function applyEventCg(cgKey) {
      if (!cgKey || cgKey === 'clear' || cgKey === 'none') {
        gal.cgActive = false;
        gal.cgKey = '';
        elCgLayer.classList.remove('open');
        elCgBadge.classList.remove('open');
        elSprites.classList.remove('cg-hidden');
        return;
      }
      const cg = EVENT_CGS[cgKey];
      if (!cg || !cg.src) return;
      gal.cgActive = true;
      gal.cgKey = cgKey;
      elCgImg.src = cg.src;
      elCgBadge.textContent = `✦ EVENT CG · ${cg.title}（按 H 或点隐藏UI纯享画面）`;
      elSprites.classList.add('cg-hidden');
      elCgLayer.classList.add('open');
      elCgBadge.classList.add('open');
    }

    function triggerBlushPulse() {
      elBlush.classList.add('on');
      clearTimeout(blushTimer);
      blushTimer = setTimeout(() => elBlush.classList.remove('on'), 1800);
    }

    function applyStepEffects(effects = {}) {
      if (effects.cam) applyCamera(effects.cam);
      if (effects.light) applyMoodLight(effects.light);
      if (effects.cg) applyEventCg(effects.cg);
      if (effects.fx === 'blush') triggerBlushPulse();
    }

    function renderSpriteSlot(slotEl, charId, mood, isSpeaking, fxName = '') {
      if (!charId) {
        slotEl.className = 'lg-sprite-slot';
        slotEl.dataset.src = '';
        slotEl.innerHTML = '';
        return;
      }
      const ch = CHARACTERS[charId];
      const baseCtx = {
        charId: gal.charId,
        roomId: gal.roomId,
        encounterId: gal.encounterId,
        costume: gal.costume,
        roommateCostumes: gal.roommateCostumes,
        roommateEncounters: gal.roommateEncounters,
      };
      const ctx = resolveSpeakerCtx(charId, baseCtx);
      const src = getPortraitUrl(charId, mood, ctx);
      const styleClass = `style-${getEffectivePortraitStyle(charId, ctx)}`;
      const leanClass = fxName === 'lean' ? ' fx-lean' : '';
      slotEl.className = `lg-sprite-slot ${styleClass} visible${isSpeaking ? '' : ' dim'}${leanClass}`;
      slotEl.style.setProperty('--slot-color', ch.color);
      slotEl.style.setProperty('--slot-glow', ch.glow);

      // 复用已有 <img> 直接换 src，配合预加载实现零闪屏原位换脸
      let img = slotEl.querySelector('img');
      if (!img) {
        img = doc.createElement('img');
        img.alt = ch.name;
        img.draggable = false;
        slotEl.innerHTML = '';
        slotEl.appendChild(img);
      }
      if (slotEl.dataset.src !== src) {
        slotEl.dataset.src = src;
        img.src = src;
      }

      if (isSpeaking && fxName && ['hop', 'shake', 'blush', 'sway'].includes(fxName)) {
        const cls = `fx-${fxName}`;
        slotEl.classList.remove('fx-hop', 'fx-shake', 'fx-blush', 'fx-sway');
        void slotEl.offsetWidth;
        slotEl.classList.add(cls);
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
      renderSpriteSlot(elSlotCenter, null);
      renderSpriteSlot(elSlotRight, null);
      gal.cgActive = false;
      gal.cgKey = '';
      applyCamera('normal');
      applyMoodLight('evening');
      applyEventCg('clear');
      elBlush.classList.remove('on');
      elChoices.innerHTML = '';
      elChoices.classList.remove('open');
      elLoading.classList.remove('on');
      elSpeaker.textContent = '';
      if (elMood) elMood.textContent = '';
      if (elSourceTag) elSourceTag.textContent = '';
      elText.textContent = '';
      elText.className = 'lg-text';
      elNextInd.textContent = '▼ 点击继续';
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

    function showChoices(options) {
      elChoices.innerHTML = '';
      options.forEach((opt, choiceIndex) => {
        const isNsfw = /^(?:\[H\]|♥|❤|💗)/i.test(opt) || /[♥❤💗]/.test(opt);
        const displayLabel = opt.replace(/^(?:\[H\]|♥|❤|💗)\s*/i, '').trim() || opt;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `lg-choice-btn${isNsfw ? ' is-nsfw' : ''}`;
        if (isNsfw) {
          btn.innerHTML = `<span class="lg-choice-heart" aria-hidden="true">💗</span><span>${displayLabel}</span>`;
        } else {
          btn.textContent = displayLabel;
        }
        btn.addEventListener('click', () => handleChoiceSelect(opt, choiceIndex));
        elChoices.appendChild(btn);
      });
      elChoices.classList.add('open');
      elNextInd.textContent = '请选择回复';
      elNextInd.style.visibility = 'visible';
    }

    function updateDeferButtonUI() {
      if (!btnDeferRest) return;
      const lock = gal.deferredKey ? ensureChatTheaterState().deferredRest?.[gal.deferredKey] : null;
      const locked = Boolean(lock);
      btnDeferRest.classList.toggle('pin-on', locked);
      btnDeferRest.textContent = locked ? '已留待休息' : '留待休息';
      btnDeferRest.title = locked ? '已锁定本段小剧场与站位，点击解除锁定' : '锁定当前小剧场与站位，不被后续新回复覆盖';
    }

    function updateSourceTagUI() {
      if (!elSourceTag) return;
      if (gal.source === 'deferred') {
        elSourceTag.className = 'lg-source-tag is-deferred';
        elSourceTag.textContent = `📌 留待休息 · ${gal.costume}`;
      } else if (gal.source === 'tail_cache') {
        elSourceTag.className = 'lg-source-tag';
        elSourceTag.textContent = `✦ 主回复缓存 · ${gal.costume}`;
      } else {
        elSourceTag.className = 'lg-source-tag is-preset';
        elSourceTag.textContent = `☕ 预设剧本 · ${gal.costume}`;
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

      if (step.type === 'choice') {
        if (!gal.activeSlots.center && !gal.activeSlots.left && !gal.activeSlots.right && gal.charId && !gal.cgActive) {
          const chMain = CHARACTERS[gal.charId];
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
        if (elMood) elMood.textContent = gal.cgActive ? (EVENT_CGS[gal.cgKey]?.title || '事件CG') : (ROOM_DEFS[gal.roomId]?.name || '云端茶话会');
        elNameplate.style.setProperty('--speaker-color', 'rgba(180,195,235,0.45)');
        if (!gal.cgActive) updateStageSprites('', '');
        gal.history.push({ who: '旁白', text: step.text });
        elNextInd.textContent = isLastLine ? '✦ 演出结束 · 点击返回房间' : '▼ 点击继续';
        typeText(step.text, true);
        return;
      }
      const ch = CHARACTERS[step.charId] || CHARACTERS[gal.charId];
      elSpeaker.textContent = ch.name;
      if (elMood) elMood.textContent = step.mood || '平静';
      elNameplate.style.setProperty('--speaker-color', ch.color);
      if (!gal.cgActive) updateStageSprites(ch.id, step.mood || '平静', fx.fx || '');
      gal.history.push({ who: `${ch.name} [${step.mood || '平静'}]`, text: step.text });
      elNextInd.textContent = isLastLine ? '✦ 演出结束 · 点击返回房间' : '▼ 点击继续';
      typeText(step.text, false);
    }

    function finishDeferredOnComplete() {
      if (!gal.deferredKey) return;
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

    function resolveCachedOrPresetBranch(choiceText, choiceIndex) {
      const branches = gal.branches || {};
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

    function handleChoiceSelect(choiceText, choiceIndex = 0) {
      elChoices.classList.remove('open');
      gal.history.push({ who: '你（选择）', text: choiceText });
      const nextSteps = resolveCachedOrPresetBranch(choiceText, choiceIndex);
      const sceneCtx = {
        charId: gal.charId,
        roomId: gal.roomId,
        encounterId: gal.encounterId,
        costume: gal.costume,
        roommateCostumes: gal.roommateCostumes,
        roommateEncounters: gal.roommateEncounters,
      };
      preloadImages(collectSceneAssetUrls(nextSteps, sceneCtx));
      gal.steps = gal.steps.slice(0, gal.index + 1).concat(nextSteps);
      gal.index += 1;
      renderStep(gal.steps[gal.index]);
    }

    function startGalgame(charId, roomId, actorKey = '', encounterId = '', costumeOverride = '') {
      const ch = CHARACTERS[charId];
      if (!ch) return;
      resetGalgameStage();
      const roundInfo = getRoundInfo();
      const { placements, triggered } = roundInfo;
      const activeActorsHere = getActiveActors(placements).filter((a) => a.roomId === roomId);
      const roommates = [...new Set(activeActorsHere.map((a) => a.charId))];
      const roommateCostumes = {};
      const roommateEncounters = {};
      for (const a of activeActorsHere) {
        roommateCostumes[a.charId] = a.costume || resolveSceneCostume(a.charId, { roomId: a.roomId, encounterId: a.encounterId });
        roommateEncounters[a.charId] = a.encounterId || '';
      }

      const st = ensureChatTheaterState();
      const lockKey = getLockKey(charId, actorKey);
      const deferred = getDeferredLock(charId, actorKey);
      const expectedCostume = resolveSceneCostume(charId, { roomId, encounterId, costume: costumeOverride });
      const cachedScene = !deferred ? st.scenes?.[charId] : null;
      const canUseCachedScene = isCachedSceneCompatible(cachedScene, {
        chatKey: st.chatKey,
        floorKey: st.lastFloorKey,
        charId,
        roomId,
        encounterId,
        costume: expectedCostume,
      });

      let resolvedSteps = [];
      let resolvedBranches = {};
      let resolvedCostume = expectedCostume;
      let resolvedSource = 'preset';
      let resumeIdx = 0;

      if (deferred && Array.isArray(deferred.steps) && deferred.steps.length && deferred.charId === charId) {
        resolvedCostume = resolveSceneCostume(charId, {
          roomId: deferred.roomId || roomId,
          encounterId: deferred.encounterId || encounterId,
          costume: deferred.costume || costumeOverride,
        });
        resolvedSteps = deferred.steps.map((s) => (
          s?.effects?.cg && !EVENT_CGS[s.effects.cg]?.src
            ? { ...s, effects: { ...s.effects, cg: '' } }
            : s
        ));
        resolvedBranches = deferred.branches || {};
        resolvedSource = 'deferred';
        resumeIdx = Number.isFinite(deferred.resumeIndex) ? Math.max(0, Math.min(deferred.resumeIndex, resolvedSteps.length - 1)) : 0;
      } else if (canUseCachedScene) {
        resolvedCostume = resolveSceneCostume(charId, {
          roomId,
          encounterId,
          costume: cachedScene.costume || expectedCostume,
        });
        resolvedSteps = cachedScene.steps.map((s) => (
          s?.effects?.cg && !EVENT_CGS[s.effects.cg]?.src
            ? { ...s, effects: { ...s.effects, cg: '' } }
            : s
        ));
        resolvedBranches = cachedScene.branches || {};
        resolvedSource = 'tail_cache';
      } else {
        // 尾块缺失或与当前刷点/衣装/楼层不匹配时直接播放当前点位本地预设，不补发任何 API 请求
        resolvedSteps = parseScriptText(
          buildDemoScript({ charId, roomId, roommates, encounterId, costume: resolvedCostume }),
          charId,
        );
        resolvedBranches = {};
        resolvedSource = 'preset';
      }

      gal.open = true;
      gal.loading = false;
      gal.charId = charId;
      gal.actorKey = actorKey || charId;
      gal.encounterId = encounterId || '';
      gal.costume = resolvedCostume;
      gal.roomId = roomId;
      gal.roommateCostumes = roommateCostumes;
      gal.roommateEncounters = roommateEncounters;
      gal.source = resolvedSource;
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
        source: resolvedSource,
        stepCount: resolvedSteps.length,
        firstStepType: firstStep?.type || '',
        firstSpeaker: firstStep?.type === 'line' ? firstStep.charId : (firstStep?.type === 'narration' ? 'narration' : ''),
      };

      // 只预载这段戏实际会用到的半身差分与 CG
      const sceneCtx = {
        charId,
        roomId,
        encounterId: gal.encounterId,
        costume: gal.costume,
        roommateCostumes,
        roommateEncounters,
      };
      preloadImages(collectSceneAssetUrls(resolvedSteps, sceneCtx, resolvedBranches));

      elBg.classList.add('gal-dim');
      elHotspots.style.display = 'none';
      elMinimap.style.display = 'none';
      $('lg-topbar').style.display = 'none';
      elGal.classList.remove('ui-hidden');
      elGal.classList.add('open');

      updateSourceTagUI();
      updateDeferButtonUI();

      if (!deferred) {
        triggered.add(gal.actorKey);
      }
      renderStep(gal.steps[gal.index]);
    }

    function closeGalgame() {
      gal.open = false;
      gal.loading = false;
      resetGalgameStage();
      elGal.classList.remove('open', 'ui-hidden');
      elBg.classList.remove('gal-dim');
      elHotspots.style.display = '';
      elMinimap.style.display = '';
      $('lg-topbar').style.display = '';
      renderRoom(currentRoomId, false);
    }

    // 绑定演出交互事件
    elTextbox.addEventListener('click', () => {
      setGalMenuOpen(false);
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
      if (!calHandles.get(selectedCalKey)?.actor || selectedCalKey === 'gemini_bed') return;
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
        config.bedPose = { x: 55, y: 88, scale: 1.0 };
        saveConfig(config);
        updateCalDisplay();
        showToast('已重置哈基米软垫坐姿为默认位置');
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
          return [ `${room.id}:${exit.to}`, { x: pose?.x ?? exit.x, y: pose?.y ?? exit.y, ...(pose ? {} : { basis: 'viewport' }) } ];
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
      btnAuto.textContent = gal.autoPlay ? '自动推进 · 开' : '自动推进';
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
      updateSourceTagUI();
      updateDeferButtonUI();
      renderStep(gal.steps[0]);
      showToast('已从头重看本段小剧场（未消耗请求）');
    });

    if (btnDeferRest) {
      btnDeferRest.addEventListener('click', () => {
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
        st.deferredRest[lockKey] = {
          lockKey,
          charId: gal.charId,
          actorKey: gal.actorKey,
          encounterId: gal.encounterId,
          roomId: gal.roomId,
          costume: gal.costume,
          x: actorNow?.x ?? pose?.x ?? 50,
          y: actorNow?.y ?? pose?.y ?? 80,
          scale: actorNow?.scale ?? pose?.scale ?? 1,
          spotLabel: actorNow?.spotLabel || ROOM_DEFS[gal.roomId]?.name || '',
          anchor: actorNow?.anchor || null,
          bubble: actorNow?.bubble || '📌 留待休息',
          title: actorNow?.spotLabel || ROOM_DEFS[gal.roomId]?.name || '',
          steps: gal.steps,
          branches: gal.branches || {},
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
      const ch = CHARACTERS[gal.charId];
      const room = ROOM_DEFS[gal.roomId];
      const tail = gal.history.slice(-2).map((h) => `${h.who}:${h.text}`).join(' / ').slice(0, 140);
      const summary = `在${room?.name || '云端茶话会'}与${ch?.name || 'AI娘'}闲聊互动：${tail}`;
      if (saveLoungeMemoryToChat(summary)) {
        showToast('已写入聊天变量 aigirls_lounge_last_event');
      } else {
        showToast('预览模式下未连接酒馆聊天变量（在酒馆内可写入记忆）');
      }
    });

    // LOG 弹窗
    const modalLog = $('modal-log');
    $('btn-log').addEventListener('click', () => {
      setGalMenuOpen(false);
      const list = $('log-list');
      list.innerHTML = gal.history.length
        ? gal.history.map((h) => `<div class="lg-log-item"><div class="lg-log-who">${h.who}</div><div class="lg-log-text">${h.text}</div></div>`).join('')
        : '<div class="lg-log-item">暂无对话记录</div>';
      modalLog.classList.add('open');
    });
    $('btn-close-log').addEventListener('click', () => modalLog.classList.remove('open'));
    modalLog.addEventListener('click', (e) => { if (e.target === modalLog) modalLog.classList.remove('open'); });

    // 设置弹窗
    const modalSettings = $('modal-settings');
    function updateManifestStatusUI() {
      const el = $('cfg-manifest-info');
      if (!el) return;
      const srcTag = { remote: '远端', cache: '缓存', builtin: '内置', disabled: '未开启' };
      const sfwTxt = `主库 ${runtimeManifestState.sfwCount} 项(${srcTag[runtimeManifestState.sfwSource] || '内置'})`;
      const dlcTxt = isDlcAllowed()
        ? `DLC ${runtimeManifestState.dlcCount} 项(${srcTag[runtimeManifestState.dlcSource] || '内置'})`
        : 'DLC 未开启';
      el.textContent = `清单：${sfwTxt}｜${dlcTxt}`;
    }

    function fillSettingsForm() {
      $('cfg-assetMode').value = config.assetMode || (IS_PREVIEW ? 'local' : 'remote');
      $('cfg-cdnPreset').value = '';
      $('cfg-sfwBaseUrl').value = config.sfwBaseUrl || DEFAULT_SFW_BASE;
      $('cfg-enableDlc').checked = Boolean(config.enableDlc);
      $('cfg-dlcBaseUrl').value = config.dlcBaseUrl || DEFAULT_DLC_BASE;
      $('cfg-enableTailPrompt').checked = config.enableTailPrompt !== false;
      $('cfg-guardTension').checked = config.guardTension !== false;
      $('cfg-portraitStyle').value = config.portraitStyle;
      $('cfg-chibiStyle').value = config.chibiStyle;
      $('cfg-rosterMode').value = config.rosterMode || (IS_PREVIEW ? 'ds_five_showcase' : 'all_four');
      updateManifestStatusUI();
      for (const rid of CORE_ROOM_ORDER) {
        const el = $(`cfg-bg-${rid}`);
        if (el) el.value = config.roomBgs?.[rid] || '';
      }
      for (const cid of CHAR_IDS) {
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

    $('btn-refresh-manifest')?.addEventListener('click', async () => {
      config.assetMode = IS_DEV && $('cfg-assetMode').value === 'local' ? 'local' : 'remote';
      config.sfwBaseUrl = $('cfg-sfwBaseUrl').value.trim() || DEFAULT_SFW_BASE;
      config.enableDlc = Boolean($('cfg-enableDlc').checked);
      config.dlcBaseUrl = $('cfg-dlcBaseUrl').value.trim() || DEFAULT_DLC_BASE;
      saveConfig(config);
      showToast('正在从清单刷新索引…');
      await refreshRuntimeManifests(true);
      updateManifestStatusUI();
      onStateChanged?.();
      renderRoom(currentRoomId, false);
      showToast(`清单已更新：主库 ${runtimeManifestState.sfwCount} 项${isDlcAllowed() ? `｜DLC ${runtimeManifestState.dlcCount} 项` : '｜DLC 关闭'}`);
    });

    $('btn-settings').addEventListener('click', () => {
      fillSettingsForm();
      modalSettings.classList.add('open');
    });
    $('btn-close-settings').addEventListener('click', () => modalSettings.classList.remove('open'));
    modalSettings.addEventListener('click', (e) => { if (e.target === modalSettings) modalSettings.classList.remove('open'); });

    $('btn-save-settings').addEventListener('click', async () => {
      const prevMode = config.rosterMode;
      const prevDlc = Boolean(config.enableDlc);
      const prevTailPrompt = config.enableTailPrompt !== false;
      config.assetMode = IS_DEV && $('cfg-assetMode').value === 'local' ? 'local' : 'remote';
      config.sfwBaseUrl = $('cfg-sfwBaseUrl').value.trim() || DEFAULT_SFW_BASE;
      config.enableDlc = Boolean($('cfg-enableDlc').checked);
      config.dlcBaseUrl = $('cfg-dlcBaseUrl').value.trim() || DEFAULT_DLC_BASE;
      config.enableTailPrompt = Boolean($('cfg-enableTailPrompt').checked);
      config.guardTension = Boolean($('cfg-guardTension').checked);
      config.portraitStyle = $('cfg-portraitStyle').value;
      config.chibiStyle = $('cfg-chibiStyle').value;
      config.rosterMode = IS_DEV ? $('cfg-rosterMode').value : 'all_four';
      for (const rid of CORE_ROOM_ORDER) {
        const el = $(`cfg-bg-${rid}`);
        if (el) config.roomBgs[rid] = el.value.trim();
      }
      for (const cid of CHAR_IDS) {
        const el = $(`cfg-chibi-${cid}`);
        if (el) config.chibiUrls[cid] = el.value.trim();
      }
      saveConfig(config);
      rebuildAssetIndex();
      if (prevMode !== config.rosterMode || prevDlc !== config.enableDlc) {
        onManualReroll();
      }
      if (config.assetMode === 'remote') {
        refreshRuntimeManifests(false).then(() => {
          updateManifestStatusUI();
          onStateChanged?.();
          if (!gal.open) renderRoom(currentRoomId, false);
        });
      } else {
        updateManifestStatusUI();
      }
      if (prevTailPrompt !== config.enableTailPrompt) {
        onStateChanged?.();
      } else {
        onStateChanged?.();
      }
      modalSettings.classList.remove('open');
      renderRoom(currentRoomId, false);
      showToast('设置已保存并立即生效');
    });

    $('btn-reset-settings').addEventListener('click', () => {
      HOST_WIN.localStorage.removeItem(STORAGE_KEY);
      config = loadConfig();
      rebuildAssetIndex();
      onManualReroll();
      fillSettingsForm();
      onStateChanged?.();
      renderRoom(currentRoomId, false);
      showToast('已恢复默认配置（DLC 已设为默认关闭）');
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
              : '已模拟新一轮生成：4位AI娘重新分配到公寓各处！',
      );
    });

    if (onClose && $('btn-close')) {
      $('btn-close').addEventListener('click', onClose);
    }

    const repaintOnViewportChange = () => paintRoomBackground(ROOM_DEFS[currentRoomId]);
    if (compactView.addEventListener) compactView.addEventListener('change', repaintOnViewportChange);
    else compactView.addListener?.(repaintOnViewportChange);

    // 首次默认打开客厅
    renderRoom('living_room', false);

    return {
      refresh: () => {
        if (!gal.open) renderRoom(currentRoomId, false);
      },
      goToRoom: (rid) => {
        if (ROOM_DEFS[rid] && isRoomUnlocked(rid)) renderRoom(rid, true);
      },
      getDiagnostics: () => {
        const vv = view.visualViewport;
        const tbRect = elTextbox?.getBoundingClientRect?.();
        return {
          innerWidth: view.innerWidth,
          innerHeight: view.innerHeight,
          devicePixelRatio: view.devicePixelRatio || 1,
          orientation: view.innerWidth >= view.innerHeight ? 'landscape' : 'portrait',
          visualViewport: vv ? { width: Math.round(vv.width), height: Math.round(vv.height), offsetTop: Math.round(vv.offsetTop), offsetLeft: Math.round(vv.offsetLeft) } : null,
          galOpen: gal.open,
          textboxHeight: tbRect ? Math.round(tbRect.height) : 0,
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
  };

  function getRoundInfo() {
    return currentRound;
  }

  function applyScenesToPlacements(placements, scenes) {
    if (!Array.isArray(scenes) || !scenes.length) return;
    const unlocked = new Set(getUnlockedRoomIds());
    for (const sc of scenes) {
      if (!sc?.charId || getDeferredLock(sc.charId, sc.charId)) continue;
      if (sc.encounterId) {
        const enc = ENCOUNTER_MAP[sc.encounterId];
        if (!enc || enc.charId !== sc.charId || !enc.src) continue;
        const pose = getEncounterPose(sc.encounterId);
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

  function rerollRound(seedText, opts = {}) {
    roundCounter += 1;
    const seed = seedText || `manual-${roundCounter}-${Date.now()}`;
    const placements = rollPlacements(seed, {
      pinGeminiInBedroom: Boolean(opts.pinGeminiInBedroom),
      preserveDeferred: opts.preserveDeferred !== false,
    });
    if (Array.isArray(opts.scenes)) applyScenesToPlacements(placements, opts.scenes);
    currentRound = {
      seed,
      tense: Boolean(opts.tense),
      tensionReason: String(opts.tensionReason || ''),
      placements,
      triggered: new Set(),
    };
  }

  function syncTailPromptInjection(placements = null) {
    if (IS_PREVIEW) return;
    const injectPrompts = getHelper('injectPrompts');
    const uninjectPrompts = getHelper('uninjectPrompts');
    const ctx = getSTContext();
    const content = buildTailPromptContent(placements || currentRound.placements);

    if (config?.enableTailPrompt && content) {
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
    refreshRuntimeManifests(false).then(() => ui?.refresh?.());
    HOST_WIN[INSTANCE_KEY] = { ui, rerollRound, refreshRuntimeManifests, getDiagnostics: () => ui?.getDiagnostics?.() || null, destroy: () => {} };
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
        if (/^@scene\s+who=/.test(t)) {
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
  fab.style.cssText = [
    'position:fixed', 'right:18px', 'bottom:86px', 'z-index:9980',
    'display:inline-flex', 'align-items:center', 'gap:8px',
    'padding:10px 15px', 'border-radius:999px',
    'border:1.5px solid rgba(196,181,253,0.55)',
    'background:linear-gradient(135deg, rgba(24,28,48,0.92), rgba(55,41,98,0.92))',
    'color:#f5f3ff', 'font:700 13px/1.2 "PingFang SC","Microsoft YaHei",sans-serif',
    'box-shadow:0 10px 26px rgba(0,0,0,0.42)', 'cursor:pointer',
    'backdrop-filter:blur(10px)', 'transition:transform 0.18s ease',
  ].join(';');
  hostDoc.body.appendChild(fab);

  let frame = null;
  let uiApi = null;
  let visible = false;

  function updateFabBadge() {
    const actors = getActiveActors(currentRound.placements);
    const remain = actors.filter((a) => !currentRound.triggered.has(a.actorKey)).length;
    const isTenseGuard = currentRound.tense && config.guardTension;
    const deferredCount = Object.keys(ensureChatTheaterState().deferredRest || {}).length;
    if (isTenseGuard) {
      fab.style.setProperty('border-color', 'rgba(248,113,113,0.55)');
      fab.innerHTML = `<span>⚔️ 茶话会 · 紧张待机</span>${deferredCount > 0 ? `<span style="padding:2px 7px;border-radius:999px;background:#f59e0b;color:#1b1304;font-size:11px;font-weight:800;">📌${deferredCount}</span>` : ''}`;
      return;
    }
    fab.style.setProperty('border-color', 'rgba(196,181,253,0.55)');
    const pinBadge = deferredCount > 0 ? `<span style="padding:2px 7px;border-radius:999px;background:#38bdf8;color:#082f49;font-size:11px;font-weight:800;">📌${deferredCount}</span>` : '';
    const remainBadge = remain > 0 ? `<span style="padding:2px 7px;border-radius:999px;background:#f59e0b;color:#1b1304;font-size:11px;font-weight:800;">${remain}</span>` : '';
    fab.innerHTML = `<span>🏠 云端茶话会</span>${pinBadge}${remainBadge}`;
  }

  function fitFrame() {
    if (!frame || !visible) return;
    const vv = HOST_WIN.visualViewport;
    const w = Math.round(vv?.width || HOST_WIN.innerWidth || window.innerWidth);
    const h = Math.round(vv?.height || HOST_WIN.innerHeight || window.innerHeight);
    const top = Math.round(vv?.offsetTop || 0);
    const left = Math.round(vv?.offsetLeft || 0);
    frame.style.setProperty('top', `${top}px`, 'important');
    frame.style.setProperty('left', `${left}px`, 'important');
    frame.style.setProperty('width', `${w}px`, 'important');
    frame.style.setProperty('height', `${h}px`, 'important');
  }

  function closeLounge() {
    if (!frame || !visible) return;
    visible = false;
    frame.style.setProperty('visibility', 'hidden', 'important');
    frame.style.setProperty('pointer-events', 'none', 'important');
    frame.setAttribute('aria-hidden', 'true');
    updateFabBadge();
  }

  function openLounge() {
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
      });
    }
    visible = true;
    fitFrame();
    frame.style.setProperty('visibility', 'visible', 'important');
    frame.style.setProperty('pointer-events', 'auto', 'important');
    frame.removeAttribute('aria-hidden');
    uiApi?.refresh();
  }

  fab.addEventListener('click', openLounge);
  HOST_WIN.addEventListener('resize', fitFrame);
  HOST_WIN.visualViewport?.addEventListener?.('resize', fitFrame);

  function readLatestSwipeId(msgId) {
    const ctx = getSTContext();
    if (Array.isArray(ctx?.chat) && msgId >= 0 && ctx.chat[msgId]) {
      return ctx.chat[msgId].swipe_id ?? 0;
    }
    return 0;
  }

  let isGenerating = false;

  function isHostStreaming() {
    if (isGenerating) return true;
    const ctx = getSTContext();
    const sp = ctx?.streamingProcessor;
    return Boolean(sp && !sp.isFinished && !sp.isStopped);
  }

  function checkLatestGeneration() {
    hideTailBlocksInChatDom();
    if (isHostStreaming()) return;
    const st = ensureChatTheaterState();
    const msgs = readRecentMessages(3);
    const latestAi = [...msgs].reverse().find((m) => m.role === 'assistant');
    const tensionInfo = config.guardTension ? detectTensionState(msgs) : { tense: false, reason: '' };

    if (!latestAi) {
      if (st.lastFloorKey || Object.keys(st.scenes || {}).length > 0) {
        st.scenes = {};
        st.lastFloorKey = '';
        st.tense = Boolean(tensionInfo.tense);
        st.tensionReason = tensionInfo.reason || '';
        saveTheaterState();
        rerollRound(`empty-${st.chatKey}`, {
          preserveDeferred: true,
          tense: st.tense,
          tensionReason: st.tensionReason,
        });
      } else {
        currentRound.tense = Boolean(tensionInfo.tense);
        currentRound.tensionReason = tensionInfo.reason || '';
      }
      syncTailPromptInjection();
      updateFabBadge();
      uiApi?.refresh();
      return;
    }

    const swipeId = readLatestSwipeId(latestAi.id);
    const floorKey = `floor-${latestAi.id}-${swipeId}-${hashSeed(latestAi.text)}`;
    const parsed = parseTailTheaterBlock(latestAi.text);
    const isTense = Boolean(tensionInfo.tense || (config.guardTension && parsed.tension));
    const tensionReason = tensionInfo.reason || (parsed.tension ? '主回复标记为紧张场景' : '');

    if (floorKey !== st.lastFloorKey) {
      // 新回复到达或切换 swipe：更新非锁定角色的尾块缓存，绝不覆盖「留待休息」段落
      const nextScenes = {};
      for (const sc of parsed.scenes) {
        nextScenes[sc.charId] = { ...sc, chatKey: st.chatKey, floorKey };
      }
      st.scenes = nextScenes;
      st.lastFloorKey = floorKey;
      st.tense = isTense;
      st.tensionReason = tensionReason;
      saveTheaterState();

      rerollRound(floorKey, {
        preserveDeferred: true,
        scenes: Object.values(nextScenes),
        tense: isTense,
        tensionReason,
      });
    } else {
      currentRound.tense = isTense;
      currentRound.tensionReason = tensionReason;
      if (parsed.scenes.length) {
        let changed = false;
        for (const sc of parsed.scenes) {
          if (!st.scenes?.[sc.charId]) {
            st.scenes[sc.charId] = { ...sc, chatKey: st.chatKey, floorKey };
            changed = true;
          }
        }
        if (changed) saveTheaterState();
      }
      if (currentRound.seed !== floorKey) {
        rerollRound(floorKey, {
          preserveDeferred: true,
          scenes: Object.values(st.scenes || {}),
          tense: isTense,
          tensionReason,
        });
      }
    }

    syncTailPromptInjection();
    updateFabBadge();
    uiApi?.refresh();
  }

  let observeTimer = null;
  const chatEl = hostDoc.querySelector('#chat');
  let observer = null;
  if (chatEl && typeof HOST_WIN.MutationObserver === 'function') {
    observer = new HOST_WIN.MutationObserver(() => {
      hideTailBlocksInChatDom();
      if (isHostStreaming()) return;
      clearTimeout(observeTimer);
      observeTimer = setTimeout(checkLatestGeneration, 700);
    });
    observer.observe(chatEl, { childList: true, subtree: true });
  }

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
    reg(tavernEvents.GENERATION_STARTED, () => { isGenerating = true; });
    reg(tavernEvents.GENERATION_AFTER_COMMANDS, () => syncTailPromptInjection());
    reg(tavernEvents.GENERATION_ENDED, () => { isGenerating = false; checkLatestGeneration(); });
    reg(tavernEvents.GENERATION_STOPPED, () => { isGenerating = false; checkLatestGeneration(); });
    reg(tavernEvents.MESSAGE_RECEIVED, () => { isGenerating = false; checkLatestGeneration(); });
    reg(tavernEvents.MESSAGE_UPDATED, () => checkLatestGeneration());
    reg(tavernEvents.MESSAGE_SWIPED, () => checkLatestGeneration());
    reg(tavernEvents.MESSAGE_DELETED, () => checkLatestGeneration());
    reg(tavernEvents.MORE_MESSAGES_LOADED, () => hideTailBlocksInChatDom());
    reg(tavernEvents.CHAT_CHANGED, () => {
      isGenerating = false;
      ensureChatTheaterState();
      rerollRound(`chat-${getCurrentChatKey()}`, { preserveDeferred: true });
      checkLatestGeneration();
    });
  }

  checkLatestGeneration();
  updateFabBadge();
  refreshRuntimeManifests(false).then(() => {
    syncTailPromptInjection();
    updateFabBadge();
    uiApi?.refresh();
  });

  HOST_WIN[INSTANCE_KEY] = {
    open: openLounge,
    close: closeLounge,
    reroll: () => { rerollRound(); updateFabBadge(); syncTailPromptInjection(); uiApi?.refresh(); },
    refreshRuntimeManifests,
    getState: () => ({ config, theaterState: ensureChatTheaterState(), currentRound, runtimeManifestState }),
    getDiagnostics: () => ({
      hostInnerWidth: HOST_WIN.innerWidth,
      hostInnerHeight: HOST_WIN.innerHeight,
      hostVisualViewport: HOST_WIN.visualViewport
        ? { width: Math.round(HOST_WIN.visualViewport.width), height: Math.round(HOST_WIN.visualViewport.height) }
        : null,
      iframe: uiApi?.getDiagnostics?.() || null,
    }),
    destroy: () => {
      observer?.disconnect();
      clearTimeout(observeTimer);
      for (const s of eventStops) { try { s.stop(); } catch {} }
      const uninjectPrompts = getHelper('uninjectPrompts');
      try { uninjectPrompts?.([TAIL_PROMPT_ID]); } catch {}
      try { getSTContext()?.setExtensionPrompt?.(TAIL_PROMPT_ID, '', 1, 0, false, 0); } catch {}
      HOST_WIN.removeEventListener('resize', fitFrame);
      HOST_WIN.visualViewport?.removeEventListener?.('resize', fitFrame);
      fab.remove();
      frame?.remove();
      hostStyle.remove();
    },
  };
  console.log('[云端茶话会] 公寓 Galgame 脚本已启动（运行时清单 + 92张半身 + 主回复尾块缓存版）');
})();
