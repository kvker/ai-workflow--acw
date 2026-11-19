import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "compile_check.py"


def load_module():
    spec = importlib.util.spec_from_file_location("compile_check", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class CompileCheckTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.module = load_module()

    def test_detects_base_result_generic_mismatch(self):
        text = """
public class Demo {
    public BaseResult<Void> update() {
        return BaseResult.success();
    }
    public BaseResult<Void> correct() {
        return BaseResult.success(null);
    }
}
"""
        issues = self.module.java_static_issues(Path("."), "Demo.java", text)
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0]["code"], "JAVA_BASERESULT_GENERIC_MISMATCH")
        self.assertEqual(issues[0]["line"], 3)

    def test_detects_assignment_mismatch(self):
        text = """
public class Demo {
    public void run() {
        BaseResult<Void> result = BaseResult.success();
    }
}
"""
        issues = self.module.java_static_issues(Path("."), "Demo.java", text)
        self.assertEqual([issue["code"] for issue in issues], ["JAVA_BASERESULT_ASSIGN_MISMATCH"])

    def test_detects_conflict_markers(self):
        with tempfile.TemporaryDirectory() as temporary:
            repo = Path(temporary)
            source = repo / "Demo.java"
            source.write_text(
                "public class Demo {\n<<<<<<< HEAD\n    void a() {}\n=======\n    void b() {}\n>>>>>>> branch\n}\n",
                encoding="utf-8",
            )
            issues = self.module.static_issues(repo, ["Demo.java"])
        self.assertEqual({issue["code"] for issue in issues}, {"CONFLICT_MARKER"})

    def test_detects_languages(self):
        self.assertEqual(self.module.detect_languages(["src/A.java", "pom.xml"]), ["java"])
        self.assertEqual(self.module.detect_languages(["src/a.ts", "package.json"]), ["node"])
        self.assertEqual(self.module.detect_languages(["README.md"]), [])

    def test_detects_duplicate_java_method(self):
        text = """
public class Demo {
    public void save(Long id) {
    }
    public void save(Long id) {
    }
}
"""
        issues = self.module.java_static_issues(Path("."), "Demo.java", text)
        self.assertIn("JAVA_DUPLICATE_METHOD", [issue["code"] for issue in issues])

    def test_checkstyle_file_length_and_line_length(self):
        with tempfile.TemporaryDirectory() as temporary:
            repo = Path(temporary)
            (repo / "checkstyle.xml").write_text(
                '<module name="Checker">'
                '<module name="FileLength"><property name="max" value="3"/></module>'
                '<module name="LineLength"><property name="max" value="20"/></module>'
                '</module>',
                encoding="utf-8",
            )
            source = repo / "Demo.java"
            source.write_text(
                "public class Demo {\n"
                "    // this line is definitely longer than twenty chars\n"
                "    void run() {}\n"
                "}\n",
                encoding="utf-8",
            )
            issues = self.module.static_issues(repo, ["Demo.java"])
        codes = {issue["code"] for issue in issues}
        self.assertIn("CHECKSTYLE_FILE_LENGTH", codes)
        self.assertIn("CHECKSTYLE_LINE_LENGTH", codes)

    def test_checkstyle_skips_without_config(self):
        with tempfile.TemporaryDirectory() as temporary:
            repo = Path(temporary)
            source = repo / "Demo.java"
            source.write_text("public class Demo {\n    void run() {}\n}\n", encoding="utf-8")
            issues = self.module.static_issues(repo, ["Demo.java"])
        self.assertEqual(issues, [])

    def test_overall_status(self):
        self.assertEqual(self.module.overall_status([{"status": "passed"}]), "passed")
        self.assertEqual(self.module.overall_status([{"status": "passed"}, {"status": "failed"}]), "failed")
        self.assertEqual(self.module.overall_status([{"status": "passed"}, {"status": "no_changes"}]), "passed")
        self.assertEqual(self.module.overall_status([{"status": "no_changes"}]), "not_applicable")

    def test_cli_without_repositories_writes_report(self):
        with tempfile.TemporaryDirectory() as temporary:
            workspace = Path(temporary)
            output = workspace / "compile-check.json"
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--workspace", str(workspace), "--output", str(output)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(output.read_text(encoding="utf-8"))
        self.assertEqual(report["status"], "not_applicable")
        self.assertEqual(report["repositories"], [])


if __name__ == "__main__":
    unittest.main()
