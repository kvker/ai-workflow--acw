# 工作区概览

## 定位

本工作区是一个 AI Context Workspace（ACW），承载 **AI 工作流元框架** 的背景、约定、任务过程和归档记录。元框架支持两种形态：

- **人工辅助（manual）**：人主导，AI 提供分析、建议、检查和执行辅助。
- **AI 自动化（ai-loop）**：服务端按节点推进，带门禁、交接物、独立审查、重试与阻断。

ACW 负责目标、计划、约定和任务状态；`projects/` 下的五个工作单元只负责交付物本体。

## 当前阶段

本仓库已完成从真实业务实例到元框架的收敛：

| 分支 | 用途 |
|------|------|
| `main` | 通用框架（已合入清理结果） |
| `framework/meta` | 清理过程历史（本地，未推送） |

清理顺序：安全与根层 → 工作区模板 → 物料库 → AI Service → Flow Service → Web → 全仓验证。历史任务记录不属于框架交付物，当前不保留归档。

## 已知目标

| 工作单元 | 目标 | 依据 |
|---------|------|------|
| AI 物料库 | 维护可复用的角色 Agent、Skills、背景与规则，供人工和自动两条线注入 | `projects/material/README.md`、`projects/material/AGENTS.md` |
| 工作区模板 | 提供精简的运行时骨架，支持人工与自动两种状态表达 | `projects/workspace/README.md`、`projects/workspace/AGENTS.md` |
| AI Service | 提供中性 AI 运行时：工作区、Agent 会话、Chat/Intent 转发与插件宿主 | `projects/ai-service/README.md`、`projects/ai-service/AGENTS.md` |
| 工作流服务 | 提供工作流编排参考实现：节点、门禁、交接物、Skill Runner、重试与阻断 | `projects/flow-service/README.md`、`projects/flow-service/AGENTS.md` |
| Web 端 | 提供通用工作流看板：任务、状态、节点与 handoff | `projects/web/README.md`、`projects/web/AGENTS.md` |

## 主要材料

| 工作单元 | 当前规模 | 主要形态 |
|---------|----------|----------|
| `projects/material/` | 253 个文件、63 个 Skill | Markdown 治理文档与技能说明为主，辅以 Python 脚本、YAML 和 JSON |
| `projects/workspace/` | 13 个跟踪文件（含注入目录占位） | Markdown 骨架与目录说明 |
| `projects/ai-service/` | 86 个 `src` 文件、41 个测试 | TypeScript 源码与测试 |
| `projects/flow-service/` | 10 个 `src` 文件、3 个测试 | TypeScript 工作流引擎、示例工作流与 HTTP 接口 |
| `projects/web/` | 11 个 `src` 文件、1 个 E2E | React + Vite 通用工作流看板 |

规模不含 `node_modules/`、`dist/`、`data/`、`test-results/` 等本地目录；清理过程中数字会变化。

## 已确认事实

- 物料库四个一级目录为 `agents/`、`skills/`、`background/`、`conventions/`，按 `ai-loop/`、`manual/`、`shared/` 三组划分。
- 物料库只维护物料资产，不承载业务代码、项目过程态或外部系统对象；代码事实以真实业务仓库为准。
- 工作区模板的原始需求固定在 `background/raw/`，`artifacts/` 采用白名单保存阶段产物，其他生成物进 `tmp/`。
- 工作区模板的物料由外部物料工程注入，模板自身刻意保持精简。
- `ai-service` 只保留 AI 编排与本地执行能力，不持有业务状态、身份、权限、流程状态、通知或外部系统查询。
- `flow-service` 是通用工作流参考实现：节点引擎 + 一条“产品 → 研发 → 测试 → 人工归档”示例；业务适配由使用方自己的分支或物料库维护。
- `web` 是通用工作流看板：任务列表、任务详情、工作流定义与 handoff；只消费 `flow-service` 的通用 API。
- `ai-service`、`flow-service`、`web` 由根 pnpm workspace 统一管理；`flow-service` 通过 `SkillRunner` 接口与 AI Service 解耦。
- 自动工作流按节点推进，节点交接物为 `artifacts/{node_id}-handoff.json` 与 `.md`；人工节点不调用 Skill。
- 工作区根的 `snapshot.json` 是外部观察投影，不是业务权威状态。

## 待确认

| 事项 | 说明 |
|------|------|
| 已泄露 token 的轮换 | 仓库侧已删除含 token 的文件；Git 历史仍存在，需用户轮换 |
| `projects/material/.tmp/new-lib/` 的用途 | 未跟踪的人工辅助知识库草案，是否采纳为 `manual/` 结构需用户确认 |
| Web 通用化时点 | 等 `flow-service` 通用 API 稳定后再启动 |
| 包作用域是否改名 | `@ai-efficiency/*` 暂保留，框架稳定后再评估 |

## 来源

- `projects/material/README.md`、`projects/material/AGENTS.md` 及四个一级目录的 `AGENTS.md`
- `projects/workspace/README.md`、`projects/workspace/AGENTS.md` 及各级目录说明
- `projects/ai-service/README.md`、`projects/ai-service/AGENTS.md`、`package.json`
- `projects/flow-service/README.md`、`projects/flow-service/AGENTS.md`、`package.json`
- `projects/web/README.md`、`projects/web/AGENTS.md`、`package.json`
- `.agents/recipes.json` 与工作区扫描结果（2026-11-18）
