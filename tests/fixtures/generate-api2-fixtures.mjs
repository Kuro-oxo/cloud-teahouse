import { deflateSync } from 'node:zlib';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');
const FIXTURE_ROOT = path.join(HERE, 'api2');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function makeSolidPng(width, height, [r, g, b, a = 255]) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const rowSize = 1 + width * 4;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const off = y * rowSize;
    raw[off] = 0;
    for (let x = 0; x < width; x++) {
      const px = off + 1 + x * 4;
      raw[px] = (r + (x % 3)) & 255;
      raw[px + 1] = (g + (y % 3)) & 255;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sliceMp3Frames(buf, maxFrames = 220) {
  let offset = 0;
  if (buf.subarray(0, 3).toString('ascii') === 'ID3' && buf.length >= 10) {
    const tagSize = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    offset = 10 + tagSize;
  }
  const bitratesMpeg1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const sampleRatesMpeg1 = [44100, 48000, 32000, 0];
  while (offset + 4 < buf.length) {
    if (buf[offset] === 0xff && (buf[offset + 1] & 0xe6) === 0xe2) break;
    offset += 1;
  }
  const start = offset;
  let frames = 0;
  while (offset + 4 < buf.length && frames < maxFrames) {
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) break;
    const verBits = (buf[offset + 1] >> 3) & 3;
    const layerBits = (buf[offset + 1] >> 1) & 3;
    const brIdx = (buf[offset + 2] >> 4) & 0xf;
    const srIdx = (buf[offset + 2] >> 2) & 0x3;
    const pad = (buf[offset + 2] >> 1) & 1;
    if (verBits !== 3 || layerBits !== 1) break;
    const br = bitratesMpeg1L3[brIdx] * 1000;
    const sr = sampleRatesMpeg1[srIdx];
    if (!br || !sr) break;
    const frameLen = Math.floor((144 * br) / sr) + pad;
    if (frameLen <= 4 || offset + frameLen > buf.length) break;
    offset += frameLen;
    frames += 1;
  }
  if (frames < 10) {
    throw new Error(`Failed to extract valid MP3 frames (got ${frames})`);
  }
  return buf.subarray(start, offset);
}

await rm(FIXTURE_ROOT, { recursive: true, force: true });
await mkdir(path.join(FIXTURE_ROOT, 'content', 'packs', 'r1001-demo-a', 'assets'), { recursive: true });
await mkdir(path.join(FIXTURE_ROOT, 'content', 'packs', 'r1002-demo-b', 'assets'), { recursive: true });

const realWebp = await readFile(path.join(REPO_ROOT, 'sprites', 'ui', 'fab-orb.webp'));
const workshopMp3 = await readFile(path.join(REPO_ROOT, 'audio', 'workshop.mp3'));
const bedroomMp3 = await readFile(path.join(REPO_ROOT, 'audio', 'bedroom.mp3'));

const bgmA = sliceMp3Frames(workshopMp3, 210);
const bgmB = sliceMp3Frames(bedroomMp3, 240);

const filesA = {
  'content/packs/r1001-demo-a/assets/stairs_2f.png': makeSolidPng(96, 54, [48, 42, 84]),
  'content/packs/r1001-demo-a/assets/stairs_2f_m.png': makeSolidPng(64, 36, [48, 42, 84]),
  'content/packs/r1001-demo-a/assets/winter_garden.png': makeSolidPng(96, 54, [28, 72, 92]),
  'content/packs/r1001-demo-a/assets/winter_garden_m.png': makeSolidPng(64, 36, [28, 72, 92]),
  'content/packs/r1001-demo-a/assets/glm_room.png': makeSolidPng(96, 54, [38, 46, 88]),
  'content/packs/r1001-demo-a/assets/glm_tea_spr.webp': realWebp,
  'content/packs/r1001-demo-a/assets/glm_normal_calm.png': makeSolidPng(48, 64, [95, 165, 245]),
  'content/packs/r1001-demo-a/assets/glm_tea_calm.png': makeSolidPng(48, 64, [130, 110, 235]),
  'content/packs/r1001-demo-a/assets/glm_tea_happy.png': makeSolidPng(48, 64, [180, 125, 250]),
  'content/packs/r1001-demo-a/assets/cg_tea_demo.png': makeSolidPng(96, 54, [215, 165, 95]),
  'content/packs/r1001-demo-a/assets/bgm_2f_demo.mp3': bgmA,
};

