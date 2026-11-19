import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


AI_LOOP_SKILLS = Path(__file__).parents[2]
SKILL_NODES = {
    "pm-in": "prd",
    "pm-do": "prd",
    "pm-out": "prd",
    "dev-in": "development",
    "dev-do": "development",
    "dev-out": "development",
    "test-in": "testing",
    "test-do": "testing",
    "test-out": "testing",
}


class SkillAuditWrapperTest(unittest.TestCase):
    def test_workflow_skill_docs_match_runtime_contract(self):
        for skill_id in SKILL_NODES:
            with self.subTest(skill_id=skill_id):
                document = (AI_LOOP_SKILLS / skill_id / "SKILL.md").read_text(encoding="utf-8")
                self.assertNotIn("pm-handoff", document)
                self.assertNotIn("node_id=pm", document)
                self.assertNotIn("children.pm", document)
                self.assertNotIn("children.task", document)
                self.assertNotIn("调用 `audit-writer`", document)

    def test_wrappers_fix_node_and_skill_identifiers(self):
        for skill_id, node_id in SKILL_NODES.items():
            with self.subTest(skill_id=skill_id), tempfile.TemporaryDirectory() as temporary:
                output_dir = Path(temporary) / "run"
                wrapper = AI_LOOP_SKILLS / skill_id / "scripts" / "write_audit.py"
                self.assertTrue(wrapper.stat().st_mode & 0o111, f"{wrapper} must be executable")
                result = subprocess.run(
                    [
                        sys.executable,
                        str(wrapper),
                        "--output-dir", str(output_dir),
                        "--task-id", "task-1",
                        "--skill-run-id", "run-1",
                        "--result", "passed",
                        "--node-id", "invalid-node",
                        "--skill-id", "invalid-skill",
                    ],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                record = json.loads((output_dir / "audit.json").read_text(encoding="utf-8"))
                self.assertEqual(record["node_id"], node_id)
                self.assertEqual(record["skill_id"], skill_id)

    def test_wrappers_use_runtime_writer_in_initialized_workspace(self):
        runtime_source = AI_LOOP_SKILLS / "audit-writer" / "scripts" / "write_audit.py"
        for runtime_root in (".opencode", ".agents"):
            for skill_id, node_id in SKILL_NODES.items():
                with self.subTest(runtime_root=runtime_root, skill_id=skill_id), tempfile.TemporaryDirectory() as temporary:
                    workspace = Path(temporary)
                    wrapper_target = workspace / runtime_root / "skills" / skill_id / "scripts" / "write_audit.py"
                    runtime_target = workspace / runtime_root / "scripts" / "write_audit.py"
                    wrapper_target.parent.mkdir(parents=True)
                    runtime_target.parent.mkdir(parents=True)
                    shutil.copy2(AI_LOOP_SKILLS / skill_id / "scripts" / "write_audit.py", wrapper_target)
                    shutil.copy2(runtime_source, runtime_target)

                    output_dir = workspace / "artifacts"
                    result = subprocess.run(
                        [
                            sys.executable,
                            str(wrapper_target),
                            "--output-dir", str(output_dir),
                            "--task-id", "task-1",
                            "--skill-run-id", "run-1",
                            "--result", "passed",
                        ],
                        capture_output=True,
                        text=True,
                        check=False,
                    )
                    self.assertEqual(result.returncode, 0, result.stderr)
                    record = json.loads((output_dir / "audit.json").read_text(encoding="utf-8"))
                    self.assertEqual(record["node_id"], node_id)
                    self.assertEqual(record["skill_id"], skill_id)

    def test_wrappers_use_runtime_writer_through_skill_symlink(self):
        runtime_source = AI_LOOP_SKILLS / "audit-writer" / "scripts" / "write_audit.py"
        for runtime_root in (".opencode", ".agents"):
            for skill_id, node_id in SKILL_NODES.items():
                with self.subTest(runtime_root=runtime_root, skill_id=skill_id), tempfile.TemporaryDirectory() as temporary:
                    workspace = Path(temporary)
                    source_skill = workspace / "knowledge" / "skills" / "ai-loop" / skill_id
                    source_wrapper = source_skill / "scripts" / "write_audit.py"
                    linked_skill = workspace / runtime_root / "skills" / skill_id
                    runtime_target = workspace / runtime_root / "scripts" / "write_audit.py"
                    source_wrapper.parent.mkdir(parents=True)
                    linked_skill.parent.mkdir(parents=True)
                    runtime_target.parent.mkdir(parents=True)
                    shutil.copy2(AI_LOOP_SKILLS / skill_id / "scripts" / "write_audit.py", source_wrapper)
                    shutil.copy2(runtime_source, runtime_target)
                    linked_skill.symlink_to(source_skill, target_is_directory=True)

                    output_dir = workspace / "artifacts"
                    result = subprocess.run(
                        [
                            sys.executable,
                            str(linked_skill / "scripts" / "write_audit.py"),
                            "--output-dir", str(output_dir),
                            "--task-id", "task-1",
                            "--skill-run-id", "run-1",
                            "--result", "passed",
                        ],
                        capture_output=True,
                        text=True,
                        check=False,
                    )
                    self.assertEqual(result.returncode, 0, result.stderr)
                    record = json.loads((output_dir / "audit.json").read_text(encoding="utf-8"))
                    self.assertEqual(record["node_id"], node_id)
                    self.assertEqual(record["skill_id"], skill_id)


if __name__ == "__main__":
    unittest.main()
