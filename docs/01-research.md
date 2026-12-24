# 开源 AI 写作项目调研

> 调研时间：2026-12。数据来自 GitHub 仓库 README、官方文档与 GitHub API 读数。
> ★ 为调研时的近似 star 数，会随时间变化；标「推断」的条目未逐条验证。
> 本文只提炼**机制与产品判断**，不复制任何项目代码；引用项目的许可（多为 AGPL / MIT）不影响本项目的 MIT 发布。

## 一、中文社区：长篇小说 / 网文方向

| 项目 | ★（约） | 技术栈 | 最值得借鉴的机制 |
|---|---|---|---|
| [AI_NovelGenerator](https://github.com/YILING0013/AI_NovelGenerator) | 6.6k | Next.js + FastAPI + MongoDB | 卷 → 弧 → 场景 → 章纲四层规划；人物/势力关系图；「故事位置」查看角色在某一时点的已知事实；节点式工作流可绑不同模型 |
| [inkos](https://github.com/Narcooo/inkos) | 12k | TypeScript + SQLite FTS5 | 三层记忆：结构化 state 为唯一事实、Markdown 为人类投影、FTS 索引可重建；伏笔状态机 `open/progressing/deferred/resolved` + 最近推进章；生成时记录 `context.json` / `trace.json`，可追溯真正进模型的来源 |
| [webnovel-writer](https://github.com/lingfengQAQ/webnovel-writer) | 8.2k | Claude Code 插件 + Python | 写前立「合同」、写完结 `CHAPTER_COMMIT` 再投影到 state / summary / memory / vector；write-gate 三卡口（写前、提交前、提交后）；「追读力」：钩子、爽点、微兑现、剧情债务 |
| [ainovel-cli](https://github.com/voocel/ainovel-cli) | 2.2k | Go + TUI | 确定性 Engine + 决策表调度 Architect / Writer / Editor；「指南针 + 滚动规划」只规划近两卷；四级压缩（清工具结果 → 截断 → 零 LLM 摘要 → LLM 摘要）并重注入「恢复包」；中文 token 按 runes × 1.5 估 |
| [MuMuAINovel](https://github.com/xiamuceer-j/MuMuAINovel) | 3.4k | FastAPI + Postgres + React | 伏笔时间线可视化 + 未回收提醒；「拆书」导入旧作续写；提示词工坊；本地语义检索 |
| [AI_novel](https://github.com/tyxben/AI_novel) | 未核实 | 多 Agent + Python | 上章末尾 500 字 → ≤200 字结构化摘要，并做 15 字逐字回校验，物理切断 Writer 直读全文；StyleBible 风格圣经 |
| [LongWriter](https://github.com/THUDM/LongWriter) | 1.9k | Python / LLM | AgentWrite 计划—写作两段式：先出全篇大纲再逐段写，单次 10k+ 字 |
| [goink](https://github.com/sigpanic/goink) | 488 | Go + Wails | 人物关系历史；伏笔「回收期限」字段，到期未回收即提示 |
| [show-me-the-story](https://github.com/Nigh/show-me-the-story) | 631 | Go 单文件 | 事实抽取必须带原文出处；设定变更走「提案」而非直接改写 |
| [oh-story](https://github.com/zenstory-ai/oh-story-claudecode) | 8.1k | Agent Skill 包 | 追踪文件由工具重建，手改触发漂移核对 |

**注**：墨狐、启源、彩云小梦等常见名字未找到可核实的开源仓库（疑为商业产品），不列入。

## 二、海外：角色扮演、长文本与叙事研究

| 项目 | ★（约） | 最值得借鉴的机制 |
|---|---|---|
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) | 36.6k | World Info 激活引擎：主键/副键、正则、按深度插入、token 预算、递归触发、sticky / cooldown / delay、inclusion group 互斥 |
| [KoboldAI-Client](https://github.com/KoboldAI/KoboldAI-Client) / [KoboldCpp](https://github.com/LostRuins/koboldcpp) | 4.0k / 12.5k | 「Memory」始终注入的故事前情；Novel / Adventure / Chat 模式切换即换提示格式与视角；Lua 脚本作为输入输出过滤器 |
| [text-generation-webui](https://github.com/oobabooga/text-generation-webui) | 48k | 每条消息多版本 + 分支树，适合段落级多候选与回滚；Jinja2 模板层让一套提示构建服务不同模型；Notebook 纯续写模式 |
| [novelWriter](https://github.com/vkbo/novelWriter) | 3.3k | 正文旁挂元数据（synopsis、tags、references）；`@char/@location/@tag` 自动建索引，驱动检索与伏笔审计；每文档快照 |
| [Manuskript](https://github.com/olivierkes/manuskript) | 2.5k | 一句话 → 段落 → 摘要 → 大纲的雪花式逐层展开；索引卡式章节管理 |
| [Re3](https://github.com/yangkevin2/emnlp22-re3-story-generation) / [DOC](https://github.com/yangkevin2/doc-story-generation) | 256 / 160 | plan → draft → rewrite → edit；采样多个候选后重排；把「未来大纲」注入当前草稿；按 outline item 分配预算与早停 |
| [Dramatron](https://github.com/google-deepmind/dramatron) | 1.2k | logline → 角色 → 情节点 → 场景 → 对白，每层都可人类改写（`rewrite(text, level)`） |

## 三、被反复验证的六条机制

1. **世界书/设定触发注入**：不是把所有设定塞进提示，而是按关键词、正则、向量命中后注入，并给设定独立的预算上限。SillyTavern 的 `budget / order / recursion / sticky` 是最完整的规格。
2. **角色卡 + 状态快照**：不可变卡（外貌、性格、口吻、示例对话）与可变状态（位置、伤势、已知信息、目标）分离；只注入当前弧的增量，而不是整张卡。
3. **分层规划**：卷 → 弧 → 场景 → 章 → 意图，只展开近两卷（滚动规划），越往下越具体。
4. **摘要 / 压缩管线**：常驻设定块、滚动正文窗口、章节摘要、检索四层并用；压缩后要「重注入恢复包」，否则模型失忆。
5. **伏笔状态机**：埋设 → 推进 → 延后 → 回收，带埋设章、最近推进章、回收期限；到期未回收要主动提醒。
6. **写—审—改关卡**：生成前立约束、提交前检查、提交后投影；一致性检查只报告、不自动改，避免越权。

## 四、痛点覆盖矩阵

| 痛点 | 已被较好解决 | 仍然缺 |
|---|---|---|
| 上下文爆窗 | 多层摘要、滚动规划、压缩后重注入 | 百万字级检索精度、摘要漂移累积 |
| 伏笔丢失 | 台账 + 状态机 + 回收期限 | 隐性伏笔自动识别、跨卷因果链 |
| 人物崩坏 | 角色卡 + 状态快照 + 关系图 | 动机漂移、成长曲线量化 |
| 水文 / 节奏 | 追读力、爽点债务、评审举证 | 「好看」无法客观度量 |
| 风格漂移 / AI 味 | StyleBible、去 AI 味规则、仿写画像 | 规则表易失效，缺风格向量 |
| 设定冲突 | 带出处的一致性审计 | 自动修复而非仅报告 |

## 五、墨织的整合与裁剪

整合不等于全抄。MVP 的约束是：零依赖、单机、一个人能用、上下文可解释。

| 能力 | 开源做法 | 墨织的实现 | 裁剪理由 |
|---|---|---|---|
| 设定注入 | SillyTavern 多级键、递归、sticky | 关键词 + 常驻 + 优先级 + 预算；命中项全部列在预览里 | 递归与冷却对单机作者是黑盒，先要「能看懂」 |
| 人物一致性 | 角色卡 + 章级状态快照 + 关系图 | 静态人物卡（口吻/目标/秘密）+ 章节摘要滚动 + v0.4 结构化关系图 | 状态增量需要逐章结算，先用摘要承接 |
| 大纲 | 卷/弧/场景/章四层 | 卷 / 弧 / 节拍 + 每章章纲 | 三层已能覆盖「这一卷发生什么」 |
| 伏笔 | 状态机 + 回收期限 + 时间线 | 四状态 + 埋设/回收章精确关联 + 时间线与逾期提醒 | 章节级时间线已够用，跨卷因果图留到 v0.4 |
| 上下文 | trace.json 记录来源 | `/api/ai/preview` 返回完整提示与统计，前端可展开 | 把「可审计」做成作者可用的功能，而非日志 |
| 摘要 | 四级压缩 + 重注入 | 每章摘要 + 最近 6 章 + 正文尾部 2200 字；v0.2 加卷级回顾 | 四级压缩需要多轮模型调用，成本高 |
| 多候选 | 采样 k 稿后重排 / swipe 存稿 | v0.2：每次生成保留一稿，最多 6 稿，前端左右切换 | 重排需要额外模型调用；先让人来选 |
| 写作节奏 | 日更目标、字数曲线（各写作工具惯例） | v0.3：每日总字数快照 + 14 天柱状图 + 连续天数 | 只存快照不存事件，单文件仍轻 |
| 关系可视化 | 角色关系图（AI_NovelGenerator、goink 人物关系历史） | v0.4：结构化 relations + 力导向 SVG，线宽表强度 | 自由文本不画图，先要求结构化输入 |
| 版本管理 | 消息版本 / 章节快照 | v0.2：AI 插入前自动备份 + 手动快照，每章 20 个 | 全量快照占空间，用上限控制 |
| 多 Agent | Architect/Writer/Editor 分工 | 单模型 + 12 种任务模板 | 单机场景下编排收益低于延迟成本 |
| 向量检索 | embedding + rerank | 暂不做；预算内用关键词与摘要 | 零依赖优先，v1.0 作为可选插件 |

## 六、风险与后续

- **摘要漂移**：摘要由模型生成会逐章失真。墨织把摘要做成可编辑字段，并允许随时手改；这是产品层面的防线。
- **Token 估算**：中文按字符估，长文会偏低。预算留 20% 余量，并在预览里显示实际字符数。
- **中文分词**：SillyTavern 式的「整词匹配 + 逗号分键」对中文不友好。墨织直接做子串包含匹配，牺牲精确换可用性。
- **许可**：SillyTavern、KoboldAI、text-generation-webui 等为 AGPL，本项目只借鉴产品思路与交互，不复制代码；如未来引入代码，需单独评估。
- **下一步**：v0.2 多候选、v0.3 伏笔与统计、v0.4 关系图、v1.0 单文件安装、v1.1 素材库、v1.2 旧稿导入与人物状态、v1.3 合同/门禁、v1.4 状态自动结算、v1.5 三稿重排、v1.6 任务路由、v1.7 本地检索、v1.7.1 真实长测修复、v1.7.2 检索与生成期防护、v1.7.3 自动保存竞态修复、v1.7.4 多窗口冲突检测、v1.7.5 切作前保存、v1.7.6 启动失败可见化与端口顺延、v1.7.7 docx 导入均已完成；下一步是代码签名/自动更新与可选向量索引。

## 参考

- SillyTavern World Info 文档：<https://docs.sillytavern.app/usage/core-concepts/worldinfo/>
- KoboldAI Memory / Author's Note：<https://github.com/KoboldAI/KoboldAI-Client/wiki>
- Re3 / DOC 论文与代码：<https://github.com/yangkevin2/emnlp22-re3-story-generation>
- LongWriter / AgentWrite：<https://github.com/THUDM/LongWriter>
- 中文项目入口：<https://github.com/YILING0013/AI_NovelGenerator>、<https://github.com/Narcooo/inkos>、<https://github.com/lingfengQAQ/webnovel-writer>
