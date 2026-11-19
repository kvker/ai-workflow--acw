# AI Loop Reviewer Agents

`agents/ai-loop/` 存放 AI Loop 节点使用的独立审查 Agent。

审查 Agent 只读证据、只写审查产物，不推进流程状态，不修改代码和业务数据。审查结论由主 Agent 或业务侧消费，返工和阻断仍由 Business Service 决定。

## 当前 Agent

| 目录 | Agent ID | 名称 | 运行形态 | 触发节点 | 阶段 |
| --- | --- | --- | --- | --- | --- |
| `prd-quality-reviewer/` | `ai-loop/prd-quality-reviewer` | PRD 质量审查官 | all | `prd/out` | P1 |
| `whitebox-reviewer/` | `ai-loop/whitebox-reviewer` | 白盒审查官 | all | `testing/do` | P1 |
| `source-impact-reviewer/` | `ai-loop/source-impact-reviewer` | 源码影响面审查官 | all | `testing/do` / `testing/out` | 预留 |
| `dev-scope-reviewer/` | `ai-loop/dev-scope-reviewer` | 开发范围审查官 | all | `development/out` | 预留 |
| `entry-coverage-reviewer/` | `ai-loop/entry-coverage-reviewer` | 入口覆盖审查官 | all | `testing/out` | 预留 |
| `test-gate-reviewer/` | `ai-loop/test-gate-reviewer` | 测试报告审查官 | all | `testing/out` | 预留 |

预留给未来抽象使用，不代表已实现。

## 运行形态

- 统一使用 `mode: all`：既可由主 Agent 作为 subagent 调用，也可由业务侧在独立会话中直接运行。
- 默认路径是主 Agent 调用 subagent；独立会话只用于影子评估、人工复核或故障排查。
- 审查 Agent 不作为默认 primary agent，也不参与日常开发会话。
- `AGENTS.md` 是角色说明，`agent.md` 是 OpenCode 运行时定义；两者同源维护，运行时以 `agent.md` 为准。

## 权限原则

- 审查 Agent 不继承主 Agent 权限，使用最小权限。
- 允许：`read`、`glob`、`grep`、`skill`，以及写入 `artifacts/`。
- 白盒审查官额外允许只读 Git 命令和 `check_static.py`（语言适配器可选）。
- 拒绝：修改 `repos/`、PRD、handoff、`workflow_state`；构建、测试、安装依赖；Git 写操作；再开 subagent；访问网络。
- 不使用 `ask`：自动化流程没有人工在线，`ask` 会挂起。
- 运行时被 `deny` 不会自动提权；审查官必须返回 `needs_human` 或 `error`，由业务侧阻断或通知人工。

## 通用约定

- 审查结论只表达 `passed`、`rejected`、`needs_human`、`error`；返工或阻断由 Business Service 决定。
- 结构化结论写入 `artifacts/reviews/<reviewer>.json`，必须包含 `reviewerId`、`reviewerVersion`、`taskId`、`nodeId`、`action`、`inputHash`、`verdict`、`evidence`。
- 审查 Agent 不读取主会话历史，不信调用方转述，只读取指定证据文件。
- 子会话过程当前不进入运行时持久化；artifact 是唯一业务证据。
- 审查 Agent 不复制 Skill 的执行细则；检查项以对应 Skill 为准。

## 运行时同步

| 物料库源 | 工作区目标 | 说明 |
| --- | --- | --- |
| `agents/ai-loop/<name>/agent.md` | `.codex/agents/ai-loop/<name>.md` | 默认 Codex 运行时目标 |
| `skills/shared/prd-quality-review/**` | `.agents/skills/prd-quality-review/**` | PRD 质量审查官依赖，已按原样复制进入同步清单 |
| `skills/shared/qa-whitebox-test-review/**` | `.agents/skills/qa-whitebox-test-review/**` | 白盒审查官依赖，已在自动同步清单 |
| `skills/ai-loop/<技能目录>/**` | `.agents/skills/<技能目录>/**` | 节点编排 Skill 与 `ai-loop-*` 原子能力，按目录枚举复制；`audit-writer` 只同步脚本 |
| `conventions/**` | `conventions/**` | Skill references 依赖的稳定规则，已在自动同步清单 |

同步要求：

- 同步必须发生在会话创建前。
- 使用 OpenCode 时可镜像到 `.opencode/agents/ai-loop/`；清理时必须保留 `ai-loop/**`，或先清理后复制。
- `AGENTS.md` 不进入运行时；运行时以 `agent.md` 为准。
- `reviewerVersion` 取物料库提交号或 `agent.md` 中的版本字段，并写入审查产物。
- 新增审查 Agent 时同步更新本文件、`agents/AGENTS.md`；如根 `AGENTS.md` 维护路由说明，再同步更新。

## 运行时接入清单

- [ ] 运行时把 `agent.md` 同步到 `.codex/agents/ai-loop/<name>.md`；OpenCode 可镜像到 `.opencode/agents/ai-loop/<name>.md`。
- [ ] 清理 Agent 目录时保留 `ai-loop/**`，或先清理后复制。
- [x] 若审查官使用 `prd-quality-review`，把该 Skill 加入自动同步清单。
- [ ] 节点 prompt 增加固定的“独立审查调用”段落，主 Agent 不总结证据。
- [ ] 运行时读取 `artifacts/reviews/<reviewer>.json`，校验 schema、`inputHash` 和 `reviewerVersion`。
- [ ] 支持 `off / shadow / primary` 三种模式，默认 `off`。
- [ ] artifact 缺失、无效或版本不匹配时失败关闭，不静默放行。
- [ ] 记录 `reviewerId`、`reviewerVersion`、`model`、`inputHash`、耗时，供影子对比和审计。

## 稳定性契约

未来扩展时保持稳定：

- `reviewerId`
- artifact 路径
- `verdict` 枚举
- `inputHash`
- `reviewerVersion`

可以替换：

- 显示名、颜色
- 模型、步数
- 底层 Skill
- 内部检查维度和问题模板
