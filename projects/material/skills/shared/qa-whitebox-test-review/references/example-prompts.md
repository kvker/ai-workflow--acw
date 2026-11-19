# 示例提示词

## 单仓库白盒测试（后端）

```markdown
使用 $qa-whitebox-test-review 对 sale-platform 做白盒测试代码核对。

测试用例：artifacts/qa/full-testcases-xmind.md
待检仓库：repos/sale-platform

要求：
- 开始前确认仓库当前分支和最新提交
- 严格逐条用例、逐步骤核对，不要漏项
- 每一步都输出：实现归属、前端是否实现、后端是否实现、综合结论、测试结果、代码证据、可能的 bug / 隐患
- 报告写到 artifacts/qa/whitebox/be-white-box-test.md
```

## 单仓库白盒测试（前端）

```markdown
使用 $qa-whitebox-test-review 对 同仓多端实现 做白盒测试代码核对。

测试用例：artifacts/qa/full-testcases-xmind.md
待检仓库：repos/同仓多端实现

要求：
- 开始前确认仓库当前分支和最新提交
- 严格逐条用例、逐步骤核对，不要漏项
- 报告写到 artifacts/qa/whitebox/fe-white-box-test.md
```

## 多仓库白盒测试（前后端）

```markdown
使用 $qa-whitebox-test-review 对以下仓库做白盒测试代码核对。

测试用例：artifacts/qa/full-testcases-xmind.md
待检仓库：
- repos/sale-platform（后端）
- repos/同仓多端实现（前端）

要求：
- 开始前逐个仓库确认当前分支和最新提交
- 如果某个仓库未挂载或无法进入目录，先在验证范围表里标记"仓库缺失/待补"，列出受影响的用例，不要静默跳过
- 先完整通读测试用例，再按业务模块拆分核对
- 严格逐条用例、逐步骤核对，不要漏项
- 前后端仓库合并为一份报告，写到 artifacts/qa/whitebox/issue-white-box-test.md
- 报告顶部列出被检查工程清单
```

## 对已有结果补充核对

```markdown
使用 $qa-whitebox-test-review 在已有白盒测试结果上补充核对。

已有结论文档：artifacts/qa/whitebox/be-white-box-test.md
新增核对仓库：repos/sale-platform

要求：
- 不要重写已验证通过的结论
- 直接补充状态流转、枚举、保存逻辑、导出逻辑的验证结果
- 如果结论冲突，明确指出冲突点和影响
- 保持原表格结构，在对应步骤行追加结论
- 报告追加到同一份 artifacts/qa/whitebox/be-white-box-test.md
```
