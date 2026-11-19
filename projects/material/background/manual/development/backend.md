# 后端开发知识

## 仓库与技术栈

- 后端以工作区 `repos/<仓库名>` 为准；常见后端技术栈（如 Java/Maven/Spring/MyBatis）只是示例，实际以目标仓库为准。
- 具体模块、分层和依赖以真实仓库的 `pom.xml`、子项目 `AGENTS.md` 和源码为准。

## 跨仓库契约

- 先盘点既有接口，能复用就复用，不为单一需求新增跨仓库契约。
- 修改 `*-api` 契约包必须升版本并发布，provider 先于 consumer。
- 调用方依赖版本必须指向已发布版本；版本未对齐不要声明完成。
- 完整规则见 `conventions/manual/dev-cross-repo-contract.md`。

## Java 和构建护栏

- 默认不修改 `.mvn`、`pom.xml` 等构建文件，不执行 `mvn` 或启动后端工程。
- 需要修改构建或升级契约依赖时，先提示执行人，由人决定。
- 同包类不加 import，避免 Checkstyle 冗余 import 拦截。
- 完整规则见 `conventions/manual/dev-java-workspace-guardrails.md`。

## DDL

- 默认不写 `ENGINE`、`CHARSET`、`COLLATE`，使用目标库默认值。
- 避免关键字列名；建表、改表和迁移脚本要可在不同环境执行。
- 完整规则见 `conventions/manual/dev-ddl-platform-compatibility.md`。

## 交付检查

- 对照 PRD 检查功能、字段、公式、状态、权限、异常和非功能预期。
- 对照技术方案检查分层、调用方向、数据模型、幂等、补偿和发布路径。
- 对照接口文档检查入参、出参、错误码、分页、筛选、排序和兼容性。
- 检查 DDL、初始化脚本、配置变更和测试证据。
- 输出发现的问题、影响和建议，由执行人决定是否继续。
