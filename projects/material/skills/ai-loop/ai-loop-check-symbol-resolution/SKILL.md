---
name: ai-loop-check-symbol-resolution
description: 可选的语言级符号解析检查；按任务配置的语言适配器执行，未配置适配器时返回 not_applicable。
---

# 引用符号解析核对

## 使用时机

开发出口门禁；仅在任务配置了语言级符号检查适配器时执行，在代码静态检查之前运行。

## 输入

- 本次改动文件清单（由任务上下文或适配器提供；Git 工作区可用 `git status` / `git diff`）
- 工作区内全部仓库源码

## 判定规则

详细步骤与分级见 `references/symbol-resolution-check.md`，核心判断：

| 情形 | 判定 |
| --- | --- |
| 工作区内有定义，但当前文件未引入 / 未同包 / 未带包限定 | 打回 |
| 同简单名在多个包或模块出现，当前文件未显式引入 | 打回 |
| 工作区内无定义（外部依赖、未挂载仓库、框架注入、注解处理器生成） | 只提示，不阻断 |
| 语言内置 / 本文件内定义 / 已正确引入 | 通过 |

## 输出

写入 `.ai-runtime/{skill_run_id}/steps/symbol-resolution.json`，`evidence` 可附符号来源小表（文件、符号、来源、判定）。

## 错误码

- `SYMBOL_RESOLUTION_FAILED`：存在无法解析的工作区符号引用。

## 边界

- 只核对本次改动文件，不扩到全仓库。
- 不校验类型、签名、重载、泛型、注解处理器生成代码。
- 不执行编译、lint、typecheck、测试命令。
