# AI Loop 节点编排与能力契约

## 定位

AI Loop 的 9 个节点 Skill（`pm-in`、`pm-do`、`pm-out`、`dev-in`、`dev-do`、`dev-out`、`test-in`、`test-do`、`test-out`）只负责编排：准备输入、按 `pipeline.yaml` 顺序调用原子能力、聚合结论、写交接物。

具体怎么判断、怎么检查、怎么实现，全部由原子能力承担。节点 Skill 不内联业务判定规则。

## 三层职责

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 节点编排 | `skills/ai-loop/<node>/SKILL.md` 与 `pipeline.yaml` | 顺序、阻断、聚合、交接物 |
| 原子能力 | `skills/ai-loop/ai-loop-*/SKILL.md` | 单个可判定的检查或产出动作 |
| 外部能力 | `skills/shared/` 下由运行时原样复制进工作区的审查 Skill | 白盒审查、源码影响面审查、PRD 质量审查 |

## 能力执行边界

- 原子能力不写 `audit.json`，不写 `*-handoff.json` 与 `*-handoff.md`，不修改流程状态。
- 原子能力只把结论写入步骤结果文件。
- 原子能力之间不互相调用；需要组合时由节点 pipeline 编排。
- 除 `kind: agent` 步骤外，原子能力不得启动 subagent，不得后台执行。
- 节点 Skill 不解析 `.ai-runtime` 下的临时 `audit.json`，只读正式交接物和步骤结果文件。

## 步骤结果文件

路径：`{workspace}/.ai-runtime/{skill_run_id}/steps/<step-id>.json`

```json
{
  "step_id": "entry-point",
  "skill": "ai-loop-check-entry-point",
  "status": "passed",
  "error_code": null,
  "message": null,
  "evidence": {},
  "outputs": {}
}
```

字段规则：

- `status`：`passed`、`rejected`、`not_applicable`、`blocked`、`error`。
- `not_applicable` 必须写 `reason`；缺少 `reason` 按 `rejected` 处理。
- `rejected`、`blocked`、`error` 必须写 `error_code` 和 `message`。
- `outputs` 只放需要并入节点 `outputs` 的结构化结论。
- `evidence` 放证据摘要，不放大段源码。

## pipeline.yaml

```yaml
node: development
action: out
skill_id: dev-out
audit_wrapper: scripts/write_audit.py
handoff:
  json: artifacts/development-handoff.json
  md: artifacts/development-handoff.md
inputs:
  - artifacts/prd.md
steps:
  - id: change-scope
    skill: ai-loop-verify-change-scope
    kind: skill
    blocking: true
aggregate:
  result: first-blocking-failure
  error_code: from-step
  artifacts:
    - artifacts/deployment-checklist.md
```

字段规则：

- `kind`：`skill` 或 `agent`。`agent` 必须同时写 `agent` 字段并设置 `sync: true`。
- `blocking: true` 的步骤失败即决定节点结论；`blocking: false` 只记录建议。
- `optional: true` 的步骤在不满足 `when` 时跳过，并写入节点 `outputs.skipped_steps`。
- `when` 是给执行者读的条件说明，不是机器判定表达式。
- `args` 用于传模式参数，例如 `mode: development`。
- `aggregate.artifacts` 声明本节点要登记进交接物的正式产物，`ai-loop-write-handoff` 只按该清单登记。

## 聚合规则

1. 严格按 `steps` 顺序执行。
2. `blocking: true` 的第一个 `rejected`、`blocked` 或 `error` 决定节点 `result` 与 `error_code`，后续步骤不再执行。
3. 技术失败（工具、脚本、命令异常）用 `error`；业务判定不通过用 `rejected`。
4. `blocking: false` 的失败只写入 `outputs.advisories`，不改变结论。
5. `not_applicable` 不阻断，但必须带 `reason`。
6. 节点 `result=passed` 时不得有 `errors`；`rejected` 与 `error` 必须带错误码和错误信息。

## 错误码归属

- 原子能力定义并返回自己的 `error_code`，节点只透传，不重新定义。
- 已有错误码字符串保持不变，不得改名，否则运行时判定会失效。
- 新增错误码时，必须在该原子能力 `SKILL.md` 的「错误码」小节登记。

## 新增或修改能力

1. 新增原子能力：在 `skills/ai-loop/` 下建目录与 `SKILL.md`，命名统一 `ai-loop-` 前缀。
2. 在需要它的节点 `pipeline.yaml` 中插入步骤。
3. 运行 `python3 skills/ai-loop/audit-writer/scripts/validate_pipeline.py` 校验引用与结构。
4. 规则细节只写原子能力，不复制回节点 `SKILL.md`。
5. 修改能力语义时同步检查所有引用该能力的 pipeline。
