# 工作区模板

这是 AI 工作流运行时工作区的模板，支持人工辅助和 AI 自动化两种形态。

## 从模板创建工作区

工作区从该模板创建后，会继续填充：

- 挂载到 `repos/` 下的业务代码仓库。
- 当前流程需要的背景、原始需求、规范、工作流和 Skills。
- 当前需求各流程产生的文档化产物。

本模板刻意保持精简。跨流程的物料组织属于物料提供工程，不属于这个运行时工作区。

## 两种模式

| 模式 | 状态来源 | 典型产物 |
|------|----------|----------|
| 人工辅助 | `artifacts/` 固定产物 | `prd.md`、`design.md`、`verification.md` |
| AI 自动化 | `workflow_state` + handoff | `artifacts/{node}-handoff.json/.md`、`artifacts/reviews/` |

## 目录

| 路径 | 用途 |
|------|------|
| `.agents/skills/`、`.codex/agents/` | 运行时注入的 Skills 和 Agent 定义 |
| `artifacts/` | 白名单约束下的阶段固定产物 |
| `background/` | 背景材料、业务上下文与原始需求 |
| `background/raw/` | 原始需求、需求草稿和维护文件的唯一位置 |
| `conventions/` | 当前流程需要遵守的规范 |
| `repos/` | 运行时挂载的业务代码仓库，不提交内容 |
| `tmp/` | 草稿、日志等非固定生成物 |

## 示例流程

模板默认给“产品 → 研发 → 测试 → 归档”作为示例。替换流程时，修改工作流定义、`artifacts/AGENTS.md` 白名单和注入的 Skills/Agent；`background/raw/`、`tmp/`、`repos/` 的边界保持不变。

工作区不通过独立配置文件表达状态。需求文件统一放在 `background/raw/`，需求的创建和维护也在 `background/raw/` 中进行；`artifacts/` 只保存流程运行中产生和维护的阶段产物。
