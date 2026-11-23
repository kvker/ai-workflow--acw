# 原始任务

## 背景

`20261123__remove-cordis-runtime` 完成并提交后，独立审查发现四处流程闭环问题：

1. 旧 Artifact `20261119__flow-cordis-runtime` 仍以 completed 挂在活跃索引，Review 证据指向已删除的 Cordis 实现。
2. 设计任务归档的唯一交付物被覆盖，原 478 行提案不在 Git 历史中。
3. 架构演示页流程行省略了 `RegistrySkillRunner` 层。
4. 归档元数据与文档细节不完整，`AGENTS.md` 目录表缺少 `src/runtime/` 与 `docs/`。

## 用户指令

> 全部修复并提交push
