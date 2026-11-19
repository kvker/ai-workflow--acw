# 如何构建一条工作流

> 本文是元框架的“施工指南”：给 AI 和工程人员说明一条工作流由哪些部分组成、文件放在哪里、如何验证。示例实现见 `projects/flow-service/`；本文描述通用形态，具体代码和测试以该工程为准。

## 0. 先选择模式

| 模式 | 适用场景 | 状态来源 | 是否需要门禁 |
|------|----------|----------|--------------|
| `manual` | 人主导，AI 辅助分析、建议、检查和执行 | `artifacts/` 固定产物 | 不需要强制门禁 |
| `ai-loop` | 服务端按节点推进，需要自动重试、返工、阻断 | `workflow_state` + handoff | 需要 `in` / `out` 门禁 |
| 混合 | 自动节点 + 人工节点（如归档/验收） | 两者兼有 | 自动节点有门禁，人工节点可跳过 |

先写清楚：谁主导、状态放哪里、失败如何处理。不要同时用两套状态源。

## 1. 定义 Flow 与 Node

一条工作流由若干 Flow 组成，每个 Flow 包含顺序节点。节点有三种动作：

- `in`：进入门禁，检查上游是否完成、输入是否齐全。
- `do`：执行动作，通常调用一个 Skill。
- `out`：出口门禁，检查产物、范围、质量，决定通过/返工/阻断。

最小定义示例：

```yaml
id: delivery
nodes:
  - id: prd
    kind: work
    in: pm-in
    do: pm-do
    out: pm-out
  - id: development
    kind: work
    in: dev-in
    do: dev-do
    out: dev-out
  - id: testing
    kind: work
    in: test-in
    do: test-do
    out: test-out
  - id: archive
    kind: manual
```

要求：

- 节点 ID 稳定、短、小写连字符；一旦被状态或产物引用，不要随意改名。
- `manual` 节点不配置 Skill，由人工动作完成。
- 节点顺序决定状态推进；不要把顺序藏在多个 Skill 里。
- 工作流定义只描述结构，不写业务规则；业务规则放在门禁或调用方。

## 2. 定义 Skill

每个 `do` / `in` / `out` 对应一个可执行 Skill。Skill 是流程的最小执行单元，不是文档堆。

目录建议：

```text
projects/material/skills/
├── ai-loop/        # 自动线节点与原子能力
├── manual/         # 人工辅助能力
└── shared/         # 两条线共用的质量门禁与工具
```

`SKILL.md` 最小结构：

```markdown
---
name: prd-do
description: 根据原始需求生成正式需求文档。
---

# 输入
- `background/raw/requirement.md`

# 步骤
1. 读取输入，确认事实与待确认项。
2. 写入 `artifacts/prd.md`。
3. 输出结构化结果。

# 输出
- 产物路径
- 结论（passed / rejected / needs_human / error）
- 证据
```

要求：

- `name` 与目录名一致；`description` 写清触发条件。
- Skill 只写执行步骤和引用关系；背景放 `background/`，稳定规则放 `conventions/`，角色路由放 `agents/`。
- 大段模板、脚本和示例放 `references/`、`assets/`、`scripts/`，主文件保持可快速读取。
- Skill 不复制其他 Skill 的正文；需要时引用。
- 自动线 Skill 必须返回结构化结论，不能只输出自然语言。
- 自动线执行器应能读取截至当前节点的 handoff；示例引擎通过 `SkillRunner.run({ task, node, action, handoffs })` 提供。

## 3. 定义门禁与交接物

门禁回答“什么算通过”。交接物回答“下一个节点从哪里读”。

建议的 handoff：

```json
{
  "nodeId": "development",
  "action": "out",
  "result": "passed",
  "summary": "完成 3 个文件的修改，未发现范围外改动。",
  "outputs": {
    "changedFiles": ["src/a.ts", "src/b.ts"],
    "checks": ["typecheck", "unit-test"]
  },
  "evidence": ["artifacts/development-handoff.md"],
  "generatedAt": "2026-01-01T00:00:00Z"
}
```

要求：

- 文件名固定：`artifacts/{nodeId}-handoff.json` 与 `.md`。
- JSON 是机器契约，Markdown 是给人看的摘要；不要只写 Markdown。
- 每个节点只写自己的 handoff；下游只读上游 handoff，不猜状态。
- `result` 使用固定枚举（如 `passed` / `rejected` / `needs_human` / `error`）。
- 门禁失败要写清原因和建议动作，不能只写“失败”。

## 4. 定义状态

自动模式需要一份持久化状态，至少包含：

| 字段 | 含义 |
|------|------|
| `currentNodeId` | 当前节点 |
| `currentAction` | `in` / `do` / `out` |
| `blockedReason` | 阻断原因；为空表示未阻断 |
| `failedCount` | 技术失败次数 |
| `reworkCounts` | 业务返工次数（按节点） |
| `nodeRoundStartedAt` | 当前轮次开始时间，用于判断审查产物是否过期 |

要求：

