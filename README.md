# 墨织 InkWeave

**本地优先的中文长篇小说创作中枢 · A local-first studio for writing long-form Chinese fiction.**

[中文](#中文) · [English](#english) · [构建打包](#构建打包--build) · [MIT](LICENSE)

![墨织三栏写作界面](docs/screenshot.png)

---

## 中文

把 GitHub 上开源 AI 写作项目里真正管用的机制——世界书、人物卡、伏笔台账、分层章纲、上下文预算——整合成一个打开就能写、零依赖、数据不出本机的软件。

它不是「输入一句话，吐出一整本小说」的黑盒。长篇写作真正的故障点只有四个，墨织逐条给出可操作的抓手：

| 长篇故障 | 墨织的解法 | 借鉴来源 |
|---|---|---|
| 写着写着忘了设定 | 世界书：常驻规则 + 关键词命中注入，命中什么看得见 | SillyTavern World Info、KoboldAI |
| 人物说话不像人、动机漂移 | 人物卡：口吻、目标、秘密、弧光；关系结构化后可生成关系图 | Character Card、AI_NovelGenerator |
| 伏笔埋了收不回 | 伏笔台账：计划 → 已埋设 → 已回收 / 已废弃，配时间线与逾期提醒 | inkos、goink、MuMuAINovel |
| 上下文爆窗、费用失控 | 按优先级装配上下文 + 字符预算 + 装配预览 + 章节摘要滚动压缩 | ainovel-cli、Re3、text-generation-webui |

一句话：**AI 补位，作者掌舵；上下文可见、可改、可省。**

### 功能

**写作与资料**
- 三栏工作台：目录 / 编辑器 / 右栏（素材、AI、版本），桌面三栏、手机抽屉、平板自适应
- 书籍分批续传合并：分批导入同一本书（例如每次 500 章）时自动识别同名书，可并入原书并跳过重复章节；书架卡片也有「续传」入口
- 章节识别增强：支持【000】编号、序章 / 楔子 / 番外 / 尾声 / 卷 N / Chapter N；章节数不对可一键重新识别或自定义分章正则；超长章自动按段落细分，阅读不再一次渲染几十万字
- 素材台（`Alt+Q`）：与写作页等大的对开面板，左边写、右边翻，边写边查；「读书」页签只留正文，点按唤出章节栏，**每本书记住读到哪一章哪一处**
- 一键整理排版：段首空两格、段落间空行归一、去首尾空白，「第 X 章」等标题行自动不缩进；可只整理选中部分，应用前自动存版本
- 改名入口：顶栏「✎」改作品名 / 类型 / 简介 / 目标，目录每行「✎」改章节名，书库目录与书架也能改章节名、书名、作者、封面
- 书籍信息编辑与全文索引：大书库后台建索引，总命中数精确；正文全局查找替换（改人名、统一术语，可撤销）
- 阅读器长章懒渲染与分页模式：上千段的长章滚动不卡，分页记住每章页码
- 书库 + 沉浸阅读器：导入 TXT（自动识别 GBK / GB18030 / UTF-8 / UTF-16）、《龙蛇演义》级大文件分章
- 素材全文搜索：关键词命中高亮、跳转到书内位置、可把段落一键送进正文
- 世界书 / 人物卡 / 伏笔台账 / 分层章纲 / 时间线，全部结构化保存
- 章节版本历史、AI 插入前自动备份、多候选左右切换
- 沉浸模式：写作与阅读各有独立的暗色沉浸视图，隐藏一切非当前任务的面板

**AI 与语音**
- 兼容 OpenAI Chat Completions（DeepSeek / OpenAI / OpenRouter / Ollama / LM Studio 等）
- 上下文装配预览：看到每一段为什么被带上、占了多少预算
- 朗读（TTS）与语音录入（STT），边说边写
- 手机/平板：单指长按选词、双指调字号、点区翻页、返回键先收抽屉

**界面与语言**
- 中英双语一键切换（顶栏地球键 + 设置里的「界面语言」两行），界面文案、日历、单位全部切换；**小说正文、书名、章节名不翻译**
- 七款界面主题：夜色、墨蓝、夜森林三款夜间底纹；宣纸、护眼绿、护眼黄、月白四款白天护眼纸色，顶栏一键切换并记住
- 写作指南：工具箱内置以《龙蛇演义》前十章为例的功能导览
- 深色主题、奇幻启动动画、无低对比界面

### 快速开始

**Windows 安装包（推荐）**：`墨织 InkWeave Setup 1.30.0.exe`

- 单文件安装器，按当前用户安装到 `%LOCALAPPDATA%\Programs\InkWeave`，不需要管理员权限，也不需要装 Python
- 自动创建桌面 / 开始菜单快捷方式；卸载在「设置 → 应用」或安装目录的 `uninstall.exe`；数据在 `%APPDATA%\InkWeave`，卸载不删除
- 未购买商业代码签名证书，SmartScreen 可能提示「未知发布者」→「更多信息 → 仍要运行」

**安卓手机 / 平板**：`墨织 InkWeave 1.30.0 Android.apk`（19.3 MB，arm64-v8a + x86_64，Android 7.0+）

- 完全离线，只监听 `127.0.0.1`，不申请存储权限
- 已固定证书签名，可覆盖升级；首次安装需允许「未知来源」

**源码 / 浏览器模式**（需要 Python 3.9+，无第三方依赖）

```bash
python server.py --open        # Windows 也可双击 start.cmd
```

浏览器打开 `http://127.0.0.1:8765`，端口占用会自动顺延。

### 目录结构

```
server.py            单文件后端：HTTP 静态服务 + JSON API + 数据落盘
web/                 前端：index.html + v126.js + v126.css + i18n-dict/rules.js
desktop/             PyInstaller 单文件 exe / NSIS 安装器构建脚本
android/             Chaquopy + Gradle 离线 APK 工程
docs/                设计、构建、安卓、版本说明
tests/               后端与前端逻辑测试
```

### 构建打包 / Build

```powershell
# 桌面 exe（PyInstaller 单文件）
pwsh desktop/build-exe.ps1
# 安装器（NSIS 3，需要 makensis 在 PATH 或默认安装路径）
pwsh desktop/build-installer.ps1 -SkipExe
# 安卓 APK（需要 JDK 17 + Android SDK + Python 3.13 供 Chaquopy）
pwsh android/build-apk.ps1 -BuildPython "<python3.13>\python.exe"
```

产物在 `dist/`。仓库不包含二进制安装包。

### 数据与隐私

所有书籍、章节、素材、API Key 都存在本机（桌面 `%APPDATA%\InkWeave`，安卓应用私有目录）。只有在你点「生成」时，被装配进上下文的那几段文本才会发到你配置的接口。

### 许可证

MIT，见 [LICENSE](LICENSE)。

---

## English

InkWeave folds the mechanisms that actually matter in open-source AI writing tools — world books, character cards, foreshadowing ledgers, layered outlines, context budgets — into a zero-dependency, local-first studio for writing long-form Chinese fiction.

It is **not** a "one prompt, whole novel" black box. Long-form writing fails in four predictable places, and InkWeave gives each one a handle:

| Failure | InkWeave's answer | Prior art |
|---|---|---|
| Forgetting established canon | World book: always-on rules plus keyword-triggered entries, with a visible hit list | SillyTavern World Info, KoboldAI |
| Characters drifting off-voice | Character cards: voice, goals, secrets, arc; relations render as a graph | Character Card, AI_NovelGenerator |
| Planted setups never paid off | Foreshadowing ledger: planned → planted → paid off / dropped, with timeline and overdue flags | inkos, goink, MuMuAINovel |
| Context blowups and runaway cost | Priority-based context assembly, character budget, assembly preview, rolling chapter summaries | ainovel-cli, Re3, text-generation-webui |

In one line: **AI fills the gaps, the author keeps the wheel; context stays visible, editable and cheap.**

### Features

**Writing and research**
- Three-column desk: chapters / editor / side rail (materials, AI, versions); three columns on desktop, drawer on phones, adaptive on tablets
- Material desk (`Alt+Q`): a split panel the same size as the writing page — write on one side, browse sources on the other; the **Read** tab shows only the book, tap to summon the chapter bar, and **every book remembers where you stopped**
- One-click formatting: two-space first-line indent, normalized blank lines, trimmed whitespace, heading lines such as "Chapter X" kept unindented; selection-only mode, version saved before applying
- Rename entry points: `✎` next to the project switcher edits title / genre / logline / targets; `✎` on each chapter row renames it; the library TOC and bookshelf rename chapters, titles, authors and covers
- Book info editing and a background full-text index with exact hit counts; global find & replace across the manuscript (renames, terminology) with undo
- Reader lazy rendering and paged mode: thousand-paragraph chapters scroll smoothly, page position is remembered per chapter
- Library and immersive reader: import TXT with automatic GBK / GB18030 / UTF-8 / UTF-16 detection, chapter splitting for novel-sized files
- Full-text search over sources: highlighted hits, jump to the position in the book, send a paragraph straight into the manuscript
- World book, character cards, foreshadowing ledger, layered outline and timeline, all stored structurally
- Chapter version history, automatic backup before every AI insertion, side-by-side candidate drafts
- Immersive modes: writing and reading each get their own dark, chrome-free view

**AI and voice**
- Works with any OpenAI-compatible Chat Completions endpoint (DeepSeek, OpenAI, OpenRouter, Ollama, LM Studio…)
- Assembly preview shows why each block was included and how much budget it costs
- Text-to-speech reading and speech-to-text dictation, so you can talk while you write
- Mobile and tablet: single-finger long-press word selection, two-finger font resize, tap-zone page turns, back button closes the drawer first

**Interface and language**
- One-tap Chinese / English switch (globe button in the toolbar, plus a language row in Settings). UI copy, dates and units switch; **manuscript text, book titles and chapter names are never translated**
- Seven interface themes: Night, Ink Blue and Night Forest keep the ambient backdrop; Rice Paper, Eye Green, Eye Yellow and Moon White are day-time eye-friendly tones, one tap in the toolbar, remembered
- Built-in writing guide that walks through every feature using the first ten chapters of *Longshe Yanyi*
- Fantasy splash animation; no washed-out low-contrast surfaces

### What's new in 1.30.0

- Rename entry points for projects, chapters and library chapters
- One-click manuscript formatting with preview
- Read tab in the material desk with per-book reading position memory
- Seven day / night interface themes
- Writing guide in the toolbox

### What's new in 1.29.0

- Book info editing (title, author, cover), reader lazy rendering and paged mode, background full-text index, global find & replace

### Quick start

**Windows installer (recommended)** — `墨织 InkWeave Setup 1.30.0.exe`

- Single-file per-user installer into `%LOCALAPPDATA%\Programs\InkWeave`; no admin rights, no Python required
- Creates desktop / Start-menu shortcuts; uninstall from Settings → Apps or `uninstall.exe`; your data lives in `%APPDATA%\InkWeave` and survives uninstall
- Not code-signed, so SmartScreen may warn about an unknown publisher → *More info → Run anyway*

**Android phone / tablet** — `墨织 InkWeave 1.30.0 Android.apk` (19.3 MB, arm64-v8a + x86_64, Android 7.0+)

- Fully offline, binds `127.0.0.1` only, requests no storage permission
- Signed with a fixed certificate, so upgrades install over the previous version; allow "unknown sources" the first time

**From source / browser mode** (Python 3.9+, no third-party packages)

```bash
python server.py --open        # on Windows you can also double-click start.cmd
```

Then open `http://127.0.0.1:8765`; the port walks forward if it is already taken.

### Build

```powershell
pwsh desktop/build-exe.ps1
pwsh desktop/build-installer.ps1 -SkipExe
pwsh android/build-apk.ps1 -BuildPython "<python3.13>\python.exe"
```

Outputs land in dist/; binaries are not committed to the repository.

### Layout

```
server.py            one-file backend: static server + JSON API + persistence
web/                 front end: index.html + v126.js + v126.css + i18n-dict/rules.js
desktop/             PyInstaller single-file exe and NSIS installer scripts
android/             Chaquopy + Gradle offline APK project
docs/                design, build, Android and release notes
tests/               backend and frontend logic tests
```

### Data and privacy

Books, chapters, materials and API keys all stay on your machine (desktop: `%APPDATA%\InkWeave`; Android: the app's private directory). Only the blocks actually assembled into the context are sent to the endpoint you configured, and only when you press generate.

### License

MIT — see [LICENSE](LICENSE).