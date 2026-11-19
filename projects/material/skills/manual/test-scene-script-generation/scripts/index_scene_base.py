from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Any

try:
    import yaml
except ImportError as exc:
    raise SystemExit("PyYAML is required. Install it with: python3 -m pip install PyYAML") from exc


def find_default_repo() -> Path | None:
    env_value = os.environ.get("PYTEST_AUTO_API_REPO")
    if env_value:
        return Path(env_value).expanduser()

    current = Path.cwd().resolve()
    candidates = [
        current,
        current / "pytest_auto_api",
        current.parent / "pytest_auto_api",
        current.parent.parent / "pytest_auto_api",
    ]
    for candidate in candidates:
        if (candidate / "data").exists() and (candidate / "data" / "api").exists():
            return candidate
    return None


DEFAULT_REPO = find_default_repo()
META_KEYS = {"scene_common", "case_common"}
CACHE_RE = re.compile(r"\$cache\{([^}]+)\}")
STEP_EXPORT_CACHE_KEYS = ("set_cache_vars", "export_vars", "export_sql_vars", "export_teardown_sql_vars")
TEMPLATE_RE = re.compile(r"^\$\{\{.*\}\}$")
PAGING_KEYS = {"current", "size", "page", "pageSize", "orders"}
DOMAIN_PREFIXES = {
    "asset-platform": "asset_platform",
    "sale-platform": "sale_platform",
    "finance-platform": "finance_platform",
    "support-platform": "support_platform",
    "warehouse-platform": "warehouse_platform",
    "warehouse-logistics-platform": "warehouse_logistics_platform",
    "workflow": "workflow",
}


class LenientLoader(yaml.SafeLoader):
    pass


def construct_unknown(loader: yaml.Loader, node: yaml.Node):
    if isinstance(node, yaml.ScalarNode):
        return loader.construct_scalar(node)
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node)
    if isinstance(node, yaml.MappingNode):
        return loader.construct_mapping(node)
    return None


LenientLoader.add_constructor(None, construct_unknown)


def as_bool_false(value: Any) -> bool:
    return value is False or (isinstance(value, str) and value.lower() == "false")


def unique(items: list[str]) -> list[str]:
    seen = set()
    result = []
    for item in items:
        if item in seen:
            continue
        seen.add(item)
        result.append(item)
    return result


def walk(value: Any):
    if isinstance(value, dict):
        for key, item in value.items():
            yield key, item
            yield from walk(item)
    elif isinstance(value, list):
        for item in value:
            yield from walk(item)


def find_values(value: Any, target_key: str) -> list[str]:
    values = []
    for key, item in walk(value):
        if key == target_key and item not in (None, ""):
            values.append(str(item))
    return unique(values)


def find_cache_refs(value: Any) -> list[str]:
    refs = []
    if isinstance(value, str):
        refs.extend(CACHE_RE.findall(value))
    elif isinstance(value, dict):
        for item in value.values():
            refs.extend(find_cache_refs(item))
    elif isinstance(value, list):
        for item in value:
            refs.extend(find_cache_refs(item))
    return unique(refs)


def collect_data_keys(steps: list[Any]) -> list[str]:
    keys = []
    for step in steps:
        if not isinstance(step, dict):
            continue
        data = step.get("data")
        if isinstance(data, dict):
            keys.extend(str(key) for key in data.keys())
    return unique(keys)


def collect_export_vars(steps: list[Any]) -> list[str]:
    exports = []
    for step in steps:
        if not isinstance(step, dict):
            continue
        for export_key in STEP_EXPORT_CACHE_KEYS:
            value = step.get(export_key)
            if isinstance(value, dict):
                exports.extend(str(key) for key in value.keys())
    return unique(exports)


def is_hardcoded_leaf(value: Any) -> bool:
    if value in (None, "", [], {}):
        return False
    if isinstance(value, bool):
        return False
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            return False
        if "$cache{" in stripped or TEMPLATE_RE.match(stripped):
            return False
        return True
    if isinstance(value, (int, float)):
        return True
    return False


