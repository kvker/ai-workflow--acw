# AGENTS.md

本目录是通用工作流看板前端，包名 `@ai-efficiency/web`。它只消费 `flow-service` 的通用 API，不包含公司业务字段、身份登录、发布流水线或固定泳道逻辑。

## 目录

| 路径 | 职责 |
|------|------|
| `src/pages/` | 任务列表、任务详情、工作流定义 |
| `src/components/` | 布局、状态徽标等通用组件 |
| `src/api.ts` | Flow Service HTTP 客户端 |
| `src/types.ts` | 与 Flow Service 对齐的类型 |
| `e2e/` | Playwright 用例（路由拦截模拟 API） |
| `vite.config.ts` | Vite 配置；从根 `.env` 加载 `WEB_*` / `VITE_*` |

## 产品边界

- 只展示通用任务、状态、节点和 handoff；不展示需求业务字段、发布计划、测试环境或组织身份。
- 不内置登录页；需要认证时由使用方在网关或上层应用接入。
- 不直接创建或管理工作区；工作区由 `flow-service` 的 SkillRunner 适配器负责。
- 不引入图表、营销页或与工作流无关的管理模块。

## 实现原则

- 页面只通过 `src/api.ts` 调接口，不散落 `fetch`。
- 类型与 `projects/flow-service` 的通用契约保持一致；接口变化时同步更新。
- 状态展示使用 `StatusBadge`，新增状态时补映射。
- 保持桌面优先；窄屏下两栏自动降为单栏。
- 不把示例数据写进生产代码；示例只出现在 E2E。

## 验证

```bash
pnpm run lint
pnpm run build
E2E_BASE_URL=http://127.0.0.1:13100 pnpm run test:e2e
```

E2E 默认不自动启动服务；需要用户先启动前端（以及可选的 flow-service）。
