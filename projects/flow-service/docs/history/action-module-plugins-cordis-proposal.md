# 动作模块插件化设计（提案）

> 状态：设计提案，尚未实现。本轮只产出文档，未修改任何运行时代码。
> 范围：`projects/flow-service/src/runtime`
> 依据：当前运行时源码、安装版本 `cordis@4.0.0-rc.13`

## 1. 问题

当前 Cordis 的组合单位是节点：

- `src/runtime/cordisHost.ts` 创建一个 `Context`，提供 `skillRegistry` 服务。
- `src/runtime/nodes.ts` 的 `createRuntimeNodePlugin` 为每个节点装一个插件。
- 每个节点插件注册 `in/do/out` 三个 handler，handler 全部指向同一个 `runNodeAction`。
- `src/runtime/registry.ts` 的 `SkillRegistry` 是“skill 名 → 单个 handler”的映射，`CordisSkillRunner` 运行期只做一次查表。

结果是 `in/do/out` 只是节点插件里的三个分支，模块内部无法增删步骤。新增一个校验、加一条通知、替换生成方式，都要改 `runNodeAction`。

目标是把组合边界下沉到动作模块：

```text
节点（固定骨架）
├─ in  模块  ← Cordis 装配若干 stage 插件
├─ do  模块  ← Cordis 装配若干 stage 插件
└─ out 模块  ← Cordis 装配若干 stage 插件
```

`[硬校验, 软判断, 结论]` 作为 `out` 模块的长期基线，其他插件自由增删。

## 2. 目标与非目标

### 目标

1. 节点只暴露 `in/do/out` 三个固定入口，动作模块内部由插件组合。
2. Cordis 负责装配、服务注入、作用域隔离和生命周期；runner 负责按序执行 stage 并传递数据。
3. 提供稳定的 stage 契约，扩展插件可增删、可复用、可独立卸载。
4. 保持 `RuntimeEngine`、`FlowRunner`、`TaskWorker` 和 `RuntimeSkillRunner` 接口不变。
5. 保持现有运行时测试的行为等价。

### 非目标

- 不把 HTTP 服务切换到 Cordis 运行时。
- 不接入真实 LLM / Intent 服务。
- 不实现并行 stage、配置化插件加载、`after/before` 拓扑排序。
- 不改变任务状态机、返工次数和失败计数语义。

## 3. 目标模型

```text
Flow Service
  TaskWorker（大环）
    → FlowRunner（小环）
      → RuntimeEngine.step(action)
        → RuntimeSkillRunner（接口不变）
          → ActionModuleRunner
            → ActionModule[prd/out]
              ├─ StageRegistry（按 order 排序）
              ├─ out.hard          （基线）
              ├─ out.coverageLint  （扩展）
              ├─ out.soft          （基线）
              └─ out.conclusion    （基线）
```

装配侧：

```text
root Context
├─ 根服务：llm / intent / logger
├─ 模块作用域 prd/in   （isolate stageRegistry + moduleConfig）
├─ 模块作用域 prd/do
├─ 模块作用域 prd/out
├─ 模块作用域 development/in
└─ ...
```

术语：

| 术语 | 含义 |
| --- | --- |
| 节点骨架 | 工作流节点固定提供的 `in/do/out` 三个入口 |
| 动作模块 | 一个 `节点 × 动作` 的执行单元，例如 `prd/out` |
| stage | 动作模块内最小的有序执行单元 |
| 基线插件 | 每个模块默认装配的 stage 集合 |
| 扩展插件 | 按匹配规则追加 stage 的 Cordis 插件 |
| 模块作用域 | 每个动作模块独立的 Cordis 子上下文 |

## 4. Cordis 机制依据

以下结论按 `cordis@4.0.0-rc.13` 源码核对，不以文档记忆为准。

### 4.1 顺序

Cordis 的加载顺序不等于执行顺序，`inject` 只决定插件何时激活。运行期顺序只来自事件系统：

