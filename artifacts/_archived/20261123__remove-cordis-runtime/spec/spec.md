# 执行方案

## 步骤

1. 重写 `projects/flow-service/docs/action-module-plugins.md`，记录去 Cordis 决策、替代结构与未来插件化路径。
2. 更新 `src/runtime/README.md` 的结构图和文件表。
3. 新增 `src/runtime/runtimeHost.ts`，删除 `cordisHost.ts`。
4. 将 `CordisSkillRunner` 改为 `RegistrySkillRunner`，节点插件注册改为普通函数。
5. 移除 `types.ts` 中的 Cordis 上下文类型，更新 `harness.ts` 组装。
6. 从 `package.json` 移除 `cordis`，更新锁文件。
7. 更新测试名称，保持断言不变。
8. 更新 `background/architecture/architecture.html` 的 Cordis 层与细节弹窗。
9. 运行类型检查、测试、构建和 mock，检查残留引用。

## 影响位置

- 文档：2 个文件
- 代码：`runtimeHost.ts`（新增）、`cordisHost.ts`（删除）、`registry.ts`、`nodes.ts`、`types.ts`、`harness.ts`
- 依赖：`package.json`、`pnpm-lock.yaml`
- 测试：`test/runtime.test.ts`（仅名称）
- 演示：`background/architecture/architecture.html`

## 约束

- 不改状态机、门禁、LLM/Intent、任务存储和 HTTP 服务。
- 保持现有测试断言和 mock 输出事件不变。
- 锁文件更新优先使用 pnpm，走内网镜像。

## Review 计划

逐项核对 AC-1 至 AC-5，证据包括文档章节、源码引用、依赖检查、测试输出和页面检查。
