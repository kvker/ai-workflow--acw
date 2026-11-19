---
name: test-out
description: 测试阶段出口门禁的编排节点。按 pipeline 校验测试报告、代码静态检查结论、部署清单与入口覆盖，聚合后写交接物。
---

# 测试阶段出口门禁（编排）

## 使用时机

`test-do` 完成后调用，作为整个流程的最终质量门禁。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `testing`）、`skill_id`
- `artifacts/testing-report.md`
- `artifacts/testing-handoff.md`
- `artifacts/deployment-checklist.md`
- `artifacts/qa/source-impact-review.md`

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/testing-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `testing-report` | `ai-loop-check-testing-report` | 报告结构、关键路径、源码影响面与部署清单引用 |
| `compile` | `ai-loop-check-static`（`mode=reuse`） | 复用开发结论，缺失或范围变化时重跑 |
| `deployment-checklist` | `ai-loop-author-deployment-checklist`（`mode=verify`） | 清单存在性与报告引用一致性 |
| `entry-point` | `ai-loop-check-entry-point`（`mode=out`） | 复核入口覆盖结论 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- 有条件通过写 `result=passed` 且 `outputs.verification_status=conditional_pass`，不得伪装成全部验收完成。
- 入口覆盖是代码层门禁：适用但缺失或存在未覆盖入口必须打回；不适用必须有原因。
- 代码静态检查是代码层门禁：必须 `passed` 或 `not_applicable`；本检查不替代目标仓库的真实构建。
- 报告固定为 `artifacts/testing-report.md`，旧名 `artifacts/test-report.md` 等同报告缺失。

## 边界

- 不内联报告检查规则，不重复执行白盒审查。
- 不修复代码或报告，不推进流程状态。
- 禁止从 test 或其他固定分支同步、merge、rebase 到开发分支。
