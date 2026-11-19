---
name: pm-do
description: PRD 阶段执行节点的编排入口。按 pipeline 调用 PRD 成稿、验证分类与入口覆盖能力，聚合后写出正式交接物。
---

# PRD 阶段实际操作（编排）

## 使用时机

`pm-in` 通过后调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `prd`）、`skill_id`
- 任务标题、描述、领域、等级

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/prd-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `prd` | `ai-loop-author-prd` | 生成 `artifacts/prd.md` |
| `verification-class` | `ai-loop-check-verification-class`（`mode=prd`） | 验收标准分类齐全正确 |
| `entry-point` | `ai-loop-check-entry-point`（`mode=prd`） | 建立跨入口清单，标记待闭环 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- 本阶段只产出 `artifacts/prd.md` 与交接物。
- `entry-point` 在 PRD 阶段输出 `status=missing` 属正常，表示待开发阶段闭环。
- 不推进流程状态。

## 边界

- 不内联 PRD 规则或分类规则。
- 严禁修改任何源代码文件，包括 `repos/` 下所有工程代码。
- 不执行开发或测试，不跳过 `blocking: true` 步骤。
