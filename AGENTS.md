# AI Workflow Meta-Framework

本工作区是一个 AI Context Workspace（ACW），承载 **AI 工作流元框架** 的稳定知识、约定、任务过程与归档记录。元框架同时支持两种工作流形态：

- **人工辅助（manual）**：人主导，AI 提供分析、建议、检查和执行辅助。
- **AI 自动化（ai-loop）**：服务端按节点推进，带门禁、交接物、审查、重试与阻断。

> **当前状态**：已完成从真实业务实例到元框架的收敛。`main` 是通用框架；`framework/meta` 仅保留本地清理过程历史，未推送。业务实现、公司系统和真实数据不在通用框架中。

> **缩写说明**：对话中的“ACW”指 AI Context Workspace；`an-*` 是保留的运行期 Skill 命名空间。

## 工作单元

| 工作单元 | 路径 | 定位 | 目录说明 |
|---------|------|------|----------|
| AI 物料库 | `projects/material/` | 维护角色 Agent、Skills、背景知识与稳定规则，供人工辅助线和 AI 自动化线注入 | `projects/material/AGENTS.md` |
| 工作区模板 | `projects/workspace/` | 运行时工作区骨架，支持人工与自动化两种状态表达 | `projects/workspace/AGENTS.md` |
| AI Service | `projects/ai-service/` | 中性 AI 运行时：工作区、Agent 会话、Chat/Intent 转发与 Business Plugin 宿主 | `projects/ai-service/AGENTS.md` |
| 工作流服务 | `projects/flow-service/` | 工作流编排参考实现：节点、门禁、交接物、Skill Runner、重试与阻断 | `projects/flow-service/AGENTS.md` |
| Web 端 | `projects/web/` | 通用工作流看板：任务、状态、节点与 handoff | `projects/web/AGENTS.md` |

工作单元的扫描结果和刷新事实记录在 [knowledge/workspaces.md](knowledge/workspaces.md)；根 `AGENTS.md` 不复制动态项目表。进入工作单元前先读该目录的 `AGENTS.md`。

## 目录职责

| 目录 | 用途 | AI 行为 |
|------|------|---------|
| [knowledge](knowledge/) | 工作区稳定事实与可复用知识：框架定位、工作单元事实、主要材料 | 需要时按需读取；AI 可持续维护，发现稳定事实即可增量写入，不设只读门禁 |
| [conventions](conventions/) | 工作流契约、流程等级、文档规范、职责边界与对话长期规则 | 开始任务前按需读取；对话过程中按 `rules` 判断是否沉淀 |
| [artifacts](artifacts/) | 任务上下文：计划、待办、决策、进度、检查证据与任务状态 | 按任务需要读写；实际交付物只保存引用 |
| [projects](projects/) | 交付物本体根目录，每个子目录为一个独立工作单元 | 只写交付物本体及强相关变更 |

## ACW 与 projects 职责边界

ACW 是上下文主体，`projects/` 只承载具体交付物，两者不是平级工作区。

- 计划、方案、TODO、排期、进度、评审记录、决策和任务状态属于 ACW：任务级写入 `artifacts/`，长期路线图与跨任务计划按 `artifacts/` 既有契约管理；工作区级、跨工作单元的稳定事实写入 `knowledge/`；跨工作单元规范写入 `conventions/`。
- `projects/{unit}` 只写交付物本体及强相关变更（角色、技能、规则文档、README 等随交付物演进的说明）；Git 仓库不改变归属。
- 不得在 `projects/` 子目录新建 TODO、plan、roadmap 一类宏观计划文件。

完整规则见 [scope](conventions/scope.md)。

## 约定

索引文件以路由和必要约束为主，不复制具体文档正文。

## AI 行为约束

