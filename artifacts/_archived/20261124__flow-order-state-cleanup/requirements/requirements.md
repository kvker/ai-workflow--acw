# 需求：Flow 顺序与旧状态清理

## 目标

修正元框架文档中三个平级 Flow 的顺序关系，并从框架文档中完全移除旧 `product + delivery` 状态格式的说明。

## 范围

- `conventions/workflow-authoring.md`
- `background/architecture/architecture.html`

## 非目标

- 不改运行时代码、物料库、看板。
- 不改 ACW 归档中的历史任务记录。

## 完成标准
- [ ] AC-1: workflow-authoring 明确三个平级 Flow 按 `product → development → test` 顺序执行，并说明“平级”指层级相同、不等于并发。
- [ ] AC-2: architecture.html 恢复 Flow 间顺序箭头与顺序说明，移除“并行执行”等表述。
- [ ] AC-3: 两个框架文档完全移除旧 `product + delivery` 状态格式的描述、拒绝说明与常见错误条目。
- [ ] AC-4: HTML `data-detail` 与 `DETAILS` 键匹配、内嵌脚本语法通过，旧表述零残留。
- [ ] AC-5: 未改代码、物料库与看板，ACW 归档保留历史记录。
