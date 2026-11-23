# 需求：移除 Cordis 运行时

## 目标

移除 `flow-service` 运行时对 Cordis 的依赖，保留 `RuntimeSkillRunner` 接口和现有行为；同步更新文档与架构演示页。

## 范围

- 文档：`projects/flow-service/docs/action-module-plugins.md`、`projects/flow-service/src/runtime/README.md`
- 代码：`src/runtime/` 的装配层、registry、节点注册、类型与测试名称
- 依赖：`projects/flow-service/package.json`、`pnpm-lock.yaml`
- 演示：`background/architecture/architecture.html`

## 非目标

- 不实现动作模块 stage 化。
- 不实现运行时热拔插或插件管理器。
- 不改 `RuntimeEngine`、`FlowRunner`、`TaskWorker` 的状态机与循环逻辑。
- 不改 HTTP API 和 `projects/web` 看板。

## 完成标准
- [ ] AC-1: 文档记录移除 Cordis 的决策依据、替代结构与保留接口，并说明这是对原动作模块提案的调整。
- [ ] AC-2: 运行时代码不再 import 或引用 Cordis，`RuntimeEngine`、`FlowRunner`、`TaskWorker` 行为与接口不变。
- [ ] AC-3: `package.json` 与 `pnpm-lock.yaml` 不再包含 `cordis`，类型检查、构建和现有测试全部通过。
- [ ] AC-4: 架构演示页移除 Cordis 层，改为普通 SkillRegistry 表述，且页面自包含、可离线打开。
- [ ] AC-5: 除历史 Artifact 记录和去 Cordis 决策说明外，运行时代码、依赖、测试和演示页无 Cordis 引用，三处术语一致。
