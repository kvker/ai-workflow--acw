from __future__ import annotations

import argparse
from collections import Counter
import json
import re
from pathlib import Path
from typing import Any

from index_scene_base import DEFAULT_REPO, build_api_case_index, unique


ACTION_TOKENS = {
    "add",
    "agree",
    "apply",
    "approve",
    "archive",
    "borrow",
    "cancel",
    "confirm",
    "create",
    "delete",
    "discard",
    "import",
    "refuse",
    "reject",
    "save",
    "seal",
    "start",
    "submit",
    "terminate",
    "update",
    "validate",
}
QUERY_TOKENS = {"page", "list", "query", "search", "detail", "info", "versions", "default-files"}
LOW_VALUE_KEYS = {
    "_t",
    "current",
    "size",
    "page",
    "pageSize",
    "orders",
    "tenantId",
    "userId",
    "roleCode",
}
PAGING_KEYS = {"current", "size", "page", "pageSize", "orders"}
NOISE_PATTERNS = (
    "/afpc/",
    "/platform-common/workbench/recordMenuVisited",
    "/platform-common/thirdServerPlatform/oss/getAccess",
    "/base-platform/tenant/info",
    "/base-platform/menu",
    "/base-platform/resource",
    "/base-platform/dict",
)
STATUS_KEY_RE = re.compile(r"(status|Status|state|State|isLatest|versionNo|versionNum)$")
ID_KEY_RE = re.compile(r"(id|Id|ID|no|No|NO|number|Number|code|Code|workflowInstanceId|processInstanceId|taskId|applyNo)$")
ASSERT_KEY_RE = re.compile(
    r"(status|Status|state|State|workflowInstanceId|processInstanceId|taskId|contractNo|sourceNo|businessNo|"
    r"archiveId|versionNo|versionNum|isLatest|fileName|fileUrl|total|validated|importId)$"
)
PATH_STOP_WORDS = {
    "add",
    "app",
    "create",
    "detail",
    "info",
    "init",
    "list",
    "page",
    "query",
    "save",
    "search",
    "submit",
    "update",
    "validate",
}


def snake(text: str) -> str:
    text = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", text)
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", text)
    text = re.sub(r"[^a-zA-Z0-9]+", "_", text)
    return text.strip("_").lower()


def normalize_path(path: str | None) -> str:
    if not path:
        return ""
    path = path.split("?", 1)[0]
    path = re.sub(r"/+", "/", path)
    return path.rstrip("/") or "/"


def path_segments(path: str | None) -> list[str]:
    return [segment for segment in normalize_path(path).split("/") if segment]


def path_tail(path: str | None, count: int = 2) -> str:
    segments = path_segments(path)
    return "/".join(segments[-count:])


def object_prefix(path: str | None) -> str:
    segments = path_segments(path)
    if segments and segments[0].endswith("platform"):
        segments = segments[1:]
    useful = [snake(segment) for segment in segments if snake(segment) not in PATH_STOP_WORDS]
    if not useful:
        useful = [snake(segment) for segment in segments[-2:]]
    return "_".join(useful[:3]) or "business"


def load_json(source: Path) -> list[dict]:
    data = json.loads(source.read_text(encoding="utf-8-sig"))
    if not isinstance(data, list):
        raise SystemExit(f"Request JSON must be a list: {source}")
    return [item for item in data if isinstance(item, dict)]


def payload_data(request: dict) -> dict:
    request_type = request.get("requestType")
    if request_type == "params":
        return request.get("query") if isinstance(request.get("query"), dict) else {}
    body = request.get("requestBody")
    return body if isinstance(body, dict) else {}


def is_query_endpoint(path: str | None) -> bool:
    segments = [segment.lower() for segment in path_segments(path)]
    if not segments:
        return False
    endpoint = segments[-1]
    endpoint_parts = set(re.split(r"[-_]+", endpoint))
    return bool(endpoint_parts & QUERY_TOKENS) or endpoint in QUERY_TOKENS


