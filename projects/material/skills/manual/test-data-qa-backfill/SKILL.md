---
name: test-data-qa-backfill
description: 为 Web/Admin/H5/微前端页面补 data-qa 锚点并输出补点清单，同时检查测试数据、接口依赖、断言点和微前端宿主锚点是否满足 UI 自动化；默认不新增 data-qa-legacy。
---

# QA Data-QA 补点

## 工作目标

从 QA 执行路径反推页面需要的稳定定位点，输出可追溯补点清单，并在前端源码中只补测试定位属性和可诊断 `data-*` 属性。同步检查页面是否具备 AI 自动化测试所需的入口、账号、权限、数据准备、等待信号和断言契约。本 skill 内一律不改业务逻辑、接口参数、状态机、校验逻辑、权限逻辑、默认值或业务提交逻辑。

## 业务逻辑硬门禁

- 只允许新增或调整测试定位属性、可诊断 `data-*` 属性，以及无行为影响的 `dataQa` / `qaPrefix` 透传能力。
- 不得修改接口请求/响应字段、状态枚举、权限判断、表单校验、默认值、提交参数、流程流转、按钮可见/禁用条件、弹窗生命周期、路由跳转、数据加载、排序筛选或用户可见交互。
- 发现补点需要改业务逻辑才能完成时，立即停止本 skill 的代码落地，输出“业务变更待拆分”说明，并把变更转为单独开发、缺陷修复或组件能力任务。
- 评估已有锚点提交时，凡发现混入业务逻辑或可见交互改动，必须在结果中单独列为行为风险，不得把它归类为纯补点。

## 必读规则

- 先读目标仓库入口规则、子应用规则和页面开发规范。
- 本 skill 内的“锚点规则速查”和“必补覆盖面”就是补点规则源，不依赖外部 conventions 文件。
- 如果项目已有 `data-testid`、`data-cy` 或自定义选择器口径，先报告差异，再决定是否继续用 `data-qa`。
- 本 skill 只负责补锚点和自动化契约清单；编写和运行 Playwright 用例交给 `web-test-executor`。

## 推荐工具

先用脚本盘点目标范围：

```bash
python3 skills/manual/test-data-qa-backfill/scripts/scan_data_qa.py <前端路径> --format markdown
```

脚本用于发现 `data-qa`、`data-qa-legacy`、`dataQa`、`qaPrefix`、`getQaAttrs`、`getQaPopupClassName` 的现状、重复值、legacy 例外和常见覆盖信号。脚本结果只是输入证据，最终补点判断仍以测试路径和源码结构为准。

## 锚点规则速查

- 命名格式：`<domain>.<module>.<surface>.<scope>.<element>[.<part|action|state>]`。
- 页面或模块文件必须集中声明锚点前缀，例如 `const QA_ROOT = '<domain>.<module>[.<surface>]'`；页面内 `data-qa`、`dataQa`、`qaPrefix`、`getQaPopupClassName` 均基于 `QA_ROOT` 派生，禁止同一页面大量散落完整字符串 literal。
- 默认只补 `data-qa`，不要为从 0 到 1 的新 UI 自动化新增 `data-qa-legacy`。
- 禁止使用中文、展示文案、数组下标、随机 id、临时接口 id、时间戳、视觉 class 或 DOM 层级作为长期锚点主体。
- 跨项目复用时只替换业务域、模块和页面前缀，后缀语义保持一致。
- 搜索区提交按钮可用 `.search.submit`；Modal/Drawer 主按钮统一用 `.ok`/`.cancel`；业务提交动作用 `.submit-approval` 等具体语义。

| 场景 | 推荐后缀 |
| ---- | -------- |
| 页面根 | `.page` |
| 搜索区 | `.search-card`、`.search.form`、`.search.keyword`、`.search.status`、`.search.type`、`.search.date-range`、`.search.submit`、`.search.reset` |
| 表格/明细表 | `.table`、`.table.wrapper`、`.table.toolbar`、`.table.row`、`.cell.<field>`、`.add-row`、`.row.delete` |
| 行操作 | `.row.detail`、`.row.copy-*`、`.row.edit`、`.row.delete`、`.row.archive`、`.row.*` |
| Modal/Drawer | `.modal.<name>.root`、`.drawer.<name>.root`、`.title`、`.body`、`.footer`、`.ok`、`.cancel` |
| 表单字段 | `.form.<field>`、`.form.<field>.input`、`.form.<field>.select`、`.form.<field>.picker`、`.form.<field>.radio`、`.form.<field>.cascader` |
| 详情/断言 | `.field.<field>`、`.field.<field>.label`、`.field.<field>.value`、`.task-no`、`.contract-no`、`.status`、`.source`、`.steps` |
| 分区/记录 | `.section.<name>`、`.tab.<name>`、`.minutes.item`、`.minutes.empty`、`.note` |
| 上传/附件 | `.upload.root`、`.upload.input`、`.upload.trigger`、`.upload.button`、`.upload.list`、`.upload.item`、`.upload.file-name`、`.upload.status`、`.upload.remove`、`.files.row.view` |
| 字段附属操作 | `.copy-*`、`.link`、`.view`、`.open-origin`、`.map-open` |
| 表格列设置 | `.column-setting.trigger`、`.column-setting.panel`、`.column-setting.header`、`.column-setting.title`、`.column-setting.reset`、`.column-setting.list`、`.column-setting.item` |

