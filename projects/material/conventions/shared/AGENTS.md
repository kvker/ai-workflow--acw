# Shared 规则

`conventions/shared/` 存放两条线共用的稳定规则。

| 文件 | 作用 |
| --- | --- |
| `branch-scope-guardrails.md` | 分支范围和提交边界 |
| `entry-point-coverage.md` | 跨入口行为覆盖口径 |
| `material-maintenance.md` | 物料库维护规则 |
| `global-product-rules.md` | 全局产品与交互规则 |
| `fe-ui-change-guardrails.md` | 前端多端布局与 UI 变更护栏 |

- 只有两条线都依赖的规则才放这里。
- 单条线的专属规则放入 `conventions/ai-loop/` 或 `conventions/manual/`。
- 规则变化影响两个线时，先改本目录，再检查两侧引用。
