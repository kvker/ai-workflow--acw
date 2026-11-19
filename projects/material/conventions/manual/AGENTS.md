# 人工辅助线规则

`conventions/manual/` 存放人工辅助线的稳定规则。文件全部平铺，按前缀区分用途。

| 文件 | 作用 |
| --- | --- |
| `dev-cross-repo-contract.md` | 跨仓库后端接口复用、`*-api` 契约变更和依赖版本对齐 |
| `dev-ddl-platform-compatibility.md` | 数据库 DDL 平台兼容：不写 ENGINE / CHARSET / COLLATE，避免关键字列名 |
| `dev-java-workspace-guardrails.md` | Java / Maven 工作区护栏：默认不触碰构建，构建或契约变更走人工处理 |
| `redline-list.md` | 红线清单和 AI 提示口径 |
| `judgement-points.md` | 人工判断点、触发时机和提示方式 |
| `ops-allowed-actions.md` | AI 可直接执行和默认不允许的动作 |

## 技术栈说明

`dev-java-workspace-guardrails.md`、`dev-ddl-platform-compatibility.md` 是 Java / MySQL 参考规则，不是所有项目的默认约束。使用前确认目标仓库技术栈；不匹配时按项目规则替换。

## 写入规则

- 新增规则按前缀命名：开发规则用 `dev-`，操作规则用 `ops-`，红线用 `redline-`，判断点用 `judgement-`。
- 红线只提示，不拦截；人决定继续就继续，并记录风险。
- 人工判断点只保留知识条目，不引入 flow、stages、nodes、gates、human_gates。
- 操作规则不复制 `background/` 的事实和命令；需要时引用。
- 前端 UI 护栏见 `conventions/shared/fe-ui-change-guardrails.md`。
- 代码事实回到真实业务仓、子项目 `AGENTS.md` 和源码验证。

## 后端产物与路径

- 代码分析根目录统一为工作区 `repos/<仓库名>`，不写死仓库名。
- 业务基线文档落位 `background/manual/knowledge/<领域>/`，文件名以 `YYYY-MM-DD-<工程名>-` 开头。
- 承载技能：`dev-reverse-analysis`（业务基线反向分析）、`dev-requirements-analysis`（架构需求分析）。
