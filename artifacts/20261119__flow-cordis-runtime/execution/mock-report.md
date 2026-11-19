# Mock 运行报告

- 运行时间：2026-11-19 16:53:19（Asia/Shanghai）/ 2026-11-19T08:53:19Z
- 命令：`pnpm --filter @ai-efficiency/flow-service run mock`
- 退出码：`0`
- 日志：`artifacts/20261119__flow-cordis-runtime/execution/mock.jsonl`（135 行 JSONL）
- 模型：fake LLM / fake Intent（真实接入点见 `src/runtime/llm.ts`、`src/runtime/intent.ts` 注释）

## 任务结果

| 任务 | 场景 | 最终状态 | failedCount | 说明 |
|---|---|---|---|---|
| `task-1` | 正常流程 | `archived` | 0 | prd → development → testing → archive |
| `task-2` | 软拦截返工 | `archived` | 1 | `prd/out` 首次 rejected，返工后通过 |
| `task-3` | 失败上限 | `archived` | 0 | `testing/out` 连续 rejected 3 次 → `human_needed` → resume → archive |

`mock.summary`：

```json
{
  "event": "mock.summary",
  "tasks": [
    { "id": "task-1", "status": "archived", "failedCount": 0 },
    { "id": "task-2", "status": "archived", "failedCount": 1 },
    { "id": "task-3", "status": "archived", "failedCount": 0 }
  ],
  "handoffs": 35
}
```

## 关键日志

`human.needed`：

```json
{
  "event": "human.needed",
  "taskId": "task-3",
  "reason": "failure limit reached",
  "failedCount": 3,
  "lastError": "mock LLM rejected testing/out"
}
```

`task.resume`：

```json
{
  "event": "task.resume",
  "taskId": "task-3",
  "from": "testing/do",
  "feedback": "fix the test report and rerun testing"
}
```

`task.archived`：

```text
task-1
task-2
task-3
```

## 软拦截与 Intent

`artifact.soft.judge` 全部由 LLM 判定：

```text
task-1 prd/out       judge=llm  intentUsed=true   passed=true
task-1 testing/out   judge=llm  intentUsed=false  passed=true
```

- `prd/out`、`development/out` 使用 Intent 作为可选提效（`intentUsed=true`）。
- `testing/out` 不使用 Intent（`intentUsed=false`），仍由 LLM 判定。
- 最终结果字段始终是 `judge: "llm"`。

## 工程验证

```text
pnpm --filter @ai-efficiency/flow-service run test
  -> tests 16 / pass 16 / fail 0
```

其中包含 6 个新增 runtime 测试：

- 正常任务到 archive
- 软拦截返工
- 失败上限 + resume
- 硬拦截先于软拦截
- Intent 可选
- Cordis handler 注册/清理

## 构建形态验证

```text
pnpm --filter @ai-efficiency/flow-service run mock:dist
  -> 先 tsc 构建，再 node dist/src/runtime/mock.js
  -> exit 0，mock.summary 与 dev 模式一致
```

构建产物 `dist/src/runtime/cordisHost.js` 保留 `await import('cordis')`，说明 CJS 构建产物可以动态加载 ESM Cordis；不需要把 flow-service 整体迁移到 ESM。

## 边界

- 只修改当前元框架；外部工程 `current/ai-efficiency--acw` 未改动。
- 现有 `flow-service` HTTP 入口与旧引擎未切换；本次验证的是新增 `src/runtime/`。
- 没有数据库、HTTP API；任务状态在内存，日志是运行记录。