const filesB = {
  'content/packs/r1002-demo-b/assets/gm_star_calm.png': makeSolidPng(48, 64, [160, 120, 250]),
  'content/packs/r1002-demo-b/assets/gm_star_excited.png': makeSolidPng(48, 64, [235, 145, 210]),
  'content/packs/r1002-demo-b/assets/gm_star_spr.png': makeSolidPng(40, 56, [185, 145, 255]),
  'content/packs/r1002-demo-b/assets/bgm_winter_b.mp3': bgmB,
};

for (const [rel, data] of Object.entries({ ...filesA, ...filesB })) {
  await writeFile(path.join(FIXTURE_ROOT, ...rel.split('/')), data);
}

const packA = {
  schemaVersion: 1,
  packId: 'cloud-teahouse',
  revision: 'r1001-demo-a',
  minEngineApi: 2,
  description: 'Fixture A: 二楼冬季花园、智谱入住、自定义衣装哥特茶会裙、BGM曲目与稳定选择ID',
  assets: [
    { id: 'bg_stairs', kind: 'background', path: 'content/packs/r1001-demo-a/assets/stairs_2f.png', mobilePath: 'content/packs/r1001-demo-a/assets/stairs_2f_m.png', size: filesA['content/packs/r1001-demo-a/assets/stairs_2f.png'].length, mobileSize: filesA['content/packs/r1001-demo-a/assets/stairs_2f_m.png'].length, w: 96, h: 54, mobileW: 64, mobileH: 36 },
    { id: 'bg_wg', kind: 'background', path: 'content/packs/r1001-demo-a/assets/winter_garden.png', mobilePath: 'content/packs/r1001-demo-a/assets/winter_garden_m.png', size: filesA['content/packs/r1001-demo-a/assets/winter_garden.png'].length, mobileSize: filesA['content/packs/r1001-demo-a/assets/winter_garden_m.png'].length, w: 96, h: 54, mobileW: 64, mobileH: 36 },
    { id: 'bg_glm_room', kind: 'background', path: 'content/packs/r1001-demo-a/assets/glm_room.png', size: filesA['content/packs/r1001-demo-a/assets/glm_room.png'].length },
    { id: 'glm_tea_spr', kind: 'sprite', path: 'content/packs/r1001-demo-a/assets/glm_tea_spr.webp', size: realWebp.length },
    { id: 'glm_normal_calm', kind: 'portrait', path: 'content/packs/r1001-demo-a/assets/glm_normal_calm.png', size: filesA['content/packs/r1001-demo-a/assets/glm_normal_calm.png'].length },
    { id: 'glm_tea_calm', kind: 'portrait', path: 'content/packs/r1001-demo-a/assets/glm_tea_calm.png', size: filesA['content/packs/r1001-demo-a/assets/glm_tea_calm.png'].length },
    { id: 'glm_tea_happy', kind: 'portrait', path: 'content/packs/r1001-demo-a/assets/glm_tea_happy.png', size: filesA['content/packs/r1001-demo-a/assets/glm_tea_happy.png'].length },
    { id: 'cg_tea_demo', kind: 'cg', path: 'content/packs/r1001-demo-a/assets/cg_tea_demo.png', size: filesA['content/packs/r1001-demo-a/assets/cg_tea_demo.png'].length },
    { id: 'bgm_2f_a', kind: 'bgm', path: 'content/packs/r1001-demo-a/assets/bgm_2f_demo.mp3', size: bgmA.length },
  ],
  bgmTracks: [
    { id: 'bgm_2f_demo', title: 'Winter Waltz Demo', assetId: 'bgm_2f_a' },
  ],
  floors: [
    { id: '1f', label: '一楼 · 主居区', order: 1 },
    { id: '2f', label: '二楼 · 观景阁', order: 2 },
  ],
  cgs: [
    { id: 'cg_winter_tea', assetId: 'cg_tea_demo', title: '二楼温室 · 琥珀茶时光' },
  ],
  rooms: [
    {
      id: 'corridor_front',
      exits: [
        { exitId: 'ex_corridor_to_stairs2f', to: 'stairs_2f', label: '上二楼楼梯', dir: 'door', x: 78, y: 42, basis: 'bg' },
      ],
    },
    {
      id: 'stairs_2f',
      name: '二楼楼梯口',
      subtitle: '通往冬季花园与客房',
      floorId: '2f',
      mapOrder: 10,
      layoutRevision: 1,
      bgAssetId: 'bg_stairs',
      bgmTrackId: 'lounge',
      locationAliases: ['二楼楼梯间'],
      exits: [
        { exitId: 'ex_stairs_to_corridor', to: 'corridor_front', label: '下一楼走廊', dir: 'down', x: 18, y: 78, basis: 'bg' },
        { exitId: 'ex_stairs_to_wg', to: 'winter_garden', label: '冬季花园', dir: 'right', x: 82, y: 52, basis: 'bg' },
      ],
      spots: [{ id: 'st2_1', x: 50, y: 76, label: '楼梯扶手旁' }],
    },
    {
      id: 'winter_garden',
      name: '二楼冬季花园',
      subtitle: '云端茶话会 · 观景温室',
      floorId: '2f',
      mapOrder: 20,
      layoutRevision: 1,
      bgAssetId: 'bg_wg',
      bgmTrackId: 'bgm_2f_demo',
      locationAliases: ['冬日花房', '二楼玻璃温室'],
      exits: [
        { exitId: 'ex_wg_to_stairs', to: 'stairs_2f', label: '回楼梯口', dir: 'left', x: 14, y: 72, basis: 'bg' },
        { exitId: 'ex_wg_to_glm', to: 'glm_room', label: '智谱房间', dir: 'door', x: 68, y: 54, basis: 'bg' },
      ],
      spots: [{ id: 'wg_1', x: 46, y: 78, label: '玻璃茶桌前' }],
    },
    {
      id: 'glm_room',
      name: '智谱卧室',
      subtitle: '整齐安静的靛蓝书房兼卧室',
      floorId: '2f',
      mapOrder: 30,
      layoutRevision: 1,
      bgAssetId: 'bg_glm_room',
      bgmTrackId: 'bedroom',
      locationAliases: ['智谱房间', '小谱卧室'],
      exits: [
        { exitId: 'ex_glm_to_wg', to: 'winter_garden', label: '回冬季花园', dir: 'down', x: 20, y: 80, basis: 'bg' },
      ],
      spots: [{ id: 'glm_1', x: 52, y: 76, label: '书桌前' }],
    },
  ],
  characters: [
    {
      id: 'glm',
      name: '智谱',
      realName: 'GLM',
      alias: ['ChatGLM', '小谱'],
      color: '#38bdf8',
      homeRoomId: 'glm_room',
      calmPortraitAssetId: 'glm_normal_calm',
      chibiAssetId: 'glm_tea_spr',
      persona: '严谨又贴心的新住客，喜欢在二楼玻璃花房冲泡琥珀红茶。',
      greeting: '欢迎来到二楼冬季花园，刚泡好一壶暖茶。',
    },
  ],
  costumes: [
    {
      id: 'gothic_tea',
      charId: 'glm',
      label: '哥特茶会裙',
      aliases: ['茶会裙', 'Tea Dress'],
      allowedRoomIds: ['winter_garden', 'glm_room'],
    },
  ],
  encounters: [
    {
      id: 'glm_tea',
      charId: 'glm',
      roomId: 'winter_garden',
      costumeId: 'gothic_tea',
      spriteAssetId: 'glm_tea_spr',
      shortLabel: '花房午茶',
      title: '冬季花园里的午茶时光',
      bubble: '🍵 来杯热茶吗',
      x: 44,
      y: 78,
      scale: 0.9,
    },
  ],
  portraits: [
    { charId: 'glm', costumeId: 'normal', mood: '平静', assetId: 'glm_normal_calm' },
    { charId: 'glm', costumeId: 'gothic_tea', mood: '平静', assetId: 'glm_tea_calm' },
    { charId: 'glm', costumeId: 'gothic_tea', mood: '开心', assetId: 'glm_tea_happy' },
  ],
  scenes: [
    {
      id: 'glm_winter_tea',
      charId: 'glm',
      encounterId: 'glm_tea',
      costumeId: 'gothic_tea',
      userInside: 'any',
      steps: [
        { type: 'narration', text: '二楼冬季花园飘着淡淡红茶清香，智谱正站在茶桌旁等候。', effects: { light: 'evening' } },
        { type: 'line', charId: 'glm', mood: '开心', text: '刚煮好的琥珀红茶，刚好赶上你上来透口气。', effects: { cam: 'close' } },
        { type: 'line', charId: 'glm', mood: '害羞', text: '（若缺害羞图，会自动沿同一回退链落到茶会裙平静立绘）', effects: {} },
        {
          type: 'choice',
          options: [
            { id: 'opt_tea', label: '接过琥珀红茶' },
            { id: 'opt_tour', label: '参观冬季花房' },
          ],
          effects: {},
        },
      ],
      branches: {
        opt_tea: [
          { type: 'line', charId: 'glm', mood: '开心', text: '味道不错吧？这壶茶是我特地在二楼温着的。', effects: { cg: 'cg_winter_tea' } },
          { type: 'narration', text: '茶香与温室灯光交织在一起，十分惬意。', effects: { cg: 'clear' } },
        ],
        opt_tour: [
          { type: 'line', charId: 'glm', mood: '平静', text: '这排玻璃窗可以看到整片云海，傍晚尤其安静。', effects: {} },
        ],
      },
    },
  ],
};

