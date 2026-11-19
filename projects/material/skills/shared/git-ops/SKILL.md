---
name: git-ops
description: Git操作规范。管理代码提交、推送、分支合并等Git操作。触发词：提交代码、commit、push、合并分支、merge。
---

# Git 操作规范

## 分支保护规则

以下分支**禁止直接修改**（commit/push）：
- `test`
- `test2`
- `main`
- `master`
- `deploy`
- `pre-ig` 开头的分支
- `pro-ig` 开头的分支

如果当前处于这些分支上，必须提醒用户切换到开发分支后再操作。

问题修复的分支选择（修复开始前判断、非开发分支只报告不改）见 `conventions/shared/branch-scope-guardrails.md`。处于上述分支时只做只读排查；需要修复时先提出并等待用户确认切换或新建开发分支，不直接修改。

## 提交代码

### Commit
- commit message 格式：`feat(模块): 简述` / `fix(模块): 简述` / `refactor(模块): 简述`
- 不提交备份文件（*Bak.java、*.orig）
- 不提交 IDE 配置（.idea/、*.iml）
- 不提交含敏感信息的文件（.env、credentials 等）

### Push
- **必须由用户主动提供 Git 账号密码**后才能 push 到远程
- 未获得账号密码时，只执行本地 commit，不执行 push
- 账号密码仅用于当次 push，不存储、不记录

## 分支合并

### 严格禁止的合并操作

- 禁止将 `test`、`test2`、`deploy`、`pre-ig` 开头、`pro-ig` 开头的分支合并到功能分支。
- 禁止手动向 `pro-ig` 开头的生产集成分支合并代码。
- 如果因操作失误导致反向合并，必须立即提醒用户确认是否执行修复操作。

### 功能分支同步主干

- 允许将 `main` / `master` 合并或 rebase 到功能分支，用于同步主干最新代码。

### 功能分支合并到环境分支

在用户明确授权下，可以将开发分支合并到以下目标分支并 push 到远程：
- `test`
- `test2`
- `deploy`
- `pre-ig` 开头的分支

必须遵守以下合并流程：
1. 确认用户授权
2. 获取 Git 账号密码
3. `git fetch` 拉取远程最新
4. `git checkout <目标分支>`
5. `git pull`
6. `git merge <开发分支>`
7. `git push`
8. 切回原开发分支

## 不该做的事

- 不主动 push，除非用户明确要求并提供了凭据

- 如果不是修复误操作，不得执行以下指令

  > `git push --force`
  >
  > `git reset --hard`

- 不修改 git config
