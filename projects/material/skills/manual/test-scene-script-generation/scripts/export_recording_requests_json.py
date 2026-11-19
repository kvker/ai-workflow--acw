from __future__ import annotations

import argparse
import base64
import json
import re
import zipfile
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse


META_RE = re.compile(r"^(\d+)-meta\.json$")
SENSITIVE_HEADER_RE = re.compile(r"(authorization|token|cookie|session|secret)", re.I)
PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
ID_CARD_RE = re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)")
STATIC_EXTENSIONS = {
    ".css",
    ".gif",
    ".ico",
    ".jpeg",
    ".jpg",
    ".js",
    ".map",
    ".png",
    ".svg",
    ".ttf",
    ".webp",
    ".woff",
    ".woff2",
}


def decode_bytes(data: bytes | None, encoding: str | None = None) -> str | None:
    if not data:
        return None

    encodings = [encoding] if encoding else []
    encodings.extend(["utf-8-sig", "utf-8", "gb18030"])

    for candidate in encodings:
        if not candidate:
            continue
        try:
            text = data.decode(candidate)
            break
        except (LookupError, UnicodeDecodeError):
            text = ""
    else:
        text = data.decode("utf-8", errors="replace")

    return text if text.strip() else None


def parse_body(text: str | None):
    if text is None:
        return None

    stripped = text.strip()
    if not stripped:
        return None

    try:
        return sanitize_value(json.loads(stripped))
    except json.JSONDecodeError:
        return sanitize_value(stripped)


def sanitize_text(text: str | None) -> str | None:
    if text is None:
        return None

    stripped = text.strip()
    if not stripped:
        return None

    try:
        parsed = json.loads(stripped)
    except json.JSONDecodeError:
        if "=" in stripped:
            return urlencode(parse_query(stripped), doseq=True)
        sanitized = sanitize_value(stripped)
        return sanitized if isinstance(sanitized, str) else stripped

    return json.dumps(sanitize_value(parsed), ensure_ascii=False)