def is_action_endpoint(path: str | None) -> bool:
    segments = [segment.lower() for segment in path_segments(path)]
    if not segments:
        return False
    endpoint = segments[-1]
    endpoint_parts = set(re.split(r"[-_]+", endpoint))
    return bool(endpoint_parts & ACTION_TOKENS) and not is_query_endpoint(path)


def non_paging_keys(keys: list[str]) -> list[str]:
    return [key for key in keys if key not in PAGING_KEYS and key not in LOW_VALUE_KEYS]


def data_keys(value: Any) -> list[str]:
    return [str(key) for key in value.keys()] if isinstance(value, dict) else []


def scalar_fingerprint(value: Any) -> str | None:
    if value in (None, "", [], {}):
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped or stripped.startswith("<redacted"):
            return None
        return stripped
    return None


def flatten_scalars(value: Any, prefix: str = "", max_list_items: int = 3) -> list[dict]:
    scalars = []
    if isinstance(value, dict):
        for key, item in value.items():
            child = f"{prefix}.{key}" if prefix else str(key)
            scalars.extend(flatten_scalars(item, child, max_list_items))
    elif isinstance(value, list):
        for index, item in enumerate(value[:max_list_items]):
            child = f"{prefix}[{index}]" if prefix else f"[{index}]"
            scalars.extend(flatten_scalars(item, child, max_list_items))
    else:
        scalars.append({"path": prefix, "field": prefix.split(".")[-1].split("[", 1)[0], "value": value})
    return scalars


def response_data(request: dict) -> Any:
    response = request.get("responseBody")
    if isinstance(response, dict):
        return response.get("data")
    return None


def response_code(request: dict) -> Any:
    response = request.get("responseBody")
    if isinstance(response, dict):
        return response.get("code")
    return None


def is_html_response(request: dict) -> bool:
    response = request.get("responseBody")
    if not isinstance(response, str):
        return False
    return response.lstrip().lower().startswith("<!doctype html") or "<html" in response[:200].lower()


def classify_request(request: dict) -> tuple[list[str], list[str], int]:
    method = str(request.get("method") or "").upper()
    path = normalize_path(request.get("path"))
    lower_path = path.lower()
    segments = [segment.lower() for segment in path_segments(path)]
    tags = []
    reasons = []
    score = 0

    if path == "/" or is_html_response(request) or any(pattern.lower() in lower_path for pattern in NOISE_PATTERNS):
        tags.append("noise_suspect")
        reasons.append("matched_noise_path_or_html")
        score -= 100

    if "workflow" in lower_path or "bpm" in lower_path or "task/todo" in lower_path:
        tags.append("workflow")
        score += 45

    query_endpoint = is_query_endpoint(path)
    action_endpoint = is_action_endpoint(path)

    if action_endpoint:
        tags.append("action")
        score += 45

    if method in {"POST", "PUT", "PATCH", "DELETE"} and not query_endpoint:
        tags.append("mutation_method")
        score += 20
    elif method == "POST" and query_endpoint:
        tags.append("post_query")

    if any(token in segments for token in ("page", "list")):
        tags.append("list_query")
        score += 10
    elif any(token in segments for token in ("detail", "info")):
        tags.append("detail_query")
        score += 24
    elif any(token in lower_path for token in ("default-files", "versions")):
        tags.append("supporting_query")
        score += 24

    if method == "GET" and not set(tags).intersection({"detail_query", "supporting_query", "workflow"}):
        score -= 10

    if "list_query" in tags and not non_paging_keys(data_keys(payload_data(request))):
        tags.append("broad_list_query")
        reasons.append("list_query_only_has_paging_keys")
        score -= 30

    if isinstance(response_data(request), (dict, list, int, str)):
        score += 8

    if response_code(request) not in (None, "0", 0):
        tags.append("non_success_response")
        score += 20

    return unique(tags), reasons, score


