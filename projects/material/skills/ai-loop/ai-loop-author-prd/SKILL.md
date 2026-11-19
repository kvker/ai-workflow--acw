---
name: ai-loop-author-prd
description: 按任务上下文生成 artifacts/prd.md，承接全局产品规则，标注验证分类并给出跨入口清单。
---

# PRD 成稿

## 使用时机

`pm-do` 执行阶段第一步。只产出 `artifacts/prd.md`，不写交接物。

## 输入

- 任务标题、描述、领域、等级
- `conventions/shared/global-product-rules.md`
- `conventions/shared/entry-point-coverage.md`
- `conventions/ai-loop/ai-loop-verification.md`

## 执行要求

1. 阅读任务标题、描述、领域和等级。
2. 任务描述可能附带上游元数据。这些字段只作参考线索，不得写成 PRD 的范围约束、实现方式、验收依据或风险关闭条件，也不得据此写“仅前端改动 / 不涉及后端改造”一类硬边界；实现边界留给开发阶段按代码事实证明。
3. 生成 `artifacts/prd.md`。
4. PRD 至少包含背景与目标、范围、需求说明、验收标准和风险。
5. 承接 `conventions/shared/global-product-rules.md`；命中多端字段、布局调整或字段新增时，逐端说明字段排布与窄屏换行 / 截断规则、新增字段的格式 / 单位 / 精度，以及字段来源（接口字段或语义标识，不能只写枚举编号）。
6. 每条验收标准必须标记 `verification_class`，取值与判定见 `ai-loop-check-verification-class`。
7. PRD 必须列出关键链路可能依赖的工程或仓库类型（前端入口、网关、RPC 提供方、配置来源）；无法确认具体仓库时标记为待确认，不得假设已经挂载。
8. 判断需求是否命中“跨入口行为”：日志、审计、埋点、通知、状态同步、权限、校验、防重、统计、缓存、索引，或出现“多个入口 / 统一服务 / 所有入口 / 各来源”等描述。命中时 PRD 必须包含“触发入口覆盖”小节，列出已知入口、来源/端、是否触发目标行为、是否记录；不命中时写 `not_applicable` 和原因，不能只写“无”。
9. 生成后检查文件存在且非空。

## 触发入口覆盖表

```markdown
| 入口 | 类型 | 来源/端 | 是否触发目标行为 | 是否记录/覆盖 | 备注 |
| --- | --- | --- | --- | --- | --- |
| ... | http、rpc、job、mq、import、agent、internal、scheduled、other 单选 | ... | 是/否 | 是/否 | ... |
```

规则：

- 命中跨入口行为时入口清单不能为空，每个入口必须说明是否触发目标行为。
- 不命中时写“不适用：单一入口，且不涉及跨入口行为”，并说明原因。
- 验收标准必须写“所有会触发目标行为的入口都必须覆盖”，不能只列渠道。
- 入口清单是起点，开发阶段还要按最终消费点反向搜索代码调用方。

## 输出

`artifacts/prd.md`。步骤结果写入 `.ai-runtime/{skill_run_id}/steps/prd.json`，`outputs.artifact=artifacts/prd.md`。

## 错误码

- `PRD_GENERATION_FAILED`：无法生成 PRD。
- `MISSING_CONTEXT`：输入不足导致无法继续。

## 边界

- 不推进流程状态，不执行开发或测试。
- 严禁修改任何源代码文件，包括 `repos/` 下所有工程代码。
- 本能力只允许生成 `artifacts/prd.md`，不得在 `repos/` 下创建、修改或删除任何文件。