## 执行流程

除非用户明确要求只做审计不改代码，否则按以下顺序执行：

1. 锁定目标：确认目标页面/模块源码路径、目标分支、页面 URL/路由、PRD/测试用例，以及页面、弹窗、抽屉、上传等补点范围。
2. 读取规范：按“必读规则”加载目标仓库规范、页面开发规范和现有测试 helper；如已有 `data-testid`、`data-cy` 或自定义选择器口径，先报告差异。
3. 基线扫描：先运行 `python3 skills/manual/test-data-qa-backfill/scripts/scan_data_qa.py <目标页面或模块路径> --format markdown` 盘点现状；脚本不可用时使用 `rg "data-qa|data-testid|data-cy|dataQa|qaPrefix"`。
4. 提取路径：按用例或页面对象拆出列表、搜索、表格、表单、详情、弹窗、抽屉、上传、下载、地图、审批、状态流转和行操作。
5. 分级补点：按 P0/P1/P2 规则补点，先补 P0/P1，再补 P2；优先给真实可交互控件和可断言业务字段加点，必要时给容器补辅助点。
6. Portal 处理：Modal、Drawer、Select、DatePicker、Cascader、Dropdown、Popover、Popconfirm 等 AntD portal 优先使用项目统一 helper 或组件透传能力补根节点；业务自动化脚本不得直接依赖 `.ant-*` 选择器。
7. 代码落地：保持改动小而稳定；默认只新增 `data-qa` 或可诊断 `data-*` 属性，不为从 0 到 1 的新 UI 自动化新增 `data-qa-legacy`。组件不支持透传时，优先增加可选 `dataQa` 或 `qaPrefix` prop。页面内先声明 `QA_ROOT`，所有页面级点位从该前缀派生；公共组件内部只从传入的 `dataQa` 或 `qaPrefix` 派生子点位。
8. 契约检查：确认路由、菜单、账号/角色、权限矩阵、测试数据准备/清理、接口依赖、等待信号和断言点是否可获得。
9. 回归验证：补完后重新运行第 3 步扫描，确认新增锚点可被发现；再运行目标前端项目允许的格式化、lint 或类型检查，不能运行时说明原因。
10. 输出结果：说明补点清单、改动文件、验证命令、未覆盖点和原因。

## 分级规则

- P0：主流程必须点。页面根、搜索提交/重置、新增入口、保存/提交/确认/取消、关键必填字段、表格行详情、状态流转按钮、弹窗/抽屉根和 footer、提交后状态断言字段。
- P1：高频和断言增强点。筛选字段、分页表格行属性、编辑/删除/作废/归档/用印/审批详情、只读详情字段、上传/下载入口、表格行内单元格、审批和状态标签。
- P2：辅助体验点。说明弹窗、模板卡、弱交互展示、空态、非关键说明文本、辅助统计。

## 必补覆盖面

- 页面入口：页面根节点、路由级根节点或微前端页面容器必须有稳定 `data-qa`。
- 搜索筛选：每个 P0/P1 筛选项补 Form.Item 和真实控件；提交、重置、展开更多筛选单独补点。
- 表格列表：表格容器、行、关键列值、状态标签、行操作、分页和列设置入口需要可定位；行上补 `data-row-key` 或业务号/状态等稳定属性。
- 明细表格：可编辑明细表补 `.table`、`.row`、`.cell.<field>`、`.add-row`、`.row.delete`，导入导出场景补 `.download-template`、`.open-import`、`.export`。
- 表单控件：字段外层和真实输入控件都要能定位；Select、DatePicker、Cascader、TreeSelect、Radio、Checkbox、Switch 等不能只补 Form.Item。
- 弹窗抽屉：根、标题、描述、关键业务号、body/form、footer、确认、取消、关闭、二次确认都要可定位；脚本应能限定在当前可见弹窗/抽屉内操作。
- 上传附件：上传组件必须能定位真实触发区、file input 或 dragger、提示、列表、文件名、状态、删除按钮；只读附件和预览要补查看/打开原文件/文件名。
- Portal 浮层：Select 下拉、日期面板、Dropdown、Popover、Popconfirm、Tooltip、Message、Notification 等优先通过 popup/root class 或项目 helper 补可识别根。
- 公共组件：表格、上传、列设置、业务选择器、弹窗封装等复用组件必须支持 `dataQa` 或 `qaPrefix` 透传，并由组件内部派生稳定子点位。
- 微前端：宿主、路由容器和子应用容器需要宿主级锚点与可诊断属性；子应用业务页仍必须有自己的 `.page` 根。