def match_case_candidates(request: dict, api_index: dict[str, dict], platform: str | None, module: str | None) -> dict:
    method = str(request.get("method") or "").upper()
    path = normalize_path(request.get("path"))
    request_type = request.get("requestType")
    request_keys = set(data_keys(payload_data(request)))
    scored = []

    for case_id, case in api_index.items():
        case_method = str(case.get("method") or "").upper()
        case_path = normalize_path(case.get("url"))
        if case_method and case_method != method:
            continue

        score = 0
        reasons = []
        if case_path == path:
            score += 100
            reasons.append("exact_url_method")
        elif path_tail(case_path, 2) and path_tail(case_path, 2) == path_tail(path, 2):
            score += 45
            reasons.append("path_tail_2")
        elif path_tail(case_path, 1) and path_tail(case_path, 1) == path_tail(path, 1):
            score += 25
            reasons.append("path_tail_1")

        if request_type and request_type == case.get("requestType"):
            score += 8
            reasons.append("request_type")

        case_data_keys = set(case.get("data_keys") or [])
        overlap = sorted(request_keys & case_data_keys)
        if overlap:
            score += min(len(overlap) * 4, 24)
            reasons.append("data_key_overlap:" + ",".join(overlap[:6]))

        file_text = str(case.get("file") or "")
        if platform and platform in file_text:
            score += 5
            reasons.append("platform_path")
        if module and module in file_text:
            score += 5
            reasons.append("module_path")

        if score <= 0:
            continue
        scored.append(
            {
                "case_id": case_id,
                "score": score,
                "strength": "strong" if score >= 95 else "weak",
                "method": case.get("method"),
                "url": case.get("url"),
                "requestType": case.get("requestType"),
                "file": case.get("file"),
                "detail": case.get("detail"),
                "reasons": reasons,
            }
        )

    scored.sort(key=lambda item: (-item["score"], item["case_id"]))
    top = scored[:8]
    best_score = top[0]["score"] if top else 0
    return {
        "best": top[0] if top else None,
        "strong": [item for item in top if item["strength"] == "strong"],
        "weak": [item for item in top if item["strength"] == "weak"],
        "conflict": len([item for item in top if item["score"] == best_score]) > 1,
        "all": top,
    }


def is_link_field(field: str, value: Any) -> bool:
    if field in LOW_VALUE_KEYS:
        return False
    if STATUS_KEY_RE.search(field):
        return False
    fingerprint = scalar_fingerprint(value)
    if fingerprint is None:
        return False
    if field.lower() == "code" and fingerprint == "0":
        return False
    if ID_KEY_RE.search(field):
        return True
    if isinstance(value, str) and len(value) >= 6 and re.search(r"\d", value):
        return True
    return False


def suggested_cache_key(path: str, field: str) -> str:
    prefix = object_prefix(path)
    field_name = snake(field)
    if field_name and (prefix.endswith(field_name) or field_name.startswith(prefix)):
        return field_name
    return f"{prefix}_{field_name}" if field_name else prefix


def field_link_confidence(source_field: str, target_field: str) -> tuple[str, int, str]:
    source = snake(str(source_field))
    target = snake(str(target_field))

    if not source or not target:
        return "weak_value_match", 35, "missing_field_name"
    if source == target:
        return "strong_field_match", 95, "source_and_target_field_match"
    if target == "quick_query" and source.endswith(("_no", "_number", "_code")):
        return "medium_query_value_match", 70, "business_no_used_as_query_value"

    for suffix in ("_id", "_no", "_number", "_code"):
        if not target.endswith(suffix):
            continue
        target_base = target[: -len(suffix)]
        if source == target_base:
            return "medium_named_identifier_match", 75, "source_field_matches_target_business_object"
        if source.endswith(suffix) and source[: -len(suffix)] == target_base:
            return "strong_named_identifier_match", 90, "same_named_identifier_field"
        if source in {"id", "no", "number", "code"}:
            return "medium_generic_identifier_match", 65, "generic_identifier_reused_as_named_identifier"

    if "query" in target and source.endswith(("_id", "_no", "_number", "_code")):
        return "medium_query_value_match", 65, "identifier_used_as_query_value"
    if len(source) > 4 and len(target) > 4 and (source.endswith(target) or target.endswith(source)):
        return "medium_related_field_match", 60, "field_names_are_related"
    return "weak_value_match", 35, "same_scalar_value_but_field_names_differ"


