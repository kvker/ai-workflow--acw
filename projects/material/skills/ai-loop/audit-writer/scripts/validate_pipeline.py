#!/usr/bin/env python3
"""校验 AI Loop 节点 pipeline 清单与原子能力引用。

只读仓库内 Markdown 与 YAML，不执行任何流程节点。
"""
import argparse
import re
import sys
from pathlib import Path

import yaml


EXTERNAL_SKILLS = frozenset({
    "qa-whitebox-test-review",
    "source-impact-review",
    "prd-quality-review",
})
VALID_KINDS = frozenset({"skill", "agent"})
VALID_ACTIONS = frozenset({"in", "do", "out"})
REQUIRED_STEP_FIELDS = ("id", "skill", "blocking")
HANDOFF_STEP = "ai-loop-write-handoff"


class Report:
    def __init__(self) -> None:
        self.errors = []
        self.checked_pipelines = 0
        self.checked_steps = 0

    def error(self, pipeline: str, message: str) -> None:
        self.errors.append(f"{pipeline}: {message}")


def read_frontmatter_name(skill_file: Path):
    """读取 SKILL.md frontmatter 中的 name 字段。"""
    text = skill_file.read_text(encoding="utf-8")
    match = re.match(r"^---\n(.*?)\n---", text, re.S)
    if not match:
        return None
    try:
        metadata = yaml.safe_load(match.group(1)) or {}
    except yaml.YAMLError:
        return None
    name = metadata.get("name")
    return str(name).strip() if name else None


def resolve_skill_dir(ai_loop_root: Path, skill: str):
    """返回能力所在目录；外部能力只校验存在性。"""
    candidate = ai_loop_root / skill
    if candidate.is_dir():
        return candidate
    shared_root = ai_loop_root.parent / "shared"
    external = shared_root / skill
    if skill in EXTERNAL_SKILLS and external.is_dir():
        return external
    return None


def validate_skill_dirs(ai_loop_root: Path, report: Report) -> None:
    for skill_dir in sorted(ai_loop_root.iterdir()):
        if not skill_dir.is_dir():
            continue
        skill_file = skill_dir / "SKILL.md"
        if not skill_file.is_file():
            continue
        name = read_frontmatter_name(skill_file)
        if not name:
            report.error(skill_dir.name, "SKILL.md 缺少 frontmatter name")
        elif name != skill_dir.name:
            report.error(skill_dir.name, f"frontmatter name 必须与目录名一致，当前为 {name}")


def validate_step(pipeline_name: str, step, report: Report, ai_loop_root: Path, index: int) -> None:
    if not isinstance(step, dict):
        report.error(pipeline_name, f"steps[{index}] 必须是对象")
        return
    for field in REQUIRED_STEP_FIELDS:
        if field not in step:
            report.error(pipeline_name, f"steps[{index}] 缺少字段 {field}")
    step_id = str(step.get("id") or "").strip()
    skill = str(step.get("skill") or "").strip()
    kind = str(step.get("kind") or "skill").strip()
    if not step_id:
        report.error(pipeline_name, f"steps[{index}] 的 id 不能为空")
    if not skill:
        report.error(pipeline_name, f"steps[{index}] 的 skill 不能为空")
    if not isinstance(step.get("blocking"), bool):
        report.error(pipeline_name, f"steps[{index}] 的 blocking 必须是布尔值")
    if kind not in VALID_KINDS:
        report.error(pipeline_name, f"steps[{index}] 的 kind 只能是 skill 或 agent")
    if kind == "agent":
        if not str(step.get("agent") or "").strip():
            report.error(pipeline_name, f"steps[{index}] 为 agent 步骤时必须提供 agent")
        if step.get("sync") is not True:
            report.error(pipeline_name, f"steps[{index}] 为 agent 步骤时必须设置 sync: true")
    if step.get("optional") is True and not str(step.get("when") or "").strip():
        report.error(pipeline_name, f"steps[{index}] 标记 optional 时必须说明 when")
    if skill and resolve_skill_dir(ai_loop_root, skill) is None:
        report.error(pipeline_name, f"steps[{index}] 引用了不存在的能力 {skill}")
    report.checked_steps += 1


