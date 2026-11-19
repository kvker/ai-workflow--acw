---
name: test-scene-script-generation
description: 用于根据 Charles/HAR 录制文件（.har、.chls）和接口自动化场景用例生成、运行、调试 pytest-auto-api 场景 YAML；适用于用户已按页面操作录制接口链路，需要从真实请求提取 example.com 相关接口、补齐 case_id/scene_id、编排接口层端到端主流程并扩展分支场景的 QA 自动化资产落地。
---

# QA Scene Script Generation

本技能用于把真实业务操作录制转成可运行的 pytest-auto-api 场景 YAML。默认主链路是“录制文件 + 用例文件 -> 接口 JSON -> 单接口资产/公共场景匹配 -> 场景 YAML -> 运行调试 -> 分支扩展”。

它负责编排多个 `case_id` 或公共 `scene_id`；当录制接口没有可复用单接口 YAML 时，先联动 `test-api-script-generation` 补齐单接口用例，再继续生成场景。

## 使用时机

- 用户提供 `.har` 或 `.chls` 录制文件，并提供 Markdown 格式的接口自动化场景用例
- 需要从录制请求中过滤 example.com 相关接口，生成 pytest-auto-api 场景 YAML
- 主流程脚本需要运行、看报告并调试到通过，再基于已调通主链路扩展其他分支场景

## 输入与范围确认

优先收集：

1. 录制文件：`.har` 或 `.chls`。
2. 用例文件：优先使用接口自动化场景用例 `.md`，不是普通功能测试场景用例；至少包含场景名、接口层步骤和可接口断言的预期，建议同时写平台 / 模块和自动化范围；输入是 CSV、XMind markdown、测试点或口述说明时，先整理成 `references/recording-and-draft.md` 的最小 Markdown 格式再继续。
3. 域名过滤：默认 `example.com`，可按用户指定精确 host 覆盖。
4. 目标平台、模块、生成范围和运行环境。
5. pytest-auto-api 外部仓库路径：优先使用用户指定路径，其次读取 `PYTEST_AUTO_API_REPO` 环境变量，再尝试从当前工作区相邻目录查找包含 `data/api` 的仓库。
6. 已有单接口用例：`{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/`。
7. 公共场景资产：`{pytest_auto_api_repo}/data/sceneBase/` 和 `{pytest_auto_api_repo}/powers/template/scene_base.md`。

缺少录制文件或用例文件时，不要生成最终场景 YAML。`.chls` 无法解析时，要求用户从 Charles 导出 `.har` 后重试。

本技能不负责从 PRD 或普通完整测试用例直接设计接口自动化用例。若只有完整测试用例，先用 `test-api-scenario-case-builder` 从 P0/P1 用例中收敛接口自动化场景用例 Markdown；若连普通测试用例都没有，先用 `test-design-workflow` / `test-scenario-matrix-builder` 生成普通测试用例或业务场景，再进入收敛。

## 资源引用

- 录制转换脚本：`scripts/export_recording_requests_json.py`。支持 `.har` 和 `.chls`，输出接口 JSON。
- 场景草稿脚本：`scripts/recording_to_scene_draft.py`。读取接口 JSON 和 pytest-auto-api 资产，输出候选步骤、`case_id` 候选、变量链路、断言候选和可选 YAML 骨架。
- 公共场景索引脚本：`scripts/index_scene_base.py`。实时扫描 `{pytest_auto_api_repo}/data/sceneBase/**/*.yaml`，输出可引用 `scene_id` 候选检索卡片，包括 `scope_hint`、`steps_card`、请求 URL、入参/导出变量、断言/SQL/硬编码等风险标记。
- 轻量门禁脚本：`scripts/validate_scene_yaml.py`。最终 YAML 生成后、运行前执行 P0/P1/P2 机械检查。
- 运行环境脚本：`scripts/runtime_env.py`。从 物料库 仓库执行；`doctor` 一次性探测 skill 脚本运行环境和 pytest-auto-api 场景运行环境，允许两边使用不同解释器，并按传入的 `--recording` / `-y` 输出录制转换命令或场景运行命令；`print-command` 输出可复制运行命令；`run-scene` 选择解释器并直接运行场景 YAML。
- 规则导航：`references/generation-rules.md`。先读此文件确认按需加载地图，再按当前阶段读取具体 reference。
- 录制和草稿规则：`references/recording-and-draft.md`。读取用例最小格式、录制转换、接口 JSON schema、去噪和 scene draft 规则。
- 资产映射规则：`references/mapping-assets.md`。读取目录选择、`case_id` / `scene_id`、公共场景索引 / 抽取和单接口桥接规则。
- YAML 编写规则：`references/yaml-authoring.md`。读取变量传递、SQL、断言分层和 `is_cover` 规则。
- 测试数据约定：`references/test-data-conventions.md`。涉及设备池、合同、审批、任务、库存、文件、归档、借阅等前置数据或并发敏感资源时读取。
- Review Gate 规则：`references/review-gate.md`。读取轻量门禁命令、P0/P1/P2 口径和处理规则。
- 运行调试规则：`references/run-debug-branch.md`。读取运行命令、报告路径、调试和分支扩展规则。
- 团队反馈沉淀规则：`references/retrospective-intake.md`。团队成员使用本技能后出现卡点、返工或失败时读取；只用于生成待评估反馈并写入 `artifacts/qa/retrospective/`，不直接修改正式规则。
- 最小示例：`references/examples.md`。首次使用或需要确认产物形态时读取。
- 场景模板：`assets/templates/scene-script-template.yaml`。生成最终 YAML 时按需复制适用片段，删除不适用示例。

