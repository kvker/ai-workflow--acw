# BE 工作区 Java / 构建护栏（Java 示例）

> 本文是 Java/Maven 参考规则，不是所有项目的默认约束；其他技术栈按目标仓库调整。

本文件约束在任务工作区中修改 Java 工程的方式，用于避免触发构建失败、CI 拦截或破坏依赖对齐。适用于工作区 `repos/` 下的 Java / Maven 工程。

代码事实以真实业务仓、子项目 `AGENTS.md` 和源码验证为准；本文件只提供稳定约束，不记录任务过程。

## 1. 默认不触碰 Maven 构建

- 不新增、不删除、不修改 `.mvn` 及 Maven 构建文件（`pom.xml` 等）。
- 不执行 `mvn` 等 Java 工程的构建或启动命令，不运行后端工程。
- 静态检查脚本（示例：`skills/ai-loop/ai-loop-check-static/adapters/java/compile_check.py`）只做风险提示，额外读取仓库 `checkstyle.xml` 的 FileLength / LineLength 上限；不执行 Maven、Docker、完整 Checkstyle 或真实构建；命中风险时列出问题、影响和建议，由执行人决定是否继续。
- 仅在用户明确要求时才触碰构建文件或启动工程。

## 2. 构建或契约变更走人工处理

- 需求确实需要修改构建文件或升级 `*-api` 依赖版本时，属需人工处理的情况，先停下来确认；不得为绕开构建 / 依赖对齐而改用其它实现方式（跨仓库契约口径见 `dev-cross-repo-contract.md`）。

## 3. 同包不加 import

- 修改 Java 代码时，不得为与当前文件同包的类添加 import；`javac` 不报错，但 CI 的 Checkstyle 会按冗余 import 拦截。
- 新增 import 前先确认目标类的包路径与当前文件是否一致，一致则直接使用简单类名。
