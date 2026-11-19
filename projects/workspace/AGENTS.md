# AGENTS.md

本目录是 AI 工作流运行时工作区模板。

它是一个精简的运行时工作区，不是物料管理仓库。创建工作区或切换流程时，会把当前流程所需的物料注入到这里。模板同时支持两种形态：

- **人工辅助（manual）**：人主导，AI 提供分析、建议、检查和执行辅助。
- **AI 自动化（ai-loop）**：服务端按节点推进，节点之间用 handoff 交接。

## 核心原则

### 文档即状态

- 人工模式：状态以 `artifacts/` 下的固定产物文档为准。
- 自动模式：状态以 `workflow_state` 和 `artifacts/{node}-handoff.json/.md` 为准。
- 不使用独立配置文件替代状态；`snapshot.json` 一类文件只做投影，不做权威。

### 原始需求唯一位置

原始需求、需求草稿和需求维护文件统一放在 `background/raw/`。`artifacts/` 只保存流程运行中产生和维护的阶段产物，不作为需求源目录。

### 工作流构建指南

本模板只保留运行时骨架。如何定义 Flow、Node、Skill、门禁、交接物和适配器，见框架仓库的 `conventions/workflow-authoring.md`；运行时也可以由物料工程注入同一份指南。

### 产物白名单

`artifacts/` 采用白名单：只放 `artifacts/AGENTS.md` 明确列出的固定产物文件和目录说明。草稿、中间文件、导出文件、截图、日志、临时报告和验证输出统一放入 `tmp/`。

## 目录结构

| 路径 | 用途 |
| --- | --- |
| `.agents/skills/` | 当前流程注入的 Skills（OpenCode / Codex 共用）。 |
| `.codex/agents/` | 当前流程注入的 Agent 定义。 |
| `artifacts/` | 当前工作区运行中产生和维护的固定阶段产物。 |
| `background/` | 当前流程需要的背景材料、业务上下文和参考资料。 |
| `background/raw/` | 原始需求、需求草稿和需求维护文件的固定位置。 |
| `conventions/` | 当前流程需要遵守的规范、约定和约束。 |
| `repos/` | 当前需求涉及的业务代码仓库挂载区。 |
| `tmp/` | 非固定生成物和临时文件目录。 |

## 示例流程

模板默认给一条“产品 → 研发 → 测试 → 归档”的示例流程：

1. 产品：形成 PRD 或需求说明。
2. 研发：实现并产出开发交接物。
3. 测试：验证并产出测试报告与交接物。
4. 归档：人工确认后完成。

这是示例，不是固定骨架。替换流程时：

1. 修改工作流定义中的节点和动作。
2. 更新 `artifacts/AGENTS.md` 的白名单。
3. 确认注入的 Skills/Agent 与新节点匹配。
4. 保留 `background/raw/`、`tmp/`、`repos/` 的边界不变。

## 人工模式

- 产物以 `artifacts/` 下的固定文档为主，例如 `prd.md`、`design.md`、`verification.md`。
- 不要求 handoff JSON；需要机器交接时，按自动模式的 handoff 契约补充。
- AI 先读 `background/raw/` 的需求，再读 `artifacts/` 的当前产物，判断阶段和下一步。

## 自动模式

- 节点交接物固定为 `artifacts/{node}-handoff.json` 和 `artifacts/{node}-handoff.md`。
- 审查 Agent 的结构化结论放 `artifacts/reviews/`。
- 节点状态、轮次、失败/返工计数和阻断原因由运行时维护，不以聊天记录为准。
- 出口门禁失败时，按工作流定义返工或阻断；不要静默跳过。

## 物料注入

以下路径由外部物料工程注入或生成，模板只保留骨架：

- `background/`：按当前流程注入背景；`background/raw/` 始终保留。
- `conventions/`：按当前流程注入规则；`conventions/AGENTS.md` 和 `conventions/shared/` 是模板骨架。
- `.agents/skills/`：注入当前流程需要的 Skills。
- `.codex/agents/`：注入当前流程需要的 Agent 定义。

注入完成后，AI 才能按节点执行；物料未同步时，不要凭记忆补规则。

## 协作规则

- 保持模板足够薄，不在这里沉淀复杂物料体系。
- 不保存所有流程的物料，只保存当前流程加载后的结果。
- 不提交 `repos/` 下的业务仓库内容。
- `background/`、`conventions/`、`.agents/skills/`、`.codex/agents/` 中的注入内容由物料工程维护；模板只维护骨架和索引。
- AI 应先查阅 `background/raw/` 中的需求，再结合 `artifacts/` 中的产物理解当前流程、历史决策、自检结果和后续待办。
- 进入具体目录时，遵守该目录下 `AGENTS.md` 的局部索引和规则。
- 文档只保留客观信息，不记录沟通过程、对话来源或个人化纠偏表述。
- 新增约束影响目录索引或阅读顺序时，同步更新对应 `AGENTS.md`；改变流程事实、阶段结论或后续待办时，同步整理进对应固定产物。
- 当任务需要访问某个目录时，先检查该目录及其父级路径中的 `AGENTS.md`，不要主动遍历无关目录。

## 开发规范

- 工程默认不由 AI 启动；除非用户明确要求启动、运行或预览。
- 遵循目标仓库自己的构建、运行和测试约束；不擅自修改构建文件或绕过仓库门禁。
- 外部接口、命令、协议字段和既有代码命名保留原文；其余说明默认使用中文。
- Python 脚本优先使用 `python3`，不可用时再使用 `python`；不要只尝试一种就判断未安装。
- 前端工程运行后，告知用户可访问路径；如运行在服务器上，同时给出域名和 IP 形式，不只给 `localhost`。

## 读取顺序

1. 本文件。
2. `background/raw/` 中的当前需求。
3. `artifacts/AGENTS.md` 与当前阶段产物。
4. `conventions/AGENTS.md` 与当前流程规则。
5. 具体目录的 `AGENTS.md`。