## 输出

- 接口 JSON：临时中间产物，默认输出到录制文件同目录，命名为 `{record_stem}_{host_or_filter}_requests.json`。
- 场景草稿 JSON：临时中间产物，默认输出到接口 JSON 同目录，命名为 `{record_stem}_{host_or_filter}_scene_draft.json`。
- 可选 YAML 骨架：临时中间产物，默认输出到 scene draft 同目录，命名为 `{record_stem}_{host_or_filter}_scene_draft.draft.yaml`，仅作初稿参考，不直接视为最终可运行脚本。
- 场景 YAML：`{pytest_auto_api_repo}/data/scene/{dir_platform}/{module}/{scene_file}.yaml`。
- 若缺少单接口资产，先输出或更新 `{pytest_auto_api_repo}/data/api/{dir_platform}/{module}/{file_name}.yaml`。

本技能最终交付物只看 pytest-auto-api 仓库里的单接口 YAML 和场景 YAML；接口 JSON、scene draft 和 YAML 骨架只是生成过程中的临时文件，不作为 物料库 交付物维护。不要把最终脚本写入 物料库 仓库；物料库 只维护技能物料。

如果目标目录已有不同历史命名，以现有目录风格为准。

## 生成流程

### Step 1: 转换录制文件

- 先读取 `references/recording-and-draft.md`。
- 新电脑、跨同学电脑或不确定 Python 环境时，先调用 `scripts/runtime_env.py doctor` 做一次统一环境探测；确认 skill 脚本 Python 可运行后再转换录制文件。
- 调用 `scripts/export_recording_requests_json.py` 将 `.har` 或 `.chls` 转成接口 JSON。
- 默认过滤 host 中包含 `example.com` 的请求；用户给出精确 host 时按用户输入过滤。
- 去掉静态资源、`OPTIONS`、心跳、明显轮询和重复无效查询。
- 对 token、cookie、手机号、身份证等敏感值脱敏或改为运行时变量占位。
- 接口 JSON 应包含 `requestType`、`requestContentType`、`rawRequestBody`、`startedDateTime`、`pathSegments` 和 `suggestedName`，用于后续 YAML 生成和匹配。

### Step 2: 生成录制场景草稿

- 继续按 `references/recording-and-draft.md` 执行。
- 调用 `scripts/recording_to_scene_draft.py` 读取接口 JSON、现有单接口 YAML 和目录提示，生成 scene draft。
- 优先查看 `summary.include_steps`、`summary.review_steps`、`summary.case_id_conflicts`、`summary.strong_or_medium_variable_links`。
- `recommendation=include` 只能表示技术上适合进入初稿；最终是否保留仍以用例步骤和预期为准。
- `case_id_status=conflict`、`missing`、`weak_candidate` 的步骤不得直接写入最终 YAML，必须读候选真源 YAML 或补齐单接口。
- 弱变量链路只能作为排查线索，不得直接生成 `$cache{}` 依赖。

### Step 3: 对齐用例和接口链路

- 用接口自动化场景用例确定场景名称、前置条件、接口层业务步骤、可接口断言的预期结果、优先级和分支。
- 用接口 JSON 确定真实请求顺序、请求参数、响应结构和跨步骤依赖。
- 用 scene draft 降低接口筛选、`case_id` 初选、变量传递和断言候选的人工判断成本。
- 录制文件只作为接口事实来源；业务断言和分支范围以用例文件为准。

### Step 4: 补齐可编排资产

- 读取 `references/mapping-assets.md`。
- 先用 `scripts/index_scene_base.py` 扫描公共场景候选，审批、工作流、资管和服务等通用流程优先使用真实存在且适配的 `scene_id`；默认卡片输出用于快速筛选，`--json` 用于结构化确认字段。
- 选中公共场景前必须读取候选真源 YAML，确认 `scene_id` 是顶级 key，且入参、导出变量和副作用适配当前用例。
- 再扫描已有单接口 YAML，按 URL 精确匹配、归一化 URL、path 尾段、method 和 body 字段交集匹配录制接口到 `case_id`。
- 找不到可复用 `case_id`，或同 `method + url` 已有基础正向 case 但当前场景需要不同业务参数时，按 `references/mapping-assets.md` 的“单接口补齐桥接格式”把接口 JSON 单条 request 交给 `test-api-script-generation`，只补可供场景引用的正向单接口 case；同接口入参结构一致且只改参数值时用 `base` 继承，入参结构变化时写独立完整 case。
- 无法唯一判断的接口、参数、断言或目录，写 `# TODO: 人工确认`，不要硬编。

