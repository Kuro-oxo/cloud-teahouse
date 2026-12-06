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

  const HOST_WIN = (() => {
    try {
      return window.parent && window.parent !== window ? window.parent : window;
    } catch {
      return window;
    }
  })();

  const IS_PREVIEW = Boolean(window.__AIGIRLS_LOUNGE_PREVIEW__);
  const INSTANCE_KEY = '__AIGIRLS_LOUNGE_GALGAME_V1__';
  if (HOST_WIN[INSTANCE_KEY]) {
    try { HOST_WIN[INSTANCE_KEY].destroy?.(); } catch {}
  }

  const STORAGE_KEY = 'aigirls_lounge_galgame_cfg_v2';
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
    const encoded = relPath.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    return `${prefix}${encoded}`;
  }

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
    ds_shower: { repo: 'dlc', remote: 'sprites/encounters/ds/肥鱼淋浴.webp', local: '肥鱼淋浴.png', fallback: 'https://iili.io/onMCMAb.png' },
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

  function resolveAsset(key, fallbackOverride) {
    if (INLINED_ASSETS[key]) return INLINED_ASSETS[key];
    const entry = ASSET_ENTRIES[key];
    const fb = fallbackOverride !== undefined ? fallbackOverride : (entry?.fallback || '');
    if (!entry) return fb;
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    if (mode === 'local') {
      return entry.local ? joinAssetUrl('../新建文件夹/', entry.local) : fb;
    }
    if (entry.repo === 'dlc') {
      if (config && config.enableDlc === false) return '';
      const dlcBase = config?.dlcBaseUrl || DEFAULT_DLC_BASE;
      return dlcBase ? joinAssetUrl(dlcBase, entry.remote) : '';
    }
    const sfwBase = config?.sfwBaseUrl || DEFAULT_SFW_BASE;
    return sfwBase ? joinAssetUrl(sfwBase, entry.remote) : fb;
  }

  function resolveRoomDefaultBg(roomId, filename) {
    if (INLINED_ROOM_BGS[roomId]) return INLINED_ROOM_BGS[roomId];
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    if (mode === 'local') return joinAssetUrl('../新建文件夹/', filename);
    const sfwBase = config?.sfwBaseUrl || DEFAULT_SFW_BASE;
    return sfwBase ? joinAssetUrl(sfwBase, `rooms/${filename}`) : '';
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
    if (ASSET_ENTRIES[key]) return resolveAsset(key, fallback);
    if (INLINED_ASSETS[key]) return INLINED_ASSETS[key];
    const mode = config?.assetMode || (IS_PREVIEW ? 'local' : 'remote');
    if (mode === 'local' && filename) return joinAssetUrl('../新建文件夹/', filename);
    return fallback;
  }

  // =========================================================================
  // 1. 角色与立绘配置（哈基米已接入透明坐姿 + 8套半身透明立绘 + 深夜CG）
  // =========================================================================
  const MOOD_ALIASES = {
    calm: '平静', normal: '平静', 通常: '平静',
    happy: '开心', excited: '兴奋', smug: '得意', shy: '害羞',
    jealous: '吃醋', angry: '生气', disgust: '嫌弃', speechless: '无语',
    aggrieved: '委屈', sad: '难过', worried: '担忧', panic: '慌张',
    surprised: '惊讶', confused: '疑惑',
    aroused: '动情', intimate: '动情', tender: '动情', hiss: '哈气',
    平靜: '平静', 開心: '开心', 興奮: '兴奋', 生氣: '生气',
    嫌棄: '嫌弃', 無語: '无语', 難過: '难过', 擔憂: '担忧',
    慌張: '慌张', 驚訝: '惊讶', 動情: '动情', 哈氣: '哈气',
  };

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

  // 将其他常见情绪名也平滑映射到最贴切的透明半身差分，避免实跑 API 时跳回方形头像
  const GEMINI_MOOD_FALLBACK = {
    得意: '开心',
    惊讶: '兴奋',
    吃醋: '委屈',
    生气: '哈气',
    嫌弃: '哈气',
    无语: '疑惑',
    难过: '委屈',
    担忧: '委屈',
    慌张: '害羞',
    羞怯: '害羞',
    忍耐: '动情',
    事后: '动情',
  };

  // 大肥鱼浴室专属湿身裸体透明半身差分（仅在浴室演出时启用，不影响其他常服偶遇）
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

  const EVENT_CGS = {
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
  };

  function defineEncounterList(list) {
    return list.map((item) => {
      const key = item.srcKey || item.id;
      const out = { ...item };
      delete out.srcKey;
      return Object.defineProperty(out, 'src', {
        enumerable: true,
        get() { return resolveAsset(key); },
      });
    });
  }

  // 大肥鱼 8 套全身偶遇小人（支持可视化拖拽、缩放与跨房间调位）
  const DEEPSEEK_ENCOUNTERS = defineEncounterList([
    {
      id: 'ds_rice',
      charId: 'deepseek',
      shortLabel: '肥鱼饭碗',
      title: '餐厨饭点 · 捧饭举勺',
      bubble: '🍚 刚出锅的热白米饭！',
      defaultPose: { roomId: 'living_room', x: 18.1, y: 86.7, scale: 0.67 },
    },
    {
      id: 'ds_sofa',
      charId: 'deepseek',
      shortLabel: '肥鱼沙发',
      title: '客厅沙发 · 记账吐槽',
      bubble: '📒 这笔Token怎么又超标了',
      defaultPose: { roomId: 'living_room', x: 82.5, y: 67.8, scale: 0.68 },
    },
    {
      id: 'ds_balcony',
      charId: 'deepseek',
      shortLabel: '肥鱼阳台',
      title: '窗边阳台 · 抱衣吹风',
      bubble: '🌬️ 趁云海风柔，透会儿气',
      defaultPose: { roomId: 'living_room', x: 65.8, y: 44.9, scale: 0.65 },
    },
    {
      id: 'ds_corridor',
      charId: 'deepseek',
      shortLabel: '肥鱼走廊',
      title: '走廊偶遇 · 端热夜宵',
      bubble: '🍜 才不是特意给你煮的！',
      defaultPose: { roomId: 'corridor_front', x: 75.4, y: 83.8, scale: 1.1 },
    },
    {
      id: 'ds_busy',
      charId: 'deepseek',
      shortLabel: '肥鱼宕机',
      title: '茶话工坊 · 服务器繁忙',
      bubble: '⏳ 服务器繁忙，请稍后再试…',
      defaultPose: { roomId: 'workshop', x: 45.6, y: 90.8, scale: 1.46 },
    },
    {
      id: 'ds_bedroom',
      charId: 'deepseek',
      shortLabel: '肥鱼睡衣',
      title: '肥鱼卧室 · 抱鲸鱼玩偶',
      bubble: '🐋 来我屋里坐会儿？',
      defaultPose: { roomId: 'deepseek_room', x: 75.1, y: 75.5, scale: 1.09 },
    },
    {
      id: 'ds_player_room',
      charId: 'deepseek',
      shortLabel: '肥鱼玩家卧室',
      title: '玩家卧室 · 整理床铺被抓包',
      bubble: '🛏️ 顺、顺手帮你整理枕头！',
      defaultPose: { roomId: 'player_room', x: 72.7, y: 69.1, scale: 1.09 },
    },
    {
      id: 'ds_shower',
      charId: 'deepseek',
      shortLabel: '肥鱼淋浴',
      title: '卫浴间 · 正在淋浴（未发现）',
      bubble: '🚿 水声哗哗…（还没注意到你）',
      defaultPose: { roomId: 'bathroom', x: 38.3, y: 67.2, scale: 0.78 },
    },
  ]);
  const DEEPSEEK_ENCOUNTER_MAP = Object.fromEntries(DEEPSEEK_ENCOUNTERS.map((e) => [e.id, e]));

  // 哈基米以背景原图定位。anchor 是立绘 PNG 内对应的脚底、膝盖或指尖。
  const GEMINI_ENCOUNTERS = defineEncounterList([
    { id: 'gm_cat_corner', shortLabel: '猫爬架 · 毛线球', bubble: '它自己滚过来的！',
      title: '客厅猫爬架前，跪坐拨弄一团紫色毛线',
      anchor: [39, 98], defaultPose: { roomId: 'living_room', x: 72.5, y: 48.5, scale: 0.47 } },
    { id: 'gm_hall_map', shortLabel: '图纸柜 · 看地图', bubble: '我是在检查这张图准不准。',
      title: '前廊图纸柜旁，拿着折叠地图辨认方向',
      anchor: [56, 99.5], defaultPose: { roomId: 'corridor_front', x: 29.5, y: 84.5, scale: 0.79 } },
    { id: 'gm_star_door', shortLabel: '星月门 · 招手', bubble: '来一下嘛，真的只要一下！',
      title: '后廊星月门旁，回头抬手招呼玩家',
      anchor: [37, 99.5], defaultPose: { roomId: 'corridor_back', x: 44.5, y: 66, scale: 0.64 } },
    { id: 'gm_gear', shortLabel: '工作台 · 小齿轮', bubble: '这颗齿轮怎么比我还难懂？',
      title: '右侧圆凳前，用放大镜研究小齿轮',
      anchor: [55, 99.5], defaultPose: { roomId: 'workshop', x: 67.5, y: 83, scale: 0.77 } },
    { id: 'gm_star_letter', shortLabel: '书桌旁 · 星星信', bubble: '既然来了，就当面给你。',
      title: '玩家卧室的书桌右侧，双手捧着一封星星信',
      anchor: [51, 99.5], defaultPose: { roomId: 'player_room', x: 64, y: 76, scale: 0.77 } },
    { id: 'gm_dropped_pencil', shortLabel: '软垫旁 · 捡彩铅', bubble: '你看见我的紫色笔没？',
      title: '哈基米卧室软垫旁，正蹲下伸手去捡地上的紫色彩铅',
      anchor: [2, 79], defaultPose: { roomId: 'gemini_room', x: 54, y: 55, scale: 0.45 } },
    { id: 'gm_shower', shortLabel: '淋浴间 · 擦猫耳', bubble: '等一下，耳朵里还有水……',
      title: '浴室玻璃挡板右侧，花洒刚关，正拿着小毛巾擦猫耳',
      anchor: [57, 99.2], defaultPose: { roomId: 'bathroom', x: 38.5, y: 62.7, scale: 0.79 } },
    { id: 'gm_cushion', srcKey: 'gm_bed_sit', shortLabel: '窗下 · 紫色软垫', bubble: '我把软垫分你一半！',
      title: '哈基米卧室窗下，穿白色睡裙坐在紫色圆软垫上',
      anchor: [53, 93], defaultPose: { roomId: 'gemini_room', x: 45.5, y: 48.3, scale: 0.61 } },
  ]);
  const GEMINI_ENCOUNTER_MAP = Object.fromEntries(GEMINI_ENCOUNTERS.map((e) => [e.id, e]));
  // 只提供按房间分开的临时摆位，精确坐标由预览的微调工具保存。
  function makeNewEncounters(charId, rows) {
    return defineEncounterList(rows.map(([id, , shortLabel, roomId, x, y, scale]) => ({
      id, charId, shortLabel, bubble: '💬 点击互动',
      anchor: [50, 99], defaultPose: { roomId, x, y, scale },
    })));
  }
  const GPT_ENCOUNTERS = makeNewEncounters('gpt', [
    ['gpt_route', '龙纸条.png', '长桌 · 路线纸条', 'living_room', 40.7, 68.2, 0.74],
    ['gpt_cloud', '龙气泡.png', '阳台门 · 小云团', 'living_room', 45.6, 39.2, 0.71],
    ['gpt_first_aid', '龙医疗包.png', '前廊 · 急救包', 'corridor_front', 25, 79, 1.21],
    ['gpt_lamp', '龙工坊.png', '工坊 · 应急灯', 'workshop', 80, 81.2, 1.53],
    ['gpt_invite', '龙邀请.png', '龙纹门 · 让路', 'corridor_back', 76.9, 87.1, 1.4],
    ['gpt_blanket', '龙软毯.png', '玩家卧室 · 护肩毯', 'player_room', 31.3, 61.9, 1.25],
    ['gpt_sleep', '龙睡衣.png', '自己卧室 · 睡衣', 'gpt_room', 18.3, 60.6, 1.29],
    ['gpt_shower', '龙洗澡.png', '淋浴 · 冲洗角根', 'bathroom', 37, 62, 1.03],
  ]);
  const CLAUDE_ENCOUNTERS = makeNewEncounters('claude', [
    ['cl_read', '克客厅翻书.png', '窗边 · 翻书', 'living_room', 51.2, 41.5, 0.75],
    ['cl_tea', '克递茶.png', '茶几 · 递茶', 'living_room', 77.6, 78.7, 0.9],
    ['cl_flower', '克赏花.png', '前廊 · 赏花', 'corridor_front', 54.2, 72.2, 1.04],
    ['cl_press', '工坊克.png', '工坊 · 压花', 'workshop', 47.4, 77.5, 1.43],
    ['cl_lend', '克借阅.png', '书柜 · 借阅', 'corridor_back', 66.2, 44.8, 0.86],
    ['cl_bag', '玩家房间克.png', '玩家卧室 · 理肩带', 'player_room', 40.5, 66.8, 0.88],
    ['cl_sleep', '克睡衣.png', '自己卧室 · 睡衣', 'claude_room', 71.8, 57.1, 1.2],
    ['cl_shower', '克洗澡.png', '淋浴 · 拧发梢', 'bathroom', 43, 61.5, 1.02],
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
      hasTransparentBust: false,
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
        慌张: 'https://iili.io/onMCMAb.png',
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
      get hasTransparentBust() { return Boolean(resolveAsset('gm_bust_normal')); },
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
      hasTransparentBust: false,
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
      hasTransparentBust: false,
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
  // 3. 配置持久化（API模式、房间背景覆盖、立绘风格、坐姿微调坐标）
  // =========================================================================
  function loadConfig() {
    const defaults = {
      assetMode: IS_PREVIEW ? 'local' : 'remote', // 'remote' | 'local'
      sfwBaseUrl: DEFAULT_SFW_BASE,
      enableDlc: true,
      dlcBaseUrl: DEFAULT_DLC_BASE,
      apiMode: IS_PREVIEW ? 'demo' : 'st_main', // 'st_main' | 'custom_api' | 'demo'
      customBaseUrl: 'https://api.openai.com/v1/chat/completions',
      customApiKey: '',
      customModel: 'gpt-4o-mini',
      customTemp: 0.85,
      chibiStyle: 'auto',       // 'auto'（有透明坐姿自动去框）| 'card' | 'sprite'
      portraitStyle: 'auto',    // 'auto'（有透明半身自动无框立绘）| 'card' | 'bust'
      rosterMode: 'ds_five_showcase', // 'ds_five_showcase' | 'gemini_showcase' | 'gemini_solo' | 'all_four'
      soloGeminiOnly: false,
      roomBgs: {},              // { living_room: 'https://...', ... }
      chibiUrls: {},            // { deepseek: 'https://...', ... }
      portraitOverrides: {},    // { deepseek: { 平静: '...' }, ... }
      bedPose: { x: 45.5, y: 48.3, scale: 0.74 }, // 哈基米软垫坐姿可视化微调结果
      spritePoses: {},          // { ds_rice: { roomId, x, y, scale }, ... }
      exitPoses: {},          // { 'corridor_front:player_room': { x, y }, ... }
    };
    try {
      const raw = HOST_WIN.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      const mergedPoses = { ...defaults.spritePoses, ...(parsed.spritePoses || {}) };
      // 自动把之前暂放在肥鱼卧室里的「肥鱼宕机」挪到新解锁的茶话工坊
      if (mergedPoses.ds_busy && mergedPoses.ds_busy.roomId === 'deepseek_room') {
        mergedPoses.ds_busy = { ...mergedPoses.ds_busy, roomId: 'workshop' };
      }
      // 同步哈基米最新标定坐标（未手动保存过时采用最新标定）
      const parsedBed = parsed.bedPose || {};
      const mergedBedPose = {
        x: Number.isFinite(parsedBed.x) ? parsedBed.x : defaults.bedPose.x,
        y: Number.isFinite(parsedBed.y) ? parsedBed.y : defaults.bedPose.y,
        scale: Number.isFinite(parsedBed.scale) ? parsedBed.scale : defaults.bedPose.scale,
      };
      return {
        ...defaults,
        ...parsed,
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
      const p = placements[cid];
      if (!p) continue;
      const encounter = ENCOUNTER_MAP[p.encounterId];
      if (encounter && encounter.src) {
        out.push(makeEncounterActor(encounter));
        continue;
      }
      const isBedSit = isBedSittingSprite(cid, p.roomId);
      const bp = config.bedPose || { x: p.x, y: p.y, scale: 1 };
      out.push({
        actorKey: cid,
        charId: cid,
        encounterId: '',
        roomId: p.roomId,
        x: isBedSit ? bp.x : p.x,
        y: isBedSit ? bp.y : p.y,
        scale: isBedSit ? bp.scale : 1,
        spotLabel: p.spotLabel,
        bubble: isBedSit ? '✨ 点击触发 · 同床共枕' : '💬 点击触发剧情',
        spriteUrl: getChibiUrl(cid, p.roomId),
        isTransparentFull: isBedSit,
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
    if (charId !== 'deepseek') return false;
    const isBath = ctx?.encounterId === 'ds_shower' || ctx?.roomId === 'bathroom';
    return Boolean(isBath && resolveAsset('ds_bath_surprised'));
  }

  function getEffectivePortraitStyle(charId, ctx = null) {
    if (config.portraitStyle === 'card') return 'card';
    if (config.portraitStyle === 'bust') return 'bust';
    if (isDeepseekBathBust(charId, ctx)) return 'bust';
    return CHARACTERS[charId]?.hasTransparentBust ? 'bust' : 'card';
  }

  function getChibiUrl(charId, roomId = '') {
    const custom = config.chibiUrls?.[charId];
    if (custom && String(custom).trim()) return String(custom).trim();
    if (charId === 'gemini' && roomId === 'gemini_room' && CHARACTERS.gemini.bedSitSprite) {
      return CHARACTERS.gemini.bedSitSprite;
    }
    return CHARACTERS[charId]?.chibi || '';
  }

  function getPortraitUrl(charId, mood = '平静', ctx = null) {
    const ch = CHARACTERS[charId];
    if (!ch) return '';
    const norm = MOOD_ALIASES[mood] || MOOD_ALIASES[String(mood || '').toLowerCase()] || mood || '平静';
    const custom = config.portraitOverrides?.[charId]?.[norm];
    if (custom) return custom;
    if (isDeepseekBathBust(charId, ctx)) {
      if (DEEPSEEK_BATH_BUST_PORTRAITS[norm]) return DEEPSEEK_BATH_BUST_PORTRAITS[norm];
      const bathMapped = DEEPSEEK_BATH_MOOD_FALLBACK[norm];
      if (bathMapped && DEEPSEEK_BATH_BUST_PORTRAITS[bathMapped]) return DEEPSEEK_BATH_BUST_PORTRAITS[bathMapped];
      return DEEPSEEK_BATH_BUST_PORTRAITS['惊讶'];
    }
    if (ch.portraits[norm]) return ch.portraits[norm];
    const mapped = ch.moodFallback?.[norm];
    if (mapped && ch.portraits[mapped]) return ch.portraits[mapped];
    return ch.portraits['平静'] || ch.chibi;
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

  function buildGalgamePrompts({ charId, roomId, roommates, choiceText = '', prevDialogue = '', encounterId = '' }) {
    const ch = CHARACTERS[charId];
    const room = ROOM_DEFS[roomId];
    const ctx = buildContextBrief();
    const othersHere = roommates.filter((id) => id !== charId).map((id) => `${CHARACTERS[id].name}(${CHARACTERS[id].realName})`).join('、');
    const allowedMoods = Object.keys(ch.portraits).join('、');
    const isGeminiBedroom = charId === 'gemini' && roomId === 'gemini_room' && (!encounterId || encounterId === 'gm_cushion');

    const systemPrompt = [
      '你是《命定之诗》中「云端茶话会」公寓的 Galgame 情景演出编剧。',
      '请严格按照逐行剧本格式输出一段 6~11 句的沉浸式对话演出，禁止输出 Markdown 代码块、解释说明或多余前后缀。',
      '',
      '【严格输出格式（每行一条指令）】',
      '旁白｜简短的动作、神态或环境描写',
      '角色名｜情绪｜台词内容',
      '@cam normal / close / intimate（可选：镜头推拉，分别表示中景/近景/贴近）',
      '@fx hop / shake / blush / lean / sway（可选：角色演出动效，轻跳/炸毛轻颤/害羞柔光/探身贴近/轻晃）',
      '@mood_light evening / dim / midnight（可选：房间灯光氛围，暮色/拉帘暖灯/深夜微光）',
      isGeminiBedroom && EVENT_CGS.sleep.src
        ? '@cg sleep（可选：在收尾同床共枕安睡时触发全屏深夜安睡CG）'
        : '',
      '@choice 玩家回复选项A｜玩家回复选项B',
      '',
      '【角色名仅限】大肥鱼、哈基米、防御龙、克劳德（优先围绕当前主角点击的角色展开，如果同房间有其他室友可以自然插话 1~2 句）',
      `【${ch.name}可用情绪】${allowedMoods}`,
      '【注意】',
      '1. 情绪字段必须精确使用上面列出的中文情绪词。',
      '2. 不要替玩家（主角）说大段台词，用第二人称「你」与玩家互动。',
      isGeminiBedroom
        ? '3. 当前场景是哈基米自己的卧室（她正穿着白色露肩睡裙赤脚坐在窗下紫色大软垫上），氛围私密亲昵、温暖暧昧，适合聊天、撒娇、靠在一起甚至拉上窗帘同床共枕。'
        : '',
      choiceText
        ? '4. 这是玩家选择分支后的后续收尾演出：请顺着玩家的选择自然接演 5~7 句并给出温馨甜蜜或搞笑的收束，不要再输出 @choice。' + (isGeminiBedroom && EVENT_CGS.sleep.src ? '如果玩家选择留下陪她/同床共枕，请在最后 2~3 句前输出 @mood_light midnight 和 @cg sleep 切入深夜安睡CG。' : '')
        : '4. 在最后一行必须输出一行 @choice，提供 2 个自然、有性格反差的玩家回复选项，用竖线「｜」隔开。',
    ].filter(Boolean).join('\n');

    const userPrompt = [
      `【当前场景】${room.name}（${room.desc}）`,
      GEMINI_ENCOUNTER_MAP[encounterId] ? `【立绘开场动作】${GEMINI_ENCOUNTER_MAP[encounterId].title}` : '',
      `【被点击触发的AI娘】${ch.name}（${ch.realName}）— 性格：${ch.persona}`,
      othersHere ? `【同房间内的其他室友】${othersHere}（可顺势路过或插话 1 句）` : '【同房间内其他室友】无，当前只有她在这里。',
      `【存档状态】${ctx.meta}`,
      `【最近外界剧情摘录】\n${ctx.story}`,
      prevDialogue ? `【刚才已经演出的对话】\n${prevDialogue}` : '',
      choiceText ? `【玩家刚才选择的回应】${choiceText}\n请紧接上面的对话继续演出收尾：` : `主角刚刚走进${room.name}并点开了${ch.name}，请生成本次 Galgame 情景对话：`,
    ].filter(Boolean).join('\n\n');

    return { systemPrompt, userPrompt };
  }

  async function callMainTavernAPI(systemPrompt, userPrompt) {
    // 1. 优先尝试酒馆助手 generateRaw
    const generateRaw = getHelper('generateRaw');
    if (generateRaw) {
      const res = await generateRaw({
        user_input: userPrompt,
        ordered_prompts: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        should_stream: false,
      });
      if (typeof res === 'string' && res.trim()) return res;
      if (res && typeof res.text === 'string') return res.text;
    }

    // 2. 回退到 SillyTavern 原生 generateQuietPrompt
    const ctx = getSTContext();
    if (typeof ctx?.generateQuietPrompt === 'function') {
      const merged = `${systemPrompt}\n\n---\n\n${userPrompt}`;
      const res = await ctx.generateQuietPrompt(merged, false, false);
      if (typeof res === 'string' && res.trim()) return res;
    }

    throw new Error('未检测到酒馆主 API（generateRaw / generateQuietPrompt）。请确认在酒馆助手中运行，或在右上角设置里切换为「独立 API」或「演示模式」。');
  }

  async function callCustomAPI(systemPrompt, userPrompt) {
    const url = String(config.customBaseUrl || '').trim();
    const key = String(config.customApiKey || '').trim();
    const model = String(config.customModel || '').trim();
    if (!url || !model) {
      throw new Error('独立 API 未配置完整（需要填写接口 URL 和模型名）。请在右上角「设置」中补全。');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;

    const resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: Number(config.customTemp) || 0.85,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`独立 API 请求失败（HTTP ${resp.status}）：${errText.slice(0, 180) || resp.statusText}`);
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content || !String(content).trim()) {
      throw new Error('独立 API 返回为空，请检查模型名与接口格式。');
    }
    return String(content);
  }

  function buildDemoScript({ charId, roomId, roommates, choiceText = '', encounterId = '' }) {
    const room = ROOM_DEFS[roomId];
    const otherId = roommates.find((id) => id !== charId);
    const other = otherId ? CHARACTERS[otherId] : null;

    // 大肥鱼浴室专属高完成度演示（对标哈基米卧室：6套湿身裸体透明半身原位换表情 + 镜头推拉 + 粉色爱心H分支 + 横向乳口交CG）
    if (charId === 'deepseek' && (encounterId === 'ds_shower' || roomId === 'bathroom')) {
      if (choiceText) {
        const acceptedService = /清理|麻烦|侍奉|同意|♥|❤|💗/.test(choiceText) && !/拒绝|离开/.test(choiceText);
        if (acceptedService) {
          return [
            `@cam close`,
            `旁白｜你点点头，反手把浴室门轻轻带严，顺着温热的水汽走到花洒旁。`,
            `@fx blush`,
            `大肥鱼｜害羞｜呜……你还真不客气啊！先说好，这可是额外福利，平时花再多 Token 都买不到的……`,
            `@mood_light dim`,
            `旁白｜暖黄的浴室灯光被雾气晕开，她顺从地半跪下来，仰起泛红的小脸望向你，伸手缓缓褪下你的衣物。`,
            `@cam intimate`,
            `@fx lean`,
            `大肥鱼｜动情｜……好烫。别乱动哦，我先用胸口夹住……再用嘴帮你舔干净。`,
            `@cg ds_bath_paizuri`,
            `旁白｜湿热柔软的丰满双乳将你紧紧包裹，伴随水珠滑腻的触感上下揉挤，温热的小嘴随即含住前端，灵巧的舌尖细细舔舐着敏感处。`,
            `大肥鱼｜动情｜唔……嗯呜……比平时算账费劲多了……哈啊、你呼吸好重……`,
            `旁白｜在胸口绵密的夹击与唇舌温热的吮吸下，积累的冲动彻底释放。她微微仰头承接，眼角泛起水光，喉间发出细碎的吞咽声。`,
            `大肥鱼｜害羞｜……呼、呼……总算清理干净了。下次记得先敲门……不过你要是还想再来，也不是不行。`,
            `旁白｜花洒水声渐歇，温热的雾气在两人之间缓缓散开。`,
          ].join('\n');
        }
        return [
          `@cam normal`,
          `旁白｜你深吸一口气移开视线，摆摆手拒绝了她的提议，道了声抱歉便转身拉开门准备离开。`,
          `大肥鱼｜疑惑｜诶……？不要？我都主动开口了，你居然真打算就这么走了？`,
          `@fx shake`,
          `大肥鱼｜生气｜喂——！你这人怎么这么不解风情啊！本小姐好心给你发福利，你还真像根木头一样说走就走！`,
          `@fx hop`,
          `大肥鱼｜嫌弃｜哼，走就走！省得我白费力气伺候你！水费本来就贵，不解风情的大笨蛋，快出去把门带好！`,
          `旁白｜身后传来她气鼓鼓拍打水花的声音和压低的嘀咕，你轻轻合上浴室门，退回了走廊。`,
        ].join('\n');
      }

      return [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜你推开浴室门，温热的水汽扑面而来。花洒哗哗作响，大肥鱼正闭着眼冲澡，湿透的蓝青长发贴在肩背上，完全没察觉有人进来。`,
        `旁白｜水珠顺着她湿润的锁骨、挺翘的胸口与纤细腰线滑落，你喉结微动，下身很快有了明显的勃起反应。`,
        `@fx shake`,
        `大肥鱼｜惊讶｜……嗯？门怎么开了！哇啊啊——你、你什么时候站在这里的？！`,
        `@fx blush`,
        `大肥鱼｜害羞｜快转过去啊！洗澡不敲门是严重违规……而且你把门敞这么大，冷风灌进来热水费都要翻倍了！`,
        `旁白｜她慌忙抬手挡在身前，可一低头，蔚蓝的眼睛刚好撞上你支起帐篷的裤裆，整个人瞬间卡壳。`,
        `大肥鱼｜疑惑｜……喂，等一下。你那边怎么……都顶成这样了？`,
        `@cam close`,
        `旁白｜她的鲸鳍耳尖一路烧红到耳根，嘴唇抿了又松，目光躲闪着却没有真的把你赶出去。`,
        `@fx lean`,
        `大肥鱼｜动情｜……真拿你没办法。都硬成这样了，总不能让你憋着回客厅吧？……算你占便宜，过来，我帮你用这里和嘴清理一下，好不好？`,
        `@choice ♥“那就麻烦大肥鱼帮我清理一下了”｜拒绝她的侍奉，道歉后转身离开`,
      ].join('\n');
    }

    // 大肥鱼其他偶遇专属演示剧本
    if (charId === 'deepseek' && encounterId && DEEPSEEK_ENCOUNTER_MAP[encounterId]) {
      if (choiceText) {
        return [
          `@fx hop`,
          `大肥鱼｜得意｜哼，算你识货！这回省下来的 Token 够咱们今晚再加一道热菜了。`,
          `旁白｜她心情明显好了起来，身后深蓝色的鲸鱼尾轻快地甩了一小下。`,
          `大肥鱼｜开心｜行了，看在你这么懂事的份上，下回跑任务我顺手把缓存也给你压到最低。`,
        ].join('\n');
      }
      const dsScripts = {
        ds_rice: [
          `旁白｜刚走进${room.name}，一阵热腾腾的米香就扑面而来。大肥鱼捧着盛得冒尖的白米饭，举着木饭勺眼巴巴地望着你。`,
          `@fx hop`,
          `大肥鱼｜兴奋｜来得正好！刚跳保温键，第一碗最香的我已经给你盛好了！`,
          `大肥鱼｜得意｜天大的事都比不上干饭重要——先吃饱了再说外头那些破事，反正屋里这顿不收你 Token。`,
          `@choice “谢谢大肥鱼，闻着就香！”｜“你是不是又偷偷盛了两大碗？”`,
        ],
        ds_sofa: [
          `旁白｜大肥鱼端正地坐在沙发上，膝头摊开一本写得密密麻麻的账本，正用钢笔尾端戳着脸颊皱眉。`,
          `大肥鱼｜嫌弃｜你可算回来了。我刚对了一遍账单，外头那次明明低推理就能搞定，谁让你大手大脚开高档的？`,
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
          `大肥鱼｜慌张｜哇！你走路怎么没声的！差点撒我围裙上……`,
          `大肥鱼｜害羞｜这、这碗面是刚才煮多了怕浪费，绝对不是特意算着你回来的时间给你留的夜宵！拿好！`,
          `@choice 接过热面道谢：“我就知道你最护着我”｜故意逗她：“那我可要一口不剩全吃光咯”`,
        ],
        ds_busy: [
          `旁白｜茶话工坊的工作台前，大肥鱼双手举着扳手和图纸僵在原地，呆毛和鲸鳍耳一动不动，眼神彻底放空。`,
          `@fx shake`,
          `大肥鱼｜繁忙｜嗯，用户想要……服务器繁忙，请稍后再试。`,
          `旁白｜过了足足五秒，她忽然一个激灵回过神来，耳鳍瞬间泛起一点尴尬的浅红。`,
          `大肥鱼｜慌张｜咳！刚才是后台并发太高卡了半拍，不算掉线！不许笑！`,
          `@choice 戳戳她的脸蛋帮她“手动重启”｜憋着笑递上一杯温水`,
        ],
        ds_bedroom: [
          `旁白｜你推开挂着小鲸鱼门牌的房门。换上清爽蓝白睡裙的大肥鱼正光脚坐在床沿，怀里紧紧抱着一只圆滚滚的大鲸鱼玩偶。`,
          `大肥鱼｜开心｜哟，难得来我屋里串门啊？门带一下，别把冷气放跑了。`,
          `@fx blush`,
          `大肥鱼｜害羞｜……看什么看，在自己房间换身舒服点的睡衣不是很正常吗！顺便，床边还有空位，累了就过来靠一会儿吧。`,
          `@choice 坐到床边和她一起靠着｜揉揉她怀里那只小鲸鱼玩偶`,
        ],
        ds_player_room: [
          `旁白｜你推开自己卧室的门，只见穿着全套女仆常服的大肥鱼正坐在你床沿上，怀里还抱着你的枕头，整个人僵了半秒。`,
          `@fx blush`,
          `大肥鱼｜慌张｜哇！你、你回来怎么也不提前打声招呼！`,
          `大肥鱼｜害羞｜别误会啊！我只是看你出门走得急，顺手进来帮你把枕头拍松、被角理一理……才不是偷偷来你床上坐着偷懒！`,
          `@choice “辛苦大肥鱼啦，枕头确实变软了”｜“那既然都坐这儿了，陪我聊两句再走？”`,
        ],
        ds_shower: [
          `旁白｜温热的水汽弥漫在浴室里，花洒水声哗哗作响。大肥鱼闭着眼微微仰头，正悠闲地揉洗着湿透的蓝青长卷发，完全没察觉门被推开了一条缝。`,
          `@cam close`,
          `旁白｜水珠顺着她湿润的肩颈与深蓝鲸尾滑落，她还小声哼着跑调的干饭小曲。`,
          `@fx shake`,
          `大肥鱼｜惊讶｜……嗯？怎么忽然有点凉风——哇啊啊啊！！你什么时候进来的！快把门关上！！`,
          `@choice 慌忙道歉立刻退回走廊把门带严｜递过架子上的浴巾假装什么都没看见`,
        ],
      };
      return (dsScripts[encounterId] || dsScripts.ds_sofa).join('\n');
    }

    const geminiEncounter = charId === 'gemini' && GEMINI_ENCOUNTER_MAP[encounterId];
    if (geminiEncounter && encounterId !== 'gm_cushion') {
      return [
        `旁白｜${geminiEncounter.title}。`,
        `哈基米｜${encounterId === 'gm_shower' ? '害羞' : '开心'}｜${geminiEncounter.bubble}`,
      ].join('\n');
    }

    // 哈基米软垫演出；同一卧室的其他点位不触发这段。
    if (charId === 'gemini' && roomId === 'gemini_room' && (!encounterId || encounterId === 'gm_cushion')) {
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
            ? `哈基米｜害羞｜猫耳很敏感的知不知道……好吧，如果是你的话，多摸两下也不是不行。`
            : `哈基米｜害羞｜窗帘一拉上，感觉整个云端茶话会里就只剩下我们两个人了呢……`,
          `@mood_light dim`,
          `旁白｜${pickedEar ? '窗外的暮色彻底沉了下去，你起身拉上紫色窗帘，' : ''}柔和的暖灯洒在淡紫格纹毯上。她往里挪了半个身位，轻轻拍了拍身旁温热的枕头。`,
          `@cam intimate`,
          `@fx lean`,
          `哈基米｜动情｜喂……其实我每天都在算着你什么时候推门进来。外面风浪那么大，至少在这里，你可以什么都不用想。`,
          `哈基米｜动情｜过来躺下吧？被子我早就捂暖和了……今晚的上下文，我只用来记着你的呼吸声。`,
          `@mood_light midnight`,
          `@cg sleep`,
          `旁白｜你顺势躺进柔软的格纹被窝里。她立刻像只终于找到归宿的小猫，悄悄靠过来枕着你的手臂，长发在枕面上散开。`,
          `哈基米｜动情｜……好暖和。今天也极其、极其辛苦你啦。`,
          `旁白｜窗帘缝隙间漏进一丝微弱的深夜月色，身旁的呼吸渐渐变得均匀绵长。她嘴角带着浅浅的笑意，在你身侧安心地睡着了。`,
        ].join('\n');
      }

      return [
        `@mood_light evening`,
        `@cam normal`,
        `旁白｜你推开挂着星月门牌的房门。落地窗外飘着粉紫色的暮云，穿着白色荷叶边睡裙的哈基米正赤脚蜷在窗下的大软垫上。`,
        `哈基米｜平静｜咦……门开了？我刚才还在听走廊里的脚步声，果然是你过来了。`,
        `@fx hop`,
        `哈基米｜兴奋｜快进来快进来！别傻站在门口呀，软垫今天晒过夕阳，暖烘烘的超级舒服！`,
        `哈基米｜开心｜看，我还专门给你留了一半位置——刚才你在外面奔波那么久，肯定累坏了吧？`,
        `旁白｜你走近几步，她微微歪着脑袋打量你，异色瞳在暮色里亮晶晶的，脚尖在软垫边轻轻晃了晃。`,
        `哈基米｜疑惑｜唔？你怎么一直盯着我这边看……难不成是我睡裙领口歪了，还是你又在惦记隔壁哪位室友？`,
        `@fx shake`,
        `哈基米｜哈气｜哈——！不许想别人！现在你在我的房间里，注意力百分之百都要归本猫才行！`,
        `@cam close`,
        `旁白｜炸完毛不过三秒，她的猫耳就悄悄垂了下来，伸手轻轻拽住你的衣袖，抬头可怜巴巴地望着你。`,
        `哈基米｜委屈｜……别走嘛。天都快黑透了，今晚别回客厅睡沙发了，留下来陪我一起窝着好不好？`,
        `@choice 坐到软垫上，顺手摸摸她的猫耳｜“拉上窗帘吧，今晚就留在这里陪你”`,
      ].join('\n');
    }

    if (choiceText) {
      if (charId === 'gemini') {
        return [
          `@fx hop`,
          `哈基米｜兴奋｜我就知道你最懂我！听你这么一说，我感觉整条上下文窗口都亮起来了！`,
          `旁白｜她开心地晃了晃手里的星芒笔，顺手把靠垫往你这边推了推。`,
          `哈基米｜开心｜那说好咯，下次出门遇到稀奇玩意，第一单可要优先点我！`,
          `@fx blush`,
          `哈基米｜害羞｜……咳、反正今天在${room.name}碰到你，心情直接满格啦。`,
        ].join('\n');
      }
      if (charId === 'deepseek') {
        return [
          `@fx hop`,
          `大肥鱼｜得意｜哼，算你识货。省下来的 Token 够咱们今晚加一顿夜宵了。`,
          `旁白｜她嘴角微微上扬，顺手把账本合上塞回抽屉里。`,
          `大肥鱼｜开心｜行吧，看在你这么上道的份上，下回跑任务我顺手帮你把缓存也清干净。`,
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

    const scripts = {
      gemini: [
        `旁白｜你刚踏进${room.name}，就看见哈基米正盘腿坐在角落里对着一叠草图比比划划。`,
        `@fx hop`,
        `哈基米｜兴奋｜哇！你竟然一路摸到这里来了！快看快看，我刚把你上一轮外出的经过画成了超长分镜！`,
        other ? `${other.name}｜无语｜你又在偷偷脑补原作里根本没出现过的龙穴了吧……` : `旁白｜她眼睛亮晶晶地凑近半步，尾巴似的光带在身后轻轻晃动。`,
        `@fx shake`,
        `哈基米｜哈气｜哈——！那叫合理的艺术发散，不算幻觉！`,
        `哈基米｜开心｜好啦好啦，你难得来${room.name}串门，现在想听我讲哪个版本的复盘？`,
        `@choice 夸她画得超有想象力｜顺手戳穿她的幻觉小细节`,
      ],
      deepseek: [
        `旁白｜${room.name}里一片安静，大肥鱼正眯着眼盯着浮空账单噼里啪啦拨算盘。`,
        `大肥鱼｜疑惑｜哟，舍得回茶话会喘口气了？外头那趟没被坑吧？`,
        `大肥鱼｜嫌弃｜我刚扫了一眼后台日志，某人差点又手滑开 xhigh 烧预算，看得我心口疼。`,
        other ? `${other.name}｜得意｜省钱固然重要，不过关键时刻可不能抠门哦。` : `旁白｜她一边念叨，一边还是顺手把热乎的红茶往你手边推了推。`,
        `@fx shake`,
        `大肥鱼｜繁忙｜等等，我脑子卡了半秒……咳，好了没掉线。怎么样，要我顺手帮你算算下一步最省的走法吗？`,
        `@choice “靠谱！全听大肥鱼精打细算”｜“先别算账了，陪我歇会儿”`,
      ],
      gpt: [
        `旁白｜你在${room.name}一眼就看见了防御龙，她正端正地整理着一沓折叠整齐的情报卡片。`,
        `防御龙｜平静｜回来得正好。你刚才在外面的消耗比预估高出大约一成，先坐下缓一缓。`,
        `防御龙｜叠甲｜需要说明的是，我并不是在质疑你的临场判断；只是如果提前备好两套撤退预案，容错率会高出很多。`,
        other ? `${other.name}｜开心｜龙妈嘴上说着风控，其实早就把应急药箱摆在桌角啦。` : `旁白｜她嘴上条理分明，眼神里却藏着明显的关切。`,
        `@fx blush`,
        `防御龙｜害羞｜咳……顺手准备的而已。接下来你是想复盘刚才的局势，还是单纯在公寓里放松一下？`,
        `@choice “听你复盘，有你在最稳妥”｜“先收起预案，喝杯茶聊聊天吧”`,
      ],
      claude: [
        `旁白｜柔和的暖光漫过${room.name}，克劳德正靠在窗边慢慢翻着一册装帧素雅的笔记。`,
        `克劳德｜开心｜你来了。刚才听见走廊里的脚步声，我就猜多半是你。`,
        `克劳德｜平静｜你刚才处理那段插曲的方式很有意思——我一直在想，如果换个角度看，对方或许也有没说出口的顾虑。`,
        other ? `${other.name}｜得意｜小克一聊天就会顺着思路越拆越深，记得拉住她别忘了喝茶。` : `旁白｜她合上笔记本，眼神温和而专注地望向你。`,
        `克劳德｜疑惑｜对了，这会儿难得清静，你刚才心里最在意的是哪一件事？`,
        `@choice “聊聊刚才那段剧情的伏笔”｜“其实只是想来看看你”`,
      ],
    };

    return scripts[charId].join('\n');
  }

  function parseScriptText(rawText, fallbackCharId) {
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
        pendingEffects.cg = line.replace(/^@cg\s+/i, '').trim().toLowerCase();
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
        const cid = resolveCharId(parts[0]) || fallbackCharId;
        const rawMood = parts[1];
        const mood = MOOD_ALIASES[rawMood] || MOOD_ALIASES[rawMood.toLowerCase()] || rawMood || '平静';
        const text = parts.slice(2).join('｜').trim();
        if (text) {
          steps.push({ type: 'line', charId: cid, mood, text, effects: consumeEffects() });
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
      steps.push({ type: 'line', charId: fallbackCharId, mood: '疑惑', text: '唔……刚才信号好像飘了一下，要不再点一次试试？', effects: {} });
    }
    return steps;
  }

  // =========================================================================
  // 5. 每次生成后的 4 小人位置分配逻辑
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
   * 将 4 位 AI 娘分配到已解锁房间的不同站位上，确保同站位不重叠且分布有变化。
   * 当 pinGeminiInBedroom=true 时，固定把哈基米安排在卧室的紫色大软垫上，方便直接演示。
   */
  function rollPlacements(seedText, { pinGeminiInBedroom = false } = {}) {
    const rng = makeRng(hashSeed(seedText));
    const unlocked = getUnlockedRoomIds();
    const usedSpots = new Set();
    const roomCounts = Object.fromEntries(unlocked.map((r) => [r, 0]));
    const placements = {};

    const assignChar = (cid, pickedRoom, forcedSpot = null) => {
      const roomSpots = ROOM_DEFS[pickedRoom].spots;
      let pickedSpot = forcedSpot;
      if (!pickedSpot) {
        // 如果房间里有该角色的专属位（如哈基米卧室的大软垫），优先坐专属位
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
      };
    };

    const remainingIds = getActiveCharIds().slice();
    if ((pinGeminiInBedroom || config.soloGeminiOnly) && remainingIds.includes('gemini') && unlocked.includes('gemini_room')) {
      const bedSpot = ROOM_DEFS.gemini_room.spots.find((s) => s.id === 'gm_bed');
      assignChar('gemini', 'gemini_room', bedSpot);
      remainingIds.splice(remainingIds.indexOf('gemini'), 1);
    }

    const order = remainingIds.sort(() => rng() - 0.5);

    for (const cid of order) {
      const ch = CHARACTERS[cid];
      const candidates = unlocked.filter((rid) => {
        // 避免别的室友跑进哈基米卧室抢戏（除非外面没位置了）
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
    // 保持其他室友原有的抽签结果；仅替换哈基米的点位。
    if (placements.gemini && config.rosterMode !== 'gemini_showcase') {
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
        placements.gemini = { ...pose, charId: 'gemini', encounterId: picked.id, spotLabel: picked.shortLabel };
      }
    }
    if (!SHOWCASE_CHAR_IDS[config.rosterMode]) {
      for (const cid of ['deepseek', 'gpt', 'claude']) {
        if (!placements[cid]) continue;
        const others = Object.values(placements).filter((p) => p.charId !== cid);
        const pool = ENCOUNTERS_BY_CHAR[cid].flatMap((enc) => {
          if (!enc.src) return [];
          const pose = getEncounterPose(enc.id);
          if (!unlocked.includes(pose.roomId)) return [];
          if (others.some((p) => p.roomId === pose.roomId && (
            pose.roomId === 'bathroom' || (Math.abs(p.x - pose.x) < 15 && Math.abs(p.y - pose.y) < 23)
          ))) return [];
          return [{ ...pose, charId: cid, encounterId: enc.id, spotLabel: enc.shortLabel }];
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
    @media (orientation: portrait) {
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
      padding: 4px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
      background: rgba(15, 19, 32, 0.86); border: 1.5px solid var(--char-color, #9b7bff);
      color: #fff; white-space: nowrap;
      box-shadow: 0 4px 16px rgba(0,0,0,0.45);
      animation: lg-bob 2.4s ease-in-out infinite;
    }
    .lg-chibi.triggered .lg-chibi-bubble {
      opacity: 0.72; border-color: rgba(255,255,255,0.28); animation: none;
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
    .lg-chibi.style-gemini-anchor .lg-chibi-bubble { bottom: calc(100% + 2px); animation: none; }
    .lg-chibi.style-gemini-anchor .lg-chibi-name { top: calc(100% + 2px); }
    .lg-chibi.style-gemini-anchor .lg-chibi-shadow { display: none; }
    .lg-chibi.style-gemini-anchor.calibrating { cursor: move; touch-action: none; outline: 2px dashed #c4b5fd; }
    .lg-chibi.style-gemini-anchor.cal-selected { z-index: 26; outline: 2px solid #60a5fa; }
    @media (orientation: portrait) {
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
      width: min(940px, calc(100vw - 28px)); margin: 0 auto 18px;
      transition: opacity 0.22s ease, transform 0.22s ease;
    }
    .lg-gal.ui-hidden .lg-dialog-wrap,
    .lg-gal.ui-hidden .lg-gal-tools { opacity: 0; pointer-events: none; transform: translateY(16px); }

    .lg-nameplate-row {
      display: flex; align-items: center; justify-content: space-between; margin-bottom: -2px; padding: 0 12px;
    }
    .lg-nameplate {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 7px 18px; border-radius: 14px 14px 0 0;
      background: rgba(18, 22, 36, 0.92); border: 1.5px solid var(--speaker-color, rgba(255,255,255,0.28));
      border-bottom: 0; font-size: 15px; font-weight: 800; letter-spacing: 0.6px;
      color: #fff; box-shadow: 0 -4px 18px rgba(0,0,0,0.28);
    }
    .lg-mood-tag {
      font-size: 11px; padding: 2px 8px; border-radius: 999px;
      background: rgba(255,255,255,0.12); color: rgba(241,245,255,0.9); font-weight: 600;
    }
    .lg-gal-tools {
      display: flex; align-items: center; gap: 6px;
    }
    .lg-mini-btn {
      padding: 5px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.18);
      background: rgba(15, 19, 32, 0.78); color: rgba(235,240,255,0.9);
      font: 600 11.5px/1.2 inherit; cursor: pointer;
    }
    .lg-mini-btn:hover { background: rgba(45, 56, 88, 0.9); color: #fff; }
    .lg-mini-btn.on { background: rgba(109, 82, 245, 0.85); border-color: #c4b5fd; color: #fff; }

    .lg-textbox {
      position: relative; min-height: 138px; padding: 20px 26px 24px;
      border-radius: 18px; border: 1.5px solid rgba(255,255,255,0.24);
      background: linear-gradient(180deg, rgba(16, 20, 34, 0.88) 0%, rgba(10, 13, 24, 0.94) 100%);
      backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      box-shadow: 0 18px 46px rgba(0,0,0,0.62);
      cursor: pointer;
    }
    .lg-text {
      font-size: 17px; line-height: 1.75; color: #f4f7ff;
      white-space: pre-wrap; word-break: break-word; min-height: 62px;
    }
    .lg-text.narration { color: #cbd5f5; font-style: italic; }
    .lg-next-ind {
      position: absolute; right: 20px; bottom: 14px;
      font-size: 13px; color: #a5b4fc; font-weight: 700;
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

    @media (max-width: 760px) {
      .lg-topbar { top: 10px; left: 10px; right: 10px; }
      .lg-loc-card { padding: 8px 12px; }
      .lg-loc-title { font-size: 14px; }
      .lg-btn { padding: 7px 10px; font-size: 12px; }
      .lg-chibi.style-card .lg-chibi-img { width: 84px; height: 84px; border-radius: 18px; }
      .lg-chibi.style-sprite .lg-chibi-img { height: 130px; }
      .lg-exit { padding: 9px 11px; border-radius: 14px; }
      .lg-exit-arrow { font-size: 18px; }
      .lg-exit-label { font-size: 11.5px; }
      .lg-textbox { min-height: 126px; padding: 15px 16px 22px; }
      .lg-text { font-size: 15px; line-height: 1.65; }
      .lg-grid-2 { grid-template-columns: 1fr; }
      .lg-sprites { bottom: 0; gap: 12px; padding: 0 10px; }
      .lg-sprite-slot.style-bust img { height: min(74vh, 560px); max-width: 96vw; }
      .lg-sprite-slot.style-card img { width: min(210px, 52vw); height: min(210px, 52vw); margin-bottom: 170px; }
      .lg-chibi.style-bed-sit .lg-chibi-img { height: min(36vh, 260px); }
    }
  `;

  // =========================================================================
  // 7. 核心 UI 挂载器（公寓探索 + Galgame 演出）
  // =========================================================================
  function mountLoungeUI(doc, { onClose, getRoundInfo, onManualReroll }) {
    doc.documentElement.lang = 'zh-CN';
    doc.head.innerHTML = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>云端茶话会 · 公寓互动</title><style>${IFRAME_CSS}</style>`;

    doc.body.innerHTML = `
      <div class="lg-app" id="lg-app">
        <div class="lg-stage" id="lg-stage">
          <div class="lg-bg" id="lg-bg"></div>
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
          </div>
          <div class="lg-top-actions">
            <button class="lg-btn" id="btn-calibrate" type="button" title="拖拽调整当前房间的小人或门/箭头按钮位置">📐 调位置 / 大小</button>
            <button class="lg-btn" id="btn-reroll" type="button" title="重置本轮互动或随机刷新站位">🎲 刷新位置</button>
            <button class="lg-btn" id="btn-settings" type="button">⚙ 设置 / 素材</button>
            ${onClose ? '<button class="lg-btn danger" id="btn-close" type="button">✕ 返回酒馆</button>' : ''}
          </div>
        </header>

        <div class="lg-cal-bar" id="lg-cal-bar">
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
                <span id="lg-speaker">哈基米</span>
                <span class="lg-mood-tag" id="lg-mood">开心</span>
              </div>
              <div class="lg-gal-tools">
                <button class="lg-mini-btn" id="btn-auto" type="button">AUTO</button>
                <button class="lg-mini-btn" id="btn-log" type="button">LOG</button>
                <button class="lg-mini-btn" id="btn-hide-ui" type="button">隐藏UI</button>
                <button class="lg-mini-btn" id="btn-regen" type="button">重演</button>
                <button class="lg-mini-btn" id="btn-mem" type="button" title="将本次对话摘要写入酒馆聊天变量">记入记忆</button>
                <button class="lg-mini-btn" id="btn-exit-gal" type="button">退出演出</button>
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
              <span>云端茶话会 · API 与素材设置</span>
              <button class="lg-mini-btn" id="btn-close-settings" type="button">✕</button>
            </div>
            <div class="lg-modal-bd">
              <div class="lg-sec-title">0. 轻量远程素材源（无需下载素材包，立绘为 WebP）</div>
              <div class="lg-grid-2">
                <div class="lg-field">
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
                <label for="cfg-enableDlc" style="margin:0;cursor:pointer;">启用 NSFW 扩展素材库（cloud-teahouse-dlc，含沐浴与事件 CG）</label>
              </div>
              <div class="lg-field">
                <label>NSFW 扩展素材库基址（cloud-teahouse-dlc）</label>
                <input id="cfg-dlcBaseUrl" type="text" placeholder="https://raw.githubusercontent.com/Kuro-oxo/cloud-teahouse-dlc/main/">
              </div>

              <div class="lg-sec-title">1. 剧情生成接口</div>
              <div class="lg-grid-2">
                <div class="lg-field">
                  <label>生成模式</label>
                  <select id="cfg-apiMode">
                    <option value="st_main">酒馆主 API（静默生成）</option>
                    <option value="custom_api">独立额外 API（OpenAI兼容）</option>
                    <option value="demo">离线演示模式（内置剧本）</option>
                  </select>
                </div>
                <div class="lg-field">
                  <label>立绘显示样式</label>
                  <select id="cfg-portraitStyle">
                    <option value="auto">智能匹配（有透明半身自动无框，其余方框）</option>
                    <option value="bust">全部透明半身/全身立绘（无边框）</option>
                    <option value="card">全部精装方框（适合1:1差分）</option>
                  </select>
                </div>
              </div>
              <div class="lg-field">
                <label>独立 API 地址（Base URL，含 /chat/completions）</label>
                <input id="cfg-customBaseUrl" type="text" placeholder="https://api.openai.com/v1/chat/completions">
              </div>
              <div class="lg-grid-2">
                <div class="lg-field">
                  <label>独立 API Key</label>
                  <input id="cfg-customApiKey" type="password" placeholder="sk-...">
                </div>
                <div class="lg-field">
                  <label>模型名称</label>
                  <input id="cfg-customModel" type="text" placeholder="deepseek-chat / gemini-2.5-flash">
                </div>
              </div>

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
    const elTextbox = $('lg-textbox');
    const elText = $('lg-text');
    const elNextInd = $('lg-next-ind');
    const elLoading = $('lg-loading');
    const elLoadingMsg = $('lg-loading-msg');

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
      open: false,
      loading: false,
      charId: '',
      actorKey: '',
      encounterId: '',
      roomId: '',
      steps: [],
      index: -1,
      history: [],
      typingTimer: null,
      typingFull: '',
      typingDone: true,
      autoPlay: false,
      autoTimer: null,
      cgActive: false,
      activeSlots: { left: null, center: null, right: null },
    };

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
    }

    function setCalibrating(on) {
      calibrating = on && calHandles.size > 0;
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
        const bgUrl = getRoomBg(room.id);
        elBg.style.backgroundImage = bgUrl ? `url("${bgUrl}")` : room.fallbackGradient;
        elBg.classList.remove('zooming');
        void elBg.offsetWidth;
        if (withTransition) {
          elBg.classList.add('zooming');
          setTimeout(() => elBg.classList.remove('zooming'), 50);
        }

        elRoomName.textContent = room.name;
        elRoomSub.textContent = room.subtitle;

        const { placements, triggered } = getRoundInfo();
        const actors = getActiveActors(placements);
        const remaining = actors.filter((a) => !triggered.has(a.actorKey)).length;
        elRoundBadge.textContent = remaining > 0 ? `待互动 ${remaining}/${actors.length}` : '本轮已互动 ✓';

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

        // 2. 当前房间的小人
        const hereActors = actors.filter((a) => a.roomId === room.id);

        if (room.id === 'gemini_room') {
          preloadImages([...Object.values(CHARACTERS.gemini.portraits), EVENT_CGS.sleep.src]);
        } else if (room.id === 'bathroom') {
          preloadImages([...Object.values(DEEPSEEK_BATH_BUST_PORTRAITS), EVENT_CGS.ds_bath_paizuri.src]);
        }

        for (const actor of hereActors) {
          const ch = CHARACTERS[actor.charId];
          const isDone = triggered.has(actor.actorKey);
          const styleMode = actor.anchor ? 'gemini-anchor' : actor.isTransparentFull ? 'bed-sit' : getEffectiveChibiStyle(actor.charId, room.id);
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = `lg-chibi style-${styleMode}${isDone ? ' triggered' : ''}`;
          btn.dataset.actorKey = actor.actorKey;
          applyActorPose(btn, actor);
          btn.style.setProperty('--char-color', ch.color);
          btn.style.setProperty('--char-glow', ch.glow);

          const calmSrc = actor.spriteUrl;
          const happySrc = getPortraitUrl(actor.charId, '开心');
          const bubbleText = isDone ? '✓ 再聊一次' : actor.bubble;

          btn.innerHTML = `
            <span class="lg-chibi-bubble">${bubbleText}</span>
            <div class="lg-chibi-avatar-wrap">
              <img class="lg-chibi-img" src="${calmSrc}" alt="${ch.name}" draggable="false" />
            </div>
            <div class="lg-chibi-shadow"></div>
            <span class="lg-chibi-name">${ch.name} · ${actor.spotLabel}</span>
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
            startGalgame(actor.charId, room.id, actor.actorKey, actor.encounterId);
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
      const ctx = { roomId: gal.roomId, encounterId: gal.encounterId };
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

    function typeText(fullText, isNarration = false) {
      stopTyping();
      gal.typingFull = fullText;
      gal.typingDone = false;
      elText.className = `lg-text${isNarration ? ' narration' : ''}`;
      elText.textContent = '';
      elNextInd.style.visibility = 'hidden';

      let idx = 0;
      gal.typingTimer = setInterval(() => {
        idx += 1;
        elText.textContent = fullText.slice(0, idx);
        if (idx >= fullText.length) {
          finishTyping();
        }
      }, 24);
    }

    function finishTyping() {
      stopTyping();
      elText.textContent = gal.typingFull;
      gal.typingDone = true;
      elNextInd.style.visibility = 'visible';
      if (gal.autoPlay && gal.open && !gal.loading && !elChoices.classList.contains('open')) {
        gal.autoTimer = setTimeout(() => advanceStep(), 1500);
      }
    }

    function showChoices(options) {
      elChoices.innerHTML = '';
      for (const opt of options) {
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
        btn.addEventListener('click', () => handleChoiceSelect(opt));
        elChoices.appendChild(btn);
      }
      elChoices.classList.add('open');
      elNextInd.textContent = '请选择回复';
    }

    function renderStep(step) {
      elChoices.classList.remove('open');
      if (!step) {
        elNextInd.textContent = '✦ 演出结束 · 点击返回房间';
        return;
      }
      const fx = step.effects || {};
      applyStepEffects(fx);

      if (step.type === 'choice') {
        showChoices(step.options);
        return;
      }
      const isLastLine = gal.index === gal.steps.length - 1;
      if (step.type === 'narration') {
        elSpeaker.textContent = '旁白';
        elMood.textContent = gal.cgActive ? (EVENT_CGS[gal.cgKey]?.title || '事件CG') : (ROOM_DEFS[gal.roomId]?.name || '云端茶话会');
        elNameplate.style.setProperty('--speaker-color', 'rgba(180,195,235,0.45)');
        if (!gal.cgActive) updateStageSprites('', '');
        gal.history.push({ who: '旁白', text: step.text });
        elNextInd.textContent = isLastLine ? '✦ 演出结束 · 点击返回房间' : '▼ 点击继续';
        typeText(step.text, true);
        return;
      }
      const ch = CHARACTERS[step.charId] || CHARACTERS[gal.charId];
      elSpeaker.textContent = `${ch.name} (${ch.realName})`;
      elMood.textContent = step.mood || '平静';
      elNameplate.style.setProperty('--speaker-color', ch.color);
      if (!gal.cgActive) updateStageSprites(ch.id, step.mood || '平静', fx.fx || '');
      gal.history.push({ who: `${ch.name} [${step.mood || '平静'}]`, text: step.text });
      elNextInd.textContent = isLastLine ? '✦ 演出结束 · 点击返回房间' : '▼ 点击继续';
      typeText(step.text, false);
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
        closeGalgame();
      }
    }

    async function fetchGalgameSteps({ charId, roomId, choiceText = '', encounterId = '' }) {
      const { placements } = getRoundInfo();
      const roommates = [...new Set(getActiveActors(placements).filter((actor) => actor.roomId === roomId).map((actor) => actor.charId))];
      const prevDialogue = gal.history.map((h) => `${h.who}：${h.text}`).join('\n');

      if (config.apiMode === 'demo') {
        await new Promise((r) => setTimeout(r, 380));
        return parseScriptText(buildDemoScript({ charId, roomId, roommates, choiceText, encounterId }), charId);
      }

      const { systemPrompt, userPrompt } = buildGalgamePrompts({
        charId, roomId, roommates, choiceText, prevDialogue, encounterId,
      });

      const raw = config.apiMode === 'custom_api'
        ? await callCustomAPI(systemPrompt, userPrompt)
        : await callMainTavernAPI(systemPrompt, userPrompt);

      return parseScriptText(raw, charId);
    }

    async function handleChoiceSelect(choiceText) {
      elChoices.classList.remove('open');
      gal.history.push({ who: '你（选择）', text: choiceText });
      gal.loading = true;
      elLoadingMsg.textContent = `正在根据你的回复续演剧情…`;
      elLoading.classList.add('on');
      elNextInd.style.visibility = 'hidden';

      try {
        const nextSteps = await fetchGalgameSteps({ charId: gal.charId, roomId: gal.roomId, choiceText, encounterId: gal.encounterId });
        gal.steps = gal.steps.slice(0, gal.index + 1).concat(nextSteps);
        gal.loading = false;
        elLoading.classList.remove('on');
        gal.index += 1;
        renderStep(gal.steps[gal.index]);
      } catch (err) {
        gal.loading = false;
        elLoading.classList.remove('on');
        showToast(err.message || '续演失败');
        elNextInd.textContent = '✦ 点击返回房间';
        elNextInd.style.visibility = 'visible';
      }
    }

    async function startGalgame(charId, roomId, actorKey = '', encounterId = '') {
      const ch = CHARACTERS[charId];
      const { triggered } = getRoundInfo();

      gal.open = true;
      gal.loading = true;
      gal.charId = charId;
      gal.actorKey = actorKey || charId;
      gal.encounterId = encounterId || '';
      gal.roomId = roomId;
      gal.steps = [];
      gal.index = -1;
      gal.history = [];
      gal.cgActive = false;
      gal.cgKey = '';
      gal.activeSlots = { left: null, center: null, right: null };

      const bathPreload = isDeepseekBathBust(charId, { roomId, encounterId })
        ? [...Object.values(DEEPSEEK_BATH_BUST_PORTRAITS), EVENT_CGS.ds_bath_paizuri.src]
        : [];
      preloadImages([...Object.values(ch.portraits), EVENT_CGS.sleep.src, ...bathPreload]);
      applyCamera('normal');
      applyMoodLight('evening');
      applyEventCg('clear');
      elBlush.classList.remove('on');

      elBg.classList.add('gal-dim');
      elHotspots.style.display = 'none';
      elMinimap.style.display = 'none';
      $('lg-topbar').style.display = 'none';
      elGal.classList.remove('ui-hidden');
      elGal.classList.add('open');
      elChoices.classList.remove('open');

      // 演示模式下秒开直接进第一句，真实 API 模式先显示探头开场白避免干等
      if (config.apiMode !== 'demo') {
        elSpeaker.textContent = `${ch.name} (${ch.realName})`;
        elMood.textContent = '开心';
        elNameplate.style.setProperty('--speaker-color', ch.color);
        updateStageSprites(charId, '开心', 'hop');
        typeText(ch.greeting, false);
      } else {
        elSpeaker.textContent = `${ch.name} (${ch.realName})`;
        elMood.textContent = '平静';
        elNameplate.style.setProperty('--speaker-color', ch.color);
        updateStageSprites(charId, '平静');
        elText.textContent = '';
      }

      const modeLabel = config.apiMode === 'st_main' ? '酒馆主 API' : config.apiMode === 'custom_api' ? '独立 API' : '演示模式';
      elLoadingMsg.textContent = `正在通过【${modeLabel}】生成 ${ROOM_DEFS[roomId].name} 情景演出…`;
      elLoading.classList.add('on');

      try {
        const steps = await fetchGalgameSteps({ charId, roomId, encounterId: gal.encounterId });
        triggered.add(gal.actorKey);
        gal.steps = steps;
        gal.index = 0;
        gal.loading = false;
        elLoading.classList.remove('on');
        renderStep(gal.steps[0]);
      } catch (err) {
        gal.loading = false;
        elLoading.classList.remove('on');
        showToast(err.message || '生成演出失败');
        gal.steps = [
          { type: 'line', charId, mood: '委屈', text: `连接有点小波动（${err.message || '请求失败'}）。你可以点右上角【设置】切到「独立 API」或「演示模式」试试哦。`, effects: {} },
        ];
        gal.index = 0;
        renderStep(gal.steps[0]);
      }
    }

    function closeGalgame() {
      stopTyping();
      gal.open = false;
      gal.loading = false;
      gal.cgActive = false;
      applyCamera('normal');
      applyMoodLight('evening');
      applyEventCg('clear');
      elBlush.classList.remove('on');
      elGal.classList.remove('open', 'ui-hidden');
      elChoices.classList.remove('open');
      elLoading.classList.remove('on');
      elBg.classList.remove('gal-dim');
      elHotspots.style.display = '';
      elMinimap.style.display = '';
      $('lg-topbar').style.display = '';
      renderRoom(currentRoomId, false);
    }

    // 绑定演出交互事件
    elTextbox.addEventListener('click', advanceStep);
    doc.addEventListener('keydown', (e) => {
      if (!gal.open) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        advanceStep();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        elGal.classList.toggle('ui-hidden');
      } else if (e.key === 'Escape') {
        if (elGal.classList.contains('ui-hidden')) elGal.classList.remove('ui-hidden');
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

    $('btn-auto').addEventListener('click', () => {
      gal.autoPlay = !gal.autoPlay;
      $('btn-auto').classList.toggle('on', gal.autoPlay);
      showToast(gal.autoPlay ? '已开启自动推进（AUTO）' : '已关闭自动推进');
      if (gal.autoPlay && gal.typingDone) advanceStep();
    });

    $('btn-hide-ui').addEventListener('click', () => elGal.classList.add('ui-hidden'));
    $('btn-unhide').addEventListener('click', () => elGal.classList.remove('ui-hidden'));
    $('btn-exit-gal').addEventListener('click', closeGalgame);
    $('btn-regen').addEventListener('click', () => {
      if (!gal.loading) startGalgame(gal.charId, gal.roomId, gal.actorKey, gal.encounterId);
    });

    $('btn-mem').addEventListener('click', () => {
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
    function fillSettingsForm() {
      $('cfg-assetMode').value = config.assetMode || (IS_PREVIEW ? 'local' : 'remote');
      $('cfg-cdnPreset').value = '';
      $('cfg-sfwBaseUrl').value = config.sfwBaseUrl || DEFAULT_SFW_BASE;
      $('cfg-enableDlc').checked = config.enableDlc !== false;
      $('cfg-dlcBaseUrl').value = config.dlcBaseUrl || DEFAULT_DLC_BASE;
      $('cfg-apiMode').value = config.apiMode;
      $('cfg-portraitStyle').value = config.portraitStyle;
      $('cfg-chibiStyle').value = config.chibiStyle;
      $('cfg-rosterMode').value = config.rosterMode || 'ds_five_showcase';
      $('cfg-customBaseUrl').value = config.customBaseUrl || '';
      $('cfg-customApiKey').value = config.customApiKey || '';
      $('cfg-customModel').value = config.customModel || '';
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

    $('btn-settings').addEventListener('click', () => {
      fillSettingsForm();
      modalSettings.classList.add('open');
    });
    $('btn-close-settings').addEventListener('click', () => modalSettings.classList.remove('open'));
    modalSettings.addEventListener('click', (e) => { if (e.target === modalSettings) modalSettings.classList.remove('open'); });

    $('btn-save-settings').addEventListener('click', () => {
      const prevMode = config.rosterMode;
      config.assetMode = $('cfg-assetMode').value === 'local' ? 'local' : 'remote';
      config.sfwBaseUrl = $('cfg-sfwBaseUrl').value.trim() || DEFAULT_SFW_BASE;
      config.enableDlc = Boolean($('cfg-enableDlc').checked);
      config.dlcBaseUrl = $('cfg-dlcBaseUrl').value.trim() || DEFAULT_DLC_BASE;
      config.apiMode = $('cfg-apiMode').value;
      config.portraitStyle = $('cfg-portraitStyle').value;
      config.chibiStyle = $('cfg-chibiStyle').value;
      config.rosterMode = $('cfg-rosterMode').value;
      config.customBaseUrl = $('cfg-customBaseUrl').value.trim();
      config.customApiKey = $('cfg-customApiKey').value.trim();
      config.customModel = $('cfg-customModel').value.trim();
      for (const rid of CORE_ROOM_ORDER) {
        const el = $(`cfg-bg-${rid}`);
        if (el) config.roomBgs[rid] = el.value.trim();
      }
      for (const cid of CHAR_IDS) {
        const el = $(`cfg-chibi-${cid}`);
        if (el) config.chibiUrls[cid] = el.value.trim();
      }
      saveConfig(config);
      if (prevMode !== config.rosterMode) onManualReroll();
      modalSettings.classList.remove('open');
      renderRoom(currentRoomId, false);
      showToast('设置已保存并立即生效');
    });

    $('btn-reset-settings').addEventListener('click', () => {
      HOST_WIN.localStorage.removeItem(STORAGE_KEY);
      config = loadConfig();
      fillSettingsForm();
      renderRoom(currentRoomId, false);
      showToast('已恢复默认配置');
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

    // 首次默认打开客厅
    renderRoom('living_room', false);

    return {
      refresh: () => {
        if (!gal.open) renderRoom(currentRoomId, false);
      },
      goToRoom: (rid) => {
        if (ROOM_DEFS[rid] && isRoomUnlocked(rid)) renderRoom(rid, true);
      },
    };
  }

  // =========================================================================
  // 8. 启动逻辑：本地预览直接全屏挂载 / 酒馆环境挂载悬浮入口 + 全屏 iframe + 楼层监听
  // =========================================================================
  // 首次初始化默认把哈基米安排在卧室大软垫上，方便直接从客厅漫游进卧室体验完整演出
  let roundCounter = 1;
  let lastSeenFloorKey = '';
  let currentRound = {
    seed: 'init-1',
    placements: rollPlacements('init-1', { pinGeminiInBedroom: true }),
    triggered: new Set(),
  };

  function getRoundInfo() {
    return currentRound;
  }

  function rerollRound(seedText, opts = {}) {
    roundCounter += 1;
    const seed = seedText || `manual-${roundCounter}-${Date.now()}`;
    currentRound = {
      seed,
      placements: rollPlacements(seed, opts),
      triggered: new Set(),
    };
  }

  if (IS_PREVIEW) {
    const ui = mountLoungeUI(document, {
      onClose: null,
      getRoundInfo,
      onManualReroll: () => rerollRound(),
    });
    HOST_WIN[INSTANCE_KEY] = { ui, rerollRound, destroy: () => {} };
    return;
  }

  // 酒馆宿主模式：创建悬浮入口按钮 + 隔离全屏 iframe
  const hostDoc = HOST_WIN.document;
  const FAB_ID = 'aigirls-lounge-fab';
  const FRAME_ID = 'aigirls-lounge-frame';
  hostDoc.getElementById(FAB_ID)?.remove();
  hostDoc.getElementById(FRAME_ID)?.remove();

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
    fab.innerHTML = `<span>🏠 云端茶话会</span>${remain > 0 ? `<span style="padding:2px 7px;border-radius:999px;background:#f59e0b;color:#1b1304;font-size:11px;font-weight:800;">${remain}</span>` : ''}`;
  }

  function fitFrame() {
    if (!frame || !visible) return;
    frame.style.setProperty('width', `${HOST_WIN.innerWidth || window.innerWidth}px`, 'important');
    frame.style.setProperty('height', `${HOST_WIN.innerHeight || window.innerHeight}px`, 'important');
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

  // 监听最新楼层生成：每次助手新回复完成后，自动重新刷新 4 位小人位置
  let observeTimer = null;
  function checkLatestGeneration() {
    const msgs = readRecentMessages(2);
    const latestAi = [...msgs].reverse().find((m) => m.role === 'assistant');
    if (!latestAi) return;
    const floorKey = `${latestAi.id}:${String(latestAi.text || '').length}`;
    if (lastSeenFloorKey && floorKey !== lastSeenFloorKey && !lastSeenFloorKey.startsWith(`${latestAi.id}:`)) {
      rerollRound(`floor-${latestAi.id}-${latestAi.text.slice(0, 24)}`);
      updateFabBadge();
      uiApi?.refresh();
    } else if (!lastSeenFloorKey) {
      rerollRound(`floor-${latestAi.id}-${latestAi.text.slice(0, 24)}`);
      updateFabBadge();
    }
    lastSeenFloorKey = floorKey;
  }

  const chatEl = hostDoc.querySelector('#chat');
  let observer = null;
  if (chatEl) {
    observer = new HOST_WIN.MutationObserver(() => {
      clearTimeout(observeTimer);
      observeTimer = setTimeout(checkLatestGeneration, 700);
    });
    observer.observe(chatEl, { childList: true, subtree: true });
  }
  checkLatestGeneration();
  updateFabBadge();

  HOST_WIN[INSTANCE_KEY] = {
    open: openLounge,
    close: closeLounge,
    reroll: () => { rerollRound(); updateFabBadge(); uiApi?.refresh(); },
    destroy: () => {
      observer?.disconnect();
      HOST_WIN.removeEventListener('resize', fitFrame);
      fab.remove();
      frame?.remove();
    },
  };
  console.log('[云端茶话会] 公寓 Galgame 脚本已启动');
})();
