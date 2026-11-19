# 目录、资产映射与公共场景规则

## 目录选择

默认输出：

```text
{pytest_auto_api_repo}/data/scene/{dir_platform}/{module}/{scene_file}.yaml
```

目录选择顺序：

1. 优先读取用户指定或用例 Markdown 的 `平台 / 模块` 字段，确认 `platform_name`、`dir_platform` 和 `module`。
2. 再结合录制接口 `path` 的 `url_prefix`、已有单接口目录和已有场景目录校验是否一致。
3. 扫描 `{pytest_auto_api_repo}/data/scene/` 下已有一级目录，优先复用。
4. 若一级目录存在，优先复用已有模块目录。
5. 若一级目录存在但模块目录不存在，在该一级目录下新增模块目录。
6. 若完全不存在，再按推荐 `dir_platform` 创建。
7. 用例 `平台 / 模块`、接口路径和现有目录互相冲突时，不要硬选；列出冲突依据并标注 TODO。

常见映射：

| 中文平台 | `url_prefix` | 推荐 `dir_platform` |
| --- | --- | --- |
| 销管域 | `/sale-platform` | `sale_platform` |
| 业财法域 | `/finance-platform` | `finance_platform` |
| 仓储物流 | `/warehouse-platform` | `warehouse_platform` |
| 支撑平台 | `/support-platform` | `support_platform` |
| 资管域 | `/asset-platform` | `asset_platform` |

`url_prefix` 和 `dir_platform` 不是同一个字段；场景脚本目录使用 `dir_platform`，不要用接口 URL 前缀替代。

## case_id / scene_id 映射优先级

1. 审批、工作流、基础资管、服务等流程优先查公共场景：先用 `scripts/index_scene_base.py` 实时扫描 `{pytest_auto_api_repo}/data/sceneBase/**/*.yaml`。
2. 对索引脚本输出的候选，必须打开候选 `file` 指向的真源 YAML，确认 `scene_id` 是顶级 key 且适配当前用例步骤、入参和后续变量。
3. `scene_id` 必须在 `{pytest_auto_api_repo}/data/scene/**/*.yaml` 和 `{pytest_auto_api_repo}/data/sceneBase/**/*.yaml` 全局唯一；同名候选多个时不得引用。
4. `scene_base.md` / `scene_base_catalog.md` 只做说明，不作为最终存在性依据。
5. 无合适公共 `scene_id` 时，按“单接口 case_id 匹配算法”查 `{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/`。
6. 场景引用的 `case_id` 必须能在 `{pytest_auto_api_repo}/data/api/**/*.yaml` 唯一命中；不存在或重复时，先修单接口资产。
7. 找不到可复用单接口，或同接口已有基础正向 case 但当前场景需要不同参数，交给 `test-api-script-generation` 补一个可供场景引用的正向 case；是否使用 `base` 取决于入参字段和结构是否完全一致。
8. 多个候选都合理时，不强行拍板，添加 `# TODO: 人工确认`。

## 公共场景索引

查找候选：

```bash
python skills/manual/test-scene-script-generation/scripts/index_scene_base.py \
  --repo {pytest_auto_api_repo} \
  --keyword 审批拒绝 \
  --limit 10
```

校验某个 `scene_id` 是否真实存在：

```bash
python skills/manual/test-scene-script-generation/scripts/index_scene_base.py \
  --repo {pytest_auto_api_repo} \
  --scene-id base_workflow_assign_refuse_scene_01 \
  --json
```

索引用于候选发现和风险提示。默认文本输出是检索卡片；`--json` 输出完整结构化字段；`--legacy` 输出旧版紧凑字段。

核心字段：

- `scene_id` / `file` / `detail`：公共场景 ID、真源 YAML 相对路径和场景说明。
- `scope_hint`：脚本推断的适用范围，是启发式线索，不是最终结论。
- `usage_hint`：引用建议，概括可作为哪类公共前置或动作。
- `requests`：公共场景内部引用的单接口 URL、method 和 `case_id`。
- `steps_card`：逐步骤卡片，包含步骤名、引用类型、请求 URL、`requestType`、关键 data、导出变量和断言字段。
- `inputs`：调用前必须准备的 `required_cache_refs`、建议覆盖的 `override_keys`、硬编码数据路径。
- `outputs`：公共场景导出的变量，并按业务 ID、业务编号、工作流变量辅助分类。
- `risks` / `flags`：SQL、循环、嵌套公共场景、外部缓存依赖、硬编码、公共场景内断言等风险。

