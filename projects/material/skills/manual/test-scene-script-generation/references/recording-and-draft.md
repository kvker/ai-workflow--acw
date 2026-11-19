# 录制转换与场景草稿规则

## 用例 Markdown 最小格式

本技能只消费已经收口到接口自动化场景粒度的 Markdown 用例，不直接消费普通完整测试用例，也不从 PRD 或零散测试点重新设计完整用例。已有完整测试用例时，先使用 `test-api-scenario-case-builder` 从 P0/P1 用例中收敛接口自动化场景；缺少普通测试用例时，再使用 `test-design-workflow` / `test-scenario-matrix-builder` 生成基础用例。

最小字段：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| 场景名 | 是 | 一个接口层可自动化的业务闭环或分支场景，建议含优先级前缀，例如 `tc-p0：新增合同并审批通过` |
| 前置条件 | 否 | 角色、端别、租户、已有数据、开关配置；没有时可写“无” |
| 步骤 | 是 | 按接口层业务流转顺序编号，每个步骤描述一个可由接口完成或验证的关键动作，例如提交、审批、查询详情、查询列表、查询审批进度 |
| 预期 / 断言 | 是 | 每个关键步骤或场景终点必须有可转成接口断言的预期，例如响应成功码、业务状态、审批状态、生成记录、关键关联字段 |
| 平台 / 模块 | 否 | 中文平台、`dir_platform`、模块名或目标目录提示 |
| 自动化范围 | 否 | 主流程、指定分支或排除项；未写时默认“主流程 + 用例中明确列出的分支” |
| 分支 | 否 | 拒绝、驳回、撤回、异常、边界等需要自动化扩展的分支 |
| 优先级 | 否 | `tc-p0`、`tc-p1`、`tc-p2`、`tc-p3` |

推荐格式：

```markdown
## {模块名}

- 平台 / 模块：{platform_name 或 dir_platform}/{module}
- 自动化范围：主流程 + 用例中明确列出的分支

### tc-p0：{场景名}

- 前置条件：{角色、端别、租户、数据准备}
- 步骤1：{接口层业务动作}
  - 预期：{可转成接口断言或可从接口响应选择字段验证的结果}
- 步骤2：{接口层业务动作}
  - 预期：{可验证结果}
- 分支：
  - tc-p1：{分支名}：{触发动作}；预期：{分支结果}
```

解析规则：

- `###` 或 `####` 标题作为一个场景；标题中的 `tc-p*` 作为优先级。
- `平台 / 模块` 优先用于确认 `dir_platform`、`module` 和输出目录；与录制接口路径冲突时，以真实接口路径和现有 pytest 目录为准，并标注 TODO。
- `步骤N` 必须按执行顺序解析；一个步骤可映射一个或多个接口请求。
- `预期` 是断言依据；只有步骤没有预期时，不得自行补业务断言，只能用接口成功码做弱验证并标注 TODO。
- `分支` 只作为扩展依据；没有分支段时，不主动扩展拒绝、驳回、撤回、异常或边界。

接口自动化场景用例与普通功能场景用例的区别：

- 普通功能场景可以写“页面展示、按钮置灰、H5 跳转、弹窗提示”等前端行为；接口自动化场景只保留能由接口调用或接口响应验证的步骤。
- 普通功能场景可以按用户操作写“点击、选择、输入”；接口自动化场景应改写为“调用提交接口、调用详情接口、调用列表查询接口、调用审批进度接口”对应的业务动作。
- 普通功能场景关注页面体验完整性；接口自动化场景关注后端数据流转、状态迁移、审批实例、生成记录和关键关联字段。
- 如果某个预期只能通过前端视觉或交互验证，不能作为本技能输入的断言；应删除、降级为备注，或改成可由接口验证的状态 / 数据断言。

## 录制文件转换

支持 `.har` 和 `.chls`。`.chls` 无法解析时，要求用户从 Charles 导出 `.har`。