- `ctx.on(name, fn)` 追加到监听器数组尾部。
- `ctx.on(name, fn, { prepend: true })` 头插，后 `prepend` 的排在更前。
- 分发模式：`emit`（同步遍历）、`parallel`（并发）、`serial`（串行且首个非空返回即停）、`bail`（同步短路）、`waterfall`（中间件式，由监听器调用 `next()` 决定是否继续）。

Cordis 没有 `before/after` 依赖排序或 DAG。因此顺序需要显式声明。

### 4.2 数据

Cordis 没有内建流水线数据通道：

- `provide/inject` 提供服务级共享，适合横向依赖（LLM、日志、registry）。
- `waterfall` 的参数链可以传递数据，但类型约束弱，且最后一个参数必须是 `next`。
- `serial` 只返回最后一个非空结果，不适合累积结构。

### 4.3 隔离

- `ctx.isolate(name)` 返回一个在指定服务名上隔离的子上下文，不同调用得到不同服务实例。
- 每个动作模块用 `isolate('stageRegistry')` 获得独立 registry，插件增删互不影响。
- `ctx.effect` 在作用域卸载时执行清理，适合反注册 stage。

### 4.4 为什么由 runner 执行

`waterfall` 可以当执行器，但需要每个 stage 手动调用 `next()`，参数类型弱，顺序仍依赖注册顺序。方案 B 把执行权交给 runner：

- Cordis 仍然是关键路径：装配、隔离、服务注入、生命周期。
- runner 持有显式 stage 列表，排序、短路、数据传递都可单测。
- 扩展插件只负责“往模块里注册 stage”，不参与调度。

## 5. 核心契约

```ts
// src/runtime/action/contracts.ts
import type { NodeAction, NodeDefinition } from '../../domain/types';
import type { ArtifactSpec } from '../artifacts';
import type { JudgeQuestion, RuntimeHandoff, RuntimeResult, RuntimeTask } from '../types';

export interface ActionModuleConfig {
  node: NodeDefinition;
  artifact: ArtifactSpec;
  upstream: string[];
  questions: JudgeQuestion[];
  useIntent: boolean;
  /** 是否在 in 阶段执行软判断；当前仅 prd 为 true。 */
  judgeIn: boolean;
}

export interface ActionContext {
  task: RuntimeTask;
  node: NodeDefinition;
  action: NodeAction;
  handoffs: RuntimeHandoff[];
  config: ActionModuleConfig;
  /** 累积的拒绝原因，由结论 stage 统一裁决。 */
  reasons: string[];
  /** stage 之间共享的产出。 */
  outputs: Record<string, unknown>;
  evidence: string[];
  signals: { needsHuman: boolean };
}

export type StageResult =
  | { outcome: 'continue' }
  | {
      outcome: 'stop';
      result: RuntimeResult;
      summary: string;
      outputs?: Record<string, unknown>;
      evidence?: string[];
    };

export interface ActionStage {
  name: string;
  /** 数值越小越先执行；相同值按注册顺序稳定排序。 */
  order: number;
  run(ctx: ActionContext): Promise<StageResult>;
}

export interface ActionModule {
  config: ActionModuleConfig;
  registry: StageRegistry;
}
```

约束：

- `name` 在单个模块内唯一；重复注册在装配期直接报错。
- stage 的业务失败用 `stop` 表达，不抛异常；抛异常视为技术失败，由 `RuntimeEngine` 记为 `error`。
- stage 可以追加 `reasons`、`outputs`、`evidence`，不得修改 `task.status`、`failedCount` 等状态机字段。
- 每个模块必须至少有一个会 `stop` 的终结 stage；全部 `continue` 时 runner 抛错。

## 6. 顺序规则

用数值 `order` 排序，预留分段，避免扩展插件互相挤压：

| 区间 | 用途 |
| --- | --- |
| 0-99 | 调试与临时插桩 |
| 100-199 | 前置检查与守卫 |
| 200-299 | 生产（生成、写入） |
| 300-399 | 记录、通知、证据 |
| 400-499 | 确定性校验 |
| 500-599 | 模型判断 |
| 600-899 | 扩展保留 |
| 900-999 | 结论与收口 |

同一 `order` 按注册顺序稳定排序。v1 不实现 `after/before`。

