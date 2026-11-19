---
name: audit-writer
description: 流程节点审计文件写入工具。由 AI Loop 的 9 个节点 Skill 通过 ai-loop-write-handoff 调用，在指定目录下原子写入标准交接文件；同时提供 pipeline 校验脚本。不直接作为流程节点使用。
---

# 审计文件写入器

## 使用时机

各 AI Loop 节点 Skill（pm-in、pm-do、pm-out、dev-in、dev-do、dev-out、test-in、test-do、test-out）的 pipeline 最后一步 `ai-loop-write-handoff` 调用本工具，生成标准交接文件。原子能力不写审计文件。

## 审计文件协议

输出目录：`{workspace}/.ai-runtime/{skill_run_id}/`

文件：`audit.json`

写入顺序：先写 `audit.writing.json`，校验 JSON 结构，fsync，原子重命名为 `audit.json`。

## 审计字段

```json
{
  "schema_version": "1.0",
  "task_id": "当前任务 ID",
  "skill_run_id": "本次调用 ID",
  "node_id": "当前流程节点",
  "skill_id": "本次调用的 Skill 名称",
  "result": "passed | rejected | error",
  "outputs": {},
  "artifacts": [],
  "errors": []
}
```

## 调用方式

```bash
python3 .agents/scripts/write_audit.py \
  --output-dir "{workspace}/.ai-runtime/{skill_run_id}" \
  --task-id "{task_id}" \
  --skill-run-id "{skill_run_id}" \
  --node-id "{node_id}" \
  --skill-id "{skill_id}" \
  --result passed \
  --outputs '{"key":"value"}' \
  --artifacts '[{"path":"artifacts/prd.md"}]'

# 多项错误可改用 --errors JSON 数组
# --errors '[{"code":"A","message":"第一项"},{"code":"B","message":"第二项"}]'
```

## Pipeline 校验脚本

`scripts/validate_pipeline.py` 是仓库内开发期工具，只校验不执行：检查 9 个节点 `pipeline.yaml` 的字段、交接物路径、步骤顺序，以及每个步骤引用的原子能力是否存在、`SKILL.md` frontmatter 是否与目录名一致。

```bash
python3 skills/ai-loop/audit-writer/scripts/validate_pipeline.py
```

新增原子能力或修改 pipeline 后必须运行；校验失败时不得提交。
