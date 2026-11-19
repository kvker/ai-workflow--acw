# AI Efficiency Service

Service 是基于 Node.js、Express 和 CommonJS 的可开源平台运行时。它同时提供 AI 编排、本地执行能力，以及业务无关的 Business Plugin Host。

## Business Plugin SDK

公开包入口 `@ai-efficiency/service` 导出 `BusinessPlugin`、`createBusinessHost`、`createApp`、`startService` 和公共错误契约。具体业务工程负责装配插件，Service 不依赖任何公司实现：

```ts
import { createApp, createBusinessHost } from '@ai-efficiency/service'

const host = createBusinessHost({ plugins: [businessPlugin] })
const app = createApp({ router: host.router })
```

## 通用类型契约

`@ai-efficiency/service/contracts` 是业务无关的 type-only 子入口，前置发布已经实现的工作区、仓库准备和 Agent 会话 HTTP DTO。声明由 TypeScript 源码构建生成，不需要手工维护 `.d.ts`：

```ts
import type {
  CreateAgentSessionRequest,
  PrepareRepositoriesRequest,
  PrepareWorkspaceInput,
} from '@ai-efficiency/service/contracts'
```

该入口只描述 Service 的中性执行能力，不包含需求、分级、交付流程、Token、验收或部署等 Business Service 语义。

## 服务边界

- `/api/agent`：通过 `@opencode/client`（OpenCode V2）创建工作区会话、执行对话、读取事件和处理本地附件。
- `/api/workspaces`：准备本地 Git 工作区、处理本地文件与产物、执行显式文件同步计划和准备关联仓库。
- `/api/knowledge-repository`：更新本地知识仓库、查询状态并列出目录。
- `/api/chat`：按调用方给定的 `messages`（可选 `model`、`temperature`、`responseFormat`）转发 OpenAI 兼容 Chat Completions，返回 `content`（原文）和可解析的 `json`；模型与地址由 `CHAT_BASE_URL`、`CHAT_API_KEY`、`CHAT_MODEL`、`CHAT_TIMEOUT_MS` 配置。接口不持有业务语义，判定规则与提示词全部由调用方提供。
- `/api/intent/judge`：按调用方给定的 `input`、`questions`（`predicate` / `choice` / `score`）和可选 `model` 转发类型化判断接口，返回 typed `answers`、模型与用量；模型与地址由 `INTENT_BASE_URL`、`INTENT_API_KEY`、`INTENT_MODEL`、`INTENT_TIMEOUT_MS` 配置。接口不持有业务语义，问题模板、阈值和处置策略全部由调用方提供。
- `/api/intent/analyze`：在 `/judge` 之上提供中性判定编排：按调用方 `judge`（`auto` / `jev` / `chat`）与 token 预算路由判定通道。`auto` 在预算内调用 Jev，超出 Jev 预算但未超过 chat 预算时改用 chat judge——同一套 typed `questions` 交给 Chat 模型直接作答，返回与 Jev 同形状的 `answers`，不做有损压缩；`preprocess.mode=always` 仍保留 Chat 压缩 + Jev 的兼容路径。结果额外返回 `judge` 标明实际通道。问题模板、阈值与处置仍由调用方提供。
- `/`：健康检查。

业务身份、权限、流程状态、难度规则、通知、账号登录和上游仓库解析均由外部 Business Plugin 负责。Service 的 AI 模块只接收已解析的中性执行参数，不持有业务状态，也不调用业务系统查询上下文。

新建 Agent 会话只接受 `workspaceId`、必填 `workspacePath`、分支、可选 `alias`、可选 `persistDeltas` 和不透明 `metadata`；`persistDeltas=false` 时跳过增量 delta 事件（供无实时订阅的自动化会话使用）；续接操作只使用 `sessionId`。`workspacePath` 必须先由工作区接口准备、已存在且位于允许的正式工作区根目录内，Service 不再为 Agent 会话隐式创建普通目录。Service 不接收业务 scope 或 owner 身份，也不执行用户访问判断。`metadata` 是不透明调用方数据，服务不解释其键值或据此执行业务逻辑。历史会话的旧字段只在读取入口用于推导通用工作区字段，并作为内部兼容载荷原样写回；它们不进入公开响应或 Agent 行为。

