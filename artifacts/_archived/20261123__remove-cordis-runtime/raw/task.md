# 原始任务

## 背景

前一轮设计把动作模块插件化建立在 Cordis 之上。复核发现当前 Loop 架构中 Cordis 只用于启动时装配，运行期完全绕过：runner 只查普通 `SkillRegistry`，没有动态加载、隔离、依赖注入或热拔插入口。

## 用户决策

> 行，A，果断断舍离。

选择方案 A：移除 Cordis，保留 `RuntimeSkillRunner` 接口，registry 改用普通 `Map`，行为不变。

## 执行顺序

> 请更新，顺序：文档-代码-演示web

1. 文档：更新运行时说明与设计文档。
2. 代码：移除 Cordis 依赖与装配层。
3. 演示 web：更新架构演示页，去掉 Cordis 层。
