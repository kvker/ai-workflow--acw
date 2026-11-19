---
name: test-api-script-generation
description: 用于根据真实 curl、录制接口 JSON 单条 request、接口文档或 接口文档平台 接口信息生成 pytest-auto-api 单接口 YAML 脚本；适用于接口自动化单接口用例补齐、场景脚本前置正向 case_id 准备和 QA 自动化资产落地。
---

# QA API Script Generation

本技能用于生成 pytest-auto-api 单接口 YAML。它只负责单接口脚本，不负责场景编排；需要把多个接口串成业务流程时，继续使用 `test-scene-script-generation`。

## 使用时机

- 用户提供真实 curl，需要生成单接口 YAML
- 场景脚本生成发现缺少 `case_id`，需要根据录制接口 JSON 单条 request 补一个正向单接口用例；同接口已有基础正向 case 且当前场景入参结构一致、只改参数值时，新增 `base` 派生的场景专用正向 case；入参结构变化时写独立完整 case
- 接口自动化场景用例或场景脚本生成过程中发现缺少 `case_id`，需要补单接口用例
- 接口新增或变更后，需要补充接口自动化资产

## 输入与范围确认

优先收集：

1. 真实 curl，必须包含真实路径、方法、请求头和样例参数；或录制接口 JSON 单条 request，必须包含 `method`、`path`、`requestType`、`requestContentType`、`query`、`requestBody` / `rawRequestBody`、`responseBody`。
2. 接口文档或 接口文档平台 接口信息，至少确认入参类型、必填、枚举、边界、响应结构；录制 JSON 模式缺少接口文档时只生成正向用例，默认 `_01`，同接口入参结构一致且只改参数值时可生成 `base` 派生正向 case。
3. pytest-auto-api 外部仓库路径：优先使用用户指定路径，其次读取 `PYTEST_AUTO_API_REPO` 环境变量，再尝试从当前工作区相邻目录查找包含 `data/api` 的仓库。
4. 目标平台、模块和功能命名；无法确认时先扫描现有脚本目录，并可使用录制 JSON 的 `suggestedName` / `pathSegments` 辅助命名。
5. 登录态、token、前置数据或依赖接口说明。

缺少 curl / 录制 JSON 或接口路径时不要生成最终 YAML；缺少断言文案、业务错误码、目录命名等可在脚本中写 `# TODO: 人工确认`。

## 资源引用

- 通用 YAML 模板：`assets/templates/yaml-script-template.yaml`。curl / 文档模式使用，生成脚本时按需复制适用片段，删除不适用示例。
- 录制正向模板：`assets/templates/recording-positive-only-template.yaml`。录制 JSON 模式使用，只生成正向 case；默认生成 `_01`，同接口入参结构一致且只改参数值时可生成 `base` 派生的场景专用正向 case。
- 录制 request 草稿脚本：`scripts/recording_request_to_api_case.py`。输入单条 request JSON，扫描已有单接口 YAML，输出推荐文件、case_id、同 `method + url` 候选、`base` 适用性和 YAML 片段。
- 单接口轻量门禁脚本：`scripts/validate_api_yaml.py`。最终 YAML 生成后执行，检查结构、占位符、token、`requestType`、断言、`base` 引用和录制正向模式约束。
- 生成规则：`references/generation-rules.md`。确定平台目录、case_id、用例类型、断言和检查清单时读取。

## 输出

- 单接口 YAML：`{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/{file_name}.yaml`

`{file_name}` 通常使用 `{dir_platform}_{module}_{function}.yaml`；如果目标目录已有不同历史命名，以现有目录风格为准。

## 生成流程

### Step 1: 解析输入

- 提取请求方法、完整 URL、路径前缀、headers、query、body 和 content type。
- 真实参数作为正向用例基础数据，不用凭空替换成示例值。
- 区分路径参数、query 参数和 JSON body。
- 录制 JSON 模式直接使用 `method`、`path`、`requestType`、`requestContentType`、`query`、`requestBody` / `rawRequestBody`、`responseBody`；`suggestedName` 和 `pathSegments` 只辅助命名。
- 录制 JSON 模式优先运行 `scripts/recording_request_to_api_case.py` 生成草稿，再读候选真源 YAML 做最终判断。

### Step 2: 确认接口约束

- 从接口文档或 接口文档平台 获取字段类型、必填、枚举、长度、范围、响应结构和错误码。
- curl / 文档模式下，如果接口文档不足，以 curl 正向用例为准，异常断言用 `# TODO: 人工确认` 标注。
- 录制 JSON 模式不补异常断言，只用录制响应确认正向 `code == "0"`；无法确认成功码时写 `# TODO: 人工确认`。

### Step 3: 确定平台与目录

- 按 `references/generation-rules.md` 区分 `platform_name`、`url_prefix` 和 `dir_platform`。
- 先扫描 `{pytest_auto_api_repo}/data/api/` 下现有一级目录和模块目录，优先复用。
- 不得用 `dir_platform` 推断 URL 前缀，也不得用 URL 前缀直接推断目录名。

### Step 4: 设计用例

- 正向用例必出；默认编号 `_01`，同接口多业务正向分支使用语义后缀加 `_01`。
- 录制 JSON 模式只生成正向用例，用于给场景脚本提供可引用 `case_id`；没有同接口基础 case 时生成 `_01`，已有同接口基础正向 case 且当前场景入参结构一致、只改参数值时，新增 `base` 派生的场景专用正向 case；入参结构变化时写独立完整 case；不要生成异常或边界用例。
- 使用 `base` 前必须比较 `method`、`url`、`requestType`、Content-Type、token 角色、`data` 字段集合、嵌套对象结构和数组元素结构；任一结构变化时写独立完整 case。
- `headers.token` 按 `references/generation-rules.md` 的登录角色映射选择；无法判断时用 `$cache{login_token_admin}` 并标注 TODO。
- 异常和边界用例按接口约束择优生成，不要求固定输出全部类型。
- 分页边界仅适用于包含 `current` / `size` 的 page、list、query 类接口。
- curl / 文档模式中，Token 缺失仅适用于鉴权接口，并显式设置 `token: ""`。

### Step 5: 生成 YAML

- curl / 文档模式引用 `assets/templates/yaml-script-template.yaml`。
- 录制 JSON 模式引用 `assets/templates/recording-positive-only-template.yaml`。
- 正向用例在前，异常用例在后；异常用例使用 `base` 继承正向用例。录制 JSON 模式删除异常和边界片段，只保留正向 case；同接口入参结构一致且只改参数值时允许保留一个 `base` 派生的场景专用正向 case。
- `code` 断言统一使用字符串 `"0"`；异常用例使用 `type: "!="` 和 `value: "0"`。
- 不确定的 `msg`、错误码、业务状态值和前置数据写 `# TODO: 人工确认`。

### Step 6: 自检与落位

- 按 `references/generation-rules.md` 的检查清单自检。
- 执行 `scripts/validate_api_yaml.py {yaml文件}`；录制 JSON 模式加 `--recording-mode`。P0 必须修复后才能把 `case_id` 回传给场景脚本使用。
- 确认 YAML 文件写入 `{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/`。
- 输出本次新增或更新的文件路径、case_id 列表、轻量门禁结果和仍需人工确认的项。
