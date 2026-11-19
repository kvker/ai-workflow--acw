from __future__ import annotations

import argparse
import json
import re
from copy import deepcopy
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

try:
    import yaml
except ImportError as exc:
    raise SystemExit("PyYAML is required. Install it with: python3 -m pip install PyYAML") from exc


META_KEYS = {"case_common", "scene_common"}
SEGMENT_RE = re.compile(r"[^a-zA-Z0-9]+")
CAMEL_RE = re.compile(r"(?<!^)(?=[A-Z])")
CASE_SUFFIX_RE = re.compile(r"_(?:\d+)$")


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


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def load_yaml(path: Path) -> dict:
    try:
        data = yaml.load(path.read_text(encoding="utf-8-sig"), Loader=LenientLoader)
    except yaml.YAMLError:
        return {}
    return data if isinstance(data, dict) else {}


def slug(value: str) -> str:
    value = CAMEL_RE.sub("_", value)
    value = SEGMENT_RE.sub("_", value).strip("_").lower()
    return value or "request"


def normalize_path(request: dict) -> str:
    path = request.get("path")
    if isinstance(path, str) and path:
        return path
    url = request.get("url")
    if isinstance(url, str) and url:
        parsed = urlparse(url)
        return parsed.path or url
    return ""


def normalize_method(request: dict) -> str:
    return str(request.get("method") or "GET").upper()


def normalize_request_type(request: dict) -> str:
    request_type = request.get("requestType")
    if request_type:
        return str(request_type)
    method = normalize_method(request)
    if method == "GET":
        return "params"
    if request.get("requestBody") is not None:
        return "json"
    if request.get("query"):
        return "params"
    return "none"


def request_data(request: dict) -> Any:
    request_type = normalize_request_type(request)
    if request_type == "params":
        return request.get("query") or {}
    if request_type == "json":
        return request.get("requestBody") or request.get("body") or {}
    if request_type == "data":
        body = request.get("requestBody")
        if isinstance(body, dict):
            return body
        raw = request.get("rawRequestBody")
        return raw if raw is not None else {}
    return {}


def response_code(request: dict) -> Any:
    response = request.get("responseBody")
    if isinstance(response, dict):
        return response.get("code")
    response = request.get("response")
    if isinstance(response, dict):
        body = response.get("body")
        if isinstance(body, dict):
            return body.get("code")
        return response.get("code")
    return None


def value_shape(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key): value_shape(item) for key, item in sorted(value.items())}
    if isinstance(value, list):
        if not value:
            return ["list", "empty"]
        return ["list", len(value), value_shape(value[0])]
    if value is None:
        return "null"
    return type(value).__name__


def diff_shape(base: Any, current: Any, prefix: str = "data") -> list[str]:
    problems: list[str] = []
    if isinstance(base, dict) and isinstance(current, dict):
        base_keys = set(base.keys())
        current_keys = set(current.keys())
        for key in sorted(current_keys - base_keys):
            problems.append(f"{prefix}.{key}: request 新增字段")
        for key in sorted(base_keys - current_keys):
            problems.append(f"{prefix}.{key}: request 缺少基础 case 字段")
        for key in sorted(base_keys & current_keys):
            problems.extend(diff_shape(base[key], current[key], f"{prefix}.{key}"))
        return problems
    if isinstance(base, list) or isinstance(current, list):
        if value_shape(base) != value_shape(current):
            problems.append(f"{prefix}: 数组结构或元素数量变化")
        return problems
    if isinstance(base, dict) != isinstance(current, dict):
        problems.append(f"{prefix}: 对象结构变化")
    return problems


def deep_diff_values(base: Any, current: Any) -> Any:
    if isinstance(base, dict) and isinstance(current, dict):
        result = {}
        for key in sorted(current.keys()):
            if key not in base:
                result[key] = current[key]
                continue
            child = deep_diff_values(base[key], current[key])
            if child is not None:
                result[key] = child
        return result or None
    if isinstance(base, list) and isinstance(current, list):
        return current if base != current else None
    return current if base != current else None


def clean_headers(content_type: str | None, token: str | None = None) -> dict:
    result = {}
    if content_type:
        result["Content-Type"] = content_type
    result["token"] = token or "$cache{login_token_admin}"
    return result


def discover_cases(repo: Path, platform: str | None, module: str | None) -> list[dict]:
    roots = []
    api_root = repo / "data" / "api"
    if platform and module:
        roots.append(api_root / platform / module)
    elif platform:
        roots.append(api_root / platform)
    else:
        roots.append(api_root)

    cases = []
    for root in roots:
        if not root.exists():
            continue
        for path in root.rglob("*.yaml"):
            data = load_yaml(path)
            case_common = data.get("case_common") if isinstance(data.get("case_common"), dict) else {}
            for case_id, case in data.items():
                if case_id in META_KEYS or not isinstance(case, dict):
                    continue
                cases.append({"path": str(path), "case_id": str(case_id), "case": case, "case_common": case_common})
    return cases


