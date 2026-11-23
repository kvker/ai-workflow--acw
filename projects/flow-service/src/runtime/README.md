# flow-service 架构运行时（log-only）

这是 `projects/flow-service` 的架构运行时实现，用来验证已确认的流程；交互式架构图见 [background/architecture/architecture.html](../../../../background/architecture/architecture.html)。

验证的流程：

```text
TaskWorker（大环，领取）
  → FlowRunner（小环，推进）
    → RuntimeEngine.step（单步）
      → RegistrySkillRunner
        → SkillRegistry（普通 Map）
          → 节点 handler：in / do / out
```

## 运行

```bash
pnpm --filter @ai-efficiency/flow-service run mock
```

生产构建形态验证：

```bash
pnpm --filter @ai-efficiency/flow-service run mock:dist
```

`mock:dist` 会先 `tsc` 构建，再用 `node dist/src/runtime/mock.js` 运行。

mock 会依次跑三个任务，并打印 JSONL 日志：

1. 正常任务：`product → development → test → archive`
2. 软拦截任务：`product/out` 首次 rejected，返工后通过
3. 失败上限任务：`test/out` 连续 rejected 3 次，进入 `human_needed`，人工 resume 后通过

## 结构

| 文件 | 职责 |
|---|---|
| `types.ts` | 任务、handoff、skill 契约 |
| `logger.ts` | JSONL 日志 |
| `artifacts.ts` | 内存产物与硬拦截（文件存在、Markdown 章节、JSON keys） |
| `taskStore.ts` | 任务存储端口 + fixed-value adapter stub |
| `gates.ts` | 软拦截：LLM 判断；可选 Intent 提效 |
| `llm.ts` | fake LLM；函数注释说明真实接入 |
| `intent.ts` | fake Intent；函数注释说明真实接入 |
| `registry.ts` | SkillRegistry（普通 Map）与 RegistrySkillRunner |
| `nodes.ts` | 节点配置与 action handler 注册 |
| `runtimeHost.ts` | 普通装配：注册 handler、返回 runner 与 close |
| `engine.ts` | 单步状态机、resume、archive |
| `flowRunner.ts` | 内层循环 |
| `taskWorker.ts` | 外层领取 |
| `harness.ts` | 组装运行时，供 mock / test 复用 |
| `mock.ts` | mock 流程入口 |

## 任务存储适配

`RuntimeTaskStore` 是运行时唯一的任务存储端口；默认 `createFixedTaskStore()` 返回固定/内存任务。

真实接入时实现 `get / list / save` 三个方法，对应一张任务表：

- 建议表名：`tasks`；
- 现有系统可能叫 `ops_tasks`，只是换表名，不要再造第二套任务模型；
- 单 worker，不需要锁/租约。

适配层保持异步接口，真实数据库实现可以直接替换，不需要改大环/小环/门禁。

## 日志事件

```text
task.created
task.claim
node.enter
artifact.write
artifact.hard.failed
artifact.intent.hint / artifact.intent.fallback
artifact.soft.judge
node.result
task.archive
human.needed
task.resume
task.archived
task.end
mock.summary
```

## 边界

- LLM / Intent 是 fake；真实接入点写在 `llm.ts` / `intent.ts` 的函数注释里。
- Intent 是可选提效，软拦截最终由 LLM 决定。
- `SkillRegistry` 只负责节点 `in/do/out` handler 的注册与解析；大环、小环、任务状态由 `TaskWorker` / `FlowRunner` / `RuntimeEngine` 负责。
- 没有数据库、没有 HTTP API；任务状态在内存，日志是运行记录。
- 不依赖插件框架；运行时装配在 `runtimeHost.ts` 完成。
