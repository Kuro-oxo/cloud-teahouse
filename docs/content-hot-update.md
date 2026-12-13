# 云端茶话会 · 内容热更新协议与维护指南（API 2）

本仓库采用 **「不可变内容包 + 双频道兼容索引（v2/v1）+ 能力门控 + 版本号直切」** 协议（当前脚本能力 `ENGINE_API = 2`、`schemaVersion = 1`）。玩家导入一次酒馆助手脚本 JSON 后，后续扩展多楼层房间、入住新 AI 娘、新增/重命名衣装与立绘差分、添加新 BGM 曲目、发布带稳定分支选项的预设剧本，均只需更新纯 JSON 数据包与对应纯媒体文件（WebP/PNG/JPG/MP3/WAV/OGG/M4A），**无需重导脚本，也绝不下载执行任何远端 JS / HTML / CSS**。

---

## 1. 频道索引协商与能力门控（`channel-v2.json` 与 `channel.json`）

```text
manifest.json                     # 保留给旧版入口使用，不动既有路径
content/
  channel.json                    # API 1 入口：只指向 minEngineApi <= 1 的兼容版本（如 r0002），供 v1.0.0~v1.0.1 旧脚本自动更新
  channel-v2.json                 # API 2 入口：指向按 vx.x.x 命名的累积包（如 v1.0.2），并携带完整 revisions[] 供降级与向后回滚
  packs/
    r0001/pack.json               # 不可变历史快照（API 1）
    r0002/pack.json               # 不可变历史快照（API 1）
    v1.0.2/pack.json              # 不可变语义化版本快照（API 2）
```

### API 2 客户端协商顺序

1. **优先请求 `content/channel-v2.json`**（仅当未发布即返回 HTTP `404`/`410` 时，才静默回退到 `content/channel.json`）。
2. 若 `channel-v2.json` 返回非 404 错误（如网络超时、500、代理误返回 HTML 页、JSON 损坏或字段非法），**禁止回退到 `channel.json`**，客户端保持当前已生效的 `lastKnownGood` 并明确上报错误。
3. 若 `channel-v2.json` 根节点 `minEngineApi > ENGINE_API`（例如未来 API 3 新包已发布，当前仍是 API 2 脚本）：自动从 `revisions[]` 中选择**最新的且 `minEngineApi <= ENGINE_API` 的兼容版本**（即“可用最新版”），提示用户如需最新版可升级脚本。
4. 若同时启用了 DLC，客户端会在取得主库候选包之后，**基于更新后的主库上下文重校 DLC 包（包含新增房间、角色、衣装、曲目、楼层、CG）再做原子提交**；若开启了对话或暂存更新，则在退出剧情窗口时原子切换。
5. 所有缓存键（Manifest 缓存、`localStorage` 快照、`IndexedDB` 媒体缓存）均按规整化后的源地址或官方仓库逻辑命名空间 (`gh:sfw` / `gh:dlc`) 严格隔离，切换镜像或测试源绝不串用旧快照或触发虚假尺寸校验失败。

---

## 2. API 2 内容包新增数据结构（全部纯数据声明）

除 API 1 已有的 `assets` / `cgs` / `rooms` / `characters` / `encounters` / `portraits` / `scenes` 外，API 2 新增与扩展字段如下（共享唯一校验器：`script/content-pack-validator.mjs`）：

### 2.1 `bgmTracks[]` 与房间/剧情 BGM

```json5
bgmTracks: [
  { id: "bgm_2f_demo", title: "Winter Waltz", assetId: "bgm_2f" }
],
rooms: [
  { id: "winter_garden", bgmTrackId: "bgm_2f_demo", ... }
],
scenes: [
  {
    id: "glm_winter_tea",
    bgmTrackId: "bgm_winter_b", // 可选：进入剧本切换专属曲目；退出或 step effects.bgmTrackId="room" 时恢复房间曲目
    ...
  }
]
```

- 与房间相邻但共享同一 `bgmTrackId`（以及对话切入、房间内换表情）保持**连续不打断**。
- `step.effects.bgmTrackId` 可设为已注册的 `trackId`，或 `"room"` / `"reset"` / `"clear"` 恢复当前房间 BGM。

### 2.2 `floors[]`、别名、门坐标版本（`layoutRevision` & `exitId`）

