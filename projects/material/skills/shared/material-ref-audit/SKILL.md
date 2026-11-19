---
name: material-ref-audit
description: 物料库引用与结构巡检。检查现役范围内的 Markdown 断链、废弃路径与个人绝对路径、技能 frontmatter name 与目录名是否一致，以及各分组 AGENTS.md 是否登记全部技能。用于批量修改物料后验证引用完整性，或提交前自检。
---

# material-ref-audit

## 使用时机

- 批量修改 `agents/`、`conventions/`、`skills/`、`background/` 之后
- 新增、重命名或删除技能之后
- 提交前自检

## 运行

```bash
PYTHONDONTWRITEBYTECODE=1 python3 skills/shared/material-ref-audit/scripts/check_refs.py
```

退出码：`0` 表示无错误，`1` 表示存在错误。

## 检查项

| 类型 | 检查内容 |
| --- | --- |
| 断链 | Markdown 相对链接与 `@` 引用的目标不存在 |
| 废弃 | 旧目录名、已废弃的 `state/`、`material-audit`、`make` 命令、`modules/` 子目录、旧分层与技能名、个人绝对路径 |
| frontmatter | 技能 `name` 与目录名不一致 |
| 登记 | 技能未在分组 `AGENTS.md` 中登记；分组 AGENTS.md 登记了不存在的目录 |

扫描范围为 `agents/`、`conventions/`、`skills/`、`background/`，跳过 `data/`、`_generated/` 等生成内容，并跳过本技能自身目录。

## 待决策例外

`references/known-exceptions.txt` 记录尚未决策的目录。命中这些前缀的废弃类问题计入“待决策”，不计入错误；frontmatter、登记、断链等问题不受例外影响。决策完成后删除对应行，让问题回归错误计数。

## 边界

- 只读检查，不修改任何文件。
- 巡检结论只说明引用与结构问题，不替代技能内容的业务正确性判断。
