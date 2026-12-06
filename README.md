# 云端茶话会 · 基础素材与入口仓库

为「云端茶话会」SillyTavern 轻量入口脚本提供的远程素材仓库。玩家只需导入轻量版酒馆助手脚本，按需通过 `manifest.json` 运行时索引加载场景与角色立绘，无需在本地下载整套图库。

## 仓库内容

- `rooms/`：**10 张** 原分辨率高质量 WebP 背景；`rooms/mobile/` 为同构图、最长边 1440 px 的手机版本。旧 PNG 保留，仅供旧入口兼容及 WebP 加载失败时回退。
- `sprites/`：**104 张** 角色立绘与情绪差分（已全部转为 `.webp` 压缩体积）
  - `encounters/{ds,gemini,gpt,claude}/`：各房间日常偶遇全身立绘
  - `gemini-bust/`：哈基米 8 套透明半身情绪差分
  - `半身立绘/{ds,gemini,gpt,claude}/{常服,睡衣}/`：半身立绘表情包（常服 / 睡衣）
- `script/`：酒馆助手轻量入口脚本与源码
  - `【命定核心】云端茶话会-Galgame酒馆助手脚本.json`（可直接导入酒馆助手）
  - `lounge-galgame.js` / `pack-tavern-json.mjs` / `preview.html` / `mobile-preview.html`
- `manifest.json`：全量运行时资产索引（路径、源文件名、格式、字节大小、分辨率）；新增或调整图片路径后脚本可直接按清单热更新

## 玩家快速使用

1. 下载 [`script/【命定核心】云端茶话会-Galgame酒馆助手脚本.json`](./script/%E3%80%90%E5%91%BD%E5%AE%9A%E6%A0%B8%E5%BF%83%E3%80%91%E4%BA%91%E7%AB%AF%E8%8C%B6%E8%AF%9D%E4%BC%9A-Galgame%E9%85%92%E9%A6%86%E5%8A%A9%E6%89%8B%E8%84%9A%E6%9C%AC.json) 并导入 SillyTavern 的 **酒馆助手 -> 脚本**。
2. 正常推进主剧情时，脚本会自动提示主回复在末尾附带隐藏小剧场尾块；点右下角 `🏠 云端茶话会` 进屋点击角色即可零等待读缓存播放（未附带尾块时直接播本地预设，不补发额外 API 请求；遇紧张场景不强切，点 **「留待休息」** 锁定后不会被后续新回复覆盖）。
3. 如国内访问 `raw.githubusercontent.com` 较慢，点击右上角 `⚙ 设置`，在 **「快捷填入国内/官方地址」** 中选择 `ghfast.top` 或 `gh-proxy.com` 镜像并保存即可。
4. 可选扩展素材库**默认关闭**（远程与本地模式均受控）；如已按个人偏好配置扩展包，可在 `⚙ 设置` 中手动勾选启用并保存。

## 手机比例预览

在仓库根目录运行 `python -m http.server 5186 --bind 127.0.0.1`，再打开 <http://127.0.0.1:5186/script/mobile-preview.html>。可切换 375×667、390×844、400×890（横屏 890×400）、430×932 和横屏，也可按本机尺寸打开。预览使用本地 WebP 和预设演出，不联系模型。正式入口不显示摆位、坐标、手动刷新和角色展示模式；这些仅在预览勾选「开发工具」后显示。

重新生成背景可运行 `python script/compress-rooms.py`（需 Pillow）。桌面原尺寸用质量 96，手机用质量 94；不裁构图。发布时同时更新 `rooms/` 和 [资源清单](<manifest.json>)。

## 配套扩展仓库

- 可选的附加场景立绘与扩展差分存放在独立仓库：[Kuro-oxo/cloud-teahouse-dlc](https://github.com/Kuro-oxo/cloud-teahouse-dlc)，与主仓库分离，默认不加载。

## 协作者

- **OpenAI ChatGPT（AI 协助）**：协助优化房间背景加载、搭建手机比例预览，并整理内容热更新与旧版兼容方案。

## 仓库可见性说明

- 本仓库需保持 **Public（公开）**，酒馆前端与镜像节点才能通过 Raw URL 直接免鉴权加载图片。
- 当前主仓库总大小约 **60 MB**（已超过 jsDelivr 单包 50 MB 软上限），因此轻量脚本默认直连 `raw.githubusercontent.com`（及 `ghfast.top` / `gh-proxy.com` 镜像）而非 jsDelivr。
