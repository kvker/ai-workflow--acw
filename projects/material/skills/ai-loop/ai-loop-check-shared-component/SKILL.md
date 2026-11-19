---
name: ai-loop-check-shared-component
description: 检查变更文件是否命中任务配置的公共组件目录（示例 packages/ui/**），命中则转人工排期，不进入测试与部署。
---

# 公共组件改动检查

## 使用时机

开发出口门禁，在范围判定之前执行。

## 输入

- 各目标仓库的 `git status` 与 `git diff` 变更清单
- `args.shared_component_globs`：公共组件目录 glob 列表；未配置时默认 `packages/ui/**` 作为示例

## 判定规则

- `passed`：没有任何变更文件命中配置的公共组件目录。
- `rejected`：任一仓库的变更文件命中配置目录。
- `not_applicable`：未配置公共组件目录，或项目明确声明没有公共组件目录。

判定说明：公共组件被多端或多业务类型复用，改动影响面不可控，不纳入自动流程交付。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/shared-component.json`，命中时 `evidence` 列出文件路径和命中的 glob。

## 错误码

- `SHARED_COMPONENT_CHANGE`：变更命中公共组件目录。

## 边界

- 命中后不再继续后续范围判定。
- 本能力只打回，不自行退回或排期。
