# AI Workflow Flow Service

通用工作流参考实现：用一套节点引擎演示“产品 → 研发 → 测试 → 人工归档”，并保留可替换的 Skill、存储和 handoff 接口。

它不包含任何公司业务适配。业务实现、外部系统集成和真实数据保留在业务分支或使用方自己的工程中。

## 能力

- 工作流定义：节点、`in` / `do` / `out` 动作、人工节点。
- 任务生命周期：创建、启动、执行、提交 handoff、阻断恢复、完成人工节点。
- 门禁结果：`passed` / `rejected` / `needs_human` / `error`。
- 返工与阻断：按节点累计返工次数；技术失败单独计数；超过上限或异常后阻断，可调用 `resume` 恢复。
- 可替换实现：`SkillRunner`、`TaskStore`、`HandoffStore`。
- HTTP API 与最小 OpenAPI 契约。

## 快速开始

```bash
pnpm install
pnpm run check
pnpm run test
pnpm run dev
```

默认监听 `127.0.0.1:13104`，数据写入 `./data/`。服务启动时会尝试加载仓库根 `.env`；也可通过环境变量覆盖：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `FLOW_SERVICE_HOST` | `127.0.0.1` | 监听地址 |
| `FLOW_SERVICE_PORT` | `13104` | 监听端口 |
| `FLOW_DATA_DIR` | `./data` | 任务与 handoff 数据目录 |
| `FLOW_ENV_PATH` | 根 `.env` | 显式指定环境文件 |

## HTTP API

| 方法 | 路径 | 用途 |
|------|------|------|
| GET | `/health` | 健康检查 |
| GET | `/api/workflow` | 当前工作流定义 |
| GET / POST | `/api/tasks` | 列出 / 创建任务 |
| GET | `/api/tasks/{taskId}` | 读取任务 |
| POST | `/api/tasks/{taskId}/start` | 启动任务 |
| POST | `/api/tasks/{taskId}/run` | 执行当前动作并写 handoff |
| POST | `/api/tasks/{taskId}/handoff` | 提交外部 handoff |
| POST | `/api/tasks/{taskId}/complete` | 完成人工节点 |
| POST | `/api/tasks/{taskId}/resume` | 从阻断状态恢复 |
| GET | `/api/tasks/{taskId}/handoffs` | 列出 handoff 历史 |

示例：

```bash
curl -s -X POST http://127.0.0.1:13104/api/tasks \
  -H 'content-type: application/json' \
  -d '{"title":"示例任务","description":"演示工作流"}'

curl -s -X POST http://127.0.0.1:13104/api/tasks/<taskId>/start
curl -s -X POST http://127.0.0.1:13104/api/tasks/<taskId>/run
```

## 工作流定义

示例定义在 `src/domain/defaultWorkflow.ts`：

```ts
{
  id: 'default',
  name: '产品 → 研发 → 测试 → 归档',
  nodes: [
    { id: 'product', title: '产品', kind: 'work', inSkill: 'pm-in', doSkill: 'pm-do', outSkill: 'pm-out' },
    { id: 'development', title: '研发', kind: 'work', inSkill: 'dev-in', doSkill: 'dev-do', outSkill: 'dev-out' },
    { id: 'test', title: '测试', kind: 'work', inSkill: 'test-in', doSkill: 'test-do', outSkill: 'test-out' },
    { id: 'archive', title: '归档', kind: 'manual' },
  ],
}
```

节点 ID 与 Skill 名称解耦；产物路径保持不变（如 `artifacts/prd.md`、`artifacts/testing-report.md`）：

| 节点 | in | do | out |
|------|----|----|-----|
| `product` | `pm-in` | `pm-do` | `pm-out` |
| `development` | `dev-in` | `dev-do` | `dev-out` |
| `test` | `test-in` | `test-do` | `test-out` |
| `archive` | 人工 | 人工 | 人工 |

替换节点时：

1. 修改 `nodes` 的 ID、标题、动作和 Skill 名称。
2. 确认 Skill 与节点动作一一对应。
3. 人工节点不配置 Skill，由 `POST /complete` 完成。
4. 保持节点 ID 稳定；状态和 handoff 以节点 ID 关联。

## 扩展点

| 接口 | 默认实现 | 替换方式 |
|------|----------|----------|
| `SkillRunner` | `createPassingSkillRunner`（占位通过） | 接入真实 Agent / Skill 服务 |
| `TaskStore` | `FileTaskStore`（JSON 文件） | 数据库或外部存储 |
| `HandoffStore` | `FileHandoffStore` | 对象存储或数据库 |

`SkillRunner.run` 接收 `{ task, node, action, handoffs }`，返回 `{ result, summary, outputs?, evidence? }`；`handoffs` 是截至当前节点的全部历史，供执行器读取上游结果。引擎负责写入 handoff 并推进状态。

## 与 AI Service 的关系

本服务只负责工作流编排，不直接执行 Agent 会话。接入真实执行时，在 `SkillRunner` 中调用 AI Service 的 `/api/agent` 或 `/api/workspaces`，或调用使用方自己的 Skill 服务。两者通过 HTTP 或适配器解耦，不共享业务状态。

## 验证

```bash
pnpm run check
pnpm run build
pnpm run test
```

测试覆盖：示例工作流完整推进、返工、阻断与恢复、手写 handoff、人工节点和 HTTP 接口。