## 7. 装配流程

```ts
// src/runtime/action/assembly.ts（示意）
export async function createCordisRuntimeHost(options: {
  specs: NodeRuntimeSpec[];
  deps: NodeRuntimeDeps;
  extensions?: ActionModuleExtension[];
}): Promise<CordisRuntimeHost> {
  const cordis = await import('cordis') as unknown as { Context: new () => HostContext };
  const root = new cordis.Context();

  await root.use(createServicePlugin(options.deps));

  const modules = new Map<string, ActionModule>();
  for (const spec of options.specs) {
    for (const action of ['in', 'do', 'out'] as const) {
      const scope = root.isolate('stageRegistry').isolate('moduleConfig');
      const module = createModule(spec, action, options.deps);
      await scope.use(module.plugin);

      for (const extension of options.extensions ?? []) {
        if (matches(extension.match, spec.node.id, action)) {
          await scope.use(extension.plugin);
        }
      }

      modules.set(`${spec.node.id}/${action}`, {
        config: module.config,
        registry: module.registry,
      });
    }
  }

  return {
    skillRunner: new ActionModuleRunner(modules, options.deps.logger),
    async close() {
      await root.fiber.dispose();
    },
  };
}
```

`createModule` 返回 `{ plugin, registry, config }`：

1. `plugin` 在模块作用域里 `provide('stageRegistry', registry)` 与 `provide('moduleConfig', config)`；
2. 注册该动作的基线 stage；
3. `ctx.effect(() => () => registry.clear())` 保证卸载清理。

装配层直接持有返回的 `registry` 与 `config`，不依赖运行期 `ctx.get`。

扩展插件通过 `inject: ['stageRegistry']` 获取本模块 registry，只能影响当前动作模块。

## 8. 基线插件

### in

| stage | order | 职责 | 来源 |
| --- | --- | --- | --- |
| `in.guard` | 100 | `prd` 描述为空 → `stop needs_human`；其他节点上游产物缺失 → `stop rejected`；否则 `continue` | 现 `runNodeAction` 的 `in` 分支 |
| `in.soft` | 600 | `config.judgeIn` 为 true 时调用 `softJudge`；`needsHuman` 写入 `signals`，原因写入 `reasons`，继续 | 现 `prd/in` 软判断 |
| `in.conclusion` | 900 | `signals.needsHuman` → `stop needs_human`；`reasons` 非空 → `stop rejected`；否则 `stop passed` | 现 `in` 分支返回值 |

### do

| stage | order | 职责 | 来源 |
| --- | --- | --- | --- |
| `do.generate` | 100 | 调用 `llm.generate`，结果写入 `outputs.content` | 现 `do` 分支 |
| `do.write` | 200 | 写入 `task.artifacts`，记录 `artifact.write` 日志，返回路径与字符数 | 现 `do` 分支 |
| `do.conclusion` | 900 | `stop passed`，携带 `outputs` | 现 `do` 分支返回值 |

`do.write` 是可复用插件：其他动作或扩展需要落盘时可以直接复用同一个 stage 工厂。

### out

| stage | order | 职责 | 来源 |
| --- | --- | --- | --- |
| `out.hard` | 100 | `hardCheckArtifact`；失败记录 `artifact.hard.failed` 并 `stop rejected` | 现 `out` 分支 |
| `out.soft` | 600 | 调用 `softJudge`；`needsHuman` 写入 `signals`，原因写入 `reasons`，继续 | 现 `out` 分支 |
| `out.conclusion` | 900 | `needsHuman` → `stop needs_human`；`reasons` 非空 → `stop rejected`；否则 `stop passed`；携带 judge、intentUsed、tokens、path | 现 `out` 分支返回值 |

基线之外的插件示例：

- `out.coverageLint`（order 450）：检查测试报告是否覆盖验收标准。
- `out.evidence`（order 350）：把命中的文件路径写入 `evidence`。
- `do.notify`（order 700）：产物写入后发送通知。

## 9. 执行流程