- 禁止自行脑补未提及的需求、功能或业务逻辑。
- 所有知识必须来自实际材料、用户明确输入、当前任务的实际执行观察，或经 `an-refresh` 扫描确认 `acceptable: true` 且 `diagnostics` 无索引错误的已归档 Artifact（二手线索）。
- `knowledge/` 由 AI 持续维护；写入须标注来源、区分已确认与待确认；任务过程不写入 `knowledge/`，有 Artifact 时写入 `artifacts/`，L0/L1 无 Artifact 时只保留在当轮回复中；用户明确限定只读或范围时遵守该范围。
- 从工作区材料反推的信息要标注来源；无法确认的信息标记为“待确认”。
- 不主动读取或输出 `.env`、`secrets/`、credentials、密钥、token 等敏感文件；除非用户明确授权且任务必要。
- 当任务需要访问某个目录时，先检查该目录及其相关父级路径中的 AGENTS.md（如存在），再读取或修改其中的文件。不要为此主动遍历无关目录。

## 必读规范

开始任务前按需读取以下规范：

| 规范 | 用途 |
|------|------|
| [principles](conventions/principles.md) | AI Context Workspace 核心原则 |
| [scope](conventions/scope.md) | ACW 与 `projects/` 的职责边界 |
| [workflow](conventions/workflow.md) | 标准工作流、Artifact 与 Review 机器契约 |
| [workflow-authoring](conventions/workflow-authoring.md) | 如何构建一条新工作流 |
| [flow-policy](conventions/flow-policy.md) | 流程轻重判断（L0-L3） |
| [document](conventions/document.md) | 文档编写规范 |
| [rules](conventions/rules.md) | 对话过程中的长期记忆感知与沉淀 |
| [memories](conventions/memories/AGENTS.md) | 对话优化记录索引 |
| [structure](conventions/structure.md) | 实际目录结构和工作单元职责 |
| [style-guide](conventions/style-guide.md) | 命名、文件组织和格式约定 |

## 任务状态

活跃 Artifact 的唯一索引是 [artifacts/index.json](artifacts/index.json)。根 `AGENTS.md` 不复制动态任务状态，避免任务执行修改高优先级指令文件。

每个 Artifact 的流程等级、生命周期状态和父任务 ID 记录在自身的 `artifact.json`；Review 结论记录在 `review/review.json`。字段契约见 [workflow](conventions/workflow.md)。已归档任务位于 `artifacts/_archived/`。

## 运行期 Skills

| Skill | 用途 |
|-------|------|
| `$an-task` | 按风险选择 L0-L3 并推进到实际产出、结构化 Review 和归档 |
| `$an-task-split` | 将过大的任务拆分为可独立推进的子任务 |
| `$an-recipes` | 探测并记录工作区可用的命令和检查动作，写入 `.agents/recipes.json` |
| `$an-refresh` | 根据工作区现状校准 `knowledge/` 和结构、风格约定 |
| `$an-review` | 按完成标准检查任务并给出 PASS / REVIEW / BLOCKED 结论 |
| `$an-archive` | 在满足门禁后事务化归档已完成、已接受复核或已取消任务 |

### 触发规则

- 用户明确下达“开始吧”“开始做”“实现”“动手”“开工”“按方案执行”“可以做了”等进入执行态的指令时，无论此前讨论了多少轮，都必须先经 `$an-task` 分流，再按等级执行。
- 讨论、澄清、方案评审和答疑属于讨论态，不触发 `$an-task`。
- 每一轮新消息都重新分流；上下文连续不构成跳过分流的理由。
- 小改动只允许不创建 Artifact，不允许跳过分流；L0 限不超过 1 个文件，L1 限不超过 2 个文件且只在单层内修改。
- 预计变更涉及 3 个以上文件、跨前后端、涉及接口、数据、权限或安全边界，或需要新增文件、依赖和多轮迭代时，至少使用 L2 并创建 Artifact。

流程等级判断细则见 [flow-policy](conventions/flow-policy.md)，阶段和门禁见 [workflow](conventions/workflow.md)。
