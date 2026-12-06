# 云端茶话会 · 全年龄基础素材库（SFW）

为「云端茶话会」SillyTavern 轻量入口脚本提供的远程素材仓库。玩家只需导入约 **237 KB** 的酒馆助手脚本，按需通过 `manifest.json` 运行时索引加载场景与角色立绘，无需在本地下载整套图库。

## 仓库内容

- `rooms/`：**10 张** 公寓房间场景背景图（保留 `.png` 原画质）
- `sprites/`：**104 张** 全年龄角色立绘与差分（已全部转为 `.webp` 压缩体积）
  - `encounters/{ds,gemini,gpt,claude}/`：各房间偶遇全身立绘
  - `gemini-bust/`：哈基米 8 套透明半身情绪差分
  - `半身立绘/{ds,gemini,gpt,claude}/{常服,睡衣}/`：半身立绘表情包（常服 / 睡衣）
- `script/`：酒馆助手轻量入口脚本与源码
  - `【命定核心】云端茶话会-Galgame酒馆助手脚本.json`（可直接导入酒馆助手）
  - `lounge-galgame.js` / `pack-tavern-json.mjs` / `preview.html`
- `manifest.json`：全量运行时资产索引（路径、源文件名、格式、字节大小、分辨率）；新增或调整图片路径后脚本可直接按清单热更新

## 玩家快速使用

1. 下载 [`script/【命定核心】云端茶话会-Galgame酒馆助手脚本.json`](./script/%E3%80%90%E5%91%BD%E5%AE%9A%E6%A0%B8%E5%BF%83%E3%80%91%E4%BA%91%E7%AB%AF%E8%8C%B6%E8%AF%9D%E4%BC%9A-Galgame%E9%85%92%E9%A6%86%E5%8A%A9%E6%89%8B%E8%84%9A%E6%9C%AC.json) 并导入 SillyTavern 的 **酒馆助手 -> 脚本**。
2. 正常推进主剧情时，脚本会自动提示主回复在末尾附带隐藏小剧场尾块；点右下角 `🏠 云端茶话会` 进屋点击角色即可零等待读缓存播放（未附带尾块时直接播本地预设，不补发额外 API 请求；遇紧张场景不强切，点 **「⏳ 留待休息」** 锁定后不会被后续新回复覆盖）。
3. 如国内访问 `raw.githubusercontent.com` 较慢，点击右上角 `⚙ 设置 / 素材`，在 **「快捷填入国内/官方地址」** 中选择 `ghfast.top` 或 `gh-proxy.com` 镜像并保存即可。
4. 18+ NSFW 扩展素材库（DLC）**默认关闭**（远程与本地模式均受控）；如需体验沐浴差分与事件 CG，请在 `⚙ 设置 / 素材` 手动勾选 **「启用 NSFW 扩展素材库」** 并保存。

## 配套扩展仓库（NSFW DLC）

- 18+ 沐浴偶遇立绘、大肥鱼浴室半身差分、全屏事件 CG 与裸体半身立绘已拆分为独立扩展库：[Kuro-oxo/cloud-teahouse-dlc](https://github.com/Kuro-oxo/cloud-teahouse-dlc)

## 仓库可见性说明

- 本仓库需保持 **Public（公开）**，酒馆前端与镜像节点才能通过 Raw URL 直接免鉴权加载图片。
- 当前主仓库总大小约 **52 MB**（已超过 jsDelivr 单包 50 MB 软上限），因此轻量脚本默认直连 `raw.githubusercontent.com`（及 `ghfast.top` / `gh-proxy.com` 镜像）而非 jsDelivr。
