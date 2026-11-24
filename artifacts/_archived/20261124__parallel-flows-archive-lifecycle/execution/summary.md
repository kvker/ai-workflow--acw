# 执行摘要

## workflow-authoring

- 模式表：`ai-loop` 改为按平级 Flow 推进；混合模式改为自动 Flow + 人工交付/发布。
- 第 1 节：改为三个平级 Flow（product、development、test），Flow 之间无隐式顺序；archive 明确不写入 Flow / Node。
- 第 4 节：状态字段改为 `flows`、`automationComplete`、`archive.status`（pending / delivered / published）、派生 `archived` / `published`。
- 第 4 节要求：明确 `automationComplete`、`archived`、`published` 是三种完成语义；归档泳道由 archive 状态派生；旧 `product + delivery` 格式直接拒绝。
- 第 8 节：验证清单改为 Flow 级别，并增加 test 完成后 automationComplete 的检查。
- 第 9 节：示例改为三个平级 Flow + archive 生命周期。
- 第 10 节：新增“archive 当节点/分支”和“沿用旧 product + delivery 状态”两条常见错误。

## architecture.html

- 小环节点链改为三个平级 Flow 卡片，移除节点间顺序箭头。
- 自动结束卡改为 `automationComplete`，说明 test 完成即触发，且不等于 archived / published。
- 移除 archive 分支卡，改为独立生命周期条带：`pending → delivered → published`。
- 大环详情补状态字段表和三种完成语义；新增 `automationComplete` 与 `archive` 生命周期详情。
- 节点详情改为 Flow 详情，移除“product 完成 → development/in”的顺序语义。
- 更新侧栏 SkillRegistry / 日志说明，去掉小环与 archive 分支表述。

## 验证

- HTML `data-detail` 与 `DETAILS` 键完全匹配，无外部资源。
- 内嵌 JavaScript 通过 `node --check`。
- 无 `archive-branch`、`small-loop` 详情键、`小环`、`node-arrow` 残留。
- 旧 `product + delivery` 只出现在“直接拒绝”的说明中。

## 边界

- 未修改运行时代码、物料库与看板实现。
- 未写迁移步骤、执行细节或文件清单到元框架文档。
