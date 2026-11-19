---
name: pm-out
description: PRD 阶段出口门禁的编排节点。按 pipeline 做 PRD 结构检查与可选独立质量审查，聚合后写交接物。
---

# PRD 阶段出口门禁（编排）

## 使用时机

PRD 产出完成后调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `prd`）、`skill_id`
- `artifacts/prd.md`
- `artifacts/prd-handoff.json`

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/prd-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `prd-structure` | `ai-loop-check-prd-structure` | 结构完整性与可开发性 |
| `prd-quality` | `prd-quality-review`（`kind=agent`，`optional`） | 独立 PRD 质量审查，模式由 `AI_LOOP_REVIEWER_MODE` 决定 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 独立审查要求

- 调用 subagent `ai-loop/prd-quality-reviewer` 时必须同步等待，禁止后台启动后提前结束。
- 必须读取 `artifacts/reviews/prd-quality.json` 的 `verdict` 作为质量结论；`rejected` 时本节点按 `rejected` 写交接物。
- 审查官只读证据、只写 `artifacts/`，不得修改 PRD、不得推进流程状态。
- 主会话不得用自身判断替代审查官结论。
- `AI_LOOP_REVIEWER_MODE=off` 时跳过该步骤，并把 `prd-quality` 写入 `outputs.skipped_steps`。

## 边界

- `artifacts` 字段必须登记 `artifacts/prd.md`。
- 不修改 PRD 内容，不内联结构检查规则。
- 不跳过 `blocking: true` 步骤。
