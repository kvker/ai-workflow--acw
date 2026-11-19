---
name: ai-loop-write-handoff
description: 汇总 pipeline 各步骤结论，写入节点正式交接物 artifacts/<node>-handoff.json 与 .md，并调用节点审计 wrapper。
---

# 交接物写入

## 使用时机

pipeline 的最后一步，且必须是 blocking 步骤。

## 输入

- 当前节点编排清单 `.agents/skills/{skill_id}/pipeline.yaml`（`skill_id`、`audit_wrapper`、`handoff`、`aggregate.artifacts`）
- 各步骤结果文件 `.ai-runtime/{skill_run_id}/steps/*.json`
- 任务上下文：`task_id`、`skill_run_id`

## 聚合规则

1. 按 pipeline `steps` 顺序读取步骤结果。
2. 第一个 `blocking: true` 且 `status` 为 `rejected` / `blocked` / `error` 的步骤决定节点 `result` 与错误码；该步骤之后不应再有结果文件。
3. `blocking: false` 的失败写入 `outputs.advisories`。
4. 所有步骤的 `outputs` 合并进节点 `outputs`；同名键以后执行的步骤为准。
5. `optional` 步骤被跳过时，把步骤 id 写入 `outputs.skipped_steps`。
6. `status=not_applicable` 的步骤不阻断，但其 `reason` 必须保留在 `evidence` 或 `outputs` 中。

## 写入要求

1. 生成 `artifacts/<node>-handoff.md`：说明本节点结论、关键证据、阻断原因（如有）和下游承接事项。
2. 复制传播：`.ai-runtime/{skill_run_id}/steps/` 下的步骤结果不进入 `artifacts/`，也不登记为交接产物。
3. `artifacts[]` 取 pipeline `aggregate.artifacts` 声明的本节点正式产物，路径必须位于 `artifacts/` 下，且不得包含 `..`；不得临时增删清单外的产物。
4. 调用节点 wrapper 写入 `artifacts/<node>-handoff.json`：

```bash
python3 .agents/skills/{skill_id}/{audit_wrapper} \
  --output-dir "{workspace}/artifacts" \
  --output-name "{handoff_json 文件名}" \
  --task-id "{task_id}" \
  --skill-run-id "{skill_run_id}" \
  --result {passed|rejected|error} \
  --outputs '{...}' \
  --artifacts '[{"path":"artifacts/..."}]'
```

5. `result=rejected` 或 `error` 时必须追加 `--error-code` 与 `--error-message`；`result=passed` 时不得带错误。
6. `result` 枚举固定为 `passed`、`rejected`、`error`。有条件通过写 `passed`，并在 `outputs.verification_status=conditional_pass` 说明。

## 幂等

- 同一节点轮次重跑必须覆盖同名文件，不追加、不生成第二份。
- 交接物只承载交接数据，不承载流程状态；不得修改 `workflow_state`。

## 错误码

- `HANDOFF_WRITE_FAILED`：交接物写入失败。

## 边界

- 不判断业务结论，只做聚合与写入。
- 不读取、不依赖上一次调用留下的 `audit.json`。
- 不加载 `skills/ai-loop/audit-writer/SKILL.md`，直接调用节点 wrapper 脚本。