def resolve_inherited_case(case_id: str, cases_by_id: dict[str, dict]) -> dict:
    case = deepcopy(cases_by_id.get(case_id, {}))
    base_id = case.get("base")
    if isinstance(base_id, str) and base_id in cases_by_id:
        base = resolve_inherited_case(base_id, cases_by_id)
        merged = deepcopy(base)
        merged.update(case)
        if isinstance(base.get("headers"), dict) and isinstance(case.get("headers"), dict):
            headers = deepcopy(base["headers"])
            headers.update(case["headers"])
            merged["headers"] = headers
        if isinstance(base.get("data"), dict) and isinstance(case.get("data"), dict):
            data = deepcopy(base["data"])
            data.update(case["data"])
            merged["data"] = data
        return merged
    return case


def find_candidates(request: dict, cases: list[dict]) -> list[dict]:
    path = normalize_path(request)
    method = normalize_method(request)
    cases_by_id = {item["case_id"]: item["case"] for item in cases}
    candidates = []
    for item in cases:
        inherited = resolve_inherited_case(item["case_id"], cases_by_id)
        if inherited.get("url") != path:
            continue
        if str(inherited.get("method", "")).upper() != method:
            continue
        base_data = inherited.get("data") or {}
        current_data = request_data(request)
        shape_diff = diff_shape(base_data, current_data)
        request_type_changed = str(inherited.get("requestType", "")) != normalize_request_type(request)
        content_type = request.get("requestContentType")
        inherited_headers = inherited.get("headers") if isinstance(inherited.get("headers"), dict) else {}
        inherited_content_type = inherited_headers.get("Content-Type") or inherited_headers.get("content-type")
        content_type_changed = bool(content_type and inherited_content_type and content_type != inherited_content_type)
        can_use_base = not shape_diff and not request_type_changed and not content_type_changed
        candidates.append(
            {
                "case_id": item["case_id"],
                "file": item["path"],
                "case_common": item.get("case_common") or {},
                "token": inherited_headers.get("token"),
                "can_use_base": can_use_base,
                "shape_diff": shape_diff,
                "request_type_changed": request_type_changed,
                "content_type_changed": content_type_changed,
                "changed_data": deep_diff_values(base_data, current_data) if can_use_base else None,
            }
        )
    return candidates


def strip_known_prefix(value: str, prefixes: list[str]) -> str:
    result = value
    changed = True
    while changed:
        changed = False
        for prefix in prefixes:
            normalized = prefix.strip("_")
            if normalized and result.startswith(f"{normalized}_"):
                result = result[len(normalized) + 1 :]
                changed = True
    return result or value


def base_prefix(case_id: str) -> str:
    return CASE_SUFFIX_RE.sub("", case_id)


def suggest_names(request: dict, platform: str, module: str, suffix: str | None, base_candidate: dict | None = None) -> dict:
    if base_candidate:
        base = base_prefix(base_candidate["case_id"])
        case_id = f"{base}_{slug(suffix)}_01" if suffix else f"{base}_scenario_01"
        return {
            "function": strip_known_prefix(base, [slug(platform), slug(module)]),
            "file_name": Path(base_candidate["file"]).name,
            "case_id": case_id,
        }

    path_segments = request.get("pathSegments")
    if isinstance(path_segments, list) and path_segments:
        parts = [slug(str(item)) for item in path_segments[-3:]]
    else:
        parts = [slug(item) for item in normalize_path(request).split("/") if item][-3:]
    suggested = slug(str(request.get("suggestedName") or "_".join(parts)))
    platform_slug = slug(platform)
    module_slug = slug(module)
    function = strip_known_prefix(suggested, [platform_slug, module_slug])
    case_base = f"{platform_slug}_{module_slug}_{function}"
    case_id = f"{case_base}_{suffix}_01" if suffix else f"{case_base}_01"
    return {
        "function": function,
        "file_name": f"{case_base}.yaml",
        "case_id": case_id,
    }


def suggest_from_related_candidate(related_candidate: dict, suffix: str | None) -> dict:
    base = base_prefix(related_candidate["case_id"])
    case_id = f"{base}_{slug(suffix)}_01" if suffix else f"{base}_scenario_01"
    return {
        "function": base,
        "file_name": Path(related_candidate["file"]).name,
        "case_id": case_id,
    }


def yaml_block(data: Any, indent: int = 0) -> list[str]:
    dumped = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False).splitlines()
    return [" " * indent + line for line in dumped]


