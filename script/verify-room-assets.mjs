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
assert.equal(rooms.length, 10);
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
console.log('Ten desktop/mobile backgrounds, PNG fallback, and import package verified.');
