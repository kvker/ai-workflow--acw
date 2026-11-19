from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path


MIN_PYTHON = (3, 8)
DEFAULT_SKILL_IMPORTS = ["yaml"]
DEFAULT_SCENE_IMPORTS = ["yaml", "requests", "pymysql", "dbutils"]


def 物料库_root() -> Path:
    return Path(__file__).resolve().parents[4]


def is_pytest_auto_api_repo(path: Path) -> bool:
    return (path / "run.py").exists() and (path / "data" / "api").exists()


def find_default_repo() -> Path | None:
    env_value = os.environ.get("PYTEST_AUTO_API_REPO")
    if env_value:
        return Path(env_value).expanduser()

    root = 物料库_root()
    current = Path.cwd().resolve()
    candidates = [
        current,
        current / "pytest_auto_api",
        current.parent / "pytest_auto_api",
        current.parent.parent / "pytest_auto_api",
        root.parent / "pytest_auto_api",
    ]
    for candidate in candidates:
        if is_pytest_auto_api_repo(candidate):
            return candidate
    return None


def shell_join(command: list[str]) -> str:
    return " ".join(shlex.quote(str(item)) for item in command)


def unique_candidates(items: list[tuple[str, str]]) -> list[tuple[str, str]]:
    seen = set()
    result = []
    for source, item in items:
        if not item or item in seen:
            continue
        seen.add(item)
        result.append((source, item))
    return result


def resolve_python_reference(base: Path, value: str | None) -> str | None:
    if not value:
        return None
    expanded = Path(value).expanduser()
    if expanded.is_absolute():
        return str(expanded)
    if "/" not in value and "\\" not in value:
        return value

    base_candidate = base / expanded
    if base_candidate.exists():
        return str(base_candidate)

    cwd_candidate = Path.cwd() / expanded
    if cwd_candidate.exists():
        return str(cwd_candidate.resolve())

    return str(base_candidate)


def existing_python(path: Path) -> str | None:
    if path.exists() and os.access(path, os.X_OK):
        return str(path)
    return None


def candidate_skill_pythons(explicit_python: str | None) -> list[tuple[str, str]]:
    root = 物料库_root()
    candidates = []
    if explicit_python:
        candidates.append(("explicit --skill-python", resolve_python_reference(root, explicit_python) or explicit_python))
    env_python = os.environ.get("QA_SKILL_PYTHON")
    if env_python:
        candidates.append(("QA_SKILL_PYTHON", resolve_python_reference(root, env_python) or env_python))
    candidates.append(("current interpreter", sys.executable))
    for name in ("python3", "python"):
        found = shutil.which(name)
        if found:
            candidates.append((f"PATH {name}", found))
    return unique_candidates(candidates)


def candidate_scene_pythons(repo: Path, explicit_python: str | None) -> list[tuple[str, str]]:
    candidates = []
    if explicit_python:
        candidates.append(("explicit --python", resolve_python_reference(repo, explicit_python) or explicit_python))
    env_python = os.environ.get("PYTEST_AUTO_API_PYTHON")
    if env_python:
        candidates.append(("PYTEST_AUTO_API_PYTHON", resolve_python_reference(repo, env_python) or env_python))
    for source, relative in (
        ("repo .venv", ".venv/bin/python"),
        ("repo venv", "venv/bin/python"),
        ("repo .venv Windows", ".venv/Scripts/python.exe"),
        ("repo venv Windows", "venv/Scripts/python.exe"),
    ):
        python_path = existing_python(repo / relative)
        if python_path:
            candidates.append((source, python_path))
    for name in ("python3", "python"):
        found = shutil.which(name)
        if found:
            candidates.append((f"PATH {name}", found))
    candidates.append(("current interpreter", sys.executable))
    return unique_candidates(candidates)


def parse_imports(value: str | None, defaults: list[str]) -> list[str]:
    if value is None:
        return defaults
    return [item.strip() for item in value.split(",") if item.strip()]


def python_exists(python_bin: str) -> bool:
    if "/" in python_bin or "\\" in python_bin:
        return Path(python_bin).exists()
    return shutil.which(python_bin) is not None


def python_executable(python_bin: str) -> bool:
    if Path(python_bin).exists():
        return os.access(python_bin, os.X_OK)
    return shutil.which(python_bin) is not None


