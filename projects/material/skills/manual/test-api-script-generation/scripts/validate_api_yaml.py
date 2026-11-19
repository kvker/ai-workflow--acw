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


META_KEYS = {"case_common", "scene_common"}
ALLOWED_REQUEST_TYPES = {"json", "params", "data", "none"}
SUPPORTED_ASSERT_TYPES = {
    "==",
    "!=",
    ">",
    "<",
    ">=",
    "<=",
    "gt",
    "ge",
    "lt",
    "le",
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
PLACEHOLDER_RE = re.compile(
    r"(?<!\$)\{(?:YYYY-MM-DD|author|dir_platform|module|function|path|method|detail|requestContentType|"
    r"requestType|scenario_suffix|scenario_detail|url_prefix|module_path|function_path|platform_name|"
    r"module_name|function_name)\}"
)
REDACTED_RE = re.compile(r"<(?:redacted(?:_[a-z_]+)?|phone|id_card)>|\*{2,}", re.IGNORECASE)
FULL_URL_RE = re.compile(r"^https?://", re.IGNORECASE)
TOKEN_CACHE_RE = re.compile(r"^\$cache\{login_token_[^}]+\}$")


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


def finding(level: str, code: str, location: str, message: str, impact: str, suggestion: str) -> dict:
    return {
        "level": level,
        "code": code,
        "location": location,
        "message": message,
        "impact": impact,
        "suggestion": suggestion,
    }


def load_yaml(path: Path) -> tuple[dict, list[dict]]:
    findings: list[dict] = []
    try:
        data = yaml.load(path.read_text(encoding="utf-8-sig"), Loader=LenientLoader)
    except yaml.YAMLError as exc:
        findings.append(
            finding("P0", "YAML_PARSE_ERROR", str(path), f"YAML 无法解析: {exc}", "脚本无法执行。", "修复 YAML 语法。")
        )
        return {}, findings
    if not isinstance(data, dict):
        findings.append(
            finding("P0", "YAML_ROOT_NOT_MAPPING", str(path), "YAML 根节点不是 mapping。", "无法识别 case。", "调整为 pytest-auto-api 单接口 YAML 结构。")
        )
        return {}, findings
    return data, findings


def walk(value: Any, path: str = "$"):
    yield path, value
    if isinstance(value, dict):
        for key, item in value.items():
            yield from walk(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from walk(item, f"{path}[{index}]")


def get_headers(case: dict) -> dict:
    headers = case.get("headers")
    return headers if isinstance(headers, dict) else {}


def get_asserts(case: dict) -> dict:
    asserts = case.get("assert")
    return asserts if isinstance(asserts, dict) else {}


def get_code_assert(case: dict) -> dict | None:
    asserts = get_asserts(case)
    code_assert = asserts.get("code")
    return code_assert if isinstance(code_assert, dict) else None


def case_items(data: dict) -> dict[str, dict]:
    return {str(key): value for key, value in data.items() if key not in META_KEYS and isinstance(value, dict)}


def infer_repo_root(path: Path) -> Path | None:
    for parent in [path.parent, *path.parents]:
        if (parent / "data" / "api").exists():
            return parent
    return None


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
        for case_id in case_items(data):
            index.setdefault(case_id, []).append(yaml_path)
    return index


def resolve_case_field(all_cases: dict[str, dict], case_id: str, field: str) -> Any:
    seen: set[str] = set()
    current_id = case_id
    while current_id and current_id not in seen:
        seen.add(current_id)
        current = all_cases.get(current_id)
        if not isinstance(current, dict):
            return None
        if field in current:
            return current.get(field)
        base_id = current.get("base")
        current_id = str(base_id) if base_id else ""
    return None


def normalize_endpoint_url(url: Any) -> str | None:
    if not isinstance(url, str):
        return None
    text = url.strip()
    if not text:
        return None
    text = text.split("?", 1)[0]
    text = re.sub(r"/+", "/", text)
    if len(text) > 1:
        text = text.rstrip("/")
    return text


def endpoint_signatures(all_cases: dict[str, dict]) -> dict[tuple[str, str], list[str]]:
    signatures: dict[tuple[str, str], list[str]] = {}
    for case_id in all_cases:
        method = resolve_case_field(all_cases, case_id, "method")
        url = resolve_case_field(all_cases, case_id, "url")
        normalized_url = normalize_endpoint_url(url)
        if not method or not normalized_url:
            continue
        signature = (str(method).strip().upper(), normalized_url)
        signatures.setdefault(signature, []).append(case_id)
    return signatures


def format_signature(signature: tuple[str, str], case_ids: list[str]) -> str:
    examples = ", ".join(case_ids[:3])
    if len(case_ids) > 3:
        examples += ", ..."
    return f"{signature[0]} {signature[1]} ({examples})"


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


def compare_base_data_shape(base_data: Any, child_data: Any) -> list[str]:
    problems: list[str] = []
    if not isinstance(child_data, dict):
        return problems
    if not isinstance(base_data, dict):
        problems.append("base data 不是 mapping，但派生 case 覆盖了 data")
        return problems
    for key, child_value in child_data.items():
        if key not in base_data:
            problems.append(f"派生 data 新增字段 {key}")
            continue
        base_value = base_data[key]
        if isinstance(child_value, dict) and isinstance(base_value, dict):
            nested = compare_base_data_shape(base_value, child_value)
            problems.extend(f"{key}.{item}" for item in nested)
        elif isinstance(child_value, list) or isinstance(base_value, list):
            if value_shape(child_value) != value_shape(base_value):
                problems.append(f"字段 {key} 的数组结构或元素数量变化")
        elif isinstance(child_value, dict) != isinstance(base_value, dict):
            problems.append(f"字段 {key} 的结构类型变化")
    return problems


def validate_api_yaml(path: Path, recording_mode: bool, selected_case_ids: set[str] | None = None) -> dict:
    data, findings = load_yaml(path)
    if not data:
        return {"file": str(path), "findings": findings}

    source_text = path.read_text(encoding="utf-8-sig")
    if "case_common" not in data:
        findings.append(
            finding("P0", "MISSING_CASE_COMMON", str(path), "缺少 case_common。", "报告分组和用例元信息不完整。", "补齐 case_common。")
        )

    for placeholder in sorted(set(PLACEHOLDER_RE.findall(source_text))):
        findings.append(
            finding("P0", "UNRESOLVED_TEMPLATE_PLACEHOLDER", str(path), f"仍保留模板占位符 {placeholder}。", "生成的 YAML 不是最终可运行脚本。", "替换为真实值或删除不适用片段。")
        )

    if "field1: \"value1\"" in source_text or "field1: value1" in source_text:
        findings.append(
            finding("P0", "UNRESOLVED_SAMPLE_DATA", str(path), "仍保留模板样例字段 field1/value1。", "请求参数不是业务真实参数。", "替换为 curl / 录制 request 的真实参数。")
        )

    all_cases = case_items(data)
    cases = all_cases
    if selected_case_ids:
        cases = {case_id: case for case_id, case in all_cases.items() if case_id in selected_case_ids}
        missing_selected = sorted(selected_case_ids - set(cases))
        for case_id in missing_selected:
            findings.append(
                finding("P0", "SELECTED_CASE_NOT_FOUND", str(path), f"指定 case_id 不存在: {case_id}", "无法校验本次新增或修改的 case。", "确认 case_id 或先写入目标 YAML。")
            )

    if not all_cases:
        findings.append(
            finding("P0", "MISSING_CASE", str(path), "未找到单接口 case。", "没有可运行用例。", "添加至少一个正向 case。")
        )
        return {"file": str(path), "findings": findings}
    if selected_case_ids and not cases:
        return {"file": str(path), "findings": findings}

    signatures = endpoint_signatures(all_cases)
    if len(signatures) > 1:
        signature_text = "; ".join(format_signature(signature, case_ids) for signature, case_ids in sorted(signatures.items()))
        findings.append(
            finding(
                "P0",
                "API_YAML_MIXED_ENDPOINT_SIGNATURES",
                str(path),
                f"同一个单接口 YAML 包含多个接口签名: {signature_text}",
                "场景匹配 case_id 时可能把不同接口误认为同一组用例，base 继承和维护边界也会失效。",
                "按 method + url 拆分到不同 YAML；同一个 YAML 只保留同一接口签名下的基础、正向分支或异常 case。",
            )
        )

    case_index = build_case_index(infer_repo_root(path))
    if case_index:
        for case_id in sorted(all_cases):
            paths = sorted({item.resolve() for item in case_index.get(case_id, [])})
            if len(paths) > 1:
                locations = ", ".join(str(item) for item in paths[:5])
                if len(paths) > 5:
                    locations += ", ..."
                findings.append(
                    finding(
                        "P0",
                        "CASE_ID_NOT_GLOBAL_UNIQUE",
                        f"{path}:{case_id}",
                        f"case_id 在 data/api 全仓不唯一: {locations}",
                        "场景脚本按 case_id 引用时会出现歧义，可能执行到错误接口或错误参数。",
                        "重命名本次新增/修改的 case_id，或合并重复定义，确保 data/api/**/*.yaml 中全局唯一。",
                    )
                )

    for case_id, case in cases.items():
        location = f"{path}:{case_id}"
        base_id = case.get("base")
        if base_id and base_id not in all_cases:
            findings.append(
                finding("P0", "BASE_CASE_NOT_FOUND", location, f"base 引用不存在: {base_id}", "派生用例无法展开。", "改为真实存在的 base case，或写独立完整 case。")
            )

        url = case.get("url")
        if not base_id and not url:
            findings.append(
                finding("P0", "URL_MISSING", location, "完整 case 缺少 url。", "接口无法请求。", "补齐真实接口路径。")
            )
        if isinstance(url, str):
            if FULL_URL_RE.search(url):
                findings.append(
                    finding("P0", "FULL_URL_USED", location, "url 写成了完整域名。", "pytest-auto-api 通常通过 host + url 组装请求，可能导致路径错误。", "url 只保留网关路径，例如 /asset-platform/xxx。")
                )
            elif url and not url.startswith("/"):
                findings.append(
                    finding("P1", "URL_NOT_ABSOLUTE_PATH", location, "url 不是以 / 开头的路径。", "请求路径可能拼接错误。", "确认并改为真实网关路径。")
                )

        method = case.get("method")
        if not base_id and not method:
            findings.append(
                finding("P0", "METHOD_MISSING", location, "完整 case 缺少 method。", "接口无法请求。", "补齐 GET/POST/PUT/DELETE 等方法。")
            )
        elif isinstance(method, str) and method != method.upper():
            findings.append(
                finding("P1", "METHOD_NOT_UPPERCASE", location, f"method={method} 不是大写。", "可读性和匹配稳定性较差。", "改为大写方法名。")
            )

        request_type = case.get("requestType")
        if not base_id and not request_type:
            findings.append(
                finding("P0", "REQUEST_TYPE_MISSING", location, "完整 case 缺少 requestType。", "框架无法明确请求参数类型。", "补齐 json/params/data/none。")
            )
        elif request_type and str(request_type) not in ALLOWED_REQUEST_TYPES:
            findings.append(
                finding("P0", "REQUEST_TYPE_UNSUPPORTED", location, f"requestType={request_type} 不受支持。", "请求可能无法执行。", "改为 json、params、data 或 none。")
            )

        headers = get_headers(case)
        token = headers.get("token")
        if token is not None and token != "":
            token_text = str(token)
            if REDACTED_RE.search(token_text):
                findings.append(
                    finding("P0", "REDACTED_TOKEN_USED", location, "headers.token 使用了脱敏值。", "运行时无法通过鉴权。", "替换为 $cache{login_token_*}。")
                )
            elif not TOKEN_CACHE_RE.match(token_text):
                findings.append(
                    finding("P0", "HARDCODED_TOKEN_USED", location, "headers.token 不是登录缓存变量。", "可能泄露 token，且本地/环境不可复用。", "替换为 $cache{login_token_*}；token 缺失用例除外。")
                )

        content_type = headers.get("Content-Type") or headers.get("content-type")
        if request_type == "data" and isinstance(content_type, str) and "json" in content_type.lower():
            findings.append(
                finding("P1", "CONTENT_TYPE_REQUEST_TYPE_CONFLICT", location, "requestType=data 但 Content-Type 是 JSON。", "请求编码可能与接口实际不一致。", "确认表单/JSON 类型并修正。")
            )
        if request_type == "json" and not content_type and not base_id:
            findings.append(
                finding("P2", "JSON_CONTENT_TYPE_MISSING", location, "requestType=json 但未显式设置 Content-Type。", "可能依赖框架默认值。", "按目录风格确认是否需要 application/json。")
            )

        for item_path, item in walk(case, location):
            if isinstance(item, str) and REDACTED_RE.search(item):
                findings.append(
                    finding("P0", "REDACTED_VALUE_USED", item_path, "YAML 原样使用脱敏值。", "请求参数或断言不可运行。", "替换为 $cache{}、前置查询结果或真实可复用测试数据。")
                )

        asserts = get_asserts(case)
        if not base_id and not asserts:
            findings.append(
                finding("P0", "ASSERT_MISSING", location, "完整 case 缺少 assert。", "用例可能只请求不校验。", "至少补齐 code 断言。")
            )
        for assert_name, assert_item in asserts.items():
            assert_location = f"{location}.assert.{assert_name}"
            if not isinstance(assert_item, dict):
                findings.append(
                    finding("P0", "INVALID_ASSERT_ITEM", assert_location, "断言项不是 mapping。", "断言无法执行。", "按 jsonpath/type/value 格式补齐。")
                )
                continue
            assert_type = assert_item.get("type")
            if assert_type is None:
                findings.append(
                    finding("P0", "ASSERT_TYPE_MISSING", assert_location, "断言缺少 type。", "断言无法执行或被跳过。", "补齐 type。")
                )
            elif str(assert_type) not in SUPPORTED_ASSERT_TYPES:
                findings.append(
                    finding("P0", "ASSERT_TYPE_UNSUPPORTED", assert_location, f"type={assert_type} 不在已知支持列表中。", "断言可能无法执行。", "改为框架支持的断言类型。")
                )

        code_assert = get_code_assert(case)
        if code_assert:
            if code_assert.get("value") == 0:
                findings.append(
                    finding("P1", "CODE_ASSERT_VALUE_NOT_STRING", location, "code 断言 value 使用了数字 0。", "和本技能约定不一致，跨接口维护成本高。", '改为字符串 "0"。')
                )
        elif not base_id:
            findings.append(
                finding("P1", "CODE_ASSERT_MISSING", location, "未发现 assert.code。", "正向/异常成功码验证不统一。", "补齐 code 断言。")
            )

        if base_id and base_id in all_cases:
            child_data = case.get("data")
            base_data = all_cases[base_id].get("data")
            for problem in compare_base_data_shape(base_data, child_data):
                findings.append(
                    finding("P1", "BASE_DERIVED_DATA_SHAPE_RISK", location, problem, "派生 case 可能不是“同结构只改值”，base 合并后请求结构不稳定。", "入参结构变化时写独立完整 case。")
                )
            for duplicate_key in ("host", "url", "method", "requestType"):
                if duplicate_key in case:
                    findings.append(
                        finding("P2", "BASE_DERIVED_DUPLICATE_FIELD", location, f"派生 case 重复声明 {duplicate_key}。", "base 继承关系不够清晰。", "结构一致时只保留 base、detail、data；结构变化时写独立完整 case。")
                    )

        if recording_mode:
            detail = str(case.get("detail", ""))
            if "_error" in case_id or "异常" in detail or "边界" in detail or "token缺失" in detail:
                findings.append(
                    finding("P0", "RECORDING_MODE_NON_POSITIVE_CASE", location, "录制 JSON 模式生成了异常/边界/token 缺失用例。", "偏离场景补 case 的目标，增加维护和误用风险。", "录制 JSON 模式只保留正向 case。")
                )
            if token == "":
                findings.append(
                    finding("P0", "RECORDING_MODE_EMPTY_TOKEN_CASE", location, "录制 JSON 模式生成了 token 为空用例。", "场景引用该 case 会鉴权失败。", "录制 JSON 模式使用业务角色 token 缓存。")
                )
            if code_assert and (str(code_assert.get("type")) != "==" or str(code_assert.get("value")) != "0"):
                findings.append(
                    finding("P0", "RECORDING_MODE_NON_SUCCESS_ASSERT", location, "录制 JSON 模式的 code 断言不是成功断言。", "场景补 case 只应提供正向可编排 case。", '改为 code == "0"，或切换到 curl/文档模式。')
                )

    return {"file": str(path), "findings": findings}


def summarize(findings: list[dict]) -> dict[str, int]:
    return {level: sum(1 for item in findings if item["level"] == level) for level in ("P0", "P1", "P2")}


def print_text(result: dict) -> None:
    findings = result["findings"]
    counts = summarize(findings)
    print(f"API Review Gate: {result['file']}")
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
    parser = argparse.ArgumentParser(description="Lightweight Review Gate for pytest-auto-api single API YAML.")
    parser.add_argument("yaml_file", help="Single API YAML file to validate.")
    parser.add_argument("--recording-mode", action="store_true", help="Validate as recording JSON positive-only case output.")
    parser.add_argument("--case-id", action="append", default=[], help="Only validate the selected case_id. Can be repeated.")
    parser.add_argument("--json", action="store_true", help="Print JSON result.")
    args = parser.parse_args()

    path = Path(args.yaml_file).expanduser().resolve()
    if not path.exists():
        raise SystemExit(f"YAML file not found: {path}")
    selected_case_ids = {str(item) for item in args.case_id} if args.case_id else None
    result = validate_api_yaml(path, args.recording_mode, selected_case_ids)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print_text(result)
    if any(item["level"] == "P0" for item in result["findings"]):
        raise SystemExit(2)


if __name__ == "__main__":
    main()
