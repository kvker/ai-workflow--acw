#!/usr/bin/env python3
"""物料库引用与结构巡检：断链、废弃路径、绝对路径、frontmatter 与分组登记。"""
import argparse
import os
import re
import sys
from pathlib import Path

SCAN_DIRS = ("agents", "conventions", "skills", "background")
SKIP_DIR_NAMES = {".git", "_generated", "data", "__pycache__", "node_modules"}
TEXT_EXTS = (".md", ".yaml", ".yml", ".py", ".sh", ".txt", ".mjs", ".json")
GROUPS = ("ai-loop", "manual", "shared")
SELF_PREFIX = "skills/shared/material-ref-audit/"
ALLOW_MARK = "material-ref-audit:allow-deprecated"

DEPRECATED = [
    (re.compile(r"skills/backend/"), "旧 be 目录名，应为 skills/manual/be-*"),
    (re.compile(r"skills/(pm|fe|be|qa)/"), "旧角色目录已迁移到 skills/manual/"),
    (re.compile(r"make (sync-skills|load-skills|first-change|sync-manifest-repositories|dev-setup|worktree-remove)\b"), "Makefile 命令已废弃"),
    (re.compile(r"templates/quality/"), "templates/quality/ 已归档"),
    (re.compile(r"background/(playbooks|product|design|openspec)/"), "旧 background 前缀"),
    (re.compile(r"catalog/repositories\.json"), "catalog/ 已归档"),
    (re.compile(r"(?<![\w-])modules/(fe|frontend|backend|shared)(?![\w-])"), "modules/ 已废弃，业务仓位于工作区 repos/"),
    (re.compile(r"background/projects/"), "旧项目知识目录，应改为现行约定"),
    (re.compile(r"/Users/[A-Za-z0-9_.\-]+/"), "个人绝对路径"),
]
LINK_RE = re.compile(r"\[[^\]\n]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
AT_RE = re.compile(r"(?<![\w.])@(\.{1,2}/[^\s`'\"<>)\]]+)")
TICK_DIR_RE = re.compile(r"`([a-z0-9]+(?:-[a-z0-9]+)+)/`")


def load_exceptions(path):
    items = []
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip() or line.startswith("#"):
                continue
            prefix, _, reason = line.partition("\t")
            items.append((prefix.strip(), reason.strip()))
    return items


def iter_files(root):
    for top in SCAN_DIRS:
        base = root / top
        if not base.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIR_NAMES]
            for fn in filenames:
                full = Path(dirpath) / fn
                if fn.endswith(TEXT_EXTS) and not full.relative_to(root).as_posix().startswith(SELF_PREFIX):
                    yield full


def check_file(root, path, findings):
    rel = path.relative_to(root).as_posix()
    text = path.read_text(encoding="utf-8")
    allow_deprecated = ALLOW_MARK in text[:600]
    in_fence = False
    for no, line in enumerate(text.splitlines(), 1):
        for pat, reason in ([] if allow_deprecated else DEPRECATED):
            m = pat.search(line)
            if m:
                findings.append(("废弃", rel, no, m.group(0), reason))
        if path.suffix != ".md":
            continue
        if line.strip().startswith("```"):
            in_fence = not in_fence
            continue
        for m in AT_RE.finditer(line):
            target = m.group(1).split("#")[0]
            if not (path.parent / target).resolve().exists():
                findings.append(("断链", rel, no, target, "@ 引用目标不存在"))
        if in_fence:
            continue
        for m in LINK_RE.finditer(line):
            target = m.group(1)
            if target.startswith(("http://", "https://", "mailto:", "#", "/")) or "://" in target:
                continue
            target = target.split("#")[0]
            if not target:
                continue
            resolved = (path.parent / target).resolve()
            if not resolved.exists():
                findings.append(("断链", rel, no, target, "链接目标不存在"))


def check_skills(root, findings):
    skills_root = root / "skills"
    all_dirs = {p.name for p in skills_root.rglob("*") if p.is_dir()}
    for group in GROUPS:
        gdir = skills_root / group
        if not gdir.is_dir():
            continue
        entry = gdir / "AGENTS.md"
        entry_text = entry.read_text(encoding="utf-8") if entry.is_file() else ""
        if not entry.is_file():
            findings.append(("登记", f"skills/{group}/AGENTS.md", 0, group, "分组缺少 AGENTS.md"))
        for sub in sorted(gdir.iterdir()):
            skill = sub / "SKILL.md"
            if not skill.is_file():
                continue
            text = skill.read_text(encoding="utf-8")
            m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
            name = None
            if m:
                nm = re.search(r"^name:\s*(.+)$", m.group(1), re.M)
                name = nm.group(1).strip().strip('"') if nm else None
            rel = skill.relative_to(root).as_posix()
            if name != sub.name:
                findings.append(("frontmatter", rel, 0, str(name), f"name 与目录名 {sub.name} 不一致"))
            if entry_text and not re.search(r"(?<![\w-])" + re.escape(sub.name) + r"(?![\w-])", entry_text):
                findings.append(("登记", f"skills/{group}/AGENTS.md", 0, sub.name, "技能未在分组 AGENTS.md 中登记"))
        for tok in TICK_DIR_RE.findall(entry_text):
            if tok not in all_dirs:
                findings.append(("登记", f"skills/{group}/AGENTS.md", 0, tok + "/", "AGENTS.md 登记了不存在的目录"))


def main():
    default_root = Path(__file__).resolve().parents[4]
    ap = argparse.ArgumentParser(description="物料库引用与结构巡检")
    ap.add_argument("--root", default=str(default_root), help="物料库根目录")
    args = ap.parse_args()
    root = Path(args.root).resolve()
    exc_path = root / "skills/shared/material-ref-audit/references/known-exceptions.txt"
    exceptions = load_exceptions(exc_path)

    raw = []
    files = list(iter_files(root))
    for f in files:
        check_file(root, f, raw)
    check_skills(root, raw)

    errors, pending = [], []
    for kind, rel, no, token, reason in raw:
        item = (kind, rel, no, token, reason)
        reason_pending = next((r for prefix, r in exceptions if kind == "废弃" and rel.startswith(prefix)), None)
        (pending if reason_pending else errors).append(item + ((reason_pending,) if reason_pending else ()))

    print(f"扫描文件：{len(files)} 个")
    print(f"错误：{len(errors)} 条    待决策（已知例外）：{len(pending)} 条")
    for kind, rel, no, token, reason in errors:
        loc = f"{rel}:{no}" if no else rel
        print(f"  [{kind}] {loc} -> {token}（{reason}）")
    if pending:
        print("待决策（已知例外，见 references/known-exceptions.txt）：")
        for kind, rel, no, token, reason, why in pending:
            loc = f"{rel}:{no}" if no else rel
            print(f"  [{kind}] {loc} -> {token}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
