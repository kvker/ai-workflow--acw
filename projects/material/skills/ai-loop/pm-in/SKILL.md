---
name: pm-in
description: PRD 阶段入口门禁的编排节点。按 pipeline 依次校验上游状态与任务描述，聚合结论并写出正式交接物，不内联具体检查规则。
---

# PRD 阶段入口门禁（编排）

## 使用时机

任务通过分级、准备进入 PRD 生成阶段时调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `prd`）、`skill_id`
- `workflow_state`
- 任务标题、描述、需求来源

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行。每个步骤执行前必须完整读取目标能力的 `SKILL.md`，不得凭经验代替。
3. 每个步骤的结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约的聚合规则得出本节点结论。
5. 最后执行 `ai-loop-write-handoff`，写入 `artifacts/prd-handoff.json` 与 `artifacts/prd-handoff.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `upstream-state` | `ai-loop-check-upstream-state` | 分级 gate 与当前节点是否为 `prd` |
| `task-description` | `ai-loop-check-task-description` | 描述是否包含可执行需求意图 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- 只做入口条件检查，不做 PRD 质量评价，不生成 PRD 文档。
- 不推进流程状态，结论由代码层读取交接物后决定流转。
- 不访问外部任务系统。

## 边界

- 不内联检查规则；规则变更只改对应原子能力。
- 不跳过任何 `blocking: true` 步骤。
- 不修改 `workflow_state`，不访问 `repos/` 代码。
