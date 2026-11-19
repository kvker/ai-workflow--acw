# 运行调试与分支扩展规则

## 运行与调试

主流程必须先通过轻量 Review Gate，再运行调试，最后扩展分支。

运行默认策略：

- Review Gate P0 清零后，必须运行目标场景；不能只做 YAML 解析、Review Gate 或静态检查就结束。
- 在测试环境内，通过场景 YAML 正常接口调用创建合同、任务、审批、处置、借阅、归档、设备流转等测试业务数据，是自动化调试的必要副作用，不属于数据污染。
- 不得仅因会创建测试业务数据、消耗测试设备池、生成审批单或改变测试数据状态而跳过运行；应先运行，再根据报告和日志判断是否是脚本问题、测试数据问题或环境问题。
- 只有明确命中暂停条件时才不运行：生产环境或疑似生产环境、用户明确禁止消耗数据、真实外部系统副作用不可接受、会触发真实支付 / 通知 / 发货 / 结算、需要无边界 UPDATE / DELETE、前置资源被明确标记不可消耗、P0 门禁未清零。
- 因暂停条件不运行时，必须在完成汇报中写清暂停原因、证据和需要用户确认的最小问题；不要用泛化的“避免消耗数据”作为唯一理由。

推荐节奏：

1. 先写并调通 1 个 P0 主链路，确认 `case_id`、公共 `scene_id`、token、前置数据、变量链路、`$steps` 下标和报告查看方式都可用。
2. 主链路调通后，再按同一业务场景组批量生成分支脚本。
3. 分支脚本按场景组串行调试；一个脚本调通或明确阻塞后，再处理下一个。
4. 如果同一问题在多个同组脚本中重复出现，优先回头修公共单接口 case、公共场景或主链路范例，不要在每个分支脚本里局部硬改。

调试顺序：

1. 如果 Step 1 已执行带 `-y` 的 `runtime_env.py doctor`，且当前电脑、仓库和 YAML 未变化，复用其输出的 `Scene run command`。
2. 如果未执行统一环境探测，或环境发生变化，先从 `{物料库_repo}` 执行：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py doctor \
  --repo {pytest_auto_api_repo} \
  -y data/scene/{dir_platform}/{module}/{scene_file}.yaml
```

3. 探测通过后，切换到 `{pytest_auto_api_repo}`。
4. 运行指定场景 YAML：

```bash
python run.py --local -y {yaml文件}
```

5. `{yaml文件}` 使用相对 `{pytest_auto_api_repo}` 的路径，例如 `data/scene/{dir_platform}/{module}/{scene_file}.yaml`；如果命令只接受绝对路径，则使用该 YAML 的绝对路径。
6. 只需要重新探测 pytest-auto-api 场景运行解释器并输出完整命令时，可从 `{物料库_repo}` 执行：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py print-command \
  --repo {pytest_auto_api_repo} \
  -y data/scene/{dir_platform}/{module}/{scene_file}.yaml
```

7. 如果已设置 `PYTEST_AUTO_API_REPO`，或 `{pytest_auto_api_repo}` 与 `{物料库_repo}` 是同级目录且命名为 `pytest_auto_api`，`--repo` 可以省略。`print-command` 只输出可复制运行命令，默认检查 `yaml`、`requests`、`pymysql`、`dbutils`，可用 `--imports` 覆盖。
8. 需要查看解释器候选细节时可使用：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py doctor \
  --repo {pytest_auto_api_repo} \
  -y data/scene/{dir_platform}/{module}/{scene_file}.yaml
```

9. 如果系统 Python 因依赖或版本报错，运行环境脚本按以下顺序选择解释器：
   - 用户显式指定的 `--python`。
   - `PYTEST_AUTO_API_PYTHON`。
   - `{pytest_auto_api_repo}/.venv/bin/python`。
   - `{pytest_auto_api_repo}/venv/bin/python`。
   - Windows 本地仓库虚拟环境：`{pytest_auto_api_repo}/.venv/Scripts/python.exe`、`{pytest_auto_api_repo}/venv/Scripts/python.exe`。
   - 系统 `python3` / `python`。
   - 当前运行辅助脚本的解释器。
10. 也可以从 `{物料库_repo}` 调用运行环境脚本做本地兜底并直接运行场景：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py run-scene \
  --repo {pytest_auto_api_repo} \
  -y data/scene/{dir_platform}/{module}/{scene_file}.yaml
```

