#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PRD static quality gate.

The script intentionally uses only Python standard library modules and writes a
single Chinese JSON report to stdout.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple
from urllib.parse import unquote, urlparse


MAX_EVIDENCE = 20

PASS = "通过"
BLOCK = "阻断"
SKIP = "跳过"
MANUAL = "需人工判断"

REQUIRED_SECTIONS = [
    "文档基础信息",
    "项目背景",
    "用户与使用场景",
    "需求范围",
    "产品方案概述",
    "用户流程 / 业务流程",
    "功能交互说明",
    "数据字段与业务规则",
    "风险与确认状态",
]

CORE_REQUIRED_KEYS = {
    "需求范围",
    "用户流程/业务流程",
    "功能交互说明",
    "数据字段与业务规则",
    "风险与确认状态",
}

HEADING_RE = re.compile(r"^\s{0,3}(#{1,6})\s+(.+?)\s*$")
FENCE_RE = re.compile(r"^\s{0,3}(```+|~~~+)")
TABLE_SEPARATOR_RE = re.compile(
    r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$"
)
HORIZONTAL_RULE_RE = re.compile(r"^\s{0,3}([-*_])(?:\s*\1){2,}\s*$")
PLACEHOLDER_RE = re.compile(
    r"(?i)(?:\bTODO\b|\bTBD\b|待补充|待完善|待定|待补|xxx)"
)
INLINE_LINK_RE = re.compile(r"!?\[[^\]\n]*\]\(([^)\n]+)\)")
REFERENCE_LINK_RE = re.compile(r"^\s{0,3}\[[^\]\n]+\]:\s*(\S.*)$")

NUMBER_PREFIX_PATTERNS = [
    re.compile(r"^第?[一二三四五六七八九十百千万]+[章节篇、.．)]\s*"),
    re.compile(r"^[（(][一二三四五六七八九十百千万]+[）)][、.．]?\s*"),
    re.compile(r"^第?\d+(?:\.\d+)*[章节篇]\s*"),
    re.compile(r"^\d+(?:\.\d+)*[、.．)]\s*"),
    re.compile(r"^[（(]\d+(?:\.\d+)*[）)][、.．]?\s*"),
    re.compile(r"^\d+(?:\.\d+)*\s+"),
]

EMPTY_SHELL_VALUES = {
    "-",
    "--",
    "—",
    "无",
    "暂无",
    "无。",
    "暂无。",
    "不涉及",
    "不涉及。",
    "n/a",
    "na",
    "none",
    "null",
}

RISK_CONFIRM_RE = re.compile(
    r"(?i)(待确认|未确认|需确认|需要确认|待定|\bTODO\b|\bTBD\b|风险|依赖|阻塞|问题)"
)
NO_RISK_PATTERNS = [
    re.compile(r"无[^，,。；;\n]*风险"),
    re.compile(r"暂无[^，,。；;\n]*风险"),
    re.compile(r"不存在[^，,。；;\n]*风险"),
    re.compile(r"风险[：:]\s*(?:无|暂无|不涉及)"),
]
NO_DEPENDENCY_PATTERNS = [
    re.compile(r"无[^，,。；;\n]*依赖"),
    re.compile(r"暂无[^，,。；;\n]*依赖"),
    re.compile(r"无需[^，,。；;\n]*依赖"),
    re.compile(r"不依赖"),
    re.compile(r"依赖[：:]\s*(?:无|暂无|不涉及)"),
]
NO_CONFIRM_PATTERNS = [
    re.compile(r"无[^，,。；;\n]*(?:待确认|未确认|需确认|确认事项)"),
    re.compile(r"暂无[^，,。；;\n]*(?:待确认|未确认|需确认|确认事项)"),
    re.compile(r"(?:待确认|未确认|需确认|确认事项)[：:]\s*(?:无|暂无|不涉及)"),
]
STAGE_OR_DEADLINE_RE = re.compile(
    r"(?:"
    r"设计阶段|开发前|联调前|测试前|验收前|灰度期|上线前|发布前|交付前|排期前|"
    r"\d{4}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?|"
    r"\d{1,2}月\d{1,2}日?"
    r")"
)
IMPACT_HINT_RE = re.compile(r"(?:影响|后果|范围|导致|阻塞|受影响)")
OWNER_HINT_RE = re.compile(r"(?i)(?:责任人|负责人|owner|归属|由[^，,。；;\n]{1,16}(?:负责|提供|确认))")
TRACKING_ITEM_TYPE_RE = re.compile(r"(?:风险|依赖|待确认|未确认|需确认|开放问题|问题)")