def collect_hardcoded_paths(value: Any, prefix: str = "") -> list[str]:
    paths = []
    if isinstance(value, dict):
        for key, item in value.items():
            if str(key) in PAGING_KEYS:
                continue
            child_prefix = f"{prefix}.{key}" if prefix else str(key)
            paths.extend(collect_hardcoded_paths(item, child_prefix))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            child_prefix = f"{prefix}[{index}]"
            paths.extend(collect_hardcoded_paths(item, child_prefix))
    elif is_hardcoded_leaf(value) and prefix:
        paths.append(prefix)
    return paths


def collect_step_hardcoded_paths(steps: list[Any]) -> list[str]:
    paths = []
    for step_index, step in enumerate(steps, start=1):
        if not isinstance(step, dict) or not isinstance(step.get("data"), dict):
            continue
        for path in collect_hardcoded_paths(step["data"]):
            paths.append(f"steps[{step_index}].data.{path}")
    return unique(paths)


def top_level_override_keys(paths: list[str]) -> list[str]:
    keys = []
    for path in paths:
        match = re.search(r"\.data\.([^.[]+)", path)
        if match:
            keys.append(match.group(1))
    return unique(keys)


def has_key(value: Any, target_keys: set[str]) -> bool:
    for key, _ in walk(value):
        if key in target_keys:
            return True
    return False


def merge_dict(base: dict, override: dict) -> dict:
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = merge_dict(merged[key], value)
        else:
            merged[key] = value
    return merged


def summarize_value(value: Any) -> Any:
    if isinstance(value, str):
        return value if len(value) <= 80 else f"{value[:77]}..."
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    if isinstance(value, list):
        return f"list[{len(value)}]"
    if isinstance(value, dict):
        return f"dict[{len(value)}]"
    return str(value)


def collect_key_data(data: Any) -> dict:
    if not isinstance(data, dict):
        return {}
    result = {}
    for key, value in data.items():
        key_text = str(key)
        if key_text in PAGING_KEYS or value in (None, "", [], {}):
            continue
        result[key_text] = summarize_value(value)
    return result


def collect_assert_keys(value: Any) -> list[str]:
    assert_data = value.get("assert") if isinstance(value, dict) else None
    if isinstance(assert_data, dict):
        return [str(key) for key in assert_data.keys()]
    return []


def collect_assert_paths(value: Any, prefix: str = "") -> list[str]:
    paths = []
    if isinstance(value, dict):
        assert_data = value.get("assert")
        if isinstance(assert_data, dict):
            for key in assert_data.keys():
                paths.append(f"{prefix}.assert.{key}" if prefix else f"assert.{key}")
        for key, item in value.items():
            if key == "assert":
                continue
            child_prefix = f"{prefix}.{key}" if prefix else str(key)
            paths.extend(collect_assert_paths(item, child_prefix))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            child_prefix = f"{prefix}[{index}]" if prefix else f"[{index}]"
            paths.extend(collect_assert_paths(item, child_prefix))
    return unique(paths)


def collect_assert_names_from_paths(paths: list[str]) -> list[str]:
    names = []
    for path in paths:
        if ".assert." in path:
            names.append(path.split(".assert.", 1)[1])
        elif path.startswith("assert."):
            names.append(path[len("assert.") :])
    return unique(names)


def load_yaml_file(source: Path, strict: bool = True) -> dict:
    try:
        data = yaml.load(source.read_text(encoding="utf-8-sig"), Loader=LenientLoader)
    except yaml.YAMLError as exc:
        if not strict:
            return {}
        raise SystemExit(f"Cannot parse YAML: {source}\n{exc}") from exc
    return data if isinstance(data, dict) else {}


