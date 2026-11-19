---
name: git-worktrees
description: Use when managing Git worktrees, parallel feature branches, submodule checkout, worktree cleanup, or Git branch isolation in the workspace.
---

# Git Worktrees

## Overview

Use this project skill to keep parallel development isolated. One requirement maps to one Git worktree and one `ai/` branch under `.worktrees/`.

## Create a Requirement Workspace

Prefer the project helper:

```bash
make worktree feat-a
cd .worktrees/feat-a
```

This creates `.worktrees/feat-a`, branch `ai/feat-a`, and initializes root-level submodules with `git submodule update --init`.

The legacy form remains valid:

```bash
make worktree NAME=feat-a
```

## Inspect and Remove

```bash
git worktree list
git -C .worktrees/feat-a status --short   # 确认无未提交改动
git worktree remove -f .worktrees/feat-a
```

Before removal, check for uncommitted changes, then call `git worktree remove -f` because Git requires explicit force when the worktree contains submodules.

## Submodule Rules

- Initialize root-level submodules with `git submodule update --init`.
- Avoid default recursive initialization for new worktrees; business repos may contain broken or missing nested `.gitmodules`.
- If a task really needs a nested submodule, enter that child repo first and run `git submodule update --init --recursive` there.
- Keep `.worktrees/` ignored and never commit its contents.

## Quick Reference

| Task | Command |
| --- | --- |
| Create isolated worktree | `git worktree add .worktrees/feat-a -b ai/feat-a`，需要子模块时再执行 `git submodule update --init` |
| List worktrees | `git worktree list` |
| Remove clean worktree | 确认无未提交改动后执行 `git worktree remove -f .worktrees/feat-a` |
| Manual fallback | `git worktree add .worktrees/feat-a -b ai/feat-a` |

## Common Mistakes

- Creating feature branches in the main checkout: create a worktree instead.
- Removing a worktree that contains submodules with a plain `git worktree remove` (without `-f`).
- Running recursive submodule init at the root by default: initialize recursively only when a specific child repo needs it.
