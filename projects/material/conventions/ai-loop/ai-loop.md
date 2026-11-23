# AI Loop 流程节点

## 定位

AI Loop 是一条**软件交付参考工作流**：每个阶段由入口门禁、执行、出口门禁三个节点 Skill 组成，按顺序推进，产出固定 Artifact，并写入交接物。节点 Skill 位于 `skills/ai-loop/`。

它不是所有领域都必须使用的唯一流程。通用工作流引擎见 `projects/flow-service/`；其他领域可以替换节点、Skill 和产物，复用同一套 Flow/Node/Handoff 契约。

节点 Skill 只负责编排：准备输入、按 `pipeline.yaml` 调用原子能力、聚合结论、写交接物。具体检查规则由 `skills/ai-loop/ai-loop-*/` 下的原子能力承担。

本文件只定义节点顺序、契约和审计要求。编排契约见 `conventions/ai-loop/ai-loop-skill-contract.md`；各节点的检查项以对应原子能力 `SKILL.md` 为准。

## 执行边界

技术栈相关检查（前端 UI、符号解析、静态检查适配器、部署清单、Git 分支）不是所有工作流的必选项：在 pipeline 中用 `optional: true` + `when` 声明，由任务上下文决定是否执行。

AI Loop 只在代码与文档层面工作，不承担工程运行职责：

- 不安装依赖，不新增或修改锁文件与依赖清单。
- 不执行 lint、类型检查、构建、测试、代码生成等需要工程可运行的命令。
- 不启动工程或服务，不占用运行端口。
- 目标仓库自带的“环境准备 / 运行 / 校验”说明只用于代码定位与阅读，不得据此触发命令。
- 节点结论依据静态证据：变更清单、PRD、交接产物、源码审阅，以及可选的静态检查结果；缺少命令执行结果不构成拒绝理由。

## 可选静态检查

`dev-out` 与 `test-out` 可以调用 `ai-loop-check-static`：默认只做技术栈无关的静态检查（如冲突标记），语言专用检查通过 `args.adapter` 接入。示例适配器见 `ai-loop-check-static/adapters/`；其他技术栈实现自己的适配器，或声明 `not_applicable`。

可选的静态检查只能只读源码，不得安装依赖、执行构建或启动服务。是否启用由任务上下文决定，不是所有工作流的硬依赖。

## 任务上下文

- 任务描述是需求线索，不是范围约束；实现边界以 PRD 的业务意图和代码事实为准。
- 任务描述可能附带上游元数据；这些字段只作参考，不构成验收依据，也不得用于阻断节点。
- 节点不得因上游元数据与实际实现不一致而输出 `MISSING_CONTEXT` 或 `rejected`。

## 仓库范围

- 仓库分 `change` 与 `reference` 两类：前者进入变更与发布范围，后者只读、不进入变更范围。
- 执行节点发现关键链路依赖仓库未挂载时，只在 handoff 的 `outputs.missing_repositories` 上报，不自行复制仓库，不直接扩大变更范围。
- 运行时是否补仓、如何补仓由调用方决定；物料库只定义上报契约。

## 验证分类

PRD 验收标准应标记 `verification_class`：

- `static_code`：可通过源码、配置、迁移脚本或接口契约静态证明。
- `runtime_artifact`：依赖外部运行后生成的产物。
- `manual_business`：需要业务人员判断。
- `runtime_device`：需要真机或真实设备环境。

完整契约见 `conventions/ai-loop/ai-loop-verification.md`。

## 行为入口覆盖

需求命中日志、审计、埋点、通知、状态同步、权限、校验、防重、统计、缓存、索引等跨入口行为时，执行入口覆盖检查：

- 先定位最终消费点，再反向搜索调用方。
- 在 handoff 的 `outputs.entry_point_coverage` 输出结论。
- 不适用时写 `not_applicable` 和原因，不能只写“无”。

完整契约见 `conventions/shared/entry-point-coverage.md`。

## 节点顺序

```text
pm-in -> pm-do -> pm-out          PRD 阶段
  -> dev-in -> dev-do -> dev-out       开发阶段
  -> test-in -> test-do -> test-out    测试阶段
```

| 阶段 | 入口门禁 | 执行 | 出口门禁 | 主要产物 |
| --- | --- | --- | --- | --- |
| PRD | `pm-in` | `pm-do` | `pm-out` | `artifacts/prd.md`、`artifacts/prd-handoff.json` |
| 开发 | `dev-in` | `dev-do` | `dev-out` | `artifacts/development-handoff.json`、`artifacts/deployment-checklist.md` |
| 测试 | `test-in` | `test-do` | `test-out` | `artifacts/testing-report.md`、`artifacts/testing-handoff.json` |

## 节点契约

- 入口门禁 `passed` 后才进入执行节点；不通过时停止。
- 执行节点只产出本阶段 Artifact，不替下一阶段判断。
- 出口门禁检查本阶段产物，并把结论写入审计文件。
- 部署清单固定为 `artifacts/deployment-checklist.md`：`dev-out` 生成初稿，`test-do` 补充，`test-out` 校验；没有部署动作时保留文件并写“本次无需额外部署操作”。
- 审计结果只使用 `passed`、`rejected` 或 `error`。有条件通过仍写 `passed`，并可带 `verification_status=conditional_pass`。

## 审计协议

- 正式交接物由节点 `scripts/write_audit.py` 调用公共写入器生成：`artifacts/<node>-handoff.json` 与 `.md`。
- 必填字段：`schema_version`、`task_id`、`skill_run_id`、`node_id`、`skill_id`、`result`。
- 原子能力的步骤结果落在 `.ai-runtime/<skill_run_id>/steps/<step-id>.json`，不进入 `artifacts/`。
- 节点 Skill 不手写交接物；`ai-loop-write-handoff` 负责聚合步骤结论并调用 wrapper。
- 节点 wrapper 固化本节点的 `node_id` 与 `skill_id`。

## 调度

节点由上层运行时按上表顺序调用。本仓只维护节点契约与审计协议，不包含调度器实现。

`projects/flow-service/` 提供一个通用节点引擎参考：节点 `product / development / test / archive`，`in/do/out` 分别映射 `pm-* / dev-* / test-*`。

运行时在初始化工作区时复制 `skills/ai-loop/` 下含 `SKILL.md` 的全部目录，并原样复制 `skills/shared/` 下的审查 Skill。

## 修改规则

- 新增或删除节点时，同步更新本文件的节点顺序表、`skills/ai-loop/AGENTS.md` 的节点清单和 `audit-writer/SKILL.md` 的节点数量描述。
- 检查项、阈值和判定细节只改对应原子能力，不在节点 `SKILL.md` 和本文件复制。
- 新增原子能力后，更新引用它的节点 `pipeline.yaml`，并运行 `python3 skills/ai-loop/audit-writer/scripts/validate_pipeline.py`。
- 已有错误码字符串不得改名。
