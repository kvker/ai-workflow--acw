# 执行摘要

## 节点映射

| 旧 ID | 新 ID | 标题 | Skill |
| --- | --- | --- | --- |
| `prd` | `product` | 产品 | `pm-in` / `pm-do` / `pm-out` |
| `development` | `development` | 研发 | `dev-in` / `dev-do` / `dev-out` |
| `testing` | `test` | 测试 | `test-in` / `test-do` / `test-out` |
| `archive` | `archive` | 归档 | 人工 |

## 代码与测试

- `defaultWorkflow.ts`：节点 ID 改为 `product` / `test`。
- `engine.ts`：初始节点与轮次起点改为 `product`。
- `nodes.ts`：`requireNode('product')`、`requireNode('test')`，`product` 的软判断条件同步。
- `llm.ts`：PRD 产物生成条件改为 `product`。
- `mock.ts`：行为键、resume 起点与注释同步。
- `runtime.test.ts`、`workflow-engine.test.ts`：断言、变量名与 mock 键同步。

## 产物与 Skill

- 产物路径未变：`artifacts/prd.md`、`artifacts/development-handoff.json`、`artifacts/testing-report.md`。
- Skill 名称未变：`pm-*`、`dev-*`、`test-*`。
- README 已注明节点 ID 与 Skill 名称、产物路径解耦。

## 演示与文档

- `background/architecture/architecture.html`：节点标签、详情键、节点/动作路径改为 `product`、`test`，产物文件名保持原样。
- `projects/web/e2e/dashboard.spec.ts`：mock 工作流与断言改为 `product`。
- `projects/flow-service/README.md`、`src/runtime/README.md`：节点序列与示例同步。
- `projects/material/conventions/ai-loop/ai-loop.md`：Flow Service 节点说明改为 `product / development / test / archive`。

## 物料库边界

本轮未改物料库 ai-loop 内部的 `nodeId`、`pipeline.yaml` 与审计协议。它们与 `workflow_state.product.children.prd` 这类状态路径耦合，改名需要单独确认状态树映射，不在本次“Flow Service 默认工作流”范围内。

## 验证

- `pnpm --dir projects/flow-service run check`：通过。
- `pnpm --dir projects/flow-service run test`：16 个测试全部通过。
- `pnpm --dir projects/flow-service run build`：通过。
- `pnpm --dir projects/flow-service run mock`：135 行输出，节点集合为 `development` / `product` / `test`，3 个任务归档，无 handler 错误。
- `pnpm --dir projects/web run lint` / `build`：通过。
- 演示页：`data-detail` 与 `DETAILS` 键完全匹配，无外部资源。
- 旧节点 ID 仅保留在历史归档与产物路径中。
