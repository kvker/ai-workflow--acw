# 执行摘要

## 文档

- `projects/flow-service/docs/action-module-plugins.md`：重写为“运行时简化：移除 Cordis（设计决策）”，记录决策依据、替代结构、代码落点、保留接口和未来插件化路径。
- `projects/flow-service/src/runtime/README.md`：分层图、文件表、CJS 说明与边界段全部改为普通 `SkillRegistry`，删除 Cordis 表述。

## 代码

| 变更 | 文件 |
| --- | --- |
| 新增普通装配入口 | `src/runtime/runtimeHost.ts` |
| 删除 Cordis 装配 | `src/runtime/cordisHost.ts` |
| `CordisSkillRunner` → `RegistrySkillRunner` | `src/runtime/registry.ts` |
| 节点插件 → `registerNodeHandlers` | `src/runtime/nodes.ts` |
| 移除 `CordisPluginContext` | `src/runtime/types.ts` |
| 改用 `createRuntimeHost` | `src/runtime/harness.ts` |
| 测试名称去掉 Cordis，断言不变 | `test/runtime.test.ts` |
| 移除依赖 | `package.json`、`pnpm-lock.yaml` |

`engine.ts`、`flowRunner.ts`、`taskWorker.ts`、HTTP 服务和任务存储未改动。

## 演示 web

- `background/architecture/architecture.html`：标题、副标题、CSS、节点提示、侧栏卡片和详情弹窗全部去掉 Cordis，改为普通 `SkillRegistry`。
- `projects/web` 看板不引用 Cordis，无需改动；已运行 lint 与 build 确认不受影响。

## 验证

- `pnpm --dir projects/flow-service run check`：通过。
- `pnpm --dir projects/flow-service run test`：16 个测试全部通过。
- `pnpm --dir projects/flow-service run build`：通过。
- `pnpm --dir projects/flow-service run mock`：134 条事件，与移除前 `mock.jsonl` 的事件序列完全一致。
- `pnpm --dir projects/flow-service run mock:dist`：退出码 0，三个任务均归档。
- `pnpm --dir projects/web run lint` / `build`：通过。
- 残留检查：运行时代码、测试、依赖、锁文件、演示页均无 `cordis`；决策文档中的 Cordis 说明为有意保留。
- 演示页：`data-detail` 引用与 `DETAILS` 键完全匹配，无外部资源依赖。

## 偏离与补充

- 无偏离。
- 原动作模块 stage 提案不再实施，文档保留其结论作为未来插件化的参考路径。
