#!/usr/bin/env python3
"""AI Loop 变更仓库静态编译风险检查。

本脚本不执行 Maven、Docker、pnpm、tsc 或任何构建命令，只对变更源码做低误报静态检查：

- 合并冲突标记；
- Java `BaseResult` 泛型返回类型不兼容（无参 `BaseResult.success()` 返回 `BaseResult<Object>`）；
- Java 同一文件中重复的方法声明（疑似合并重复）；
- 仓库 `checkstyle.xml` 中 FileLength / LineLength 的确定性上限（本地只做这两项关键规则，
  完整 Checkstyle 仍由发测试 Maven 构建执行）。

用法：
  python3 adapters/java/compile_check.py --workspace "$PWD" --output /tmp/compile-check.json

退出码：
  0：没有命中风险，或没有需要检查的变更；
  1：命中编译风险；
  2：参数或运行环境错误。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable


MAX_SOURCE_BYTES = 2 * 1024 * 1024
TEXT_SUFFIXES = {
    ".java", ".kt", ".kts", ".groovy", ".gradle", ".xml", ".json", ".ts", ".tsx",
    ".js", ".jsx", ".mjs", ".cjs", ".vue", ".scss", ".css", ".less", ".sql",
    ".properties", ".yml", ".yaml", ".md", ".py", ".go", ".rs",
}
JAVA_SUFFIXES = {".java"}
NODE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue"}

JAVA_METHOD_RE = re.compile(
    r"(?m)^[ \t]*(?:public|protected|private)?[ \t]*(?:static[ \t]+)?(?:final[ \t]+)?"
    r"(?P<ret>BaseResult[ \t]*<[ \t]*(?P<arg>[^>\n]+?)[ \t]*>)[ \t]+"
    r"(?P<name>[A-Za-z_$][\w$]*)[ \t]*\([^;{]*\)[ \t]*(?:throws[^{]+)?\{"
)
NO_ARG_SUCCESS_RE = re.compile(r"BaseResult\s*\.\s*success\s*\(\s*\)")
ASSIGN_SUCCESS_RE = re.compile(
    r"BaseResult\s*<\s*(?P<arg>[^>\n]+?)\s*>\s+[A-Za-z_$][\w$]*\s*=\s*BaseResult\s*\.\s*success\s*\(\s*\)\s*;"
)
JAVA_SIGNATURE_RE = re.compile(
    r"(?m)^[ \t]*(?:public|protected|private)?[ \t]*(?:static[ \t]+)?(?:final[ \t]+)?"
    r"(?:abstract[ \t]+)?(?:synchronized[ \t]+)?"
    r"(?P<ret>[A-Za-z_$][\w$.<>\[\], ?]*?)[ \t]+"
    r"(?P<name>[A-Za-z_$][\w$]*)[ \t]*\((?P<params>[^;{}]*)\)[ \t]*(?:throws[^{]+)?\{"
)
CHECKSTYLE_FILE_LENGTH_CODE = "CHECKSTYLE_FILE_LENGTH"
CHECKSTYLE_LINE_LENGTH_CODE = "CHECKSTYLE_LINE_LENGTH"
JAVA_KEYWORDS = {
    "if", "for", "while", "switch", "catch", "synchronized", "try", "return", "new",
    "else", "do", "case", "default", "assert", "throw", "break", "continue",
}


def run_command(command: list[str], cwd: Path | None = None, timeout: int | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def git_output(repo: Path, args: list[str]) -> str:
    try:
        result = run_command(["git", "-C", str(repo), *args], timeout=60)
    except subprocess.TimeoutExpired:
        return ""
    return result.stdout.strip() if result.returncode == 0 else ""


def resolve_base(repo: Path, explicit: str | None) -> str | None:
    if explicit:
        return explicit if git_output(repo, ["rev-parse", "--verify", "--quiet", explicit]) else None
    for candidate in ("origin/main", "main", "origin/master", "master"):
        if git_output(repo, ["rev-parse", "--verify", "--quiet", candidate]):
            return candidate
    return None


def parse_porcelain_paths(output: str) -> list[str]:
    paths: list[str] = []
    for chunk in output.split("\0"):
        if not chunk:
            continue
        path = chunk[3:] if len(chunk) > 3 else ""
        if path:
            paths.append(path)
    return paths


def changed_files(repo: Path, base: str | None) -> list[str]:
    paths: set[str] = set()
    if base:
        for args in (
            ["diff", "--name-only", f"{base}...HEAD"],
            ["diff", "--name-only", "HEAD"],
            ["diff", "--cached", "--name-only"],
        ):
            paths.update(line for line in git_output(repo, args).splitlines() if line.strip())
    else:
        paths.update(line for line in git_output(repo, ["diff", "--name-only", "HEAD"]).splitlines() if line.strip())
        paths.update(line for line in git_output(repo, ["diff", "--cached", "--name-only"]).splitlines() if line.strip())
    status = run_command(["git", "-C", str(repo), "status", "--porcelain=v1", "-z"], timeout=60)
    if status.returncode == 0:
        paths.update(parse_porcelain_paths(status.stdout))
    return sorted(path for path in paths if path and not path.startswith("../"))


def detect_languages(files: Iterable[str]) -> list[str]:
    languages: set[str] = set()
    for file in files:
        name = Path(file).name
        suffix = Path(file).suffix.lower()
        if suffix in JAVA_SUFFIXES or name in {"pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"}:
            languages.add("java")
        if suffix in NODE_SUFFIXES or name in {"package.json", "pnpm-lock.yaml", "tsconfig.json"}:
            languages.add("node")
    return sorted(languages)


def find_matching_brace(text: str, open_index: int) -> int | None:
    depth = 0
    i = open_index
    length = len(text)
    state = "normal"
    while i < length:
        char = text[i]
        nxt = text[i + 1] if i + 1 < length else ""
        if state == "normal":
            if char == "/" and nxt == "/":
                state = "line_comment"
                i += 2
                continue
            if char == "/" and nxt == "*":
                state = "block_comment"
                i += 2
                continue
            if char == '"':
                state = "string"
                i += 1
                continue
            if char == "'":
                state = "char"
                i += 1
                continue
            if char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    return i
            i += 1
            continue
        if state == "line_comment":
            if char == "\n":
                state = "normal"
            i += 1
            continue
        if state == "block_comment":
            if char == "*" and nxt == "/":
                state = "normal"
                i += 2
                continue
            i += 1
            continue
        if state in {"string", "char"}:
            if char == "\\":
                i += 2
                continue
            if (state == "string" and char == '"') or (state == "char" and char == "'"):
                state = "normal"
            i += 1
            continue
    return None


def normalize_java_params(params: str) -> tuple[str, ...]:
    text = re.sub(r"@\w+(?:\([^)]*\))?", " ", params or "")
    text = re.sub(r"\bfinal\b", " ", text)
    parts = [part.strip() for part in text.split(",") if part.strip()]
    normalized: list[str] = []
    for part in parts:
        tokens = part.split()
        if len(tokens) >= 2:
            # 去掉参数名，只保留类型；可变参数保持 int... 形式
            normalized.append(" ".join(tokens[:-1]))
        else:
            normalized.append(part)
    return tuple(normalized)


def read_checkstyle_limits(repo: Path) -> tuple[int | None, int | None]:
    """读取仓库 checkstyle.xml 的 FileLength/LineLength 上限。"""
    config = repo / "checkstyle.xml"
    if not config.is_file():
        return None, None
    try:
        root = ET.parse(config).getroot()
    except (OSError, ET.ParseError):
        return None, None
    file_length = None
    line_length = None
    for module in root.iter("module"):
        name = module.get("name")
        max_value = None
        for prop in module.findall("property"):
            if prop.get("name") == "max":
                max_value = prop.get("value")
                break
        if name == "FileLength" and max_value:
            try:
                file_length = int(max_value)
            except ValueError:
                pass
        elif name == "LineLength" and max_value:
            try:
                line_length = int(max_value)
            except ValueError:
                pass
    return file_length, line_length


def checkstyle_issues(
    file: str,
    text: str,
    file_length: int | None,
    line_length: int | None,
) -> list[dict[str, object]]:
    """按仓库 Checkstyle 配置执行 FileLength/LineLength 两项确定性规则。"""
    issues: list[dict[str, object]] = []
    lines = text.splitlines()
    if file_length is not None and len(lines) > file_length:
        issues.append({
            "code": CHECKSTYLE_FILE_LENGTH_CODE,
            "file": file,
            "line": 1,
            "message": f"Checkstyle FileLength：文件 {len(lines)} 行，超过上限 {file_length} 行。",
        })
    if line_length is not None:
        for index, line in enumerate(lines, start=1):
            if len(line) > line_length:
                issues.append({
                    "code": CHECKSTYLE_LINE_LENGTH_CODE,
                    "file": file,
                    "line": index,
                    "message": f"Checkstyle LineLength：本行 {len(line)} 字符，超过上限 {line_length}。",
                })
    return issues


def java_static_issues(repo: Path, file: str, text: str) -> list[dict[str, object]]:
    issues: list[dict[str, object]] = []
    for match in JAVA_METHOD_RE.finditer(text):
        open_index = match.end() - 1
        close_index = find_matching_brace(text, open_index)
        if close_index is None:
            continue
        body = text[open_index + 1:close_index]
        if not NO_ARG_SUCCESS_RE.search(body):
            continue
        argument = re.sub(r"\s+", "", match.group("arg"))
        if argument and argument != "Object":
            line = text.count("\n", 0, match.start()) + 1
            issues.append({
                "code": "JAVA_BASERESULT_GENERIC_MISMATCH",
                "file": file,
                "line": line,
                "message": (
                    f"方法 {match.group('name')} 声明返回 BaseResult<{argument}>，"
                    "但无参 BaseResult.success() 返回 BaseResult<Object>；请改为 BaseResult.success(null) "
                    "或匹配的泛型返回。"
                ),
            })
    for match in ASSIGN_SUCCESS_RE.finditer(text):
        argument = re.sub(r"\s+", "", match.group("arg"))
        if argument and argument != "Object":
            line = text.count("\n", 0, match.start()) + 1
            issues.append({
                "code": "JAVA_BASERESULT_ASSIGN_MISMATCH",
                "file": file,
                "line": line,
                "message": (
                    f"BaseResult<{argument}> 变量由无参 BaseResult.success() 赋值，"
                    "实际类型为 BaseResult<Object>；请改为 BaseResult.success(null)。"
                ),
            })
    issues.extend(java_duplicate_method_issues(file, text))
    return issues


def java_duplicate_method_issues(file: str, text: str) -> list[dict[str, object]]:
    seen: dict[tuple[str, tuple[str, ...]], int] = {}
    issues: list[dict[str, object]] = []
    for match in JAVA_SIGNATURE_RE.finditer(text):
        name = match.group("name")
        if name in JAVA_KEYWORDS:
            continue
        return_type = re.sub(r"\s+", " ", match.group("ret")).strip()
        if return_type in JAVA_KEYWORDS or return_type.endswith("="):
            continue
        signature = (name, normalize_java_params(match.group("params")))
        line = text.count("\n", 0, match.start()) + 1
        if signature in seen:
            issues.append({
                "code": "JAVA_DUPLICATE_METHOD",
                "file": file,
                "line": line,
                "message": (
                    f"方法 {name} 与第 {seen[signature]} 行签名重复，疑似合并残留；"
                    "请确认只保留一份声明。"
                ),
            })
        else:
            seen[signature] = line
    return issues


def read_text_file(path: Path) -> str | None:
    try:
        if path.stat().st_size > MAX_SOURCE_BYTES:
            return None
        data = path.read_bytes()
    except OSError:
        return None
    if b"\0" in data:
        return None
    return data.decode("utf-8", errors="replace")


def static_issues(repo: Path, files: Iterable[str]) -> list[dict[str, object]]:
    issues: list[dict[str, object]] = []
    checkstyle_file_length, checkstyle_line_length = read_checkstyle_limits(repo)
    for file in files:
        path = repo / file
        if not path.is_file() or path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        text = read_text_file(path)
        if text is None:
            continue
        has_open_marker = any(line.startswith("<<<<<<<") for line in text.splitlines())
        for index, line in enumerate(text.splitlines(), start=1):
            if line.startswith("<<<<<<<") or line.startswith(">>>>>>>") or (has_open_marker and line.startswith("=======")):
                issues.append({
                    "code": "CONFLICT_MARKER",
                    "file": file,
                    "line": index,
                    "message": "变更文件残留合并冲突标记，请清理后再提交。",
                })
        if path.suffix.lower() == ".java":
            issues.extend(java_static_issues(repo, file, text))
            issues.extend(checkstyle_issues(
                file, text, checkstyle_file_length, checkstyle_line_length,
            ))
    return issues


def resolve_repositories(workspace: Path, requested: list[str]) -> list[Path]:
    if requested:
        repositories = []
        for item in requested:
            path = Path(item)
            if not path.is_absolute():
                path = workspace / path
            if not (path / ".git").exists():
                raise SystemExit(f"仓库不存在或不是 Git 仓库：{path}")
            repositories.append(path.resolve())
        return repositories
    repos_root = workspace / "repos"
    if not repos_root.is_dir():
        return []
    return sorted(
        path.resolve()
        for path in repos_root.iterdir()
        if path.is_dir() and (path / ".git").exists()
    )


def check_repository(repo: Path, options: argparse.Namespace) -> dict[str, object]:
    base = resolve_base(repo, options.base)
    files = changed_files(repo, base)
    if not files:
        return {
            "repository": repo.name,
            "path": str(repo),
            "base": base,
            "changed_files": [],
            "languages": [],
            "status": "no_changes",
            "static_issues": [],
        }

    languages = detect_languages(files)
    issues = static_issues(repo, files)
    if issues:
        status = "failed"
    elif not languages:
        status = "not_applicable"
    else:
        status = "passed"
    return {
        "repository": repo.name,
        "path": str(repo),
        "base": base,
        "changed_files": files,
        "languages": languages,
        "status": status,
        "static_issues": issues,
    }


def summarize(repositories: list[dict[str, object]]) -> dict[str, int]:
    summary = {"passed": 0, "failed": 0, "not_applicable": 0, "no_changes": 0}
    for repository in repositories:
        status = str(repository.get("status") or "no_changes")
        summary[status] = summary.get(status, 0) + 1
    return summary


def overall_status(repositories: list[dict[str, object]]) -> str:
    statuses = {str(repository.get("status")) for repository in repositories}
    effective = statuses - {"no_changes"}
    if "failed" in effective:
        return "failed"
    if not effective:
        return "not_applicable"
    if effective <= {"passed"}:
        return "passed"
    return "not_applicable"


def write_report(report: dict[str, object], output: str | None) -> None:
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if not output:
        return
    target = Path(output)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=str(target.parent), delete=False) as handle:
        handle.write(text + "\n")
        handle.flush()
        os.fsync(handle.fileno())
        temporary = handle.name
    os.replace(temporary, target)


def print_summary(report: dict[str, object]) -> None:
    print(f"compile-check: {report['status']}")
    for repository in report.get("repositories", []):  # type: ignore[union-attr]
        print(f"- {repository.get('repository')}: {repository.get('status')} ({', '.join(repository.get('languages') or []) or '无编译语言'})")
        for issue in repository.get("static_issues") or []:
            print(f"  * {issue.get('code')} {issue.get('file')}:{issue.get('line')} {issue.get('message')}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="AI Loop 变更仓库静态编译风险检查")
    parser.add_argument("--workspace", default=".", help="工作区根目录，默认当前目录")
    parser.add_argument("--repo", action="append", default=[], help="限定仓库路径，可重复；默认扫描 repos/ 下全部 Git 仓库")
    parser.add_argument("--base", default=None, help="基线分支或提交；默认自动探测 origin/main/main/origin/master/master")
    parser.add_argument("--output", default=None, help="检查结果 JSON 输出路径")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    options = parser.parse_args(argv)
    workspace = Path(options.workspace).expanduser().resolve()
    if not workspace.is_dir():
        print(f"工作区不存在：{workspace}", file=sys.stderr)
        return 2
    try:
        repositories = resolve_repositories(workspace, options.repo)
    except SystemExit as error:
        print(str(error), file=sys.stderr)
        return 2

    results = [check_repository(repository, options) for repository in repositories]
    status = overall_status(results)
    report = {
        "schema_version": "1.0",
        "status": status,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "workspace": str(workspace),
        "base": options.base,
        "summary": summarize(results),
        "repositories": results,
    }
    write_report(report, options.output)
    print_summary(report)
    return 1 if status == "failed" else 0


if __name__ == "__main__":
    raise SystemExit(main())
