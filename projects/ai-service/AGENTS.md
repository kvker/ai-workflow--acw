# AGENTS.md

本目录是可开源的统一 Service，使用 Node.js、Express 和 CommonJS，包管理由主工程根目录的 pnpm workspace 统一负责。

## 保留能力

- `/api/agent`：Agent runtime 编排、工作区会话、事件流和本地附件。
- `/api/workspaces`：本地 Git 工作区、产物文件、原始输入、文件清单、显式文件同步计划与仓库准备。
- `/api/knowledge-repository`：本地知识仓库更新、状态与目录清单。
- `/api/chat`：中性 Chat 转发能力；调用方提供 messages、可选模型与结构化输出要求，Service 只转发 OpenAI 兼容 Chat Completions 并返回原文与可解析 JSON，不持有任何业务语义、判定规则或提示词。
- `/api/intent/judge`：中性 typed judgment 转发能力；调用方提供 input、questions（predicate/choice/score）、可选模型与超时，Service 只转发到配置的判断模型并返回 typed answers、模型与用量，不持有任何业务语义、判定规则或提示词。
- `/api/intent/analyze`：中性判定编排；调用方提供 `judge`、typed `questions` 和 token 预算。`auto` 在预算内调用 Jev，超出 Jev 预算但未超过 chat 预算时改用 chat judge（同一套 questions → 同形状 answers，无压缩），超过 chat 预算才失败关闭；`preprocess.mode=always` 保留 Chat 压缩 + Jev 的兼容路径。Chat 不产生业务结论，业务问题模板、阈值和处置仍由调用方持有。
- 业务无关的 Business Plugin 契约、HTTP 宿主、插件生命周期和公共错误模型。

## 边界约束

