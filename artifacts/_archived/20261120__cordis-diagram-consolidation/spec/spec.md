# 执行方案

## 步骤

1. 新建 `background/architecture/`，用 `git mv` 迁入 `architecture.html`。
2. 用 `git rm` 删除 5 张 PNG，清理空目录 `artifacts/20261119__cordis-integration-analysis/`。
3. 将 `artifacts/20261119__flow-cordis-runtime/artifact.json` 的 `parentArtifactId` 置为 `null`。
4. 在 `projects/flow-service/src/runtime/README.md` 增加指向架构图的入口行。
5. 执行结构、引用与离线可用性检查。

## 影响位置

- `background/architecture/architecture.html`（新增）
- `artifacts/20261119__cordis-integration-analysis/`（删除）
- `artifacts/20261119__flow-cordis-runtime/artifact.json`（字段修正）
- `projects/flow-service/src/runtime/README.md`（新增一行引用）

## 约束

- HTML 不做内容改写。
- 删除的 PNG 可从提交 `47121c7`、`e5e1536` 恢复。
- 不触碰 runtime 代码。

## Review 计划

逐项核对 AC-1 至 AC-5，记录路径、命令结果与 Git 状态作为证据。
