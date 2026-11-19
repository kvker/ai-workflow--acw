#!/usr/bin/env python3
"""为 dev-out 写入固定节点标识的流程审计。"""
import runpy
import sys
from pathlib import Path


WRAPPER_PATH = Path(__file__).absolute()
SKILLS_ROOT = WRAPPER_PATH.parents[2]
RUNTIME_WRITER = WRAPPER_PATH.parents[3] / "scripts" / "write_audit.py"
LEGACY_WRITER = SKILLS_ROOT / "audit-writer" / "scripts" / "write_audit.py"
WRITER = RUNTIME_WRITER if RUNTIME_WRITER.is_file() else LEGACY_WRITER


if __name__ == "__main__":
    sys.argv.extend(["--node-id", "development", "--skill-id", "dev-out"])
    runpy.run_path(str(WRITER), run_name="__main__")
