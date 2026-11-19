# 单接口 YAML 生成规则

用于 `test-api-script-generation` 生成 pytest-auto-api 单接口 YAML。生成前优先扫描现有脚本目录，复用已有命名风格和目录结构。

## 外部仓库定位

单接口 YAML 写入 pytest-auto-api 外部仓库，不写入物料库。

定位顺序：

1. 用户明确指定 pytest-auto-api 仓库路径时，以用户输入为准。
2. 其次读取 `PYTEST_AUTO_API_REPO` 环境变量。
3. 再从用户给定上下文或当前工作区相邻目录查找包含 `data/api` 的仓库。
4. 找不到外部仓库时，不要生成最终 YAML，只输出需要用户确认的仓库路径。

下文用 `{pytest_auto_api_repo}` 表示该外部仓库根目录。

## 平台与目录

必须区分三个字段：

| 字段 | 用途 | 示例 |
| --- | --- | --- |
| `platform_name` | `case_common.allureEpic` 展示中文平台名 | 销管域 |
| `url_prefix` | YAML `url` 字段中的真实接口路径前缀 | `/sale-platform` |
| `dir_platform` | `data/api/` 目录和 `case_id` 前缀 | `sale_platform` |

常见映射：

| 中文平台 | `url_prefix` | 推荐 `dir_platform` |
| --- | --- | --- |
| 销管域 | `/sale-platform` | `sale_platform` |
| 业财法域 | `/finance-platform` | `finance_platform` |
| 仓储物流 | `/warehouse-platform` | `warehouse_platform` |
| 支撑平台 | `/support-platform` | `support_platform` |
| 资管域 | `/asset-platform` | `asset_platform` |

规则：

- `url_prefix` 和 `dir_platform` 不可混用。
- `url_prefix` 只来自真实 curl、网关路径或接口文档，不得仅凭目录名推断。
- `dir_platform` 优先来自 `{pytest_auto_api_repo}/data/api/` 现有目录。
- 遇到历史目录不一致时，以仓库现有目录为准；无法确定时写 `# TODO: 人工确认`。

## 输出路径与命名

默认输出：

```text
{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/{file_name}.yaml
```

命名建议：

- 文件名：`{dir_platform}_{module}_{function}.yaml`
- 正向 case_id：`{dir_platform}_{module}_{function}_01`
- 异常 case_id：`{dir_platform}_{module}_{function}_error_01`

如果目标目录已有不同命名风格，优先跟随现有文件。

硬约束：

- `case_id` 必须在 `{pytest_auto_api_repo}/data/api/**/*.yaml` 全局唯一；写入前先搜索，门禁发现重复时必须重命名或合并。
- 单个单接口 YAML 只能承载一个接口签名，即同一个 `method + url`；同接口的基础正向、场景正向派生、异常和边界可以放同一文件，不同 URL 或不同 method 必须拆到不同 YAML。

## 录制 JSON 生成正向 case

当输入来自 `test-scene-script-generation` 产出的接口 JSON 单条 request 时，只生成正向 case，用于场景脚本引用 `case_id`。这里的“只生成正向”是指不生成异常、边界或 token 缺失用例；不是强制每个接口永远只能有一个 `_01`。

推荐先生成草稿：

```bash
python skills/manual/test-api-script-generation/scripts/recording_request_to_api_case.py \
  --request {request_json_or_array} \
  --index {request_index} \
  --repo {pytest_auto_api_repo} \
  --platform {dir_platform} \
  --module {module} \
  --module-name {module_name} \
  --suffix {semantic_suffix} \
  --out /tmp/api_case_draft.json \
  --yaml-out /tmp/api_case_draft.yaml
```

消费规则：

- `recommendation=base_derived` 表示脚本判断存在同 `method + url` 且结构一致的基础 case；仍需打开 `selected_base.file` 真源 YAML 确认语义适配。
- `recommendation=full_case` 表示没有可安全继承的基础 case，或结构比较不满足 `base` 条件；写独立完整 case。
- `candidates[].shape_diff` 是入参结构差异证据；出现新增字段、缺失字段、数组结构变化时不要使用 `base`。
- `yaml_snippet` 只是初稿片段，最终写入前必须删除占位、确认 token、确认目录命名并执行门禁。

模板选择：

- 录制 JSON 模式必须使用 `assets/templates/recording-positive-only-template.yaml`。
- 不要使用通用 `yaml-script-template.yaml` 再手动删除异常和边界片段。

字段映射：