使用规则：

- 只允许引用索引脚本能查到、且真源 YAML 中存在的顶级 `scene_id`。
- 只允许引用在 `data/scene` 和 `data/sceneBase` 全局唯一的 `scene_id`；重复 ID 先重命名或合并。
- 公共场景中的硬编码入参不代表不可复用，但主场景应对业务关键字段显式覆盖。
- 新增或改造 `data/sceneBase/` 公共场景时，不写 `assert:`；公共场景只负责数据构造、流程复用和导出变量。
- 候选包含 `isRunFalse`、`hasAssert`、SQL、循环、嵌套场景、外部缓存依赖或大量硬编码时，必须读真源 YAML 再决定是否复用。
- 找不到真实顶级 `scene_id` 时，不要写入最终 YAML，只能标注 TODO。

## 公共场景抽取规则

公共场景抽取只用于沉淀稳定的测试数据构造节点或通用业务动作，不用于隐藏当前用例正在验证的核心行为。

满足以下任一条件时，应考虑抽公共场景：

- 同一前置状态或业务动作已经被 2 个及以上场景复用，或已明确会被后续场景复用。
- 前置链路超过 3 个关键业务动作，且这些动作不是当前用例的核心断言对象。
- 链路会稳定产出后续场景需要的数据状态，例如生效中合同、已归档 V0 合同、待审批单据、已审批通过单据。
- 链路已经在主场景中运行通过，变量提取、等待时间和前置数据来源已稳定。
- 差异字段可以通过主场景显式传参覆盖。

不应抽公共场景：

- 只有一个场景使用，且没有明确后续复用计划。
- 当前用例就是验证该流程本身，例如“首次归档生成 V0”。
- 录制链路、接口字段、状态枚举、审批节点或导出变量仍不稳定。
- 抽取后需要在公共场景里写业务断言才能证明结果。
- 新公共场景与已有公共场景只是同义状态，不新增稳定能力。

抽取粒度：

- 优先按稳定业务状态抽取，而不是按页面操作名抽取。
- 推荐：`生效中原合同`、`可用印生效中合同`、`已归档 V0 合同`。
- 不推荐：`点击某按钮前置`、`查询详情前置`、`生效中待归档合同` 这类过细或与已有状态重复的场景。

抽取后的 YAML 要求：

- `scene_id` 必须全局唯一，使用能表达业务状态的稳定名称。
- `detail` 必须写清楚构造出的最终业务状态和关键适用条件。
- 不写 `assert:`。
- 必须导出后续场景常用变量：业务 ID、业务编号、流程号、审批实例 ID、核心状态字段和必要关联字段。
- 业务关键入参允许有默认值，但调用方必须能通过 `data` 显式覆盖。

## 单接口 case_id 匹配算法

优先使用 `recording_to_scene_draft.py` 已生成的 `case_id_candidates` 作为候选入口；没有 scene draft 时，才手工执行完整匹配。

匹配顺序：

1. 候选目录优先 `{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/`。
2. 读取除 `case_common` 外的顶级 key 作为 `case_id`，解析 `url`、`method`、`requestType`、`data`、`detail`、`base`；若同一个 `case_id` 在全仓出现多次，不得引用，必须先修复重复。
3. URL 精确匹配：录制接口 `path` 与 YAML `url` 完全一致，且 `method` 一致。
4. URL 归一化匹配：去掉 query、尾部 `/`、连续 `/` 后再次比较。
5. 继承补全：候选 case 只有 `base` 时，找到 base case 的 `url` 和 `method` 后再判断。
6. path 尾段匹配：使用 path 最后 1-2 个片段、文件名、`detail` 和模块名做弱匹配；弱匹配必须满足 `method` 一致。
7. body 关键词匹配：POST/PUT 请求可用录制 `requestBody` 与 YAML `data` 字段交集辅助排序，不能单独作为命中依据。
8. 优先选择强候选中的 `_01` 正向基础用例；不要优先选择 `_error_` 或异常用例。
9. 多个强候选同样合理时，列出候选并标注 TODO，不要凭感觉选择。
10. 无匹配时，使用 `test-api-script-generation` 基于接口 JSON 单条 request 补齐正向单接口 case；若同接口已有基础正向 case，只有入参字段和结构完全一致、只是参数值不同时，才新增场景专用正向 case 并用 `base` 继承。

补单接口落位规则：

