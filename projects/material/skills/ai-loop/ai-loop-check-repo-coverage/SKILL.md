---
name: ai-loop-check-repo-coverage
description: 检查 PRD 关键链路依赖的仓库是否都已挂载在 repos 下，并区分 change 与 reference 角色。供 dev-do 上报、dev-out 复核。
---

# 仓库覆盖检查

## 使用时机

开发执行阶段核对依赖仓库，或开发出口门禁复核仓库覆盖是否已处理。

## 输入

- `artifacts/prd.md`
- `repos/` 下实际存在的仓库目录
- `args.mode`：`report`（开发执行阶段上报）或 `verify`（出口门禁复核）
- `verify` 模式额外读取 `artifacts/development-handoff.json` 的 `missing_repositories` 与 `repository_coverage`

## 判定规则

仓库角色按 `conventions/ai-loop/ai-loop-verification.md` 区分：

- `reference`：只读证据仓库，例如网关、上游服务、调用方。补仓后只进入只读引用，不进入变更和发布范围。
- `change`：本次需要修改的仓库。补仓后必须更新任务分支和发布范围。

通用检查：

1. 按 PRD 的关键验收链路（前端入口、网关、RPC、配置来源、外部服务）列出所需仓库。
2. 以 `repos/` 下实际存在为准，不能只看 handoff 标记或镜像目录是否存在。
3. 缺少 `change` 仓库，或关键链路依赖的 `reference` 仓库缺失时判 `rejected`。

`report` 模式：

- 只上报，不复制仓库，不直接修改任务范围。
- 禁止使用 `cp`、`rsync` 或手工建目录把仓库复制进 `repos/`。
- 禁止直接修改任务记录、发布计划或变更范围。
- 缺失阻塞当前实现时判 `rejected`；只影响只读证据且实现不依赖其代码时判 `passed`，但必须保留上报。

`verify` 模式：

- 运行时受控补仓后，即使 handoff 仍标 `repository_coverage=missing`，只要 `repos/` 下实际存在就视为已处理。
- `repos/` 下仍不存在对应仓库时判 `rejected`。
- 不自行复制仓库，不修改任务范围。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/repo-coverage.json`，`outputs` 必须包含：

```json
{
  "repository_coverage": "passed",
  "missing_repositories": []
}
```

`missing_repositories` 每项包含 `repository`、`role`、`reason`、`requiredFor`、`evidence`。

## 错误码

- `REPOSITORY_COVERAGE_MISSING`：关键链路依赖仓库未挂载且未处理。

## 边界

- 只读仓库清单与 handoff，不执行任何网络或补仓动作。
- 不判断仓库内代码实现是否正确。