```json5
floors: [
  { id: "1f", label: "一楼 · 主居区", order: 1 },
  { id: "2f", label: "二楼 · 观景阁", order: 2 }
],
rooms: [
  {
    id: "winter_garden",
    floorId: "2f",
    mapOrder: 20,
    layoutRevision: 2, // 仅当该房构图变化导致门位置调整时+1；只失效该房的门校准缓存，其它房间保留不动
    locationAliases: ["冬日花房", "玻璃温室"], // 供 detectUserInTeahouse 识别地点与进退叙事
    exits: [
      { exitId: "to_glm_room", to: "glm_room", label: "智谱房间", dir: "door", x: 72, y: 54, basis: "bg" }
    ]
  }
]
```

- `validateContentPack` 与 `verify-content-packs.mjs` 均会执行**真实连通性 BFS 校验**：从 `living_room` 出发必须沿着 `exits[]` / `returnExits[]` 真正可达每一个新增房间，禁止存在孤立房间。
- 底部导航自动按 `floors[]` 分组并默认展开当前所在楼层，避免房间增多后横排挤压。

### 2.3 `costumes[]`（衣装统一映射与回退链）

```json5
costumes: [
  {
    id: "gothic_tea",
    charId: "glm",
    label: "哥特茶会裙",
    aliases: ["哥特茶会", "Tea Dress"],
    allowedRoomIds: ["winter_garden", "glm_room"] // 可选限制房间
  }
]
```

- 每个新声明的 `costumes[]` 至少需配合自带一张 `mood: "平静"` 的 `portraits[]` 差分；内置衣装 ID 统一归一为 `normal`（常服）、`sleepwear`（睡衣）、`nude`（裸体，严格仅限 DLC 开关开启时可访问）。
- 运行时立绘解析、预缓存、`img.onerror` 运行时 404 回退严格遵守统一回退链：
  `目标衣装+目标情绪 -> 同衣装「平静」-> 常服+目标情绪 -> 常服「平静」-> 内置兜底`。

### 2.4 `scenes[]` 稳定分支 ID（`{ id, label }`）

```json5
steps: [
  {
    type: "choice",
    options: [
      { id: "opt_accept", label: "接过暖茶细细品尝" },
      { id: "opt_ask", label: "打听花房的秘密" }
    ]
  }
],
branches: {
  "opt_accept": [ ... ],
  "opt_ask": [ ... ]
}
```

- 校验器严格检查悬空分支键、重复匹配同一选项、以及使用 `{ id, label }` 对象选项时是否完整覆盖全部分支（除非显式设置 `fallbackToBuiltin: true`）。旧版字符串数组或按文本/序号匹配保持向后兼容。

---

## 3. 「留待休息」跨版本保护与「往期」5 层回放

- **「留待休息」**：锁定时保存 `steps`、`branches`、`frozenCgs`、`frozenPortraits`、`costumeId`、`frozenTrack`、`charName`、`roomName`、`revision`。升级/回滚版本后优先从冻结快照恢复；若目标房间或角色在新版本下已消失，玩家可通过顶部状态胶囊旁的 **「往期」** 入口以**降级续看**方式读完并正常解除锁定。
- **「往期」历史小剧场**：主楼层出现小剧场尾块时自动去重收录最近 5 层（含 Swipe 切换覆盖与初打开回填），点击即可只读回放（不修改当前轮次已互动状态、`placements` 或 `deferredRest`），同时严格服从当前 DLC 开关过滤。

---

## 4. 玩家与作者操作指南

- **玩家切换/回滚**：右上角 `⚙ 设置` 中可分别查看并指定/重置**主库与 DLC 的目标版本号**；设置面板即时显示 `请求版本 / 生效版本 / 待生效版本 / 频道版本(v2/v1) / 错误信息`。
- **作者试演预览（仅开发/预览模式）**：支持 URL 参数或设置面板填入 `author_room` / `author_encounter` / `author_preset`，不影响正常玩家的 `留待休息 -> 兼容尾块 -> 远程预设 -> 内置本地预设` 播放顺序。
- **不可变发布顺序（务必遵守）**：
  1. 新增媒体资源放到新路径（不原地覆盖旧版本资产）；
  2. 新建累积全量不可变快照 `content/packs/<version>/pack.json`（按 `vx.x.x` 语义化版本递增，历史版本可随时被玩家手动指定或回滚）；
  3. 运行本地全量构建与校验：
     ```powershell
     node script/pack-tavern-json.mjs
     node --check script/lounge-galgame.js
     node script/verify-room-assets.mjs
     node script/verify-content-packs.mjs
     node --test tests/api2-regression.test.mjs
     ```
  4. 推送媒体素材与 `content/packs/<revision>/pack.json`；
  5. 最后更新 `content/channel-v2.json`（及需保持 API 1 兼容的 `content/channel.json`）。
