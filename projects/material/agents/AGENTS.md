# Agents 注册表

`agents/` 存放角色级 Agent，按适用线分为 `ai-loop/`、`manual/`、`shared/` 三组。本文件只维护注册表和写入规则；角色身份、触发条件、输入输出和协作协议写入各角色目录的 `AGENTS.md`。

## 注册表

| Agent | 角色名 | 目录 | 范围 |
| --- | --- | --- | --- |
| `Shared Agent` | 共享 Agent | `agents/shared/AGENTS.md` | 跨角色通用判断、物料库规则分流和非单一角色专属任务 |
| `FE Agent` | 前端 Agent | `agents/manual/fe/AGENTS.md` | 前端场景辅助、项目路由、开发、自检和交付建议 |
| `BE Agent` | 后端 Agent | `agents/manual/be/AGENTS.md` | 后端场景辅助、需求分析、技术方案、任务拆分和交付建议 |
| `QA Agent` | 测试用例智能体 | `agents/manual/qa/AGENTS.md` | 测试场景辅助、测试设计、用例生成和报告 |
| `ai-loop/prd-quality-reviewer` | PRD 质量审查官 | `agents/ai-loop/prd-quality-reviewer/AGENTS.md` | PRD 质量审查，触发节点 `prd/out` |
| `ai-loop/whitebox-reviewer` | 白盒审查官 | `agents/ai-loop/whitebox-reviewer/AGENTS.md` | 白盒测试报告审查，触发节点 `testing/do` |

预留未实现：`ai-loop/source-impact-reviewer`、`ai-loop/dev-scope-reviewer`、`ai-loop/entry-coverage-reviewer`、`ai-loop/test-gate-reviewer`，详见 `agents/ai-loop/AGENTS.md`。

## 写入规则

- 新增 Agent 必须提供 `AGENTS.md` 并登记到本文件注册表：分组级 Agent 写在分组 `AGENTS.md`，角色级 Agent 建独立子目录。
- AI Loop 审查 Agent 同时提供 `AGENTS.md` 和 `agent.md`；`agent.md` 是 OpenCode 运行时定义，`mode` 固定为 `all`。
- 审查 Agent 使用最小权限，不跟主 Agent 相同；运行时被 `deny` 不会自动提权。
- Agent 文件只写角色行为、输入输出、阅读顺序和边界，不复制 `skills/` 中的执行细则。
- 若任务需要业务背景或规范，Agent 应路由到 `background/`、`conventions/` 或 `skills/`，不要在本目录重复沉淀。

## AI 使用方式

1. 用户明确点名角色名、代号或典型链路时，优先进入对应 Agent；否则按注册表判断是否命中具体角色。
2. 命中后进入对应 `AGENTS.md`，按该角色的触发条件和路由继续。
3. 角色内部还有二级分流时，例如 QA，按该角色目录中的说明继续。
4. AI Loop 节点需要独立审查时，进入 `agents/ai-loop/AGENTS.md`，再按节点选择审查 Agent。
