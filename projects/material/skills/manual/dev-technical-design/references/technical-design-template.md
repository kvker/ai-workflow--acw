# 技术方案文档模板

本文件承载 `dev-technical-design` 的第 1-9 章结构、表格模板、Mermaid 示例和 API 文档模板。生成技术方案时按本模板展开，不把模板正文复制回 `SKILL.md`。

## 1. 系统视图设计

本章使用 4+1 视图中的逻辑视图、开发视图、进程视图，对系统设计做统一表达。

### 1.1 逻辑视图

要求：
- 从业务对象、核心服务、外部适配关系三个角度说明系统的主要协作结构
- 至少覆盖“谁负责业务编排、谁负责领域处理、谁负责外部交互、谁负责数据访问”
- 简单场景可用 1 张 `sequenceDiagram` 说明关键调用链；复杂场景可补充 `classDiagram` 或对象图

逻辑视图示例：

```mermaid
sequenceDiagram
    participant Client as 客户端
    participant Controller as Controller层
    participant BizService as BizService层
    participant Service as Service层
    participant RpcServiceManager as RpcServiceManager
    participant Adapter as Adapter适配层
    participant Dao as Dao层
    participant DB as 数据库
    participant RPC as 外部RPC
    participant ExternalAPI as 外部HTTP/API

    Client->>Controller: HTTP请求(VO)
    Controller->>BizService: 业务编排调用(BO)
    BizService->>Service: 业务逻辑调用
    Service->>Dao: 数据访问
    Dao->>DB: SQL执行
    DB-->>Dao: 返回数据
    Dao-->>Service: DO对象
    Service-->>BizService: BO对象
    BizService->>RpcServiceManager: RPC依赖调用
    RpcServiceManager->>RPC: Dubbo/RPC调用
    RPC-->>RpcServiceManager: 返回结果
    RpcServiceManager-->>BizService: 适配后的BO
    BizService->>Adapter: 非RPC外部能力调用
    Adapter->>ExternalAPI: HTTP/SDK调用
    ExternalAPI-->>Adapter: 返回结果
    Adapter-->>BizService: 适配后的BO
    BizService-->>Controller: BO对象
    Controller-->>Client: HTTP响应(VO)
```

补充约束：无复杂编排时，`Controller` / `RpcImpl` / `MQ Listener` 可以直接调用对应 `XxxService`，不要为了形式统一强行增加 `XxxBizService` 中转层。

### 1.2 开发视图

要求：
- 说明工程分层、模块边界、包结构和依赖方向
- 关注实际模块的组织，描述系统的各个部分如何被组织称模块和组件，即软件的静态组件结构
- 重点体现 `interfaces -> core -> dao/common`、`core -> manager/dubbo -> external rpc`、`core -> adapter -> external http/api` 等依赖关系
- 图中展示的是“代码组织结构”，不是运行时调用步骤

开发视图示例：

```mermaid
flowchart TD
    interfaces[interfaces<br/>Controller / ReqVO / RespVO]
    core[core<br/>BizService / Service / BO]
    dao[dao<br/>DO / Dao]
    common[common<br/>util / constant]
    rpcManager[manager/dubbo<br/>RpcServiceManager]
    adapter[core/{业务域}/adapter<br/>非RPC外部适配]
    externalRpc[external rpc<br/>Dubbo/RPC服务]
    externalApi[external api<br/>HTTP/SDK服务]

    interfaces --> core
    core --> dao
    core --> common
    core --> rpcManager
    core --> adapter
    rpcManager --> externalRpc
    adapter --> externalApi
```

### 1.3 进程视图

要求：
- 进程视图本质上是**运行时视图**，重点说明系统在运行时被拆成哪些执行单元，以及这些执行单元如何协作
- 优先体现同步/异步调用、消息投递、任务调度、并发执行、串行约束、幂等控制、超时重试、补偿回路、隔离边界、一致性策略
- 业务流程主路径、分支判断可以保留，但只作为理解运行时协作的骨架，不应退化成普通“业务流程图”
- 如果某个分支只是在表达业务规则，而不会影响事务边界、并发模型、异步化、重试补偿、顺序性或一致性，则不要把它作为进程视图的重点
- 不要再次重复系统分层关系；进程视图回答的是“运行时怎么协作、失败后怎么处理、如何满足非功能性需求”
- 主要服务于性能、可用性、并发性、分布式协作、完整性、容错性、可恢复性等非功能性需求

