---
name: test-do
description: 测试阶段执行节点的编排入口。按 pipeline 调用独立白盒审查、源码影响面审查、验证分类、入口覆盖与部署清单能力，聚合后写交接物。
---

# 测试阶段实际操作（编排）

## 使用时机

`test-in` 通过后调用。

## 输入

- 任务上下文：`task_id`、`skill_run_id`、`node_id`（固定 `testing`）、`skill_id`
- `artifacts/prd.md`
- `artifacts/development-handoff.json`
- `artifacts/deployment-checklist.md`
- `artifacts/qa/test-results/{task_id}-*/`、`artifacts/qa/manual-feedback/`
- `repos/`

## 执行方式

1. 读取本目录 `pipeline.yaml`。
2. 严格按 `steps` 顺序执行，每个步骤前完整读取目标能力的 `SKILL.md`。
3. 每步结论写入 `.ai-runtime/{skill_run_id}/steps/<step-id>.json`。
4. 按契约聚合结论，最后执行 `ai-loop-write-handoff` 写入 `artifacts/testing-handoff.json` 与 `.md`。

## 编排步骤

| 步骤 | 能力 | 作用 |
| --- | --- | --- |
| `whitebox` | `qa-whitebox-test-review`（`kind=agent`，同步） | 白盒静态审查，产出测试报告与审查结论 |
| `source-impact` | `source-impact-review` | 源码影响面审查，产出 `artifacts/qa/source-impact-review.md` |
| `verification-class` | `ai-loop-check-verification-class`（`mode=testing`） | 按验证分类核对闭环口径 |
| `entry-point` | `ai-loop-check-entry-point`（`mode=report`） | 复核报告中的入口覆盖 |
| `deployment-checklist` | `ai-loop-author-deployment-checklist`（`mode=supplement`） | 补充验收步骤与回滚方式 |
| `write-handoff` | `ai-loop-write-handoff` | 聚合结论并写交接物 |

编排与聚合契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

## 独立白盒审查要求

- 优先调用 subagent `ai-loop/whitebox-reviewer`；工作区没有 `.codex/agents/ai-loop/whitebox-reviewer.md`（或 OpenCode 镜像）时回退为直接调用 `qa-whitebox-test-review`。
- 必须同步等待，禁止后台启动后提前结束；`artifacts/testing-report.md` 与 `artifacts/reviews/whitebox.json` 都存在且非空后才能继续。
- 必须读取 `artifacts/reviews/whitebox.json` 的 `verdict`、`keyIssues`、`verificationStatus`；`verdict=rejected` 时本节点按 `rejected` 写交接物。
- 报告固定写入 `artifacts/testing-report.md`，不得使用默认的 `artifacts/qa/whitebox/...` 路径。
- 同一轮次内不重复执行完整白盒审查；返工或阻断恢复后必须重新执行并覆盖审查产物。

## 本节点要点

- 交接物 `outputs.entry_point_coverage` 必须是完整对象，`entries` 使用 snake_case；`artifacts` 必须登记 `artifacts/qa/source-impact-review.md`。
- 代码层问题才阻断；`runtime_artifact`、`manual_business`、`runtime_device` 只记录，建议 `verification_status=conditional_pass`。
- 不修复代码缺陷，不推进流程状态。

## 边界

- 不内联审查规则，不重复编写白盒报告契约。
- 不安装依赖，不运行编译、lint、typecheck 或自动化测试。
- 禁止从 test 或其他固定分支同步、merge、rebase 到开发分支。
