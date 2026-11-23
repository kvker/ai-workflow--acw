# 需求：审查问题修复

## 目标

修复独立审查提出的 Cordis 移除后续问题，关闭活跃索引与历史归档，并提交推送到远端。

## 范围

- 归档旧 Cordis 运行时 Artifact，并从活跃索引移除。
- 恢复 478 行 Cordis 设计提案为历史文档，并在决策文档中建立入口。
- 架构演示页补上 `RegistrySkillRunner` 层。
- 修正决策文档的测试说明，补充 `AGENTS.md` 目录表。
- 提交并推送全部变更。

## 非目标

- 不修改已归档 Artifact 的内部内容（保持只读）。
- 不重新实现 Cordis 或动作模块 stage 化。
- 不改运行时行为、HTTP API 或看板代码。

## 完成标准
- [ ] AC-1: 旧 `20261119__flow-cordis-runtime` 已归档并移出 `artifacts/index.json`，归档摘要注明已被去 Cordis 任务取代。
- [ ] AC-2: 原 478 行 Cordis 设计提案已恢复，章节完整，并可从决策文档跳转。
- [ ] AC-3: 架构演示页补上 `RegistrySkillRunner` 层，与 README、决策文档的层级一致。
- [ ] AC-4: 决策文档测试说明与 `AGENTS.md` 目录表已修正，不再遗漏实际改动范围。
- [ ] AC-5: 变更完成并通过类型检查、测试和页面检查，具备提交与推送条件。