def resolve_case(case_id: str, raw_cases: dict[str, dict], stack: set[str] | None = None) -> dict:
    stack = stack or set()
    if case_id in stack:
        return raw_cases.get(case_id, {})
    case = raw_cases.get(case_id)
    if not isinstance(case, dict):
        return {}

    base_id = case.get("base")
    if base_id and base_id in raw_cases:
        stack.add(case_id)
        base_case = resolve_case(str(base_id), raw_cases, stack)
        return merge_dict(base_case, case)
    return dict(case)


def build_api_case_index(repo: Path) -> dict[str, dict]:
    api_root = repo / "data" / "api"
    if not api_root.exists():
        return {}

    raw_cases: dict[str, dict] = {}
    for source in sorted(api_root.rglob("*.yaml")):
        data = load_yaml_file(source, strict=False)
        if not data:
            continue
        for case_id, case in data.items():
            if case_id in META_KEYS or not isinstance(case, dict):
                continue
            raw_cases[str(case_id)] = {**case, "_file": str(source.relative_to(repo))}

    index = {}
    for case_id, raw_case in raw_cases.items():
        resolved = resolve_case(case_id, raw_cases)
        data = resolved.get("data") if isinstance(resolved.get("data"), dict) else {}
        index[case_id] = {
            "case_id": case_id,
            "file": resolved.get("_file") or raw_case.get("_file"),
            "detail": resolved.get("detail"),
            "method": resolved.get("method"),
            "url": resolved.get("url"),
            "requestType": resolved.get("requestType"),
            "data_keys": [str(key) for key in data.keys()],
            "assert_keys": collect_assert_keys(resolved),
            "base": resolved.get("base"),
        }
    return index


def collect_step_card(index: int, step: dict, api_index: dict[str, dict]) -> dict:
    data = step.get("data")
    export_vars = []
    for export_key in STEP_EXPORT_CACHE_KEYS:
        value = step.get(export_key)
        if isinstance(value, dict):
            export_vars.extend(str(key) for key in value.keys())

    case_id = step.get("case_id")
    nested_scene_id = step.get("scene_id")
    case_info = api_index.get(str(case_id), {}) if case_id else {}

    if case_id:
        call_type = "case_id"
        ref = str(case_id)
    elif nested_scene_id:
        call_type = "scene_id"
        ref = str(nested_scene_id)
    else:
        call_type = "unknown"
        ref = ""

    card = {
        "index": index,
        "name": step.get("step_name"),
        "call_type": call_type,
        "ref": ref,
        "method": case_info.get("method"),
        "url": case_info.get("url"),
        "requestType": case_info.get("requestType"),
        "case_detail": case_info.get("detail"),
        "case_file": case_info.get("file"),
        "data_keys": [str(key) for key in data.keys()] if isinstance(data, dict) else [],
        "key_data": collect_key_data(data),
        "export_vars": unique(export_vars),
        "step_assert_keys": collect_assert_keys(step),
        "case_assert_keys": case_info.get("assert_keys") or [],
    }
    return card


def infer_domain(file_path: str, urls: list[str], allure: list[str]) -> str | None:
    for url in urls:
        parts = [part for part in str(url).split("/") if part]
        if parts:
            domain = DOMAIN_PREFIXES.get(parts[0])
            if domain:
                return domain
    lowered = " ".join([file_path, *allure]).lower()
    for token in ("base_asset", "asset"):
        if token in lowered:
            return "asset_platform"
    for token in ("base_sale", "sale"):
        if token in lowered:
            return "sale_platform"
    for token in ("base_finance", "finance"):
        if token in lowered:
            return "finance_platform"
    for token in ("base_support", "support"):
        if token in lowered:
            return "support_platform"
    if "workflow" in lowered:
        return "workflow"
    return None


def infer_module(file_path: str, urls: list[str], allure: list[str]) -> str | None:
    path_parts = Path(file_path).parts
    if "sceneBase" in path_parts:
        scene_base_index = path_parts.index("sceneBase")
        remaining_parts = path_parts[scene_base_index + 1 :]
        if len(remaining_parts) >= 3:
            return remaining_parts[1]
        if len(remaining_parts) >= 2:
            return remaining_parts[0]
    for url in urls:
        parts = [part for part in str(url).split("/") if part]
        if len(parts) >= 2:
            return parts[1].replace("-", "_")
    return next((item for item in allure if item), None)