def python_version(python_bin: str) -> tuple[bool, str, tuple[int, int, int] | None]:
    code = "import sys; print('%d.%d.%d' % sys.version_info[:3])"
    try:
        completed = subprocess.run(
            [python_bin, "-c", code],
            text=True,
            capture_output=True,
            timeout=10,
        )
    except Exception as exc:
        return False, str(exc), None
    output = (completed.stdout or completed.stderr).strip()
    if completed.returncode != 0:
        return False, output, None
    match = re.search(r"(\d+)\.(\d+)\.(\d+)", output)
    if not match:
        return False, output or "unknown version", None
    version = tuple(int(part) for part in match.groups())
    return True, output, version


def version_supported(version: tuple[int, int, int] | None) -> bool:
    if version is None:
        return False
    return version[:2] >= MIN_PYTHON


def check_imports(python_bin: str, imports: list[str]) -> tuple[bool, str]:
    if not imports:
        return True, "not requested"
    code = "import " + ", ".join(imports)
    try:
        completed = subprocess.run(
            [python_bin, "-c", code],
            text=True,
            capture_output=True,
            timeout=20,
        )
    except Exception as exc:
        return False, str(exc)
    if completed.returncode == 0:
        return True, "ok"
    output = (completed.stderr or completed.stdout).strip()
    return False, output or f"import check failed: {imports}"


def skill_script_paths() -> list[Path]:
    root = 物料库_root()
    return sorted((root / "skills" / "qa").glob("**/scripts/*.py"))


def check_py_compile(python_bin: str, scripts: list[Path]) -> tuple[bool, str]:
    command = [python_bin, "-m", "py_compile"] + [str(path) for path in scripts]
    try:
        completed = subprocess.run(
            command,
            cwd=str(物料库_root()),
            text=True,
            capture_output=True,
            timeout=30,
        )
    except Exception as exc:
        return False, str(exc)
    if completed.returncode == 0:
        return True, f"ok ({len(scripts)} scripts)"
    output = (completed.stderr or completed.stdout).strip()
    return False, output or "py_compile failed"


def probe_skill_pythons(explicit_python: str | None, imports: list[str]) -> list[dict]:
    scripts = skill_script_paths()
    probes = []
    for source, python_bin in candidate_skill_pythons(explicit_python):
        exists = python_exists(python_bin)
        executable = python_executable(python_bin) if exists else False
        version_ok, version_text, version = python_version(python_bin) if executable else (False, "not executable", None)
        min_version_ok = version_supported(version) if version_ok else False
        imports_ok, imports_message = check_imports(python_bin, imports) if min_version_ok else (False, "skipped")
        compile_ok, compile_message = (
            check_py_compile(python_bin, scripts) if min_version_ok and imports_ok else (False, "skipped")
        )
        probes.append(
            {
                "source": source,
                "python": python_bin,
                "exists": exists,
                "executable": executable,
                "version": version_text,
                "min_version_ok": min_version_ok,
                "imports_ok": imports_ok,
                "imports": imports_message,
                "compile_ok": compile_ok,
                "compile": compile_message,
                "usable": bool(executable and version_ok and min_version_ok and imports_ok and compile_ok),
            }
        )
    return probes


def probe_scene_pythons(
    repo: Path,
    explicit_python: str | None,
    imports: list[str],
    check_imports_enabled: bool,
) -> list[dict]:
    probes = []
    for source, python_bin in candidate_scene_pythons(repo, explicit_python):
        exists = python_exists(python_bin)
        executable = python_executable(python_bin) if exists else False
        version_ok, version_text, version = python_version(python_bin) if executable else (False, "not executable", None)
        min_version_ok = version_supported(version) if version_ok else False
        imports_ok, imports_message = (
            check_imports(python_bin, imports) if min_version_ok and check_imports_enabled else (True, "skipped")
        )
        probes.append(
            {
                "source": source,
                "python": python_bin,
                "exists": exists,
                "executable": executable,
                "version": version_text,
                "min_version_ok": min_version_ok,
                "imports_checked": check_imports_enabled,
                "imports_ok": imports_ok,
                "imports": imports_message,
                "usable": bool(executable and version_ok and min_version_ok and imports_ok),
            }
        )
    return probes


def select_probe(probes: list[dict]) -> dict | None:
    for probe in probes:
        if probe["usable"]:
            return probe
    return None