AI Service 不按历史 `branch/actor` 命名规则搜索旧工作区。调用方需要继续使用旧目录时，必须在准备工作区或创建会话时显式传入允许根目录内的 `workspacePath`。

内部调试用会话回收接口（无 UI，仅供内部服务/运维调用）：

- `POST /api/agent/sessions/cleanup`：按需触发一次会话回收，body 可选 `retentionDays`、`keepPerWorkspace`、`dryRun`；`dryRun=true` 只返回将被删除的会话 ID 列表，不落盘、不删除。
- `POST /api/agent/sessions/:sessionId/purge`：定向物理删除单个会话（含软删/归档会话）；运行中会话返回 409。

`POST /api/agent/sessions/cleanup` 与 `POST /api/agent/sessions/:sessionId/purge` 是仅内部使用的会话维护接口，不面向 Web UI：前者按需触发保留期回收，可选 body `{ retentionDays, keepPerWorkspace, dryRun }`（`dryRun=true` 只返回候选不删除）；后者定向物理删除指定会话（含已软删会话），运行中会话返回 409。日常无需调用，仅供排查磁盘占用或删除异常会话。

`POST /api/agent/sessions/rebind-workspace` 是业务无关的本地兼容能力：调用方提供旧 `workspaceId` 列表、目标 `workspaceId` 和工作区路径，Service 只更新旧 ID 与规范化路径同时匹配的会话；重复调用保持幂等，不解释这些 ID 的业务含义。重绑定同时进入全部源工作区、目标工作区和目标物理路径的活动门禁，任一工作区或该路径正在 reset 时拒绝迁移；匹配到运行中会话时整体拒绝，reset 已失效的会话不再迁移。

默认物理目录映射对满足路径/Git 约束的短小写 ID 保持原名，常规其他 ID 使用 UTF-8 十六进制，异常 Unicode 使用 UTF-16 code unit 编码，超长 ID 使用固定长度 SHA-256。路由、会话和重绑定只用裁剪结果判空，不裁剪实际 ID；该映射不解析业务语义，并避免大小写、特殊字符、首尾空白、异常 Unicode 或文件名长度导致目录冲突。

调用方省略 `branchName` 时，默认 Git 分支使用独立编码：安全小写 ID 保持 `workspace-<id>`，其他 ID 使用 `opaque-workspace/<encoded>`。文件系统目录名不会直接充当 Git ref，编码分支也不会与旧 `workspace-*` 分支形成 Git ref 前缀冲突。

文件接口同样保持中性：`POST /api/knowledge-repository/inventory` 按调用方给定的相对根目录返回目录清单和对应 Git revision，`POST /api/workspaces/:workspaceId/files/inventory` 返回工作区目录清单；`POST /api/workspaces/:workspaceId/files/sync-from-knowledge` 可校验清单对应的 `knowledgeRevision`，版本漂移时返回 `stale` 且不修改工作区，否则先完整预检调用方给定的清理与复制计划。必需目录的全部来源必须存在且类型正确，必需文件从候选路径中选择首个可用项，任一必需项无法满足时保持工作区不变。Service 不判断需要选择哪些领域或角色。`POST /api/workspaces/:workspaceId/artifacts/read` 读取调用方指定的产物文件，不推断固定文件名或完成状态。

`POST /api/workspaces/:workspaceId/capture/start` 与 `POST /api/workspaces/:workspaceId/capture/stop` 是可选的外部生命周期钩子：通用运行时默认返回 `skipped`，不启动任何采集或守护进程；需要采集时由调用方注入实现。接口不删除工作区、不改变分支。

