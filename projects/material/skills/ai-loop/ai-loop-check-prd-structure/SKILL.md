---
name: ai-loop-check-prd-structure
description: 校验 artifacts/prd.md 的结构完整性与可开发性，作为 PRD 出口门禁的结构检查。
---

# PRD 结构检查

## 使用时机

`pm-out` 出口门禁。质量语义评审由 `prd-quality-review` 负责，本能力只做结构与可开发性判断。

## 输入

- `artifacts/prd.md`

## 判定规则

- `passed`：文件存在、非空，且结构足以指导开发。
- `rejected`：PRD 缺失、关键章节缺失或内容不足以指导开发。

检查项：

1. `artifacts/prd.md` 存在且非空。
2. 包含背景与目标、范围和明确的需求说明。
3. 包含可验证的验收标准。
4. 包含风险与应对说明。
5. 验收标准带 `verification_class`（分类正确性由 `ai-loop-check-verification-class` 负责）。
6. 命中跨入口行为时包含触发入口覆盖小节；不命中时有 `not_applicable` 和原因。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/prd-structure.json`，`outputs.prd_structure=passed` 或 `rejected`。

## 错误码

- `PRD_INCOMPLETE`：关键章节缺失或内容不足以指导开发。

## 边界

- 不修改 PRD 内容，只做产物校验。
- 不评价需求价值，不替代 `prd-quality-review`。
