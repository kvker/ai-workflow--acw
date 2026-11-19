# Skills Directory Guide

`skills/` 存放可复用技能，按适用线分为 `ai-loop/`、`manual/`、`shared/` 三组。

## 分流规则

- 只服务一条线的技能放入对应线目录，两条线都依赖的才放入 `shared/`。
- 各组技能清单、前缀分组、场景入口和线内约定，以分组入口文件为准：`skills/ai-loop/AGENTS.md`、`skills/manual/AGENTS.md`、`skills/shared/AGENTS.md`。
- 每个技能目录以 `SKILL.md` 为主入口；大段细则、模板和示例放技能目录内的 `references/`、`templates/` 或 `scripts/`，主 `SKILL.md` 保持可快速读取。
- 技能只描述可执行流程和引用关系；背景知识放 `background/`，稳定规范放 `conventions/`，角色路由放 `agents/`。

## AI 使用方式

- `skills/` 中的技能会在进入具体工作区时自动注入到对应 AI 工具的 skills 识别区。
- 本目录不需要显式描述具体技能加载路径或使用顺序。
- 技能内容以各自 `SKILL.md` 为准；本文件只维护目录职责和分流规则。