进程视图示例：

```mermaid
flowchart TD
    A[接收业务事件] --> B[入口线程快速校验]
    B --> C[写入幂等键/去重判断]
    C --> D{是否命中重复}
    D -- 是 --> E[直接返回幂等结果]
    D -- 否 --> F[提交异步任务或消息]
    F --> G[Worker 串行/并发消费]
    G --> H[本地事务落库]
    H --> I[同步调用外部依赖]
    I --> J{调用是否成功}
    J -- 否 --> K[记录应用日志并触发重试/补偿]
    J -- 是 --> L[提交结果事件或更新状态]
    K --> M{是否超过重试阈值}
    M -- 否 --> G
    M -- 是 --> N[告警并等待人工处理]
```

---

## 2. 模块拆分

### 2.1 拆分原则

| 拆分维度 | 说明 |
|----------|------|
| 业务边界 | 按业务领域划分模块 |
| 职责单一 | 每个模块职责清晰明确 |
| 依赖方向 | 上层依赖下层，禁止循环依赖 |
| 复用性 | 公共能力下沉至 common 层 |

### 2.2 构件/服务组装方式

模块拆分不仅要说明“拆成哪些部分”，还要说明“这些构件和服务如何组装起来完成能力”。组装设计的核心意义是复用现有构件和服务，不是强制套用固定模式；是否采用组装，取决于当前需求中是否存在可复用的现有代码。通常更适用于 1-2 迭代需求或存量能力扩展，不适合作为 0-1 新需求的默认前提。

技术方案中重点判断以下两种组装方式：

| 组装方式 | 含义 | 适用场景 | 采用原因 |
|----------|------|----------|----------|
| 叠加组装 | 在主干流程之上叠加校验、计算、转换、风控、审计、导出等横切能力 | 主流程稳定，但存在多个可复用的附加规则或扩展点 | 通过 Adapter/Assembler 等适配器对象承接胶水代码，避免把横切逻辑揉进主链路 |
| 顺序组装 | 按业务步骤串联多个服务/构件，形成前后依赖明确的处理链 | 提交流程、审批流程、同步/异步处理链、多阶段计算，且各阶段已有可复用能力 | 通过调度器对象统一编排步骤顺序、阶段产物、失败回退与补偿关系 |

补充要求：
- 先判断是否存在可复用的现有代码；没有可复用对象时，不要为了组装而组装
- 一个方案可以同时存在叠加组装和顺序组装，但要明确“主干处理链”和“附加能力层”
- 若存在多种可行组装方式，必须明确主方案、落位对象与不采用原因；不得写成“实现时视情况选择”
- 顺序组装必须定义调度器对象，如 `XxxCoordinator` / `XxxScheduler` / `XxxOrchestrator`
- 叠加组装必须定义适配器或胶水对象，如 `XxxAdapter` / `XxxAssembler` / `XxxConverter`
- 如果存在 Adapter、Calculator、Assembler，或按需引入的 Validator 等角色，要写清它们属于主链路、叠加能力还是阶段性步骤；不要为了角色齐全默认生成 Validator
- 如果发现一些功能匹配度较高的构件，但存在参数不兼容、操作不兼容的问题，需要通过定义适配器来解决不兼容问题；对于操作不完备的情况，则应通过扩展组件能力补齐，而非仅依赖适配器。

### 2.3 模块职责

| 模块 | 职责 | 依赖模块 | 对外能力 |
|------|------|----------|----------|
| {MODULE}-dao | 数据访问 | - | DO、Dao |
| {MODULE}-core | 核心业务 | dao | Service、BO |
| {MODULE}-interfaces | Web 接口 | core | Controller、VO |
| {MODULE}-api | RPC 接口 | core | RPC Service、TO |
| {MODULE}-common | 公共组件 | - | 工具类、常量 |

