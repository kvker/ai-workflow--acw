# 需求：平级 Flow 与 archive 生命周期

## 目标

同步元框架中 AI Loop 的架构说明：三个平级执行 Flow，archive 独立生命周期，以及三种完成语义。

## 范围

- `conventions/workflow-authoring.md`：Flow/Node 示意、状态字段、完成说明。
- `background/architecture/architecture.html`：对应示意图与细节弹窗。

## 非目标

- 不写执行细节、迁移步骤、文件清单。
- 不改运行时代码、物料库或看板实现。
- 不保留旧 `product + delivery` 状态兼容。

## 完成标准
- [ ] AC-1: workflow-authoring 的 Flow/Node 示意改为三个平级 Flow：product、development、test；archive 不出现在 Flow/Node 定义中。
- [ ] AC-2: 状态字段更新为按 Flow 的状态、`automationComplete`、`archive.status`（`pending` / `delivered` / `published`），并说明 `archived` / `published` 为派生语义；旧 `product + delivery` 格式明确拒绝。
- [ ] AC-3: 完成说明区分 `automationComplete`、`archived`、`published`；test Flow 完成即自动流程结束，归档泳道由 archive 状态派生。
- [ ] AC-4: architecture.html 同步三个平级 Flow、独立 archive 生命周期、状态字段与完成说明，移除 archive 节点/分支。
- [ ] AC-5: 两个文件结构检查通过，无旧 archive 分支或旧状态格式残留，且未引入执行细节、迁移步骤或文件清单。