def resolve_repo(repo_arg: str | None) -> tuple[Path | None, str | None]:
    if not repo_arg:
        return None, None
    repo_candidate = Path(repo_arg).expanduser().resolve()
    if not repo_candidate.exists():
        return None, f"repo not found: {repo_candidate}"
    if not is_pytest_auto_api_repo(repo_candidate):
        return None, f"not a pytest-auto-api repo: {repo_candidate}"
    return repo_candidate, None


def require_repo(repo_arg: str | None) -> Path:
    repo, repo_error = resolve_repo(repo_arg)
    if repo_error:
        raise SystemExit(repo_error)
    if repo is None:
        raise SystemExit("repo not found. Pass --repo or set PYTEST_AUTO_API_REPO.")
    return repo


def normalize_yaml(repo: Path, yaml_file: str) -> str:
    yaml_path = Path(yaml_file).expanduser()
    if yaml_path.is_absolute():
        try:
            return str(yaml_path.resolve().relative_to(repo))
        except ValueError:
            return str(yaml_path.resolve())
    return yaml_file


def validate_recording_path(recording: str | None) -> str | None:
    if not recording:
        return None
    recording_path = Path(recording).expanduser()
    if not recording_path.exists():
        return f"recording not found: {recording_path}"
    if recording_path.suffix.lower() not in {".har", ".chls"}:
        return f"unsupported recording suffix: {recording_path.suffix or '<none>'}; use .har or .chls"
    return None


def yaml_path_for_check(repo: Path, yaml_file: str) -> Path:
    yaml_path = Path(yaml_file).expanduser()
    if yaml_path.is_absolute():
        return yaml_path
    return repo / yaml_path


def validate_yaml_path(repo: Path | None, yaml_file: str | None) -> str | None:
    if not yaml_file:
        return None
    if repo is None:
        return "repo is required when --yaml is provided"
    yaml_path = yaml_path_for_check(repo, yaml_file)
    if not yaml_path.exists():
        return f"YAML file not found: {yaml_path}"
    if yaml_path.suffix.lower() not in {".yaml", ".yml"}:
        return f"YAML file should end with .yaml or .yml: {yaml_path}"
    return None


def require_yaml(repo: Path, yaml_file: str) -> None:
    yaml_error = validate_yaml_path(repo, yaml_file)
    if yaml_error:
        raise SystemExit(yaml_error)


def conversion_command(skill_python: str, recording: str | None, host: str | None, host_contains: str | None) -> list[str] | None:
    if not recording:
        return None
    command = [
        skill_python,
        "skills/manual/test-scene-script-generation/scripts/export_recording_requests_json.py",
        recording,
    ]
    if host:
        command.extend(["--host", host])
    elif host_contains:
        command.extend(["--host-contains", host_contains])
    return command


def scene_command(scene_python: str, repo: Path, yaml_file: str | None) -> list[str] | None:
    if not yaml_file:
        return None
    return [scene_python, "run.py", "--local", "-y", normalize_yaml(repo, yaml_file)]


def print_probe_list(probes: list[dict], include_compile: bool) -> None:
    for index, probe in enumerate(probes, start=1):
        status = "usable" if probe["usable"] else "unusable"
        print(f"{index}. [{status}] {probe['source']}: {probe['python']}")
        print(f"   exists={probe['exists']} executable={probe['executable']}")
        print(f"   version={probe['version']} min_version_ok={probe['min_version_ok']}")
        print(f"   imports_ok={probe['imports_ok']} imports={probe['imports']}")
        if include_compile:
            print(f"   compile_ok={probe['compile_ok']} compile={probe['compile']}")


