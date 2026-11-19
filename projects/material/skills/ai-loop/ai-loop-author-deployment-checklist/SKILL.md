---
name: ai-loop-author-deployment-checklist
description: 生成、补充或校验 artifacts/deployment-checklist.md；无部署动作时写“本次无需额外部署操作”，不返回 not_applicable。
---

# 部署清单维护

## 使用时机

`args.mode` 决定阶段：

| mode | 使用节点 | 动作 |
| --- | --- | --- |
| `draft` | dev-out | 从 PRD、代码变更、迁移脚本、配置和权限资源生成初稿 |
| `supplement` | test-do | 补充验收步骤、回滚方式和联调依赖；缺失时补建 |
| `verify` | test-out | 校验存在性、非空与报告引用一致性 |

## 初稿（draft）

按 `.agents/skills/qa-whitebox-test-review/references/deployment-checklist-template.md` 生成，覆盖：

1. SQL / 数据变更。
2. 配置与字典。
3. 权限资源。
4. 交互路径。
5. 外部依赖。
6. 发布顺序。
7. 验收步骤。
8. 回滚方式。

没有部署动作时保留文件并写“本次无需额外部署操作”，不得省略文件。

## 补充（supplement）

1. 读取开发出口生成的清单，补充验收步骤、回滚方式和联调依赖。
2. 清单缺失时按模板补建。
3. 报告中的部署清单小节只引用路径和摘要，不重复 SQL、配置值、权限资源、接口路径或验收操作步骤。

## 校验（verify）

1. 文件存在且内容非空白。
2. 没有部署动作时必须写明“本次无需额外部署操作”。
3. `artifacts/testing-report.md` 包含 `部署清单` 小节并引用 `artifacts/deployment-checklist.md`。
4. 报告未重复清单中的 SQL、配置值、权限资源、接口路径或验收操作步骤。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/deployment-checklist.json`，`outputs.deployment_checklist` 写清单路径，校验模式额外输出 `passed` 或 `rejected`。

## 错误码

- `DEPLOYMENT_CHECKLIST_MISSING`：清单缺失、为空，或报告未引用、引用不一致。

## 边界

- 纯配置 / 数据类需求同样必须生成清单，把字典、参数、权限数据或第三方配置写入“配置与字典”章节。
- 不执行任何部署动作。