---

## 3. 数据模型设计

- 详细规范：`目标仓库分层规范`

### 3.1 输出目标

在技术方案文档中，数据模型设计章节至少要输出以下内容：

1. 业务实体拆解结果
2. 表变更清单（新增、修改、删除）及变更原因
3. 表与表之间的关系说明
4. 关键字段清单与字段语义
5. 索引设计思路
6. ER 图

本章节只输出本需求相关的数据建模结果与变更说明；具体字段规范、命名规则、DDL 审计字段、索引约束和 DO/Dao 设计统一见 `目标仓库分层规范`。

补充约束：
- 表变更清单只列业务事实表、读模型表、配置表，以及源需求已明确要求的异常台账表
- 如果架构需求文档没有明确提出日志/补偿落库，不得因为“Dubbo 调用可能失败”“幂等可能冲突”“配置可能缺失”等推导出新的失败日志表、补偿表、重试表
- 如果架构需求用例只描述普通新增、编辑、删除、查询、启停、配置维护等 CRUD 行为，且未单列日志/审计/历史/补偿对象，不得自行扩展生成操作日志表、变更历史表、失败记录表、冲突记录表

## 4. 代码结构设计

### 4.1 DAO 层结构

- 目标：说明 DAO 层需要哪些 DO / Dao 文件、分别对应哪些表
- 详细规范：必须严格按照 `目标仓库分层规范` 执行

### 4.2 Core 层结构

- 目标：说明 BizService、子模块 Service、RpcServiceManager、Adapter、Calculator、BO、Enums，以及必要时新增的 Validator 的拆分方式
- 详细规范：必须严格按照 `目标仓库分层规范` 执行

### 4.3 Interfaces 层结构

- 目标：说明 Controller、ReqVO、RespVO、Exporter、RPC、Job 实现入口如何落位
- 详细规范：必须严格按照 `目标仓库分层规范` 执行

### 4.4 API 层结构

- 目标：说明对外 RPC 接口、TO、接口实现关系
- 详细规范：必须严格按照 `目标仓库分层规范` 执行

### 4.5 Common 层结构

- 目标：说明哪些能力可以下沉到 common
- 详细规范：必须严格按照 `目标仓库分层规范` 执行

### 4.6 类设计清单模板

| 层级 | 类名 | 类型 | 职责 | 依赖 |
|------|------|------|------|------|
| DAO | XxxDO | Entity | 数据实体 | - |
| DAO | XxxDao | Interface | 数据访问 | XxxDO |
| Core | XxxBO | BO | 业务对象 | - |
| Core | XxxBizService（按需） | Class | 复杂业务编排 | 多个 XxxService / RpcServiceManager / Adapter / DAO |
| Core | XxxService | Class | 单实体、单读模型能力与业务规则 | XxxDao |
| Core | XxxRpcServiceManager | Class | RPC 依赖管理入口 | 外部RPC |
| Core | XxxAdapter | Class | 非 RPC 外部适配 | 外部HTTP/API |
| Interfaces | XxxReqVO | VO | 请求对象 | - |
| Interfaces | XxxRespVO | VO | 响应对象 | - |
| Interfaces | XxxController | Controller | Web 接口 | XxxBizService / XxxService |
| API | XxxTO | TO | 传输对象 | - |
| API | XxxRpc | Interface | RPC 接口 | - |

补充约束：
- 技术方案中的类设计清单必须落成实际类名、职责和依赖；不得只保留 `Xxx` 占位或写“按开发补齐”
- 对 `BizService / Service / RpcServiceManager / Adapter / Validator` 是否新增，必须给出明确结论与原因，不能把拆类决策后移到实现阶段

---

## 5. 接口设计

本章负责说明技术方案文档中“接口设计”这一部分要输出什么，不重复维护 Controller、VO、RPC 契约的全量规范；详细规则统一下沉到对应 layer skill。

### 5.1 输出范围

- APP/PC 接口统一规范
- Controller 接口清单
- Service/Core 方法清单
- RPC 接口清单（如需）

### 5.2 执行要求

