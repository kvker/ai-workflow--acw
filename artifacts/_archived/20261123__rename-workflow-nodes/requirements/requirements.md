# 需求：统一工作流节点 ID

## 目标

把 Flow Service 默认工作流的节点 ID 统一为 `product`、`development`、`test`、`archive`，同步运行时、测试、看板 mock 与架构演示页，产物路径和 Skill 名称保持不变。

## 范围

- `projects/flow-service/src/`：工作流定义、运行时初始节点、节点条件、mock
- `projects/flow-service/test/`：运行时与引擎测试
- `projects/flow-service/README.md`、`src/runtime/README.md`
- `projects/web/e2e/dashboard.spec.ts`
- `background/architecture/architecture.html`
- `projects/material/conventions/ai-loop/ai-loop.md` 中对 Flow Service 节点的说明

## 非目标

- 不改产物路径：`artifacts/prd.md`、`artifacts/development-handoff.json`、`artifacts/testing-report.md`。
- 不改 Skill 名称：`pm-*`、`dev-*`、`test-*`。
- 不改物料库 ai-loop 内部 `nodeId`、`pipeline.yaml` 与审计协议。
- 不改历史归档中的旧节点 ID。

## 完成标准
- [ ] AC-1: 默认工作流节点 ID 为 `product`、`development`、`test`、`archive`，引擎初始节点、运行时条件、mock 与测试一致。
- [ ] AC-2: 产物路径与 Skill 名称保持现状，`artifacts/prd.md`、`artifacts/testing-report.md`、`pm-*` 与 `test-*` 未被改名。
- [ ] AC-3: Web E2E mock 与架构演示页使用新节点 ID，产物展示仍为原路径。
- [ ] AC-4: 文档同步新节点 ID，历史归档保留旧 ID，物料库中关于 Flow Service 的说明已更新。
- [ ] AC-5: Flow Service 类型检查与测试、Web lint/build、演示页结构检查通过，mock 事件序列与新节点一致。
