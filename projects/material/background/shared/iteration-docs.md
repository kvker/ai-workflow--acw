# Iteration Docs

这里说明需求落地过程中的文档存放规则。

## 相关入口

- `skills/manual/assist-prd/SKILL.md`：PRD 辅助流程。
- `skills/shared/prd-quality-review/`：PRD 检查维度。

## 目录规则

- 正式 PRD 只写 `artifacts/prd.md`。
- 过程稿、澄清卡、PRD 骨架写 `tmp/pm/`。
- 项目 PRD、技术方案、API 文档、迭代记录、会议纪要属于过程材料，不进入 `background/`。
- 需要长期保留的业务事实，提炼成稳定条目，写入 `background/manual/knowledge/<领域>/`。

## 使用约定

- 同一需求只维护一份正式 PRD，不在 `background/` 创建 `原PRD.md` 副本。
- 质量检查发现的问题按 `assist-prd` 的建议口径处理，不生成门禁自检文件。
- 前端技术文档按项目提供的文档规范输出。
