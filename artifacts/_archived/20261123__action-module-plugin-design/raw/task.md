# 原始任务

## 用户背景

用户希望 Flow Service 的组合边界下沉：每个节点固定有 `in/do/out` 三个 IPO 流程模块，每个模块内部由 Cordis 组合若干插件；`[硬校验, 软判断, 结论]` 是长期保留的基线阶段，其他插件可自由增删。

## 讨论结论

- 顺序：Cordis 的先后由事件监听器数组顺序与 `prepend` 决定，分发模式有 `emit` / `parallel` / `serial` / `bail` / `waterfall`；没有 `before/after` DAG。
- 数据：Cordis 没有内建流水线数据通道，可通过 `provide/inject` 共享服务并用 `isolate` 隔离，或使用 `waterfall` 参数链。
- 失败：软判断需要累积拒绝原因，不能一失败就短路；`serial` 会短路，不适合直接使用。
- 方案选择：用户确认采用方案 B——Cordis 负责装配、隔离与生命周期，runner 负责按序执行 stage 并传递 `ActionContext`。

## 本次指令

> B。

即按方案 B 编写设计文档，不实现代码。