def print_doctor_report(
    repo: Path | None,
    repo_error: str | None,
    recording_error: str | None,
    yaml_error: str | None,
    skill_probes: list[dict],
    scene_probes: list[dict],
    recording: str | None,
    yaml_file: str | None,
    host: str | None,
    host_contains: str | None,
    as_json: bool,
) -> int:
    selected_skill = select_probe(skill_probes)
    selected_scene = select_probe(scene_probes) if scene_probes else None
    overall_ok = (
        selected_skill is not None
        and repo_error is None
        and recording_error is None
        and yaml_error is None
        and (repo is None or selected_scene is not None)
    )

    if as_json:
        payload = {
            "overall_ok": overall_ok,
            "物料库_repo": str(物料库_root()),
            "pytest_auto_api_repo": str(repo) if repo else None,
            "repo_error": repo_error,
            "recording_error": recording_error,
            "yaml_error": yaml_error,
            "selected_skill": selected_skill,
            "selected_scene": selected_scene,
            "skill_probes": skill_probes,
            "scene_probes": scene_probes,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0 if overall_ok else 1

    print("Runtime environment check")
    print(f"物料库_repo: {物料库_root()}")
    print(f"pytest_auto_api_repo: {repo if repo else 'not checked'}")
    if repo_error:
        print(f"repo_error: {repo_error}")
    if recording_error:
        print(f"recording_error: {recording_error}")
    if yaml_error:
        print(f"yaml_error: {yaml_error}")
    print()

    print("Skill scripts environment:")
    if selected_skill:
        print(f"Recommended skill Python: {selected_skill['python']} ({selected_skill['source']})")
        command = conversion_command(selected_skill["python"], recording, host, host_contains) if not recording_error else None
        if command:
            print("Recording conversion command:")
            print(f"cd {shlex.quote(str(物料库_root()))} && {shell_join(command)}")
    else:
        print("No usable Python for 物料库 skill scripts.")
    print("Skill Python probes:")
    print_probe_list(skill_probes, include_compile=True)
    print()

    print("pytest-auto-api scene environment:")
    if repo_error:
        print(f"Failed: {repo_error}")
    elif repo is None:
        print("Skipped: repo not found. Pass --repo or set PYTEST_AUTO_API_REPO.")
    elif selected_scene:
        print(f"Recommended scene Python: {selected_scene['python']} ({selected_scene['source']})")
        command = scene_command(selected_scene["python"], repo, yaml_file) if not yaml_error else None
        if command:
            print("Scene run command:")
            print(f"cd {shlex.quote(str(repo))} && {shell_join(command)}")
    else:
        print("No usable Python for pytest-auto-api scene run.")
    if scene_probes:
        print("Scene Python probes:")
        print_probe_list(scene_probes, include_compile=False)

    if not overall_ok:
        print()
        print("Result: environment check failed. Fix the missing interpreter/dependencies before generating or running YAML.")
        return 1

    print()
    print("Result: environment check passed.")
    return 0


def looks_like_interpreter_issue(output: str) -> bool:
    markers = (
        "module 'collections' has no attribute 'Mapping'",
        "No module named",
        "ImportError",
        "ModuleNotFoundError",
    )
    return any(marker in output for marker in markers)


def print_scene_command(repo: Path, yaml_file: str, probes: list[dict], command_only: bool) -> int:
    selected = select_probe(probes)
    yaml_arg = normalize_yaml(repo, yaml_file)
    if selected:
        command = scene_command(selected["python"], repo, yaml_arg)
        if command_only:
            print(f"cd {shlex.quote(str(repo))} && {shell_join(command)}")
            return 0
        print("Recommended command:")
        print(f"cd {repo}")
        print(shell_join(command))
        print()
        print(f"Interpreter source: {selected['source']}")
        print(f"Python: {selected['python']}")
        print(f"Python version: {selected['version']}")
    elif command_only:
        return 1
    else:
        print("No usable Python interpreter found.")

    print()
    print("Interpreter probes:")
    print_probe_list(probes, include_compile=False)
    return 0 if selected else 1


def run_scene(repo: Path, yaml_file: str, probes: list[dict], explicit_python: str | None) -> int:
    yaml_arg = normalize_yaml(repo, yaml_file)
    runnable = [probe for probe in probes if probe["usable"]]
    last_output = ""

    for index, probe in enumerate(runnable, start=1):
        command = scene_command(probe["python"], repo, yaml_arg)
        print(f"[run-scene] try {index}/{len(runnable)} ({probe['source']}): {shell_join(command)}", flush=True)
        completed = subprocess.run(command, cwd=str(repo), text=True, capture_output=True)
        if completed.stdout:
            print(completed.stdout, end="")
        if completed.stderr:
            print(completed.stderr, end="", file=sys.stderr)
        if completed.returncode == 0:
            return 0

        last_output = f"{completed.stdout}\n{completed.stderr}"
        if explicit_python:
            return completed.returncode
        if not looks_like_interpreter_issue(last_output):
            return completed.returncode
        print("[run-scene] interpreter/dependency failure detected, trying next Python.", flush=True)

    print("[run-scene] all usable Python candidates failed.", file=sys.stderr)
    if not runnable:
        print_scene_command(repo, yaml_file, probes, command_only=False)
    elif last_output:
        print(last_output, file=sys.stderr)
    return 1


def add_repo_arg(parser: argparse.ArgumentParser) -> None:
    default_repo = find_default_repo()
    parser.add_argument(
        "--repo",
        default=str(default_repo) if default_repo else None,
        help="pytest-auto-api repository path. Defaults to PYTEST_AUTO_API_REPO or a nearby pytest_auto_api repo.",
    )


def add_scene_runtime_args(parser: argparse.ArgumentParser) -> None:
    add_repo_arg(parser)
    parser.add_argument("-y", "--yaml", required=True, help="Scene YAML path, relative to repo or absolute.")
    parser.add_argument("--python", default=None, help="Explicit Python interpreter for pytest-auto-api scene run.")
    parser.add_argument(
        "--imports",
        default=None,
        help="Comma-separated modules for scene runtime import check. Defaults to yaml,requests,pymysql,dbutils.",
    )
    parser.add_argument(
        "--no-check-imports",
        action="store_true",
        help="Skip scene runtime dependency import checks before selecting Python.",
    )


def command_doctor(args: argparse.Namespace) -> int:
    skill_imports = parse_imports(args.skill_imports, DEFAULT_SKILL_IMPORTS)
    scene_imports = parse_imports(args.scene_imports, DEFAULT_SCENE_IMPORTS)
    skill_probes = probe_skill_pythons(args.skill_python, skill_imports)
    recording_error = validate_recording_path(args.recording)
    repo, repo_error = resolve_repo(args.repo)
    yaml_error = validate_yaml_path(repo, args.yaml)
    scene_probes = probe_scene_pythons(repo, args.scene_python, scene_imports, True) if repo else []

    return print_doctor_report(
        repo,
        repo_error,
        recording_error,
        yaml_error,
        skill_probes,
        scene_probes,
        args.recording,
        args.yaml,
        args.host,
        args.host_contains,
        args.json,
    )


def command_print_scene(args: argparse.Namespace) -> int:
    repo = require_repo(args.repo)
    require_yaml(repo, args.yaml)
    imports = parse_imports(args.imports, DEFAULT_SCENE_IMPORTS)
    probes = probe_scene_pythons(repo, args.python, imports, not args.no_check_imports)
    return print_scene_command(repo, args.yaml, probes, command_only=args.command == "print-command")


def command_run_scene(args: argparse.Namespace) -> int:
    repo = require_repo(args.repo)
    require_yaml(repo, args.yaml)
    imports = parse_imports(args.imports, DEFAULT_SCENE_IMPORTS)
    probes = probe_scene_pythons(repo, args.python, imports, not args.no_check_imports)
    return run_scene(repo, args.yaml, probes, args.python)


def main() -> None:
    parser = argparse.ArgumentParser(description="QA scene script runtime environment helper.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    doctor = subparsers.add_parser("doctor", help="Check skill script and pytest-auto-api scene runtime environments.")
    add_repo_arg(doctor)
    doctor.add_argument("-y", "--yaml", default=None, help="Scene YAML path, relative to repo or absolute. Optional.")
    doctor.add_argument("--recording", default=None, help="HAR/CHLS recording path. Optional; used to print conversion command.")
    doctor.add_argument("--host", default=None, help="Exact host for recording conversion command.")
    doctor.add_argument("--host-contains", default="example.com", help="Host contains filter for recording conversion command.")
    doctor.add_argument("--skill-python", default=None, help="Explicit Python for 物料库 skill scripts.")
    doctor.add_argument("--scene-python", default=None, help="Explicit Python for pytest-auto-api scene run.")
    doctor.add_argument("--skill-imports", default=None, help="Comma-separated imports for skill script check. Defaults to yaml.")
    doctor.add_argument(
        "--scene-imports",
        default=None,
        help="Comma-separated imports for scene runtime check. Defaults to yaml,requests,pymysql,dbutils.",
    )
    doctor.add_argument("--json", action="store_true", help="Print JSON report.")

    print_command = subparsers.add_parser("print-command", help="Print recommended pytest-auto-api scene run command.")
    add_scene_runtime_args(print_command)

    run_command = subparsers.add_parser("run-scene", help="Run pytest-auto-api scene YAML with selected Python interpreter.")
    add_scene_runtime_args(run_command)

    args = parser.parse_args()
    if args.command == "doctor":
        raise SystemExit(command_doctor(args))
    if args.command == "print-command":
        raise SystemExit(command_print_scene(args))
    if args.command == "run-scene":
        raise SystemExit(command_run_scene(args))
    raise SystemExit(f"Unsupported command: {args.command}")


if __name__ == "__main__":
    main()
