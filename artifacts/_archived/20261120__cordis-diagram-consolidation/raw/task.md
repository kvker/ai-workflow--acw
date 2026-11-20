# 原始任务

## 用户指令

上一轮核对发现 `artifacts/20261119__cordis-integration-analysis/` 只剩设计图且缺少 `artifact.json`，`artifacts/20261119__flow-cordis-runtime/artifact.json` 的 `parentArtifactId` 悬空。用户选择「建议 1 + 建议 3」并下达执行指令：

> 那 1 3，开始吧

## 用户追加问题

> 为什么要保存图，不是有网页了么？

据此确认：PNG 仅为 HTML 的位图导出，未被 HTML 引用，也不作为文档入口；不再保留，统一只留 HTML。

## 建议 1 原文

1. `design/` 移到 `background/architecture/`；
2. 删除空的 `artifacts/20261119__cordis-integration-analysis/`；
3. `flow-cordis-runtime/artifact.json` 的 `parentArtifactId` 改回 `null`；
4. 在 `background/workspaces.md` 或 `projects/flow-service/src/runtime/README.md` 加一行指向该 html。

## 建议 3 原文

给 `architecture.html` 补入站引用。
