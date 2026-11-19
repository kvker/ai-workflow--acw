#!/usr/bin/env python3
"""流程节点审计文件原子写入器。"""
import argparse
import json
import os
import sys


REQUIRED_FIELDS = ("schema_version", "task_id", "skill_run_id", "node_id", "skill_id", "result")
VALID_RESULTS = ("passed", "rejected", "error")


def reject_non_standard_number(value: str):
    raise ValueError(f"不允许非标准 JSON 数值：{value}")


def is_valid_artifact(item) -> bool:
    if not isinstance(item, dict) or set(item) - {"path", "description"}:
        return False
    if not isinstance(item.get("path"), str):
        return False
    if "description" in item and not isinstance(item["description"], str):
        return False
    normalized = item["path"].strip().replace("\\", "/")
    return normalized.startswith("artifacts/") and ".." not in normalized.split("/")


def main() -> int:
    parser = argparse.ArgumentParser(description="写入流程节点审计文件")
    parser.add_argument("--output-dir", required=True, help="审计输出目录")
    parser.add_argument("--output-name", default="audit.json", help="审计输出文件名")
    parser.add_argument("--task-id", required=True)
    parser.add_argument("--skill-run-id", required=True)
    parser.add_argument("--node-id", required=True)
    parser.add_argument("--skill-id", required=True)
    parser.add_argument("--result", required=True, choices=VALID_RESULTS)
    parser.add_argument("--outputs", default="{}", help="outputs JSON 字符串")
    parser.add_argument("--artifacts", default="[]", help="artifacts JSON 数组")
    parser.add_argument("--errors", default="[]", help="errors JSON 数组")
    parser.add_argument("--error-code", help="错误码（result 为 rejected 或 error 时）")
    parser.add_argument("--error-message", help="错误信息")
    args = parser.parse_args()

    try:
        loads = lambda value: json.loads(value, parse_constant=reject_non_standard_number)
        outputs = loads(args.outputs) if args.outputs else {}
        artifacts = loads(args.artifacts) if args.artifacts else []
        errors = loads(args.errors) if args.errors else []
    except (json.JSONDecodeError, ValueError) as error:
        print(f"错误：JSON 参数无效：{error}", file=sys.stderr)
        return 1
    if not isinstance(outputs, dict):
        print("错误：outputs 必须是 JSON 对象", file=sys.stderr)
        return 1
    if not isinstance(artifacts, list) or any(not is_valid_artifact(item) for item in artifacts):
        print("错误：artifacts 必须是包含有效 path 的 JSON 数组", file=sys.stderr)
        return 1
    if not isinstance(errors, list) or any(
        not isinstance(item, dict) or set(item) != {"code", "message"}
        or not isinstance(item.get("code"), str) or not item["code"].strip()
        or not isinstance(item.get("message"), str) or not item["message"].strip()
        for item in errors
    ):
        print("错误：errors 必须是包含有效 code 和 message 的 JSON 数组", file=sys.stderr)
        return 1
    error_code = (args.error_code or "").strip()
    error_message = (args.error_message or "").strip()
    if bool(error_code) != bool(error_message):
        print("错误：error-code 和 error-message 必须同时提供", file=sys.stderr)
        return 1
    if error_code and error_message:
        errors.append({"code": error_code, "message": error_message})
    if args.result == "passed" and errors:
        print("错误：passed 不得包含 errors", file=sys.stderr)
        return 1
    if args.result in ("rejected", "error") and not errors:
        print("错误：rejected 或 error 必须提供错误码和错误信息", file=sys.stderr)
        return 1

    record = {
        "schema_version": "1.0",
        "task_id": args.task_id,
        "skill_run_id": args.skill_run_id,
        "node_id": args.node_id,
        "skill_id": args.skill_id,
        "result": args.result,
        "outputs": outputs,
        "artifacts": artifacts,
        "errors": errors,
    }

    for field in REQUIRED_FIELDS:
        value = record.get(field)
        if not isinstance(value, str) or not value.strip():
            print(f"错误：字段 {field} 不能为空", file=sys.stderr)
            return 1
        record[field] = value.strip()

    output_name = args.output_name.strip()
    if not output_name or os.path.basename(output_name) != output_name:
        print("错误：output-name 必须是文件名", file=sys.stderr)
        return 1
    stem, extension = os.path.splitext(output_name)
    if not stem or not extension:
        print("错误：output-name 必须包含文件名和扩展名", file=sys.stderr)
        return 1

    os.makedirs(args.output_dir, exist_ok=True)
    final_path = os.path.join(args.output_dir, output_name)
    writing_path = os.path.join(args.output_dir, f"{stem}.writing{extension}")

    with open(writing_path, "w", encoding="utf-8") as f:
        json.dump(record, f, ensure_ascii=False, indent=2, allow_nan=False)
        f.flush()
        os.fsync(f.fileno())

    os.replace(writing_path, final_path)
    print(f"审计文件已写入：{final_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
