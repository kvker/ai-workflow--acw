# 人工辅助线角色 Agent

`agents/manual/` 存放人工辅助线使用的角色 Agent，按 `fe/`、`be/`、`qa/` 分组；角色清单见 `agents/AGENTS.md` 注册表。

- 人工辅助线按需进入对应角色，不维护流程节点、顺序或准入判断。
- 场景入口（`assist-*`）见 `skills/manual/AGENTS.md`，由角色按场景路由到能力技能。
- 需要业务背景或规范时，路由到 `background/`、`conventions/manual/` 或 `skills/manual/`。
- 不引用 `agents/ai-loop/` 的审查 Agent；两条线的运行时和交接物相互独立。
