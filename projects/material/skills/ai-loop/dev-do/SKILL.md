---
name: dev-do
description: 开发阶段执行节点的编排入口。按 pipeline 调用代码实现、仓库覆盖、入口覆盖与可选的前端布局能力，聚合后写交接物。
---

# 开发阶段实际操作（编排）

## 使用时机

`dev-in` 通过后调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `development`）、`skill_id`
- `artifacts/prd.md`
- 目标仓库清单
- 上一轮返工反馈（如有）

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/development-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `implement` | `ai-loop-implement-change` | 在目标仓库实现 PRD 范围变更 |
| `repo-coverage` | `ai-loop-check-repo-coverage`（`mode=report`） | 关键链路仓库是否挂载，缺失只上报 |
| `entry-point` | `ai-loop-check-entry-point`（`mode=development`） | 跨入口行为逐入口核对 |
| `ui-guardrails` | `ai-loop-check-ui-guardrails`（`mode=development`） | 可选；涉及前端 UI 时做多端布局与字段格式守卫 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- 交接物必须含 `affected_targets`、`repository_coverage`、`entry_point_coverage`；前端改动另需 `ui_ends` 与布局说明。
- 存在未处理的 `missing_repositories` 时 `repository_coverage` 必须是 `missing`。
- 不提交、不推送，不修改流程状态，不访问外部任务系统。

## 边界

- 不内联实现规则或检查规则。
- 不安装依赖，不执行 lint、类型检查、构建、测试或其它工程运行命令，不启动任何工程或服务。
- 不自行复制 `all-repos/` 中的仓库，不直接修改任务范围字段。
