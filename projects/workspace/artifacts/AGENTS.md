# artifacts

本目录用于放置当前工作流运行过程中产生的固定阶段产物。

这里是流程运行事实的主要来源。AI 应通过阅读这里的产物，理解当前流程、历史决策、已完成事项、自检结果和后续待办。

流程骨架由根目录 `AGENTS.md` 定义；当前流程实例的状态、产物和执行结果以本目录中的事实文档为准。

`artifacts/` 采用白名单约束。除本文件和下方固定产物路径外，不在本目录新增其他生成物；流程中产生的草稿、中间文件、导出文件、截图、日志、临时报告、验证输出等，应统一放入 `tmp/`。

原始需求、需求草稿和需求维护文件不放在这里，统一放在 `background/raw/`。

## 固定产物路径（示例流程：产品 → 研发 → 测试 → 归档）

| 路径 | 用途 | 模式 |
| --- | --- | --- |
| `artifacts/prd.md` | 产品需求文档，示例流程的主产物 | 人工 / 自动 |
| `artifacts/design.md` | 技术方案或设计说明（人工模式可选） | 人工 |
| `artifacts/verification.md` | 人工验证记录（人工模式可选） | 人工 |
| `artifacts/{node}-handoff.json` | 节点机器交接物 | 自动 |
| `artifacts/{node}-handoff.md` | 节点人类可读摘要 | 自动 |
| `artifacts/testing-report.md` | 测试报告 | 人工 / 自动 |
| `artifacts/deployment-checklist.md` | 部署清单 | 自动 |
| `artifacts/reviews/` | 审查 Agent 的结构化结论 | 自动 |

`{node}` 使用工作流定义中的稳定节点 ID，例如 `prd`、`development`、`testing`、`archive`。

## 人工模式

- 状态以固定产物文档为准，例如 `prd.md`、`design.md`、`verification.md`。
- 不要求 handoff JSON；需要机器交接时，按自动模式的契约补充。
- 产物内容应写清结论、依据、待确认项和下一步。

## 自动模式

- 每个节点只写自己的 handoff；下游只读上游 handoff，不猜状态。
- handoff JSON 是机器契约，`.md` 是给人看的摘要；不要只写 Markdown。
- 出口门禁失败时写清原因和建议动作，不能只写“失败”。
- 审查 Agent 的结论写入 `artifacts/reviews/`，不修改正式产物。

## 替换工作流

新增或替换工作流时：

1. 先更新本文件的白名单。
2. 再修改工作流定义中的节点和动作。
3. 确认 Skill、Agent 和产物路径一致。
4. 不要在没有更新白名单的情况下往 `artifacts/` 新增文件。

`artifacts/` 下除非指令、Skills、Agents 等**明确要求**外，不得新增其他文件，默认放入 `tmp/`。