- 面向 Web 的接口设计遵循 `目标仓库分层规范`
- 面向 RPC 的接口契约设计遵循 `目标仓库分层规范`
- 技术方案只写本需求相关接口，不重复抄写 layer skill 的完整实现规范
- 对外入站 Controller / Dubbo 接口默认遵守“最小可信入参”原则：优先只接收单号、ID、事件类型、事件时间、金额、状态、来源系统业务事实等稳定且可追溯字段
- 对跨系统入站方式的选择，默认优先复用或新增 Dubbo / RPC 入站；只有在上游仅提供 MQ、业务需要天然异步解耦 / 削峰 / 广播，或工程已有稳定 MQ 基线时，才把 MQ 作为主入站方案
- 对合同负责人、人员姓名、工号、租户/区域/门店名称、组织名称等外部主数据，默认不直接信任上游透传值；如当前工程后续处理依赖这些上下文，必须在方案中补出主动查询路径
- 不要把“上游已经透传了合同/人员全量信息”当成“当前无主动依赖”的依据；只要当前工程需要自行确认主数据真源，就应进入第 6 章依赖识别
- 每个对外入口都必须明确主入站方式（Controller / Dubbo / MQ / Job）、路径或方法名、核心入参/出参、幂等与异常处理口径；禁止写成“按实现决定”“联调时再调”
---

## 6. 外部依赖清单（第二步：依赖确认）

### 6.1 目标与原则

这一章不是简单列清单，而是第二步的**候选接口确认闭环**：先判断本地是否已有可复用入口，再在必要时补 接口文档平台 候选，生成 `待确认接口.md`，等待用户确认、重新读取并回写技术方案。

执行时必须遵守以下原则：
- 必须先完成第一步技术方案，再进入第二步依赖确认
- 外部 RPC 文档查询、`docId` 规则、待确认清单模板、回写规则统一遵循：
  - `@./DEPENDENCY-CONFIRMATION.md`
  - `项目约定的接口文档来源`
- 待确认接口只是当前会话向当前用户索要拍板的阻塞项，不是留给后续开发/联调执行者的开放问题
- 用户未回复“已确认”前，流程必须阻塞，不能继续进入 API 文档处理与推送选择
- 用户确认后必须重新读取 `待确认接口.md`，不能依赖记忆中的旧结果
- 回写时必须替换技术方案中的 `## 6. 外部依赖清单` 占位章节，禁止在文档末尾追加新的第 6 章
- 除 `待确认接口.md` 外，技术方案其他章节禁止保留“待定 / 待补 / 开发时再定 / 联调时确认”式开放项
- RPC 依赖落位必须与 `目标仓库分层规范` 对称：所有 Dubbo / RPC 远程依赖统一走 `manager/dubbo/{rpc业务目录}/{Xxx}RpcServiceManager`
- 只有 HTTP、SDK、文件平台、开放平台等非 RPC 外部能力，才允许落 `{业务域}/adapter/{Xxx}Adapter`
- 新增 RPC 依赖前必须先查 `manager/dubbo/{rpc业务目录}/` 下是否已有可复用的 `RpcServiceManager`，优先复用或补方法
- 若本地已有的是其他业务域或其他数据源下的 DAO/DO/表访问，不得直接写成“当前域内部复用”；必须显式标注为跨域 / 跨数据源读取，并优先评估是否已有 RPC/Manager/Service 契约可替代
- 对待确认接口的识别顺序必须固定为：
  1. 先扫描当前项目 `service / manager / manager/dubbo/` 下现有可复用入口
  2. 若已存在可直接复用的方法或只需在现有 Manager 上补一个明显同源的方法，则直接采用，不进入 `待确认接口.md`
  3. 若 AI 判断“可能需要走 MCP”，但本地也存在疑似可复用的 `service` / `manager` / `RpcServiceManager`，且暂时无法直接拍板，则把该本地候选写入 `待确认接口.md`
  4. 若本地只有跨业务域 / 跨数据源 DAO 可直连，则默认不算“已找到可复用入口”；应先判断是否存在现有 RPC/Service 方案
  5. 只有本地扫描后仍无法明确最终接口方案时，才允许通过 `项目约定的接口文档来源` 查询高匹配 RPC，并把 接口文档平台 候选与本地候选一起写入 `待确认接口.md`
