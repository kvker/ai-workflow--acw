---
name: ai-loop-verify-change-scope
description: 复核开发变更范围是否与 PRD 一致，检查关联文件遗漏、前端字段链路完整性，并输出 affected_targets 交接契约。
---

# 变更范围复核

## 使用时机

`dev-out` 出口门禁第一步，在公共组件检查之前执行。

## 输入

- `artifacts/prd.md`
- 各目标仓库重新采集的 `git status` 与 `git diff`
- 各仓库 `base_ref` 基线（由任务上下文提供，示例 `origin/main`）

## 判定规则

- `passed`：变更范围与 PRD 一致，且 `affected_targets` 满足交接契约。
- `passed（无需代码变更）`：需求属于纯配置 / 数据类（字典、参数、权限数据、第三方配置等），本次不需要修改任何仓库代码；`affected_targets` 为空数组，并输出 `no_code_change`。
- `rejected`：变更越界。
- “越界”以 PRD 业务意图和代码事实为准；任务描述附带的元数据不作为越界判定依据。

执行步骤：

1. 重新读取 `artifacts/prd.md`，不得依赖开发阶段的临时结果。
2. 在每个目标仓库重新采集 `git status` 和 `git diff`，确认变更范围与 PRD 一致。
3. 检查类型声明、迁移和测试等必要关联文件是否遗漏。
4. 涉及前端展示或筛选项新增 / 变更时，从页面实际调用的接口反查后端响应实体，确认字段存在且有赋值来源；业务名相近的其它接口不算（如同名「工单」与「技改任务」链路），字段缺失按关联改动遗漏处理。
5. 对改动文件做静态语法审阅：括号、结构、明显语法错误。

## affected_targets 契约

`passed` 时必须输出数组，每项同时包含：

```json
{
  "file": "./repos/<repository>/<workspace-relative-file>",
  "owner": "fe",
  "url_path": "/example/path"
}
```

- `file`：非空工作区相对路径，使用 `./repos/<repository>/...` 形式。
- `owner`：只能是 `fe`、`be` 或 `unknown`。
- `url_path`：页面或接口路径；无法确定或与页面/接口无关时必须显式填写 `null`，不能省略字段。
- 只填写开发阶段实际涉及的文件；Git 清单是最终文件范围，后续编排会丢弃清单中不存在的目标。

## 无需代码变更

- 不得为产生变更而修改代码；开发过程中产生的无关改动必须回退，保持各仓库工作区干净。
- `outputs.affected_targets` 置为空数组。
- 输出 `no_code_change`：`{"reason":"需人工完成的配置动作（具体到配置项）","config_targets":["配置入口"]}`，`config_targets` 可省略。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/change-scope.json`，`outputs` 包含 `scope`、`syntax_check`、`affected_targets`，必要时包含 `no_code_change`。

## 错误码

- `SYNTAX_CHECK_FAILED`：改动文件存在语法或结构错误。
- `CHANGE_SCOPE_BLOCKED`：变更越界或缺少必要关联改动。

## 边界

- 不判断功能正确性，不执行测试、构建、lint、自动化或启动服务。
- 不修改仓库依赖清单与锁文件。
- 不提交或推送。
