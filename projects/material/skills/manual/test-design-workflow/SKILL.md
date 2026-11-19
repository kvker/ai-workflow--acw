---
name: test-design-workflow
description: 用于总控 QA 测试设计工作流，支持测试用例智能体一次输入 PRD/原型/截图/需求描述，内部串联需求分析、功能模块拆分、功能用例、场景用例，并在最终分析统计文档中收口覆盖度统计和 XMind 格式完整功能测试用例。
---

# QA 测试用例生成总控工作流

## 目标

本 skill 是 `测试用例智能体 / QA Testcase Agent` 的默认总入口，只负责编排、路由、阶段交接和最终检查建议，不复制各阶段细则。

完整链路默认输出：

- `artifacts/qa/测试设计分析统计-{需求名}.md`
- `artifacts/qa/完整功能测试用例-{需求名}_xmind.md`

智能体模式不落盘 `phase*.md` 阶段文件；阶段结果只作为内部分析结构汇入最终两个文件。

## Reference Loading Contract

总控启动后必须读取：

- `references/qa-testcase-hard-gate.md`：PRD 全量清单、逐项反查、fail-close
- `references/qa-requirement-breakdown-rules.md`：Phase1 功能清单、叶子需求、页面对象和字段范围
- `references/qa-coverage-reconciliation.md`：覆盖统计、对账表、风险与结论
- `references/qa-self-check.md`：最终自检与反向验收方法

进入 Phase2 前必须读取：

- `references/qa-field-case-rules.md`：表单、列表、详情字段用例细则

汇总最终 XMind 前必须读取：

- `references/qa-xmind-format.md`：最终 `_xmind.md` 层级和云效导入格式

当被测对象是智能体、AI 助手、RAG 问答、工具调用 Agent 或自动化工作流 Agent 时，按需读取：

- `references/qa-agent-test-coverage-playbook.md`：Agent 类测试覆盖参考

## 阶段编排

| Phase | 子 skill | 责任 |
| --- | --- | --- |
| Phase1 | `$test-function-module-breakdown` | 提取功能清单基线、PRD 叶子需求清单、页面对象、字段范围和 PRD 全量清单草稿 |
| Phase2 | `$test-function-testcase-design` | 生成功能用例，逐字段 / 逐按钮 / 逐规则展开，并建立步骤级追溯 |
| Phase3/4 | `$test-scenario-matrix-builder` | 生成主流程、分支、异常、边界、状态机和审批场景用例 |
| Final | 本 skill + `references/qa-self-check.md` | 汇总最终两个文件，执行 PRD 全量清单对账和 fail-close |

若用户只要求单阶段产物，可直接进入对应子 skill；若用户要求自动化脚本、pytest-auto-api、YAML、步骤接口映射，停止本 workflow 并直接进入对应自动化阶段 skill。

## 输入权威

- PRD 是验收真相源。
- 接口文档、API 清单、curl、接口文档平台、前后端技术文档只能作为实现参照和风险识别输入。
- PRD 与接口冲突时，最终用例按 PRD 写，差异进入红色 `风险与待确认项`。
- 只有 PRD 本身缺失、矛盾或用户明确要求确认时，才把 PRD 条目标为 `待确认`。

## AI 必做步骤

本 workflow 不是自由写作用例，而是把 PRD 清单编译成 XMind。每轮必须按以下闭环执行：

1. `冻结清单`：先建立 `PRD 全量清单`，每项保留类型、端别、页面对象、字段 / 按钮 / 分支名称、PRD 位置和应生成的 XMind 标题。
2. `PRD Diff`：进入 Phase2 前，用 PRD 原文反向对账冻结清单，章节、表格行、流程图边、按钮入口、字段行、状态迁移均必须映射或说明原因。
3. `搭骨架`：写最终 XMind 前，先在内部规划业务模块、端别、页面对象、字段节点、按钮节点和场景节点；PRD 字段表中的每个字段都必须有单字段专属标题或单字段专属 case。
4. `填用例`：只能在已规划的字段 / 按钮 / 分支节点下写步骤和预期；禁止用字段组 case 代替多个字段，禁止用按钮组 case 代替多个按钮。
5. `反向对账`：最终输出前，用冻结清单逐项反查 XMind 标题、`步骤N：` 和对应 `预期：`；只在步骤或预期里顺带提到字段名不算覆盖。
6. `补齐迭代`：存在任一未覆盖项时，必须先回到用例填充阶段补写缺失节点，再重新执行反向对账。
7. `失败优先`：只有补齐迭代后仍因 PRD 缺失 / 矛盾 / 上下文不足 / 本轮篇幅或能力边界无法补齐时，才允许 fail-close；不得压缩尾部模块或虚高统计。

