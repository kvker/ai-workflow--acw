# 执行摘要

## 完成内容

- 在 `projects/flow-service` 新增 `src/runtime/` 架构运行时：
  - `TaskWorker` 外层领取、`FlowRunner` 内层推进、`RuntimeEngine.step` 单步状态机。
  - `Cordis` 运行时宿主：`Context` + `skillRegistry` 服务 + 每个节点一个插件；节点插件的 `in/do/out` handler 通过 `ctx.effect` 注册/清理。
  - 硬拦截：文件存在/非空、Markdown 必填章节、JSON 必填 keys。
  - 软拦截：LLM 判断内容；可选 Intent（Jev）提效，最终由 LLM 决定。
  - `archive` / `human_needed` 两个结束分支，`resume(from, feedback)`。
  - JSONL 日志记录每个节点、门禁、Intent hint、LLM 判定与任务结果。
- 新增 `test/runtime.test.ts`，覆盖正常、软拦截返工、失败上限 + resume、硬拦截、Intent 可选、Cordis 清理。
- `package.json` 增加 `cordis` 依赖与 `mock` 脚本。
- `src/runtime/README.md` 记录结构与运行方式。

## 验证结果

```text
pnpm --filter @ai-efficiency/flow-service run check
  -> 通过（tsc --noEmit）

pnpm --filter @ai-efficiency/flow-service run test
  -> tests 16 / pass 16 / fail 0

pnpm --filter @ai-efficiency/flow-service run mock
  -> exit 0；135 行 JSONL 日志
  -> task-1 archived, failedCount=0
  -> task-2 archived, failedCount=1（软拦截一次后返工通过）
  -> task-3 human_needed -> resume -> archived, failedCount=0
```

mock 关键日志：

```text
artifact.intent.hint / artifact.soft.judge：prd/out 使用 Intent 提效，testing/out 不使用
human.needed：task-3 failure limit reached，failedCount=3
task.resume：from=testing/do，feedback=fix the test report and rerun testing
mock.summary：三个任务最终 archived，handoffs=35
```

## 边界

- 只修改当前元框架 `projects/flow-service`；外部工程 `current/ai-efficiency--acw` 未改，`git status` 干净。
- Cordis 只在 `runtime/cordisHost.ts` 动态 import；`RuntimeEngine` / `FlowRunner` / `TaskWorker` 不 import Cordis。
- LLM / Intent 为 fake；真实接入点写在 `llm.ts` / `intent.ts` 注释中。
- 未接数据库/HTTP API；任务状态在内存，日志是运行记录。
- 现有 `flow-service` HTTP 入口和旧引擎行为未改。

## 偏离

- 没有把 `src/runtime` 接到现有 HTTP API；本任务目标是架构流程 + mock 日志证明。
- `archive` 用 `confirmArchive()` 模拟人工确认，未做真实人工 UI。
- `Intent` 只作为 LLM 判定前的 hint；没有把 Intent 单独作为判定通道。

## Review 结果

- 待运行结构门禁后填写。

## Review 结果

- 结论：PASS（AC-1 至 AC-7 全部 PASS）。
- 结构门禁：`node .agents/skills/an-review/scripts/review-task.mjs artifacts/20261119__flow-cordis-runtime` 退出码 0。
- Review digest：`9f5b7e9d7e70e86b9a773dca9810a6efeaf5e1c6386b5516f5ba32f2080e04c2`。
- Artifact 状态：`completed`，未归档。
- mock 日志证据：`artifacts/20261119__flow-cordis-runtime/execution/mock.jsonl`。