- 如果入站接口里出现合同、人员、组织、租户、门店等外部主数据快照，默认不能据此判定“无主动依赖”；只要当前工程需要基于权威真源重新确认这些上下文，对应查询链路就属于主动依赖
- `待确认接口.md` 必须严格使用 `@./DEPENDENCY-CONFIRMATION.md` 中的标准模板和表头，禁止改成“主依赖/条件依赖/入参/出参/待确认项”等自定义表结构；如需表达主依赖、条件依赖或兜底依赖，只能写入“需求场景 / 接口作用描述 / 优先级 / 分类”字段
- `待确认接口.md` 只记录“当前仍待用户拍板的候选接口”，不记录以下内容：
  - 当前工程对外提供的 Dubbo / RPC 接口
  - 当前工程对外提供的 HTTP Controller 接口
  - 当前工程的 MQ 入站消费、回调接收、Webhook 接收等被动入口
- 如果当前需求在已确认口径下**不存在待确认接口**，则：
  - 不生成候选接口表格
  - `## 6. 外部依赖清单` 直接写“当前无待确认接口”
  - 完成最终技术方案后，进入“是否立即生成 API 文档”的询问阶段

### 6.2 依赖确认流程（强制执行）

**这是技术方案第二步，必须在第一步完成后执行。**

```text
1. 识别依赖
   - 先区分“主动依赖”和“对外提供入口”
   - 只把主动依赖纳入第二步
   - 若入站参数中包含合同、人员、组织、租户、门店等外部主数据，先判断这些字段是否只是展示快照，还是当前工程后续判断/落库所依赖的权威上下文
   - 只要当前工程需要自行确认这些主数据真源，就必须补出对应查询依赖，不能直接接受上游透传值
   - 扫描业务域内已存在实现
   - 对 RPC 场景，优先扫描当前项目 `service / manager / manager/dubbo/` 下已有入口
   - 若本地已存在同业务域、同数据源、边界清晰的可复用实现，则直接在技术方案中记录复用结论，不进入待确认清单
   - 若本地命中的是同仓但跨业务域 / 跨数据源 DAO，必须显式标注为跨域读取，不得直接当成普通内部复用
   - 按 service / rpc / api 归类

2. 生成待确认清单
   - 若无待确认接口，则输出“当前无待确认接口”并跳过阻塞步骤
   - 若 AI 认为可能需要走 MCP，但本地也存在疑似可复用 `service / manager / RpcServiceManager`，则本地候选也要写入待确认清单
   - 只有本地扫描后仍无法明确最终接口方案时，外部 RPC 才按 `项目约定的接口文档来源` 通过 接口文档平台 MCP 补候选文档与 docId
   - 接口文档平台 查询结果必须按匹配度排序后写入候选表格，不能把“我猜测的接口”直接写进清单
   - RPC 依赖按 `目标仓库分层规范` 落 `manager/dubbo/{rpc业务目录}/`
   - 非 RPC 外部能力才按 Adapter 处理
   - 若最终因现实约束保留跨数据源 DAO 只读方案，必须在技术方案第 6 章写清“这是备选/例外，不是默认主方案”，并写明跨库读写边界
   - 清单模板、字段说明、优先级、来源/分类规则见 `@./DEPENDENCY-CONFIRMATION.md`
   - 禁止替换标准表头；禁止拆成“主依赖接口/条件依赖接口”等非标准结构

3. 阻塞等待用户确认
   - 仅当存在待确认接口时才阻塞
   - 用户确认本地是否复用
   - 用户确认或修改 docId
   - 用户调整来源/分类
   - 用户回复“已确认”

4. 重新读取并回写
   - 若无待确认接口，则本步跳过
   - 重新读取 `待确认接口.md`
   - 按 `@./DEPENDENCY-CONFIRMATION.md` 的筛选规则整理结果
   - 替换技术方案中的 `## 6. 外部依赖清单`
