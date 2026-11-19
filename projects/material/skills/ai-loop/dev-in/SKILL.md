---
name: dev-in
description: 开发阶段入口门禁的编排节点。按 pipeline 校验上游 PRD 状态与产物，聚合后写交接物；graphify-out 由代码层在本节点 passed 后检查。
---

# 开发阶段入口门禁（编排）

## 使用时机

PRD 出口通过、准备进入开发阶段时调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `development`）、`skill_id`
- `workflow_state.product.children.prd`
- `artifacts/prd.md`
- 目标仓库路径与目标分支清单

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/development-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `upstream-state` | `ai-loop-check-upstream-state` | PRD 节点是否已完成 |
| `artifact` | `ai-loop-check-artifact` | `artifacts/prd.md` 存在且非空 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- 只做 PRD 就绪性检查，不做技术方案评审。
- 不检查 graphify-out，该检查由代码层在本节点通过后执行。
- 不访问外部任务系统，不推进流程状态。

## 边界

- 不内联检查规则，不跳过 `blocking: true` 步骤。
- 不修改 `repos/` 代码。