### Step 5: 生成主流程场景 YAML

- 读取 `references/yaml-authoring.md`。
- 涉及设备池、合同、审批、任务、库存、文件、归档、借阅等测试数据准备时，先读取 `references/test-data-conventions.md`。
- 使用 `assets/templates/scene-script-template.yaml`。
- 步骤之间通过 `set_cache_vars`、`export_vars` 和 `$cache{变量名}` 传递数据；需要预设设备 ID、设备编号等固定输入时，优先用 `set_cache_vars` 写入缓存，后续链路统一引用同一变量。
- SQL 只能依附在带 `case_id` 或 `scene_id` 的步骤上，不得成为单独步骤。
- 场景断言使用 `assert:`，禁止 `scene_assert:`。

### Step 6: 生成后轻量 Review Gate

- 读取 `references/review-gate.md`。
- 优先调用 `scripts/validate_scene_yaml.py {yaml文件}` 做机械检查，再由 AI 补充业务语义检查。
- P0 问题必须修复后才能运行，包括结构错误、缺少 `case_id/scene_id`、未定义 `$cache{}`、错误 `$steps[x]`、危险 SQL、原样消费脱敏值、直接采纳冲突 `case_id`。
- P1 问题默认应修复或写明理由，包括缺少 L1/L2 业务断言、变量链路断裂、SQL 未参与请求或断言、状态流转无后置验证、`is_cover: true` 覆盖风险。
- P2 只作为优化建议，不阻塞运行。

### Step 7: 运行并调试主流程

- 读取 `references/run-debug-branch.md`。
- 优先复用 Step 1 的 `runtime_env.py doctor` 探测结果；如果 Step 1 未传 `-y`、未输出 `Scene run command`，或环境变化，运行前重新执行带 YAML 的统一环境探测。
- 在 pytest-auto-api 项目内用 `python run.py --local -y {yaml文件}` 运行新增或更新的场景脚本。
- Review Gate P0 清零后默认必须运行场景；测试环境内通过接口创建合同、任务、审批、处置、借阅、归档等测试业务数据，是自动化调试的必要副作用，不得仅因会创建或消耗测试数据而跳过运行。
- 只需要复核或切换 pytest-auto-api 场景运行解释器时，再从 物料库 仓库执行 `runtime_env.py print-command` 获取推荐解释器和完整命令；需要脚本直接运行时执行 `runtime_env.py run-scene`。
- 优先查看 `{pytest_auto_api_repo}/report/html_*` 最新 HTML 报告，再结合失败日志和接口响应修正变量提取、等待时间、请求参数、断言和前置数据。
- 继续调试必须基于明确失败证据；如果失败来自测试数据、环境、公共资产或缺少接口依据，先说明证据和处理方向，不为了跑绿删除核心步骤、放宽断言或篡改业务结果。
- 主流程调通后，如果前置链路已成为可复用测试数据构造节点，按 `references/mapping-assets.md` 的“公共场景抽取规则”判断是否沉淀到 `data/sceneBase/`。

### Step 8: 扩展分支场景

- 继续按 `references/run-debug-branch.md` 执行。
- 以已调通主流程为模板，结合用例文件生成拒绝、撤回、异常、边界等分支。
- 分支必须来自用例；不涉及新接口的审批拒绝、审批驳回、审批撤回等分支可直接复用公共 `scene_id` 扩展。
- 分支涉及新接口且没有公共场景覆盖时，要求用户补充接口信息或录制信息；状态值、错误码、错误文案缺依据时标注 `# TODO: 人工确认`。

## 完成汇报

输出：

- 新增或更新的单接口 YAML、场景 YAML 路径。
- 如生成了接口 JSON、scene draft 或 YAML 骨架等临时中间产物，说明其路径和最终采纳 / 放弃的关键候选。
- 使用的 `case_id` / `scene_id` 清单。
- 轻量 Review Gate 结果：P0 是否清零、P1 是否修复或说明、P2 主要建议。
- 主流程运行结果和调试结论。
- 已扩展分支场景及仍需人工确认的项。
- 如果本次使用出现明显卡点、返工、运行失败、跨电脑环境问题、录制误分类、资产匹配返工或测试数据策略返工，读取 `references/retrospective-intake.md`，在 `artifacts/qa/retrospective/` 输出一份待评估反馈；不要在未评审时直接把个案写入正式规则。