@dataclass
class Heading:
    level: int
    title: str
    line_no: int
    raw: str
    index: int
    synthetic: bool = False
    content_start: Optional[int] = None
    content_end: Optional[int] = None


SECTION_ALIASES = {
    "文档基础信息": [
        "文档基础信息",
        "基础信息",
        "文档信息",
        "需求信息",
        "需求基础信息",
        "PRD 基础信息",
    ],
    "项目背景": [
        "项目背景",
        "背景",
        "背景与问题",
        "问题背景",
        "业务背景",
        "现状与问题",
    ],
    "用户与使用场景": [
        "用户与使用场景",
        "用户与场景",
        "用户场景",
        "用户角色与场景",
        "角色与场景",
        "使用场景",
    ],
    "需求范围": [
        "需求范围",
        "范围",
        "本期范围",
        "范围边界",
        "需求边界",
        "功能范围",
    ],
    "产品方案概述": [
        "产品方案概述",
        "方案概述",
        "产品方案",
        "摘要",
        "目标与指标",
        "目标",
    ],
    "用户流程 / 业务流程": [
        "用户流程 / 业务流程",
        "用户流程",
        "业务流程",
        "主流程",
        "核心流程",
        "流程说明",
    ],
    "功能交互说明": [
        "功能交互说明",
        "功能交互",
        "页面与交互",
        "交互说明",
        "页面交互",
        "页面与功能",
    ],
    "数据字段与业务规则": [
        "数据字段与业务规则",
        "数据字段",
        "字段说明",
        "字段矩阵",
        "业务规则",
        "业务对象与口径",
        "数据口径",
    ],
    "风险与确认状态": [
        "风险与确认状态",
        "风险、依赖与开放问题",
        "风险与开放问题",
        "风险与待确认问题",
        "风险与确认事项",
        "风险与依赖",
        "开放问题",
    ],
}

METADATA_FIELD_RE = re.compile(
    r"^\s*(?:[-*+]\s*)?(?:"
    r"版本|状态|最近更新|更新时间|需求\s*ID|需求编号|Issue|端别|入口|"
    r"产品负责人|业务负责人|研发负责人|测试负责人|相关系统|需求来源"
    r")\s*[：:]"
)


def display_path(path: Path) -> str:
    resolved = path.resolve(strict=False)
    try:
        return resolved.relative_to(Path.cwd().resolve()).as_posix()
    except ValueError:
        return str(resolved)


def input_to_path(input_path: str) -> Path:
    parsed = urlparse(input_path)
    if parsed.scheme == "file":
        if parsed.netloc and parsed.netloc != "localhost":
            return Path("//" + parsed.netloc + unquote(parsed.path)).expanduser()
        return Path(unquote(parsed.path)).expanduser()
    return Path(input_path).expanduser()


def evidence(path: Path, line_no: Optional[int], content: str) -> Dict[str, object]:
    return {
        "文件": display_path(path),
        "行号": line_no,
        "内容": compact_line(content),
    }


def compact_line(line: str, limit: int = 180) -> str:
    line = " ".join(line.strip().split())
    if len(line) <= limit:
        return line
    return line[: limit - 1] + "…"


def slice_result(
    rule_id: str,
    slice_name: str,
    status: str,
    severity: str,
    summary: str,
    evidence_items: Optional[List[Dict[str, object]]] = None,
    suggestion: str = "",
    blocks: bool = False,
) -> Dict[str, object]:
    return {
        "规则编号": rule_id,
        "检查切片": slice_name,
        "检查状态": status,
        "严重级别": severity,
        "问题摘要": summary,
        "证据位置": evidence_items or [],
        "修复建议": suggestion,
        "是否阻断通行证": "是" if blocks else "否",
    }