11. 运行环境脚本只解决本地解释器选择和可选依赖导入检查，不修改业务仓代码、不安装依赖、不吞掉真实用例失败；如果已经进入接口失败、断言失败或业务报错，应回到报告和日志调试 YAML。
12. 运行失败时，先查看命令行输出，再查看 `{pytest_auto_api_repo}/report/html_*` 下最新 HTML 报告目录，例如 `report/html_{timestamp}_{suffix}`。
13. HTML 报告不足时，再查看 `report/tmp/` 下最新临时结果文件，最后查看 `logs/` 下最新日志。
14. 从报告和日志中提取失败接口、请求参数、响应体、断言失败点和缓存变量缺失点。
15. 修正变量提取、请求参数、等待时间、断言、前置数据或公共场景入参。
16. 继续调试时必须基于明确失败证据修改，不做无依据试错。

## 场景组与范例脚本

批量调试多个场景 YAML 时，必须先按业务语义组织场景组，再选择范例和目标脚本。

分组规则：

- 用户明确指定分组时，以用户指定为准。
- 用户未指定时，按文件名业务语义前缀、目录、YAML 顶级 `scene_id`、`detail` 和流程含义综合判断。
- 同一场景组应表达同一类业务链路，只允许分支动作、入参、状态目标或断言预期不同。
- 不要只按第一个下划线片段粗分；要识别到业务场景粒度。

范例选择：

- 同一场景组内已本地运行通过、报告断言通过，或用户明确说明已调通的脚本，才可作为主范例。
- 同组有多个已通过脚本时，选择步骤、流程分支和预期结果最接近目标脚本的作为主范例。
- 状态未知的脚本不能直接当范例；先运行确认，或让用户确认已有通过结果。
- 用户直接提供“可调通类似脚本”时，也要先判断是否同组；跨组脚本只能作为补充参考。
- 范例脚本只读不改；只修改当前目标脚本。

对齐边界：

- 可以参考范例的步骤顺序、公共场景引用、变量导出、等待时间、查询校验和断言 JSONPath。
- 目标脚本独有的业务入参、分支动作、状态值、错误码、错误文案和断言预期必须保留。
- 只有目标脚本与范例表达同一业务含义时，才允许同步断言 `value`。
- 不得为了贴近范例而覆盖目标分支的业务差异。

## 失败分类与调试边界

运行失败后先分类，再决定是否修改 YAML。

脚本问题，可以修改目标 YAML 后重跑：

- `case_id` / `scene_id` 引用错误或不唯一。
- 请求参数、`is_cover`、token 角色或公共场景入参错误。
- `export_vars` / `export_sql_vars` JSONPath 错误，或 `$cache{}` 来源缺失。
- `$steps[n].response` 下标错误。
- 断言 JSONPath、断言类型或断言值与用例预期不匹配。
- 异步状态未稳定，需要补合理 `sleep`、状态查询或轮询。

测试数据问题，先说明阻塞点，再决定是否需要补充数据准备或让用户提供数据：

- 涉及测试数据准备、并发资源占用或前置状态构造时，先按 `references/test-data-conventions.md` 判断应修 YAML、补公共场景、补 SQL 还是请求用户补数据。
- 前置数据不存在、状态不满足、库存 / 文件 / 审批任务等依赖数据不可用。
- 业务规则真实拦截，例如不可重复提交、权限不满足、流程节点不满足。
- SQL 查询取不到目标数据，且没有证据表明 YAML 写法错误。
- 只有运行后从报告、日志或接口响应确认数据不可用时，才归类为测试数据问题；不要在运行前仅凭“可能消耗数据”预判为阻塞。

