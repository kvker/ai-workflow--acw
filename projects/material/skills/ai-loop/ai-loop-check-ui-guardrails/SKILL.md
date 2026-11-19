---
name: ai-loop-check-ui-guardrails
description: 前端 UI 字段与布局改动的可选参考检查；组合前端变更护栏与多端核对清单，无 UI 变更时返回 not_applicable。
---

# 前端多端布局守卫（前端参考检查）

> 本文是前端参考检查，仅涉及 UI 时执行；非前端工作流返回 `not_applicable`。

## 使用时机

开发阶段出现前端页面 / 组件改动时，或测试阶段需要核对多端布局与路由接线时。没有前端改动时输出 `not_applicable` 和原因。

## 输入

- 本次前端改动文件与所属组件
- `conventions/shared/fe-ui-change-guardrails.md`（多端与布局护栏）
- `.agents/skills/qa-whitebox-test-review/references/fe-ui-consistency.md`（多端布局、格式与路由接线核对清单）

## 开发阶段（`args.mode=development`）

1. 确认改动组件是否被多个端或多个业务类型共享，列出受影响端。
2. 确认新增 / 调整字段所在容器；向定宽横排字段行追加字段时，必须补齐换行（React Native 用 `flexWrap` + 行间距，Web 用 `flex-wrap` 或按列重排），不得只以 PC 宽屏显示正常作为通过依据。
3. 新增字段的格式、单位、精度沿用同区块既有实现，不另造口径；空值、除零、负值按既有空值规则处理。
4. 字段识别按语义名称并兼容嵌套结构，禁止按枚举编号硬编码。
5. 输出受影响端列表与一句话布局处理说明。

## 测试阶段（`args.mode=testing`）

1. 按多点核对清单建立多端布局、格式与路由接线核对批次。
2. 输出对应核对子表，结论写入测试报告。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/ui-guardrails.json`：

```json
{
  "step_id": "ui-guardrails",
  "skill": "ai-loop-check-ui-guardrails",
  "status": "passed",
  "outputs": {
    "ui_ends": ["pc", "app"],
    "layout_note": "字段行改为 flex-wrap，新增字段自动换行"
  }
}
```

## 错误码

- `UI_GUARDRAILS_MISSING`：命中多端改动但缺少布局处理说明或存在明确布局缺陷。
- `UI_ENDS_MISSING`：前端改动未给出受影响端列表。

## 边界

- 不复制护栏规则正文，以两份引用文档为准。
- 不启动前端服务，不做浏览器操作。