def validate_pipeline(pipeline_file: Path, ai_loop_root: Path, report: Report) -> None:
    pipeline_name = f"{pipeline_file.parent.name}/pipeline.yaml"
    try:
        data = yaml.safe_load(pipeline_file.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as error:
        report.error(pipeline_name, f"YAML 解析失败：{error}")
        return
    if not isinstance(data, dict):
        report.error(pipeline_name, "顶层必须是对象")
        return

    report.checked_pipelines += 1
    skill_id = str(data.get("skill_id") or "").strip()
    if skill_id != pipeline_file.parent.name:
        report.error(pipeline_name, f"skill_id 必须与目录名一致，当前为 {skill_id or '空'}")
    if data.get("node") not in {"prd", "development", "testing"}:
        report.error(pipeline_name, "node 只能是 prd、development 或 testing")
    if data.get("action") not in VALID_ACTIONS:
        report.error(pipeline_name, "action 只能是 in、do 或 out")

    audit_wrapper = str(data.get("audit_wrapper") or "").strip()
    if not audit_wrapper:
        report.error(pipeline_name, "缺少 audit_wrapper")
    elif not (pipeline_file.parent / audit_wrapper).is_file():
        report.error(pipeline_name, f"audit_wrapper 不存在：{audit_wrapper}")

    handoff = data.get("handoff")
    if not isinstance(handoff, dict):
        report.error(pipeline_name, "缺少 handoff 对象")
    else:
        for key in ("json", "md"):
            value = str(handoff.get(key) or "").strip()
            if not value.startswith("artifacts/"):
                report.error(pipeline_name, f"handoff.{key} 必须位于 artifacts/ 下")
            elif not value.endswith(f"-handoff.{key}"):
                report.error(pipeline_name, f"handoff.{key} 命名必须为 <node>-handoff.{key}")

    steps = data.get("steps")
    if not isinstance(steps, list) or not steps:
        report.error(pipeline_name, "steps 必须是非空数组")
        return
    seen_ids = set()
    for index, step in enumerate(steps):
        validate_step(pipeline_name, step, report, ai_loop_root, index)
        if isinstance(step, dict):
            step_id = str(step.get("id") or "").strip()
            if step_id in seen_ids:
                report.error(pipeline_name, f"步骤 id 重复：{step_id}")
            seen_ids.add(step_id)

    last_step = steps[-1] if isinstance(steps[-1], dict) else {}
    if str(last_step.get("skill") or "").strip() != HANDOFF_STEP:
        report.error(pipeline_name, f"最后一步必须是 {HANDOFF_STEP}")
    if last_step.get("blocking") is not True:
        report.error(pipeline_name, f"{HANDOFF_STEP} 必须是 blocking 步骤")
    if HANDOFF_STEP not in {str(step.get("skill") or "").strip() for step in steps if isinstance(step, dict)}:
        report.error(pipeline_name, f"缺少 {HANDOFF_STEP} 步骤")

    aggregate = data.get("aggregate")
    if not isinstance(aggregate, dict):
        report.error(pipeline_name, "缺少 aggregate 对象")
    else:
        if aggregate.get("result") != "first-blocking-failure":
            report.error(pipeline_name, "aggregate.result 只能是 first-blocking-failure")
        artifacts = aggregate.get("artifacts", [])
        if not isinstance(artifacts, list):
            report.error(pipeline_name, "aggregate.artifacts 必须是数组")
        else:
            for artifact in artifacts:
                value = str(artifact or "").strip()
                if not value.startswith("artifacts/") or ".." in value.split("/"):
                    report.error(pipeline_name, f"aggregate.artifacts 路径非法：{value or '空'}")


def main() -> int:
    parser = argparse.ArgumentParser(description="校验 AI Loop pipeline 清单")
    parser.add_argument(
        "--skills-root",
        default=str(Path(__file__).resolve().parents[3]),
        help="skills 目录，默认按脚本位置推断",
    )
    args = parser.parse_args()

    skills_root = Path(args.skills_root).resolve()
    ai_loop_root = skills_root / "ai-loop"
    if not ai_loop_root.is_dir():
        print(f"错误：找不到 AI Loop 目录：{ai_loop_root}", file=sys.stderr)
        return 1

    report = Report()
    validate_skill_dirs(ai_loop_root, report)
    for pipeline_file in sorted(ai_loop_root.glob("*/pipeline.yaml")):
        validate_pipeline(pipeline_file, ai_loop_root, report)

    if report.errors:
        for message in report.errors:
            print(f"错误：{message}", file=sys.stderr)
        print(f"校验失败：{len(report.errors)} 项问题", file=sys.stderr)
        return 1

    print(
        f"校验通过：{report.checked_pipelines} 个 pipeline，"
        f"{report.checked_steps} 个步骤"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