def build_variable_links(requests: list[dict]) -> list[dict]:
    produced: dict[str, list[dict]] = {}
    links = []
    for index, request in enumerate(requests, start=1):
        request_scalars = []
        query = request.get("query") if isinstance(request.get("query"), dict) else {}
        request_scalars.extend(
            {**item, "location": "query", "jsonpath": f"$.query.{item['path']}"}
            for item in flatten_scalars(query)
        )
        body = request.get("requestBody")
        if isinstance(body, dict):
            request_scalars.extend(
                {**item, "location": "requestBody", "jsonpath": f"$.requestBody.{item['path']}"}
                for item in flatten_scalars(body)
            )

        for scalar in request_scalars:
            fingerprint = scalar_fingerprint(scalar["value"])
            if fingerprint is None:
                continue
            for source in produced.get(fingerprint, [])[:5]:
                if source["request_index"] >= index:
                    continue
                confidence, confidence_score, confidence_reason = field_link_confidence(
                    str(source["field"]), str(scalar["field"])
                )
                links.append(
                    {
                        "source": source,
                        "target": {
                            "request_index": index,
                            "method": request.get("method"),
                            "path": request.get("path"),
                            "location": scalar["location"],
                            "jsonpath": scalar["jsonpath"],
                            "field": scalar["field"],
                            "value_sample": scalar["value"],
                        },
                        "suggested_cache_key": suggested_cache_key(request.get("path") or "", scalar["field"]),
                        "confidence": confidence,
                        "confidence_score": confidence_score,
                        "confidence_reason": confidence_reason,
                    }
                )

        data = response_data(request)
        for scalar in flatten_scalars(data, "data"):
            if not is_link_field(str(scalar["field"]), scalar["value"]):
                continue
            fingerprint = scalar_fingerprint(scalar["value"])
            if fingerprint is None:
                continue
            produced.setdefault(fingerprint, []).append(
                {
                    "request_index": index,
                    "method": request.get("method"),
                    "path": request.get("path"),
                    "jsonpath": f"$.responseBody.{scalar['path']}",
                    "field": scalar["field"],
                    "value_sample": scalar["value"],
                }
            )

    return links[:80]


def case_id_status(step: dict) -> str:
    match = step.get("case_id_candidates") or {}
    best = match.get("best")
    if match.get("conflict"):
        return "conflict"
    if not best:
        return "missing"
    if best.get("strength") == "strong":
        return "unique_strong"
    return "weak_candidate"


def summarize_step(step: dict) -> dict:
    match = step.get("case_id_candidates") or {}
    best = match.get("best") or {}
    candidates = []
    for candidate in (match.get("all") or [])[:5]:
        candidates.append(
            {
                "case_id": candidate.get("case_id"),
                "score": candidate.get("score"),
                "strength": candidate.get("strength"),
                "detail": candidate.get("detail"),
                "file": candidate.get("file"),
                "reasons": candidate.get("reasons") or [],
            }
        )
    return {
        "request_index": step.get("request_index"),
        "recommendation": step.get("recommendation"),
        "score": step.get("score"),
        "method": step.get("method"),
        "path": step.get("path"),
        "tags": step.get("tags") or [],
        "reasons": step.get("reasons") or [],
        "case_id_status": case_id_status(step),
        "best_case_id": best.get("case_id"),
        "best_case_detail": best.get("detail"),
        "case_id_candidates": candidates,
    }


