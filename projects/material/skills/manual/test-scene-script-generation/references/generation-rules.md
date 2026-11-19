# 录制驱动场景 YAML 生成规则导航

本文件只保留执行导航和全局不变量。具体规则按任务阶段加载对应 reference，避免一次性读取过多上下文。

## 全局不变量

- 最终场景脚本和单接口脚本写入 pytest-auto-api 外部仓库，不写入 物料库 仓库。
- pytest-auto-api 仓库定位顺序：用户指定路径、`PYTEST_AUTO_API_REPO` 环境变量、当前工作区相邻目录中包含 `data/api` 的仓库。
- 下文统一用 `{pytest_auto_api_repo}` 表示该外部仓库根目录。
- 录制文件只能证明真实页面调用了哪些接口，不能单独证明业务预期。
- 接口自动化场景用例文件是场景边界、分支范围和断言依据的最高优先级输入。
- 不确定 `case_id`、`scene_id`、状态值、错误码、错误文案、入参来源时，标注 `# TODO: 人工确认`，不要硬编。
- 录制 JSON 中的 `<redacted>`、`<redacted_token>`、`<redacted_phone>`、`<redacted_id_card>`、`<phone>`、`<id_card>` 只能作为字段线索，最终 YAML 不得原样消费。
- 场景 YAML 只能使用 `assert:`，禁止 `scene_assert:`。
- SQL 不能作为单独步骤，必须依附在带 `case_id` 或 `scene_id` 的步骤上。

## 按需加载地图

| 阶段 | 读取文件 | 何时读取 |
| --- | --- | --- |
| 录制转换、用例最小格式、scene draft | `references/recording-and-draft.md` | 收到 `.har` / `.chls`、接口 JSON 或 Markdown 用例时 |
| 目录、`case_id` / `scene_id`、公共场景、单接口桥接 | `references/mapping-assets.md` | 需要选择输出目录、匹配单接口、引用或抽取公共场景时 |
| YAML 编写、变量传递、SQL、断言分层 | `references/yaml-authoring.md` | 开始写最终场景 YAML 或修改断言 / SQL / `$cache{}` 时 |
| 测试数据构造约定 | `references/test-data-conventions.md` | 涉及设备池、合同、审批、任务、库存、文件、归档、借阅等前置数据或并发敏感资源时 |
| 生成后轻量门禁 | `references/review-gate.md` | 最终 YAML 生成后、运行前 |
| 运行调试和分支扩展 | `references/run-debug-branch.md` | 需要运行 `python run.py --local -y`、看报告、调试或扩展分支时 |
| 团队反馈沉淀 | `references/retrospective-intake.md` | 使用本技能后出现卡点、返工、失败或用户要求沉淀经验时；反馈文件写入 `artifacts/qa/retrospective/` |
| 最小端到端示例 | `references/examples.md` | 首次使用本 skill、需要确认产物形态或命令顺序时 |

## 输入优先级

1. 接口自动化场景用例 Markdown：负责场景边界、步骤、分支、预期结果和断言依据。
2. 录制场景草稿：负责请求去噪建议、主链路候选、`case_id` 候选、变量链路和断言候选。
3. 录制接口 JSON：负责真实接口顺序、请求参数、响应结构和跨接口数据依赖。
4. 已有单接口 YAML：负责可复用 `case_id`。
5. 公共场景资产：负责可复用 `scene_id`。

## 推荐工作流

0. 新电脑、跨同学电脑或环境不确定时，先执行 `runtime_env.py doctor`，确认 skill 脚本 Python 和 pytest-auto-api 场景 Python。
1. 读取 `recording-and-draft.md`，把 `.har` / `.chls` 转成接口 JSON，再生成 scene draft。
2. 读取 `mapping-assets.md`，根据 scene draft、真源单接口 YAML 和公共场景索引确定可编排资产。
3. 读取 `yaml-authoring.md`，涉及测试数据准备时同时读取 `test-data-conventions.md`，生成主流程场景 YAML。
4. 读取 `review-gate.md`，执行轻量 Review Gate；P0 未清零不得运行。
5. 读取 `run-debug-branch.md`，运行主流程、看报告、调试到通过，再扩展用例明确要求的分支。

## 完成汇报口径

- 新增或更新的单接口 YAML、场景 YAML 路径；如生成了接口 JSON、scene draft 或 YAML 骨架等临时中间产物，说明其路径和关键采纳结果。
- 使用的 `case_id` / `scene_id` 清单。
- 轻量 Review Gate 结果：P0 是否清零、P1 是否修复或说明、P2 主要建议。
- 主流程运行结果和调试结论。
- 已扩展分支场景和仍需人工确认的项。
- 如触发团队反馈沉淀，按 `retrospective-intake.md` 在 `artifacts/qa/retrospective/` 输出待评估反馈；反馈不等于直接修改正式 reference 或脚本。