def infer_flow_type(text: str) -> str | None:
    rules = [
        ("约谈转合同", ["约谈转合同", "待转合同"]),
        ("创建生效合同", ["生效中", "原合同"]),
        ("合同归档", ["归档"]),
        ("借阅申请", ["借阅"]),
        ("发起用印", ["用印"]),
        ("续签任务", ["续签"]),
        ("终止约谈", ["终止", "约谈"]),
        ("创建任务", ["创建", "新建"]),
        ("查询详情", ["详情"]),
        ("审批拒绝", ["审批拒绝", "拒绝"]),
        ("审批通过", ["审批通过", "审批", "通过"]),
        ("审批撤回", ["撤回"]),
        ("转派审批", ["转派"]),
    ]
    for label, keywords in rules:
        if all(keyword in text for keyword in keywords):
            return label
    return None


def infer_lifecycle(text: str) -> list[str]:
    mapping = {
        "draft": ["草稿", "未提交"],
        "pending_approval": ["待审核", "审核中", "审批中"],
        "approval_passed": ["审批通过", "通过"],
        "approval_refused": ["审批拒绝", "拒绝"],
        "effective": ["生效中"],
        "archive_pending": ["待归档"],
        "archived": ["已归档"],
        "v0": ["V0"],
        "v1": ["V1"],
        "contract_ready": ["待转合同"],
        "terminated": ["终止"],
    }
    result = []
    for label, keywords in mapping.items():
        if any(keyword in text for keyword in keywords):
            result.append(label)
    return result


def infer_business_object(urls: list[str], export_vars: list[str], scene_id: str) -> str | None:
    for url in urls:
        parts = [part for part in str(url).split("/") if part]
        for part in parts[1:]:
            if part not in {"page", "detail", "submit", "create", "update"}:
                return part.replace("-", "_")
    prefixes = []
    for var in export_vars:
        clean = re.sub(r"_(id|no|status|name|detail|page|workflow|process).*$", "", var)
        if clean and clean != var:
            prefixes.append(clean)
    if prefixes:
        return max(set(prefixes), key=prefixes.count)
    return scene_id


def classify_outputs(export_vars: list[str]) -> dict:
    business_ids = []
    business_nos = []
    workflow_vars = []
    for var in export_vars:
        lowered = var.lower()
        if any(token in lowered for token in ("workflow", "process", "task_id", "taskid")):
            workflow_vars.append(var)
        if re.search(r"(^|_)(id|record_id)$", lowered) or lowered.endswith("_id"):
            business_ids.append(var)
        if any(token in lowered for token in ("_no", "_code", "_number", "apply_no")):
            business_nos.append(var)
    return {
        "export_vars": export_vars,
        "business_ids": unique(business_ids),
        "business_nos": unique(business_nos),
        "workflow_vars": unique(workflow_vars),
    }


def build_risk_reasons(flags: dict, external_cache_refs: list[str]) -> list[str]:
    reasons = []
    if flags.get("hasAssert"):
        reasons.append("hasAssert: 公共场景包含 assert，不符合当前公共场景规范，断言应放到调用方")
    if flags.get("hasSql"):
        reasons.append("hasSql: 包含 SQL，需确认数据库环境、查询结果和副作用")
    if flags.get("hasWhile"):
        reasons.append("hasWhile: 包含循环等待，需确认耗时和退出条件")
    if flags.get("hasHardcodedData"):
        reasons.append("hasHardcodedData: data 中存在硬编码值，调用方可能需要显式覆盖")
    if flags.get("hasNestedScene"):
        reasons.append("hasNestedScene: 嵌套公共场景，需确认变量透传和副作用")
    if external_cache_refs:
        reasons.append(f"externalCacheRefs: 调用前需准备 {', '.join(external_cache_refs)}")
    return reasons


