---
name: ai-loop-check-entry-point
description: 跨入口行为覆盖检查。按 PRD 起清单、代码反向搜索、测试报告核对三种场景确认所有会触发目标行为的入口都已覆盖。
---

# 行为入口覆盖检查

## 使用时机

需求命中跨入口行为时使用。`args.mode` 决定检查场景：

| mode | 使用节点 | 侧重 |
| --- | --- | --- |
| `prd` | pm-do | 建立入口清单，代码证据标记为待闭环 |
| `development` | dev-do | 代码反向搜索，逐入口确认已接入 |
| `out` | dev-out / test-out | 复核交接物与报告中的覆盖结论 |
| `report` | test-do | 复核白盒报告中的入口覆盖表 |

## 命中判定

需求出现日志、审计、埋点、通知、状态同步、权限、校验、防重、统计、缓存、索引等跨入口行为，或出现“多个入口 / 统一服务 / 所有入口 / 各来源”等描述时命中。

不命中时必须输出 `not_applicable` 并写 `reason`，不能只写“无”。

## 入口枚举

- 先定位最终消费点：真正生成文件、落库状态、发送消息或写审计记录的方法，不要停在 Controller。
- 再从最终消费点反向搜索所有调用方，覆盖 `http`、`rpc`、`job`、`mq`、`import`、`agent`、`internal`、`scheduled`、`other`。
- PRD 列出的入口只是起点，代码调用方才是入口事实来源。
- 每个入口只能填一个 `kind`；一个入口属于多种类型时拆成多条。

## 各模式规则

`prd`：

- 必须输出入口清单，每个入口说明是否触发目标行为。
- 代码证据缺失时 `status` 固定为 `missing`，并在 `reason` 说明待开发阶段闭环。

`development`：

- 优先把行为收口到最终消费点公共层；按入口接线时必须证明所有入口都接线。
- 缺少必要上下文（渠道、来源、操作人、请求 id 等）时至少告警，能阻断的应阻断，不能静默 return。
- 适用但存在未覆盖入口时判 `rejected`。

`out` / `report`：

- 读取交接物或报告并独立复核，不能只相信对方给出的清单。
- `status=passed` 时，所有 `triggers_behavior=true` 的入口必须 `covered=true`；`triggers_behavior=false` 必须有排除理由。
- PRD 或任务描述明确要求的入口（含某端单个/批量场景）必须在覆盖表中有对应 `covered=true` 条目。
- 仅以“现有代码无入口”排除不算闭环，必须有产品/业务书面范围豁免。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/entry-point.json`，`outputs.entry_point_coverage` 必须是完整对象：

```json
{
  "entry_point_coverage": {
    "status": "passed",
    "behavior": "记录制作日志",
    "final_consumer": "XxxService#create",
    "entries": [
      {
        "id": "pc-import",
        "entry": "XxxImportController#import",
        "kind": "import",
        "source": "PC",
        "triggers_behavior": true,
        "covered": true,
        "evidence": "XxxImportService#save 调用 XxxLogService#record"
      }
    ]
  }
}
```

- `status` 只能是 `passed`、`missing`、`not_applicable`；开发与测试出口不能使用 `missing`。
- `entries` 必须是对象数组，字段使用 snake_case。
- 不适用时包含 `reason`。
- 步骤结果的 `status` 表示“检查是否完成”，与 `entry_point_coverage.status` 是两件事：只有 `mode=prd` 且没有代码证据时允许覆盖结论为 `missing`，此时步骤 `status` 仍写 `passed`；其他模式出现 `missing` 时步骤 `status` 写 `rejected`。

## 错误码

- `ENTRY_POINT_COVERAGE_MISSING`：适用但清单缺失、存在未覆盖入口或适用性未说明。

## 边界

- 只做覆盖判定，不修改代码、不补入口。
- 不把 PRD 没列出的入口默认成不需要覆盖。
