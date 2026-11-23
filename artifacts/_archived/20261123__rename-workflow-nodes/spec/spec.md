# 执行方案

## 步骤

1. 修改 `defaultWorkflow.ts` 的节点 ID。
2. 同步 `engine.ts` 初始节点、`nodes.ts` 条件、`llm.ts` 产物生成条件和 `mock.ts` 行为键。
3. 更新运行时测试与引擎测试中的节点 ID 与变量名。
4. 更新 Flow Service README、runtime README 的工作流说明。
5. 更新 Web E2E mock 与断言。
6. 更新架构演示页的节点标签、详情键与路径，保留产物文件名。
7. 更新物料库 `ai-loop.md` 中关于 Flow Service 节点的说明。
8. 运行类型检查、测试、Web lint/build、mock 与页面结构检查。

## 影响位置

- `projects/flow-service/src/domain/defaultWorkflow.ts`
- `projects/flow-service/src/runtime/{engine,nodes,llm,mock}.ts`
- `projects/flow-service/test/{runtime,workflow-engine}.test.ts`
- `projects/flow-service/README.md`、`src/runtime/README.md`
- `projects/web/e2e/dashboard.spec.ts`
- `background/architecture/architecture.html`
- `projects/material/conventions/ai-loop/ai-loop.md`

## 约束

- 节点 ID 与产物路径解耦，产物文件不改名。
- Skill 名称不改名，避免物料库目录迁移。
- 物料库 ai-loop 内部节点契约不在本轮范围。

## Review 计划

逐项核对 AC-1 至 AC-5，证据包括源码、测试输出、mock 事件、页面键检查和 Git 状态。