`POST /api/workspaces/:workspaceId/reset?branchName=<branch>&resetToken=<token>` 用于显式重建多工作区根内的单个工作区：Service 在工作区锁内删除本地目录，再从模板镜像重新克隆并创建目标分支；远端不存在目标分支时从模板 `main` 创建本地目标分支。`resetToken` 是调用方持久化的单次重建代次，成功后通过原子 rename 在 `.git` 提交代次与分支回执；同一工作区和同一代次重试时直接复用已完成的工作区。最终回执存在但内容损坏时接口返回 409 并保留工作区。接口不删除或改写远端分支，也不接受 `WORKSPACE_ROOT_DIR` 绑定的单工作区。

## 配置

- `AI_SERVICE_PORT`、`AI_SERVICE_HOST`：监听端口和地址；当前根 `.env.example` 配置为 `13102` 与 `0.0.0.0`。
- `WORKSPACE_ROOT_DIR`：绑定单个现有工作区。
- `WORKSPACES_ROOT_DIR`：多个本地工作区的根目录。
- `ALL_REPOS_ROOT_DIR`：本地仓库镜像根目录（默认为主工程根 `all-repos/`，被 Git 忽略）；交付仓库与知识库只从该镜像初始化，镜像缺失时自动从对应远端下载，损坏或更新失败时任务报错并需人工检修。
- `AI_SERVICE_DATA_ROOT_DIR`：Agent 会话数据目录。
- `KNOWLEDGE_REPOSITORY_URL`：知识仓库远端地址；知识仓库位于 `<ALL_REPOS_ROOT_DIR>/<KNOWLEDGE_REPOSITORY_DIR>`，镜像缺失时自动按该地址克隆建立。
- `KNOWLEDGE_REPOSITORY_BRANCH`：知识仓库来源分支，未配置时默认 `main`。
- `KNOWLEDGE_REPOSITORY_DIR`：知识仓库本地目录名，未配置时默认 `knowledge`。
- `TEMPLATE_REPO_URL`：创建新工作区使用的模板仓库。
- `CHAT_MODEL_PROVIDER`：Agent runtime provider 名，默认 `deepseek`（同时作为 `agent.runtime.json` 的 provider key 与模型前缀）。
- `CHAT_MODEL`：Agent runtime 与中性 Chat 转发共用的裸模型 id，默认 `deepseek-flash`；`agent.runtime.json` 的模型清单键也引用它。
- `CHAT_MODEL_NAME`：模型展示名，默认 `DeepSeek Flash`。
- `CHAT_MODEL_VARIANT`：Agent runtime 默认模型变体，默认 `medium`（中）。
- `CHAT_BASE_URL`：OpenAI 兼容 API 地址，默认 `https://api.deepseek.com/v1`；`agent.runtime.json` 的 provider 与 `/api/chat` 共用。
- `CHAT_API_KEY`：OpenAI 兼容 API Key，必须配置在项目根 `.env` 中；项目不会回退读取用户级 OpenCode 凭据。
- `CHAT_TIMEOUT_MS`：中性 `/api/chat` 单请求超时，默认 `60000`。
- `INTENT_BASE_URL` / `INTENT_API_KEY` / `INTENT_MODEL` / `INTENT_TIMEOUT_MS`：中性 `/api/intent/judge` 的判断模型地址、凭据、模型 ID 和单请求超时；未配置时接口返回 `INTENT_CONFIG_MISSING`。
- `INTENT_INPUT_TOKEN_BUDGET`（默认 24000）、`INTENT_INPUT_TOKEN_BUDGET_MAX`（默认 24000）：Jev 单次 token 预算与其绝对硬上限；请求里的 `preprocess.maxInputTokens` 不得超过两者较小值。
- `INTENT_CHAT_INPUT_TOKEN_BUDGET`（默认 96000）：chat judge 单次 token 预算；仍超出时失败关闭并要求按章节拆分。
- `INTENT_JUDGE_STRATEGY`（默认 `auto`）、`INTENT_CHAT_JUDGE_MODEL`（留空复用 `CHAT_MODEL`）、`INTENT_CHAT_JUDGE_TIMEOUT_MS`（默认 180000）、`INTENT_CHAT_JUDGE_MAX_OUTPUT_TOKENS`（默认 4000）、`INTENT_CHAT_REASONING_EFFORT`（默认 `none`，关闭思考提速）、`INTENT_CHAT_EXTRA_BODY`（JSON，供应商专有参数透传）。
- `INTENT_PREPROCESS_CHAT_INPUT_TOKEN_BUDGET`（默认 120000）、`INTENT_PREPROCESS_MODEL`、`INTENT_PREPROCESS_TIMEOUT_MS`（默认 120000）、`INTENT_PREPROCESS_MAX_OUTPUT_TOKENS`（默认 8000）：仅 `preprocess.mode=always` 的兼容压缩路径使用。
- `OPENCODE_CONFIG`：项目级 Agent runtime 配置文件，默认使用 `agent.runtime.json`。
- `OPENCODE_BIN_DIR`：打包环境中的 Agent CLI 目录。
- `AGENT_GLOBAL_SKILL_ROOTS`：Agent CLI 全局 Skill 根目录（逗号分隔），用于 Agent 建议列表读取已安装 Skill；未配置时不读取全局 Skill。
- `AGENT_SESSION_RETENTION_DAYS`：会话保留天数，默认 `60`。
- `AGENT_SESSION_KEEP_PER_WORKSPACE`：每个工作区至少保留的最新会话数，默认 `1`；设为 `0` 时不额外保留，超过保留期的会话（含工作区最新一条）都会被回收。
- `AGENT_SESSION_CLEANUP_INTERVAL_MS`：会话回收检查间隔，默认 `3600000`。
- `AGENT_SESSION_CLEANUP_ENABLED`：设为 `false` 关闭服务内会话回收，默认开启。
- `GIT_AUTHOR_NAME`、`GIT_AUTHOR_EMAIL`、`GIT_COMMITTER_NAME`、`GIT_COMMITTER_EMAIL`：Git 提交署名，四项均必填，服务启动时校验；用于把 AI Loop 产生的提交固定归属到自动化操作人。