```

### 6.3 统一参考入口

以下内容统一下沉到 reference，不在主文件重复维护：
- `待确认接口.md` 模板
- 字段说明
- 优先级规则
- 来源、分类与代码落位
- RpcServiceManager 与 Adapter 分类边界
- 代码生成规则
- 用户确认后的回写规则
- 禁止行为

参考文件：
- `@./DEPENDENCY-CONFIRMATION.md`
- `项目约定的接口文档来源`

### 6.4 占位章节要求

技术方案文档在第一步生成时，必须先写入占位章节，第二步确认后再整体替换：

```markdown
## 6. 外部依赖清单

> 待依赖确认后填充
```

如果当前无待确认接口，则第 6 章直接写：

```markdown
## 6. 外部依赖清单

当前无待确认接口。
```

补充约束：
- 第 6 章占位是技术方案里唯一允许暂挂当前用户确认的章节；第 1-5、7-9 章必须直接写最终结论
- 禁止在其他章节追加“待开发确认”“联调补充”“实现时再看”一类开放项

---

## 7. 预生成代码清单

### 7.1 DAO 层

| 文件路径 | 类型 | 描述 |
|----------|------|------|
| dao/{业务域}/entity/XxxDO.java | Entity | 数据实体 |
| dao/{业务域}/XxxDao.java | Interface | Dao 接口 |

### 7.2 Core 层

| 文件路径 | 类型 | 描述 |
|----------|------|------|
| core/{业务域}/bo/XxxBO.java | BO | 业务对象，类和字段必须补齐完整 JavaDoc |
| core/{业务域}/enums/XxxStatusEnum.java | Enum | 状态枚举 |
| core/{业务域}/{业务域}BizService.java | Class | 复杂业务编排（按需新增） |
| core/{业务域}/service/{子模块}Service.java | Class | 单实体、单读模型能力与核心业务 |
| manager/dubbo/{rpc业务目录}/XxxRpcServiceManager.java | Class | RPC 依赖管理入口 |
| core/{业务域}/adapter/XxxAdapter.java | Class | 非 RPC 外部适配器 |

### 7.3 Interfaces 层

| 文件路径 | 类型 | 描述 |
|----------|------|------|
| interfaces/controller/{业务域}/vo/req/XxxPageReqVO.java | VO | 分页请求 |
| interfaces/controller/{业务域}/vo/req/XxxCreateReqVO.java | VO | 新增请求 |
| interfaces/controller/{业务域}/vo/req/XxxUpdateReqVO.java | VO | 更新请求 |
| interfaces/controller/{业务域}/vo/resp/XxxRespVO.java | VO | 响应对象 |
| interfaces/controller/{业务域}/XxxController.java | Controller | 控制器 |

### 7.4 API 层（如需）

| 文件路径 | 类型 | 描述 |
|----------|------|------|
| api/model/XxxTO.java | TO | 传输对象 |
| api/service/XxxRpc.java | Interface | RPC 接口 |

补充约束：
- 预生成代码清单必须给出实际将新增、复用或扩展的文件与类；若复用现有类，应显式写“复用 Xxx”
- BO 类生成必须遵循 `core-layer` 的 JavaDoc 规范：实体 BO 参考 DO / 数据库字段设计，聚合 / 计算 / 适配 BO 写清字段来源、单位、枚举值和关联对象
- 不得把拆类、分层、文件归属等决策留到后续执行阶段再判断

---

## 8. API 接口文档（按需生成，独立文件）

> 输出文件名：`{目录名}-api文档-{版本号}-{YYYYMMDD}.md`，生成在架构需求文档同级目录
>
> 触发条件：
> - 已完成最终技术方案
> - 已完成待确认 RPC 清单确认与技术方案回写（如存在）
> - 用户明确选择“现在生成 API 文档”

### 8.1 路径拼接规则

生成 API 文档前必须先检查当前启动子工程 `src/main/resources/application.yml` / `application-*.yml` 是否配置 `server.servlet.context-path`。

路径口径分两类：
- Controller 代码路由 = Controller 类 `@RequestMapping` + 方法路由，只写业务相对路径
- 前端完整请求路径 = `context-path` + Controller 代码路由

规则：
- 如果 `application.yml` 已配置 `context-path`，API 文档的完整路径可以包含该前缀，但 Controller 代码路由中禁止重复包含
- 如果未配置 `context-path`，不得凭子工程名自动拼接工程前缀，需按项目现有网关 / 路由约定确认
- API 文档中建议同时标明“配置前缀”和“代码路由”，避免开发把完整路径反写进 `@RequestMapping`

示例：`asset-center-platform` 的配置为 `server.servlet.context-path: /asset-platform` 时，Controller 写 `@RequestMapping("/purchase-contract/negotiation-task")`，前端完整请求路径是 `/asset-platform/purchase-contract/negotiation-task`。

### 8.2 API 文档模板

```markdown
# {功能模块} API 接口文档

