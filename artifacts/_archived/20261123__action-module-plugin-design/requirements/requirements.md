# 需求：动作模块插件化设计

## 目标

把 Flow Service 运行时的组合单位从“节点”下沉到“动作模块”：节点固定提供 `in/do/out` 三个入口，每个入口内部由 Cordis 装配若干 stage 插件；产出可直接指导实现的设计文档。

## 范围

- 设计对象：`projects/flow-service/src/runtime`
- 文档位置：`projects/flow-service/docs/action-module-plugins.md`
- 需要覆盖：目标模型、Cordis 机制依据、stage 契约、装配与执行流程、基线插件、扩展与复用、失败语义、文件改动清单、测试与迁移

## 非目标

- 不修改运行时代码。
- 不切换 HTTP 服务到 Cordis 运行时。
- 不接入真实 LLM / Intent 服务。
- 不实现并行 stage、配置化插件加载或 `after/before` 拓扑排序。

## 设计决策

- 执行器：runner 负责 stage 排序与调用；Cordis 负责装配、服务注入、隔离和作用域生命周期（方案 B）。
- 数据流：每次执行创建一份 `ActionContext`，由 runner 逐 stage 传递。
- 顺序：stage 声明数值 `order`，registry 稳定排序；不引入 DAG。
- 失败：stage 返回 `continue` 或 `stop`；软判断累积原因，结论 stage 统一裁决。

## 完成标准
- [ ] AC-1: 文档明确“节点骨架固定、动作模块内插件组合”的目标模型，并说明与当前节点级插件实现的差异。
- [ ] AC-2: 文档基于实际安装的 Cordis 版本说明顺序、数据传递与隔离机制，并说明为何执行器由 runner 承担。
- [ ] AC-3: 文档给出可直接编码的 stage 契约、排序规则、模块装配流程和基线插件清单。
- [ ] AC-4: 文档覆盖扩展插件的增删、跨模块复用、失败累积与 needs_human 短路语义。
- [ ] AC-5: 文档给出文件级改动清单、测试计划、迁移步骤与风险，并明确本轮未改动代码。
