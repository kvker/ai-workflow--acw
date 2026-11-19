# 人工辅助线技能

`skills/manual/` 是人工辅助线技能家族，服务本地工作区里的 Codex、Claude、OpenCode 和人工协作。它与 `skills/ai-loop/` 物理隔离，不共享运行时、交接物或错误码；只参考其「节点编排 + 原子能力」的架构。

## 定位

- 场景入口是 `assist-*`：`assist-prd`、`assist-fe`、`assist-be`、`assist-qa`、`assist-deploy`。
- 其余 `dev-*`、`test-*` 和 `check` 是可按需调用的能力，不构成流程。
- 执行方式：交互式，允许追问、人工确认和最小必要命令校验。
- 状态来源：只依赖 `artifacts/`；`tmp/` 只作草稿。
- 不维护流程节点、准入判断和门禁。

## 技能前缀

| 前缀 | 内容 |
| --- | --- |
| `assist-` | 五个场景入口 |
| `dev-` | 前端和后端开发能力 |
| `test-` | 测试能力 |
| `check` | 跨场景检查能力（产物、变更、覆盖、文档、交付证据） |

## 技术栈匹配

`manual/` 中的 `dev-*`、`test-*` 技能是**参考实现**，不构成默认技术栈。使用前先确认目标仓库的技术栈；不匹配时换用项目自己的 skill，或按目标仓库调整。

| 技能 | 参考技术栈 |
|------|------------|
| `dev-java-workspace-guardrails`、`dev-ddl-platform-compatibility` | Java / Maven / MySQL 示例 |
| `dev-test-generation` | Java / Spring / JUnit 示例 |
| `test-api-script-generation`、`test-scene-script-generation`、`test-api-scenario-case-builder` | pytest-auto-api 示例 |
| `test-data-qa-backfill` | Playwright / Ant Design 示例 |
| `dev-fe` | 前端工程示例（React / Vue / React Native 等按目标仓库） |
| `dev-technical-design`、`dev-requirements-analysis`、`dev-task-splitting`、`dev-reverse-analysis` | 通用方法论，示例偏 Java 分层 |

## 场景入口（`assist-*`）

| 入口 | 作用 |
| --- | --- |
| `assist-prd` | 产品 PRD：澄清、逐章成文、检查建议和定稿建议 |
| `assist-fe` | 前端：项目定位、开发、自检和交付建议 |
| `assist-be` | 后端：方案、实现、自检和交付建议 |
| `assist-qa` | 测试：范围、设计、执行、报告和交付建议 |
| `assist-deploy` | 交付：发布准备、风险提示、回滚建议和结果记录 |

入口只负责按场景给建议和路由到能力；是否开始、是否继续、是否发布由执行人决定。

## 产品辅助

产品侧只保留 `assist-prd`，不设流程节点和准入判断；执行步骤见 `skills/manual/assist-prd/SKILL.md`。

- 产品知识在 `background/manual/knowledge/product/`：`prd-writing.md`（每章问题和提问原则）、`prd-checks.md`（检查建议）、`prd-rules.md`（写作规则、产物落位和决策归属）。
- 检查资产复用 `skills/shared/prd-quality-review/`，全局产品规则见 `conventions/shared/global-product-rules.md`。
- 正式产物只有 `artifacts/prd.md`；是否开工、是否接受风险由执行人决定。

## 通用能力

| 技能 | 用途 |
| --- | --- |
| `check` | 产物、变更完整性、测试覆盖、文档契约、交付证据检查 |

## 前端能力

| 技能 | 用途 |
| --- | --- |
| `dev-fe` | 前端工作区路由：项目定位、查询、开发、自检、运行 |
| `dev-api-doc-review` | 接口文档与前端实现的契约核对 |

## 后端能力

| 技能 | 用途 |
| --- | --- |
| `dev-requirements-analysis` | PRD 转架构需求文档 |
| `dev-technical-design` | 架构需求转技术方案 |
| `dev-task-splitting` | 技术方案拆开发任务 |
| `dev-reverse-analysis` | 存量代码反向梳理业务基线 |
| `dev-test-generation` | 单元测试生成 |

## 测试能力

| 技能 | 用途 |
| --- | --- |
| `test-design-workflow` | 测试设计总控，产出分析统计和 XMind 用例 |
| `test-function-module-breakdown` | 测试设计 Phase1：功能清单基线 |
| `test-function-testcase-design` | 测试设计 Phase2：细粒度功能用例 |
| `test-scenario-matrix-builder` | 测试设计 Phase3/4：业务场景用例 |
| `test-api-scenario-case-builder` | 功能用例收敛为接口自动化场景用例 |
| `test-api-script-generation` | 单接口 pytest-auto-api YAML |
| `test-scene-script-generation` | 录制文件生成、运行和调试场景 YAML |
| `test-data-qa-backfill` | 补充 data-qa 锚点 |
| `test-report` | 生成测试报告 |

## 工具类

| 技能 | 用途 | 引用场景 |
| --- | --- | --- |
| `dev-fetch-web-content` | 抓取在线文档和网页正文 | `assist-prd` 材料盘点、`assist-be` 第三方文档 |

## 本地工作区

本地工作区需要同时保留两类路径：

- `skills/manual/`、`skills/shared/`：Skill 内部引用和脚本命令使用，保持与物料库一致的相对位置。
- `.agents/skills/`：对应 AI 工具的技能发现目录，按工具复制或链接同一批 Skill；`.codex/agents/` 用于 Agent 定义。

初始化脚本负责从物料库同步这两类路径。物料配置按前缀加载，例如 `skills/manual/assist-*`、`skills/manual/dev-*`、`skills/manual/test-*` 和 `skills/manual/check`。若只同步工具目录，老 skill 里的 `skills/manual/...` 引用会断链。

## 产物约定

| 场景 | 产物 |
| --- | --- |
| 产品 | `artifacts/prd.md` |
| 前端、后端、测试 | 按能力 skill 约定输出分析、方案、检查记录和报告 |
| 交付 | 按能力 skill 约定输出发布记录、回滚方案和归档材料 |

检查只读取 `artifacts/`、`conventions/`、`background/` 和 `repos/`；不读取 `tmp/` 作为检查依据。

## 依赖的中性能力

以下能力位于 `skills/shared/`，人工辅助线按需加载，不在本目录复制：

| 能力 | 使用技能 |
| --- | --- |
| `prd-quality-review` | `assist-prd` 的 PRD 静态检查与切片检查 |
| `source-impact-review` | `assist-qa` 的源码 Diff 影响面审查 |
| `qa-whitebox-test-review` | `assist-qa` 的源码级白盒审查 |
| `release-readiness-check` | `assist-deploy` 的发布前检查（按需） |
| `git-ops` | `assist-deploy` 的人工操作 |

## 与 ai-loop 的边界

| 项 | ai-loop | 人工辅助线 |
| --- | --- | --- |
| 运行时 | `workflow_state` + handoff | `artifacts/` |
| 交互 | 静默、只读静态 | 交互、可执行最小必要命令 |
| 聚合 | `first-blocking-failure` | 无流程聚合，按需汇总问题与建议 |
| 校验 | `skills/ai-loop/audit-writer/scripts/validate_pipeline.py` | 引用审计（无流程校验器） |

`skills/manual/**` 不得引用 `skills/ai-loop/**`，边界靠引用审计和人工检查。

## 校验

技能或知识变更后运行引用审计：

```bash
python3 skills/shared/material-ref-audit/scripts/check_refs.py
```
