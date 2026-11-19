# Shared Background Guide

`background/shared/` 存放跨领域通用背景，用于承载多数任务都会依赖的公共上下文、术语、对象和 playbook。

## 收录范围

- 公共术语、组织结构、角色、地点、状态、编码、指标口径和基础对象。
- 跨 AI、平台、业务、交付、财务、资产、IoT 复用的背景材料。
- 通用产品背景、问题研究方法、领域导航和共用 playbook。
- 跨领域 OpenSpec 配置，默认放入 `openspec/config.yaml`；不在 `background/` 下维护 `openspec/specs/`。

## 当前子目录

| 路径 | 作用 |
| --- | --- |
| `design/` | 跨项目可复用的设计治理骨架；具体项目规范由使用方物料库注入 |
| `openspec/` | 跨领域 OpenSpec 配置，入口为 `openspec/config.yaml` |
| `product/` | 产品侧长期可复用资产：`patterns/`、`question-libraries/`、`templates/` |
| `iteration-docs.md` | 迭代文档与需求文档集的存放规则 |

## 归档规则

- 只有被多个领域稳定复用的内容才放入本目录。
- 单一领域专属内容应归入对应领域目录，并可从本目录建立导航。
- 不把 `shared/` 当作默认杂物区；归属不清时先判断主要使用场景。
