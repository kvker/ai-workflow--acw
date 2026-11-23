# 执行方案

## 步骤

1. 核对当前运行时实现与 Cordis 4.0.0-rc.13 源码，确认顺序、数据与隔离机制。
2. 在 `projects/flow-service/docs/action-module-plugins.md` 编写设计提案，覆盖需求中的五项完成标准。
3. 对照 `src/runtime` 现有文件，补充文件级改动清单与行为等价映射。
4. 用 grep 与 `git status` 验证文档引用真实路径、未改动 `.ts` 代码。
5. 逐项 Review 并记录证据。

## 影响位置

- `projects/flow-service/docs/action-module-plugins.md`（新增）

## 约束

- 文档明确标注“设计提案，未实现”，避免被误读为现状。
- 引用的 Cordis API 必须以安装版本源码为准，不凭记忆。
- 不新增依赖、不改动运行时源码和测试。

## Review 计划

逐项核对 AC-1 至 AC-5，证据包括文档章节、源码路径、版本号、grep 结果和 Git 状态。