def sanitize_value(value):
    if isinstance(value, dict):
        return {
            key: sanitize_value("<redacted>" if SENSITIVE_HEADER_RE.search(str(key)) else item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [sanitize_value(item) for item in value]
    if isinstance(value, str):
        value = PHONE_RE.sub("<redacted_phone>", value)
        value = ID_CARD_RE.sub("<redacted_id_card>", value)
        return value
    return value


def normalize_headers(headers) -> dict:
    if not headers:
        return {}

    if isinstance(headers, dict):
        items = headers.items()
    else:
        items = []
        for header in headers:
            if isinstance(header, dict):
                items.append((header.get("name"), header.get("value")))

    normalized = {}
    for name, value in items:
        if not name:
            continue
        normalized[str(name)] = "<redacted>" if SENSITIVE_HEADER_RE.search(str(name)) else sanitize_value(value)
    return normalized


def header_value(headers: dict, target: str) -> str | None:
    for name, value in headers.items():
        if name.lower() == target.lower():
            return str(value)
    return None


def request_type(method: str, content_type: str | None, query: dict, raw_body: str | None) -> str:
    if method in {"GET", "DELETE"}:
        return "params" if query else "none"
    if not raw_body:
        return "params" if query else "none"

    content_type_lower = (content_type or "").lower()
    if "json" in content_type_lower:
        return "json"
    if "x-www-form-urlencoded" in content_type_lower or "multipart/form-data" in content_type_lower:
        return "data"
    return "json" if isinstance(parse_body(raw_body), (dict, list)) else "data"


def parse_query(query_string: str | None) -> dict:
    if not query_string:
        return {}

    parsed = parse_qs(query_string, keep_blank_values=True)
    return {
        key: "<redacted>"
        if SENSITIVE_HEADER_RE.search(str(key))
        else sanitize_value(values[0] if len(values) == 1 else values)
        for key, values in parsed.items()
    }


def build_url(scheme: str, host: str, path: str, query: dict | str | None = None) -> str:
    if isinstance(query, dict):
        query_string = urlencode(query, doseq=True)
    else:
        query_string = query or ""
    return f"{scheme}://{host}{path}?{query_string}" if query_string else f"{scheme}://{host}{path}"


def host_matches(host: str, exact_host: str | None, host_contains: str | None) -> bool:
    if exact_host:
        return host == exact_host
    if host_contains:
        return host_contains in host
    return True


def is_static_path(path: str) -> bool:
    lower_path = path.lower()
    return any(lower_path.endswith(ext) for ext in STATIC_EXTENSIONS)


def should_keep(
    method: str | None,
    host: str,
    path: str,
    exact_host: str | None,
    host_contains: str | None,
) -> bool:
    if not method or method.upper() == "OPTIONS":
        return False
    if not host_matches(host, exact_host, host_contains):
        return False
    if is_static_path(path):
        return False
    return True


def path_segments(path: str) -> list[str]:
    return [segment for segment in path.split("/") if segment]


def camel_to_snake(text: str) -> str:
    text = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", text)
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", text)
    return text.lower()


def suggested_name(path: str, method: str) -> str:
    segments = path_segments(path)
    useful_segments = segments[-3:] if len(segments) > 3 else segments
    name = "_".join(camel_to_snake(segment) for segment in useful_segments)
    name = re.sub(r"[^a-z0-9_]+", "_", name.lower()).strip("_")
    return f"{name}_{method.lower()}" if name else method.lower()


def make_record(
    *,
    method: str,
    url: str,
    host: str,
    path: str,
    query: dict,
    request_headers: dict,
    raw_request_body: str | None,
    response_status,
    response_headers: dict,
    response_body,
    response_content_type: str | None,
    started_date_time: str | None = None,
) -> dict:
    request_content_type = header_value(request_headers, "content-type")
    return {
        "method": method,
        "url": url,
        "host": host,
        "path": path,
        "pathSegments": path_segments(path),
        "suggestedName": suggested_name(path, method),
        "query": query,
        "requestType": request_type(method, request_content_type, query, raw_request_body),
        "requestContentType": request_content_type,
        "requestHeaders": request_headers,
        "rawRequestBody": sanitize_text(raw_request_body),
        "requestBody": parse_body(raw_request_body),
        "responseStatus": response_status,
        "responseHeaders": response_headers,
        "responseBody": response_body,
        "contentType": response_content_type,
        "startedDateTime": started_date_time,
    }


def first_body(archive: zipfile.ZipFile, entries: set[str], item_id: str, body_type: str) -> str | None:
    candidates = sorted(name for name in entries if name.startswith(f"{item_id}-{body_type}."))
    if not candidates:
        return None
    return decode_bytes(archive.read(candidates[0]))


def meta_sort_key(name: str) -> int:
    match = META_RE.match(name)
    return int(match.group(1)) if match else 10**9


def parse_chls(source: Path, exact_host: str | None, host_contains: str | None) -> list[dict]:
    records = []

    try:
        archive = zipfile.ZipFile(source)
    except zipfile.BadZipFile as exc:
        raise SystemExit(
            f"Cannot parse {source.name} as a Charles zip session. Export it from Charles as .har and retry."
        ) from exc

    with archive:
        entries = {info.filename for info in archive.infolist() if not info.is_dir()}
        meta_files = sorted((name for name in entries if META_RE.match(name)), key=meta_sort_key)
        if not meta_files:
            raise SystemExit(
                f"No Charles meta records found in {source.name}. Export it from Charles as .har and retry."
            )

        for name in meta_files:
            match = META_RE.match(name)
            if not match:
                continue

            meta = json.loads(archive.read(name).decode("utf-8-sig"))
            method = (meta.get("method") or "").upper()
            scheme = meta.get("scheme") or "https"
            host = meta.get("host") or ""
            path = meta.get("path") or ""
            query = parse_query(meta.get("query"))

            if not should_keep(method, host, path, exact_host, host_contains):
                continue

            item_id = match.group(1)
            request_headers = normalize_headers(meta.get("requestHeaders") or meta.get("reqHeaders"))
            response_headers = normalize_headers(meta.get("responseHeaders") or meta.get("resHeaders"))
            raw_request_body = first_body(archive, entries, item_id, "req")
            records.append(
                make_record(
                    method=method,
                    url=build_url(scheme, host, path, query),
                    host=host,
                    path=path,
                    query=query,
                    request_headers=request_headers,
                    raw_request_body=raw_request_body,
                    response_status=meta.get("status") or meta.get("responseStatus"),
                    response_headers=response_headers,
                    response_body=parse_body(first_body(archive, entries, item_id, "res")),
                    response_content_type=meta.get("contentType") or header_value(response_headers, "content-type"),
                    started_date_time=meta.get("startedDateTime") or meta.get("startTime") or meta.get("timestamp"),
                )
            )

    return records


def decode_har_text(post_data: dict) -> str | None:
    text = post_data.get("text")
    if text is None:
        params = post_data.get("params")
        if not params:
            return None
        return json.dumps({param.get("name"): param.get("value") for param in params if param.get("name")})
    if post_data.get("encoding") == "base64":
        return decode_bytes(base64.b64decode(text), post_data.get("charset"))
    return text


def parse_har_body(content: dict):
    text = content.get("text")
    if text is None:
        return None
    if content.get("encoding") == "base64":
        return parse_body(decode_bytes(base64.b64decode(text), content.get("charset")))
    return parse_body(text)


def parse_har(source: Path, exact_host: str | None, host_contains: str | None) -> list[dict]:
    har = json.loads(source.read_text(encoding="utf-8-sig"))
    entries = har.get("log", {}).get("entries", [])
    records = []

    for entry in entries:
        request = entry.get("request", {})
        response = entry.get("response", {})
        parsed_url = urlparse(request.get("url") or "")
        method = (request.get("method") or "").upper()
        scheme = parsed_url.scheme or "https"
        host = parsed_url.hostname or ""
        path = parsed_url.path or ""
        query = parse_query(parsed_url.query)

        if not should_keep(method, host, path, exact_host, host_contains):
            continue

        request_headers = normalize_headers(request.get("headers"))
        response_headers = normalize_headers(response.get("headers"))
        raw_request_body = decode_har_text(request.get("postData", {}))
        records.append(
            make_record(
                method=method,
                url=build_url(scheme, host, path, query),
                host=host,
                path=path,
                query=query,
                request_headers=request_headers,
                raw_request_body=raw_request_body,
                response_status=response.get("status"),
                response_headers=response_headers,
                response_body=parse_har_body(response.get("content", {})),
                response_content_type=response.get("content", {}).get("mimeType"),
                started_date_time=entry.get("startedDateTime"),
            )
        )

    return records


def output_name(source: Path, exact_host: str | None, host_contains: str | None) -> Path:
    if exact_host:
        filter_name = exact_host
    elif host_contains:
        filter_name = f"contains_{host_contains}"
    else:
        filter_name = "all"
    safe_filter = re.sub(r"[^A-Za-z0-9_.-]+", "_", filter_name)
    return source.with_suffix("").with_name(f"{source.stem}_{safe_filter}_requests.json")


def with_index(records: list[dict]) -> list[dict]:
    return [{"index": index, **record} for index, record in enumerate(records, start=1)]


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export filtered API requests from a HAR or Charles recording as JSON."
    )
    parser.add_argument("file", help="Path to the .har or .chls recording file.")
    parser.add_argument("--host", default=None, help="Only export records for this exact host.")
    parser.add_argument(
        "--host-contains",
        default="example.com",
        help="Only export records whose host contains this text. Ignored when --host is set.",
    )
    parser.add_argument("-o", "--output", default=None, help="Output JSON file.")
    args = parser.parse_args()

    source = Path(args.file).expanduser().resolve()
    if not source.exists():
        raise SystemExit(f"File not found: {source}")

    suffix = source.suffix.lower()
    if suffix == ".har":
        records = parse_har(source, args.host, args.host_contains)
    elif suffix == ".chls":
        records = parse_chls(source, args.host, args.host_contains)
    else:
        raise SystemExit("Unsupported recording file. Use .har or .chls.")

    output = Path(args.output).expanduser().resolve() if args.output else output_name(source, args.host, args.host_contains)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(with_index(records), ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Exported records: {len(records)}")
    print(f"Output file: {output.resolve()}")


if __name__ == "__main__":
    main()
