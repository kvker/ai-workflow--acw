# 执行方案

## 步骤

1. 更新 `workflow-authoring.md` 的模式表、Flow/Node 定义、状态字段、验证清单、示例和常见错误。
2. 把 `architecture.html` 的线性节点链改为三个平级 Flow 卡片，移除节点间箭头。
3. 移除 archive 分支卡片，改为独立生命周期条带，并补 `automationComplete` 完成卡。
4. 更新详情弹窗：三个 Flow、automationComplete、archive 生命周期、完成语义。
5. 检查 HTML `data-detail` 与 `DETAILS` 键匹配，检索旧 archive 分支与旧状态格式残留。

## 影响位置

- `conventions/workflow-authoring.md`
- `background/architecture/architecture.html`

## 约束

- 只写示意、状态字段与完成说明；不写执行细节、迁移步骤、文件清单。
- archive 不参与 in / do / out。
- 旧 `product + delivery` 状态格式直接拒绝。

## Review 计划

逐项核对 AC-1 至 AC-5，证据包括文档章节、HTML 结构检查与残留检索。