环境问题，不在 skill 中私自修环境，先说明阻塞点：

- 服务不可用、接口 5xx、登录失败、账号缓存缺失。
- 数据库连接失败、依赖系统不可达、配置缺失。
- 本地 Python 或依赖缺失且本技能的解释器兜底仍无法运行。

调试边界：

- 每次修改都必须对应明确失败证据，例如实际请求、响应、报告断言、缓存变量或 SQL 查询结果。
- 没有证据表明 YAML 有问题时，不为了“跑绿”删除步骤、放宽断言或改写业务结果。
- 如果失败来自公共单接口 case、公共 `scene_id` 或 token 映射，优先修公共资产，再回到目标场景。
- 如果失败来自测试数据或环境，不能通过篡改当前断言对象的业务结果来制造通过。
- 正常运行场景产生的测试数据不等于篡改业务结果；禁止的是为了让断言通过而直接改当前断言对象状态，或无边界修改环境数据。

## 多人本地运行环境

不同同学本地使用本技能时，运行环境只做“发现和选择”，不在 skill 内硬编码个人路径。

- 技能自带脚本支持 Python 3.8+；Python 3.8、3.9、3.10、3.11、3.12 及以上版本不应因类型标注导致启动失败。Python 3.7 及以下不作为稳定支持范围，应切换到 Python 3.8+ 或 Codex 可用解释器。
- 如果脚本因类型标注、语法版本或解释器差异失败，优先修复技能脚本兼容性或切换可用解释器，不要绕过技能脚本临时重写 HAR 解析、scene draft 或 YAML 门禁逻辑。
- pytest-auto-api 仓库路径：优先用户输入，其次 `PYTEST_AUTO_API_REPO`，再从 `{物料库_repo}` 相邻目录或当前工作目录查找包含 `run.py`、`data/api` 的仓库。
- 新电脑首次使用本技能时，优先执行 `runtime_env.py doctor`，一次性确认 skill 脚本 Python 和 pytest-auto-api 场景 Python；两个环境可以相同，也可以不同。
- Python 解释器：优先用户显式 `--python`，其次 `PYTEST_AUTO_API_PYTHON`，再是仓库内 `.venv/bin/python`、`venv/bin/python`、`.venv/Scripts/python.exe` 或 `venv/Scripts/python.exe`，最后系统 Python 和当前解释器。
- `--python` 或 `PYTEST_AUTO_API_PYTHON` 可以写绝对路径；写相对路径时按 `{pytest_auto_api_repo}` 优先解析。
- 只需要复核或切换 pytest-auto-api 场景运行解释器时，再使用 `runtime_env.py print-command`；需要由脚本直接运行场景时，使用 `runtime_env.py run-scene`。
- 如果仓库缺依赖、缺配置、缺账号缓存或服务环境不可达，停止自动修复并输出缺失项；不要在 skill 中私自安装依赖或改环境配置。
- 完成汇报必须写清实际运行命令和报告路径，方便其他人复现。

允许修改：

- `export_vars` jsonpath。
- `$cache{}` 变量引用。
- `sleep` 和异步查询步骤。
- 单接口 YAML 中基于录制请求的稳定参数。
- 断言字段和断言值，但必须回到用例预期。
- 数据准备或清理 SQL，但必须限制到测试数据范围，有明确 WHERE 条件，并说明是前置构造还是清理恢复。

禁止修改：

- 为了通过测试而删除核心业务步骤。
- 为了通过测试而放宽或删除关键业务断言。
- 编造业务状态、错误码、错误文案。
- 为了让断言通过而用 SQL 篡改当前断言对象的业务结果。
- 无 WHERE 或无法限制测试数据范围的 UPDATE / DELETE。

## 分支扩展

主流程调通后才能扩展分支场景。

规则：

