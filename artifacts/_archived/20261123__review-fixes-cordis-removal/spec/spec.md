# 执行方案

## 步骤

1. 从本地 OpenCode 会话数据库恢复原始 478 行设计提案，保存到 `docs/history/`。
2. 在决策文档的第 7 节加入历史提案链接，修正测试改动描述。
3. 给旧 Cordis 运行时 Artifact 写归档摘要，运行归档脚本并同步索引。
4. 更新架构演示页的流程行，补上 `RegistrySkillRunner`。
5. 更新 `projects/flow-service/AGENTS.md` 目录表。
6. 运行类型检查、测试和页面结构检查。
7. 提交并通过 git-flow 推送。

## 影响位置

- `artifacts/20261119__flow-cordis-runtime/`（归档）
- `artifacts/index.json`
- `projects/flow-service/docs/history/action-module-plugins-cordis-proposal.md`（新增）
- `projects/flow-service/docs/action-module-plugins.md`
- `background/architecture/architecture.html`
- `projects/flow-service/AGENTS.md`

## 约束

- 历史提案保持 478 行原文，不重写内容。
- 已归档 Artifact 不再修改内部字段。
- 推送前确认本地与远端分支状态，不 force push。

## Review 计划

逐项核对 AC-1 至 AC-5，证据包括归档目录、索引、行数与章节、页面流程行、测试输出和 Git 状态。
