#!/usr/bin/env python3
"""Scan frontend source files for data-qa related anchors."""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path


IGNORE_DIRS = {
    ".git",
    ".next",
    ".nuxt",
    "build",
    "coverage",
    "dist",
    "node_modules",
    "out",
}

SOURCE_EXTS = {
    ".cjs",
    ".cts",
    ".js",
    ".jsx",
    ".mjs",
    ".mts",
    ".ts",
    ".tsx",
    ".vue",
}

ANCHOR_PATTERNS = [
    re.compile(r"(data-qa(?:-legacy)?)\s*=\s*['\"]([^'\"]+)['\"]"),
    re.compile(r"(data-qa(?:-legacy)?)\s*=\s*\{\s*`([^`]+)`\s*\}"),
    re.compile(r"(data-qa(?:-legacy)?)\s*=\s*\{[^`]*`([^`]+)`[^}]*\}"),
    re.compile(r"(data-qa(?:-legacy)?)\s*=\s*\{\s*([A-Za-z_$][\w$]*(?:\.[\w$]+)*)\s*\}"),
    re.compile(r"['\"](data-qa(?:-legacy)?)['\"]\s*:\s*['\"]([^'\"]+)['\"]"),
    re.compile(r"['\"](data-qa(?:-legacy)?)['\"]\s*:\s*`([^`]+)`"),
    re.compile(r"['\"](data-qa(?:-legacy)?)['\"]\s*:[^`'\"]*`([^`]+)`"),
]

PROP_PATTERNS = {
    "dataQa": re.compile(r"\bdataQa\b"),
    "qaPrefix": re.compile(r"\bqaPrefix\b"),
    "getQaAttrs": re.compile(r"\bgetQaAttrs\b"),
    "getQaPopupClassName": re.compile(r"\bgetQaPopupClassName\b"),
}


def iter_files(paths: list[Path]) -> list[Path]:
    files: list[Path] = []
    for root in paths:
        if root.is_file():
            if root.suffix in SOURCE_EXTS:
                files.append(root)
            continue
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if any(part in IGNORE_DIRS for part in path.parts):
                continue
            if path.is_file() and path.suffix in SOURCE_EXTS:
                files.append(path)
    return sorted(set(files))


def normalize(value: str) -> str:
    if re.fullmatch(r"[A-Za-z_$][\w$]*", value):
        return f"<{value}>"
    value = re.sub(r"\$\{\s*dataQa\s*\}", "<dataQa>", value)
    value = re.sub(r"\$\{\s*qaPrefix\s*\}", "<qaPrefix>", value)
    value = re.sub(r"\$\{\s*qaRoot\s*\}", "<qaRoot>", value)
    return re.sub(r"\$\{[^}]+\}", "<expr>", value)


def classify(value: str) -> str:
    tail = re.sub(r"^<[^>]+>\.", "", value)
    if value.startswith("micro."):
        return "micro-host"
    if tail.endswith(".page") or tail.endswith(".root"):
        return "root"
    if ".search" in tail:
        return "search"
    if ".table" in tail or ".column-setting" in tail:
        return "table"
    if ".row" in tail:
        return "row"
    if ".modal." in tail or ".drawer." in tail or "-modal." in tail:
        return "modal-drawer"
    if ".form" in tail or ".field." in tail or re.search(r"\.(input|select|picker|radio|cascader)(\.|$)", tail):
        return "form-field"
    if ".upload" in tail or re.search(r"\.(file-name|status|remove|tips)$", tail):
        return "upload"
    if ".section." in tail or ".tab." in tail:
        return "section-tab"
    if re.search(r"\.(copy-[^.]+|link|view|open-origin|map-open)$", tail):
        return "field-action"
    if ".action." in tail:
        return "detail-action"
    return "other"


