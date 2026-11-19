# AI Loop Skills

`skills/ai-loop/` 存放 AI Loop 的节点编排技能与原子能力。节点顺序、门禁与产物契约见 `conventions/ai-loop/ai-loop.md`；编排、聚合与步骤结果契约见 `conventions/ai-loop/ai-loop-skill-contract.md`。

AI Loop 专属技能统一放本目录，不放入 `skills/shared/`，避免随共享物料被整体分发到其他项目。

## 分层

| 层 | 内容 | 职责 |
| --- | --- | --- |
| 节点编排 | 9 个节点目录的 `SKILL.md` + `pipeline.yaml` | 顺序、阻断、聚合、交接物 |
| 原子能力 | `ai-loop-*/` | 单个可判定的检查或产出动作 |
| 外部能力 | `skills/shared/` 下 3 个审查 Skill | 由运行时原样复制进工作区，loop 不复制内容、不改动源 |

节点 `SKILL.md` 只写输入、编排方式与本节点要点；检查规则、阈值和判定细节一律在原子能力中维护。

## 节点清单

| 目录 | 节点 | 主要产物 |
| --- | --- | --- |
| `pm-in/` | PRD 阶段入口门禁 | `artifacts/prd-handoff.json` |
| `pm-do/` | PRD 成稿 | `artifacts/prd.md` |
| `pm-out/` | PRD 阶段出口门禁 | `artifacts/prd-handoff.json` |
| `dev-in/` | 开发阶段入口门禁 | `artifacts/development-handoff.json` |
| `dev-do/` | 代码实现 | `artifacts/development-handoff.json` |
| `dev-out/` | 开发阶段出口门禁 | `artifacts/development-handoff.json`、`artifacts/deployment-checklist.md` |
| `test-in/` | 测试阶段入口门禁 | `artifacts/testing-handoff.json` |
| `test-do/` | 白盒审查与测试报告 | `artifacts/testing-report.md`、`artifacts/testing-handoff.json` |
| `test-out/` | 测试阶段出口门禁 | `artifacts/testing-handoff.json` |

## 原子能力清单

| 能力 | 作用 |
| --- | --- |
| `ai-loop-check-upstream-state` | 上游节点完成状态与当前节点 |
| `ai-loop-check-task-description` | 任务描述可执行性 |
| `ai-loop-check-artifact` | 产物存在且非空 |
| `ai-loop-check-branch` | Git 目标分支一致性（可选） |
| `ai-loop-check-repo-coverage` | 仓库覆盖与缺失上报 |
| `ai-loop-check-entry-point` | 跨入口行为覆盖（4 种模式） |
| `ai-loop-check-verification-class` | 验证分类齐全与闭环口径 |
| `ai-loop-check-shared-component` | 公共组件目录改动拦截（默认示例 `packages/ui/**`，可配置） |
| `ai-loop-check-symbol-resolution` | 语言级符号解析（可选适配器） |
| `ai-loop-check-static` | 技术栈无关的静态检查；语言适配器可选（示例见技能内 adapters/） |
| `ai-loop-write-handoff` | 交接物聚合与写入 |
| `ai-loop-author-prd` | PRD 成稿 |
| `ai-loop-check-prd-structure` | PRD 结构检查 |
| `ai-loop-implement-change` | 代码实现 |
| `ai-loop-check-ui-guardrails` | 前端 UI 多端守卫（可选） |
| `ai-loop-verify-change-scope` | 变更范围与字段链路复核 |
| `ai-loop-check-testing-report` | 测试报告门禁检查 |
| `ai-loop-author-deployment-checklist` | 部署清单生成、补充与校验（有部署动作时） |

## 外部审查能力

以下能力仍维护在 `skills/shared/`，运行时在初始化工作区时原样复制到 `.agents/skills`，loop 不保存副本：

| 能力 | 触发节点 |
| --- | --- |
| `prd-quality-review` | `pm-out` 独立 PRD 质量审查 |
| `qa-whitebox-test-review` | `test-do` 独立白盒审查 |
| `source-impact-review` | `test-do` 源码影响面审查、`test-out` 结论复核 |

审查 Agent 位于 `agents/ai-loop/`，只读证据、只写 `artifacts/`，不推进 `workflow_state`；节点负责准备输入、读取结论并写入正式交接物。

## 部署清单

`dev-out` 通过 `ai-loop-author-deployment-checklist` 生成 `artifacts/deployment-checklist.md` 初稿，`test-do` 补充验收步骤和回滚方式，`test-out` 校验文件存在且测试报告引用它。模板见 `skills/shared/qa-whitebox-test-review/references/deployment-checklist-template.md`。

## 校验

```bash
python3 skills/ai-loop/audit-writer/scripts/validate_pipeline.py
```

校验 pipeline 引用、步骤字段、交接物路径与能力目录一致性。新增或修改能力后必须运行。
