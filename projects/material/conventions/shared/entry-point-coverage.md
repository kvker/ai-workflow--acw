# 行为入口覆盖

## 定位

本文定义“同一个行为必须在多个入口或触发点发生”时的通用检查契约。适用于日志、审计、埋点、通知、状态同步、权限、校验、幂等、防重、统计、缓存、索引等跨入口行为，也适用于需求中出现“统一服务”“多个入口”“所有来源”“各入口”等描述的场景。

本契约是条件性的：不适用时必须显式声明 `not_applicable` 和原因，不能默认省略。它不绑定具体业务或任务。

## 1. 核心概念

| 概念 | 含义 |
| --- | --- |
| `behavior` | 必须在多个入口发生的行为，例如记录日志、发送通知、写状态、做权限校验 |
| `final_consumer` | 行为的最终消费点，例如公共生成方法、状态落库方法、消息发送方法、公共拦截器 |
| `entry_point` | 能触发 `final_consumer` 的入口，包括 HTTP、RPC、Job、MQ、Excel/文件导入、Agent 任务、内部调用、定时任务 |
| `covered` | 该入口已接入目标行为，并有代码证据 |
| `exclusion_reason` | 该入口不会触发目标行为，或已确认不在本期范围的原因 |

## 2. 适用判断

命中以下任一情况时，必须执行入口覆盖检查：

- 需求描述出现“多个入口”“统一服务”“所有入口”“各来源”“各端”等表述。
- 需求要求记录日志、审计、埋点、通知、状态同步、权限、校验、防重、统计、缓存或索引。
- 同一个行为可能被新增、编辑、导入、RPC、Job、MQ、Agent 等多个路径触发。
- 需求的核心验收标准是“某行为必须发生”，而不是单个页面的展示。

不命中时，在 PRD 和测试报告中写：

```text
不适用：本次需求只有单一入口，且不涉及跨入口行为。
```

只写“无”不算完成适用判断。

## 3. 执行步骤

1. **先定位最终消费点**
   - 从需求的最终结果反推，例如“生成文件”“落库状态”“发送消息”“写审计记录”。
   - 找到真正执行该结果的公共方法或组件，不要停在 Controller 或调用方。
2. **反向搜索所有入口**
   - 在工作区内搜索最终消费点的所有调用方，覆盖 HTTP、RPC、Job、MQ、导入、Agent、内部调用和定时任务。
   - PRD 列出的入口只是起点，代码是入口事实来源。
3. **逐入口判定**
   - 该入口是否可能触发最终消费点？
   - 如果会，是否已接入目标行为？
   - 如果不会，写明排除原因。
4. **优先收口**
   - 能放在最终消费点公共层的，不要在每个入口重复接线。
   - 如果必须在入口层接线，必须证明所有入口都已覆盖。
5. **缺少上下文不得静默跳过**
   - 入口没有设置必要上下文（如渠道、来源、操作人、请求 id）时，至少告警；能阻断的应阻断，不能静默 return。

## 4. handoff 契约

执行节点在正式 handoff 的 `outputs.entry_point_coverage` 中输出：

```json
{
  "status": "passed",
  "behavior": "记录制作日志",
  "final_consumer": "XxxService#createXxx",
  "entries": [
    {
      "id": "pc-import",
      "entry": "XxxImportController#import",
      "kind": "import",
      "source": "PC",
      "channel": "3",
      "triggers_behavior": true,
      "covered": true,
      "evidence": "XxxImportService#save 调用 XxxLogService#record",
      "exclusion_reason": null
    }
  ]
}
```

字段要求：

- `entry_point_coverage` 必须是 JSON 对象，不能写成字符串（例如 `"passed"`）。
- `status`：只能是 `passed`、`missing`、`not_applicable`，不能写 `applicable` 等其他值。
  - `passed`：所有会触发目标行为的入口都已覆盖，可作为开发、测试出口的最终结论。
  - `missing`：尚未完成入口覆盖；只允许 PRD 阶段在尚无代码证据时使用，开发、测试出口不能使用。
  - `not_applicable`：本次需求不涉及跨入口行为，必须填写 `reason`。
- `behavior`：本次要覆盖的行为，不能为空。
- `final_consumer`：最终消费点；`not_applicable` 时可为空。
- `entries`：必须是数组，不能是字符串数组；`passed` 时至少一条；每项必须是对象，并包含 `id`、`entry`、`kind`、`triggers_behavior`、`covered`。
- `kind`：每项只能从以下枚举中选一个值：`http`、`rpc`、`job`、`mq`、`import`、`agent`、`internal`、`scheduled`、`other`。不能写成 `http/rpc`、`job/mq/import` 这类组合值；一个入口属于多种类型时，拆成多条入口。
- `triggers_behavior=false` 时必须填写 `exclusion_reason`。
- `triggers_behavior=true` 时 `covered` 必须为 `true`，否则 `status` 不能是 `passed`。
- `not_applicable` 时必须填写 `reason`。

## 5. 节点要求

### 产品节点

PRD 必须包含“触发入口覆盖”小节：

- 适用时列出已知入口、来源/端、渠道、是否触发目标行为、是否记录。
- 不适用时写 `not_applicable` 和原因。
- 验收标准不能只写渠道名称，必须写“所有会触发目标行为的入口都必须覆盖”。
- PRD 阶段尚无代码证据，handoff 可输出 `status=missing` 和 `reason`，表示入口覆盖待开发阶段闭环；不要写成 `applicable`，也不要伪造 `passed`。

### 开发节点

- `dev-do` 必须反向搜索最终消费点的所有调用方，并输出 `entry_point_coverage`。
- 缺少入口覆盖、入口未接线或存在未解释的排除项时，不得声称实现完成。
- `dev-out` 必须复核；`status=missing`、存在 `covered=false` 且无排除理由、或适用但未提供覆盖时，返回 `rejected`，错误码 `ENTRY_POINT_COVERAGE_MISSING`。

### 测试节点

- `test-in` 只做开发就绪检查，不输出 `entry_point_coverage`；入口覆盖由 `test-do`、`test-out` 按实际结论输出。
- `test-do` 必须增加“触发入口覆盖”核对小节，逐入口核对代码证据。
- 适用但报告缺少入口覆盖、存在未覆盖入口，或入口清单与代码调用方不一致时，属于代码层关键问题。
- `test-out` 在代码层门禁中校验：适用时 `entry_point_coverage` 必须为 `passed`；`not_applicable` 必须有原因；否则 `rejected`。

## 6. 审计与可观测

- 入口覆盖结论写入任务 handoff；报告保留入口表、代码证据和排除理由。
- 入口缺少必要上下文时，必须记录告警或阻断事件，不能静默跳过。
- 新增入口必须同步更新入口覆盖清单；未更新视为代码层缺口。
