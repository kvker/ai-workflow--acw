# 场景 YAML 编写规则

## ID 唯一性

- 顶级 `scene_id` 必须在 `{pytest_auto_api_repo}/data/scene/**/*.yaml` 和 `{pytest_auto_api_repo}/data/sceneBase/**/*.yaml` 全局唯一。
- 一个场景 YAML 文件只能包含一个业务 `scene_id` 顶级节点；除 `scene_common` / `case_common` 外，不得在同一文件内并列多个场景。
- 步骤引用的 `scene_id` 必须能在上述目录中唯一命中；不存在或重复时，不得写入最终 YAML。
- 步骤引用的 `case_id` 必须能在 `{pytest_auto_api_repo}/data/api/**/*.yaml` 唯一命中；不存在时先用 `test-api-script-generation` 补单接口，重复时先修复单接口 ID。
- 不要只按文件名或目录判断唯一性；最终以顶级 YAML key 的全仓索引为准。

## 数据传递

- 涉及设备池、合同、审批、任务、库存、文件、归档、借阅等测试数据准备时，先读取 `references/test-data-conventions.md`。
- 使用 `set_cache_vars` 预设缓存变量，使用 `export_vars` 导出接口响应变量。
- 后续步骤使用 `$cache{变量名}` 引用。
- 同一步内 `set_cache_vars` 先于请求参数替换执行，可用于把用户指定值、设备 ID、设备编号等固定输入写入缓存，后续请求、断言和清理统一从 `$cache{变量名}` 取值。
- 设备 ID 必须通过 `set_cache_vars` 调用框架约定函数获取，例如 `equipment_id: ${{get_equipment_id()}}`；不得硬编码录制设备 ID 或从列表第一条抢占设备。
- 第二步查询应优先使用第一步返回的 ID、编号或流程号做精准查询。
- 录制参数中的固定业务 ID 如果来自测试环境存量数据，优先改为上一步导出的变量或前置 SQL 查询结果。
- 场景步骤或公共 `scene_id` 入参需要显式传 token 时，按 `test-api-script-generation/references/generation-rules.md` 的“登录角色与 token cache key 映射”选择；无法判断时使用 `$cache{login_token_admin}` 并标注 TODO。

示例：

```yaml
steps:
  - step_name: "1. 新增线索"
    case_id: "sale_platform_clue_app_add_01"
    set_cache_vars:
      clue_source: "offline"
    export_vars:
      clue_id: $.data

  - step_name: "2. 查询线索详情"
    case_id: "sale_platform_clue_app_detail_01"
    data:
      id: $cache{clue_id}
      source: $cache{clue_source}
```

## SQL 规则

- SQL 不能作为单独步骤，必须与 `case_id` 或 `scene_id` 一起使用。
- `setup_sql`：步骤执行前准备数据或修改配置。
- `teardown_sql`：步骤执行后清理数据或恢复配置。
- `export_sql_vars`：导出 `setup_sql` 查询结果，格式 `$[索引].字段名`。
- `export_teardown_sql_vars`：导出 `teardown_sql` 查询结果。
- SQL 中可使用 `$cache{变量名}` 引用缓存变量。
- SQL 查询结果必须参与请求、断言或清理；查了但不用属于弱验证。
- UPDATE / DELETE 必须有明确 WHERE 条件，且条件应限制到测试数据。
- 查询有效业务数据时，如果目标表存在软删除字段，应考虑 `del_flag = 0`；无法确认表结构时写“需结合表结构确认”。
- 避免 `ORDER BY id DESC LIMIT 1` 作为唯一取数依据，除非同时绑定本次业务唯一条件。

## 断言规则

- 场景级断言只能使用 `assert:`，禁止 `scene_assert:`。
- `$steps[n].response` 索引从 0 开始，但只统计当前场景直接执行的 `case_id` 步骤响应，不统计前置或子流程 `scene_id` 内部步骤。
- 如果当前场景先引用公共 `scene_id`，再执行第一个 `case_id`，则这个第一个 `case_id` 的响应仍是 `$steps[0].response`。
- 父场景不能通过 `$steps[n]` 直接读取子 `scene_id` 内部响应；需要子场景通过 `export_vars` 导出变量，父场景再用 `$cache{变量名}`。
- `type` 必填，场景级断言以生成代码真实支持为准。常见值：`==`、`!=`、`>`、`>=`、`<`、`<=`、`len_eq`、`len_gt`、`len_ge`、`len_lt`、`len_le`、`contains`、`contained_by`、`startswith`、`endswith`、`is_null`。
- 数字大小比较在场景级 `assert` 中必须使用 `>`、`>=`、`<`、`<=`，不要使用 `gt`、`ge`、`lt`、`le`；这些别名不会被场景生成代码识别，可能退化成等值断言。
- `code` 断言统一使用字符串 `"0"`；业务字段断言按真实字段类型填写。
- 断言必须来自用例预期；录制响应只用于选择可验证字段和样例值。
- 纯前端展示检查不要强行转成接口断言。

