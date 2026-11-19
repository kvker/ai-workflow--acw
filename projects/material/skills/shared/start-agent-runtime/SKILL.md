---
name: start-agent-runtime
description: Use when asked how to run or verify an agent gateway/service locally from the workspace, especially for agent env, binary prep, gateway, and doctor checks.
---

# Start Agent Runtime

## Use This For

- 启动 agent gateway / agent service / agentkit
- 检查 Python、Go、本地 env、二进制与 doctor
- 统一 agent 本地运行与排障方式

## Workflow

1. 先确认 agent 仓和项目 runbook
2. 查找子仓真实入口，如 `run-agentkit-http-gateway.sh`、`run-agent-service.sh`
3. 检查 `.venv`、本地 env、二进制、端口和依赖数据源
4. 启动 gateway / service
5. 用 `openapi.json`、`doctor`、关键 tool probe 做验证

## Rules

- 主仓不保存敏感密钥，只说明 env 来源和覆盖方式
- 缺失 `.venv` 或二进制时，应优先引导准备运行态
- `.venv`、本地数据库、缓存、日志默认不提交
