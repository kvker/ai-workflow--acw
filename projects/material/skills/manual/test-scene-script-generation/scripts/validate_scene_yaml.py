from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any

try:
    import yaml
except ImportError as exc:
    raise SystemExit("PyYAML is required. Install it with: python3 -m pip install PyYAML") from exc


META_KEYS = {"scene_common", "case_common"}
CACHE_RE = re.compile(r"\$cache\{([^}]+)\}")
STEPS_RE = re.compile(r"\$steps\[(\d+)\]\.response")
REDACTED_RE = re.compile(r"<(?:redacted(?:_[a-z_]+)?|phone|id_card)>", re.IGNORECASE)
SUPPORTED_ASSERT_TYPES = {
    "==",
    "!=",
    ">",
    "<",
    ">=",
    "<=",
    "len_eq",
    "len_gt",
    "len_ge",
    "len_lt",
    "len_le",
    "contains",
    "contained_by",
    "startswith",
    "endswith",
    "is_null",
    "not_null",
    "in",
    "not_in",
    "not_contains",
}
DEFAULT_ALLOWED_CACHE = {
    "login_token_admin",
    "login_token_salesman",
    "login_token_service_engineer",
    "login_token_approver",
    "tenant_id",
}
STEP_EXPORT_CACHE_KEYS = ("set_cache_vars", "export_vars", "export_sql_vars", "export_teardown_sql_vars")
STEP_PRE_REQUEST_EXPORT_KEYS = ("set_cache_vars", "export_sql_vars")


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


def load_yaml(path: Path) -> tuple[dict, list[dict]]:
    findings: list[dict] = []
    try:
        data = yaml.load(path.read_text(encoding="utf-8-sig"), Loader=LenientLoader)
    except yaml.YAMLError as exc:
        findings.append(
            finding(
                "P0",
                "YAML_PARSE_ERROR",
                str(path),
                f"YAML 无法解析: {exc}",
                "脚本无法执行。",
                "修复 YAML 语法后再运行。",
            )
        )
        return {}, findings
    if not isinstance(data, dict):
        findings.append(
            finding(
                "P0",
                "YAML_ROOT_NOT_MAPPING",
                str(path),
                "YAML 根节点不是 mapping。",
                "无法识别 scene_common 和场景定义。",
                "将文件调整为 pytest-auto-api 场景 YAML 结构。",
            )
        )
        return {}, findings
    return data, findings


def finding(level: str, code: str, location: str, message: str, impact: str, suggestion: str) -> dict:
    return {
        "level": level,
        "code": code,
        "location": location,
        "message": message,
        "impact": impact,
        "suggestion": suggestion,
    }