def scan(paths: list[Path]) -> dict:
    files = iter_files(paths)
    anchors = []
    helper_counts = Counter()

    for path in files:
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            text = path.read_text(encoding="utf-8", errors="ignore")

        for helper, pattern in PROP_PATTERNS.items():
            helper_counts[helper] += len(pattern.findall(text))

        for line_no, line in enumerate(text.splitlines(), start=1):
            seen_on_line = set()
            for pattern in ANCHOR_PATTERNS:
                for match in pattern.finditer(line):
                    attr, raw_value = match.groups()
                    seen_key = (attr, raw_value)
                    if seen_key in seen_on_line:
                        continue
                    seen_on_line.add(seen_key)
                    value = normalize(raw_value)
                    anchors.append(
                        {
                            "attr": attr,
                            "value": value,
                            "rawValue": raw_value,
                            "category": classify(value),
                            "file": str(path),
                            "line": line_no,
                        }
                    )

    value_counts = Counter((item["attr"], item["value"]) for item in anchors)
    category_counts = Counter(item["category"] for item in anchors)
    legacy = [item for item in anchors if item["attr"] == "data-qa-legacy"]
    literal_duplicates = []
    locations_by_value: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for item in anchors:
        locations_by_value[(item["attr"], item["value"])].append(item)
    for (attr, value), count in value_counts.items():
        if count <= 1 or "<expr>" in value:
            continue
        literal_duplicates.append(
            {
                "attr": attr,
                "value": value,
                "count": count,
                "locations": locations_by_value[(attr, value)][:10],
            }
        )

    values = [item["value"] for item in anchors if item["attr"] == "data-qa"]
    signals = {
        "hasPageRoot": any(value.endswith(".page") for value in values),
        "hasModalOrDrawerRoot": any(
            (".modal." in value or ".drawer." in value) and value.endswith(".root")
            for value in values
        ),
        "hasSearch": any(".search" in value for value in values),
        "hasTable": any(".table" in value for value in values),
        "hasUpload": any(".upload" in value for value in values),
        "hasPopupHelper": helper_counts["getQaPopupClassName"] > 0,
        "hasComponentQaProp": helper_counts["dataQa"] > 0 or helper_counts["qaPrefix"] > 0,
    }

    return {
        "summary": {
            "filesScanned": len(files),
            "filesWithAnchors": len({item["file"] for item in anchors}),
            "anchorOccurrences": len(anchors),
            "uniqueAnchors": len(value_counts),
            "legacyOccurrences": len(legacy),
            "literalDuplicateCount": len(literal_duplicates),
        },
        "helperCounts": dict(helper_counts),
        "categoryCounts": dict(category_counts),
        "signals": signals,
        "legacy": legacy[:50],
        "literalDuplicates": literal_duplicates[:50],
    }


def render_markdown(result: dict) -> str:
    lines = ["# data-qa Scan Report", ""]
    lines.append("## Summary")
    for key, value in result["summary"].items():
        lines.append(f"- {key}: {value}")
    lines.append("")
    lines.append("## Signals")
    for key, value in result["signals"].items():
        lines.append(f"- {key}: {value}")
    lines.append("")
    lines.append("## Categories")
    for key, value in sorted(result["categoryCounts"].items()):
        lines.append(f"- {key}: {value}")
    lines.append("")
    lines.append("## Helper Usage")
    for key, value in sorted(result["helperCounts"].items()):
        lines.append(f"- {key}: {value}")
    if result["legacy"]:
        lines.extend(["", "## Legacy Occurrences"])
        for item in result["legacy"][:20]:
            lines.append(f"- `{item['value']}` at `{item['file']}:{item['line']}`")
    if result["literalDuplicates"]:
        lines.extend(["", "## Potential Duplicate Literals"])
        for item in result["literalDuplicates"][:20]:
            first = item["locations"][0]
            lines.append(
                f"- `{item['value']}` ({item['attr']}) count={item['count']}, first=`{first['file']}:{first['line']}`"
            )
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Scan frontend files for data-qa anchors.")
    parser.add_argument("paths", nargs="+", type=Path, help="Files or directories to scan.")
    parser.add_argument("--format", choices=["json", "markdown"], default="markdown")
    args = parser.parse_args()

    result = scan(args.paths)
    if args.format == "json":
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        sys.stdout.write(render_markdown(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
