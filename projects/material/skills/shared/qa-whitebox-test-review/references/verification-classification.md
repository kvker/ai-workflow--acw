# 验证分类与运行时产物

## 目的

白盒测试只做源码静态验证，但部分 PRD 验收标准依赖外部服务运行后生成的产物（PDF、图片、模板渲染结果、三方回包）。本文定义如何区分“源码闭环”和“提测后验证”，避免把无法静态验证的产物直接判为通过，也避免把可以静态证明的代码路径错误地降级为联调项。

## 分类

| 分类 | 适用范围 | 白盒要求 |
| --- | --- | --- |
| `static_code` | 源码、配置、迁移脚本、接口契约、仓库内静态文件 | 必须闭环，不得降级为联调项 |
| `runtime_artifact` | 外部服务运行后生成的 PDF、图片、模板渲染结果、三方回包 | 代码路径必须静态闭环；最终产物转提测验证 |
| `manual_business` | 必须由业务人员判断的体验、口径或业务结果 | 代码路径尽可能静态核对；最终结论由人工验收 |
| `runtime_device` | 依赖真机、模拟器、真实设备或真实系统环境，例如 App 真机交互、推送、定位、相机、蓝牙、硬件联动 | 代码路径和配置尽可能静态核对；最终效果转真机验收 |

规则：

- 仓库内已有静态文件（图片、字体、图标、配置）属于 `static_code`，必须核对存在性、引用、路径和加载方式。
- `runtime_artifact` 只豁免最终产物的可访问性、版式、渲染效果，不豁免文件 ID 获取、URL 落库、状态 0/1 判定、异常分支和失败兜底。
- `runtime_device` 只豁免真机/设备上的最终效果；代码路径、配置、权限、接口契约和兼容性分支仍要静态核对。loop 没有真机不构成拦截理由，但也不得把真机项写成已通过。
- 未在 PRD 标记分类的验收标准默认按 `static_code` 生成；但测试判定器不得仅因缺少分类就把报告中的联调、运行时、真机或人工验收项自动判为 `static_code`。报告明确归入这些非代码层的条目不阻断。
- 测试节点不得自行把 `static_code` 改成 `runtime_artifact` 来放行；分类必须来自 PRD，或在报告中明确标记为“待产品确认”并说明原因。

## 运行时验证项

报告中必须为每个 `runtime_artifact`、`manual_business` 或 `runtime_device` 项输出结构化字段：

```json
{
  "criterion": "成功生成操作证图片",
  "classification": "runtime_artifact",
  "code_path_status": "closed",
  "artifact_status": "pending",
  "owner": "交付工程师",
  "environment": "test",
  "evidence_required": "status=0 记录的 pdf_url 可访问",
  "verification_method": "发测试后触发制证并打开图片地址"
}
```

要求：

- `code_path_status` 只能是 `closed`、`partial`、`missing`，用于说明代码路径；字段缺失不作为通过阻断。
- `artifact_status` 只能是 `pending`、`verified`、`not_applicable`。
- `owner`、`environment`、`evidence_required`、`verification_method` 建议填写，用于人工测试清单；缺失不阻断代码层通过。
- `runtime_device` 建议包含 `device_model`、`os_version`、`app_version`、`operation_steps`；缺失不阻断。
- 多个验收标准不能合并成一条模糊描述，必须逐条列出。

## 有条件通过

报告允许使用“有条件通过”，但必须同时满足：

1. 所有 `static_code` 验收项已源码闭环。
2. 所有未闭环项都属于 `runtime_artifact`、`manual_business` 或 `runtime_device`。
3. 未闭环项记录在运行时验证项；字段尽力填写，缺失不阻断代码层通过。
4. 不存在未处理的 `change` 仓库缺失；`reference` 仓库缺失不阻断，转人工补证/联调。
5. 报告建议写“有条件通过，提测后需完成运行时验证”；写成“自检通过”但同时列出运行时待验证项，不作为代码层阻断。

自检结论表必须增加“运行时验证”维度，写明待验证项数量和落位。

## 仓库缺失

- 缺失仓库不等同于 `runtime_artifact`，不能通过改变验证分类放行。
- `reference` 仓库只用于只读证据，补齐后不进入变更和部署范围。
- `change` 仓库缺失意味着实现范围不完整，属于关键问题，必须打回。
- 报告必须在“因仓库缺失或无法静态验证需闭环的问题汇总”中写明仓库角色、缺失原因、受影响的验收标准和补仓建议。

完整 AI Loop 契约见 `conventions/ai-loop/ai-loop-verification.md`。
