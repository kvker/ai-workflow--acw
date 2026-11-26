# 工作单元

## 清单

| 工作单元 | 路径 | 类型 | 主要用途 |
|---------|------|------|----------|
| AI 物料库 | `projects/material/` | 文档与配置物料库 | 维护角色 Agent、Skills、背景知识和稳定规则 |
| 工作区模板 | `projects/workspace/` | 运行时工作区模板 | 提供人工与自动化两种工作区的目录骨架和状态约束 |
| AI Service | `projects/ai-service/` | 服务运行时 | 提供工作区、Agent 会话、Chat/Intent 转发与插件宿主 |
| 工作流服务 | `projects/flow-service/` | 工作流编排参考实现 | 提供节点、门禁、交接物、Skill Runner、重试与阻断 |
| Web 端 | `projects/web/` | 前端应用 | 提供工作流看板与研发效能工作台 |

## projects/material

- **定位**：AI 物料库，集中管理角色、技能、背景知识和稳定规则；只维护物料资产，不实现业务代码，不记录项目过程态。
- **来源**：`projects/material/README.md`、`projects/material/AGENTS.md`。

### 目录

| 目录 | 职责 |
|------|------|
| `agents/` | 角色身份、职责、触发和路由规则；注册表在 `agents/AGENTS.md` |
| `skills/` | 可复用执行步骤、检查清单、模板和脚本文档 |
| `background/` | 业务域知识、项目上下文、产品与设计材料、playbook |
| `conventions/` | 需要长期遵守的稳定规则 |

四个目录按三组划分：

- `ai-loop/`：自动线，含节点顺序、门禁、审查 Agent 和交接物。
- `manual/`：人工辅助线。
- `shared/`：两条线共用的角色、规则和背景。

### 规模

| 类别 | 数量 |
|------|------|
| Skill（`SKILL.md`） | 63：`ai-loop` 28、`manual` 23、`shared` 12 |
| 已实现 Agent | 6，另有 4 个预留（来源：`agents/AGENTS.md`） |
| `background/` 文档 | 25 个 Markdown（含分组 `AGENTS.md`） |
| `conventions/` 文档 | 18 个 Markdown（含分组 `AGENTS.md`） |

### 当前清理重点

- 原人工辅助线目录已重命名为 `manual/`，个人化角色名已改为通用角色名。
- 公司专属 Skill、内部项目映射、内部部署知识、真实 OpenAPI 数据已从框架删除；需要时由业务分支或使用方物料库提供。
- 核心只保留通用方法论、模板、检查清单和通用角色。

### 可使用动作

物料库自身没有 `package.json`、`Makefile` 或 CI 配置，脚本类动作由各技能文档声明。清理后保留的通用动作以各 `SKILL.md` 为准；提交前引用检查：

```bash
cd projects/material
python3 skills/shared/material-ref-audit/scripts/check_refs.py
```

## projects/workspace

- **定位**：运行时工作区模板，刻意保持精简，不承载物料体系；创建或切换流程时由外部物料注入当前所需内容。
- **来源**：`projects/workspace/README.md`、`projects/workspace/AGENTS.md`。

### 目录

| 目录 | 职责 |
|------|------|
| `background/` | 当前流程的背景材料和业务上下文 |
| `background/raw/` | 原始需求、需求草稿和维护文件的唯一位置 |
| `artifacts/` | 白名单约束下的固定阶段产物，状态事实源 |
| `conventions/` | 当前流程需遵守的规范 |
| `repos/` | 运行时挂载的业务代码仓库，不提交内容 |
| `tmp/` | 草稿、日志等非固定生成物 |
| `.agents/skills/`、`.codex/agents/` | 运行时注入的 Skills 和 Agent 定义 |

### 双模式

- **人工模式**：状态以 `artifacts/` 下的固定产物文档为准。
- **自动模式**：状态以 `workflow_state` 和 `artifacts/{node}-handoff.json/.md` 为准。

模板默认给“产品 → 研发 → 测试 → 归档”作为示例流程；新增工作流时替换节点定义和 `artifacts/AGENTS.md` 白名单。

### 当前清理重点

- 修复 `.gitignore` 把 `conventions/**`、注入目录整体忽略的问题。
- 删除 `artifacts/prd-token.md` 一类实例状态。
- 修正 `.codex/skills/`、`.opencode/skills/` 与实际的路径偏差。
- 补齐两种模式的状态契约。

### 可使用动作

模板本身没有脚本、构建配置或 CI 配置，后续动作来自注入的 Skills。

## projects/ai-service

- **定位**：中性 AI 运行时，包名 `@ai-efficiency/service`（0.2.0）；用 Node.js、Express 和 CommonJS 提供 AI 编排、本地执行能力与 Business Plugin 宿主。
- **来源**：`projects/ai-service/README.md`、`projects/ai-service/AGENTS.md`、`package.json`。

### 目录

| 目录 | 职责 |
|------|------|
| `src/app/` | Express 组装与会话 hydrate、HTTP 启动、幂等资源关闭 |
| `src/business/` | Business Plugin 契约、`createBusinessHost`、公共错误模型和插件生命周期 |
| `src/routes/` | HTTP 路由：Agent、Workspace、知识仓库、Chat、Intent |
| `src/services/` | 工作区、仓库、会话、文件同步、判定编排等能力实现 |
| `src/contracts/` | `@ai-efficiency/service/contracts` 的类型契约来源，只描述中性能力 |
| `src/config/`、`src/utils/` | 根 `.env` 加载、Agent runtime 配置、Git 署名与通用工具 |
| `test/` | 41 个 `.test.ts`；请求级测试使用短生命周期 `app.listen(0)` |