| 接口 JSON 字段 | YAML 字段 | 规则 |
| --- | --- | --- |
| `path` | `url` | 使用真实网关路径，不使用完整域名 |
| `method` | `method` | 保持大写 |
| `requestType` | `requestType` | 只允许 `json`、`params`、`data`、`none` |
| `requestContentType` | `headers.Content-Type` | 为空时按目标目录风格决定是否省略 |
| `query` | `data` | `requestType=params` 时写入 |
| `requestBody` | `data` | `requestType=json` 时写入 |
| `rawRequestBody` | `data` | `requestType=data` 且 `requestBody` 无法结构化时，按目标目录风格保留表单字段 |
| `responseBody.code` | `assert.code.value` | 能确认成功时使用 `"0"`；不能确认时写 `# TODO: 人工确认` |
| `pathSegments` / `suggestedName` | 文件名、`case_id`、`module`、`function` | 只辅助命名，不替代真实 `url` |

生成规则：

- 如果目标文件没有同 `method + url` 的可复用正向 case，生成 `{dir_platform}_{module}_{function}_01`。
- 如果目标文件已有同 `method + url` 的基础正向 case，且当前业务场景入参字段和结构完全一致、只是参数值不同，新增一个场景专用正向 case，并用 `base` 继承基础 case。
- 如果入参字段集合、嵌套结构、数组元素结构、`requestType`、Content-Type、token 角色、URL、method 或成功断言发生变化，写独立完整正向 case，不使用 `base`。
- 场景专用正向 case 使用语义后缀再接 `_01`，例如 `_again_01`、`_sealable_01`、`_gift_01`、`_submit_approval_01`；不要使用 `_error_`。
- 不要生成异常、边界或 token 缺失用例。
- `detail` 使用接口用途或 `suggestedName` 转中文/可读描述；无法确认时写 `"正向-正常请求"`。
- headers 中真实 token 不要硬编码，默认替换为合适的 `$cache{login_token_*}`；角色无法判断时使用 `$cache{login_token_admin}` 并标注 `# TODO: 人工确认`。
- 固定业务 ID 可以作为正向样例；如果明显依赖录制环境存量数据，标注需准备固定测试数据。
- 涉及设备、合同、审批、任务、库存、文件等测试数据准备时，以 `test-scene-script-generation/references/test-data-conventions.md` 为准；单接口 case 不私自硬编码并发敏感资源，优先接收场景 `$cache{}` 入参。
- 输出后把新 `case_id` 回传给场景脚本生成流程使用。

### 同接口多业务正向 case 的 base 写法

适用条件：

- 同一个 `method + url` 已有基础正向 case。
- 当前录制 request 对应另一个业务正向分支，例如首次归档 / 再次归档、普通合同提交 / 可用印合同提交 / 赠品合同提交。
- 公共结构一致：`host`、`url`、`method`、`headers.token`、`requestType`、成功码断言基本不变。
- `data` 的字段集合、嵌套对象结构、数组元素结构一致，只是字段值不同。

不适用 `base`：

- 当前场景比基础 case 多字段、少字段，或字段类型 / 嵌套结构变化。
- 数组元素结构变化，例如基础 case 只提交 1 个文件，当前 case 额外提交第 2 个文件。
- `requestType`、Content-Type、token 角色、URL、method 任一变化。
- 成功断言或核心响应结构变化。

写法要求：

- 派生 case 只写 `base`、`detail` 和同一入参结构下的差异参数值。
- 不重复 `host`、`url`、`method`、`requestType`、通用 headers 和通用 `code == "0"` 断言。
- 如果框架的 `base` 合并语义会对列表字段整体覆盖，且列表结构不变，派生 case 必须写完整列表值；如果列表元素数量或结构变化，写独立完整 case。
- 如果差异字段是当前场景运行时变量，使用 `$cache{}`，并确保变量由主场景前置步骤或公共场景导出。

示例：

```yaml
asset_platform_purchase_contract_archive_submit_01:
  host: ${{host()}}
  url: /asset-platform/purchase-contract/archive/submit
  method: POST
  detail: "正向-首次提交采购合同归档成功"
  headers:
    Content-Type: application/json
    token: $cache{login_token_asset_manager}
  requestType: json
  is_run: true
  data:
    contractId: $cache{original_purchase_contract_id}
    copyNum: 1
    handoverTime: ${{get_time()}}
    handoverUserName: "自动化移交人"
    receiverUserName: "自动化接收人"
    archiveLocation: "自动化归档位置-V0"
    quickQuery: $cache{original_purchase_contract_no}
    archiveDesc: "自动化首次归档"
    files:
      - id: $cache{purchase_contract_archive_default_file_id}
        fileType: $cache{purchase_contract_archive_default_file_type}
        fileName: $cache{purchase_contract_archive_default_file_name}
        fileUrl: $cache{purchase_contract_archive_default_file_url}
        sortNo: 1
  dependence_case: false
  assert:
    code:
      jsonpath: $.code
      type: ==
      value: "0"
      AssertType:

asset_platform_purchase_contract_archive_submit_again_01:
  base: asset_platform_purchase_contract_archive_submit_01
  detail: "正向-再次提交采购合同归档成功"
  data:
    copyNum: 2
    archiveLocation: "自动化归档位置-V1"
    archiveDesc: "自动化再次归档"
    files:
      - id: $cache{purchase_contract_archive_default_file_id}
        fileType: $cache{purchase_contract_archive_default_file_type}
        fileName: $cache{purchase_contract_archive_default_file_name}
        fileUrl: $cache{purchase_contract_archive_default_file_url}
        sortNo: 1
```

