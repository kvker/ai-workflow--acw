---
name: ai-loop-check-artifact
description: 检查指定产物文件是否存在、非空且不是占位内容。供入口门禁与出口门禁复用。
---

# 产物存在性检查

## 使用时机

节点需要确认上游或本阶段正式产物可用时调用。

## 输入

- `args.files`：要检查的工作区相对路径数组
- 可选 `args.required_sections`：必须出现的小节标题数组

## 判定规则

- `passed`：所有文件存在、内容非空白。
- `rejected`：任一文件缺失或内容为空白、占位符。
- `not_applicable`：`args.files` 为空时使用，必须写 `reason`。

检查项：

1. 文件存在且不是空文件。
2. 内容不只是标题、待补充、TODO 之类占位。
3. 提供 `required_sections` 时，每个小节标题都能在文件中找到。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/artifact.json`：

```json
{
  "step_id": "artifact",
  "skill": "ai-loop-check-artifact",
  "status": "passed",
  "evidence": { "checked": ["artifacts/prd.md"] },
  "outputs": {}
}
```

## 错误码

- `ARTIFACT_MISSING`：产物缺失或为空。

## 边界

- 只做存在性与结构检查，不判断内容质量。
- 不接受其他文件名替代 pipeline 中声明的路径。
