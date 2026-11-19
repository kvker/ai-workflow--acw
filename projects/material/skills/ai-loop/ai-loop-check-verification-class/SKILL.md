---
name: ai-loop-check-verification-class
description: 检查验收标准的 verification_class 是否齐全、分类是否正确，并按分类核对闭环口径。
---

# 验证分类检查

## 使用时机

`args.mode` 为 `prd` 时在 PRD 成稿后检查分类是否齐全；为 `testing` 时在测试阶段按分类核对闭环口径。

## 分类定义

| 分类 | 适用范围 |
| --- | --- |
| `static_code` | 仓库内静态文件、代码、配置、接口契约、迁移脚本 |
| `runtime_artifact` | 外部服务运行后生成的 PDF、图片、模板渲染结果或三方回包 |
| `manual_business` | 需要人工按业务流程确认的验收项 |
| `runtime_device` | 依赖真机、模拟器、真实设备或真实系统环境的验收 |

## 判定规则

`prd` 模式：

- 每条验收标准都必须标记 `verification_class`；未标记按 `static_code` 处理。
- 不得把仓库内静态文件、配置、接口契约标为 `runtime_artifact` 来规避静态核对。
- `runtime_artifact` 不得只写“联调时验证”，必须写清环境、操作步骤、证据形式和负责人。
- `runtime_device` 不得写成“loop 内无法验证”后直接忽略，必须保留为提测后真机验收项并写清设备与环境信息。
- 仓库缺失不属于 `runtime_artifact`；缺仓库时必须标为待确认或风险。

`testing` 模式：

- 所有 `static_code` 项必须源码闭环，不能以“联调时验证”放行。
- `runtime_artifact` 只允许最终产物待验证；代码路径（文件 ID、URL 落库、状态 0/1 判定、异常分支）必须已闭环。
- `manual_business`、`runtime_device` 只记录，不因 pending 或字段缺失阻断。
- 存在待验证项时报告自检结论写“有条件通过”，不得写“全部验证通过”。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/verification-class.json`：

```json
{
  "step_id": "verification-class",
  "skill": "ai-loop-check-verification-class",
  "status": "passed",
  "evidence": { "static_code": 4, "runtime_artifact": 1, "runtime_device": 0 },
  "outputs": { "verification_status": "conditional_pass", "runtime_verification_items": [] }
}
```

`verification_status` 与 `runtime_verification_items` 只在 `mode=testing` 输出；`mode=prd` 只输出分类统计。

`runtime_verification_items` 建议包含 `criterion`、`classification`、`code_path_status`、`artifact_status`、`owner`、`environment`、`evidence_required`、`verification_method`。

## 错误码

- `VERIFICATION_CLASS_INVALID`：分类缺失、分类明显错误或 `static_code` 未闭环。

## 边界

- 只判断分类与闭环口径，不替测试用例执行。
- 不把运行时项当成阻断理由。