def build_summary(candidate_steps: list[dict], variable_links: list[dict]) -> dict:
    actionable_steps = [step for step in candidate_steps if step.get("recommendation") in {"include", "review"}]
    recommendation_counts = Counter(step.get("recommendation") for step in candidate_steps)
    case_status_counts = Counter(case_id_status(step) for step in actionable_steps)
    assertion_layer_counts: Counter[str] = Counter()
    for step in actionable_steps:
        for assertion in step.get("assertion_candidates") or []:
            assertion_layer_counts[str(assertion.get("layer") or "unknown")] += 1

    variable_link_counts = Counter(link.get("confidence") for link in variable_links)
    strong_or_medium_links = [
        link for link in variable_links if int(link.get("confidence_score") or 0) >= 60
    ][:30]
    weak_links = [link for link in variable_links if int(link.get("confidence_score") or 0) < 60][:20]

    return {
        "recommendation_counts": dict(recommendation_counts),
        "case_id_status_counts": dict(case_status_counts),
        "include_steps": [summarize_step(step) for step in candidate_steps if step.get("recommendation") == "include"],
        "review_steps": [summarize_step(step) for step in candidate_steps if step.get("recommendation") == "review"],
        "case_id_conflicts": [
            summarize_step(step)
            for step in actionable_steps
            if (step.get("case_id_candidates") or {}).get("conflict")
        ],
        "missing_or_weak_case_id_steps": [
            summarize_step(step)
            for step in actionable_steps
            if case_id_status(step) in {"missing", "weak_candidate"}
        ],
        "variable_link_counts": dict(variable_link_counts),
        "strong_or_medium_variable_links": strong_or_medium_links,
        "weak_variable_links": weak_links,
        "assertion_layer_counts": dict(assertion_layer_counts),
        "suggested_next_actions": [
            "先按 include_steps 搭建主链路，再结合用例从 review_steps 中保留详情、状态查询、审批进度等必要接口。",
            "case_id_status=conflict/missing/weak_candidate 的步骤不能直接写最终 YAML，必须读候选单接口 YAML 或补单接口。",
            "strong_or_medium_variable_links 可优先用于 export_vars/$cache{}，weak_variable_links 只能作为排查线索。",
            "assertion_candidates 只提供字段候选，最终 L1/L2/L3 断言必须回到用例预期。",
        ],
    }


def export_candidates(request: dict) -> list[dict]:
    candidates = []
    data = response_data(request)
    prefix = object_prefix(request.get("path"))

    if not isinstance(data, (dict, list)) and scalar_fingerprint(data) is not None:
        field = "id" if "action" in classify_request(request)[0] or str(request.get("method")).upper() == "POST" else "result"
        candidates.append(
            {
                "name": f"{prefix}_{field}",
                "jsonpath": "$.data",
                "field": "data",
                "value_sample": data,
                "reason": "scalar_response_data",
            }
        )

    used_names = {candidate["name"] for candidate in candidates}
    for scalar in flatten_scalars(data, "data"):
        field = str(scalar["field"])
        if not ASSERT_KEY_RE.search(field):
            continue
        value = scalar["value"]
        if value in (None, "", [], {}):
            continue
        base_name = f"{prefix}_{snake(field)}"
        name = base_name
        if name in used_names:
            name = f"{base_name}_{len(used_names) + 1}"
        used_names.add(name)
        candidates.append(
            {
                "name": name,
                "jsonpath": "$." + scalar["path"],
                "field": field,
                "value_sample": value,
                "reason": "stable_business_field",
            }
        )
        if len(candidates) >= 12:
            break
    return candidates


def assertion_candidates(request: dict) -> list[dict]:
    candidates = []
    code = response_code(request)
    if code is not None:
        candidates.append(
            {
                "name": "technical_success_code",
                "layer": "technical",
                "jsonpath": "$.code",
                "type": "==",
                "value_sample": str(code),
                "reason": "接口成功码",
            }
        )

    for scalar in flatten_scalars(response_data(request), "data"):
        field = str(scalar["field"])
        value = scalar["value"]
        if value in (None, "", [], {}):
            continue
        if STATUS_KEY_RE.search(field):
            layer = "L1"
            assertion_type = "=="
            reason = "核心状态候选"
        elif ID_KEY_RE.search(field):
            layer = "L2"
            assertion_type = "=="
            reason = "关键关联字段候选"
        elif field in {"fileName", "name", "title"}:
            layer = "L3"
            assertion_type = "!="
            reason = "展示字段候选，优先弱断言"
        elif field in {"total", "validated"}:
            layer = "L2"
            assertion_type = "=="
            reason = "数量或校验结果候选"
        else:
            continue
        candidates.append(
            {
                "name": snake(field),
                "layer": layer,
                "jsonpath": "$." + scalar["path"],
                "type": assertion_type,
                "value_sample": value,
                "reason": reason,
            }
        )
        if len(candidates) >= 10:
            break
    return candidates