场景脚本应引用 `asset_platform_purchase_contract_archive_submit_again_01`，而不是在场景步骤里用 `data` 覆盖基础 `_01` 的大量业务字段。

## 登录角色与 token cache key 映射

选择 `headers.token` 时按以下顺序判断：

1. 优先复用同平台、同模块、同接口类型已有 YAML 的 token cache key。
2. 其次读取输入用例中的操作角色、页面入口和场景步骤语义。
3. 再按下表使用固定映射；无法判断时使用 `$cache{login_token_admin}`，并加 `# TODO: 人工确认 - 确认登录角色`。

| 业务角色 / 场景关键词 | 推荐 token cache key | 适用边界 |
| --- | --- | --- |
| 业务员、销售、商务、业务经理、销管、报价、合同、开票、回款、领款 | `$cache{login_token_business_manager}` | 销管域、业财法域中由业务侧发起或查询的操作 |
| 资产管理员、资管、仓储、物流、调拨、设备、库存、保险、TMS、WMS | `$cache{login_token_asset_manager}` | 资管域、仓储物流、调拨和运输管理侧操作 |
| 服务工程师、工程师、服务、工单、维修、清洗、保养、翻新、巡检、进退场、技术支持 | `$cache{login_token_service_engineer}` | 支撑平台中服务工程师提交、执行或查询的操作 |
| 司机、驾驶员、运输执行 | `$cache{login_token_driver}` | 司机端或明确由司机执行的运输节点 |
| 承运商、承运、物流供应侧 | `$cache{login_token_carrier}` | 明确由承运商角色操作时使用；仅出现物流管理侧时优先资产管理员 |
| 供应商 | `$cache{login_token_supplier}` | 明确供应商门户或供应商角色操作 |
| 结算、结算专员 | `$cache{login_token_settlement_specialist}` | 明确结算专员处理的结算操作 |
| 诉讼、法务、诉讼专员 | `$cache{login_token_litigation_specialist}` | 明确法务或诉讼专员操作 |
| 审批人、审批通过、审批驳回、审批拒绝、审批转派后操作 | `$cache{login_token_admin}` | 公共审批转派给自动化超管后的审批操作；用例指定具体审批角色时按具体角色覆盖 |
| 平台服务、风控、黑名单、管理后台、系统配置、超管 | `$cache{login_token_admin}` | 平台管理类接口、超管操作、无法判断角色时兜底 |

审批类场景特别处理：

- 发起审批、撤回审批、重新提交审批，使用业务发起人的 token。
- 公共工作流中“转派给自动化-超管后通过 / 驳回 / 拒绝”的审批动作，使用 `$cache{login_token_admin}`。
- 用例明确审批人为某业务角色时，按用例角色选择 token；缺少审批人依据时用 `$cache{login_token_admin}` 并标注 TODO。

## 用例设计

必出：

- 正向用例，基于真实 curl 参数设计；默认编号 `_01`，同接口多业务正向分支使用语义后缀加 `_01`。
- 录制 JSON 模式只生成正向 case，不生成下表的异常和边界用例；同接口多业务正向分支只有在入参字段和结构一致、只改参数值时，才可用 `base` 派生。

按条件生成：

| 类型 | 生成条件 |
| --- | --- |
| 参数类型错误 | 接口文档明确字段类型，且错误类型有验证价值 |
| 不存在的枚举值 | 字段存在枚举约束 |
| 不存在的数据 ID | 字段引用业务对象，且可安全构造不存在 ID |
| 必填参数为 null | 字段必填且接口区分 null |
| 必填参数为空字符串 | 字段必填且字符串空值有验证价值 |
| Token 缺失 | 鉴权接口，显式设置 `headers.token: ""` |
| 最小值 - 1 | 存在明确最小值 |
| 最大值 + 1 | 存在明确最大值 |
| 分页边界 | 仅 page/list/query 接口且存在 `current` / `size` |

不要求每个接口固定生成全部异常类型。没有明确约束时不强行补用例。

## YAML 断言

