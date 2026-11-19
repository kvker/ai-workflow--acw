# 团队反馈沉淀规则

本文件用于团队成员使用 `test-scene-script-generation` 后沉淀可复用反馈。它只定义反馈触发、模板和准入规则；不要在这里长期堆放一次性复盘案例。

## 输出位置

触发反馈沉淀时，在 物料库 仓库写入：

```text
artifacts/qa/retrospective/{YYYYMMDD}_{module_or_scene_slug}_retrospective.md
```

命名规则：

- `{YYYYMMDD}` 使用当天日期。
- `{module_or_scene_slug}` 使用业务模块或场景组的英文 / 拼音 / 下划线 slug。
- 如果同一天同模块已有反馈文件，追加短后缀，例如 `_02`。
- 不触发沉淀时，不创建该目录或文件。
- 不要把一次性反馈文件写入 `skills/manual/test-scene-script-generation/references/`。

## 触发条件

出现以下任一情况时，生成待评估反馈：

- 运行失败并通过调试修复。
- 同类 YAML、`case_id`、`scene_id`、断言或变量问题重复出现。
- 跨电脑环境、Python 版本、虚拟环境或运行命令问题影响使用。
- 录制接口被误分类，导致核心接口漏入、噪声接口误入或环境预检查阻断主链路。
- 公共场景、单接口资产、目录、token、测试数据准备或 SQL 策略发生返工。
- 用户明确指出技能行为不符合预期，或要求把经验沉淀到技能。

任务顺利完成且没有可复用问题时，不需要生成反馈。

## 反馈模板

```markdown
## {业务模块 / 场景组} 使用反馈

- 使用日期：{YYYY-MM-DD}
- 使用人 / 环境：{可选；不要写账号、token、手机号等敏感信息}
- 目标仓库：{pytest-auto-api 仓库路径或项目名}
- 输入材料：{HAR/CHLS、接口自动化场景用例、已有公共场景/单接口资产}
- 目标产物：{场景 YAML、单接口 YAML、公共场景}

### 问题摘要

- 卡点：{一句话描述}
- 影响：{运行失败 / 返工 / 误断言 / 数据风险 / 效率问题}
- 证据：{报告路径、错误信息、失败接口、门禁输出或最小现象}
- 临时处理：{本次如何解决}

### 是否可沉淀

- 是否重复出现：{是/否/未知}
- 是否能通过规则避免：{是/否}
- 是否能通过脚本门禁检查：{是/否}
- 建议沉淀位置：{SKILL.md / recording-and-draft.md / mapping-assets.md / yaml-authoring.md / test-data-conventions.md / review-gate.md / run-debug-branch.md / validate_scene_yaml.py / 其他}
- 建议动作：{新增规则 / 改脚本 / 加模板 / 不沉淀，仅记录}
```

## 沉淀准入

满足以下任一条件，才建议进入正式规则、门禁或脚本：

- 同类问题已出现 2 次以上。
- 会导致脚本运行失败、误引用资产、误断言、数据污染或跳过必要调试。
- 能用明确规则、模板或机械门禁稳定避免。
- 影响多人本地使用或跨平台使用。
- 与现有规则冲突，需要统一口径。

不建议沉淀：

- 单次环境服务不可用、依赖系统挂起或测试账号缓存失效。
- 某个业务枚举、接口字段或测试数据的临时变化。
- 个人电脑路径、一次性命令、聊天过程、临时调试描述。
- 只能靠人工业务判断、无法抽象为规则或脚本的问题。

## 沉淀位置

- 主流程入口、阶段路由或完成汇报要求：更新 `SKILL.md`。
- 录制转换、接口 JSON、scene draft、接口去噪：更新 `recording-and-draft.md` 或 `recording_to_scene_draft.py`。
- 目录、`case_id` / `scene_id`、公共场景、单接口桥接：更新 `mapping-assets.md`。
- YAML 变量、SQL、断言、`is_cover`：更新 `yaml-authoring.md`。
- 测试数据、设备池、合同、审批、任务、库存、文件、归档、借阅：更新 `test-data-conventions.md`。
- 运行命令、报告查看、调试节奏、分支扩展：更新 `run-debug-branch.md`。
- 能机械检查的问题：优先更新 `validate_scene_yaml.py`，并同步 `review-gate.md`。

## 处理原则

- 反馈可以触发技能优化评估，但不能自动修改正式规则。
- 正式规则只写稳定结论，不写对话过程、个案流水或个人经验描述。
- 同一事实只沉淀到一个正式位置；其他文件只做导航引用。
- 如果反馈暴露的是单接口技能问题，转入 `test-api-script-generation` 处理，不在本技能重复维护。
