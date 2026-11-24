# 原始任务

## 用户描述

> 请更新 AI Loop 的架构设计，只有两点：
> 1. 一条节点链改为三个平级执行 Flow：product（prd）、development（development）、test（testing）。
> 2. archive 不再作为测试后的分支或人工节点，改为独立生命周期标签：pending → delivered → published，不参与 in / do / out。
> 测试完成即自动流程结束，归档泳道由 archive 状态派生；完成语义区分 automationComplete、archived、published。
> 只需同步 architecture.html 和 workflow-authoring 中的示意、状态字段和完成说明，不需要把执行细节、迁移步骤和文件清单写进元框架。旧 product + delivery 状态不再兼容，按旧格式拒绝处理即可。

## 范围

- `background/architecture/architecture.html`
- `conventions/workflow-authoring.md`
