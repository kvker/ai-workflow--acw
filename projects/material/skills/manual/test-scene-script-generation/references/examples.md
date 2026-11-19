# 最小端到端示例

本示例只展示命令顺序和产物形态，不代表完整业务脚本。

## 输入

```text
录制文件：{recording_file}
用例：tc-p0：生效中合同-首次归档-生成V0归档台账
pytest-auto-api 仓库：{pytest_auto_api_repo}
平台 / 模块：asset_platform / purchaseContract
```

## Step 0: 统一环境探测

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py doctor \
  --repo {pytest_auto_api_repo} \
  --recording {recording_file} \
  --host-contains example.com
```

探测通过后，优先使用输出的 `Recording conversion command`。

## Step 1: 转换录制

```bash
python skills/manual/test-scene-script-generation/scripts/export_recording_requests_json.py \
  {recording_file} \
  --host-contains example.com
```

输出示例：

```text
{recording_dir}/{record_stem}_contains_example.com_requests.json
```

## Step 2: 生成 scene draft

```bash
python skills/manual/test-scene-script-generation/scripts/recording_to_scene_draft.py \
  --requests {requests_json} \
  --repo {pytest_auto_api_repo} \
  --platform asset_platform \
  --module purchaseContract \
  --scene-name purchase_contract_archive \
  --emit-yaml
```

重点查看：

```text
metadata.include_count / review_count / skip_count
summary.include_steps
summary.review_steps
summary.case_id_conflicts
summary.strong_or_medium_variable_links
summary.weak_variable_links
```

## Step 3: 写最终 YAML

最终 YAML 写入：

```text
{pytest_auto_api_repo}/data/scene/asset_platform/purchaseContract/{scene_file}.yaml
```

要求：

- 不直接提交 draft YAML。
- `case_id_status=conflict` 必须读候选真源 YAML 后选择。
- `review` 步骤必须结合用例保留、删除或改写。
- 断言必须来自用例预期，按 L1 / L2 / L3 分层。

### 缺少单接口 case 的补齐示例

如果录制里出现 `/asset-platform/purchase-contract/archive/submit`，但当前场景需要“再次归档 V1”的参数，而已有基础 case 只覆盖“首次归档 V0”，先比较入参结构。只有字段集合、嵌套结构、数组元素结构都一致，只是参数值不同，才用 `base`。

单接口 YAML 中新增派生正向 case：

```yaml
asset_platform_purchase_contract_archive_submit_again_01:
  base: asset_platform_purchase_contract_archive_submit_01
  detail: "正向-再次提交采购合同归档成功"
  data:
    copyNum: 2
    archiveLocation: "自动化归档位置-V1"
    archiveDesc: "自动化再次归档"
```

如果当前场景比基础 case 多了手动上传文件、少了某些字段，或 `files` 数组元素数量 / 结构变化，则不要用 `base`，应新写完整正向 case。

场景 YAML 引用派生 case：

```yaml
- step_name: "再次提交归档"
  case_id: "asset_platform_purchase_contract_archive_submit_again_01"
  export_vars:
    purchase_contract_archive_v1_id: $.data
```

## Step 4: 轻量 Review Gate

```bash
python skills/manual/test-scene-script-generation/scripts/validate_scene_yaml.py \
  {pytest_auto_api_repo}/data/scene/asset_platform/purchaseContract/{scene_file}.yaml
```

P0 未清零时不得运行。

## Step 5: 运行调试

如果 Step 0 已传入 `-y data/scene/.../{scene_file}.yaml`，优先使用输出的 `Scene run command`。

P0 清零后默认必须运行目标场景；测试环境内正常创建业务测试数据是调试必要副作用，不能仅因会创建合同、任务、审批或归档数据而跳过运行。

```bash
cd {pytest_auto_api_repo}
python run.py --local -y data/scene/asset_platform/purchaseContract/{scene_file}.yaml
```

本地 Python 版本或依赖不匹配时，可用统一环境探测脚本重新确认两类运行环境：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py doctor \
  --repo {pytest_auto_api_repo} \
  -y data/scene/asset_platform/purchaseContract/{scene_file}.yaml
```

只需要选择仓库虚拟环境并复制运行命令时，可用运行环境脚本：

```bash
cd {物料库_repo}
python skills/manual/test-scene-script-generation/scripts/runtime_env.py print-command \
  --repo {pytest_auto_api_repo} \
  -y data/scene/asset_platform/purchaseContract/{scene_file}.yaml
```

失败时查看：

```text
report/html_*
report/tmp/
logs/
```
