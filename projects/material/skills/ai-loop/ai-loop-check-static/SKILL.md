---
name: ai-loop-check-static
description: 对变更仓库执行技术栈无关的静态检查；语言专用检查通过 args.adapter 接入，默认只检查通用风险，示例适配器见技能内 `adapters/`。
---

# 代码静态检查

## 使用时机

`dev-out` 与 `test-out` 的可选出口门禁。`args.mode=reuse` 时可复用开发阶段结论。

## 输入

- `repos/` 下变更仓库
- 可选上游结论：`artifacts/development-handoff.json` 的 `outputs.static_check`
- `args.adapter`：可选，语言专用检查适配器路径
- `args.base_ref`：可选，Git 基线引用；默认示例 `origin/main`，由任务上下文提供
- 脚本：`.agents/skills/ai-loop-check-static/scripts/check_static.py`（运行时同步）

## 执行方式

```bash
python3 .agents/skills/ai-loop-check-static/scripts/check_static.py \
  --workspace "$PWD" \
  --output "{workspace}/.ai-runtime/{skill_run_id}/static-check.json"

# 配置语言适配器时
python3 .agents/skills/ai-loop-check-static/scripts/check_static.py \
  --workspace "$PWD" \
  --output "{workspace}/.ai-runtime/{skill_run_id}/static-check.json" \
  --adapter .agents/skills/ai-loop-check-static/adapters/<language>/check.py
```

- 默认只做技术栈无关的检查：合并冲突标记等。
- 语言专用检查由 `args.adapter` 或任务上下文配置的适配器提供；示例适配器见 `adapters/`。
- 适配器契约：接受 `--workspace` 与 `--output`，输出含 `status`、`summary`、`repositories`、`static_issues` 的 JSON；退出码 0 表示通过。
- 脚本只读源码，不安装依赖、不修改锁文件、不启动服务，不执行构建或测试命令。

## 判定规则

- `passed`：通用检查通过，且适配器（如配置）通过。
- `rejected`：命中通用问题或适配器失败，错误信息附仓库、文件与风险摘要。
- `not_applicable`：无源码变更，或未配置语言适配器且任务明确不需要语言检查，必须写 `reason`。

`args.mode=reuse` 时：

- 先读取开发阶段的 `outputs.static_check`，确认覆盖全部 `change` 仓库且状态为 `passed` / `not_applicable`。
- 缺失、状态异常或变更范围变化时重新执行脚本。
- 结论缺失且无法补齐时判 `rejected`，使用 `STATIC_CHECK_MISSING`。

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/static-check.json`，`outputs.static_check` 写入脚本 JSON 的 `status`、`repositories`（仓库名与状态）与 `summary`。

## 错误码

- `STATIC_CHECK_FAILED`：命中静态风险或适配器失败。
- `STATIC_CHECK_MISSING`：结论缺失或没有覆盖变更仓库。

## 边界

- 不替代真实构建或语言编译器；完整编译/构建仍由目标仓库自己的流水线负责。
- 适配器不得执行写操作、安装依赖或启动服务。
