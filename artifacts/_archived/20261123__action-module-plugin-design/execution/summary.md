# 执行摘要

## 产出

- `projects/flow-service/docs/action-module-plugins.md`：动作模块插件化设计提案，478 行，14 个章节。
- 文档覆盖目标模型、Cordis 机制依据、stage 契约、装配与执行流程、基线插件、扩展复用、文件改动清单、测试、迁移与风险。

## 依据

- 运行时代码：`src/runtime/cordisHost.ts`、`nodes.ts`、`registry.ts`、`engine.ts`、`harness.ts`、`gates.ts`、`artifacts.ts`、`types.ts`。
- Cordis：安装版本 `cordis@4.0.0-rc.13`，核对了 `lib/index.js` 的事件注册、分发模式与 `isolate` 实现。
- 行为等价映射：第 12 节把现有 `runNodeAction` 的分支逐一映射到基线 stage。

## 偏离与补充

- 无偏离。
- 补充：文档明确指出 HTTP 服务仍在用占位 `SkillRunner`，切换到 Cordis 运行时另立任务。

## 检查记录

- `git status`：除本 Artifact 与新增文档外，无 `.ts` / `.js` 改动。
- 章节检查：14 个一级章节齐全。
- 引用检查：文档引用的 8 个运行时源文件均存在。
- 关键概念覆盖：`ActionStage`、`ActionContext`、`StageResult`、`out.hard`、`out.soft`、`out.conclusion`、`isolate`、`needsHuman` 均出现。