def build_usage_hint(scope_hint: dict, inputs: dict, outputs: dict, risks: dict) -> str:
    parts = []
    flow_type = scope_hint.get("flow_type") or "公共流程"
    business_object = scope_hint.get("business_object") or "业务对象"
    parts.append(f"可作为“{business_object} / {flow_type}”候选公共前置或公共动作")
    if inputs.get("required_cache_refs"):
        parts.append(f"调用前准备 {', '.join(inputs['required_cache_refs'])}")
    if outputs.get("business_ids") or outputs.get("business_nos"):
        exported = truncate(outputs.get("business_ids", []) + outputs.get("business_nos", []), 4)
        parts.append(f"后续可复用导出变量 {', '.join(exported)}")
    if risks.get("reasons"):
        parts.append("引用前必须读真源 YAML 确认风险项")
    return "；".join(parts)


def build_record(repo: Path, source: Path, scene_id: str, scene: dict, common: dict, api_index: dict[str, dict]) -> dict:
    steps = scene.get("steps") if isinstance(scene.get("steps"), list) else []
    step_names = [str(step.get("step_name")) for step in steps if isinstance(step, dict) and step.get("step_name")]
    steps_card = [
        collect_step_card(index, step, api_index)
        for index, step in enumerate(steps, start=1)
        if isinstance(step, dict)
    ]
    export_vars = collect_export_vars(steps)
    cache_refs = find_cache_refs(scene)
    external_cache_refs = [ref for ref in cache_refs if ref not in set(export_vars)]
    hardcoded_paths = collect_step_hardcoded_paths(steps)
    uses_scene_ids = [item for item in find_values(scene, "scene_id") if item != scene_id]
    urls = unique([str(card["url"]) for card in steps_card if card.get("url")])
    methods = unique([str(card["method"]) for card in steps_card if card.get("method")])
    assert_paths = collect_assert_paths(scene)
    assert_keys = collect_assert_names_from_paths(assert_paths)

    flags = {
        "isRunFalse": as_bool_false(scene.get("is_run")),
        "hasAssert": bool(assert_paths),
        "hasSql": has_key(scene, {"sql", "setup_sql", "teardown_sql"}),
        "hasWhile": has_key(scene, {"while_exists"}),
        "hasHardcodedData": bool(hardcoded_paths),
        "hasNestedScene": bool(uses_scene_ids),
    }
    allure = [common.get("allureEpic") or "", common.get("allureFeature") or "", common.get("allureStory") or ""]
    scope_text = " ".join(
        [scene_id, str(scene.get("detail") or ""), str(source), *allure, *step_names, *urls]
    )
    scope_hint = {
        "domain": infer_domain(str(source.relative_to(repo)), urls, allure),
        "module": infer_module(str(source.relative_to(repo)), urls, allure),
        "flow_type": infer_flow_type(scope_text),
        "lifecycle": infer_lifecycle(scope_text),
        "business_object": infer_business_object(urls, export_vars, scene_id),
        "confidence": "heuristic",
    }
    inputs = {
        "required_cache_refs": external_cache_refs,
        "override_keys": top_level_override_keys(hardcoded_paths),
        "hardcoded_keys": hardcoded_paths,
    }
    outputs = classify_outputs(export_vars)
    requests = {
        "urls": urls,
        "methods": methods,
        "case_ids": find_values(scene, "case_id"),
    }
    risks = {
        "flags": flags,
        "reasons": build_risk_reasons(flags, external_cache_refs),
        "needs_review": any(flags.values()) or bool(external_cache_refs),
    }

    record = {
        "scene_id": scene_id,
        "file": str(source.relative_to(repo)),
        "detail": scene.get("detail"),
        "allureEpic": common.get("allureEpic"),
        "allureFeature": common.get("allureFeature"),
        "allureStory": common.get("allureStory"),
        "is_run": scene.get("is_run"),
        "scope_hint": scope_hint,
        "steps": step_names,
        "steps_card": steps_card,
        "uses_case_ids": find_values(scene, "case_id"),
        "uses_scene_ids": uses_scene_ids,
        "input_data_keys": collect_data_keys(steps),
        "export_vars": export_vars,
        "assert_keys": assert_keys,
        "assert_paths": assert_paths,
        "cache_refs": cache_refs,
        "external_cache_refs": external_cache_refs,
        "hardcoded_data_paths": hardcoded_paths,
        "suggest_override_keys": top_level_override_keys(hardcoded_paths),
        "inputs": inputs,
        "outputs": outputs,
        "requests": requests,
        "risks": risks,
        "flags": flags,
        "needs_review": any(flags.values()) or bool(external_cache_refs),
    }
    record["usage_hint"] = build_usage_hint(scope_hint, inputs, outputs, risks)
    return record


