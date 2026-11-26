# 目录结构与工作单元职责

> 本文件记录当前工作区的实际目录结构和工作单元职责；内容归属冲突以 [scope](scope.md) 为准。

## 根结构

```text
ai-workflow--acw/
├── AGENTS.md              # AI 协作入口：工作单元路由、Skill 路由、触发规则
├── README.md              # 人类概览
├── package.json           # 根 workspace 入口
├── pnpm-workspace.yaml    # 服务层 workspace 配置
├── .env.example           # 中性环境变量示例
├── knowledge/             # 稳定知识：定位、工作单元事实
├── conventions/           # 工作流契约、流程等级、文档规范、职责边界、长期规则
├── artifacts/             # 任务上下文与归档
│   ├── index.json         # 活跃 Artifact 唯一索引
│   └── _archived/         # 已归档 Artifact（只读）
├── projects/              # 交付物本体
│   ├── material/          # AI 物料库
│   ├── workspace/         # 运行时工作区模板
│   ├── ai-service/        # 中性 AI 运行时
│   ├── flow-service/      # 工作流编排参考实现
│   └── web/               # 工作流看板
└── .agents/               # 运行期 Skills、recipes.json
```

## 工作单元

| 工作单元 | 路径 | 类型 | 职责 |
|---------|------|------|------|
| AI 物料库 | `projects/material/` | 文档与配置物料库 | 维护角色 Agent、Skills、背景知识、稳定规则；不实现业务代码，不记录项目过程态 |
| 工作区模板 | `projects/workspace/` | 运行时工作区模板 | 提供人工与自动化两种工作区的固定骨架和状态约束；运行时由外部物料注入 |
| AI Service | `projects/ai-service/` | TypeScript 服务运行时 | 提供中性 AI 编排、工作区、Agent 会话与判定转发；不持有业务状态 |
| 工作流服务 | `projects/flow-service/` | TypeScript 工作流服务 | 提供节点、门禁、交接物、Skill Runner、重试与阻断；业务适配由使用方分支或物料库提供 |
| Web 端 | `projects/web/` | React + Vite 前端 | 提供通用工作流看板：任务、状态、节点与 handoff |

工作单元的详细事实见 [workspaces](../knowledge/workspaces.md)，各自的行为约束见其根 `AGENTS.md`。

### `projects/material/`

按 `ai-loop/`、`manual/`、`shared/` 三条线管理 `agents/`、`skills/`、`background/`、`conventions/` 四个目录：

- `ai-loop/`：自动线（节点顺序、门禁、审查 Agent）。
- `manual/`：人工辅助线（前端、后端、测试的角色与方法论）。
- `shared/`：两条线共用的角色、规则和背景。

人工辅助线统一使用 `manual/` 命名。

### `projects/workspace/`

同时支持人工与自动化两种模式：

- `background/raw/`：原始需求的唯一位置。
- `artifacts/`：白名单约束下的阶段固定产物；自动模式另有 `{node}-handoff.json/.md`。
- `repos/`：运行时挂载的业务仓库，不提交内容。
- `tmp/`：草稿、日志等非固定生成物。
- `conventions/`、`.agents/skills/`、`.codex/agents/`：由外部物料注入。

### `projects/ai-service/`

`@ai-efficiency/service` 是中性平台运行时，代码按职责分层：

- `src/app/`：Express 组装、启动与关闭。
- `src/business/`：Business Plugin 契约与宿主，供业务工程注入插件。
- `src/routes/`、`src/services/`：Agent、Workspace、知识仓库、Chat、Intent 路由与实现。
- `src/contracts/`：只描述中性能力的 type-only 契约。

工作区初始化通过通用 `WorkspaceProvisioner` 接口完成；核心不内置任何公司平台 CLI。

### `projects/flow-service/`

`@ai-efficiency/flow-service` 是通用工作流参考实现：

- `src/domain/`：Flow/Node/State、示例工作流定义。
- `src/engine/`：WorkflowEngine、节点推进、返工与阻断。
- `src/skills/`：SkillRunner、handoff 存储。
- `src/store/`：TaskStore 的内存与文件实现。
- `src/http/`：通用任务、工作流动作、健康检查。
- `openapi.yaml`：对外契约。

`ai-service`、`flow-service`、`web` 由根 pnpm workspace 统一管理；`flow-service` 通过 `SkillRunner` 与 AI Service 解耦。

### `projects/web/`

`projects/web/` 是通用工作流看板前端：

- `src/pages/`：任务列表、任务详情、工作流定义。
- `src/api.ts`、`src/types.ts`：Flow Service 的通用接口与类型。
- `src/components/`：布局、状态徽标等通用组件。
- `e2e/`：Playwright 用例，路由拦截模拟 API。

## 归属规则

- `projects/` 只承载交付物本体及其强相关变更；计划、TODO、进度、评审记录和任务状态留在 ACW。
- 任务级过程写入 `artifacts/{artifact}/`，工作区级、跨工作单元的稳定事实写入 `knowledge/`，协作规范写入 `conventions/`。
- 新建交付物时在 `projects/` 下创建独立子目录，并补充其根 `AGENTS.md`。

## 敏感与忽略内容

- 不读取、不输出 `.env`、凭据、token 等敏感文件。
- `projects/material/.tmp/` 属本地草稿目录，不作为交付物事实源。
- `projects/workspace/repos/` 下的业务仓库内容不提交。
- 服务工程本地存在 `node_modules/`、`dist/`、`data/`、`test-results/` 等被忽略的构建产物或本地数据，不作为材料事实源。
