# AI Workflow Web

通用工作流看板前端：展示任务、工作流定义和 handoff，提供启动、执行、人工完成和手动提交 handoff 的入口。

它只依赖 `flow-service` 的通用 HTTP API，不包含公司业务字段、身份登录、发布流水线或固定泳道逻辑。

## 页面

| 路径 | 用途 |
|------|------|
| `/` | 任务列表：创建任务、查看状态和当前节点 |
| `/tasks/:taskId` | 任务详情：状态、节点、执行动作、手动 handoff、handoff 记录 |
| `/workflow` | 当前工作流定义与节点/Skill 映射 |

## 本地开发

```bash
pnpm install
pnpm dev
```

默认监听 `0.0.0.0:13100`；`VITE_FLOW_SERVICE_BASE_URL` 默认 `http://127.0.0.1:13104`，指向 `flow-service`。

环境变量从仓库根 `.env` 加载：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `WEB_HOST` | `0.0.0.0` | Vite 监听地址 |
| `WEB_PORT` | `13100` | Vite 监听端口 |
| `VITE_FLOW_SERVICE_BASE_URL` | `http://127.0.0.1:13104` | Flow Service 地址 |

## 构建与检查

```bash
pnpm run build
pnpm run lint
```

## E2E

```bash
# 先启动 flow-service 与 pnpm dev，再执行
E2E_BASE_URL=http://127.0.0.1:13100 pnpm run test:e2e
```

E2E 用 Playwright 路由拦截模拟 API，不依赖真实 flow-service 数据；但需要一个已启动的前端地址。

## 与 Flow Service 的契约

前端使用以下接口：

- `GET /api/workflow`
- `GET /api/tasks`
- `POST /api/tasks`
- `GET /api/tasks/{taskId}`
- `POST /api/tasks/{taskId}/start`
- `POST /api/tasks/{taskId}/run`
- `POST /api/tasks/{taskId}/handoff`
- `POST /api/tasks/{taskId}/complete`
- `POST /api/tasks/{taskId}/resume`
- `GET /api/tasks/{taskId}/handoffs`

契约以 `projects/flow-service/openapi.yaml` 为准。