def walk(value: Any, path: str = "$"):
    yield path, value
    if isinstance(value, dict):
        for key, item in value.items():
            yield from walk(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from walk(item, f"{path}[{index}]")


def collect_cache_refs(value: Any) -> set[str]:
    refs: set[str] = set()
    for _, item in walk(value):
        if isinstance(item, str):
            refs.update(CACHE_RE.findall(item))
    return refs


def collect_step_refs(value: Any) -> set[int]:
    refs: set[int] = set()
    for _, item in walk(value):
        if isinstance(item, str):
            refs.update(int(match) for match in STEPS_RE.findall(item))
    return refs


def direct_case_response_count(steps: list) -> int:
    return sum(1 for step in steps if isinstance(step, dict) and bool(step.get("case_id")))


def collect_parent_step_refs(scene: dict, steps: list) -> set[int]:
    refs = collect_step_refs(scene.get("assert"))
    for step in steps:
        if not isinstance(step, dict):
            continue
        if step.get("scene_id") and not step.get("case_id"):
            continue
        refs.update(collect_step_refs(step))
    return refs


def infer_repo_root(path: Path) -> Path | None:
    for parent in [path.parent, *path.parents]:
        if (
            (parent / "data" / "scene").exists()
            or (parent / "data" / "sceneBase").exists()
            or (parent / "data" / "api").exists()
        ):
            return parent
    return None


def build_scene_index(repo_root: Path | None) -> dict[str, list[tuple[Path, dict]]]:
    if repo_root is None:
        return {}

    index: dict[str, list[tuple[Path, dict]]] = {}
    for base in (repo_root / "data" / "scene", repo_root / "data" / "sceneBase"):
        if not base.exists():
            continue
        yaml_files = list(base.rglob("*.yaml")) + list(base.rglob("*.yml"))
        for yaml_path in yaml_files:
            try:
                data = yaml.load(yaml_path.read_text(encoding="utf-8-sig"), Loader=LenientLoader)
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            for key, value in data.items():
                if key in META_KEYS or not isinstance(value, dict):
                    continue
                index.setdefault(str(key), []).append((yaml_path, value))
    return index


def build_case_index(repo_root: Path | None) -> dict[str, list[Path]]:
    if repo_root is None:
        return {}

    index: dict[str, list[Path]] = {}
    api_root = repo_root / "data" / "api"
    if not api_root.exists():
        return index

    yaml_files = list(api_root.rglob("*.yaml")) + list(api_root.rglob("*.yml"))
    for yaml_path in yaml_files:
        try:
            data = yaml.load(yaml_path.read_text(encoding="utf-8-sig"), Loader=LenientLoader)
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        for key, value in data.items():
            if key in META_KEYS or not isinstance(value, dict):
                continue
            index.setdefault(str(key), []).append(yaml_path)
    return index


def format_paths(paths: list[Path], limit: int = 5) -> str:
    unique_paths = sorted({item.resolve() for item in paths})
    text = ", ".join(str(item) for item in unique_paths[:limit])
    if len(unique_paths) > limit:
        text += ", ..."
    return text


def format_scene_locations(matches: list[tuple[Path, dict]], limit: int = 5) -> str:
    return format_paths([path for path, _ in matches], limit)


def has_redacted_value(value: Any) -> list[str]:
    paths = []
    for path, item in walk(value):
        if isinstance(item, str) and REDACTED_RE.search(item):
            paths.append(path)
    return paths


def collect_exported_caches(step: dict) -> set[str]:
    exported: set[str] = set()
    for key in STEP_EXPORT_CACHE_KEYS:
        value = step.get(key)
        if isinstance(value, dict):
            exported.update(str(name) for name in value.keys())
    return exported


def collect_pre_request_exports(step: dict) -> set[str]:
    exported: set[str] = set()
    for key in STEP_PRE_REQUEST_EXPORT_KEYS:
        value = step.get(key)
        if isinstance(value, dict):
            exported.update(str(name) for name in value.keys())
    return exported


def collect_scene_exported_caches(scene: dict) -> set[str]:
    exported: set[str] = set()
    steps = scene.get("steps")
    if not isinstance(steps, list):
        return exported
    for step in steps:
        if isinstance(step, dict):
            exported.update(collect_exported_caches(step))
    return exported


def collect_asserts(value: Any, prefix: str) -> list[tuple[str, Any]]:
    assert_items: list[tuple[str, Any]] = []
    if isinstance(value, dict):
        assert_data = value.get("assert")
        if isinstance(assert_data, dict):
            for name, item in assert_data.items():
                assert_items.append((f"{prefix}.assert.{name}", item))
        for key, item in value.items():
            if key == "assert":
                continue
            assert_items.extend(collect_asserts(item, f"{prefix}.{key}"))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            assert_items.extend(collect_asserts(item, f"{prefix}[{index}]"))
    return assert_items


def sql_items(step: dict) -> list[tuple[str, str]]:
    items = []
    for key in ("setup_sql", "teardown_sql"):
        value = step.get(key)
        if isinstance(value, str):
            items.append((key, value))
        elif isinstance(value, list):
            for sql in value:
                if isinstance(sql, str):
                    items.append((key, sql))
    return items


def looks_like_write_sql(sql: str) -> bool:
    return bool(re.match(r"^\s*(update|delete)\b", sql, flags=re.IGNORECASE))


def has_where(sql: str) -> bool:
    return bool(re.search(r"\bwhere\b", sql, flags=re.IGNORECASE))


def weak_order_by_limit(sql: str) -> bool:
    return bool(
        re.search(r"\border\s+by\s+id\s+desc\b", sql, flags=re.IGNORECASE)
        and re.search(r"\blimit\s+1\b", sql, flags=re.IGNORECASE)
    )


def validate_scene(path: Path, allowed_cache: set[str]) -> dict:
    data, findings = load_yaml(path)
    if not data:
        return {"file": str(path), "findings": findings}

    source_text = path.read_text(encoding="utf-8-sig")
    if "scene_assert:" in source_text:
        findings.append(
            finding(
                "P0",
                "SCENE_ASSERT_FORBIDDEN",
                str(path),
                "最终 YAML 中出现 scene_assert。",
                "框架约定场景级断言使用 assert，可能导致断言不生效。",
                "改为 assert。",
            )
        )
    if "TODO: 人工确认 case_id" in source_text or "case_id_status=conflict" in source_text:
        findings.append(
            finding(
                "P0",
                "UNRESOLVED_CASE_ID_TODO",
                str(path),
                "最终 YAML 仍保留未确认 case_id 的 TODO 或冲突标记。",
                "可能引用错误 case_id 或无法执行。",
                "读候选真源 YAML 后选择 case_id，或补单接口。",
            )
        )

    for redacted_path in has_redacted_value(data):
        findings.append(
            finding(
                "P0",
                "REDACTED_VALUE_USED",
                f"{path}:{redacted_path}",
                "最终 YAML 原样使用脱敏占位符。",
                "运行参数不可用，或断言基于非真实值。",
                "替换为 $cache{}、前置查询结果、SQL 结果或 TODO。",
            )
        )

    if "scene_common" not in data:
        findings.append(
            finding(
                "P0",
                "MISSING_SCENE_COMMON",
                str(path),
                "缺少 scene_common。",
                "场景公共配置不完整。",
                "补齐 scene_common。",
            )
        )

    scene_items = [(key, value) for key, value in data.items() if key not in META_KEYS and isinstance(value, dict)]
    if not scene_items:
        findings.append(
            finding(
                "P0",
                "MISSING_SCENE_ID",
                str(path),
                "未找到场景 ID 节点。",
                "没有可执行场景。",
                "添加顶级场景 ID，并在其下定义 steps。",
            )
        )
        return {"file": str(path), "findings": findings}
    if len(scene_items) > 1:
        scene_ids = ", ".join(str(scene_id) for scene_id, _ in scene_items)
        findings.append(
            finding(
                "P0",
                "MULTIPLE_SCENE_IDS_IN_FILE",
                str(path),
                f"一个 YAML 文件内存在多个业务 scene_id 顶级节点: {scene_ids}",
                "场景文件与 scene_id 不是一一对应，批量运行、定位报告和后续维护容易混淆。",
                "拆分为一个 scene_id 对应一个 YAML 脚本文件，仅保留共享 scene_common。",
            )
        )

    repo_root = infer_repo_root(path)
    scene_index = build_scene_index(repo_root)
    case_index = build_case_index(repo_root)
    for scene_id, scene in scene_items:
        if scene_index:
            matches = scene_index.get(str(scene_id), [])
            if len(matches) > 1:
                findings.append(
                    finding(
                        "P0",
                        "SCENE_ID_NOT_GLOBAL_UNIQUE",
                        f"{path}:{scene_id}",
                        f"scene_id 在 data/scene 和 data/sceneBase 全仓不唯一: {format_scene_locations(matches)}",
                        "场景引用会产生歧义，公共场景或主场景可能执行到错误链路。",
                        "重命名本次新增/修改的 scene_id，确保 data/scene/**/*.yaml 和 data/sceneBase/**/*.yaml 中全局唯一。",
                    )
                )
        validate_one_scene(path, scene_id, scene, allowed_cache, findings, scene_index, case_index)

    return {"file": str(path), "findings": findings}


def validate_one_scene(
    path: Path,
    scene_id: str,
    scene: dict,
    allowed_cache: set[str],
    findings: list[dict],
    scene_index: dict[str, list[tuple[Path, dict]]] | None = None,
    case_index: dict[str, list[Path]] | None = None,
) -> None:
    steps = scene.get("steps")
    if not isinstance(steps, list) or not steps:
        findings.append(
            finding(
                "P0",
                "MISSING_STEPS",
                f"{path}:{scene_id}.steps",
                "场景缺少非空 steps。",
                "场景无法执行业务链路。",
                "补齐 steps。",
            )
        )
        steps = []

    exported: set[str] = set(allowed_cache)
    used_cache: set[str] = set()
    assertion_count = 0
    has_business_assertion = False
    has_state_or_relation_assertion = False

    scene_index = scene_index or {}
    case_index = case_index or {}
    for step_index, step in enumerate(steps):
        location = f"{path}:{scene_id}.steps[{step_index}]"
        child_scene_exports_after_step: set[str] = set()
        if not isinstance(step, dict):
            findings.append(
                finding("P0", "INVALID_STEP", location, "step 不是 mapping。", "步骤无法执行。", "改为 mapping 结构。")
            )
            continue

        if not step.get("step_name"):
            findings.append(
                finding("P0", "MISSING_STEP_NAME", location, "step 缺少 step_name。", "影响可读性和报告定位。", "补齐 step_name。")
            )
        if not step.get("case_id") and not step.get("scene_id"):
            findings.append(
                finding("P0", "MISSING_STEP_REFERENCE", location, "step 同时缺少 case_id 和 scene_id。", "步骤无法执行。", "补齐 case_id 或 scene_id。")
            )

        case_id = step.get("case_id")
        if case_id and case_index:
            case_matches = case_index.get(str(case_id), [])
            if not case_matches:
                findings.append(
                    finding(
                        "P0",
                        "CASE_REF_NOT_FOUND",
                        location,
                        f"case_id 引用不存在: {case_id}",
                        "场景运行时无法定位单接口 case，或引用了尚未落库的草稿 ID。",
                        "先补齐单接口 YAML，或改为 data/api 中真实存在的 case_id。",
                    )
                )
            elif len({item.resolve() for item in case_matches}) > 1:
                findings.append(
                    finding(
                        "P0",
                        "CASE_REF_NOT_UNIQUE",
                        location,
                        f"case_id 引用不唯一: {case_id} -> {format_paths(case_matches)}",
                        "场景运行时可能匹配到错误接口、错误参数或错误断言。",
                        "重命名重复 case_id，确保 data/api/**/*.yaml 中全局唯一后再引用。",
                    )
                )

        child_scene_id = step.get("scene_id")
        if child_scene_id and scene_index:
            child_matches = scene_index.get(str(child_scene_id), [])
            if not child_matches:
                findings.append(
                    finding(
                        "P0",
                        "SCENE_REF_NOT_FOUND",
                        location,
                        f"scene_id 引用不存在: {child_scene_id}",
                        "场景运行时无法定位公共场景或子场景。",
                        "改为 data/scene 或 data/sceneBase 中真实存在的顶级 scene_id，或先补齐公共场景。",
                    )
                )
            elif len(child_matches) > 1:
                findings.append(
                    finding(
                        "P0",
                        "SCENE_REF_NOT_UNIQUE",
                        location,
                        f"scene_id 引用不唯一: {child_scene_id} -> {format_scene_locations(child_matches)}",
                        "场景运行时可能执行到错误公共流程或错误前置数据构造。",
                        "重命名重复 scene_id，确保 data/scene 和 data/sceneBase 中全局唯一后再引用。",
                    )
                )
            else:
                child_path, child_scene = child_matches[0]
                child_steps = child_scene.get("steps") if isinstance(child_scene, dict) else []
                child_case_count = direct_case_response_count(child_steps if isinstance(child_steps, list) else [])
                for index in sorted(collect_parent_step_refs(child_scene, child_steps if isinstance(child_steps, list) else [])):
                    if index >= child_case_count:
                        findings.append(
                            finding(
                                "P0",
                                "CHILD_SCENE_STEPS_RESPONSE_INDEX_OUT_OF_RANGE",
                                location,
                                f"引用的公共场景 {child_scene_id} 内部 $steps[{index}].response 超出该场景直接 case_id 响应范围。",
                                "公共场景内部断言或变量引用可能失败。",
                                f"检查 {child_path} 中 {child_scene_id} 的步骤索引。",
                            )
                        )
                child_scene_exports_after_step = collect_scene_exported_caches(child_scene)
        if step.get("is_cover") is True:
            data = step.get("data")
            data_keys = set(data.keys()) if isinstance(data, dict) else set()
            required_like = {"current", "size", "page", "pageSize"}
            if not data_keys & required_like and any(token in str(step.get("case_id", "")).lower() for token in ("page", "list", "query")):
                findings.append(
                    finding(
                        "P1",
                        "IS_COVER_PAGING_RISK",
                        location,
                        "分页 / 查询类 step 使用 is_cover: true 但未显式保留分页字段。",
                        "可能覆盖单接口默认参数，导致查询范围扩大或请求失败。",
                        "补齐 current/size 等字段，或移除 is_cover: true。",
                    )
                )

        pre_request_exports = collect_pre_request_exports(step)
        step_cache_refs = collect_cache_refs(step)
        used_cache.update(step_cache_refs)
        missing_refs = sorted(ref for ref in step_cache_refs if ref not in exported and ref not in pre_request_exports)
        for ref in missing_refs:
            findings.append(
                finding(
                    "P0",
                    "CACHE_REF_NOT_DEFINED",
                    location,
                    f"$cache{{{ref}}} 未在当前场景前置步骤中导出，也不在允许的外部缓存列表中。",
                    "请求、断言或 SQL 可能无法构造。",
                    "补充 set_cache_vars/export_vars/export_sql_vars，或通过 --allow-cache 声明框架固定缓存。",
                )
            )

        for key, sql in sql_items(step):
            if looks_like_write_sql(sql) and not has_where(sql):
                findings.append(
                    finding(
                        "P0",
                        "WRITE_SQL_WITHOUT_WHERE",
                        f"{location}.{key}",
                        "UPDATE / DELETE SQL 缺少 WHERE。",
                        "可能污染或误改环境数据。",
                        "补充限制到测试数据的 WHERE 条件。",
                    )
                )
            if weak_order_by_limit(sql):
                findings.append(
                    finding(
                        "P2",
                        "WEAK_SQL_SAMPLE_SELECTION",
                        f"{location}.{key}",
                        "SQL 使用 ORDER BY id DESC LIMIT 1 取数。",
                        "并发环境下可能取到其他数据。",
                        "增加业务唯一条件，例如本场景业务编号、租户、操作人或时间窗口。",
                    )
                )

        exported.update(collect_exported_caches(step))
        exported.update(child_scene_exports_after_step)

    parent_response_count = direct_case_response_count(steps)
    step_refs = collect_parent_step_refs(scene, steps)
    for index in sorted(step_refs):
        if index >= parent_response_count:
            findings.append(
                finding(
                    "P0",
                    "STEPS_RESPONSE_INDEX_OUT_OF_RANGE",
                    f"{path}:{scene_id}",
                    f"$steps[{index}].response 超出当前场景直接 case_id 响应范围。",
                    "断言或变量引用必然失败。",
                    "按当前场景直接 case_id 步骤顺序修正索引；前置 scene_id 内部步骤不计入父场景 $steps。",
                )
            )

    for location, assert_item in collect_asserts(scene, f"{path}:{scene_id}"):
        assertion_count += 1
        if not isinstance(assert_item, dict):
            findings.append(
                finding("P0", "INVALID_ASSERT_ITEM", location, "断言项不是 mapping。", "断言无法执行。", "按框架格式补齐 jsonpath/type/value。")
            )
            continue
        assert_type = assert_item.get("type")
        if assert_type is None:
            findings.append(
                finding("P0", "ASSERT_TYPE_MISSING", location, "断言缺少 type。", "断言无法执行或被跳过。", "补齐 type。")
            )
        elif str(assert_type) not in SUPPORTED_ASSERT_TYPES:
            findings.append(
                finding(
                    "P0",
                    "ASSERT_TYPE_UNSUPPORTED",
                    location,
                    f"断言 type={assert_type} 不在已知支持列表中。",
                    "断言可能无法执行。",
                    "改为框架支持的断言类型，或确认框架扩展后更新门禁允许列表。",
                )
            )
        jsonpath = str(assert_item.get("jsonpath", ""))
        value = assert_item.get("value")
        used_cache.update(collect_cache_refs(assert_item))
        if jsonpath != "$steps[0].response.code" and not jsonpath.endswith(".code"):
            has_business_assertion = True
        joined = f"{jsonpath} {value}"
        if re.search(r"(status|state|workflow|business|source|contract|archive|borrow|seal|id|no)", joined, re.IGNORECASE):
            has_state_or_relation_assertion = True

    if assertion_count == 0:
        findings.append(
            finding(
                "P1",
                "MISSING_SCENE_ASSERT",
                f"{path}:{scene_id}",
                "场景缺少 assert。",
                "场景可能只执行流程，不验证业务结果。",
                "补充来自用例预期的 L1/L2 断言。",
            )
        )
    elif not has_business_assertion:
        findings.append(
            finding(
                "P1",
                "ONLY_TECHNICAL_CODE_ASSERT",
                f"{path}:{scene_id}",
                "场景断言疑似只覆盖接口 code。",
                "业务状态或数据关联错误时可能误判通过。",
                "补充 L1 核心状态断言和 L2 关键关联断言。",
            )
        )
    elif not has_state_or_relation_assertion:
        findings.append(
            finding(
                "P1",
                "MISSING_STATE_OR_RELATION_ASSERT",
                f"{path}:{scene_id}",
                "未发现明显状态或关键关联断言。",
                "可能无法证明命中本场景数据或业务终态。",
                "补充状态、业务编号、来源单号、workflowInstanceId 等断言。",
            )
        )

    unused_exports = sorted((exported - allowed_cache) - used_cache)
    for export_name in unused_exports[:10]:
        findings.append(
            finding(
                "P2",
                "UNUSED_EXPORTED_CACHE",
                f"{path}:{scene_id}",
                f"导出变量 {export_name} 未在当前场景后续使用。",
                "可能是冗余变量或变量链路未闭环。",
                "删除无用导出，或补齐后续请求 / 断言 / 清理引用。",
            )
        )


def summarize(findings: list[dict]) -> dict[str, int]:
    return {level: sum(1 for item in findings if item["level"] == level) for level in ("P0", "P1", "P2")}


def print_text(result: dict) -> None:
    findings = result["findings"]
    counts = summarize(findings)
    print(f"Review Gate: {result['file']}")
    print(f"- P0: {counts['P0']}")
    print(f"- P1: {counts['P1']}")
    print(f"- P2: {counts['P2']}")
    if not findings:
        print("未发现门禁问题。")
        return
    for level in ("P0", "P1", "P2"):
        items = [item for item in findings if item["level"] == level]
        if not items:
            continue
        print(f"\n{level}:")
        for item in items:
            print(f"- [{item['code']}] {item['location']}")
            print(f"  问题: {item['message']}")
            print(f"  影响: {item['impact']}")
            print(f"  建议: {item['suggestion']}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Lightweight Review Gate for pytest-auto-api scene YAML.")
    parser.add_argument("yaml_file", help="Scene YAML file to validate.")
    parser.add_argument("--allow-cache", action="append", default=[], help="Known external cache key allowed in $cache{}.")
    parser.add_argument("--json", action="store_true", help="Print JSON result.")
    args = parser.parse_args()

    path = Path(args.yaml_file).expanduser().resolve()
    if not path.exists():
        raise SystemExit(f"YAML file not found: {path}")
    allowed_cache = set(DEFAULT_ALLOWED_CACHE) | {str(item) for item in args.allow_cache}
    result = validate_scene(path, allowed_cache)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print_text(result)
    if any(item["level"] == "P0" for item in result["findings"]):
        raise SystemExit(2)


if __name__ == "__main__":
    main()
