# 完结摘要

## 最终产出

- `projects/flow-service/src/domain/defaultWorkflow.ts`：节点 ID 统一为 `product`、`development`、`test`、`archive`。
- 运行时、mock、测试、Web E2E 与架构演示页同步新节点 ID。
- 产物路径与 Skill 名称保持原样：`artifacts/prd.md`、`artifacts/testing-report.md`、`pm-*`、`test-*`。

## 目标

解决真实项目落地时节点命名不一致的问题，统一 Flow Service 默认工作流的节点 ID，同时保持产物和 Skill 契约不变。

## Review 结论

PASS。AC-1 至 AC-5 全部通过，证据见 `review/review.json`。

## 剩余限制

- 物料库 ai-loop 内部的 `nodeId`、`pipeline.yaml` 与审计协议未改；它们与 `workflow_state` 路径耦合，需要单独确认后再动。
- 历史归档与历史设计提案保留旧节点 ID，作为当时记录。

## 完结时间

2026-11-23T06:09:02Z
