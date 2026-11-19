# 前端开发知识

## 项目速查

项目清单、端别和推荐路径由工作区提供的项目映射决定。选项目时读项目映射和 `repos/` 实际目录，本文不复制清单。

## 本地开发

- 环境准备、启动和实现按 `dev-*` 前缀加载对应能力，清单见 `skills/manual/AGENTS.md`。
- 具体安装、启动、构建和联调命令以子项目 `docs/ai-index/AI_ENTRY.md` 和本地 skill 为准。
- 主仓不实现业务代码；代码事实回到工作区 `repos/<项目>`。

## 开发检查

- UI、字段、布局、多端差异读 `conventions/shared/fe-ui-change-guardrails.md`。
- 交付前检查 PRD 覆盖、代码质量、校验命令和证据。
- 能力按 `dev-*` 前缀加载；跨场景检查用 `check`。清单见 `skills/manual/AGENTS.md`。

## 常见坑

- 多端字段和布局要逐端写清，不能用“同 PC”“同上”代替。
- 历史页面保持原接入方式，不随意改公共组件和路由。
