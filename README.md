# 墨织 InkWeave

**本地优先的中文长篇小说创作中枢。**

把 GitHub 上开源 AI 写作项目里真正管用的机制——世界书、人物卡、伏笔台账、分层章纲、上下文预算——整合成一个打开就能写、零依赖、数据不出本机的软件。

当前版本 **v1.18.0**：新增可选「多 Agent 协作」Skill（策划→写手→审稿→修订）；并完成一轮回归与 bug 检修。

![墨织主界面](docs/screenshot.png)

---

## 它不做什么，以及它做什么

它**不是**「输入一句话，吐出一整本小说」的黑盒。长篇写作真正的故障点是下面四个，墨织逐条给出可操作的抓手：

| 长篇故障 | 墨织的解法 | 借鉴来源 |
|---|---|---|
| 写着写着忘了设定 | 世界书：常驻规则 + 关键词命中注入，命中什么看得见 | SillyTavern World Info、KoboldAI |
| 人物说话不像人、动机漂移 | 人物卡：口吻、目标、秘密、弧光；关系结构化后生成关系图 | Character Card、AI_NovelGenerator |
| 伏笔埋了收不回 | 伏笔台账：计划 → 已埋设 → 已回收 / 已废弃，配时间线与逾期提醒 | inkos、goink、MuMuAINovel |
| 上下文爆窗、费用失控 | 按优先级装配上下文 + 字符预算 + 装配预览 + 章节摘要滚动压缩 | ainovel-cli、Re3、text-generation-webui |
| 改坏了想回退、一稿不满意 | 每次 AI 插入前自动备份；章节版本历史可恢复；生成支持多候选左右切换 | text-generation-webui、SillyTavern |

一句话：**AI 补位，作者掌舵；上下文可见、可改、可省。**

---

## 快速开始

### 下载安装包（推荐）