const packB = {
  ...packA,
  revision: 'r1002-demo-b',
  description: 'Fixture B: 累积新增B曲目、winter_garden改版门位(layoutRevision=2)、哈基米星纱礼裙与重排选项',
  assets: [
    ...packA.assets,
    { id: 'gm_star_calm', kind: 'portrait', path: 'content/packs/r1002-demo-b/assets/gm_star_calm.png', size: filesB['content/packs/r1002-demo-b/assets/gm_star_calm.png'].length },
    { id: 'gm_star_excited', kind: 'portrait', path: 'content/packs/r1002-demo-b/assets/gm_star_excited.png', size: filesB['content/packs/r1002-demo-b/assets/gm_star_excited.png'].length },
    { id: 'gm_star_spr', kind: 'sprite', path: 'content/packs/r1002-demo-b/assets/gm_star_spr.png', size: filesB['content/packs/r1002-demo-b/assets/gm_star_spr.png'].length },
    { id: 'bgm_winter_b_mp3', kind: 'bgm', path: 'content/packs/r1002-demo-b/assets/bgm_winter_b.mp3', size: bgmB.length },
  ],
  bgmTracks: [
    ...packA.bgmTracks,
    { id: 'bgm_winter_b', title: 'Frost Nocturne B', assetId: 'bgm_winter_b_mp3' },
  ],
  rooms: packA.rooms.map((rm) => {
    if (rm.id !== 'winter_garden') return rm;
    return {
      ...rm,
      layoutRevision: 2,
      bgmTrackId: 'bgm_winter_b',
      exits: [
        { exitId: 'ex_wg_to_stairs', to: 'stairs_2f', label: '回楼梯口', dir: 'left', x: 14, y: 72, basis: 'bg' },
        { exitId: 'ex_wg_to_glm', to: 'glm_room', label: '智谱房间(改版)', dir: 'door', x: 24, y: 58, basis: 'bg' },
      ],
    };
  }),
  costumes: [
    ...packA.costumes,
    {
      id: 'starlight_dress',
      charId: 'gemini',
      label: '星纱礼裙',
      aliases: ['星纱裙'],
    },
  ],
  encounters: [
    ...packA.encounters,
    {
      id: 'gm_garden_star',
      charId: 'gemini',
      roomId: 'winter_garden',
      costumeId: 'starlight_dress',
      spriteAssetId: 'gm_star_spr',
      shortLabel: '花房赏星',
      title: '在二楼冬季花园试穿星纱礼裙',
      bubble: '✨ 快看新裙子',
      x: 72,
      y: 78,
      scale: 0.9,
    },
  ],
  portraits: [
    ...packA.portraits,
    { charId: 'gemini', costumeId: 'starlight_dress', mood: '平静', assetId: 'gm_star_calm' },
    { charId: 'gemini', costumeId: 'starlight_dress', mood: '兴奋', assetId: 'gm_star_excited' },
  ],
  scenes: [
    {
      ...packA.scenes[0],
      bgmTrackId: 'bgm_winter_b',
      steps: [
        ...packA.scenes[0].steps.slice(0, 3),
        {
          type: 'choice',
          options: [
            { id: 'opt_tour', label: '在温室四处逛逛' },
            { id: 'opt_tea', label: '坐下细品琥珀茶' },
          ],
          effects: {},
        },
      ],
    },
    {
      id: 'gm_garden_star_scene',
      charId: 'gemini',
      encounterId: 'gm_garden_star',
      costumeId: 'starlight_dress',
      bgmTrackId: 'bgm_2f_demo',
      userInside: 'any',
      steps: [
        { type: 'line', charId: 'gemini', mood: '兴奋', text: '快看我换上的星纱礼裙！连背景音乐都切过来了！', effects: { cam: 'close' } },
        { type: 'line', charId: 'gemini', mood: '平静', text: '好啦，把曲子切回房间原本那首继续逛吧。', effects: { bgmTrackId: 'room' } },
      ],
      branches: {},
    },
  ],
};

