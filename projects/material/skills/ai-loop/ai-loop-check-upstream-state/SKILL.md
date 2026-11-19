---
name: ai-loop-check-upstream-state
description: 检查上游流程节点是否已完成、当前自动节点是否符合预期。供 pm-in、dev-in、test-in 的入口门禁调用。
---

# 上游状态检查

## 使用时机

入口门禁节点第一步。确认上游节点已按流程完成，当前节点是允许进入的节点。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`
- `workflow_state`
- 期望上游节点与状态路径（由 pipeline 的 `args` 给出）

## 判定规则

按期望路径逐项核对：

| 目标节点 | 必须满足 |
| --- | --- |
| `prd` | 任务已通过分级 gate，且当前自动节点为 `prd` |
| `development` | `workflow_state.product.children.prd=completed` |
| `testing` | `workflow_state.delivery.children.development=completed` |

- `passed`：期望路径状态全部满足。
- `rejected`：任一期望状态未完成，或当前节点与目标节点不一致。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/upstream-state.json`：

```json
{
  "step_id": "upstream-state",
  "skill": "ai-loop-check-upstream-state",
  "status": "passed",
  "evidence": { "node": "prd", "workflow_state_path": "task.grading_gate" },
  "outputs": {}
}
```

## 错误码

- `UPSTREAM_STATE_NOT_READY`：上游节点未完成或当前节点不匹配。

## 边界

- 只读流程状态，不修改 `workflow_state`。
- 不检查产物内容，产物检查由 `ai-loop-check-artifact` 负责。
- 不访问外部任务系统。