## 自动化契约

只补 `data-qa` 不能保证 AI 自动化顺利执行。评估提测页面时，同步检查以下契约，缺失则输出为待补项：

- 页面元数据：路由、菜单路径、页面根 `data-qa`、所属子应用、是否 iframe/微前端、入口权限和环境地址。
- 角色权限：P0/P1 流程需要的账号、角色、权限码、按钮可见条件、跨角色审批或流转顺序。
- 测试数据：主流程需要的数据前置、唯一业务号规则、可复用 fixture、接口造数方式、清理/回滚方式和禁用真实生产数据的约束。
- 流程状态：每个状态流转的起始状态、触发动作、成功断言、失败断言和回退路径。
- 接口依赖：关键列表查询、详情查询、保存、提交、审批、上传、下载接口的可观察请求，必要时记录接口别名或 URL 关键片段。
- 等待策略：页面加载完成、表格刷新、弹窗打开关闭、上传完成、审批完成、异步状态回写等等待信号。
- 断言地图：每条 P0/P1 用例至少有一个 UI 断言点；只适合接口断言的场景要写明原因。
- 提测门禁：新增或改动的 P0/P1 交互控件必须有定位点；建议接入静态扫描，拦截新增按钮、输入框、弹窗 footer、表格行操作无 `data-qa` 的情况。

## 输出清单

补点清单至少包含：

| 页面 | 源码位置 | 优先级 | 测试路径 | 建议/已补 data-qa | 断言用途 | 状态/备注 |
| ---- | -------- | ------ | -------- | ----------------- | -------- | --------- |

状态建议使用：`已补`、`已有`、`待补`、`组件能力待补`、`legacy 例外`、`不建议补`。

自动化契约缺口清单建议包含：

| 页面 | 缺口类型 | 影响用例 | 缺失内容 | 建议补充 | 状态/备注 |
| ---- | -------- | -------- | -------- | -------- | --------- |

缺口类型建议使用：`页面元数据`、`权限账号`、`测试数据`、`清理回滚`、`接口依赖`、`等待策略`、`断言点`、`静态门禁`。

## 验收规则

- 补点后扫描源码，确认新增锚点能被 `scan_data_qa.py`、inventory 或等价扫描脚本发现。
- UI 自动化脚本不得编造不存在的 `data-qa`；缺锚点时回业务仓补点。
- Playwright 业务 spec 不直接写 AntD portal 的 `.ant-modal`、`.ant-drawer`、`.ant-select-*`、`.ant-picker-*` 选择器；统一走测试工程 helper。
- 锚点变更必须覆盖页面根、搜索、表格、行操作、弹层根、弹层按钮、关键表单字段、上传和跨微前端容器。
- 默认不得新增 `data-qa-legacy`；如用户明确要求 legacy 例外，必须说明对应新 `data-qa`、保留原因和清理条件。

## 禁止项

- 不为了补定位改业务逻辑、接口字段、状态枚举、审批流、权限判断或默认值。
- 不为了补定位新增可见交互、改变按钮禁用条件、改变弹窗生命周期、替换组件渲染结构或重排用户可感知 UI；确需补公共组件能力时，必须标记为“组件能力待补/有行为风险”并单独说明。
- 不把定位只补在太外层容器而漏掉真实按钮/输入框。
- 不依赖可变文案、CSS 类、DOM 层级、表格列序号或数组下标完成 P0/P1 自动化定位。
- 不把随机 ID、后端临时主键、时间戳或运行时生成 class 放进 `data-qa`。
- 不在从 0 到 1 的新 UI 自动化里新增 legacy 包袱；只有用户明确要求兼容旧脚本时才使用 `data-qa-legacy`。
- 不在同一页面混用 `QA_ROOT` 派生和大量手写完整锚点；历史页面补点时先沿用或收敛到单一前缀声明方式，避免同一模块形成两套书写风格。
- 不让公共组件把内部结构锚点责任转嫁给每个业务页面重复手写。
- 不假设按钮可见就等于权限正确；涉及角色流转时必须明确账号和权限前置。
- 不让 UI 自动化依赖手工预置脏数据；P0/P1 应有可重复造数和清理方案。
- 不跨弹窗/抽屉全局定位同名按钮；必须能 scope 到当前可见容器。
- 不回退用户或其他 agent 已有改动。
