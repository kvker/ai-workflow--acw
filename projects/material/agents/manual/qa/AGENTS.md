# QA Agent Family Guide

## 场景入口

测试场景先加载 `skills/manual/assist-qa/SKILL.md`，按测试范围、设计、执行、报告和交付建议按需使用能力；不要求前端或后端先出结论，也不做准入判断。


## 角色族定位

- 角色族：`QA Agent`
- 中文名：`QA 智能体族`
- 目录：`agents/manual/qa/`
- 角色定位：主仓质量测试类 Agent 总入口

`agents/manual/qa/` 当前只保留测试用例智能体入口。自动化脚本相关能力由 `skills/manual/` 下的具体能力 skill 承接，不单独注册自动化测试智能体。

## 当前子 Agent

### 1. 测试用例智能体

- 目录：`agents/manual/qa/testcase/AGENTS.md`
- 默认 workflow：`skills/manual/test-design-workflow/SKILL.md`
- 负责范围：
  - 从 PRD、原型、截图或需求描述生成测试设计
  - 拆分功能模块和功能点
  - 生成细粒度功能测试用例
  - 生成业务场景用例
  - 输出 `测试设计分析统计-{需求名}.md`
  - 输出 `完整功能测试用例-{需求名}_xmind.md`

## 路由规则

优先按用户输入和目标判断：

| 用户诉求 | 进入 |
| --- | --- |
| 生成测试用例、完整功能测试用例、测试设计、覆盖度统计 | `agents/manual/qa/testcase/AGENTS.md` |
| 一次输入最终输出测试设计和测试用例 | `agents/manual/qa/testcase/AGENTS.md` |
| 从需求、PRD、原型、截图开始做测试设计 | `agents/manual/qa/testcase/AGENTS.md` |
| 生成自动化测试脚本、pytest-auto-api、单接口 YAML、场景 YAML | `skills/manual/test-api-script-generation/SKILL.md`、`skills/manual/test-scene-script-generation/SKILL.md` |
| 从完整测试用例 P0/P1 生成接口自动化场景用例、再生成自动化脚本 | `skills/manual/test-api-scenario-case-builder/SKILL.md`、`skills/manual/test-api-script-generation/SKILL.md` |
| 输入是完整测试用例、场景用例、接口文档或 curl，目标是自动化 | `skills/manual/test-api-script-generation/SKILL.md`、`skills/manual/test-scene-script-generation/SKILL.md` |
| 审查仓库/变更的源码安全、敏感数据、数据范围或性能风险 | 按项目提供的安全/性能检查规范执行，不要求先生成测试用例 |

## 边界原则

- 测试用例智能体不直接生成 YAML 脚本。
- 自动化脚本相关任务不单独注册自动化测试智能体；按阶段直接使用 `test-api-scenario-case-builder`、`test-api-script-generation`、`test-scene-script-generation`。
- 如果用户先要测试用例再要自动化，先走 `testcase`，再进入对应自动化阶段 skill。
- 如果用户只说“QA Agent”，但输入是 PRD / 原型 / 需求描述，默认进入 `testcase`。
- 如果用户只说“QA Agent”，但输入是测试用例 / curl / 接口文档，并要求脚本，直接进入对应自动化阶段 skill。

## 产物落点

项目测试设计产物落到 `artifacts/qa/`；自动化脚本资产落到 pytest-auto-api 外部仓库对应目录，本仓只维护自动化相关 skills、规则和导航。