def build_yaml_snippet(
    request: dict,
    platform: str,
    module: str,
    module_name: str,
    suffix: str | None,
    base_candidate: dict | None,
    related_candidate: dict | None = None,
) -> str:
    names = suggest_names(request, platform, module, suffix, base_candidate)
    if not base_candidate and related_candidate:
        names = suggest_from_related_candidate(related_candidate, suffix)
    case_id = names["case_id"]
    detail = request.get("suggestedName") or f"正向-{normalize_path(request).rstrip('/').split('/')[-1]}请求成功"
    current_data = request_data(request)

    if base_candidate and base_candidate.get("can_use_base"):
        changed_data = base_candidate.get("changed_data") or current_data
        snippet = {
            case_id: {
                "base": base_candidate["case_id"],
                "detail": str(detail),
                "data": changed_data or {},
            }
        }
    else:
        headers = clean_headers(request.get("requestContentType"), related_candidate.get("token") if related_candidate else None)
        code = response_code(request)
        code_value = str(code) if code is not None else "0"
        case_common = related_candidate.get("case_common") if related_candidate else None
        snippet = {
            "case_common": case_common or {
                "allureEpic": f"{platform}接口",
                "allureFeature": module_name,
                "allureStory": names["function"],
            },
            case_id: {
                "host": "${{host()}}",
                "url": normalize_path(request),
                "method": normalize_method(request),
                "detail": str(detail),
                "headers": headers,
                "requestType": normalize_request_type(request),
                "is_run": True,
                "data": current_data or {},
                "dependence_case": False,
                "assert": {
                    "code": {
                        "jsonpath": "$.code",
                        "type": "==",
                        "value": code_value,
                        "AssertType": None,
                    }
                },
            },
        }
    return yaml.safe_dump(snippet, allow_unicode=True, sort_keys=False, default_flow_style=False)


def build_report(request: dict, repo: Path, platform: str, module: str, module_name: str, suffix: str | None) -> dict:
    cases = discover_cases(repo, platform, module)
    candidates = find_candidates(request, cases)
    base_candidates = [item for item in candidates if item["can_use_base"]]
    selected_base = base_candidates[0] if base_candidates else None
    related_candidate = selected_base or (candidates[0] if candidates else None)
    names = suggest_names(request, platform, module, suffix, selected_base)
    if not selected_base and related_candidate:
        names = suggest_from_related_candidate(related_candidate, suffix)
    target_file = Path(related_candidate["file"]) if related_candidate else repo / "data" / "api" / platform / module / names["file_name"]
    recommendation = "base_derived" if selected_base else "full_case"
    return {
        "request": {
            "method": normalize_method(request),
            "path": normalize_path(request),
            "requestType": normalize_request_type(request),
            "requestContentType": request.get("requestContentType"),
            "dataShape": value_shape(request_data(request)),
            "responseCode": response_code(request),
        },
        "target": {
            "file": str(target_file),
            "case_id": names["case_id"],
            "function": names["function"],
        },
        "recommendation": recommendation,
        "selected_base": selected_base,
        "candidates": candidates[:10],
        "yaml_snippet": build_yaml_snippet(request, platform, module, module_name, suffix, selected_base, related_candidate),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a single API YAML draft from one recording request JSON.")
    parser.add_argument("--request", required=True, help="Path to one request JSON object or request array.")
    parser.add_argument("--index", type=int, help="When --request is an array, select request by 0-based index.")
    parser.add_argument("--repo", required=True, help="pytest-auto-api repository path.")
    parser.add_argument("--platform", required=True, help="dir_platform, e.g. asset_platform.")
    parser.add_argument("--module", required=True, help="module directory, e.g. purchaseContract.")
    parser.add_argument("--module-name", default=None, help="Human-readable module name for case_common.")
    parser.add_argument("--suffix", help="Semantic suffix for scenario-specific positive case, without trailing _01.")
    parser.add_argument("--out", help="Optional JSON report output path.")
    parser.add_argument("--yaml-out", help="Optional YAML snippet output path.")
    args = parser.parse_args()

    raw = load_json(Path(args.request).expanduser())
    if isinstance(raw, list):
        if args.index is None:
            raise SystemExit("--index is required when --request is a JSON array")
        request = raw[args.index]
    elif isinstance(raw, dict):
        request = raw
    else:
        raise SystemExit("request JSON must be an object or array")
    if not isinstance(request, dict):
        raise SystemExit("selected request is not an object")

    repo = Path(args.repo).expanduser().resolve()
    report = build_report(
        request=request,
        repo=repo,
        platform=args.platform,
        module=args.module,
        module_name=args.module_name or args.module,
        suffix=args.suffix,
    )
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).expanduser().write_text(text, encoding="utf-8")
    else:
        print(text)
    if args.yaml_out:
        Path(args.yaml_out).expanduser().write_text(report["yaml_snippet"], encoding="utf-8")


if __name__ == "__main__":
    main()