## 断言分层

生成场景断言时按 L1 / L2 / L3 分层取舍。断言不是越多越好，必须优先保证业务终态和数据关联，减少展示和顺序细节导致的维护成本。

| 层级 | 名称 | 默认策略 | 适用内容 | 失败含义 |
| --- | --- | --- | --- | --- |
| L1 | 核心状态断言 | 必须保留 | 主业务状态、审批状态、流程状态、关键副作用、异常错误码 / 错误文案、状态不变 | 业务链路可能失败 |
| L2 | 关键关联断言 | 默认保留 | 本场景创建的 ID / 编号、父子关系、来源单号、流程号、workflowInstanceId、关键输入回显 | 数据可能串单、错绑或漏生成 |
| L3 | 展示 / 顺序 / 辅助断言 | 谨慎使用 | 展示名称、文件名拼接、审批节点名称、处理人、列表顺序、时间字段、非关键快照字段 | 可能只是展示或实现细节变化 |

L1 规则：

- 每个场景必须至少有 1 个 L1 终态断言。
- 用例预期中出现状态变化、终态、关键副作用、错误码、错误文案、状态不变时，必须生成 L1。
- 状态字段优先断稳定枚举值，例如 `status`、`approvalStatus`、`processInstance.status`。
- 不得为了跑通脚本删除或放宽 L1。确实无法确认状态值时标注 TODO，并保留可运行的弱验证。

L2 规则：

- 新增、提交、发起、流转、生成类动作后，后续查询必须至少有 1 个 L2 断言证明命中的是本场景数据。
- 列表查询必须用唯一编号、ID、来源单号或流程号过滤；无法唯一过滤时，不要只断 `records[0]`。
- 详情查询必须断当前对象 ID、业务编号或来源单号中的至少一个。
- 审批进度必须断 `processNo`、`sourceNo`、`businessKey` 或 `workflowInstanceId` 中的关键关联字段。
- 数字 / 字符串类型不稳定但业务值相同时，可加 `ignore_type: true`。

L3 规则：

- 展示字段默认不写强等值断言；必须验证时优先使用 `contains`、`startswith`、`endswith` 或非空断言。
- 时间字段默认只断非空，不断具体时间值。
- 审批节点名称、处理人、角色名、列表顺序属于 L3。
- 文件名、标题、名称拼接等只在用例明确要求或后端确实承诺时断。

列表存在性建议：

- 框架没有单独的 `exists` 断言类型；需要判断列表中是否存在目标记录时，优先在 `export_vars` 中使用条件筛选 `.exists` 导出 `1 / 0`，再用 `== 1` 断言。
- 示例：`matched_record_exists: $.data.records[?(@.borrowNo == "$cache{borrow_no}")].exists`，再断 `matched_record_exists == 1`。

硬规则：

1. 先从用例预期提取 L1，再补 L2，最后才考虑 L3。
2. 主流程终点必须有 L1；每个跨接口数据传递闭环必须有 L2。
3. 只有接口成功码但没有业务预期时，不能自行补业务断言。
4. 录制响应中的展示样例值不能直接升级为 L1 / L2。
5. 删除、降级或跳过 L1 / L2 时，必须写 `# TODO: 人工确认 - 说明原因`。

## is_cover 使用规则

- `is_cover: true` 表示场景 step 的 `data` 完全覆盖单接口 YAML 中的默认 `data`，不是合并补充。
- 如果只是补充少量字段，优先不要使用 `is_cover: true`。
- 必须使用 `is_cover: true` 时，补齐接口必填字段、分页字段、业务筛选字段和 SQL 导出变量引用。
- 如果覆盖导致查询范围扩大、SQL 变量未进入请求、断言样本不稳定，按 Review Gate P1 处理。