await writeFile(path.join(FIXTURE_ROOT, 'content', 'packs', 'r1001-demo-a', 'pack.json'), JSON.stringify(packA, null, 2) + '\n', 'utf8');
await writeFile(path.join(FIXTURE_ROOT, 'content', 'packs', 'r1002-demo-b', 'pack.json'), JSON.stringify(packB, null, 2) + '\n', 'utf8');

const channelV2 = {
  schemaVersion: 1,
  packId: 'cloud-teahouse',
  revision: 'r1002-demo-b',
  minEngineApi: 2,
  packPath: 'content/packs/r1002-demo-b/pack.json',
  revisions: [
    { revision: 'r1002-demo-b', label: 'Fixture B · 星纱礼裙与二楼曲目', minEngineApi: 2, packPath: 'content/packs/r1002-demo-b/pack.json' },
    { revision: 'r1001-demo-a', label: 'Fixture A · 二楼花园与智谱入住', minEngineApi: 2, packPath: 'content/packs/r1001-demo-a/pack.json' },
  ],
};

await writeFile(path.join(FIXTURE_ROOT, 'content', 'channel-v2.json'), JSON.stringify(channelV2, null, 2) + '\n', 'utf8');
console.log('Generated unpublished API 2 fixtures A & B at:', FIXTURE_ROOT);
