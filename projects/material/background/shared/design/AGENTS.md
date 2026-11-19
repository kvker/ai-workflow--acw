# Design Knowledge Base

这里存放设计治理、交互规范、组件治理等可复用知识。

## 目录定位

- `background/shared/design/` 用来承接跨项目可复用的设计与组件规范
- 如果规范明显依赖某个前端项目，优先落到 `background/shared/design/<project>/`
- 产品侧入口统一为 `skills/manual/assist-prd/`；设计规则保留在本目录，不在 skill 正文重复大段细则

## 当前命名空间

- `web/`
  - 当前主适用项目
  - 主要覆盖 `apps/h5` 与 `apps/pc`
  - 后续新增其他项目时，按同级目录继续扩展

## 当前文档

- `web/RELATIONS.md`：现行入口的关系索引
- `web/AGENTS.md`：命名空间说明与阅读入口
- `web/design-governance.md`：设计治理主规范
- `web/component-governance.md`：组件治理主规范

## 维护建议

- 优先沉淀判断规则、检查清单、输出口径和常见反模式
- 项目私有事实放在对应项目命名空间，不混到根层
- 规范变更时同步更新对应 skill 的阅读顺序
