---
name: test-in
description: 测试阶段入口门禁的编排节点。按 pipeline 校验开发节点完成状态与目标分支一致性，聚合后写交接物。
---

# 测试阶段入口门禁（编排）

## 使用时机

开发出口通过、准备进入测试阶段时调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `testing`）、`skill_id`
- `workflow_state.delivery.children.development`
- 目标仓库路径与目标分支清单

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/testing-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `upstream-state` | `ai-loop-check-upstream-state` | 开发节点是否已完成 |
| `branch` | `ai-loop-check-branch` | 目标仓库分支是否与任务上下文一致 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- 开发节点完成即代表编排层已完成发布，不回读上一次临时结果。
- 本节点不输出 `entry_point_coverage`；入口覆盖由 `test-do`、`test-out` 输出。
- 不执行测试用例。

## 边界

- 不内联检查规则，不跳过 `blocking: true` 步骤。
- 只做只读 Git 检查，禁止 `checkout`、`reset`、`merge`、`rebase`、`pull`。