所有子工程均从仓库根 `.env` 加载配置，该文件不纳入 Git。首次配置时在仓库根目录执行：

```bash
cp .env.example .env
```

默认配置把会话数据放在根工程的 `service-data/`，把 `/api/workspaces` 管理的 Git 工作区
放在 `workspaces/`。所有 Agent 会话都必须显式绑定其中一个已准备的工作区。默认模型为
`deepseek/deepseek-flash`（由 `CHAT_MODEL_PROVIDER` 与 `CHAT_MODEL` 组合），默认模型变体为
`medium`（中）。模型地址和凭据通过 `CHAT_BASE_URL`、`CHAT_API_KEY` 从项目根 `.env`
加载，不依赖部署机器的 OpenCode provider 认证。

`AI_SERVICE_DATA_ROOT_DIR`、`WORKSPACES_ROOT_DIR` 与 `ALL_REPOS_ROOT_DIR` 等
相对路径仍以 `projects/ai-service` 为基准解析。需要临时使用其他配置文件时，可设置
`AI_EFFICIENCY_ENV_PATH` 显式覆盖根 `.env`。

## 验证

```bash
pnpm --filter @ai-efficiency/service check
pnpm --filter @ai-efficiency/service test
```

## 运行

```bash
pnpm install
pnpm --filter @ai-efficiency/service build
pnpm --filter @ai-efficiency/service start
```

这些命令从主工程根目录执行，并按根 `.env` 的 `AI_SERVICE_HOST`、`AI_SERVICE_PORT` 监听；当前模板为 `0.0.0.0:13102`。`src/app/createApp.ts` 只组装 Express middleware 和路由；`src/app/startService.ts` 负责会话 hydrate、HTTP listen 和幂等资源关闭。

生产环境可以执行 `pnpm --filter @ai-efficiency/service deploy:pm2` 构建并重载 PM2。PM2 将标准输出和错误输出分别写入根 `.env` 中 `AI_EFFICIENCY_LOG_DIR` 指定目录下的 `ai-service.log` 与 `ai-service-error.log`；目录默认为 `/opt/ai-efficiency`，发布前需由运行环境创建并授予写权限。