- 只保留 AI 编排与本地执行能力，不持有业务状态或业务决策。
- Business Host 只组合调用方注入的插件，不得导入或探测私有 `business-service`。
- `@ai-efficiency/service/contracts` 只发布 Workspace、Repository、Agent 等中性能力的类型契约；不得加入需求、分级、流程、Token、验收、部署或公司系统字段。
- 插件按注册顺序初始化、逆序释放；初始化失败时释放已初始化插件。
- 不接入身份、权限、通知、流程状态、难度规则或外部系统查询。
- 仓库准备只接受 `repositoryUrl`、`branchName`、可选 `sourceBranchName`、目录标识和不透明 metadata，不解释业务字段。`reconcile` 模式会把 `sourceBranchName` 上的已提交和未提交改动以补丁方式迁移到 `branchName`：目标分支是只读基线，冲突部分丢弃旧改动并记录 `discardedPaths`，不 reset、不 force push，且迁移后目标分支原 tip 必须是 HEAD 的祖先。`reconcile` 在复用当前分支时返回 `branchChangedFiles`（相对 origin/main 的分支改动，计算前会刷新 origin/main；即使为空也返回），`cloned` 也会返回该字段；远端目标分支被删除或重建时把本地领先提交快进推送回去。`reuse` 仍只做严格断言。
- 文件同步先完整预检调用方提供的相对路径计划；必需目录要求全部来源有效，必需文件保留首个有效候选的 fallback，任一必需复制项不满足时不得执行任何清理或复制。
- 产物读取只读取调用方指定的 `artifacts` 内文件，不约定固定文件名或解释完成状态。
- 产物写入 `POST /api/workspaces/:workspaceId/artifacts/write` 只接受 `artifacts/` 下的新文件（默认拒绝覆盖、拒绝空内容和路径逃逸），由调用方通过 `publish-workspace` 决定是否提交推送；Service 不解释人工测试结果或 Bug 的业务结构。
- `/api/agent/sessions/cleanup`（可选 body `retentionDays`/`keepPerWorkspace`/`dryRun`）与 `/api/agent/sessions/:sessionId/purge` 是内部调试用会话回收口子，无 UI；purge 对运行中会话返回 409。
- 会话存储按保留策略自动回收：hydrate 后在服务内定时（`AGENT_SESSION_CLEANUP_INTERVAL_MS`）回收超过 `AGENT_SESSION_RETENTION_DAYS`（默认 60）天空闲会话，每个工作区至少保留最新 `AGENT_SESSION_KEEP_PER_WORKSPACE`（默认 1）条，跳过运行中会话；删除采用 rename 到 `agent/trash` 后物理删除，残留 trash/tmp 在下次回收清理，损坏或缺失 meta 的目录在 hydrate 时跳过而不阻塞启动。
- 会话维护接口仅供内部调试：`POST /api/agent/sessions/cleanup` 按需触发回收（支持 `dryRun`），`POST /api/agent/sessions/:sessionId/purge` 定向物理删除单个会话；两者不面向 Web UI，运行中会话返回 409。
- Agent 新建会话只接受 `workspaceId`、必填 `workspacePath`、分支、可选 `alias`、可选 `persistDeltas` 和不透明 `metadata`；`persistDeltas=false` 时跳过增量 delta 事件（供无实时订阅的自动化会话使用）；路径必须属于已准备的正式工作区，不得隐式创建普通目录；不得接收或持久化新 scope、owner 或业务身份，不得解释 `metadata` 键值或据此执行业务逻辑。
- Agent 续接只按 `sessionId` 定位，不在 AI Service 执行用户访问判断；旧身份、scope 与未知字段只允许用于读取兼容并在内部 round-trip 写回，不得进入公开投影或驱动 Agent 行为。
- 公开会话响应使用 `workspacePath`，不得暴露 runtime 内部 `cwd`。
- 文件和 Git 操作必须绑定当前工作区，并保持路径边界校验。
- 不主动删除历史运行数据；通用会话重绑定只能按调用方给出的旧 workspaceId 与规范化路径定向更新 meta，不搬移物理工作区。
- `POST /api/workspaces/:workspaceId/delete` 是显式删除任务工作区的入口：必须位于 `WORKSPACES_ROOT_DIR` 内、不能是绑定工作区、目录存在时必须是 Git 仓库；删除前归档空闲会话并终止残留进程，与 Agent 活动和工作区重建原子互斥；目录不存在按幂等成功返回。供 Business Service 在人工发布成功后释放磁盘，Service 自身不主动删除工作区。
- `ALL_REPOS_ROOT_DIR` 配置本地仓库镜像根目录（默认主工程根 `all-repos/`）；交付仓库与知识库只从镜像初始化。任务工作区从模板镜像克隆并创建目标分支；工作区初始化通过通用 Provisioner 接口，不内置任何外部平台 CLI。物料、`background/raw/` 与 `repos/` 由调用方流程负责。
- `KNOWLEDGE_REPOSITORY_URL` 配置知识仓库远端地址；知识仓库位于 `<ALL_REPOS_ROOT_DIR>/<KNOWLEDGE_REPOSITORY_DIR>`，镜像缺失时按该地址自动克隆。`KNOWLEDGE_REPOSITORY_BRANCH` 配置来源分支并默认 `main`；`KNOWLEDGE_REPOSITORY_DIR` 配置本地目录名，默认 `knowledge`。
- 本地部署通过 `AI_SERVICE_DATA_ROOT_DIR` 提供可写数据目录，并通过 `OPENCODE_BIN_DIR` 提供 Agent CLI。
- 默认从仓库根 `.env` 加载配置；`AI_EFFICIENCY_ENV_PATH` 仅用于显式覆盖配置文件路径。

## 验证

```bash
pnpm --filter @ai-efficiency/service run check
pnpm --filter @ai-efficiency/service run build
pnpm --filter @ai-efficiency/service run test
```

这些命令从主工程根目录执行。不得自行启动服务。请求级测试只允许使用短生命周期 `app.listen(0)`；生命周期测试使用 fake app。
