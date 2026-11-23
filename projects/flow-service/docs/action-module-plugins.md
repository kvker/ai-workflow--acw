# 运行时简化：移除 Cordis（设计决策）

> 状态：已实施（2026-11-23）。
> 范围：`projects/flow-service/src/runtime`
> 历史：本文件原为动作模块插件化提案；按“移除 Cordis”决策重写，原 stage 方案不再实施。

## 1. 决策

移除 `flow-service` 运行时的 Cordis 依赖，改用普通 `SkillRegistry` 保存节点 handler；保留 `RuntimeSkillRunner` 接口，`RuntimeEngine`、`FlowRunner`、`TaskWorker` 不改。

选择理由：当前 Loop 架构里 Cordis 只参与启动时装配，运行期完全绕过，收益小于依赖和概念成本。

## 2. 依据

| 观察 | 证据 |
| --- | --- |
| 运行期不经过 Cordis | 移除前的 `CordisSkillRunner.run` 只查普通 `SkillRegistry`，调用链上没有 `ctx.*` |
| 装配静态一次性 | `createDefaultNodeSpecs()` 写死三个节点，启动时 `ctx.use` 后不再变化 |
| 单全局作用域 | 一个 `Context`、一个 registry，`isolate` 未使用 |
| 无真实依赖注入 | handler 通过闭包拿 `llm` / `intent` / `logger`，唯一 `inject` 是 registry 自身 |
| 无热拔插入口 | host 只暴露 `close()`，没有 enable / disable / reload |
| 生命周期收益有限 | `ctx.effect` 只执行 `registry.clear()`，`close()` 一行即可替代 |

Cordis 是组合与依赖注入框架，Loop 是控制面：调度、状态、门禁、重试、阻断。把 Cordis 放在叶子层，控制面不需要它，它擅长的作用域、依赖、配置和加载也没有对应需求。

## 3. 移除后的结构

```text
TaskWorker（大环，领取）
  → FlowRunner（小环，推进）
    → RuntimeEngine.step（单步）
      → RuntimeSkillRunner（接口不变）
        → RegistrySkillRunner
          → SkillRegistry（普通 Map）
            → 节点 handler：in / do / out
```

装配在 `runtimeHost.ts` 完成：

1. 遍历节点配置，把每个节点的 `inSkill` / `doSkill` / `outSkill` 注册进 `SkillRegistry`；
2. 返回 `RegistrySkillRunner` 和 `close()`；
3. `close()` 清空 registry，行为与原来的 `ctx.fiber.dispose()` 等价。

没有插件框架、没有动态加载、没有服务容器。

## 4. 代码变化

| 类型 | 文件 | 变化 |
| --- | --- | --- |
| 新增 | `src/runtime/runtimeHost.ts` | 普通装配：注册 handler、返回 runner 和 close |
| 删除 | `src/runtime/cordisHost.ts` | Cordis Context 与插件装配 |
| 修改 | `src/runtime/registry.ts` | `CordisSkillRunner` 改为 `RegistrySkillRunner` |
| 修改 | `src/runtime/nodes.ts` | `createRuntimeNodePlugin` 改为 `registerNodeHandlers` |
| 修改 | `src/runtime/types.ts` | 移除 `CordisPluginContext` |
| 修改 | `src/runtime/harness.ts` | 改用 `createRuntimeHost` |
| 修改 | `test/runtime.test.ts` | 测试名称与任务标题去掉 Cordis，断言不变 |
| 修改 | `package.json`、`pnpm-lock.yaml` | 移除 `cordis` 依赖 |
| 保持 | `engine.ts`、`flowRunner.ts`、`taskWorker.ts` | 状态机与循环不变 |
| 保持 | `src/http/`、`src/skills/` | HTTP 仍使用占位 `SkillRunner` |

## 5. 保留的接口与未来插件化

`RuntimeSkillRunner` 是运行时唯一执行入口，未来替换实现不需要改引擎：

```ts
export interface RuntimeSkillRunner {
  run(input: RuntimeSkillInput): Promise<RuntimeSkillResult>;
}
```

如果后续确实需要运行时插件化，建议按需增量实现，不要为了“插件化”重新引入 Cordis：

1. 用 `StageRegistry` 保存有序 stage，runner 每次执行取快照；
2. 用 `PluginManager` 封装 enable / disable / reload，卸载时反注册；
3. 只有出现下列需求时才考虑重新引入 Cordis 或同类框架：
   - 插件作为独立包分发，有版本和依赖管理；
   - 需要配置化装载和文件监听热重载；
   - 需要按模块或租户隔离服务实例；
   - 第三方按统一插件契约开发。

## 6. 验证

```bash
pnpm --dir projects/flow-service run check
pnpm --dir projects/flow-service run test
pnpm --dir projects/flow-service run build
pnpm --dir projects/flow-service run mock
```

检查项：

- `grep -r "cordis" projects/flow-service/src` 无结果；
- `package.json` / `pnpm-lock.yaml` 无 `cordis`；
- 现有运行时测试全部通过；
- mock 输出的事件序列与移除前一致。

## 7. 与历史提案的关系

原动作模块 stage 方案（`out.hard → out.soft → out.conclusion` 可插拔）依赖 Cordis 装配，本轮不实施。该方案本身仍可成立，但实现基础应改为普通 `StageRegistry` + `PluginManager`，而不是 Cordis。

原始 478 行提案已恢复到 [history/action-module-plugins-cordis-proposal.md](history/action-module-plugins-cordis-proposal.md)，保留作历史记录，供归档 Review 复核。
