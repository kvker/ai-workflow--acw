# 需求：Cordis 架构图归位与清理

## 目标

把遗留的架构图从半成品 Artifact 目录迁到稳定的背景目录，清理悬空引用与冗余导出图，并补上文档入口。

## 范围

- 迁入：`artifacts/20261119__cordis-integration-analysis/design/architecture.html`
- 迁至：`background/architecture/architecture.html`
- 清理：`artifacts/20261119__cordis-integration-analysis/` 及其中的 5 张 PNG
- 修正：`artifacts/20261119__flow-cordis-runtime/artifact.json` 的 `parentArtifactId`
- 入口：`projects/flow-service/src/runtime/README.md`

## 约束

- 不修改 `architecture.html` 内容。
- 不修改 runtime 源码与测试。
- PNG 只删除工作区文件，保留 Git 历史中的可恢复副本。

## 完成标准
- [ ] AC-1: `architecture.html` 迁至 `background/architecture/`，保持自包含且离线可打开。
- [ ] AC-2: 5 张冗余 PNG 与 `artifacts/20261119__cordis-integration-analysis/` 半成品目录已移除。
- [ ] AC-3: `artifacts/20261119__flow-cordis-runtime/artifact.json` 的 `parentArtifactId` 不再指向不存在的 Artifact。
- [ ] AC-4: 至少一处文档入口引用 `background/architecture/architecture.html`。
- [ ] AC-5: 除本任务自身的记录外，工作区无 `artifacts/20261119__cordis-integration-analysis`、`ops-task-loop` 的残留引用。