def load_records(repo: Path, api_index: dict[str, dict]) -> list[dict]:
    scene_base = repo / "data" / "sceneBase"
    if not scene_base.exists():
        raise SystemExit(f"sceneBase directory not found: {scene_base}")

    records = []
    for source in sorted(scene_base.rglob("*.yaml")):
        data = load_yaml_file(source)
        if not data:
            continue

        common = data.get("scene_common") or data.get("case_common") or {}
        common = common if isinstance(common, dict) else {}
        for key, value in data.items():
            if key in META_KEYS or not isinstance(value, dict):
                continue
            records.append(build_record(repo, source, str(key), value, common, api_index))

    return records


def expand_keywords(keywords: list[str]) -> list[str]:
    expanded = []
    known_terms = [
        "审批",
        "通过",
        "拒绝",
        "驳回",
        "撤回",
        "转派",
        "进场",
        "退场",
        "调拨",
        "入库",
        "出库",
        "工单",
        "维修",
        "清洗",
        "保养",
        "翻新",
        "检修",
        "技改",
    ]
    for keyword in keywords:
        normalized = keyword.strip()
        if not normalized:
            continue
        expanded.append(normalized)
        for part in re.split(r"[\s,，/|+；;:_-]+", normalized):
            if part:
                expanded.append(part)
        for term in known_terms:
            if term in normalized:
                expanded.append(term)
    return unique(expanded)


def score_record(record: dict, keywords: list[str]) -> int:
    if not keywords:
        return 0

    fields = {
        "scene_id": [record["scene_id"]],
        "detail": [record.get("detail") or ""],
        "allure": [
            record.get("allureEpic") or "",
            record.get("allureFeature") or "",
            record.get("allureStory") or "",
        ],
        "steps": record.get("steps") or [],
        "file": [record.get("file") or ""],
        "case_ids": record.get("uses_case_ids") or [],
        "scene_ids": record.get("uses_scene_ids") or [],
        "data_keys": record.get("input_data_keys") or [],
        "urls": record.get("requests", {}).get("urls") or [],
        "scope": list((record.get("scope_hint") or {}).values()),
        "usage": [record.get("usage_hint") or ""],
    }
    weights = {
        "scene_id": 100,
        "detail": 80,
        "allure": 60,
        "steps": 40,
        "urls": 45,
        "scope": 45,
        "file": 25,
        "case_ids": 15,
        "scene_ids": 15,
        "data_keys": 10,
        "usage": 20,
    }

    score = 0
    for keyword in keywords:
        lowered = keyword.lower()
        for field_name, values in fields.items():
            for value in values:
                if lowered and lowered in str(value).lower():
                    score += weights[field_name]
    return score


def filter_records(records: list[dict], scene_id: str | None, keywords: list[str]) -> list[dict]:
    if scene_id:
        return [record for record in records if record["scene_id"] == scene_id]

    if not keywords:
        return records

    expanded_keywords = expand_keywords(keywords)
    scored = []
    for record in records:
        score = score_record(record, expanded_keywords)
        if score > 0:
            scored.append((score, record))
    scored.sort(key=lambda item: (-item[0], item[1]["scene_id"]))
    return [{**record, "score": score} for score, record in scored]