从 [GitHub Releases](https://github.com/lc3351921663-sketch/inkweave/releases/latest) 下载最新版 `墨织 InkWeave Setup 1.18.0.exe`：

- **单文件安装器**，按当前用户安装到 `%LOCALAPPDATA%\Programs\InkWeave`，不需要管理员权限，也不需要安装 Python；
- 自带程序图标与卸载项；桌面 / 开始菜单快捷方式在**首次启动应用时**创建；
- 卸载：Windows「设置 → 应用 → 墨织 InkWeave」，或安装目录里的 `uninstall.exe`。项目数据保存在 `%APPDATA%\InkWeave`，卸载不会删除。

### 免安装单文件

下载 `InkWeave.exe` 后双击即可运行。首次启动会解压到临时目录，约 1–2 秒。

### 源码 / 浏览器模式

需要 **Python 3.9+**，不安装任何第三方包。Windows 双击 `start.cmd`；macOS / Linux：

```bash
python server.py --open   # 或 ./start.sh
```

浏览器会自动打开 `http://127.0.0.1:8765`。端口被占用时会自动顺延。

开发时也可以双击 `desktop\install-desktop.cmd` 创建指向源码启动器的快捷方式；应用内「设置 → 安装为桌面应用」可把它装成 PWA。

![桌面应用入口](docs/shot-desktop.png)

想彻底退出：设置 →「退出墨织」，会停止本地服务；只关窗口不会停服务。

首次启动自带一本样书《长夜燃灯》：3 章、4 个人物、6 条设定、5 个大纲节点、5 条伏笔，可以直接拿来试。

### 三分钟上手

1. 左栏选一章，中间写正文；点开「章纲与摘要」填这一章要发生什么。
2. 右侧 **AI** 选模式（默认「续写」），可写补充要求，点「生成」。
3. 生成完点「插入光标处」或「追加章末」，正文自动保存；不满意就再点一次「生成」，用 `‹ 2/3 ›` 比较几稿再定。
4. 在「人物 / 世界 / 伏笔 / 大纲」里补齐设定——它们会自动进入后续上下文。
5. 「设置」里填 Base URL、API Key、模型即可接真实模型；**不填也能用演示模式走通全流程**。

---

## 功能一览

- **12 种写作动作**：续写、按纲成章、润色、改写、扩写、写摘要、总结本卷、生成章纲、一致性检查、设计角色、埋伏笔、起标题。
- **去 AI 味质检**：本地规则扫描（对举/排比、总结腔、套路化情绪、章末预告、高频抽象词、比喻/副词/标点密度），给出可解释命中与 0–100 风险分；可生成段落级改写建议，查看字级 diff，逐条勾选采纳；应用前自动存版本快照。支持演示模式。
- **章节提交 / 事实账本 / 双时间线**：每章可提交事实、读者已知、作者真相；事实带原文引用，提交前自动存版本；后续章节自动注入已确认事实与读者已知，作者真相只进入策划/一致性检查，防止正文提前泄露。
- **多维审稿 / 自动修订**：本地检查合同、伏笔、事实账本、节奏、章末钩子、开篇抓力、AI 味、追读力等 10 个维度；可选 AI 审稿；自动修订最多 3 轮，只采纳分数提升的候选，作者确认后应用；另可一键体检黄金三章。
- **风格圣经 / 声音样本**：在「作品」里粘贴 2–5 段作者样本，本地提取平均句长、对话占比、标点密度与高频词；可用模型提炼声音与规则；分析结果注入后续生成上下文，样本变化时旧分析自动失效。
- **拆书 / 市场调研**：对当前作品输出章均字数、章末钩子率、开篇冲突、对话占比与高频词；可粘贴榜单摘录（书名｜平台｜标签｜钩子）做本地标签聚合，并用模型做机会/风险/钩子归纳；拆书报告与调研数据随项目保存。
- **多候选 / 三稿重排**：可连续生成单稿，也可一键生成三稿；三稿在本地按字数、重复、合同、章末钩子、对话等维度打分排序，再用 `‹ 1/3 ›` 左右切换，挑中再插入。
- **按任务路由**：正文创作、章纲策划、摘要检查、状态结算四类任务可分别指定模型与温度；模型留空则回退默认模型。
- **本地检索**：中文二元组 + BM25 检索正文、人物、设定、伏笔与素材；可在设置中开启「检索召回」加入生成上下文，默认关闭。
- **版本历史**：AI 插入前自动备份；每章最多保留 20 个快照，可随时恢复或删除。
- **流式输出**：逐字出现，可随时停止；结果可插入、追加、复制。
- **世界书**：词条带关键词与优先级；`常驻` 词条每章必带，其余按「指令 + 章纲 + 正文尾部 + 选中文字」命中触发。
- **素材库**：内置 3,198 条写作资料（成语 300 / 歇后语 200 / 诗词 330 / 描写 30 / 写作技巧 18 / 经典 20 / 人名 1,000 / 传统色 300 / 行政区划 1,000），支持搜索、分类、详情、一键插入正文、收藏到项目、导入自己的 JSON。
- **写前合同**：每章定义「必须发生 / 不能出现 / 视角人物 / 章末必须达成」，合同会写进生成上下文，AI 必须遵守。
- **写后门禁**：本地检查合同执行情况（关键词、禁止项、视角、字数），逐条给出通过 / 待确认 / 未通过，不调用模型。
- **旧稿导入**：导入 .txt / .md / .docx，自动识别「第X章」「Chapter N」「# 标题」，预览切章后新建作品或追加到当前作品；可生成本地摘要，导入即可续写。docx 用标准库直接解 `word/document.xml`，段落即正文行，表格默认跳过。
- **人物状态**：按章记录每个角色的位置、伤势、已知信息、当前目标，自动注入当前章上下文；支持一键自动结算（模型给出建议，作者确认后写入）。
- **人物卡**：姓名、定位、年龄、身份、外貌、性格、口吻、目标、秘密、关系、弧光、标识色。
- **关系图**：给人物添加结构化关系（对象、类型、强度 1–5、备注），自动布局成 SVG 关系图；线宽表示强度，颜色表示类型，点击节点直接编辑。
- **伏笔台账**：状态机（计划中 / 已埋设 / 已回收 / 已废弃）+ 埋设章 + 回收章 + 备注。
- **伏笔时间线**：按章节顺序画出每条伏笔的「埋 → 收」区间；回收章已过仍未回收的，标红并汇总提醒。
- **写作统计**：每日总字数快照，生成 14 天节奏图；显示今日字数、连续写作天数、近 7 日总量。
- **三层大纲**：卷 → 弧 → 节拍，右侧按层级展开。
- **章节摘要**：可手写，也可让 AI 生成后一键存为摘要；后续章节自动带上，替代昂贵的全文拼接。
- **卷级回顾**：让 AI 汇总本卷各章摘要，「存为卷摘要」后，后续卷的上下文会自动带上前卷回顾，长篇不迷路。
- **上下文装配预览**：生成前就能看到送进模型的完整提示词、字符数、预算、命中词条、收录章节——这是本软件和多数「一键 AI 写作」最大的区别。
- **自动保存**：停顿 0.9 秒落盘，切换章节 / 关闭页面前强制保存。
- **拖动排序**：章节列表支持拖动调整顺序（同卷内），也可用 ↑↓ 微调；顺序立即写入本地库。
- **导出**：整本 Markdown（带卷与章节层级）或纯 TXT。
- **搜索**：左栏按标题与正文实时过滤。
- **演示模式**：无 Key 时由内置引擎生成示例文本，界面、流式、插入、保存全部可体验。

---

多稿比较与版本回退：

![多候选与版本历史](docs/shot-v02.png)

伏笔时间线与逾期提醒：

![伏笔时间线](docs/shot-v03-foreshadow.png)

人物关系图（线宽 = 强度，颜色 = 类型）：

![人物关系图](docs/shot-v04-graph.png)

写作资料库：

![素材库](docs/shot-library.png)

导入旧稿：

![导入旧稿](docs/shot-import.png)

写前合同与门禁：

![章合同](docs/shot-contract.png)

人物状态自动结算：

![自动结算](docs/shot-autostate.png)

三稿候选重排：

![三稿重排](docs/shot-rerank.png)

按任务路由模型：

![模型路由](docs/shot-routing.png)

本地检索：

![本地检索](docs/shot-search.png)

## 上下文是怎么装配的

每次生成前，`build_context()` 按固定优先级拼接，超出预算时从低优先级截断：

```
系统提示（作家身份 + 反 AI 腔约束）
作品（书名 / 类型 / 一句话故事）
风格守则
世界观 · 常驻词条
人物卡（主角 → 女主/男主 → 反派 → 配角，最多 6 人）
人物状态（位置 / 伤势 / 已知信息 / 当前目标，取最近记录）
相关设定（关键词触发，按 alwaysOn、priority 排序，最多 10 条）
前卷回顾（已保存的卷级摘要）
本卷各章摘要（仅「总结本卷」模式）
章纲与所属卷 + 卷内节拍
前情摘要（最近 6 章）
当前正文（默认末尾 2200 字；摘要/一致性检查模式 8000 字）
需要处理的文字（选中内容）
任务指令 + 作者补充要求
```

关键词命中范围包含：补充要求、本章章纲、正文最后 1500 字、选中文字。所有命中结果都会在「上下文装配预览」里列出，可核对、可调整。

预算默认为 **16000 字**（可在设置里改）。中文按字符估算，留出输出空间。

---

## 模型配置

「设置」中填写，兼容任何 OpenAI Chat Completions 协议的服务：

| 服务 | Base URL 示例 | 模型示例 |
|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Moonshot / Kimi | `https://api.moonshot.cn/v1` | `moonshot-v1-32k` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| 本地 vLLM | `http://127.0.0.1:8000/v1` | 你的模型名 |
| Ollama | `http://127.0.0.1:11434/v1` | `qwen2.5:14b` |

- Base URL 填到 `/v1` 或完整的 `/chat/completions` 都可以。
- **Key 以明文保存在数据文件里**，只在本机；这是本地单机工具的取舍，请勿把数据文件提交到公开仓库。
- 未配置 Key 时顶部显示「演示模式」，不会调用任何外部接口。

---

## 快捷键

| 快捷键 | 动作 |
|---|---|
| `Ctrl / Cmd + S` | 立即保存 |
| `Ctrl / Cmd + Enter` | 生成 |
| `Esc` | 关闭弹窗 |

---

## 数据、备份与迁移

全部数据在一个 `db.json` 里（项目、章节、人物、设定、大纲、伏笔、配置）：

| 运行方式 | 数据位置 |
|---|---|
| 安装包 / 免安装 exe | `%APPDATA%\InkWeave\data\db.json` |
| 源码运行 | 项目下的 `data/db.json` |

备份就是复制这个文件；换电脑把它放到新环境的对应目录即可。卸载安装版不会删除 `%APPDATA%\InkWeave`。

删除该文件后重启，会重新生成样书。

---

## 项目结构

```
inkweave/
├─ server.py          # 零依赖后端：REST + SSE 流式代理 + 上下文编排
├─ inkweave_app.py    # 打包入口：单实例、启动服务、首启快捷方式
├─ web/
│  ├─ index.html
│  ├─ styles.css
│  ├─ app.js          # 原生 JS 单页应用，无构建步骤
│  ├─ sw.js           # PWA 界面外壳缓存
│  ├─ manifest.webmanifest
│  └─ icons/
├─ assets/
│  └─ library.json    # 内置素材库（3,198 条）
├─ tools/
│  ├─ build_library.py
│  └─ seed_materials.json
├─ desktop/
│  ├─ InkWeave.vbs    # 源码模式的无边框启动器
│  ├─ install-desktop.cmd
│  ├─ install-shortcut.ps1
│  ├─ build-exe.ps1   # PyInstaller onefile 构建
│  ├─ build-installer.ps1
│  ├─ installer/      # C# 安装器与卸载器源码
│  ├─ inkweave.ico
│  ├─ make-icons.py
│  └─ README.md
├─ dist/                 # 本地构建产物（不提交，发布版本见 GitHub Releases）
│  ├─ InkWeave.exe
│  └─ 墨织 InkWeave Setup 1.18.0.exe
├─ data/db.json       # 源码运行时生成
├─ docs/
│  ├─ screenshot.png
│  ├─ shot-v02.png
│  ├─ shot-v03-foreshadow.png
│  ├─ shot-v03-stats.png
│  ├─ shot-v04-graph.png
│  ├─ shot-library.png
│  ├─ shot-import.png
│  ├─ shot-contract.png
│  ├─ shot-autostate.png
│  ├─ shot-rerank.png
│  ├─ shot-routing.png
│  ├─ shot-search.png
│  ├─ shot-desktop.png
│  ├─ 01-research.md  # 开源项目调研报告
│  ├─ 02-design.md    # 产品与技术设计
│  ├─ 03-feature-audit.md # 开源项目能力融合审计
│  └─ 04-longrun.md   # 真实模型 20 章长测报告
├─ tests/smoke.ps1    # 121 项端到端接口测试
├─ tests/longrun.mjs  # 真实/Mock 长测
├─ tests/mock_openai.py
├─ start.cmd / start.sh
└─ README.md
```

---

## API 摘要

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects` | 项目列表（含章节数、字数） |
| POST | `/api/projects` | 新建项目（自动建第一章） |
| GET | `/api/projects/{id}` | 项目全量数据包 |
| PATCH | `/api/projects/{id}` | 改作品信息 |
| DELETE | `/api/projects/{id}` | 删除项目及全部子项 |
| GET | `/api/projects/{id}/export?format=md\|txt\|epub\|docx` | 导出 Markdown/TXT/EPUB/DOCX |
| GET | `/api/search?projectId=&q=&hybrid=1` | BM25 或混合检索 |
| GET | `/api/chapters/{id}/branches` | 章节分支列表 |
| POST | `/api/chapters/{id}/branches` | 把当前稿存为分支 |
| PATCH | `/api/chapters/{id}/branches/{bid}` | 分支改名/备注 |
| DELETE | `/api/chapters/{id}/branches/{bid}` | 删除分支 |
| POST | `/api/chapters/{id}/branches/{bid}/restore` | 切换分支（先自动备份当前稿） |
| POST | `/api/items` | 新建章节/人物/设定/大纲/伏笔/卷回顾 |
| PATCH | `/api/items/{collection}/{id}` | 更新条目 |
| DELETE | `/api/items/{collection}/{id}` | 删除条目 |
| POST | `/api/items/reorder` | 批量排序 |
| GET | `/api/chapters/{id}/versions` | 章节版本列表（最多 30 条） |
| POST | `/api/chapters/{id}/versions` | 存一个快照 |
| POST | `/api/chapters/{id}/versions/{vid}/restore` | 恢复到该版本（自动备份当前） |
| DELETE | `/api/chapters/{id}/versions/{vid}` | 删除快照 |
| GET | `/api/ai/config` | 读取配置（Key 打码） |
| PATCH | `/api/ai/config` | 保存配置（含 `routes` 任务路由） |
| POST | `/api/ai/test` | 测试连通性 |
| POST | `/api/ai/preview` | 返回装配后的 messages 与统计 |
| POST | `/api/ai/stream` | SSE 流式生成 |
| GET | `/api/search` | 本地 BM25 检索（正文/人物/设定/伏笔/素材） |
| GET | `/api/library` | 内置资料库查询（关键词 / 分类 / 限额） |
| POST | `/api/library/import` | 批量导入素材（去重，单次 ≤500 条） |
| POST | `/api/import/extract` | 把上传的 `.docx` 转成纯文本（零依赖，返回 text / chars） |
| POST | `/api/import/preview` | 旧稿切章预览（标题 / 字数 / 总字数） |
| POST | `/api/import/commit` | 导入为新作品或追加章节（可生成本地摘要） |
| POST | `/api/chapters/{id}/gate` | 运行章合同门禁检查并落库 |
| POST | `/api/chapters/{id}/states/suggest` | 自动结算人物状态（模型建议，不落库） |
| POST | `/api/chapters/{id}/commit/extract` | 从正文提取事实/读者已知/作者真相候选 |
| POST | `/api/chapters/{id}/commit` | 提交章节事实账本（自动备份并写入） |
| POST | `/api/chapters/{id}/audit` | 本地多维体检（可选 AI 审稿） |
| POST | `/api/chapters/{id}/revise` | 最多 3 轮自动修订循环（返回最佳稿） |
| GET | `/api/projects/{id}/opening` | 黄金三章体检 |
| POST | `/api/projects/{id}/style/analyze` | 分析作者声音样本，生成风格圣经 |
| POST | `/api/projects/{id}/deconstruct` | 拆当前作品（本地指标 + 可选模型深拆） |
| POST | `/api/projects/{id}/market` | 保存榜单摘录并做本地/模型市场调研 |
| GET | `/api/prompts?projectId=` | 列出内置与项目自定义提示词 |
| POST | `/api/prompts` | 新建提示词模板 |
| PATCH | `/api/prompts/{id}` | 修改自定义提示词模板 |
| DELETE | `/api/prompts/{id}` | 删除自定义提示词模板 |
| GET | `/api/skills?projectId=` | 列出内置与项目 Skill |
| POST | `/api/skills` | 新建 Skill |
| PATCH | `/api/skills/{id}` | 修改自定义 Skill |
| DELETE | `/api/skills/{id}` | 删除自定义 Skill |
| POST | `/api/skills/{id}/run` | 运行 Skill 的多步骤工作流 |
| POST | `/api/ai/candidates` | 生成 3 稿并本地打分排序 |
| POST | `/api/deslop/scan` | 本地扫描 AI 腔（不调用模型） |
| POST | `/api/chapters/{id}/deslop/suggest` | 生成段落级改写建议（演示或模型） |
| POST | `/api/shutdown` | 停止本地服务（需 `X-InkWeave-Action: quit` 请求头） |

---

## 测试

后端接口与演示生成：

```powershell
powershell -ExecutionPolicy Bypass -File .\tests\smoke.ps1
```

覆盖健康检查、上下文预算、8 种生成模式、版本快照/恢复/级联删除、卷回顾注入、每日字数统计、伏笔章节关联、人物关系持久化、资料库查询/导入/去重、旧稿切章/导入/追加、docx 解析与错误分支、人物状态上下文注入、合同注入/门禁通过/门禁拦截、自动结算建议、三稿生成/排序/去重、任务路由保存/持久化/生效、本地检索排序/类型过滤/上下文召回/未来章节排除、静态路径、保存冲突 409/强制覆盖、CRUD、导出、404/400、去 AI 味扫描/改写建议/干净文本不误报、章节提交/事实账本/双时间线/作者真相隔离、多维审稿/自动修订/黄金三章、风格样本分析/注入、拆书指标/市场摘录聚合、提示词工坊 CRUD/变量渲染/模板注入、Skill CRUD/多步运行/检查、EPUB/DOCX 导出、混合检索配置/回退、章节分支创建/切换/改名/删除、多 Agent Skill，共 210 项断言。脚本会自建并删除临时项目、临时卷回顾、临时伏笔、临时人物与临时素材，不影响样书。

真实模型长测（会创建独立项目并在结束时删除，`--keep` 可保留）：

```powershell
node .\tests\longrun.mjs --url http://127.0.0.1:8765 --chapters 20 --real
```

Mock 协议长测（零费用，验证 SSE、JSON、超时与错误路径）：

```powershell
python .\tests\mock_openai.py --port 9911
# 另开一个隔离实例，设置 baseUrl=http://127.0.0.1:9911/v1、任意 Key
node .\tests\longrun.mjs --url http://127.0.0.1:8766 --chapters 20
```

真实 20 章长测结果、发现的问题与修复见 [docs/04-longrun.md](docs/04-longrun.md)。

打包链路另做过端到端验证：**静默安装 → 安装目录落盘 → 启动内置服务（1.18.0）→ `/api/shutdown` 退出 → 卸载并删除安装目录**。

桌面链路另外做过人工验证：启动器拉起 `pythonw` → 无边框窗口标题为「墨织 InkWeave」→ 关闭窗口后服务仍存活 → 设置里的「退出墨织」能停止服务（带请求头校验，错误请求返回 403）。

---

## 已知边界

- 单机、单用户，没有账号体系；并发写入以进程内锁 + 整文件替换保证，适合个人使用。
- 中文按字符估算 token，不精确；超长项目建议把预算调到 8000–12000 控制成本。
- 摘要由作者或 AI 维护，存在漂移可能——把摘要当「可编辑的事实清单」，而不是一次性产物。
- 演示模式的文字是模板拼装，只用于体验流程，不是真实创作质量。
- 桌面窗口复用系统 Edge：任务栏图标默认是 Edge，安装成 PWA 后才显示墨织图标；没有 Electron 的托盘、自动更新与多窗口管理。
- 桌面启动器优先探测 `8765`；被占用时会在后续 60 个端口里挑第一个真正空闲的（Windows 上不能只靠 bind 判断，见 v1.7.6）。
- 安装包未做代码签名，Windows SmartScreen 可能提示「未知发布者」；选择「更多信息 → 仍要运行」。
- 免安装 exe 是 PyInstaller onefile，每次启动会解压到临时目录（约 1–2 秒）；安装版同样如此，但不会有控制台窗口。
- 安装版的快捷方式在首次启动应用时创建；若安全软件拦截了 PowerShell，快捷方式可能缺失，可直接从 `%LOCALAPPDATA%\Programs\InkWeave\InkWeave.exe` 启动。

## Roadmap

- **v0.2（已完成）**：多候选 / 滑动重生成、章节版本历史、卷级回顾
- **v0.3（已完成）**：伏笔时间线与逾期提醒、每日写作统计
- **v0.4（已完成）**：人物关系结构化与关系图
- **v0.5（已完成）**：桌面版（PWA + 无边框应用窗口 + 快捷方式）
- **v1.0（已完成）**：Windows 单文件安装包（PyInstaller onefile + 原生 C# 安装器）
- **v1.1（已完成）**：内置写作资料库（成语 / 歇后语 / 诗词 / 描写 / 技巧 + 导入）
- **v1.2（已完成）**：旧稿导入 / 拆书、章级人物状态快照
- **v1.3（已完成）**：写前合同与写后门禁
- **v1.4（已完成）**：章级人物状态自动结算
- **v1.5（已完成）**：三稿候选与本地重排
- **v1.6（已完成）**：按任务路由模型
- **v1.7（已完成）**：可选本地语义检索
- **v1.7.1（已完成）**：真实模型 20 章长测与字数约束修复
- **v1.7.2（已完成）**：检索边界、静态路径与生成期守卫修复
- **v1.7.3（已完成）**：自动保存竞态修复
- **v1.7.4（已完成）**：多窗口保存冲突检测
- **v1.7.5（已完成）**：切换作品前保存与移动章节守卫
- **v1.7.6（已完成）**：启动失败可见化（日志 + 弹窗）、端口探测改用独占绑定
- **v1.7.7（已完成）**：旧稿导入支持 .docx（标准库解析，表格跳过）
- **v1.8.0（已完成）**：质检 → 去 AI 味（本地扫描、段落级改写建议、diff、选择性采纳）
- **v1.9.0（已完成）**：章节提交、事实账本、作者真相/读者已知双时间线
- **v1.10.0（已完成）**：多维审稿、自动修订循环、黄金三章/追读力启发式诊断
- **v1.11.0（已完成）**：风格圣经 / 声音样本分析与上下文注入
- **v1.12.0（已完成）**：拆书、榜单摘录聚合、市场调研
- v1.13：提示词工坊 / Skill 体系；代码签名与自动更新仍待做

## License

MIT。样书《长夜燃灯》为原创演示内容，随项目以同一许可发布。

调研、设计、能力审计与长测报告见 [docs/01-research.md](docs/01-research.md)、[docs/02-design.md](docs/02-design.md)、[docs/03-feature-audit.md](docs/03-feature-audit.md) 与 [docs/04-longrun.md](docs/04-longrun.md)。

## 参与贡献

欢迎通过 Issues 报告问题、提出建议，也欢迎提交 Pull Request。提交代码前请运行 [tests/smoke.ps1](tests/smoke.ps1) 中的回归测试；Issue 中请勿附带 API Key、真实作品正文或其他隐私数据。
