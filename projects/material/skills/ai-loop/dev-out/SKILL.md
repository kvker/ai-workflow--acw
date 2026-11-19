---
name: dev-out
description: 开发阶段出口门禁的编排节点。按 pipeline 调用公共组件、变更范围、符号解析、代码静态检查、仓库与入口覆盖、部署清单能力，聚合后写交接物。
---

# 开发阶段出口门禁（编排）

## 使用时机

开发完成后调用，作为进入测试阶段的前置门禁。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `development`）、`skill_id`
- `artifacts/prd.md`
- `artifacts/development-handoff.json`
- 各目标仓库 `git status` 与 `git diff`

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/development-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `shared-component` | `ai-loop-check-shared-component` | 可选；配置公共组件目录时，命中直接打回转人工 |
| `change-scope` | `ai-loop-verify-change-scope` | 范围合规、关联文件、字段链路、静态语法 |
| `symbol-resolution` | `ai-loop-check-symbol-resolution` | 可选；配置语言级符号检查适配器时，核对引用符号解析 |
| `compile` | `ai-loop-check-static`（`mode=run`） | 技术栈无关的静态检查；语言适配器可选 |
| `repo-coverage` | `ai-loop-check-repo-coverage`（`mode=verify`） | 复核仓库覆盖是否已处理 |
| `entry-point` | `ai-loop-check-entry-point`（`mode=out`） | 复核入口覆盖结论 |
| `deployment-checklist` | `ai-loop-author-deployment-checklist`（`mode=draft`） | 生成部署清单初稿；无部署动作时写“本次无需额外部署操作” |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 本节点要点

- `passed` 时交接物必须提供 `affected_targets`、`repository_coverage=passed`、`entry_point_coverage` 对象与 `static_check` 结论。
- `affected_targets` 每项必须包含 `file`、`owner`、`url_path`；无法确定 `url_path` 时显式填 `null`。
- 本次无部署动作时仍生成 `artifacts/deployment-checklist.md`，写“本次无需额外部署操作”；该文件是节点交接契约的一部分。
- 不判断功能正确性，功能正确性由测试阶段负责。

## 边界

- 不内联检查规则，不修改代码，不补入口。
- 不执行测试、构建、lint、自动化或启动服务；真实编译/构建由目标仓库流水线负责。
- 不跳过 `blocking: true` 步骤。