## 接口概览

| 序号 | 接口名称 | 接口路径 | 请求方式 |
|------|----------|----------|----------|
| 1 | 分页查询 | {CONTEXT_PATH}/{业务域}/page | GET |
| 2 | 查询详情 | {CONTEXT_PATH}/{业务域}/detail | GET |
| 3 | 新增 | {CONTEXT_PATH}/{业务域}/add | POST |
| 4 | 更新 | {CONTEXT_PATH}/{业务域}/update | POST |
| 5 | 删除 | {CONTEXT_PATH}/{业务域}/delete | POST |

---

## 1. 分页查询

- **配置前缀**: `{CONTEXT_PATH}`（来自 `server.servlet.context-path`；未配置时为空）
- **Controller 代码路由**: `/{业务域}/page`
- **前端完整请求路径**: `{CONTEXT_PATH}/{业务域}/page`
- **请求方式**: GET
- **接口说明**: 分页查询列表

### 请求参数

| 参数名 | 类型 | 必填 | 说明 |
|--------|------|------|------|
| current | Integer | 否 | 页码，默认1 |
| size | Integer | 否 | 每页条数，默认10 |

### 响应参数

| 参数名 | 类型 | 说明 |
|--------|------|------|
| total | Long | 总记录数 |
| list | List | 数据列表 |
```

---

## 9. 推送 API 文档（用户选择）

本章节不是“技术方案完成后就自动推送”，而是在 `## 8. API 接口文档` 已被用户明确触发并生成完成后，才继续询问是否需要推送到平台。  
外部 RPC 文档查询、`docId` 规则、平台配置、项目映射、JSON 模板、参数说明、类型映射、完整示例与 curl 推送方式统一收敛到：`项目约定的接口文档来源`。

### 9.1 触发时机

- 用户已明确选择“现在生成 API 文档”
- 先完成 API 接口文档生成
- 先完成待确认接口确认，并把确认结果回写到技术方案文档
- 满足以上前提后，再询问用户：**是否需要推送 API 文档到平台**

### 9.2 用户选择流程

```text
1. 生成 API 接口文档
2. 询问用户是否需要推送 API 文档到平台
3. 如果用户选择“否”
   - 保留本地 API 接口文档
   - 本次流程到此结束，不调用平台接口
4. 如果用户选择“是”
   - 读取平台配置
   - 组装推送 payload
   - 调用平台接口完成推送
```

### 9.3 推送执行规则

只有用户明确选择“是”后，才允许执行以下动作：

1. 根据当前项目，从 `项目约定的接口文档来源` 中获取对应的平台配置
2. 按 `项目约定的接口文档来源` 中的 JSON 结构组装 API 文档数据
3. 按 Controller 维度创建文档分组，再挂载该 Controller 下的接口项
4. 调用平台接口推送文档并返回结果

### 9.4 强制约束

- 用户未明确选择“是”前，禁止发起平台推送
- 必须按 Controller 维度创建文件夹，不能把所有接口平铺到同一级
- 请求参数、响应参数和类型映射必须遵循 `项目约定的接口文档来源`
- 推送时优先使用内联 JSON 的方式，不额外生成临时 json 文件
- 项目配置、调试环境 URL、示例 payload 统一以 `项目约定的接口文档来源` 为准，主文件不再重复维护

---