def sha256_bytes(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def decode_markdown(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("utf-8", errors="replace")


def iter_non_fenced_lines(lines: List[str]) -> Iterable[Tuple[int, str]]:
    in_fence = False
    fence_marker = ""
    for line_no, line in enumerate(lines, start=1):
        fence_match = FENCE_RE.match(line)
        if fence_match:
            marker = fence_match.group(1)
            if not in_fence:
                in_fence = True
                fence_marker = marker[:3]
            elif marker.startswith(fence_marker):
                in_fence = False
                fence_marker = ""
            continue
        if not in_fence:
            yield line_no, line


def parse_headings(lines: List[str]) -> List[Heading]:
    headings: List[Heading] = []
    for line_no, line in iter_non_fenced_lines(lines):
        match = HEADING_RE.match(line)
        if not match:
            continue
        title = re.sub(r"\s+#+\s*$", "", match.group(2)).strip()
        headings.append(
            Heading(
                level=len(match.group(1)),
                title=title,
                line_no=line_no,
                raw=line.rstrip("\n"),
                index=len(headings),
            )
        )
    return headings


def normalize_heading(title: str) -> str:
    text = re.sub(r"\s*\{#[^}]+\}\s*$", "", title).strip()
    changed = True
    while changed:
        changed = False
        for pattern in NUMBER_PREFIX_PATTERNS:
            new_text = pattern.sub("", text, count=1).strip()
            if new_text != text:
                text = new_text
                changed = True
                break
    text = text.replace("／", "/")
    text = re.sub(r"\s+", "", text)
    return text


def required_key(section_name: str) -> str:
    return normalize_heading(section_name)


def required_alias_keys(section_name: str) -> List[str]:
    aliases = SECTION_ALIASES.get(section_name, [section_name])
    keys: List[str] = []
    for alias in aliases:
        key = normalize_heading(alias)
        if key and key not in keys:
            keys.append(key)
    canonical = required_key(section_name)
    if canonical not in keys:
        keys.insert(0, canonical)
    return keys


def find_preamble_metadata_heading(lines: List[str], headings: List[Heading]) -> Optional[Heading]:
    first_h1 = next((heading for heading in headings if heading.level == 1), None)
    start = first_h1.line_no + 1 if first_h1 else 1
    anchor_index = first_h1.index if first_h1 else -1
    end = len(lines)

    for heading in headings:
        if heading.line_no >= start and heading.level <= 2:
            end = heading.line_no - 1
            break

    hits: List[Tuple[int, str]] = []
    for line_no in range(start, end + 1):
        line = lines[line_no - 1]
        if METADATA_FIELD_RE.match(line):
            hits.append((line_no, line))

    if len(hits) < 3:
        return None

    first_line_no, first_line = hits[0]
    return Heading(
        level=2,
        title="文档基础信息",
        line_no=first_line_no,
        raw=first_line.rstrip("\n"),
        index=anchor_index,
        synthetic=True,
        content_start=start,
        content_end=end,
    )


def map_required_sections(lines: List[str], headings: List[Heading]) -> Dict[str, Heading]:
    alias_to_required: Dict[str, str] = {}
    for section_name in REQUIRED_SECTIONS:
        canonical_key = required_key(section_name)
        for alias_key in required_alias_keys(section_name):
            alias_to_required[alias_key] = canonical_key

    found: Dict[str, Heading] = {}
    for heading in headings:
        key = normalize_heading(heading.title)
        canonical_key = alias_to_required.get(key)
        if canonical_key and canonical_key not in found:
            found[canonical_key] = heading

    metadata_key = required_key("文档基础信息")
    if metadata_key not in found:
        metadata_heading = find_preamble_metadata_heading(lines, headings)
        if metadata_heading:
            found[metadata_key] = metadata_heading
    return found


def section_bounds(heading: Heading, headings: List[Heading], line_count: int) -> Tuple[int, int]:
    if heading.content_start is not None and heading.content_end is not None:
        return heading.content_start, heading.content_end

    start = heading.line_no + 1
    end = line_count
    for later in headings[heading.index + 1 :]:
        if later.level <= heading.level:
            end = later.line_no - 1
            break
    return start, end


def is_ignorable_content_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return True
    if stripped.startswith("<!--") and stripped.endswith("-->"):
        return True
    if TABLE_SEPARATOR_RE.match(stripped):
        return True
    if HORIZONTAL_RULE_RE.match(stripped):
        return True
    if HEADING_RE.match(line):
        return True
    return False


def content_value(line: str) -> str:
    stripped = line.strip()
    stripped = re.sub(r"^\s*[-*+]\s+", "", stripped)
    stripped = re.sub(r"^\s*\d+[.)、]\s+", "", stripped)
    stripped = stripped.strip("|").strip()
    stripped = re.sub(r"[*_`~]", "", stripped)
    return stripped.strip().lower()


def is_placeholder_like(line: str, is_risk_section: bool) -> bool:
    value = content_value(line)
    if not value:
        return True
    if PLACEHOLDER_RE.search(value):
        return True
    if value in EMPTY_SHELL_VALUES and not is_risk_section:
        return True
    if re.fullmatch(r"[{｛][^{}｛｝]+[}｝]", value):
        return True
    return False


def substantive_lines(
    lines: List[str],
    start: int,
    end: int,
    is_risk_section: bool = False,
) -> List[Tuple[int, str]]:
    result: List[Tuple[int, str]] = []
    for line_no in range(start, end + 1):
        line = lines[line_no - 1]
        if is_ignorable_content_line(line):
            continue
        if is_placeholder_like(line, is_risk_section=is_risk_section):
            continue
        result.append((line_no, line))
    return result


def raw_content_lines(lines: List[str], start: int, end: int) -> List[Tuple[int, str]]:
    result: List[Tuple[int, str]] = []
    for line_no in range(start, end + 1):
        line = lines[line_no - 1]
        if is_ignorable_content_line(line):
            continue
        result.append((line_no, line))
    return result


def is_no_risk_line(line: str) -> bool:
    normalized = re.sub(r"\s+", "", line.strip())
    if not normalized:
        return True
    if TABLE_SEPARATOR_RE.match(line.strip()):
        return True
    table_cells = parse_table_cells(line)
    if table_cells and all(
        cell in {"类型", "类别", "内容", "事项", "影响", "责任人", "负责人", "截止时间", "阶段", "处理阶段"}
        for cell in table_cells
    ):
        return True
    if normalized in {"无", "暂无", "不涉及", "无风险、无依赖、无待确认事项"}:
        return True
    has_confirm_issue = re.search(r"(待确认|未确认|需确认|需要确认|待定)", normalized)
    if has_confirm_issue and not any(pattern.search(normalized) for pattern in NO_CONFIRM_PATTERNS):
        return False
    has_risk_issue = "风险" in normalized
    if has_risk_issue and not any(pattern.search(normalized) for pattern in NO_RISK_PATTERNS):
        return False
    has_dependency_issue = "依赖" in normalized
    if has_dependency_issue and not any(
        pattern.search(normalized) for pattern in NO_DEPENDENCY_PATTERNS
    ):
        return False
    if re.search(r"(?i)\b(?:TODO|TBD)\b", normalized):
        return False
    if "阻塞" in normalized and "无阻塞" not in normalized:
        return False
    if "问题" in normalized and not re.search(r"(无|暂无|不存在)[^，,。；;\n]*问题", normalized):
        return False
    return True


def parse_table_cells(line: str) -> List[str]:
    stripped = line.strip()
    if not stripped.startswith("|"):
        return []
    return [cell.strip() for cell in stripped.strip("|").split("|")]


def has_tracking_owner(text: str) -> bool:
    if OWNER_HINT_RE.search(text):
        return True
    cells = parse_table_cells(text)
    if len(cells) >= 4 and cells[-2].strip():
        return True
    return False


def has_tracking_deadline(text: str) -> bool:
    if STAGE_OR_DEADLINE_RE.search(text):
        return True
    cells = parse_table_cells(text)
    if len(cells) >= 4 and cells[-1].strip():
        return True
    return False


def has_tracking_impact(text: str) -> bool:
    if IMPACT_HINT_RE.search(text):
        return True
    cells = parse_table_cells(text)
    if len(cells) >= 3 and cells[2].strip():
        return True
    return False


def is_trackable_risk_line(line: str) -> bool:
    if not RISK_CONFIRM_RE.search(line):
        return True
    if is_no_risk_line(line):
        return True
    return (
        has_tracking_impact(line)
        and has_tracking_owner(line)
        and has_tracking_deadline(line)
    )


def risk_tracking_missing_reason(line: str) -> str:
    missing: List[str] = []
    if not has_tracking_impact(line):
        missing.append("影响范围")
    if not has_tracking_owner(line):
        missing.append("责任人")
    if not has_tracking_deadline(line):
        missing.append("阶段截止")
    if not missing:
        return "已具备跟踪信息"
    return "缺少%s" % "、".join(missing)


def parse_markdown_destination(raw: str) -> str:
    value = raw.strip()
    if not value:
        return ""
    if value.startswith("<"):
        end = value.find(">")
        if end == -1:
            return value[1:].strip()
        return value[1:end].strip()
    return value.split()[0].strip()


def normalize_link_target(destination: str) -> str:
    target = destination.strip()
    if not target:
        return ""
    if target.startswith("#"):
        return ""
    parsed = urlparse(target)
    if parsed.scheme or parsed.netloc:
        return ""
    if target.startswith("/") or target.startswith("\\"):
        return ""
    if re.match(r"^[a-zA-Z]:[\\/]", target):
        return ""
    target = target.split("#", 1)[0].split("?", 1)[0].strip()
    if not target:
        return ""
    return unquote(target)


def collect_relative_links(lines: List[str]) -> List[Tuple[int, str]]:
    links: List[Tuple[int, str]] = []
    for line_no, line in iter_non_fenced_lines(lines):
        for match in INLINE_LINK_RE.finditer(line):
            destination = normalize_link_target(parse_markdown_destination(match.group(1)))
            if destination:
                links.append((line_no, destination))
        reference_match = REFERENCE_LINK_RE.match(line)
        if reference_match:
            destination = normalize_link_target(parse_markdown_destination(reference_match.group(1)))
            if destination:
                links.append((line_no, destination))
    return links


def limited_evidence(items: List[Dict[str, object]]) -> List[Dict[str, object]]:
    return items[:MAX_EVIDENCE]


def build_cli_error_report(argv: List[str]) -> Dict[str, object]:
    results = [
        slice_result(
            "PRD-GATE-000",
            "CLI 参数",
            BLOCK,
            "P0",
            "命令行参数不正确：需要传入一个 PRD Markdown 文件路径。",
            [],
            "使用：python3 skills/shared/prd-quality-review/scripts/prd_static_gate.py artifacts/prd.md",
            True,
        )
    ]
    return finish_report(None, None, results)


def build_report(input_path: str) -> Dict[str, object]:
    path = input_to_path(input_path)
    report_path = path.resolve(strict=False)
    results: List[Dict[str, object]] = []

    if not report_path.is_file():
        summary = "PRD 文件不存在或不是普通文件。"
        results.append(
            slice_result(
                "PRD-GATE-001",
                "文件存在",
                BLOCK,
                "P0",
                summary,
                [evidence(report_path, None, summary)],
                "确认 CLI 入参指向真实的 Markdown PRD 文件。",
                True,
            )
        )
        append_unreadable_skips(results, report_path, "文件不存在，后续静态检查无法执行。")
        return finish_report(report_path, None, results)

    results.append(
        slice_result(
            "PRD-GATE-001",
            "文件存在",
            PASS,
            "无",
            "PRD 文件存在。",
            [evidence(report_path, None, "文件存在")],
            "无需修复。",
            False,
        )
    )

    try:
        raw = report_path.read_bytes()
    except OSError as exc:
        summary = "PRD 文件读取失败：%s" % exc
        results.append(
            slice_result(
                "PRD-GATE-002",
                "非空内容",
                BLOCK,
                "P0",
                summary,
                [evidence(report_path, None, summary)],
                "确认文件权限和路径后重新执行门禁。",
                True,
            )
        )
        append_unreadable_skips(results, report_path, "文件读取失败，后续静态检查无法执行。")
        return finish_report(report_path, None, results)

    fingerprint = sha256_bytes(raw)
    text = decode_markdown(raw)
    lines = text.splitlines()

    if not text.strip():
        summary = "PRD 文件为空或只有空白字符。"
        results.append(
            slice_result(
                "PRD-GATE-002",
                "非空内容",
                BLOCK,
                "P0",
                summary,
                [evidence(report_path, None, summary)],
                "补充 PRD 正文内容后重新执行门禁。",
                True,
            )
        )
        append_unreadable_skips(results, report_path, "文件为空，后续静态检查无法执行。")
        return finish_report(report_path, fingerprint, results)

    results.append(
        slice_result(
            "PRD-GATE-002",
            "非空内容",
            PASS,
            "无",
            "PRD 文件包含非空内容。",
            [evidence(report_path, None, "文件字节数：%d" % len(raw))],
            "无需修复。",
            False,
        )
    )

    headings = parse_headings(lines)
    found_sections = map_required_sections(lines, headings)

    results.append(check_markdown_title(report_path, headings))
    results.append(check_required_sections(report_path, found_sections))
    results.append(check_empty_required_sections(report_path, lines, headings, found_sections))
    results.append(check_placeholders(report_path, lines))
    results.append(check_risk_section(report_path, lines, headings, found_sections))
    results.append(check_relative_links(report_path, lines))

    return finish_report(report_path, fingerprint, results)


def append_unreadable_skips(results: List[Dict[str, object]], path: Path, reason: str) -> None:
    skipped = [
        ("PRD-GATE-003", "Markdown 标题"),
        ("PRD-GATE-004", "必填章节存在"),
        ("PRD-GATE-005", "必填章节空壳"),
        ("PRD-GATE-006", "明显占位符"),
        ("PRD-GATE-007", "风险与确认状态通行口径"),
        ("PRD-GATE-008", "Markdown 相对链接有效性"),
    ]
    for rule_id, slice_name in skipped:
        results.append(
            slice_result(
                rule_id,
                slice_name,
                SKIP,
                "无",
                reason,
                [evidence(path, None, reason)],
                "先修复前置阻断问题，再重新执行本切片。",
                False,
            )
        )


def check_markdown_title(path: Path, headings: List[Heading]) -> Dict[str, object]:
    h1_headings = [heading for heading in headings if heading.level == 1]
    if h1_headings:
        first = h1_headings[0]
        return slice_result(
            "PRD-GATE-003",
            "Markdown 标题",
            PASS,
            "无",
            "存在 Markdown 一级标题。",
            [evidence(path, first.line_no, first.raw)],
            "无需修复。",
            False,
        )
    if headings:
        first = headings[0]
        return slice_result(
            "PRD-GATE-003",
            "Markdown 标题",
            BLOCK,
            "P1",
            "未发现 Markdown 一级标题。",
            [evidence(path, first.line_no, first.raw)],
            "在文档开头补充 `# 项目名称：{项目名称}` 形式的一级标题。",
            True,
        )
    return slice_result(
        "PRD-GATE-003",
        "Markdown 标题",
        BLOCK,
        "P1",
        "未发现任何 Markdown 标题。",
        [evidence(path, None, "未匹配到以 # 开头的 Markdown 标题")],
        "按最终版 PRD 规范补充一级标题和必填章节标题。",
        True,
    )


def check_required_sections(path: Path, found_sections: Dict[str, Heading]) -> Dict[str, object]:
    missing = []
    for section in REQUIRED_SECTIONS:
        key = required_key(section)
        if key not in found_sections:
            missing.append(section)

    if not missing:
        section_evidence = [
            evidence(path, found_sections[required_key(section)].line_no, found_sections[required_key(section)].raw)
            for section in REQUIRED_SECTIONS
        ]
        return slice_result(
            "PRD-GATE-004",
            "必填章节存在",
            PASS,
            "无",
            "第 1-9 个必填章节均存在。",
            limited_evidence(section_evidence),
            "无需修复。",
            False,
        )

    missing_keys = {required_key(section) for section in missing}
    severity = "P1" if missing_keys & CORE_REQUIRED_KEYS else "P2"
    summary = "缺少必填章节：%s。" % "、".join(missing)
    return slice_result(
        "PRD-GATE-004",
        "必填章节存在",
        BLOCK,
        severity,
        summary,
        [evidence(path, None, summary)],
        "按最终版 PRD 规范补齐第 1-9 个必填章节；章节前允许保留编号。",
        True,
    )


def check_empty_required_sections(
    path: Path,
    lines: List[str],
    headings: List[Heading],
    found_sections: Dict[str, Heading],
) -> Dict[str, object]:
    empty_sections: List[Tuple[str, Heading]] = []
    for section in REQUIRED_SECTIONS:
        key = required_key(section)
        heading = found_sections.get(key)
        if not heading:
            continue
        start, end = section_bounds(heading, headings, len(lines))
        is_risk = key == required_key("风险与确认状态")
        if not substantive_lines(lines, start, end, is_risk_section=is_risk):
            empty_sections.append((section, heading))

    if not found_sections:
        reason = "未找到可检查的必填章节，先补齐章节后再检查空壳。"
        return slice_result(
            "PRD-GATE-005",
            "必填章节空壳",
            SKIP,
            "无",
            reason,
            [evidence(path, None, reason)],
            "先补齐必填章节标题和正文内容。",
            False,
        )

    if not empty_sections:
        return slice_result(
            "PRD-GATE-005",
            "必填章节空壳",
            PASS,
            "无",
            "已存在的必填章节均包含正文内容。",
            [],
            "无需修复。",
            False,
        )

    empty_names = [name for name, _ in empty_sections]
    empty_keys = {required_key(name) for name in empty_names}
    severity = "P1" if empty_keys & CORE_REQUIRED_KEYS else "P2"
    summary = "以下必填章节为空壳：%s。" % "、".join(empty_names)
    evidence_items = [
        evidence(path, heading.line_no, heading.raw) for _, heading in empty_sections
    ]
    return slice_result(
        "PRD-GATE-005",
        "必填章节空壳",
        BLOCK,
        severity,
        summary,
        limited_evidence(evidence_items),
        "为每个空壳章节补充可评审、可验收的实际内容，不能只保留标题、占位符或“不涉及”。",
        True,
    )


def check_placeholders(path: Path, lines: List[str]) -> Dict[str, object]:
    hits: List[Dict[str, object]] = []
    for line_no, line in iter_non_fenced_lines(lines):
        if PLACEHOLDER_RE.search(line):
            hits.append(evidence(path, line_no, line))

    if not hits:
        return slice_result(
            "PRD-GATE-006",
            "明显占位符",
            PASS,
            "无",
            "未发现 TODO、待补充、xxx、TBD 等明显占位符。",
            [],
            "无需修复。",
            False,
        )

    summary = "发现 %d 处明显占位符。" % len(hits)
    return slice_result(
        "PRD-GATE-006",
        "明显占位符",
        BLOCK,
        "P1",
        summary,
        limited_evidence(hits),
        "删除占位符并回填明确业务内容；如果确有未确认事项，移入“风险与确认状态”并完成确认后再放行。",
        True,
    )


def check_risk_section(
    path: Path,
    lines: List[str],
    headings: List[Heading],
    found_sections: Dict[str, Heading],
) -> Dict[str, object]:
    key = required_key("风险与确认状态")
    heading = found_sections.get(key)
    if not heading:
        reason = "未找到“风险与确认状态”章节，风险通行口径检查跳过。"
        return slice_result(
            "PRD-GATE-007",
            "风险与确认状态通行口径",
            SKIP,
            "无",
            reason,
            [evidence(path, None, reason)],
            "先补齐“风险与确认状态”章节。",
            False,
        )

    start, end = section_bounds(heading, headings, len(lines))
    raw_lines = raw_content_lines(lines, start, end)
    if not raw_lines:
        return slice_result(
            "PRD-GATE-007",
            "风险与确认状态通行口径",
            PASS,
            "无",
            "“风险与确认状态”章节为空，符合通行口径。",
            [evidence(path, heading.line_no, heading.raw)],
            "无需修复。",
            False,
        )

    all_no_risk = all(is_no_risk_line(line) for _, line in raw_lines)
    if all_no_risk:
        return slice_result(
            "PRD-GATE-007",
            "风险与确认状态通行口径",
            PASS,
            "无",
            "“风险与确认状态”章节明确无风险、无依赖或无待确认事项。",
            [evidence(path, line_no, line) for line_no, line in raw_lines[:MAX_EVIDENCE]],
            "无需修复。",
            False,
        )

    risk_lines = [
        (line_no, line)
        for line_no, line in raw_lines
        if RISK_CONFIRM_RE.search(line) and not is_no_risk_line(line)
    ]
    blocking_hits = [
        evidence(path, line_no, "%s：%s" % (risk_tracking_missing_reason(line), line))
        for line_no, line in risk_lines
        if not is_trackable_risk_line(line)
    ]
    if blocking_hits:
        summary = "“风险与确认状态”章节存在风险、依赖或待确认项，但缺少可跟踪信息。"
        return slice_result(
            "PRD-GATE-007",
            "风险与确认状态通行口径",
            BLOCK,
            "P1",
            summary,
            limited_evidence(blocking_hits),
            "为每条风险、依赖或待确认项补齐影响范围、责任人和阶段截止；补齐后可作为非阻断跟踪项放行。",
            True,
        )

    if risk_lines:
        summary = "“风险与确认状态”章节存在风险、依赖或开放问题，但均已包含影响范围、责任人和阶段截止，可作为非阻断跟踪项。"
        return slice_result(
            "PRD-GATE-007",
            "风险与确认状态通行口径",
            MANUAL,
            "P3",
            summary,
            [evidence(path, line_no, line) for line_no, line in risk_lines[:MAX_EVIDENCE]],
            "允许更新通行证；同时将这些事项作为后续开发、联调、灰度或发布前跟踪项，按阶段门禁继续关闭。",
            False,
        )

    summary = "“风险与确认状态”章节存在非空内容，但静态规则未识别为风险项或明确无风险。"
    return slice_result(
        "PRD-GATE-007",
        "风险与确认状态通行口径",
        MANUAL,
        "P2",
        summary,
        [evidence(path, line_no, line) for line_no, line in raw_lines[:MAX_EVIDENCE]],
        "人工确认该章节内容是否为说明性文本；如属于风险、依赖或开放问题，应补齐影响范围、责任人和阶段截止。",
        False,
    )


def check_relative_links(path: Path, lines: List[str]) -> Dict[str, object]:
    links = collect_relative_links(lines)
    if not links:
        return slice_result(
            "PRD-GATE-008",
            "Markdown 相对链接有效性",
            PASS,
            "无",
            "未发现显式 Markdown 相对链接。",
            [],
            "无需修复。",
            False,
        )

    missing: List[Dict[str, object]] = []
    base_dir = path.parent
    for line_no, target in links:
        target_path = (base_dir / target).resolve(strict=False)
        if not target_path.exists():
            missing.append(evidence(path, line_no, "%s -> %s" % (target, target_path)))

    if not missing:
        return slice_result(
            "PRD-GATE-008",
            "Markdown 相对链接有效性",
            PASS,
            "无",
            "显式 Markdown 相对链接均能解析到现有文件。",
            [
                evidence(path, line_no, target)
                for line_no, target in links[:MAX_EVIDENCE]
            ],
            "无需修复。",
            False,
        )

    summary = "发现 %d 处显式 Markdown 相对链接指向不存在的文件。" % len(missing)
    return slice_result(
        "PRD-GATE-008",
        "Markdown 相对链接有效性",
        BLOCK,
        "P2",
        summary,
        limited_evidence(missing),
        "修正相对链接路径，或补齐被引用的文件；只检查 Markdown 显式相对文件链接，不检查外部 URL 和页内锚点。",
        True,
    )


def finish_report(
    path: Optional[Path],
    fingerprint: Optional[str],
    results: List[Dict[str, object]],
) -> Dict[str, object]:
    blocker_count = sum(1 for item in results if item.get("是否阻断通行证") == "是")
    return {
        "检查状态": PASS if blocker_count == 0 else BLOCK,
        "PRD文件": display_path(path) if path is not None else None,
        "PRD指纹": fingerprint,
        "阻断问题数量": blocker_count,
        "切片结果": results,
        "建议更新通行证": "是" if blocker_count == 0 else "否",
    }


def main(argv: List[str]) -> int:
    if len(argv) != 2:
        report = build_cli_error_report(argv)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 2

    report = build_report(argv[1])
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["阻断问题数量"] else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
