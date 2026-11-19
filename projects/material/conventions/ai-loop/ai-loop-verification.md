# AI Loop 仓库范围与验证分类

## 定位

本文定义 AI Loop 的两类稳定契约：

1. 关键链路依赖仓库未挂载时，AI 如何上报，运行时如何受控补仓。
2. 白盒测试无法验证运行时产物时，如何区分“源码闭环”和“提测后验证”，以及如何有条件通过。

本文只定义契约；补仓接口、任务字段、审计事件、测试判定器和界面展示由运行时实现。

## 1. 仓库角色

| 角色 | 用途 | 是否进入变更与发布范围 |
| --- | --- | --- |
| `change` | 本任务需要修改、提交、发布或部署的仓库 | 是 |
| `reference` | 只读证据仓库，用于白盒审查、调用链核对和跨仓契约对照 | 否 |

`reference` 仓库只用于阅读，不允许产生代码变更。需要修改的仓库必须按 `change` 走范围变更和人工审批。

## 2. 缺仓库的识别与上报

### 2.1 识别时机

- `dev-do` 在读 PRD、追调用链、定位请求头、RPC 契约或配置来源时，发现关键链路依赖仓库不在 `repos/` 下，立即上报。
- `dev-out` 复核缺失仓库是否已处理；运行时补仓后，以 `repos/` 下实际存在为准。
- `test-do` 发现仓库缺失时，记录“仓库缺失/待补”，不得把对应核心验收项直接判为通过。

### 2.2 上报格式

执行节点只在正式 handoff 的 `outputs` 中上报：

```json
{
  "missing_repositories": [
    {
      "repository": "gateway",
      "role": "reference",
      "reason": "验收标准 4 依赖网关透传头",
      "requiredFor": ["验收标准 4"],
      "evidence": "服务端按请求头解析渠道，网关配置不在工作区"
    }
  ]
}
```

字段要求：

- `repository`：仓库标识，必须来自已知工程配置或任务上下文，不能猜测。
- `role`：只能是 `reference` 或 `change`。
- `reason`：说明缺少该仓库会影响哪条验收标准或调用链。
- `requiredFor`：关联的 PRD 验收标准编号或关键链路。
- `evidence`：已核对的代码路径、请求头、契约或配置来源。

### 2.3 禁止事项

- 禁止用 `cp`、`rsync` 或手工建目录把仓库复制进 `repos/`。
- 禁止直接修改任务记录、发布计划或变更范围。
- 禁止把 `reference` 仓库加入变更或发布范围。
- 禁止 AI 自行扩大变更范围或绕过人工审批。

### 2.4 运行时受控补仓

运行时收到上报后：

1. 校验仓库在允许的工程配置范围内。
2. 从本地镜像 `all-repos/` 准备仓库；镜像缺失时由服务端按配置补建。
3. `reference`：从默认分支只读克隆到 `repos/<directoryName>`，写入结构化引用，不进入变更范围。
4. `change`：必须人工审批后创建任务分支、更新发布计划，并写入变更范围。
5. 记录审计事件：任务 ID、节点、`skill_run_id`、仓库标识、地址、角色、分支、base commit、原因、审批人、结果。
6. 以 `taskId + repository + commit` 幂等；同一任务并发补仓时加任务级锁。

## 3. 验证分类

| 分类 | 含义 | 白盒测试要求 |
| --- | --- | --- |
| `static_code` | 可通过源码、配置、迁移脚本或接口契约静态证明 | 必须闭环，不得降级 |
| `runtime_artifact` | 依赖外部服务运行后生成的产物 | 代码路径静态闭环；最终产物转提测后验证 |
| `manual_business` | 必须由业务人员判断的体验、口径或结果 | 代码路径尽可能静态核对；最终由人工验收 |
| `runtime_device` | 依赖真机、模拟器或真实设备环境 | 代码路径和配置尽可能静态核对；最终转真机验收 |

规则：

- 仓库内已有的静态文件属于 `static_code`，必须核对存在性、引用和路径。
- `runtime_artifact` 只豁免最终产物的可访问性与渲染效果，不豁免代码路径、状态落库、文件 ID 获取和异常分支。
- 未标记分类的验收标准默认按 `static_code` 处理；但测试判定器不得仅因缺少分类就把运行时项判为 `static_code`。
- 分类由 PRD 明确，测试节点不自行改变分类。

## 4. 有条件通过

白盒报告允许“有条件通过”，但必须同时满足：

1. 所有 `static_code` 验收项已源码闭环。
2. 未闭环项都属于 `runtime_artifact`、`manual_business` 或 `runtime_device`。
3. 未闭环项建议填写负责人、验证方式、证据要求、目标环境和状态；字段缺失不阻断代码层通过。
4. 不存在未处理的 `change` 仓库缺失；`reference` 缺失不阻断，转人工补证/联调。
5. 报告明确写“有条件通过，提测后需完成运行时验证”。

测试节点 handoff 使用：

```json
{
  "verification_status": "conditional_pass",
  "runtime_verification_items": [
    {
      "criterion": "成功生成导出文件",
      "classification": "runtime_artifact",
      "code_path_status": "closed",
      "artifact_status": "pending",
      "owner": "交付工程师",
      "environment": "test",
      "evidence_required": "导出记录中的文件地址可访问",
      "verification_method": "提测后触发导出并打开文件"
    }
  ]
}
```

审计结果仍使用 `passed`，建议带 `verification_status=conditional_pass` 和 `runtime_verification_items`；不得用 `passed` 伪装成全部验收完成。

## 5. 下游约束

- 任务详情在有结构化数据时展示 `reference_repositories` 和 `runtime_verification_items`；没有时展示报告中的运行时清单。
- `runtime_device` 不得因 loop 没有真机或字段缺失直接判失败，也不得伪装成已通过。
- 归档/发布前建议检查运行时验证项：已完成、已人工豁免并记录审批，或明确进入提测后验证清单。
- 未处理的 `change` 仓库缺失、未闭环的 `static_code` 验收项不得进入归档；运行时项字段缺失不作为归档阻断。
- 所有补仓、豁免、有条件通过和验证完成都必须写入不可变审计事件，至少包含操作人、时间、任务 ID、节点、原因、证据和结果。

## 6. 运行时落地清单

- 任务记录增加结构化字段：`reference_repositories`、`runtime_verification`。
- 增加受控补仓接口：校验工程配置、准备镜像、按角色克隆、更新工作区快照、发审计事件。
- 测试判定器只阻断代码层问题：识别 `verification_class`、`runtime_verification_items` 和 `verification_status=conditional_pass`。
- 任务详情展示 `reference_repositories` 和运行时验证项；归档/发布前检查待验证项状态。
- 审计事件至少覆盖：`workflow.repository.reference_added`、`workflow.repository.change_added`、`workflow.testing.runtime_verification_deferred`、`workflow.testing.runtime_verification_completed`、`workflow.testing.conditional_passed`。
