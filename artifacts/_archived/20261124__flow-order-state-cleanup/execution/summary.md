# 执行摘要

## 顺序修正

- `workflow-authoring.md`：明确三个平级 Flow 按 `product → development → test` 顺序执行；“平级”指层级相同，不等于并发；Flow ID 的顺序必须显式声明，不藏在 Skill 里。
- `architecture.html`：三个 Flow 卡片之间恢复 `→` 箭头；说明改为“顺序执行”；大环详情改为按顺序启动；三个 Flow 详情改为顺序推进。

## 旧状态清理

- 从 `workflow-authoring.md` 删除旧 `product + delivery` 状态格式的接受/拒绝说明与常见错误条目。
- 从 `architecture.html` 删除旧状态格式的拒绝说明。
- 框架文档不再出现旧状态格式；ACW 归档保留历史任务记录。

## 验证

- HTML `data-detail` 与 `DETAILS` 键完全匹配，无外部资源。
- 内嵌 JavaScript 通过 `node --check`。
- 两个框架文档中无“并行”“隐式顺序”“product + delivery”“直接拒绝”残留。
- 三个 Flow 卡片之间有 2 个顺序箭头。
