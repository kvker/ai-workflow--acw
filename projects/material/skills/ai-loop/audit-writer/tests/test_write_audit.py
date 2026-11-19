import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "scripts" / "write_audit.py"


class WriteAuditTest(unittest.TestCase):
    def run_writer(self, *extra_args: str):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        output_dir = Path(temporary.name) / "run"
        command = [
            sys.executable,
            str(SCRIPT),
            "--output-dir", str(output_dir),
            "--task-id", "task-1",
            "--skill-run-id", "run-1",
            "--node-id", "prd",
            "--skill-id", "pm-do",
            *extra_args,
        ]
        result = subprocess.run(command, capture_output=True, text=True, check=False)
        return result, output_dir

    def test_writes_valid_record_atomically(self):
        result, output_dir = self.run_writer(
            "--result", "passed",
            "--outputs", '{"ready":true}',
            "--artifacts", '[{"path":"artifacts/prd.md"}]',
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        record = json.loads((output_dir / "audit.json").read_text(encoding="utf-8"))
        self.assertEqual(record["outputs"], {"ready": True})
        self.assertFalse((output_dir / "audit.writing.json").exists())

    def test_supports_custom_output_name(self):
        result, output_dir = self.run_writer(
            "--output-name", "development-handoff.json",
            "--result", "passed",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((output_dir / "development-handoff.json").exists())
        self.assertFalse((output_dir / "development-handoff.writing.json").exists())

    def test_rejects_wrong_json_shapes(self):
        result, _ = self.run_writer("--result", "passed", "--outputs", "[]")
        self.assertNotEqual(result.returncode, 0)
        result, _ = self.run_writer("--result", "passed", "--artifacts", "{}")
        self.assertNotEqual(result.returncode, 0)
        result, _ = self.run_writer("--result", "passed", "--artifacts", "[{\"path\":\"repos/change.md\"}]")
        self.assertNotEqual(result.returncode, 0)
        result, _ = self.run_writer(
            "--result", "passed", "--errors", "[{\"code\":\"WARN\",\"message\":\"不应存在\"}]",
        )
        self.assertNotEqual(result.returncode, 0)

    def test_rejected_requires_complete_error_pair(self):
        result, _ = self.run_writer("--result", "rejected", "--error-code", "BLOCKED")
        self.assertNotEqual(result.returncode, 0)
        result, _ = self.run_writer(
            "--result", "rejected", "--error-code", "BLOCKED", "--error-message", "缺少输入",
        )
        self.assertEqual(result.returncode, 0, result.stderr)


    def test_rejects_non_standard_json_and_blank_identifiers(self):
        result, _ = self.run_writer("--result", "passed", "--outputs", "{\"value\":NaN}")
        self.assertNotEqual(result.returncode, 0)
        result, _ = self.run_writer("--result", "passed", "--task-id", "   ")
        self.assertNotEqual(result.returncode, 0)

    def test_accepts_multiple_structured_errors(self):
        result, output_dir = self.run_writer(
            "--result", "rejected",
            "--errors", "[{\"code\":\"A\",\"message\":\"第一项\"},{\"code\":\"B\",\"message\":\"第二项\"}]",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        record = json.loads((output_dir / "audit.json").read_text(encoding="utf-8"))
        self.assertEqual(len(record["errors"]), 2)


if __name__ == "__main__":
    unittest.main()