### 对外能力

| 路由族 | 用途 |
|--------|------|
| `/api/agent` | 通过 `@opencode/client`（OpenCode V2）创建工作区会话、执行对话、读取事件、处理本地附件 |
| `/api/workspaces` | 准备本地 Git 工作区、文件清单与同步计划、产物读写、工作区 reset 与 delete |
| `/api/knowledge-repository` | 更新本地知识仓库、查询状态并列出目录 |
| `/api/chat` | 中性 OpenAI 兼容 Chat Completions 转发，返回原文与可解析 JSON |
| `/api/intent/judge`、`/api/intent/analyze` | typed judgment 转发与按 token 预算的判定通道编排 |
| `/` | 健康检查 |

### 边界与清理重点

- 不持有业务状态、业务决策、身份、权限、流程状态、通知或外部系统查询。
- 工作区初始化从模板镜像克隆并创建分支；采集/守护是可选钩子，默认返回 `skipped`。知识库本地目录由 `KNOWLEDGE_REPOSITORY_DIR` 配置，默认 `knowledge`。
- 交付仓库与知识仓库只从 `ALL_REPOS_ROOT_DIR` 镜像初始化；工作区从模板镜像克隆。

### 可使用动作

```bash
cd projects/ai-service
pnpm run check
pnpm run test
pnpm run build
pnpm run start
```

从根 workspace 也可以执行 `pnpm --filter @ai-efficiency/service run <script>`。

## projects/flow-service

- **定位**：通用工作流参考实现，包名 `@ai-efficiency/flow-service`（0.1.0）；用节点引擎演示“产品 → 研发 → 测试 → 人工归档”，不包含公司业务适配。
- **来源**：`projects/flow-service/README.md`、`projects/flow-service/AGENTS.md`、`package.json`、`openapi.yaml`。

### 目录

| 目录 | 职责 |
|------|------|
| `src/domain/` | 工作流与任务类型、示例工作流定义 |
| `src/engine/` | 节点推进、门禁结果处理、返工与阻断 |
| `src/skills/` | `SkillRunner` 契约、默认执行器、handoff 存储 |
| `src/store/` | `TaskStore` 契约、内存与文件实现 |
| `src/http/` | Express 应用、启动与配置 |
| `app.ts` | 进程入口 |
| `test/` | 引擎与 HTTP 测试 |
| `openapi.yaml` | 对外 HTTP 契约 |

### 能力

- 工作流定义：节点、`in` / `do` / `out` 动作、人工节点。
- 任务生命周期：创建、启动、执行、提交 handoff、完成人工节点。
- 门禁结果：`passed` / `rejected` / `needs_human` / `error`。
- 返工与阻断：按节点累计返工次数，超过上限后阻断。
- 可替换：`SkillRunner`、`TaskStore`、`HandoffStore`。

### 可使用动作

```bash
cd projects/flow-service
pnpm run check
pnpm run test
pnpm run build
pnpm run start
```

从根 workspace 也可以执行 `pnpm --filter @ai-efficiency/flow-service run <script>`。

## projects/web

- **定位**：通用工作流看板（`@ai-efficiency/web` 0.1.0），React 19 + TypeScript + Vite；只消费 `flow-service` 的通用 API，不包含公司业务字段、身份登录、发布流水线或固定泳道逻辑。
- **来源**：`projects/web/README.md`、`projects/web/AGENTS.md`、`package.json`。

### 目录

| 路径 | 职责 |
|------|------|
| `src/pages/` | 任务列表、任务详情、工作流定义 |
| `src/components/` | 布局、状态徽标等通用组件 |
| `src/api.ts`、`src/types.ts` | Flow Service HTTP 客户端与类型 |
| `e2e/` | Playwright 用例（路由拦截模拟 API） |
| `vite.config.ts` | Vite 配置；从根 `.env` 加载 `WEB_*` / `VITE_*` |

### 页面

| 路径 | 用途 |
|------|------|
| `/` | 任务列表：创建任务、查看状态和当前节点 |
| `/tasks/:taskId` | 任务详情：状态、节点、执行动作、手动 handoff、handoff 记录 |
| `/workflow` | 工作流定义与节点/Skill 映射 |

### 可使用动作

```bash
cd projects/web
pnpm run dev
pnpm run build
pnpm run lint
pnpm run test:e2e
```

E2E 需要一个已启动的前端地址（`E2E_BASE_URL`，默认 `http://127.0.0.1:13100`）；测试通过 Playwright 路由拦截模拟 API，不自动启动服务。默认使用系统 Chrome，可通过 `PLAYWRIGHT_CHANNEL` 覆盖。

## 刷新记录

| 日期 | 变化 |
|------|------|
| 2026-11-17 | 初始化工作单元事实清单 |
| 2026-11-17 | 新增 `ai-service`、`flow-service` 工作单元 |
| 2026-11-17 | 新增 `cli`、`web` 工作单元 |
| 2026-11-18 | 移除 `cli`；改为五个工作单元；记录元框架清理状态与双模式 |
| 2026-11-18 | 完成元框架清理：manual 线、通用 flow-service、通用 Web、干净检出验证 |
