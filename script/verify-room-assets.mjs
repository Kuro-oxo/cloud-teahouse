import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const file = (path) => new URL(path, import.meta.url);
const manifest = JSON.parse(await readFile(file('../manifest.json'), 'utf8'));
const script = await readFile(file('./lounge-galgame.js'), 'utf8');
const payload = JSON.parse(await readFile(file('./【命定核心】云端茶话会-Galgame酒馆助手脚本.json'), 'utf8'));
assert.equal(payload.type, 'script');
assert.equal(payload.content, script);
new Function(script);
assert(!/data:image\/[\w.+-]+;base64,/.test(script));
const rooms = manifest.assets.filter((asset) => asset.path.startsWith('rooms/'));
const embeddedTuples = [...script.matchAll(/^\s*\["rooms\/[^\n]+?\],\s*$/gm)];
assert.equal(rooms.length, embeddedTuples.length);
for (const room of rooms) {
  const { path, mobilePath, source, w, h, mobileW, mobileH } = room;
  assert(path.endsWith('.webp') && mobilePath.startsWith('rooms/mobile/'));
  assert(Math.abs(w / h - mobileW / mobileH) < 0.01 && mobileW <= 1440);
  assert(script.includes(JSON.stringify([path, source, mobilePath])), `Missing embedded room entry for ${path}`);
  assert((await stat(file(`../rooms/${source}`))).isFile());
  for (const [asset, size] of [[path, room.size], [mobilePath, room.mobileSize]]) {
    const bytes = await readFile(file(`../${asset}`));
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP');
    assert.equal(bytes.length, size);
  }
}
if (process.argv.includes('--inline-new-rooms')) {
  const inline = JSON.parse(await readFile(file('./【命定核心】云端茶话会-Galgame（内置二楼背景）.json'), 'utf8'));
  assert.equal(inline.id, payload.id);
  new Function(inline.content);
  for (const [constant, marker, mobile] of [
    ['INLINED_ROOM_BGS', '__INLINED_ROOM_BGS__', false],
    ['INLINED_MOBILE_ROOM_BGS', '__INLINED_MOBILE_ROOM_BGS__', true],
  ]) {
    const map = JSON.parse(inline.content.match(new RegExp(`^  const ${constant} = (.+);$`, 'm'))[1]);
    const filenames = { corridor_back: '走廊后段-楼梯版', stairs_2f: '二楼楼梯口', corridor_2f: '二楼走廊', glm_room: '智谱卧室', kimi_room: 'Kimi卧室' };
    assert.deepEqual(Object.keys(map).sort(), Object.keys(filenames).sort());
    for (const [id, stem] of Object.entries(filenames)) {
      const bytes = await readFile(file(`../rooms/${mobile ? 'mobile/' : ''}${stem}.webp`));
      assert.equal(map[id], `data:image/webp;base64,${bytes.toString('base64')}`);
    }
    inline.content = inline.content.replace(`const ${constant} = ${JSON.stringify(map)};`, `const ${constant} = /*${marker}*/{};`);
  }
  assert.equal(inline.content, script);
}
console.log(`Verified ${rooms.length} desktop/mobile backgrounds, PNG fallbacks and import package(s).`);