```ts
// src/runtime/action/runner.ts（示意）
export class ActionModuleRunner implements RuntimeSkillRunner {
  constructor(
    private readonly modules: ReadonlyMap<string, ActionModule>,
    private readonly logger: RunLogger,
  ) {}

  async run(input: RuntimeSkillInput): Promise<RuntimeSkillResult> {
    const key = `${input.node.id}/${input.action}`;
    const module = this.modules.get(key);
    if (!module) {
      return { result: 'error', summary: `no action module: ${key}` };
    }

    const ctx: ActionContext = {
      task: input.task,
      node: input.node,
      action: input.action,
      handoffs: input.handoffs,
      config: module.config,
      reasons: [],
      outputs: {},
      evidence: [],
      signals: { needsHuman: false },
    };

    const stages = module.registry.list();
    this.logger.event('action.module.start', {
      taskId: ctx.task.id,
      module: key,
      stages: stages.map((stage) => stage.name),
    });

    for (const stage of stages) {
      this.logger.event('action.stage.start', { taskId: ctx.task.id, module: key, stage: stage.name });
      const result = await stage.run(ctx);
      this.logger.event('action.stage.end', {
        taskId: ctx.task.id,
        module: key,
        stage: stage.name,
        outcome: result.outcome,
        result: result.outcome === 'stop' ? result.result : undefined,
      });

      if (result.outcome === 'stop') {
        return {
          result: result.result,
          summary: result.summary,
          outputs: { ...ctx.outputs, ...result.outputs },
          evidence: [...ctx.evidence, ...(result.evidence ?? [])],
        };
      }
    }

    throw new Error(`action module ${key} has no terminal stage`);
  }
}
```

失败语义：

- 硬校验失败直接 `stop rejected`，不再调用软判断，避免无意义模型调用。
- 软判断不短路：把原因累积到 `reasons`，把 `needsHuman` 写入 `signals`，由结论 stage 裁决。
- `needsHuman` 优先于 `rejected`。
- stage 抛异常由 runner 原样抛出，`RuntimeEngine` 捕获后记为 `error`，沿用现有 `failedCount` 重试与阻断逻辑。

## 10. 扩展与复用

```ts
// src/runtime/action/extensions.ts（示意）
export interface ActionModuleExtension {
  id: string;
  match: {
    actions?: NodeAction[];
    nodes?: '*' | string[];
  };
  plugin: (ctx: CordisPluginContext) => void | Promise<void>;
}
```

示例：

```ts
export const coverageLint: ActionModuleExtension = {
  id: 'coverage-lint',
  match: { actions: ['out'] },
  plugin: Object.assign((ctx: CordisPluginContext) => {
    const registry = ctx.get('stageRegistry') as StageRegistry;
    registry.register({
      name: 'out.coverageLint',
      order: 450,
      async run(context) {
        // 读取 context.task.artifacts，追加 reasons / evidence
        return { outcome: 'continue' };
      },
    });
    ctx.effect(() => () => registry.unregister('out.coverageLint'));
  }, { inject: ['stageRegistry'] }),
};
```

复用规则：

- 同一个 stage 工厂可以挂到多个模块作用域；每个模块有自己的 registry，互不覆盖。
- 扩展插件只能拿到所在模块的 `stageRegistry`，无法跨模块注册。
- 卸载模块作用域或调用 host 的 `close()` 时，`ctx.effect` 自动反注册。
- v1 的扩展列表由代码传入，不做配置文件和动态加载。