def step_name(index: int, request: dict, case_match: dict) -> str:
    best = case_match.get("best")
    if best and best.get("detail"):
        return f"{index}. {best['detail']}"
    return f"{index}. {request.get('method')} {request.get('path')}"


def build_candidate_steps(
    requests: list[dict],
    api_index: dict[str, dict],
    platform: str | None,
    module: str | None,
) -> list[dict]:
    steps = []
    fingerprints: dict[str, int] = {}
    for index, request in enumerate(requests, start=1):
        tags, reasons, score = classify_request(request)
        case_match = match_case_candidates(request, api_index, platform, module)
        if case_match.get("best"):
            score += 25 if case_match["best"]["strength"] == "strong" else 10
        if case_match.get("conflict"):
            reasons.append("case_id_conflict")

        fingerprint = "|".join(
            [
                str(request.get("method")),
                normalize_path(request.get("path")),
                ",".join(sorted(data_keys(payload_data(request)))),
            ]
        )
        fingerprints[fingerprint] = fingerprints.get(fingerprint, 0) + 1
        if fingerprints[fingerprint] > 1:
            tags.append("repeated_request_shape")
            reasons.append("same_method_path_and_data_keys_seen_before")
            if "action" not in tags and "mutation_method" not in tags:
                score -= 25

        if "noise_suspect" in tags or score < 20:
            recommendation = "skip"
        elif "broad_list_query" in tags and "repeated_request_shape" in tags:
            recommendation = "review"
        elif score >= 70:
            recommendation = "include"
        else:
            recommendation = "review"

        exports = export_candidates(request)
        assertions = assertion_candidates(request)
        steps.append(
            {
                "request_index": index,
                "recommendation": recommendation,
                "score": score,
                "tags": unique(tags),
                "reasons": unique(reasons),
                "method": request.get("method"),
                "path": request.get("path"),
                "requestType": request.get("requestType"),
                "startedDateTime": request.get("startedDateTime"),
                "suggestedName": request.get("suggestedName"),
                "request_keys": data_keys(payload_data(request)),
                "response_status": request.get("responseStatus"),
                "response_code": response_code(request),
                "case_id_candidates": case_match,
                "suggested_step_name": step_name(index, request, case_match),
                "export_candidates": exports,
                "assertion_candidates": assertions,
            }
        )
    return steps