多 PRD / 多模块时，上述闭环逐模块重复执行；不能首模块细、后续模块粗。

## 完整链路步骤

1. 读取输入，识别需求范围、端别、角色、页面、流程、字段、状态、枚举、附件和来源链路。
2. Phase1：按 `qa-requirement-breakdown-rules.md` 提取 `功能清单基线`；拆 `PRD 叶子需求清单`；归类成功能模块、页面对象、字段覆盖范围和 `PRD 全量清单草稿`；执行 `PRD 原文 Diff 对账`。
3. 建立 `PRD 全量清单`：功能清单、表单字段、列表字段、详情字段、状态 / 流程分支。
4. Phase2：按功能清单、叶子需求和 PRD 全量清单生成功能用例；字段规则按 `qa-field-case-rules.md` 执行。
5. Phase3/4：按流程图、状态机、审批、自动任务、异常和边界分支生成场景用例。
6. Final：按 `qa-testcase-hard-gate.md` 逐项反查 PRD 全量清单到具体用例标题、步骤和预期。
7. 按 `qa-coverage-reconciliation.md` 输出分析统计文档。
8. 汇总功能和场景用例，按 `qa-xmind-format.md` 统一分配或沿用用例编号，输出最终 `_xmind.md`。
9. 按 `references/qa-self-check.md` 做最终自检；存在未覆盖项时先补齐并重跑自检，仍无法补齐时输出未覆盖清单。

## 检查建议

- 未建立 `PRD 全量清单` 时，建议先补齐再写最终 XMind；是否继续由执行人决定。
- 未完成 PRD 原文 Diff 对账，或 Diff 仍存在未处理的 `需补拆` 条目时，建议先补齐再进入 Phase2；是否继续由执行人决定。
- 未逐项反查到具体用例标题、`步骤N：` 和对应 `预期：` 时，先列出未覆盖项，再由执行人决定是否声明覆盖完成。
- 任一已确认 PRD 清单项未覆盖时，先列出未覆盖清单和建议；是否继续由执行人决定。
- 覆盖统计必须来自逐项反查，不能手工虚高。
- 按 `qa-xmind-format.md` 核对每条用例的标题编号，发现缺号、格式错误或重号时先修复。

未覆盖清单固定文案：

```text
本轮测试用例仍有未覆盖项；以下条目建议先补齐，是否作为最终版由执行人决定。
```

## 分析统计要求

`测试设计分析统计-{需求名}.md` 固定结构：

```markdown
# 测试设计分析统计-{需求名}

## 1. 输入与范围
## 2. 覆盖度分析
## 3. <font color="red">风险与待确认项</font>
## 4. 最终输出索引
## 5. 覆盖度明细
```

覆盖度分析只放摘要结论；所有长表放到 `覆盖度明细`。必备明细表见 `references/qa-coverage-reconciliation.md`。

## 最终 XMind 要求

- 页面型模块按 `业务模块 -> 端别/页面对象子模块 -> 验证分组 -> 用例` 组织。
- 页面对象子模块优先使用 `PC新增/编辑表单`、`PC列表`、`H5列表`、`PC详情`、`H5详情`、`弹窗`、`卡片`、`审批区块`。
- 用例标题下必须使用列表字面格式：`- pc：` 和 `- 步骤N：` 同级且分开。
- 每个 `- 步骤N：` 必须紧跟且只跟 1 个缩进子节点 `  - 预期：`。
- 前置条件节点固定为 `- pc：`，端别按 `qa-xmind-format.md` 在内容开头声明。
- 详细格式见 `references/qa-xmind-format.md`。

## 阶段交接

- 进入 Phase2 前，必须已有功能模块清单、`功能清单基线`、`PRD 叶子需求清单`、字段覆盖范围索引、`PRD 全量清单` 和 PRD 原文 Diff 对账结果。
- 进入 Phase3/4 前，应尽量引用 Phase2 功能用例和追溯关系。
- 缺少非阻塞信息时，用 `TODO: 人工确认` 标注；缺少阻塞信息时，先输出缺口和下一步，不编造产物。
- 单阶段调用时，沿用子 skill 的输出命名；测试用例智能体完整链路只落最终两个文件。

## 输出落位

- 测试用例智能体最终分析统计：`artifacts/qa/测试设计分析统计-{需求名}.md`
- 测试用例智能体最终完整用例：`artifacts/qa/完整功能测试用例-{需求名}_xmind.md`
- 单阶段子 skill 调用：按子 skill 自身输出规则落位

## 完成后

- 按 `references/qa-self-check.md` 执行最终自检。
- 若用户继续要求自动化测试资产，直接进入对应自动化阶段 skill。
