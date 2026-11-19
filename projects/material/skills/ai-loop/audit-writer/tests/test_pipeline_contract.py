import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SKILLS_ROOT = Path(__file__).parents[3]
VALIDATOR = SKILLS_ROOT / "ai-loop" / "audit-writer" / "scripts" / "validate_pipeline.py"


def run_validator(skills_root: Path):
    return subprocess.run(
        [sys.executable, str(VALIDATOR), "--skills-root", str(skills_root)],
        capture_output=True,
        text=True,
        check=False,
    )


class PipelineContractTest(unittest.TestCase):
    def test_repository_pipelines_are_valid(self):
        result = run_validator(SKILLS_ROOT)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("校验通过", result.stdout)

    def test_unknown_skill_reference_fails(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            node = root / "ai-loop" / "pm-in"
            (node / "scripts").mkdir(parents=True)
            (node / "SKILL.md").write_text("---\nname: pm-in\ndescription: 测试\n---\n", encoding="utf-8")
            (node / "scripts" / "write_audit.py").write_text("", encoding="utf-8")
            (node / "pipeline.yaml").write_text(
                "node: prd\naction: in\nskill_id: pm-in\n"
                "audit_wrapper: scripts/write_audit.py\n"
                "handoff:\n  json: artifacts/prd-handoff.json\n  md: artifacts/prd-handoff.md\n"
                "steps:\n"
                "  - id: missing\n    skill: ai-loop-does-not-exist\n    blocking: true\n"
                "  - id: handoff\n    skill: ai-loop-write-handoff\n    blocking: true\n"
                "aggregate:\n  result: first-blocking-failure\n",
                encoding="utf-8",
            )
            result = run_validator(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("ai-loop-does-not-exist", result.stderr)

    def test_frontmatter_name_must_match_directory(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            skill = root / "ai-loop" / "ai-loop-check-artifact"
            skill.mkdir(parents=True)
            (skill / "SKILL.md").write_text(
                "---\nname: wrong-name\ndescription: 测试\n---\n",
                encoding="utf-8",
            )
            result = run_validator(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("frontmatter name", result.stderr)

    def test_handoff_must_be_last_blocking_step(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            node = root / "ai-loop" / "pm-in"
            (node / "scripts").mkdir(parents=True)
            (node / "SKILL.md").write_text("---\nname: pm-in\ndescription: 测试\n---\n", encoding="utf-8")
            (node / "scripts" / "write_audit.py").write_text("", encoding="utf-8")
            (node / "pipeline.yaml").write_text(
                "node: prd\naction: in\nskill_id: pm-in\n"
                "audit_wrapper: scripts/write_audit.py\n"
                "handoff:\n  json: artifacts/prd-handoff.json\n  md: artifacts/prd-handoff.md\n"
                "steps:\n"
                "  - id: handoff\n    skill: ai-loop-write-handoff\n    blocking: true\n"
                "  - id: extra\n    skill: ai-loop-check-artifact\n    blocking: false\n"
                "aggregate:\n  result: first-blocking-failure\n",
                encoding="utf-8",
            )
            artifact = root / "ai-loop" / "ai-loop-check-artifact"
            artifact.mkdir(parents=True)
            (artifact / "SKILL.md").write_text(
                "---\nname: ai-loop-check-artifact\ndescription: 测试\n---\n",
                encoding="utf-8",
            )
            result = run_validator(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("最后一步", result.stderr)


if __name__ == "__main__":
    unittest.main()