def yaml_quote(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def render_yaml_skeleton(scene_name: str, draft: dict) -> str:
    lines = [
        'scene_common:',
        '  allureEpic: "TODO: 平台"',
        '  allureFeature: "TODO: 模块场景"',
        f'  allureStory: {yaml_quote(scene_name)}',
        '',
        f'{scene_name}_scene_01:',
        f'  detail: {yaml_quote("TODO: " + scene_name)}',
        '  pytestMark: scene',
        '  is_run: true',
        '  steps:',
    ]

    step_no = 1
    for step in draft["candidate_steps"]:
        if step["recommendation"] not in {"include", "review"}:
            continue
        best = step["case_id_candidates"].get("best")
        if step["recommendation"] == "review":
            lines.append(f'    # TODO: 结合用例确认是否保留该 review 步骤，score={step["score"]}，tags={",".join(step["tags"])}')
        lines.append(f'    - step_name: {yaml_quote(str(step_no) + ". " + step["suggested_step_name"].split(". ", 1)[-1])}')
        lines.append(f'      # recording_request_index: {step["request_index"]}, recommendation: {step["recommendation"]}, score: {step["score"]}')
        if best and best.get("strength") == "strong" and not step["case_id_candidates"].get("conflict"):
            lines.append(f'      case_id: "{best["case_id"]}"')
        else:
            lines.append('      # TODO: 人工确认 case_id')
            lines.append(f'      # request: {step["method"]} {step["path"]}')
            for candidate in (step["case_id_candidates"].get("all") or [])[:5]:
                detail = candidate.get("detail") or ""
                lines.append(
                    f'      # candidate: {candidate["case_id"]} score={candidate["score"]} '
                    f'strength={candidate["strength"]} detail={detail}'
                )
        if step.get("export_candidates"):
            lines.append("      export_vars:")
            for export in step["export_candidates"][:5]:
                lines.append(f'        {export["name"]}: {export["jsonpath"]}')
        step_no += 1

    lines.extend(['', '  assert:', '    technical_success_code:', '      jsonpath: "$steps[0].response.code"', '      type: ==', '      value: "0"', '      AssertType:', '    # TODO: 根据用例预期从 scene_draft.json 的 assertion_candidates 中选择 L1/L2 断言'])
    return "\n".join(lines) + "\n"


def build_draft(
    requests: list[dict],
    source: Path,
    repo: Path,
    platform: str | None,
    module: str | None,
    scene_name: str,
) -> dict:
    api_index = build_api_case_index(repo)
    candidate_steps = build_candidate_steps(requests, api_index, platform, module)
    variable_links = build_variable_links(requests)
    return {
        "metadata": {
            "source": str(source),
            "repo": str(repo),
            "scene_name": scene_name,
            "platform": platform,
            "module": module,
            "request_count": len(requests),
            "include_count": sum(1 for step in candidate_steps if step["recommendation"] == "include"),
            "review_count": sum(1 for step in candidate_steps if step["recommendation"] == "review"),
            "skip_count": sum(1 for step in candidate_steps if step["recommendation"] == "skip"),
        },
        "summary": build_summary(candidate_steps, variable_links),
        "candidate_steps": candidate_steps,
        "variable_links": variable_links,
        "notes": [
            "草稿只提供技术候选，不替代用例预期判断。",
            "recommendation=include 可作为初版 YAML 步骤；review 需人工或 AI 结合用例确认；skip 通常是噪声。",
            "assertion_candidates 必须按用例预期筛选，不能直接把录制样例值全部写成最终断言。",
        ],
    }


def default_output_path(source: Path) -> Path:
    return source.with_name(source.stem.replace("_requests", "") + "_scene_draft.json")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a reviewable scene draft from recording requests JSON.")
    parser.add_argument("--requests", required=True, help="Requests JSON generated by export_recording_requests_json.py.")
    parser.add_argument(
        "--repo",
        default=str(DEFAULT_REPO) if DEFAULT_REPO else None,
        help="pytest_auto_api repository root. Defaults to PYTEST_AUTO_API_REPO or a nearby pytest_auto_api directory.",
    )
    parser.add_argument("--platform", default=None, help="Optional dir_platform hint, e.g. asset_platform.")
    parser.add_argument("--module", default=None, help="Optional module hint, e.g. purchaseContract.")
    parser.add_argument("--scene-name", default=None, help="Scene name for metadata and YAML skeleton.")
    parser.add_argument("--out", default=None, help="Output draft JSON path. Defaults next to requests JSON.")
    parser.add_argument("--emit-yaml", action="store_true", help="Also emit a YAML skeleton next to draft JSON output.")
    parser.add_argument("--yaml-out", default=None, help="YAML skeleton output path.")
    args = parser.parse_args()

    source = Path(args.requests).expanduser().resolve()
    if not source.exists():
        raise SystemExit(f"Requests JSON not found: {source}")
    if not args.repo:
        raise SystemExit("Repository not found. Pass --repo or set PYTEST_AUTO_API_REPO.")
    repo = Path(args.repo).expanduser().resolve()
    if not repo.exists():
        raise SystemExit(f"Repository not found: {repo}")

    scene_name = args.scene_name or snake(source.stem.replace("_requests", "").replace("_contains_example.com", ""))
    draft = build_draft(load_json(source), source, repo, args.platform, args.module, scene_name)
    output = Path(args.out).expanduser().resolve() if args.out else default_output_path(source)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(draft, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote draft JSON: {output}")

    if args.emit_yaml:
        yaml_output = Path(args.yaml_out).expanduser().resolve() if args.yaml_out else output.with_suffix(".draft.yaml")
        yaml_output.parent.mkdir(parents=True, exist_ok=True)
        yaml_output.write_text(render_yaml_skeleton(scene_name, draft), encoding="utf-8")
        print(f"Wrote YAML skeleton: {yaml_output}")


if __name__ == "__main__":
    main()
