# AGY Notes & Highlighter (macOS)

`v0.0.2` · `macOS` · `Antigravity 2.0` · `Zero Dependencies` · `MIT License`

专为 **Google Antigravity (AGY 2.0) macOS 本地桌面客户端** 打造的轻量级**划词高亮、自定义色卡、行内想法备注与侧栏时间轴**插件。支持**主对话流 + 右侧 `Side Question` 侧边对话 + Artifact 文档面板**多栏高亮，零第三方依赖，不修改客户端安装包，支持随时一键热卸载、零残留。

![效果预览](assets/preview.png)

---

## 核心功能

* **多面板全文支持**：同时支持在 **AGY 主对话流**、**右侧 `Side Question` 侧边对话** 与 **Artifact / Markdown 文档面板** 中划词高亮与做笔记，独立滚动裁剪互不串位。
* **划词即刻上色**：划选文字弹出悬浮状态栏，**单击颜色圆点即刻完成高亮并收起**（自动避让 AGY 原生 `Quote / Side Question` 及 `agy-bookmarks` 等插件浮条，100% 无冲突共存）。
* **4 种高亮形态**：状态栏直接集成 **`全`（全覆盖）/ `半`（约 2/3 半覆盖）/ `线`（下划线）/ `字`（仅文字）** 四种形态实时预览与切换。
* **单击高亮处补写备注**：需要记想法、换颜色/形态或删除时，直接**单击正文里已高亮的文字**即可唤出完整编辑卡片。
* **自定义 `#HEX` 色卡实时变换**：点击 `⚙️` 可自由输入任意 `#HEX` 色号、增删与排序色卡，页面内同色卡高亮**实时全局变色**。
* **右侧彩色时间轴 & 笔记抽屉（`⌘ + Shift + L`）**：窗口右边缘按比例显示彩色时间轴节点；抽屉默认置顶当前画面最新标注，支持按**主对话 / 各侧边对话框名称 / 文档**分组折叠浏览与筛选，并自动按对话框分组同步到本地 JSON 与 Markdown 文件。
* **免重启直连动态端口 & 一键热卸载**：自动识别 `DevToolsActivePort`（兼容 `--remote-debugging-port=0`）；关闭 AGY 后后台守护自动退出。

---

## 快速使用

### 1. 下载与启动

```bash
git clone https://github.com/yangyixin173/agy-notes-plugin.git
cd agy-notes-plugin
xattr -cr .            # 首次下载解除 macOS 隔离属性提示
open AGY-Notes.app     # 或在访达中直接双击 AGY-Notes.app
```

> * 若你平时已通过 `--remote-debugging-port=0`（如 `Antigravity-CDP`）打开 Antigravity，**无需重启软件**，双击 `AGY-Notes.app` 即可秒级注入生效；
> * 若尚未开启调试端口，启动器会提示自动以调试端口模式平滑重启启用。看到窗口右上角出现 **`📒 笔记`** 即代表启用成功。

### 2. 常用操作与快捷键

| 操作 | 方式 |
| --- | --- |
| 一键高亮 | 划选文字 → 在状态栏点击色点（或按 `⌥ + 1~9`） |
| 切换高亮形态 | 在划词状态栏点击 `全` / `半` / `线` / `字` |
| 添加/编辑备注或删除 | 单击正文中**已高亮的文字**（或划词后按 `⌘ + Shift + N`） |
| 自定义 `#HEX` 色卡 | 点击状态栏或抽屉上的 `⚙️` |
| 打开/收起笔记抽屉 | 点击右上角 `📒 笔记`（可上下拖动位置）或按 `⌘ + Shift + L` |

*注：所有个人高亮、笔记与自定义色卡仅保存在本地 `data/` 目录下（已被 `.gitignore` 排除，不会上传网络）。*

### 3. 一键彻底卸载

在访达中双击目录内的 **`一键彻底卸载.command`**：
* **无需重启 Antigravity**，立即从当前窗口实时剥离本插件的全部图层、面板、样式及 `localStorage` 缓存（不影响其他已安装的 AGY 插件），并停止后台进程；
* 弹窗支持选择 **「仅停用 / 备份 Markdown 笔记后删除插件 / 彻底全删不留痕迹」**。

---

## 初衷与背景

平时在浏览器网页端习惯使用 Timeline 类扩展（[chatgpt-gemini-timeline](https://github.com/houyanchao/chatgpt-gemini-timeline)）在长对话里做重点高亮、随手批注与时间轴回溯；但切到本地桌面软件（Antigravity / Codex）后，浏览器插件无法在客户端内加载使用。

结合个人的日常阅读与笔记习惯，针对 AGY 本地客户端环境开发了轻量插件，把最顺手的自定义色卡、半覆盖马克笔和行内备注带进本地软件。（本项目代码基于本地 CDP 调试协议与原生 `CSS Custom Highlight API` 编写。）

---

## 版本记录

当前版本：**`v0.0.2`**（详见 [CHANGELOG.md](CHANGELOG.md)）。

## License

[MIT](LICENSE)