技能脚本应兼容 Python 3.8+。Python 3.8、3.9、3.10、3.11、3.12 及以上版本不应因为 `str | None`、`list[str]` 等类型标注导致启动失败；如果失败，应视为技能脚本兼容性缺陷或解释器选择问题。Python 3.7 及以下不作为稳定支持范围，遇到语法或依赖问题时应切换到 Python 3.8+ 或 Codex 可用解释器。

如果执行 `export_recording_requests_json.py` 时出现 Python 语法或类型标注兼容错误，例如 `unsupported operand type(s) for |: 'type' and 'NoneType'`，这是技能脚本兼容性问题或解释器选择问题，不是业务录制问题。处理顺序：

1. 先使用可用的 Python 解释器重新执行同一个技能脚本。
2. 如果团队电脑只有 Python 3.8，技能脚本本身必须保持 3.8 可运行。
3. 如果团队电脑只有 Python 3.7 及以下，要求切换到 Python 3.8+，不要继续用低版本解释器调试技能脚本。
4. 不允许因为转换脚本报错就改用 PowerShell、shell 文本处理或临时 JSON 解析逻辑重写 HAR 转换。
5. 仍无法运行时，停止并反馈脚本兼容性问题；不要绕过接口 JSON schema 继续生成 YAML。

新电脑或不确定 Python 环境时，先从 `{物料库_repo}` 执行统一环境探测。它会同时检查 skill 脚本运行环境和 pytest-auto-api 场景运行环境；此阶段即使还没有 YAML，也可以只传录制文件和仓库路径：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py doctor \
  --repo {pytest_auto_api_repo} \
  --recording path/to/record.har \
  --host-contains example.com
```

探测通过后，优先使用输出的 `Recording conversion command` 转换录制文件。探测失败时先处理解释器或依赖问题，不要继续生成接口 JSON 或 YAML。

默认命令：

```bash
python skills/manual/test-scene-script-generation/scripts/export_recording_requests_json.py \
  path/to/record.har \
  --host-contains example.com
```

精确 host：

```bash
python skills/manual/test-scene-script-generation/scripts/export_recording_requests_json.py \
  path/to/record.chls \
  --host gwapi.test.example.com.com
```

默认输出：

```text
{recording_dir}/{record_stem}_{host_or_filter}_requests.json
```

## 接口 JSON Schema

转换脚本输出数组，按录制时间顺序排列：

```json
[
  {
    "index": 1,
    "method": "POST",
    "url": "https://gwapi.test.example.com.com/example/path",
    "host": "gwapi.test.example.com.com",
    "path": "/example/path",
    "pathSegments": ["example", "path"],
    "suggestedName": "example_path_post",
    "query": {},
    "requestType": "json",
    "requestContentType": "application/json",
    "requestHeaders": {},
    "rawRequestBody": "{\"name\":\"demo\"}",
    "requestBody": {},
    "responseStatus": 200,
    "responseHeaders": {},
    "responseBody": {},
    "contentType": "application/json",
    "startedDateTime": "2026-06-09T10:11:12.123+08:00"
  }
]
```

字段规则：

- `requestBody` / `responseBody` 优先解析 JSON；无法解析时保留字符串。
- headers 中的 `token`、`authorization`、`cookie` 等敏感字段必须脱敏或删除。
- 请求体和响应体中的手机号、身份证、token、cookie 等敏感值必须脱敏或变量化。
- GET query 参数写入 `query`，不要只保留在 URL 字符串里。
- `requestType` 映射 pytest-auto-api 请求类型：`json`、`params`、`data`、`none`。
- `rawRequestBody` 保留脱敏后的原始请求体，便于处理 form-urlencoded、multipart 或非 JSON 文本。
- `pathSegments` 和 `suggestedName` 只用于辅助命名、模块判断和 `case_id` 匹配，不得替代真实 `url` / `method`。

## 请求过滤与去噪

必须排除：

- `OPTIONS` 请求。
- 静态资源：图片、字体、脚本、样式、source map、favicon。
- Charles 或浏览器自身探活、无业务意义心跳。
- 与目标业务场景明显无关的菜单、权限、字典、埋点请求。

谨慎处理：

- 重复 list/detail/query 请求：保留能支撑业务状态变化和断言的一次。
- 自动轮询：只保留证明异步状态变化所需的关键查询，并在 YAML 中设置合理 `sleep` 或轮询。
- 登录和全局初始化：除非场景明确覆盖登录，否则不要写进业务场景；复用框架登录态。

不确定是否可删时先保留，并在场景生成时标注 `# TODO: 人工确认`。

