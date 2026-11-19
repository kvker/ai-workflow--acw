---
name: ai-loop-check-testing-report
description: 校验 artifacts/testing-report.md 是否符合白盒报告契约、是否覆盖 PRD 变更关键路径，并核对源码影响面与部署清单引用。
---

# 测试报告门禁检查

## 使用时机

`test-out` 出口门禁第一步。

## 输入

- `artifacts/testing-report.md`
- `artifacts/deployment-checklist.md`
- `artifacts/qa/source-impact-review.md`
- `artifacts/prd.md`
- 当前代码变更范围

## 判定规则

- `passed`：报告存在、内容非空白、结构完整、结论与 PRD 和代码变更范围一致，且不存在未修复的关键问题。
- `passed（有条件通过）`：满足通过条件，且未闭环项全部为 `runtime_artifact`、`manual_business`、`runtime_device` 或报告中明确列入的运行时验证项。
- `rejected`：报告缺失、空白、结论与变更不一致、`static_code` 未闭环、`change` 仓库缺失未处理、入口覆盖缺失或存在未覆盖入口，或存在明确的代码失败项。

检查项：

1. 报告固定为 `artifacts/testing-report.md`，不接受其他文件名；旧名 `artifacts/test-report.md` 等同报告缺失。
2. 包含自检结论、覆盖记录、验证范围与模块拆分、触发入口覆盖、关键问题、风险汇总、部署清单引用、联调项、运行时验证项、无法静态验证项、详细结果、用例台账和批次计划。
3. 变更涉及前端 UI 字段 / 布局时，详细结果必须包含多端布局与格式核对子表。
4. 报告覆盖 PRD 验收要求对应变更的关键路径，结论与代码变更范围一致，不存在未覆盖、待测或待补测用例。
5. 报告包含 `部署清单` 小节并引用 `artifacts/deployment-checklist.md`，且未重复 SQL、配置值、权限资源、接口路径或验收操作步骤。
6. `artifacts/qa/source-impact-review.md` 存在且非空白，已登记在测试交接 artifacts 中，报告的“源码影响面审查”小节引用了该路径。
7. 存在代码层明确失败、不一致结论、自检不通过、`static_code` 未闭环、入口覆盖缺失时不得判 `passed`。

源码影响面结论：

- `BLOCK`：判 `rejected`，`SOURCE_IMPACT_REVIEW_BLOCKED`。
- `REVIEW_REQUIRED`：必须在报告中逐项说明复核结论和处置；报告结论文案用“有条件通过 / conditional_pass”承接，与 `REVIEW_REQUIRED` 不算不一致。无法逐项说明时判 `rejected`，`SOURCE_IMPACT_REVIEW_REVIEW_REQUIRED`。
- 报告缺失：`SOURCE_IMPACT_REVIEW_MISSING`。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/testing-report.json`，`outputs` 包含 `verification_status`、`report`、`handoff`、`runtime_verification_items`（可选）。

## 错误码

- `TEST_REPORT_INCOMPLETE`：报告缺失、结构不完整或关键路径未覆盖。
- `DEPLOYMENT_CHECKLIST_MISSING`：部署清单缺失、为空或报告未引用。
- `SOURCE_IMPACT_REVIEW_MISSING`、`SOURCE_IMPACT_REVIEW_BLOCKED`、`SOURCE_IMPACT_REVIEW_REVIEW_REQUIRED`。

## 边界

- 只校验报告与证据，不修复代码、不重跑审查。
- 不把运行时 / 联调 / 真机 / 人工验收项当作阻断理由。
