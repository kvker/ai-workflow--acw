# AGENTS.md

本目录是通用工作流参考实现，包名 `@ai-efficiency/flow-service`。它只演示节点引擎、handoff、返工/阻断和人工节点，不包含公司业务适配。

## 目录

| 路径 | 职责 |
|------|------|
| `src/domain/` | 工作流与任务的类型、示例工作流定义 |
| `src/engine/` | 节点推进、门禁结果处理、返工与阻断 |
| `src/skills/` | `SkillRunner` 契约、默认执行器、handoff 存储 |
| `src/store/` | `TaskStore` 契约、内存与文件实现 |
| `src/http/` | Express 应用、启动与配置 |
| `src/config/` | 根 `.env` 加载 |
| `src/runtime/` | 两层 Loop、普通 SkillRegistry 运行时、harness 与 mock |
| `docs/` | 运行时设计决策与历史提案 |
| `app.ts` | 进程入口 |
| `test/` | 引擎与 HTTP 测试 |
| `openapi.yaml` | 对外契约 |

## 边界

- 不持有业务状态、身份、权限、通知、部署或外部系统查询。
- 不直接执行 Agent 会话；真实执行通过 `SkillRunner` 接入 AI Service 或使用方服务。
- 不读取或输出凭据；示例与测试使用假值。
- 默认 `SkillRunner` 只返回占位通过，不能用于生产判定。
- `SkillRunner.run` 接收截至当前节点的 `handoffs`，真实执行器据此读取上游结果。

## 状态模型

- `Task.state.status`：`pending` / `in_progress` / `completed` / `blocked`。
- `currentNodeId` + `currentAction`：当前节点与动作；人工节点 `currentAction` 为 `null`。
- `nodes[nodeId]`：节点状态、尝试次数、最近错误；每次执行动作或提交 handoff 时递增。
- `reworkCounts[nodeId]`：业务返工次数；超过 `maxRework` 后阻断。
- `failedCount`：技术失败次数；任意动作成功后清零。
- `nodeRoundStartedAt[nodeId]`：节点轮次开始时间；返工或恢复时更新。
- handoff 写入 `HandoffStore`，不进入 `TaskStore`；文件实现按生成时间保留历史。

## 动作与门禁

| 动作 | 通过后 | 拒绝后 |
|------|--------|--------|
| `in` | 进入 `do` | 回到 `in` |
| `do` | 进入 `out` | 回到 `do` |
| `out` | 节点完成，进入下一节点 | 回到 `do` |

`needs_human` / `error` 直接阻断，保留 `blockedReason` 和节点 `lastError`；`POST /api/tasks/{taskId}/resume` 从阻断恢复到当前动作。

## 验证

```bash
pnpm run check
pnpm run build
pnpm run test
```

新增或修改节点后，至少验证：完整推进、出口拒绝返工、超过返工上限阻断、阻断恢复、人工节点完成、HTTP 创建/启动/执行。