def truncate(items: list[str], limit: int) -> list[str]:
    if len(items) <= limit:
        return items
    return items[:limit] + [f"...(+{len(items) - limit})"]


def format_scope(scope_hint: dict) -> str:
    if not scope_hint:
        return ""
    parts = []
    for key in ("domain", "module", "business_object", "flow_type"):
        value = scope_hint.get(key)
        if value:
            parts.append(str(value))
    lifecycle = scope_hint.get("lifecycle") or []
    if lifecycle:
        parts.append("lifecycle=" + ",".join(lifecycle))
    return " / ".join(parts)


def print_card(records: list[dict]) -> None:
    for record in records:
        prefix = f"[score={record['score']}] " if "score" in record else ""
        print(f"{prefix}{record['scene_id']}")
        print(f"  file: {record['file']}")
        if record.get("detail"):
            print(f"  detail: {record['detail']}")
        scope = format_scope(record.get("scope_hint") or {})
        if scope:
            print(f"  scope_hint: {scope}")
        if record.get("usage_hint"):
            print(f"  usage_hint: {record['usage_hint']}")

        requests = record.get("requests") or {}
        urls = requests.get("urls") or []
        if urls:
            print("  requests:")
            for url in truncate(urls, 8):
                if url.startswith("...("):
                    print(f"    - {url}")
                    continue
                methods = [
                    card.get("method")
                    for card in record.get("steps_card", [])
                    if card.get("url") == url and card.get("method")
                ]
                method_text = "/".join(unique([str(item) for item in methods])) if methods else "-"
                print(f"    - {method_text} {url}")

        steps_card = record.get("steps_card") or []
        if steps_card:
            print("  steps_card:")
            for card in steps_card[:8]:
                ref = card.get("ref") or "-"
                call_type = card.get("call_type") or "-"
                method = card.get("method") or "-"
                url = card.get("url") or "-"
                print(f"    {card.get('index')}. {card.get('name')}")
                print(f"       {call_type}: {ref}")
                if card.get("url") or card.get("method"):
                    print(f"       request: {method} {url}")
                if card.get("data_keys"):
                    print(f"       data_keys: {', '.join(card['data_keys'])}")
                if card.get("key_data"):
                    key_data = ", ".join(f"{key}={value}" for key, value in card["key_data"].items())
                    print(f"       key_data: {key_data}")
                if card.get("export_vars"):
                    print(f"       export_vars: {', '.join(truncate(card['export_vars'], 8))}")
                if card.get("case_assert_keys") or card.get("step_assert_keys"):
                    assert_keys = unique((card.get("step_assert_keys") or []) + (card.get("case_assert_keys") or []))
                    print(f"       assert_keys: {', '.join(truncate(assert_keys, 6))}")
            if len(steps_card) > 8:
                print(f"    ...(+{len(steps_card) - 8} steps)")

        inputs = record.get("inputs") or {}
        if inputs.get("required_cache_refs") or inputs.get("override_keys"):
            print("  inputs:")
            if inputs.get("required_cache_refs"):
                print(f"    required_cache_refs: {', '.join(inputs['required_cache_refs'])}")
            if inputs.get("override_keys"):
                print(f"    override_keys: {', '.join(inputs['override_keys'])}")

        outputs = record.get("outputs") or {}
        if outputs.get("business_ids") or outputs.get("business_nos") or outputs.get("workflow_vars") or outputs.get("export_vars"):
            print("  outputs:")
            if outputs.get("business_ids"):
                print(f"    business_ids: {', '.join(truncate(outputs['business_ids'], 8))}")
            if outputs.get("business_nos"):
                print(f"    business_nos: {', '.join(truncate(outputs['business_nos'], 8))}")
            if outputs.get("workflow_vars"):
                print(f"    workflow_vars: {', '.join(truncate(outputs['workflow_vars'], 8))}")
            if outputs.get("export_vars"):
                print(f"    export_vars: {', '.join(truncate(outputs['export_vars'], 12))}")

        risks = record.get("risks") or {}
        reasons = risks.get("reasons") or []
        if reasons:
            print("  risks:")
            for reason in reasons:
                print(f"    - {reason}")
        print()


