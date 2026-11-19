---
name: start-backend-service
description: Use when asked how to run or verify a backend service locally from the workspace, especially for runtime checks, startup wrappers, and health probes.
---

# Start Backend Service

## Use This For

- 启动 Java / Node / Python 后端服务
- 统一检查运行时、构建产物、关键 env
- 固定健康检查和常见故障定位口径

## Workflow

1. 先确认目标后端仓和项目 runbook
2. 优先查找子仓真实启动脚本，如 `run-local.sh`
3. 先检查运行时版本、依赖服务、关键 env、端口占用
4. 再包装调用真实入口，不在主仓重写服务内部逻辑
5. 最后验证监听端口、健康接口和必要业务 probe

## Rules

- `init` 只检查，不真正拉服务
- `start` 只编排入口，不替代子仓脚本
- `verify` 必须用稳定返回码表达健康状态
- jar、缓存、日志、`.run/` 默认不提交
