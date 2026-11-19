---
name: assist-be
description: 后端需求从方案到交付建议时使用，覆盖需求分析、技术方案、任务拆分、实现、自检和交付检查建议。用于人工辅助线的后端场景。
---

# 后端辅助

## 定位

AI 给方案建议、实现路径和检查结果；是否开始、改到什么程度、是否交付由执行人决定。不维护流程节点和准入判断。

## 参考

- `conventions/manual/dev-cross-repo-contract.md`：跨仓库契约和依赖版本。
- `conventions/manual/dev-java-workspace-guardrails.md`：Java 和构建护栏。
- `conventions/manual/dev-ddl-platform-compatibility.md`：DDL 平台兼容。
- `background/manual/development/backend.md`：仓库、技术栈、常见坑和交付检查。
- 能力：按 `dev-*` 前缀加载，清单见 `skills/manual/AGENTS.md`。

## 场景

### 1. 需求和方案

- 存量系统先用 `dev-reverse-analysis` 梳理业务基线，再进入需求分析。
- 用 `dev-requirements-analysis` 梳理业务边界、工程边界、用例、流程、数据和接口。
- 用 `dev-technical-design` 输出技术方案，明确分层、数据模型、接口和依赖。
- 需要拆任务时用 `dev-task-splitting`。
- 对接第三方或开放平台时，用 `dev-fetch-web-content` 读取在线 API 文档。

### 2. 实现

- 按 `目标仓库分层规范` 实现，Interfaces 层规则见其 `assets/interfaces-layer.md`；接口契约遵循 `dev-cross-repo-contract.md`。
- 涉及 DDL 时遵循 `dev-ddl-platform-compatibility.md`。
- 不默认修改 Maven 构建文件或启动后端；需要时先提示执行人。

### 3. 自检

- 用 `check` 核对产物和变更完整性，配合静态编译检查。
- 需要查接口参数或核对后端数据时，使用项目提供的只读查询工具。
- 补单元测试时用 `dev-test-generation`。
- 检查 PRD 覆盖、技术方案落位、接口契约、DDL 和测试证据。
- 输出发现的问题、影响和建议，不判定通过或不通过。

### 4. 交付建议

- 列出交付前风险、待确认项和建议；需要发布时转 `assist-deploy`。
- 跨仓库依赖未对齐时提示先升版本发布，再继续。

## 人工确认点

- 业务边界、工程边界和方案取舍。
- 跨仓库契约是否升版、依赖方是否同步。
- 是否交付、是否发布。

## 边界

- 不维护流程顺序，不做准入判断。
- 不替执行人决定技术方案或接受风险。
