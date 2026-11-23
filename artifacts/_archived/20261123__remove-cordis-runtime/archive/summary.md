# 完结摘要

## 最终产出

- `projects/flow-service/docs/action-module-plugins.md`：去 Cordis 的设计决策与替代结构。
- `projects/flow-service/src/runtime/runtimeHost.ts`：普通装配入口，替代 Cordis 宿主。
- `projects/flow-service/src/runtime/README.md`：运行时说明同步为 `SkillRegistry` + handler。
- `background/architecture/architecture.html`：架构演示页移除 Cordis 层。

## 目标

移除 `flow-service` 运行时的 Cordis 依赖，保留 `RuntimeSkillRunner` 接口与现有行为，并同步文档和演示页。

## Review 结论

PASS。AC-1 至 AC-5 全部通过，证据见 `review/review.json`。

## 剩余限制

- 原动作模块 stage 化方案未实施，仅作为未来插件化参考。
- HTTP 服务仍使用占位 `SkillRunner`，未接入运行时。
- `projects/web` 看板不涉及本次变更，未改代码。

## 完结时间

2026-11-23T03:03:01Z
