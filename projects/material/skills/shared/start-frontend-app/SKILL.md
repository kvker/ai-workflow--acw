---
name: start-frontend-app
description: Use when asked how to run or verify a mobile app locally from the workspace, especially for Metro, emulator, install, and app-process checks.
---

# Start Frontend App

## Use This For

- 启动 React Native App 本地联调
- 检查 Metro、模拟器、安装包、App 进程
- 判断 App 启动知识该沉淀到主仓还是子仓

## Workflow

1. 先确认目标仓库和项目 runbook
2. 优先读取 `skills/manual/dev-run/SKILL.md`
3. 再读取对应前端子仓的 run skill 或启动文档，定位真实入口脚本
4. 先做依赖与设备检查，再启动 Metro、模拟器、安装包
5. 最后验证端口、包安装状态、前台 Activity 或进程

## Rules

- 主仓只沉淀启动协议，不复制子仓内部构建细节
- 版本号、`.env.development`、模拟器约定属于常见启动前置项
- `node_modules`、构建产物、模拟器运行态默认不提交
