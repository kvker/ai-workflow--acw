---
name: ai-loop-implement-change
description: 读取正式 PRD，在目标仓库按增量更新原则实现代码变更，并遵循目标仓库自身编码约束。
---

# 代码实现

## 使用时机

`dev-do` 执行阶段第一步。只修改代码，不提交、不推送、不写交接物。

## 输入

- `artifacts/prd.md`
- 任务上下文与目标仓库清单
- 目标仓库自身的编码与结构约束（只读参考）
- 上一轮返工反馈（如有）

## 执行要求

1. 读取 `artifacts/prd.md` 和任务上下文。
2. 根据目标仓库清单定位代码，按增量更新原则只实现 PRD 范围内尚未完成的变更。
3. 任务描述及其附带的元数据只作参考；实现范围按 PRD 业务意图与代码事实决定。代码证据显示需要跨仓库或后端改造时，直接在目标仓库补齐，不得以任务描述中的范围字段为由拒绝实现或要求上游修改范围。
4. 遵循目标仓库自身的编码与结构约束。
5. 前端页面 / 组件改动必须先做多端与布局影响判定，按 `ai-loop-check-ui-guardrails` 执行。
6. 完成实现后保留代码变更，不在本能力中提交或推送。
7. 汇总变更文件与实现结果，写入步骤结果 `outputs.changed_files`。

## 增量更新

1. 在目标仓库执行 `git log --oneline -5` 了解最近提交记录。
2. 执行 `git diff <base_ref>...HEAD` 或 `git diff HEAD~1` 查看当前分支与基线的差异；`base_ref` 由任务上下文提供（示例 `origin/main`）。
3. 对比 PRD 需求，判断哪些已实现、哪些未完成或需要修正。
4. 只修改未完成或与 PRD 不一致的部分，已实现的变更不做重复工作。
5. 实现完成后执行 `git diff` 确认变更范围符合预期。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/implement.json`：

```json
{
  "step_id": "implement",
  "skill": "ai-loop-implement-change",
  "status": "passed",
  "outputs": { "implemented": true, "changed_files": ["src/example.ts"] }
}
```

## 错误码

- `IMPLEMENTATION_FAILED`：执行工具、依赖或代码修改发生技术失败。
- `MISSING_CONTEXT`：PRD 或仓库物料不足；不得因上游代码范围、后端需求等参考字段与实现不一致而返回。

## 边界

- 不推进流程状态，不访问外部任务系统。
- 不提交或推送仓库；发布由代码编排层在 `dev-out` 通过后执行。
- 不自行复制仓库，不直接修改任务范围字段。
- 不安装任何依赖，不执行 lint、类型检查、构建、测试或其它工程运行命令，不启动任何工程或服务。
- 目标仓库自带的“环境准备 / 运行 / 校验”类说明与 Skill 只用于代码定位与阅读，不得据此执行安装或命令。
- 不把 lint、类型检查或构建等同于功能测试。
