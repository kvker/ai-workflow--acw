#!/usr/bin/env python3
"""技术栈无关的静态检查入口。

默认只做与语言无关的检查（例如合并冲突标记）；语言专用检查通过 --adapter 接入。
适配器契约：Python 脚本，接受 --workspace 与 --output，输出包含
status / summary / repositories / static_issues 的 JSON；退出码 0 表示通过。

用法：
  python3 .agents/skills/ai-loop-check-static/scripts/check_static.py --workspace "$PWD" --output /tmp/static-check.json
  python3 .agents/skills/ai-loop-check-static/scripts/check_static.py --workspace "$PWD" --output /tmp/static-check.json \
    --adapter .agents/skills/ai-loop-check-static/adapters/java/compile_check.py
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def run_git(repo: Path, args: list[str]) -> str:
    try:
        return subprocess.run(
            ["git", "-C", str(repo), *args],
            check=True,
            text=True,
            capture_output=True,
        ).stdout
    except (subprocess.CalledProcessError, OSError):
        return ""


def discover_repositories(workspace: Path) -> list[Path]:
    repos_root = workspace / "repos"
    if not repos_root.is_dir():
        return []
    return sorted(
        path for path in repos_root.iterdir()
        if path.is_dir() and (path / ".git").exists()
    )


def changed_files(repo: Path, base_ref: str) -> list[Path]:
    names: set[str] = set()
    for args in (
        ["diff", "--name-only", f"{base_ref}...HEAD"],
        ["diff", "--name-only", "main...HEAD"],
        ["status", "--porcelain=v1"],
    ):
        output = run_git(repo, args)
        for line in output.splitlines():
            if args[0] == "status":
                if len(line) < 4:
                    continue
                name = line[3:].strip()
                if " -> " in name:
                    name = name.split(" -> ", 1)[1]
            else:
                name = line.strip()
            if name:
                names.add(name)
    return [repo / name for name in sorted(names)]


def is_text(path: Path) -> bool:
    try:
        chunk = path.read_bytes()[:4096]
    except OSError:
        return False
    return b"\x00" not in chunk


def check_conflict_markers(repo: Path, files: list[Path]) -> list[dict]:
    issues = []
    for path in files:
        if not path.is_file() or not is_text(path):
            continue
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for number, line in enumerate(lines, 1):
            if line.startswith(("<<<<<<<", "=======", ">>>>>>>")):
                issues.append({
                    "repository": repo.name,
                    "file": str(path.relative_to(repo)),
                    "kind": "conflict_marker",
                    "line": number,
                })
    return issues


def run_adapter(adapter: Path, workspace: Path) -> tuple[dict, int]:
    with tempfile.TemporaryDirectory(prefix="static-adapter-") as temp_dir:
        output = Path(temp_dir) / "adapter.json"
        result = subprocess.run(
            [sys.executable, str(adapter), "--workspace", str(workspace), "--output", str(output)],
            text=True,
            capture_output=True,
        )
        payload: dict = {}
        if output.is_file():
            try:
                payload = json.loads(output.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                payload = {}
        if not isinstance(payload, dict):
            payload = {}
        return payload, result.returncode


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--adapter", default="")
    parser.add_argument("--base-ref", default="origin/main", help="基线引用；由任务上下文提供，默认示例 origin/main")
    args = parser.parse_args()

    workspace = Path(args.workspace).resolve()
    output = Path(args.output).resolve()
    base_ref = str(args.base_ref or "origin/main").strip() or "origin/main"
    repositories = discover_repositories(workspace)
    if not repositories:
        payload = {
            "status": "not_applicable",
            "summary": "未发现 repos/ 下的 Git 仓库。",
            "repositories": [],
            "static_issues": [],
        }
        write_output(output, payload)
        return 0

    repository_results = []
    issues = []
    for repo in repositories:
        files = changed_files(repo, base_ref)
        repo_issues = check_conflict_markers(repo, files)
        issues.extend(repo_issues)
        repository_results.append({
            "repository": repo.name,
            "status": "rejected" if repo_issues else "passed",
            "changedFiles": len(files),
        })

    status = "rejected" if issues else "passed"
    summary = "通用静态检查通过。" if not issues else f"发现 {len(issues)} 个通用静态问题。"

    adapter = Path(args.adapter).resolve() if args.adapter else None
    if adapter:
        adapter_payload, returncode = run_adapter(adapter, workspace)
        adapter_status = str(adapter_payload.get("status") or "")
        adapter_issues = adapter_payload.get("static_issues")
        if isinstance(adapter_issues, list):
            issues.extend(item for item in adapter_issues if isinstance(item, dict))
        if adapter_status == "rejected" or returncode != 0:
            status = "rejected"
            summary = str(adapter_payload.get("summary") or "语言适配器检查失败。")
        elif adapter_status == "not_applicable":
            summary = f"{summary} 语言适配器未适用。"
        elif not issues:
            summary = f"{summary} 语言适配器通过。"
        adapter_repositories = adapter_payload.get("repositories")
        if isinstance(adapter_repositories, list):
            repository_results.extend(item for item in adapter_repositories if isinstance(item, dict))

    payload = {
        "status": status,
        "summary": summary,
        "repositories": repository_results,
        "static_issues": issues,
    }
    write_output(output, payload)
    return 0 if status == "passed" else 1


def write_output(output: Path, payload: dict) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False))


if __name__ == "__main__":
    raise SystemExit(main())