- 状态是唯一执行事实源；`snapshot.json` 一类文件只做投影，不做权威。
- 技术失败与业务返工分开计数；任意成功步骤后清零技术失败。
- 阻断不等于失败；阻断要能人工恢复。
- 状态写入必须幂等或可重放；不要依赖内存中的临时状态。

## 5. 定义工作区产物

工作区模板负责“文件放在哪里”：

| 路径 | 用途 |
|------|------|
| `background/raw/` | 原始需求、需求草稿；唯一来源 |
| `artifacts/` | 阶段固定产物；白名单 |
| `artifacts/reviews/` | 审查 Agent 的结构化结论（可选扩展，示例引擎不内置） |
| `artifacts/{node}-handoff.json/.md` | 自动节点交接物 |
| `repos/` | 业务仓库挂载；不提交内容 |
| `tmp/` | 草稿、日志、截图、临时输出 |

要求：

- 原始需求只进 `background/raw/`，不进 `artifacts/`。
- `artifacts/` 只放白名单产物；新增产物先更新 `artifacts/AGENTS.md`。
- 人工模式和自动模式共用同一套目录，只是状态表达不同。
- 模板不携带任何一次具体需求的实例状态。

## 6. 定义物料注入

工作流运行时需要哪些物料，由工作流定义和节点决定：

1. 需要哪些角色 Agent。
2. 需要哪些 Skill（节点编排 + 原子能力 + 审查）。
3. 需要哪些背景知识（按领域/角色选择）。
4. 需要哪些稳定规则。
5. 注入到工作区的哪个目录（`.agents/skills/`、`.codex/agents/`、`conventions/`、`background/`）。

要求：

- 物料注入是显式步骤，不在运行时临时猜测。
- 只注入当前工作流需要的物料，避免工作区膨胀。
- 物料来源和版本可追溯；运行前同步完成。
- 业务物料不进入通用框架；由业务分支或使用方自己的物料库提供。

## 7. 定义适配器

框架核心不直接调用外部系统。需要接外部系统时，定义端口和适配器：

| 端口 | 职责 | 默认实现 |
|------|------|----------|
| `TaskSource` | 拉取/接收待执行任务 | 本地 JSON / HTTP webhook |
| `TaskStore` | 持久化任务与状态 | 文件 / SQLite |
| `IdentityProvider` | 解析操作人/负责人 | Header / 无认证 |
| `Notifier` | 发送通知 | no-op / Webhook |
| `RepositoryProvider` | 准备仓库、分支、提交 | 本地 Git（示例）/ 其他 VCS 适配器 |
| `DeployProvider` | 部署/发布 | no-op / 脚本 |

要求：

- 端口定义放在核心，适配器放在边缘。
- 核心不导入任何公司系统 SDK 或内部域名。
- 默认适配器必须能在本地跑通示例，不依赖外部服务。
- 业务适配器可以单独测试，但不能成为核心测试的前置条件。

## 8. 最小验证清单

一条新工作流至少验证：

- [ ] 工作流定义能加载，节点顺序正确。
- [ ] 每个节点的 `in` / `do` / `out` 都有对应 Skill 或人工动作。
- [ ] 每个节点能写出合法 handoff。
- [ ] 出口门禁能区分通过、返工、阻断。
- [ ] 失败重试与阻断恢复可用。
- [ ] 工作区产物落位符合白名单。
- [ ] 人工模式与自动模式的状态不互相覆盖。
- [ ] 从干净工作区能跑通一条最小示例。
- [ ] 业务属性扫描无未豁免命中。
- [ ] 文档中的路径与实际结构一致。

## 9. 示例：产品 → 研发 → 测试 → 归档

```text
prd/in -> prd/do -> prd/out
  -> development/in -> development/do -> development/out
  -> testing/in -> testing/do -> testing/out
  -> archive (manual)
```

- `prd/do` 读取 `background/raw/`，写 `artifacts/prd.md`。
- `development/do` 读取 `artifacts/prd.md`，在 `repos/` 实现，写 `artifacts/development-handoff.json`。
- `testing/do` 读取实现和 PRD，运行检查，写 `artifacts/testing-handoff.json`。
- `archive` 是人工节点，确认归档条件后完成，不调用 Skill。

这条示例只依赖本地文件、本地仓库（如 Git）和 fake Skill；接入真实 AI 或外部系统时，通过适配器替换，不改工作流结构。

## 10. 常见错误

| 错误 | 后果 | 正确做法 |
|------|------|----------|
| 把业务规则写进工作流定义 | 框架无法复用 | 规则放门禁/调用方，定义只描述结构 |
| 只写 Markdown 不写 handoff JSON | 下游无法稳定读取 | JSON 机器契约 + Markdown 摘要 |
| 状态存在内存或 `snapshot.json` | 重启丢状态、外部投影被当权威 | 持久化 `workflow_state` |
| 原始需求写进 `artifacts/` | 需求源被阶段产物污染 | 只放 `background/raw/` |
| 每个节点自己定义文件路径 | 结构漂移 | 统一在工作区 `artifacts/AGENTS.md` 白名单 |
| 核心直接调用内部系统 | 无法开源、无法本地运行 | 端口 + 适配器 |
| 物料全量注入 | 工作区膨胀、上下文污染 | 按工作流和节点按需注入 |
