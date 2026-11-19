# 执行规范

## 步骤

1. 在 `projects/flow-service` 增加 `cordis` 依赖，运行 workspace 安装。
2. 新增 `src/runtime/`：
   - `types.ts`：任务、节点、产物、判定结果、日志事件。
   - `logger.ts`：JSONL 日志。
   - `llm.ts` / `intent.ts`：fake 适配器，函数注释写清真实接入。
   - `artifacts.ts`：内存产物 + 硬拦截。
   - `gates.ts`：软拦截（LLM；可选 Intent）。
   - `nodes.ts`：节点插件（prd/development/testing）。
   - `cordisHost.ts`：动态 import Cordis，装配 SkillRegistry + 节点插件。
   - `engine.ts` / `flowRunner.ts` / `taskWorker.ts`：两层 Loop + 单步。
   - `mock.ts`：mock 任务与日志输出。
3. 新增 `test/runtime.test.ts`，覆盖正常、rework、human_needed、resume。
4. 更新 `projects/flow-service/package.json` 的 `mock` 脚本。
5. 运行 `pnpm --filter @ai-efficiency/flow-service run check`、`test`、`mock`。
6. 写 `src/runtime/README.md` 与执行摘要，运行 Review 门禁。

## 影响位置

- `projects/flow-service/` 新增文件与依赖。
- 不改现有 `src/engine/` / `src/http/` 的对外行为。
- 不改 `current/ai-efficiency--acw`。

## 产出

- 可运行的 mock 流程与 JSONL 日志。
- 运行时测试。
- 说明文档。

## Review 计划

- 逐项核对 AC-1 至 AC-7。
- 方法：typecheck、test、mock 运行、日志检查、外部工程 git status。
- 预期结论：PASS。