- 以主流程已验证的 `case_id` / `scene_id`、变量提取和前置数据为模板。
- 用例 Markdown 的 `自动化范围` 是分支生成范围的第一依据；未写时默认生成主流程，并扩展用例中明确列出的分支。
- 分支业务依据必须来自用例文件或用户明确指定；录制信息只作为接口事实依据，不能单独触发分支扩展。
- 拒绝、驳回、撤回、异常、边界等分支优先只替换分支动作、输入参数和断言，不重复生成无关步骤。
- 分支场景也要运行调试；失败时输出具体失败原因和待确认项。

可直接扩展：

- 用例明确要求该分支，且分支只复用主流程已验证的 `case_id` / `scene_id`。
- 用例明确要求审批拒绝、审批驳回、审批撤回等分支，且已有公共审批 `scene_id` 可复用。
- 主流程已导出公共场景所需变量，例如 `sourceNo`、`businessNo`、`processInstanceId`、`taskId`。
- 分支只替换同一接口的输入参数、枚举、边界值或断言，且用例给出明确输入和预期。

必须补充接口信息或录制信息：

- 分支涉及主流程未出现过的新接口，且没有公共 `scene_id` 覆盖。
- 分支需要新的状态查询、详情查询、撤销、重提、补录、补审等业务动作接口。
- 分支依赖新的请求字段、枚举、流程节点或任务 ID，但用例和主流程录制都无法确认来源。
- 分支要验证的接口响应结构、错误码或错误文案无法从已有接口资产或用例确认。

只能标注 `# TODO: 人工确认`：

- 用例只写了分支名称，没有输入、动作或预期。
- 公共 `scene_id` 可疑但入参、适用流程或导出变量不确定。
- 主流程没有导出公共场景所需关键变量，且无法通过已验证步骤补导出。
- 状态值、错误码、错误文案、审批节点、角色权限缺少用例或接口依据。
- 多个 `case_id` / `scene_id` 都可能适配，无法唯一判断。

## 人工确认清单

以下情况必须标记 `# TODO: 人工确认`：

- `.chls` 无法解析，且用户未提供 `.har`。
- 录制请求和用例步骤无法对齐。
- 步骤描述模糊，无法唯一映射接口。
- 找不到对应 `case_id`，需要先补单接口用例但缺少必要接口信息。
- 多个候选 `case_id` 或 `scene_id` 都合理。
- 公共场景传参、导出变量或适用条件不确定。
- 业务状态值、错误码、错误文案不确定。
- 分支涉及新接口但缺少接口信息或录制信息。
- 公共审批分支缺少 `sourceNo`、`businessNo`、`processInstanceId`、`taskId` 等必要变量。
- 继续调试缺少失败证据，无法判断应改 YAML、补测试数据还是修环境。

## 自检清单

- [ ] 已将 `.har` / `.chls` 转成接口 JSON。
- [ ] 已生成 scene draft，或说明无法生成的原因。
- [ ] 已查看 scene draft 的 `summary.include_steps`、`summary.review_steps`、`summary.case_id_conflicts` 和变量链路置信度。
- [ ] 最终 YAML 未原样消费 `<redacted>` 类脱敏占位符。
- [ ] 用例步骤和接口链路已对齐。
- [ ] 已用 `index_scene_base.py` 检查可复用公共场景。
- [ ] `case_id_status=conflict/missing/weak_candidate` 的步骤已读真源 YAML、补单接口或标注 TODO。
- [ ] 数据传递使用 `export_vars` 和 `$cache{变量名}`。
- [ ] 断言使用 `assert:` 而非 `scene_assert:`。
- [ ] 断言包含 `type` 字段，且断言依据来自用例预期。
- [ ] 断言已按 L1 / L2 / L3 分层。
- [ ] 已执行生成后轻量 Review Gate：P0 已清零，P1 已修复或写明保留理由，P2 已记录主要建议。
- [ ] 主流程已运行调试，或明确说明无法运行的原因。
- [ ] 分支场景基于已调通主流程扩展。
- [ ] 文件存放在 `{pytest_auto_api_repo}/data/scene/{dir_platform}/{module}/`。
