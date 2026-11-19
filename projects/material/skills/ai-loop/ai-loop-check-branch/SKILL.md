---
name: ai-loop-check-branch
description: 检查每个目标仓库当前分支是否与任务上下文给出的目标分支一致；仅适用于使用 Git 分支模型的工作区，否则 not_applicable。
---

# 目标分支一致性检查

## 使用时机

`test-in` 入口门禁第二步。确认开发阶段的分支没有被切换或污染。

## 输入

- 任务上下文中的目标仓库与目标分支清单
- `repos/` 下各仓库的实际当前分支

## 判定规则

- `passed`：所有目标仓库的当前分支都与任务上下文一致。
- `rejected`：任一仓库不在目标分支，或任务上下文缺少目标分支。

检查项：

1. 逐个仓库执行只读分支查询。
2. 仓库目录缺失时按 `rejected` 处理，并说明缺失仓库。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/branch.json`，`evidence` 记录仓库与分支对照表。

## 错误码

- `BRANCH_MISMATCH`：仓库分支与任务上下文不一致。

## 边界

- 只读 Git 状态，禁止 `checkout`、`reset`、`merge`、`rebase`、`pull`。
- 不修复分支，只打回。