## 录制场景草稿生成

接口 JSON 生成后，先用场景草稿脚本做技术预分析，再进入最终 YAML 编排。该脚本只生成候选，不替代用例判断。

默认命令：

```bash
python skills/manual/test-scene-script-generation/scripts/recording_to_scene_draft.py \
  --requests {recording_dir}/{record_stem}_{host_or_filter}_requests.json \
  --repo {pytest_auto_api_repo} \
  --platform {dir_platform} \
  --module {module} \
  --scene-name {scene_file} \
  --emit-yaml
```

指定输出：

```bash
python skills/manual/test-scene-script-generation/scripts/recording_to_scene_draft.py \
  --requests path/to/record_requests.json \
  --repo {pytest_auto_api_repo} \
  --platform asset_platform \
  --module purchaseContract \
  --scene-name purchase_contract_archive \
  --out path/to/purchase_contract_archive_scene_draft.json \
  --emit-yaml \
  --yaml-out path/to/purchase_contract_archive_scene_draft.yaml
```

未显式指定 `--out` / `--yaml-out` 时，scene draft JSON 和 YAML 骨架默认写入接口 JSON 同目录。这些文件是中间分析产物，不写入 pytest-auto-api 仓库，也不作为 物料库 交付物维护。

核心字段：

- `metadata`：来源文件、仓库、平台、模块、请求数和 include / review / skip 数量。
- `summary.include_steps`：建议进入初版主链路的动作型或高价值步骤。
- `summary.review_steps`：需要结合用例确认是否保留的查询、详情、轮询、状态确认步骤。
- `summary.case_id_conflicts`：多个强候选 `case_id` 同时命中，必须读候选 YAML 或结合用例确认。
- `summary.missing_or_weak_case_id_steps`：缺失或弱匹配 `case_id` 的步骤。
- `summary.strong_or_medium_variable_links`：优先用于 `export_vars` / `$cache{}` 的变量链路候选。
- `summary.weak_variable_links`：只有数值相同但字段语义不一致的弱链路，只能作为排查线索。
- `candidate_steps[]`：每个录制请求的完整候选信息。
- `variable_links[]`：完整跨请求变量链路。

采纳规则：

- 先从 `summary.include_steps` 搭主链路，再从 `summary.review_steps` 选择用例预期需要的查询、详情、审批进度和状态确认接口。
- `skip` 请求默认不进最终 YAML；除非用例明确需要且真源接口可证明其业务意义。
- `case_id_status=unique_strong` 可作为初选，但仍要确认该单接口 YAML 是正向可复用 case。
- `case_id_status=conflict` 时，不得直接使用 `best_case_id`；必须读候选真源 YAML 后选择。
- `case_id_status=missing` 或 `weak_candidate` 时，不得用弱候选硬凑；按单接口桥接规则补正向 case，或标注 TODO。没有同接口基础 case 时补 `_01`；已有同接口基础正向 case，且当前场景入参字段 / 结构一致、只改参数值时，补 `base` 派生的场景专用正向 case；入参结构变化时补独立完整 case。
- `strong_or_medium_variable_links` 只提供变量来源建议；最终变量名要按场景语义统一。
- `weak_variable_links` 常见同值误连，例如 `signingCompanyId=82` 与 `contractId=82`，不得直接生成 `$cache{}`。
- `assertion_candidates` 必须回到用例预期再采纳；录制响应样例值不能直接升级为业务断言。
