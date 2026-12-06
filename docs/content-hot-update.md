# 云端茶话会 · 内容热更新维护与玩家切版本指南

本仓库采用 **「不可变内容包 + 频道索引 + 版本号直切」** 协议（`ENGINE_API = 1`、`schemaVersion = 1`）。玩家只需导入一次支持热更新的酒馆助手脚本 JSON，后续更新固定预设剧本、新增或替换立绘/公开 CG/BGM、以及按既有规则入住第 5 位及后续 AI 娘，均只需推送纯 JSON 数据与素材文件，**无需重新导入脚本，也不下载执行任何远端 JS**。

## 1. 玩家如何通过更改版本号热更新或回滚

打开公寓右上角 **「⚙ 设置」 → 「0. 轻量远程素材源 / 内容热更」**：

1. **默认模式（跟随最新）**：版本号输入框留空（或选 `跟随最新（自动）`），脚本会通过 `content/channel.json` 自动拉取最新已验证版本。
2. **手动改版本号热更 / 回滚**：
   - 可以从「快速选择已发布版本号」下拉列表选择，或在「手动输入版本号」框里直接输入目标版本号（如 `r0001`、`r0002`）后点击 **「🔄 应用版本 / 检查热更」**。
   - 即使 `channel.json` 尚未切换，也可直接拉取 `content/packs/<版本号>/pack.json` 验证生效；输入旧版本号可一键无损回滚。
   - 若填写的版本号不存在、校验失败或需要新版入口脚本（`minEngineApi > ENGINE_API`），客户端会保留当前已生效的 `lastKnownGood` 快照或内置版本，不会出现半旧半新或卡死。
3. **安全切换边界**：
   - 若正在播放某段小剧场时后台完成了版本拉取，当前正在看的段落与「留待休息」已锁定段落不会被中途打断，新版本会在本段结束或下次打开茶话会时自动原子生效。

## 2. 目录结构与兼容边界

```text
manifest.json                     # 保留给旧版入口（如 a79200c）使用，不删旧路径/旧文件
content/
  channel.json                    # 唯一可变入口：指向当前默认 revision 及可选 revisions[] 列表
  packs/
    r0001/
      pack.json                   # 不可变快照；发布后绝不原地覆写
    r0002/
      pack.json                   # 新版本快照
```

- **旧版兼容**：根目录 `manifest.json`、老 PNG/WebP 与既有资产路径保持不动，旧版客户端不会请求 `content/channel.json`，继续正常运行。
- **SFW / DLC 隔离**：
  - 主库（`cloud-teahouse`）发布的 `cgs[]` 属于公开全年龄 CG，即使玩家关闭 DLC 开关也能正常播放。
  - 主库内容包严禁出现 `裸体` 衣装或引用 DLC CG，否则会被本地校验器与客户端同时拒绝。
  - 当玩家关闭 DLC 开关时，客户端不会向 DLC 仓库发起任何清单、内容包、图片或音频请求。

## 3. 发布新内容版本的标准流程

> 切记遵循 **「先发不可变素材与新包 → 本地校验 → 最后更新 `channel.json`」** 的顺序，避免 GitHub Raw 与镜像缓存不同步时出现 404。

1. **新增素材文件**（放在新路径，不覆盖旧版本正在引用的路径）。
2. **新建不可变内容包** `content/packs/<新版本号>/pack.json`（如 `r0002`）：
   - 包头：`schemaVersion: 1`、`packId: "cloud-teahouse"`、`revision: "r0002"`、`minEngineApi: 1`。
   - `assets[]`：声明本包用到的相对路径素材（`kind` 仅允许 `background | sprite | portrait | cg | bgm`，禁止 `..`、绝对路径或外部 URL）。
   - `cgs[]` / `portraits[]` / `scenes[]`：通过 `assetId` 引用；`scenes[]` 仅作用于明确绑定的 `encounterId` 或房间，不会误盖其他旧刷点。
   - **新 AI 娘入住**：在包内补充 `characters[]`、`encounters[]`、`portraits[]`（以及可选 `rooms[]` 与 `returnExits[]`）；超过 4 位入住角色时，每轮仍按 4 人上限公平轮换出场并进入主回复尾块候选，无需改动脚本代码。
3. **运行本地全量校验**：
   ```powershell
   node --check script/lounge-galgame.js
   node script/verify-room-assets.mjs
   node script/verify-content-packs.mjs
   ```
4. **先推送素材与 `content/packs/<新版本号>/pack.json`**（此时内测玩家已可在设置里手动填 `<新版本号>` 抢先体验）。
5. **确认无误后，再更新 `content/channel.json`** 的 `revision`、`packPath` 与 `revisions[]` 并推送，全量玩家即会自动跟进。

## 4. 回滚与能力升级

- **内容回滚**：只需将 `content/channel.json` 的 `revision` 和 `packPath` 改回上一个已验证包（如 `r0001`），不要删除或强推历史文件。
- **入口能力升级**：若未来新增了新的镜头/演出指令、宿主能力或页面结构，属于升级入口脚本，需递增脚本中的 `ENGINE_API`；依赖新能力的内容包须将 `minEngineApi` 设为对应版本，旧入口会自动拒绝该新包并稳态停留在上一个可用版本。
