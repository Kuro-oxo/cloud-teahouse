// 将 lounge-galgame.js 打包为酒馆助手可直接导入的脚本 JSON
// 用法：
//   node script/pack-tavern-json.mjs            （轻量远程版）
//   node script/pack-tavern-json.mjs --inline-new-rooms （四张新增/更新背景内联，无需等待远端素材上线）
//   node script/pack-tavern-json.mjs --inline-bg （内联房间图及可用的额外素材）
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ASSET_DIR = path.resolve(DIR, '..', '新建文件夹');
const inlineAll = process.argv.includes('--inline-bg') || process.argv.includes('--inline-all');
const inlineNewRooms = process.argv.includes('--inline-new-rooms');
const NEW_ROOM_FILES = {
  corridor_back: '走廊后段-楼梯版.webp',
  stairs_2f: '二楼楼梯口.webp',
  corridor_2f: '二楼走廊.webp',
  glm_room: '智谱卧室.webp',
  kimi_room: 'Kimi卧室.webp',
};

async function buildEmbeddedValidatorBlock() {
  const src = (await readFile(path.join(DIR, 'content-pack-validator.mjs'), 'utf8')).replace(/\r\n/g, '\n');
  const body = src
    .replace(/^export\s+(const|let|var|function)\s+/gm, '$1 ')
    .split('\n')
    .map((line) => (line ? `  ${line}` : ''))
    .join('\n')
    .trimEnd();
  return `  // @shared-validator-begin\n${body}\n  // @shared-validator-end`;
}

const ROOM_FILES = {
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

const EXTRA_ASSETS = {
  gpt_route: '龙纸条.png',
  gpt_cloud: '龙气泡.png',
  gpt_first_aid: '龙医疗包.png',
  gpt_lamp: '龙工坊.png',
  gpt_invite: '龙邀请.png',
  gpt_blanket: '龙软毯.png',
  gpt_sleep: '龙睡衣.png',
  gpt_shower: '龙洗澡.png',
  cl_read: '克客厅翻书.png',
  cl_tea: '克递茶.png',
  cl_flower: '克赏花.png',
  cl_press: '工坊克.png',
  cl_lend: '克借阅.png',
  cl_bag: '玩家房间克.png',
  cl_sleep: '克睡衣.png',
  cl_shower: '克洗澡.png',
  gm_bed_sit: '哈基米坐姿.png',
  gm_cat_corner: '基米毛线球.png',
  gm_hall_map: '基米看地图.png',
  gm_star_door: '基米招手.png',
  gm_gear: '基米研究.png',
  gm_star_letter: '基米拿信.png',
  gm_dropped_pencil: '基米捡东西.png',
  gm_shower: '基米洗澡.png',
  gm_bust_normal: '半身通常.png',
  gm_bust_happy: '半身开心.png',
  gm_bust_excited: '半身兴奋.png',
  gm_bust_confused: '半身疑惑.png',
  gm_bust_hiss: '半身哈气.png',
  gm_bust_shy: '半身害羞.png',
  gm_bust_aggrieved: '半身委屈.png',
  gm_bust_intimate: '半身动情.png',
  gm_cg_sleep: 'cg.png',
  ds_rice: '肥鱼饭碗.png',
  ds_sofa: '肥鱼沙发.png',
  ds_balcony: '肥鱼阳台.png',
  ds_corridor: '肥鱼走廊.png',
  ds_busy: '肥鱼宕机.png',
  ds_bedroom: '肥鱼睡衣.png',
  ds_player_room: '肥鱼玩家卧室.png',
  ds_shower: '肥鱼淋浴.png',
  fab_orb: '云端茶话会悬浮球.png',
};

const loungePath = path.join(DIR, 'lounge-galgame.js');
let scriptText = (await readFile(loungePath, 'utf8')).replace(/\r\n/g, '\n');

const markerStart = scriptText.indexOf('  // @shared-validator-begin');
const markerEnd = scriptText.indexOf('  // @shared-validator-end');
if (markerStart !== -1 && markerEnd > markerStart) {
  const endLinePos = scriptText.indexOf('\n', markerEnd);
  const blockEnd = endLinePos === -1 ? scriptText.length : endLinePos;
  const syncedBlock = await buildEmbeddedValidatorBlock();
  const nextScriptText = `${scriptText.slice(0, markerStart)}${syncedBlock}${scriptText.slice(blockEnd)}`;
  if (nextScriptText !== scriptText) {
    scriptText = nextScriptText;
    await writeFile(loungePath, scriptText, 'utf8');
    console.log('已从 content-pack-validator.mjs 同步内嵌校验器到 lounge-galgame.js');
  }
}

if (inlineAll || inlineNewRooms) {
  const roomMap = {};
  const mobileRoomMap = {};
  if (inlineAll) {
    for (const [roomId, filename] of Object.entries(ROOM_FILES)) {
      if (NEW_ROOM_FILES[roomId]) continue;
      const buf = await readFile(path.join(DIR, '..', 'rooms', filename));
      const mime = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpeg' : 'png';
      roomMap[roomId] = `data:image/${mime};base64,${buf.toString('base64')}`;
    }
  }
  for (const [roomId, filename] of Object.entries(NEW_ROOM_FILES)) {
    const desktop = await readFile(path.join(DIR, '..', 'rooms', filename));
    const mobile = await readFile(path.join(DIR, '..', 'rooms', 'mobile', filename));
    roomMap[roomId] = `data:image/webp;base64,${desktop.toString('base64')}`;
    mobileRoomMap[roomId] = `data:image/webp;base64,${mobile.toString('base64')}`;
    console.log(`已内联桌面和移动端房间素材：${roomId} <- ${filename}`);
  }
  scriptText = scriptText
    .replace('/*__INLINED_ROOM_BGS__*/{}', JSON.stringify(roomMap))
    .replace('/*__INLINED_MOBILE_ROOM_BGS__*/{}', JSON.stringify(mobileRoomMap));
}

if (inlineAll) {
  const assetMap = {};
  for (const [key, filename] of Object.entries(EXTRA_ASSETS)) {
    try {
      const buf = await readFile(path.join(ASSET_DIR, filename));
      assetMap[key] = `data:image/png;base64,${buf.toString('base64')}`;
      console.log(`已内联立绘/CG素材：${key} <- ${filename} (${(buf.length / 1024).toFixed(0)} KB)`);
    } catch {
      // 尚未放置的素材自动跳过
    }
  }
  scriptText = scriptText.replace('/*__INLINED_ASSETS__*/{}', JSON.stringify(assetMap));
}

const payload = {
  type: 'script',
  enabled: true,
  name: '【内测】云端茶话会-Kimi抢先版',
  id: 'c7d41b9e-2f8a-4e11-9a63-88201f4c90b2',
  info: '云端茶话会 v1.2.0-kimi.1（preview-kimi 独立抢先测试版，含 Kimi 与自定义取名）',
  button: {
    enabled: true,
    buttons: [],
  },
  data: {},
  export_with: {
    data: true,
    button: true,
  },
  content: scriptText,
};

const outName = inlineAll ? '【命定核心】云端茶话会-Galgame(含全套内置素材).json'
  : inlineNewRooms ? '【命定核心】云端茶话会-Galgame（内置二楼背景）.json'
    : '【命定核心】云端茶话会-Galgame酒馆助手脚本.json';
const outPath = path.join(DIR, outName);
await writeFile(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(`已生成酒馆助手导入包：${outPath}`);