- 正向用例：`code == "0"`。
- 异常用例：`code != "0"`，写法为 `type: "!="` 和 `value: "0"`。
- `code` 断言值统一使用字符串。
- 录制 JSON 模式只需要正向 `code == "0"` 断言；同接口派生正向 case 可继承基础断言；不要因为没有接口文档而生成异常断言。
- 响应 `msg`、业务错误码、业务状态值不确定时，添加 `# TODO: 人工确认`。
- 每个用例必须包含 `assert`。

## 生成后轻量门禁

最终单接口 YAML 生成后必须执行：

```bash
python skills/manual/test-api-script-generation/scripts/validate_api_yaml.py \
  {pytest_auto_api_repo}/data/api/{dir_platform}/{module}/{file_name}.yaml
```

只校验本次新增或修改的 case，减少被无关历史字段阻塞；但文件级接口签名混用和全仓 `case_id` 重复仍会被 P0 拦截：

```bash
python skills/manual/test-api-script-generation/scripts/validate_api_yaml.py \
  {pytest_auto_api_repo}/data/api/{dir_platform}/{module}/{file_name}.yaml \
  --case-id {case_id}
```

录制 JSON 模式必须加：

```bash
python skills/manual/test-api-script-generation/scripts/validate_api_yaml.py \
  {pytest_auto_api_repo}/data/api/{dir_platform}/{module}/{file_name}.yaml \
  --recording-mode \
  --case-id {case_id}
```

P0 必须修复后才能把 `case_id` 回传给场景脚本使用：

- YAML 语法错误，缺少 `case_common` 或没有 case。
- `case_id` 在 `{pytest_auto_api_repo}/data/api/**/*.yaml` 全局不唯一。
- 同一个单接口 YAML 中存在多个 `method + url` 接口签名。
- 完整 case 缺少 `url`、`method`、`requestType` 或 `assert`。
- `url` 写成完整域名，而不是网关路径。
- `requestType` 不是 `json`、`params`、`data`、`none`。
- `headers.token` 硬编码真实 token、脱敏 token 或非 `$cache{login_token_*}`。
- YAML 原样消费 `<redacted>`、`<redacted_token>`、`<phone>`、`<id_card>` 等脱敏值。
- `base` 引用不存在。
- 仍保留 `{requestType}`、`{path}`、`field1: value1` 等模板占位或样例值。
- 录制 JSON 模式生成了异常、边界或 token 缺失用例。
- 录制 JSON 模式的 `code` 断言不是正向成功断言。

P1 默认应修复，不能修复时说明理由：

- `method` 不是大写。
- `code` 断言 value 使用数字 `0` 而不是字符串 `"0"`。
- `requestType` 与 `Content-Type` 明显冲突。
- 派生 `base` case 的 `data` 存在新增字段、结构类型变化或数组结构变化。
- URL 不是以 `/` 开头的网关路径。

P2 只提示：

- `requestType=json` 但未显式设置 `Content-Type`，且目标目录风格不明确。
- 派生 `base` case 重复声明 `host`、`url`、`method`、`requestType` 等基础字段。

## curl 解析口径

- `Content-Type: application/json` 时，body 写入 `data`。
- GET query 参数按现有框架风格处理；如目标目录已有 GET 用例，优先复用其结构。
- curl 中真实 token 不要硬编码到脚本，按“登录角色与 token cache key 映射”选择 `$cache{login_token_*}`；无法判断时使用 `$cache{login_token_admin}` 并标注 TODO。
- curl 中真实业务 ID 可作为正向用例样例；如数据不稳定，标注需准备固定测试数据。

## 自检清单

- [ ] 文件头、`case_common`、正向用例完整。
- [ ] 本次新增 / 修改的 `case_id` 已确认在 `data/api/**/*.yaml` 全局唯一。
- [ ] 当前 YAML 只包含同一个 `method + url`，没有把不同接口写进同一文件。
- [ ] `url_prefix` 与 `dir_platform` 未混用。
- [ ] URL 使用真实完整接口路径。
- [ ] 正向用例基于真实 curl 或录制 JSON 参数。
- [ ] curl / 文档模式中，正向用例在前，异常用例在后。
- [ ] curl / 文档模式中，异常用例使用 `base` 继承正向用例。
- [ ] curl / 文档模式中，异常用例 ID 包含 `_error`。
- [ ] 录制 JSON 模式使用 `recording-positive-only-template.yaml`。
- [ ] 录制 JSON 模式只生成正向用例，没有生成异常、边界或 token 缺失用例。
- [ ] 同接口多业务正向 case 已先比较入参字段和结构：结构一致只改值时用 `base`，结构变化时写独立完整 case。
- [ ] curl / 文档模式中，Token 缺失用例显式设置 `token: ""`。
- [ ] 分页边界用例仅用于分页接口。
- [ ] 不确定断言已标注 `# TODO: 人工确认`。
- [ ] 文件写入 `{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/`。
