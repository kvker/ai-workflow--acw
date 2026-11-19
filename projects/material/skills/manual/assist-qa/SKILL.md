---
name: assist-qa
description: 测试从范围确认到交付建议时使用，覆盖测试设计、用例生成、功能与接口测试、报告和交付检查建议。用于人工辅助线的测试场景。
---

# 测试辅助

## 定位

AI 给测试范围建议、用例设计、执行步骤和检查结果；是否开测、测到什么程度、是否发布由执行人决定。不维护流程节点和准入判断。

## 场景与能力

| 场景 | 关键能力 | 人工确认点 |
| --- | --- | --- |
| 确认范围并设计用例 | `test-design-workflow` | 测试范围、优先级和用例取舍 |
| 浏览器功能执行 | 使用项目提供的浏览器测试工具；新增页面或元素难定位时先用 `test-data-qa-backfill` | 测试数据和测试环境 |
| 接口与场景脚本 | `test-api-scenario-case-builder`、`test-api-script-generation`、`test-scene-script-generation` | 接口环境和账号 |
| 源码安全与性能审查 | 按项目提供的安全/性能检查规范执行 | 审查范围和风险接受 |
| 报告与交付建议 | `test-report`、`check`（测试覆盖） | 是否发布、是否带风险发布 |

其余 `test-*` 能力按前缀加载；检查用 `check`，清单见 `skills/manual/AGENTS.md`；范围、设计、证据和报告口径见 `background/manual/development/qa.md`。

## 边界

- 不维护流程顺序，不做准入判断。
- 不替代测试设计、白盒审查或真实执行。
- 发布前检查和发布操作转 `assist-deploy`。
