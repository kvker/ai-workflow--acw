# 命名与格式约定

本文件只记录有材料证据的稳定规律；没有稳定证据时保持简短。

## 命名

| 对象 | 规则 | 证据 |
|------|------|------|
| 技能目录 | 小写连字符（kebab-case），frontmatter `name` 与目录名一致 | `projects/material/conventions/shared/material-maintenance.md` |
| 技能前缀 | `ai-loop-*`、`assist-*`、`dev-*`、`test-*` | `projects/material/skills/*/AGENTS.md` |
| 规则文件前缀 | `dev-`、`ops-`、`redline-`、`judgement-` | `projects/material/conventions/manual/AGENTS.md` |
| Artifact | `YYYYMMDD__task-name`，日期用 UTC，任务名小写连字符 | `conventions/workflow.md` |
| 目录说明 | 统一用 `AGENTS.md`，除物料库根目录外不建 `README.md` | `projects/material/AGENTS.md` |
| npm 包 | 使用组织作用域 `@ai-efficiency/*`；包名小写连字符，如 `service`、`flow-service`、`web` | `projects/ai-service/package.json`、`projects/flow-service/package.json`、`projects/web/package.json` |
| HTTP 路径 | `/api/` 下用 kebab-case 资源名，如 `/api/knowledge-repository`、`/api/workflows` | `projects/ai-service/src/routes/`、`projects/flow-service/src/routes/` |
| 节点交接物 | `artifacts/{node_id}-handoff.json` 与 `artifacts/{node_id}-handoff.md` | `projects/flow-service/AGENTS.md` |
| Agent 定义目录 | 流程 Skill 与审查 Skill 统一在 `.agents/skills`；审查 Agent 默认在 `.codex/agents/ai-loop/`，OpenCode 可镜像到 `.opencode/agents/ai-loop/` | `projects/workspace/AGENTS.md`、`projects/material/agents/ai-loop/AGENTS.md` |

## 服务配置

- 环境变量使用大写下划线，并按归属服务或集成加前缀，如 `AI_SERVICE_*`、`BUSINESS_*`、`AGENT_*`、`INTENT_*`。
- 不同服务不共用 `PORT`、`HOST` 一类的泛化变量名；`ai-service` 与 `flow-service` 分别使用 `AI_SERVICE_*`、`BUSINESS_SERVICE_*`。
- 配置统一从主工程根 `.env` 加载，允许用专属覆盖变量（`AI_EFFICIENCY_ENV_PATH`、`BUSINESS_ENV_PATH`）指定其他文件。
- 凭据只通过环境变量注入，不写入业务代码或文档；示例文件只使用 `<placeholder>` 或明显假值。

## 文档形态

- 目录说明只写职责、分流规则和阅读顺序，具体正文放对应文件。
- 清单、注册表、职责对照优先使用表格，正文用短段落。
- 同一事实只维护一处，跨目录需要时引用，不复制。
- 路径使用工作区相对路径，不使用个人绝对路径，也不写公司内部主机名。
- frontmatter 用于技能和 API 类文件；治理文档不强制。

## 语言与状态

- 文档正文使用中文；外部接口、命令、协议字段和既有代码命名保留原文。
- 生命周期和 Review 结论使用固定枚举，中文仅用于展示；符号不作为脚本判断依据，见 [document](document.md)。
- 面向人的说明不写对话过程、临时修正和个人语气。

## 工作区模板的额外约束

- 人工模式状态以固定产物文档为准；自动模式状态以 `workflow_state` 与 handoff 为准。
- `artifacts/` 采用白名单，只放阶段固定产物；草稿和中间产物进 `tmp/`。