## 11. 文件改动清单

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 新增 | `src/runtime/action/contracts.ts` | `ActionStage`、`ActionContext`、`StageResult`、模块配置 |
| 新增 | `src/runtime/action/stageRegistry.ts` | 注册、反注册、排序、重复名校验 |
| 新增 | `src/runtime/action/runner.ts` | `ActionModuleRunner` |
| 新增 | `src/runtime/action/assembly.ts` | Cordis 装配与模块作用域 |
| 新增 | `src/runtime/action/stages/in.ts` | `in` 基线 stage |
| 新增 | `src/runtime/action/stages/do.ts` | `do` 基线 stage |
| 新增 | `src/runtime/action/stages/out.ts` | `out` 基线 stage |
| 新增 | `src/runtime/action/extensions.ts` | 扩展类型与示例 |
| 修改 | `src/runtime/nodes.ts` | 保留节点常量与 `createDefaultNodeSpecs`，移除 `createRuntimeNodePlugin` / `runNodeAction` |
| 修改 | `src/runtime/harness.ts` | 改用新 host 与 runner |
| 修改 | `src/runtime/README.md` | 更新分层说明与边界 |
| 修改 | `src/runtime/types.ts` | 扩展 `CordisPluginContext`，加入 `isolate` |
| 删除 | `src/runtime/cordisHost.ts` | 由 `action/assembly.ts` 取代 |
| 删除 | `src/runtime/registry.ts` | 由 `action/stageRegistry.ts` 取代 |
| 保持 | `engine.ts`、`flowRunner.ts`、`taskWorker.ts` | 接口与状态机不变 |
| 保持 | `src/http/`、`src/skills/` | HTTP 仍使用占位 `SkillRunner` |
| 保持 | `test/runtime.test.ts` 等现有测试 | 行为等价，不改断言 |

## 12. 测试与验证

现有测试保持不变，新增 `test/action-module.test.ts`：

1. 装配后每个工作节点的 `in/do/out` 都包含基线 stage。
2. `order` 生效：插入 `order: 450` 的扩展后，执行顺序为 `out.hard → out.coverageLint → out.soft → out.conclusion`。
3. `stop` 短路：硬校验失败后软判断不被调用（用 mock 计数验证）。
4. 原因累积：软判断返回多条 `reasons`，结论 stage 输出 `rejected` 且原因完整。
5. `needs_human` 优先：软判断置位后，即使有拒绝原因也输出 `needs_human`。
6. 重复 stage 名在装配期抛错。
7. 两个模块的 registry 互不影响。
8. 并发执行两个任务时 `ActionContext` 不共享。

验证命令：

```bash
pnpm --dir projects/flow-service run check
pnpm --dir projects/flow-service run test
pnpm --dir projects/flow-service run mock
```

行为等价检查表：

| 现有行为 | 新实现 |
| --- | --- |
| `prd/in` 空描述 → `needs_human` | `in.guard` `stop needs_human` |
| 非 `prd/in` 上游缺失 → `rejected` | `in.guard` `stop rejected` |
| `prd/in` 软判断 | `in.soft` |
| `do` 生成、写入、日志 | `do.generate` + `do.write` |
| `out` 硬校验失败 → `rejected` | `out.hard` `stop rejected` |
| `out` 软判断 | `out.soft` |
| `out` 汇总结果 | `out.conclusion` |

## 13. 迁移步骤

1. 新增 `action/` 目录与基线 stage，保持旧实现不动。
2. 让 `harness.ts` 切到新 host，跑现有测试确认行为等价。
3. 移除 `nodes.ts` 中的旧动作逻辑，删除 `cordisHost.ts` 与 `registry.ts`，更新导出。
4. 更新 `src/runtime/README.md` 的分层与边界说明。
5. 执行检查、测试和 mock，对比日志中的 stage 序列。
6. HTTP 服务切换另立任务，不在本轮范围。

## 14. 风险与待定

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| `cordis` 仍是 rc 版本 | `isolate` 等 API 可能变化 | 锁定 `4.0.0-rc.13`，升级时先跑新测试 |
| 行为漂移 | 现有返工/阻断语义变化 | 保留现有测试 + 等价表逐项核对 |
| 顺序冲突 | 扩展插件挤占基线顺序 | 预留 order 分段，装配期校验重复名 |
| 调试成本上升 | 调用链从单函数变成多 stage | 记录 `action.stage.start/end` 与模块 stage 列表 |
| 作用域泄漏 | 模块间共享 registry 或服务 | 每个模块独立 `isolate`，测试覆盖隔离 |

待定项：

- 扩展列表是否改为配置文件加载。
- 是否需要 `after/before` 声明式排序。
- 是否需要并行 stage 与单 stage 超时。
- HTTP 服务何时切换到 Cordis 运行时。
