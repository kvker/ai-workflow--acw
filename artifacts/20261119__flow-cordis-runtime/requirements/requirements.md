# 将 flow-service 实现为架构图流程

## 目标

在当前元框架的 `projects/flow-service` 中落地已确认的架构：

- 大环 `TaskWorker`：领取任务、驱动小环、结束分支。
- 小环 `FlowRunner`：按节点推进 `in / do / out`。
- Cordis `SkillRegistry`：承载节点 IPO handler。
- 硬拦截（代码）+ 软拦截（LLM；可选 Intent 提效）。
- `archive` / `human_needed` 两个结束分支。
- log-only：mock 流程打印 JSONL 日志，证明流程可行。

## 范围

覆盖：

- `projects/flow-service/src/runtime/` 新增运行时。
- `projects/flow-service/test/runtime.test.ts` 新增测试。
- `projects/flow-service/package.json` 增加 `cordis` 依赖和 `mock` 脚本。
- mock 场景：正常、软拦截 rework、失败上限 `human_needed`、resume。

不覆盖：

- 真实 LLM / Intent 网络调用（使用 fake，函数注释说明真实接入）。
- 数据库、HTTP API、生产部署。
- 当前元框架之外的任何工程；不触碰 `current/ai-efficiency--acw`。

## 约束

- 只修改当前元框架。
- 不破坏现有 `flow-service` HTTP 入口和已有测试。
- Intent 统一收敛到 LLM：软拦截由 LLM 判断，Intent 只是可选提效。
- Cordis 只接管 IPO handler 生命周期，不接管大环/小环/任务状态。

## 开放问题

1. mock 的默认场景是否覆盖三个即可（正常、rework、human_needed）？
2. 软拦截的 fake LLM 是否按“固定 rubric 结果”返回，便于日志阅读？
3. `archive` 的人工确认在 mock 中用自动函数模拟，是否可接受？

## 完成标准

- [ ] AC-1: 实现 `TaskWorker` / `FlowRunner` / 单步引擎，任务状态只在内存并打印 JSONL 日志。
- [ ] AC-2: Cordis `SkillRegistry` 承载节点 `in/do/out` handler，引擎只依赖 `SkillRunner` 接口。
- [ ] AC-3: 每个节点实现硬拦截（文件/格式）和软拦截（LLM 判断；可选 Intent 提效）。
- [ ] AC-4: 实现 `archive` / `human_needed` 结束分支，以及 `resume(from, feedback)`。
- [ ] AC-5: `mock` 命令可运行，日志覆盖正常、软拦截 rework、失败上限 `human_needed` 与 resume。
- [ ] AC-6: `pnpm --filter @ai-efficiency/flow-service run check` 与 `test` 通过。
- [ ] AC-7: 只修改当前元框架；外部工程 `current/ai-efficiency--acw` 保持无改动。