- 目标 YAML 必须与录制 request 的 `method + path` 一致；如果同名或同模块 YAML 已承载其他 URL，不得追加到该文件，必须新建或选择正确文件。
- 新增 `case_id` 必须全局唯一；生成后先执行 `test-api-script-generation/scripts/validate_api_yaml.py`，P0 清零后才能回填到场景 YAML。

scene draft `case_id_status` 口径：

- `unique_strong`：存在唯一强候选，可作为初选，但仍需确认该 case 是正向可复用 case。
- `conflict`：多个强候选同分或同样合理，必须读候选真源 YAML 后选择。
- `missing`：没有候选，需要补单接口或标注 TODO。
- `weak_candidate`：只有弱候选，不得直接使用；除非读真源 YAML 后能证明它确实覆盖该录制接口。

## 单接口补齐桥接格式

找不到可复用 `case_id`，或已有 case 的 URL 相同但业务参数不适配当前场景时，把录制接口 JSON 中对应的单条 request 交给 `test-api-script-generation`，并明确只需要可供场景引用的正向 case。

传递字段：

```json
{
  "method": "POST",
  "path": "/sale-platform/quotation/priceCalculate",
  "query": {},
  "requestType": "json",
  "requestContentType": "application/json",
  "requestHeaders": {},
  "requestBody": {},
  "rawRequestBody": null,
  "responseBody": {"code": "0"},
  "pathSegments": ["sale-platform", "quotation", "priceCalculate"],
  "suggestedName": "sale_platform_quotation_price_calculate_post"
}
```

桥接规则：

- 必须传 `method`、`path`、`requestType`，缺任一字段时不能补最终 YAML。
- `requestType=json` 时以 `requestBody` 写单接口 `data`。
- `requestType=params` 时以 `query` 写单接口 `data`。
- `requestType=data` 时优先结构化 `requestBody`；无法结构化时参考 `rawRequestBody`。
- `responseBody.code == "0"` 时正向断言写 `code == "0"`；无法确认成功码时写 TODO。
- 单接口技能输出新 YAML 后，场景技能消费新生成的正向 `case_id`；如果是同接口场景专用派生 case，消费派生 case，不直接消费基础 case。

### 同接口多业务正向 case 的 base 规则

同一个 `method + url` 在不同场景下入参字段和结构完全一致、只有参数值不同时，优先让 `test-api-script-generation` 在同一文件中新增场景专用正向 case，并用 `base` 继承已有基础正向 case。只要入参字段集合或结构发生变化，就写独立完整 case，不使用 `base`。

适用条件：

- URL 和 method 相同。
- 请求头、`requestType`、成功码断言等公共结构一致。
- `data` 的字段集合、嵌套对象结构、数组元素结构一致，只是字段值不同。
- 差异只允许在 `detail` 和同一入参结构下的参数值；不要用 `base` 增删字段、增删数组元素结构、切换 `requestType` 或替换关键 headers。
- 当前分支是业务正向路径，例如首次归档、再次归档、转合同提交、可用印合同提交、赠品合同提交。

不适用 `base`，必须单独写完整 case：

- 当前场景比基础 case 多字段、少字段，或字段从标量变对象 / 数组。
- 数组元素结构变化，例如基础 case 只有默认归档文件，当前 case 额外新增手动上传文件。
- `requestType`、Content-Type、token 角色、URL、method 任一变化。
- 成功断言或核心响应结构变化。

命名规则：

- 通用基础正向 case 保持 `_01`，例如 `asset_platform_purchase_contract_archive_submit_01`。
- 场景专用正向 case 使用语义后缀再接 `_01`，例如 `asset_platform_purchase_contract_archive_submit_again_01`、`asset_platform_purchase_contract_submit_approval_sealable_01`、`asset_platform_purchase_contract_gift_submit_approval_01`。
- 业务正向分支不要命名为 `_error_`，即使它用于覆盖拒绝、撤回、再次提交等分支。

派生 case 写法：

```yaml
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

场景消费规则：

- 场景 YAML 引用当前业务语义最准确的派生 `case_id`。
- 如果已有 `_01` 的 `data` 就是当前场景参数，可以直接引用 `_01`。
- 如果只是覆盖多个同结构字段值，不要只在场景步骤 `data` 中堆覆盖；应优先沉淀为可命名、可复用的派生正向 case。
- 如果覆盖内容涉及入参结构变化，应新增独立完整 case，而不是用 `base` 派生。
- 如果派生 case 仍需要当前场景运行时变量，变量名必须由主场景前置步骤或公共场景明确导出。