def print_text(records: list[dict]) -> None:
    for record in records:
        prefix = f"[score={record['score']}] " if "score" in record else ""
        print(f"{prefix}{record['scene_id']}")
        print(f"  file: {record['file']}")
        if record.get("detail"):
            print(f"  detail: {record['detail']}")
        allure = " / ".join(
            item for item in [record.get("allureEpic"), record.get("allureFeature"), record.get("allureStory")] if item
        )
        if allure:
            print(f"  allure: {allure}")
        if record.get("steps"):
            print(f"  steps: {' | '.join(truncate(record['steps'], 5))}")
        if record.get("input_data_keys"):
            print(f"  input_data_keys: {', '.join(record['input_data_keys'])}")
        if record.get("export_vars"):
            print(f"  export_vars: {', '.join(record['export_vars'])}")
        if record.get("external_cache_refs"):
            print(f"  external_cache_refs: {', '.join(record['external_cache_refs'])}")
        if record.get("uses_case_ids"):
            print(f"  uses_case_ids: {', '.join(truncate(record['uses_case_ids'], 8))}")
        if record.get("uses_scene_ids"):
            print(f"  uses_scene_ids: {', '.join(record['uses_scene_ids'])}")
        active_flags = [key for key, value in record.get("flags", {}).items() if value]
        if active_flags:
            print(f"  flags: {', '.join(active_flags)}")
        if record.get("suggest_override_keys"):
            print(f"  suggest_override_keys: {', '.join(record['suggest_override_keys'])}")
        if record.get("hardcoded_data_paths"):
            print(f"  hardcoded_data_paths: {', '.join(truncate(record['hardcoded_data_paths'], 8))}")
        print()


def main() -> None:
    parser = argparse.ArgumentParser(description="Index pytest-auto-api sceneBase YAML files.")
    parser.add_argument(
        "--repo",
        default=str(DEFAULT_REPO) if DEFAULT_REPO else None,
        help="pytest_auto_api repository root. Defaults to PYTEST_AUTO_API_REPO or a nearby pytest_auto_api directory.",
    )
    parser.add_argument("--scene-id", default=None, help="Return only this exact scene_id.")
    parser.add_argument(
        "--keyword",
        action="append",
        default=[],
        help="Keyword to search in scene_id, detail, allure, steps, file, case_id, scene_id and data keys.",
    )
    parser.add_argument("--json", action="store_true", help="Print JSON output.")
    parser.add_argument("--legacy", action="store_true", help="Print the original compact text output.")
    parser.add_argument("--limit", type=int, default=20, help="Maximum records to print. Use 0 for no limit.")
    args = parser.parse_args()

    if not args.repo:
        raise SystemExit("Repository not found. Pass --repo or set PYTEST_AUTO_API_REPO.")
    repo = Path(args.repo).expanduser().resolve()
    if not repo.exists():
        raise SystemExit(f"Repository not found: {repo}")

    api_index = build_api_case_index(repo)
    records = filter_records(load_records(repo, api_index), args.scene_id, args.keyword)
    if args.limit > 0:
        records = records[: args.limit]

    if args.json:
        print(json.dumps(records, ensure_ascii=False, indent=2))
    elif args.legacy:
        print_text(records)
        if args.scene_id and not records:
            raise SystemExit(f"scene_id not found: {args.scene_id}")
    else:
        print_card(records)
        if args.scene_id and not records:
            raise SystemExit(f"scene_id not found: {args.scene_id}")


if __name__ == "__main__":
    main()
