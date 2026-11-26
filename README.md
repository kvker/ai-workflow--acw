# AI Workflow Meta-Framework

本仓库是一个 **AI 工作流元框架**：用一套稳定的上下文结构和运行时，同时支撑“人工辅助”和“AI 自动化”两种工作流。它由一个 AI Context Workspace（ACW）和五个工作单元组成。

## 两种工作流

| 形态 | 谁主导 | 状态表达 | 典型能力 |
|------|--------|----------|----------|
| 人工辅助（manual） | 人 | `artifacts/` 下的固定产物 | 需求澄清、方案建议、代码定位、测试设计、发布检查 |
| AI 自动化（ai-loop） | 服务端按节点推进 | `workflow_state` + 节点 handoff | 节点门禁、交接物、独立审查、重试、返工、阻断 |

两种形态共用同一套物料、工作区模板和 AI 运行时，可以在同一条工作流里混用。

## 工作单元

| 工作单元 | 路径 | 说明 |
|---------|------|------|
| AI 物料库 | `projects/material/` | 角色 Agent、Skills、背景知识与稳定规则；按自动线、人工线、共用线组织 |
| 工作区模板 | `projects/workspace/` | 运行时工作区骨架，支持人工与自动化两种状态表达 |
| AI Service | `projects/ai-service/` | 中性 AI 运行时：工作区、Agent 会话、Chat 与 Intent 转发、Business Plugin 宿主 |
| 工作流服务 | `projects/flow-service/` | 工作流编排参考实现：节点、门禁、交接物、Skill Runner、重试与阻断 |
| Web 端 | `projects/web/` | 通用工作流看板：任务、状态、节点与 handoff |

五个工作单元彼此独立，各自有根 `AGENTS.md` 描述目录职责和 AI 行为。

## 当前状态

本仓库正在从真实业务实例收敛为元框架：

| 分支 | 用途 |
|------|------|
| `main` | 通用框架（已合入清理结果） |
| `framework/meta` | 清理过程历史（本地，未推送；不含在远端） |

通用框架不包含公司名、内部系统、真实数据和业务规则。历史任务记录不属于框架交付物，当前不保留归档。

## 目录结构

```text
ai-workflow--acw/
├── AGENTS.md              # AI 协作入口：工作单元、职责边界、Skill 路由
├── README.md              # 人类入口：定位、架构、快速开始
├── knowledge/             # 稳定知识：框架定位、工作单元事实
├── conventions/           # 工作流契约、流程等级、文档规范、职责边界
├── artifacts/             # 任务上下文、检查证据和归档记录
│   ├── index.json         # 活跃任务唯一索引
│   └── _archived/         # 已归档任务
├── projects/              # 交付物本体
│   ├── material/
│   ├── workspace/
│   ├── ai-service/
│   ├── flow-service/
│   └── web/
└── .agents/               # 运行期 Skills 与动作清单
```

## 快速开始

```bash
# 安装服务层依赖（根 workspace）
pnpm install

# 类型检查、构建、测试（按子包脚本执行）
pnpm -r run check
pnpm -r run build
pnpm -r run test
```

各工作单元的独立命令见其 `README.md` / `AGENTS.md`；根 `package.json` 只做统一入口。

## 如何构建一条工作流

一条工作流最少需要五部分：

1. **Flow 与 Node**：定义阶段、顺序，以及每个节点的 `in` / `do` / `out` 动作。
2. **Skill**：为每个动作提供可执行的 `SKILL.md`，放在物料库的对应线内。
3. **门禁与交接物**：定义什么算通过、失败如何返工或阻断，以及节点之间用什么 handoff 交接。
4. **状态与产物**：自动模式使用 `workflow_state`；人工模式使用 `artifacts/` 固定产物。
5. **运行时与适配器**：工作区、Agent 会话、任务来源、身份、通知、仓库/部署、持久化。

完整步骤、示例和检查清单见 [workflow-authoring](conventions/workflow-authoring.md)。

## ACW 任务流程

```text
raw → requirements → design → spec → execution → review → archive
```

阶段含义、生命周期状态、Review 结论和归档门禁只在 [workflow](conventions/workflow.md) 中定义；L0-L3 的展开程度见 [flow-policy](conventions/flow-policy.md)。

## 运行期 Skills

| Skill | 用途 |
|-------|------|
| `$an-task` | 按风险选择 L0-L3 并推进到产出、Review 和归档 |
| `$an-task-split` | 拆分过大任务为可独立推进的子任务 |
| `$an-recipes` | 探测并记录可用命令和检查动作 |
| `$an-refresh` | 根据工作区现状校准知识、结构与风格说明 |
| `$an-review` | 按完成标准检查任务并给出结论 |
| `$an-archive` | 在满足门禁后归档已完成或已取消任务 |

## 核心原则

1. AI 是目标协作者：上下文结构优先服务 AI 理解和执行。
2. 事实驱动：知识只来自实际材料、用户明确输入、当前任务的实际执行观察，或经 `an-refresh` 扫描确认 `acceptable: true` 且 `diagnostics` 无索引错误的已归档 Artifact（二手线索）。
3. 规范驱动执行：L2/L3 先明确可执行规范；L0/L1 至少明确目标和检查方式。
4. 简单优先：只保留当前任务需要的阶段和记录。
5. 核心与业务分离：框架分支只保留通用机制，业务实现留在业务分支或使用方自己的物料库。
6. 事实与规范分层：`knowledge/` 存可刷新的工作区事实，`conventions/` 存需显式变更的协作规范。
