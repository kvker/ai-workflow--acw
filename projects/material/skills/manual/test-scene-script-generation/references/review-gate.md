# 生成后轻量 Review Gate

最终场景 YAML 生成后、运行前必须做轻量 Review Gate。该门禁只拦截会导致执行失败、误判、数据污染或核心验证缺失的问题；不替代完整 code review。

## 推荐命令

```bash
python skills/manual/test-scene-script-generation/scripts/validate_scene_yaml.py \
  path/to/scene.yaml
```

允许已知外部缓存变量：

```bash
python skills/manual/test-scene-script-generation/scripts/validate_scene_yaml.py \
  path/to/scene.yaml \
  --allow-cache login_token_admin \
  --allow-cache tenant_id
```

JSON 输出：

```bash
python skills/manual/test-scene-script-generation/scripts/validate_scene_yaml.py \
  path/to/scene.yaml \
  --json
```

## 输出格式

```text
Review Gate:
- P0: {无 / 已修复 / 待确认}
- P1: {无 / 已修复 / 有保留理由}
- P2: {主要建议，可不阻塞运行}
```

## P0 必须修复后才能运行

- YAML 结构错误，或场景缺少 `scene_common`、场景 ID、`steps`。
- 一个 YAML 文件内存在多个业务 `scene_id` 顶级节点；必须拆分为一个 `scene_id` 对应一个 YAML 脚本文件。
- 顶级 `scene_id` 在 `{pytest_auto_api_repo}/data/scene/**/*.yaml` 和 `{pytest_auto_api_repo}/data/sceneBase/**/*.yaml` 全局不唯一。
- 任一步骤缺少 `step_name`，或同时缺少 `case_id` 和 `scene_id`。
- 步骤引用的 `case_id` 在 `{pytest_auto_api_repo}/data/api/**/*.yaml` 不存在或不唯一。
- 步骤引用的 `scene_id` 在 `{pytest_auto_api_repo}/data/scene/**/*.yaml` / `data/sceneBase/**/*.yaml` 不存在或不唯一。
- 最终 YAML 仍保留 scene draft 的未处理 TODO，例如 `# TODO: 人工确认 case_id`、`case_id_status=conflict` 候选未确认。
- `$cache{}` 引用没有上游 `set_cache_vars`、`export_vars`、`export_sql_vars`、公共场景导出变量或框架固定登录缓存来源。
- `$steps[x].response` 索引越过当前场景直接 `case_id` 响应范围，或新增 / 删除 `case_id` 步骤后没有同步调整断言索引；前置 `scene_id` 内部步骤不计入父场景 `$steps`。
- `scene_assert:` 出现在最终 YAML 中。
- 断言缺少 `type`，或使用框架不支持的断言类型；场景级数字大小比较必须使用 `>`、`>=`、`<`、`<=`，不得使用 `gt`、`ge`、`lt`、`le`。
- `setup_sql`、`teardown_sql`、`export_sql_vars` 脱离具体 `case_id` / `scene_id` 步骤单独存在。
- UPDATE / DELETE SQL 没有明确 WHERE 条件，或 WHERE 条件无法限制到测试数据。
- 最终 YAML 的 `headers`、`data`、断言或公共场景入参原样使用 `<redacted>`、`<redacted_token>`、`<redacted_phone>`、`<redacted_id_card>`、`<phone>`、`<id_card>`。
- 用例核心动作被删除或跳过，导致场景不再覆盖原始业务目标。

## P1 默认应修复，不能修复时必须写明原因

- 场景只断 `code == "0"`，缺少用例终态对应的 L1 核心状态断言。
- 新增、提交、审批、撤回、作废、归档、借阅、用印、导入导出等状态流转没有后置详情 / 列表 / SQL 校验。
- 缺少 L2 关键关联断言，无法证明查询或审批进度命中的是本场景数据。
- `set_cache_vars`、`export_vars` 或 `export_sql_vars` 导出后未被后续请求、断言、清理或人工排查说明使用。
- SQL 查询结果没有参与请求或断言，只是“查了但没验证”。
- 查询有效业务数据的 SQL 缺少业务唯一条件，容易取到历史或并发数据；如果目标表存在软删字段，应考虑 `del_flag = 0`。
- `is_cover: true` 覆盖基础 case 参数后，没有补齐必填字段、分页字段、筛选字段或 SQL 导出变量引用。
- scene draft 标记为 weak 的变量链路被当作确定 `$cache{}` 使用。
- 公共 `scene_id` 的入参、导出变量或副作用未确认，却直接引用。
- 分支场景复用了主流程断言，但断言对象、状态或预期未按分支调整。

## P2 只提示，不阻塞运行

- 存在可复用公共场景，但当前 YAML 手写了重复审批、撤回、转派、造数或清理流程。
- `sleep` 可替换为状态查询、轮询或重试。
- `step_name`、场景 ID、变量名表达不清晰。
- 展示型 L3 字段使用强等值断言，可改为 `contains`、`startswith`、`endswith` 或非空断言。
- 存在大量历史注释或未使用变量，影响维护。
- SQL 使用 `ORDER BY id DESC LIMIT 1` 等弱稳定取数方式；若已绑定本次业务唯一条件，可降级为建议。

## 处理规则

- P0 未清零，不运行脚本。
- P1 未修复时可以运行，但必须在完成汇报里说明保留理由和风险。
- P2 不阻塞运行，只在汇报里列主要建议。
- Review Gate 发现的问题应优先就地修复最终 YAML；不能为了通过门禁删除核心业务步骤或 L1 / L2 断言。

## `$steps` 下标门禁口径

- 父场景的 `$steps[n].response` 只对应父场景直接 `case_id` 步骤的响应。
- 父场景中的前置 `scene_id`、公共审批 `scene_id`、公共造数 `scene_id` 不占用父场景 `$steps` 下标。
- 子 `scene_id` 内部如果自己使用 `$steps[n]`，按子场景内部直接 `case_id` 步骤重新计数。
- 门禁脚本会尽量扫描真实公共场景 YAML，检查被引用子场景内部的 `$steps` 是否越界；找不到公共场景真源时只做父场景本身检查。
