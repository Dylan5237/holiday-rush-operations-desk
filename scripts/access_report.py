"""Lightweight, privacy-light access and AI usage report for Holiday Rush.

Reads an nginx combined access log and the agent metrics SQLite table. It stores
no raw IP addresses or question text in its output. Unique visitors are salted
hashes so the same visitor can be counted without being identified.
"""

import argparse
import hashlib
import json
import re
import sqlite3
from collections import defaultdict, Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit


LOG_RE = re.compile(
    r'^(?P<ip>[0-9A-Za-z:._-]+) - - \[(?P<time>[^\]]+)\] '
    r'"(?P<method>[A-Z]+) (?P<path>[^"]*?) [^"]+" (?P<status>\d+) (?P<bytes>\d+|-)"? '
    r'"(?P<referer>[^"]*)" "(?P<ua>[^"]*)"'
)
BOT_RE = re.compile(
    r"bot|crawl|spider|slurp|facebookexternalhit|preview|uptime|pingdom|monitor|"
    r"python-requests|python-urllib|curl|wget|headless|playwright|semrush|ahrefs|"
    r"bingpreview|yandex|baidu",
    re.I,
)
ASSET_RE = re.compile(r"\.(?:css|js|png|jpg|jpeg|gif|svg|ico|woff2?|ttf|map|json)(?:\?|$)", re.I)


def parse_time(raw):
    return datetime.strptime(raw, "%d/%b/%Y:%H:%M:%S %z")


def classify(path, ua, ip):
    if path in {"/api/holiday-rush/health", "/holiday-rush/api/holiday-rush/health"}:
        return "health"
    if ip in {"127.0.0.1", "::1"} or BOT_RE.search(ua or ""):
        return "internal" if ip in {"127.0.0.1", "::1"} or "playwright" in (ua or "").lower() else "bot"
    if path.startswith("/holiday-rush/api/holiday-rush/agent/"):
        return "agent"
    if path.startswith("/holiday-rush/api/holiday-rush/"):
        return "api"
    if path in {"/holiday-rush", "/holiday-rush/", "/holiday-rush/index.html"}:
        return "page"
    if path.startswith("/holiday-rush/") and not ASSET_RE.search(path):
        return "page"
    return "asset"


def summarize_log(path, since, salt):
    rows = []
    with Path(path).open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            match = LOG_RE.match(line)
            if not match:
                continue
            try:
                when = parse_time(match.group("time"))
            except ValueError:
                continue
            if when < since:
                continue
            ua = match.group("ua")
            path = urlsplit(match.group("path")).path
            if not path.startswith("/holiday-rush"):
                continue
            kind = classify(path, ua, match.group("ip"))
            visitor = hashlib.sha256(f"{salt}|{match.group('ip')}|{ua}".encode()).hexdigest()[:16]
            rows.append({
                "when": when, "path": path, "status": int(match.group("status")),
                "kind": kind, "visitor": visitor,
            })
    return rows


def sessions_for(rows):
    groups = defaultdict(list)
    for row in rows:
        if row["kind"] in {"page", "agent", "api"}:
            groups[row["visitor"]].append(row["when"])
    sessions = 0
    for times in groups.values():
        times.sort()
        last = None
        for when in times:
            if last is None or (when - last) > timedelta(minutes=30):
                sessions += 1
            last = when
    return sessions


def read_metrics(path, since):
    result = {
        "requests": 0, "ok": 0, "errors": 0, "by_mode": {}, "tokens": 0,
        "avgLatencyMs": None, "avgModelMs": None, "groundingPartial": 0,
        "failedClaims": 0, "unknownGrounding": 0, "toolCalls": 0,
        "weatherModes": {}, "contextTurns": 0, "errorCodes": {},
        "validationErrors": 0, "serviceErrors": 0,
    }
    if not path or not Path(path).exists():
        return result
    try:
        with sqlite3.connect(path, timeout=10) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute(
                "SELECT * FROM agent_metric WHERE ts >= ?", (since.isoformat(),)
            ).fetchall()
    except Exception:
        return result
    latencies, model_times = [], []
    for row in rows:
        result["requests"] += 1
        result["ok"] += 1 if row["status"] == "ok" else 0
        result["errors"] += 1 if row["status"] == "error" else 0
        result["by_mode"][row["mode"] or "unknown"] = result["by_mode"].get(row["mode"] or "unknown", 0) + 1
        result["weatherModes"][row["weather_mode"] or "unknown"] = result["weatherModes"].get(row["weather_mode"] or "unknown", 0) + 1
        result["tokens"] += int(row["tokens"] or 0)
        result["toolCalls"] += int(row["tool_calls"] or 0)
        result["contextTurns"] += int(row["context_used"] or 0)
        if row["grounding"] == "partial":
            result["groundingPartial"] += 1
        elif not row["grounding"]:
            result["unknownGrounding"] += 1
        result["failedClaims"] += int(row["failed_claims"] or 0)
        if row["latency_ms"] is not None:
            latencies.append(int(row["latency_ms"]))
        if row["model_ms"] is not None:
            model_times.append(int(row["model_ms"]))
        if row["error_code"]:
            result["errorCodes"][row["error_code"]] = result["errorCodes"].get(row["error_code"], 0) + 1
            if str(row["error_code"]).startswith("INVALID_"):
                result["validationErrors"] += 1
            else:
                result["serviceErrors"] += 1
    if latencies:
        ordered = sorted(latencies)
        result["avgLatencyMs"] = round(sum(ordered) / len(ordered))
        result["p95LatencyMs"] = ordered[max(0, int(len(ordered) * 0.95) - 1)]
    if model_times:
        result["avgModelMs"] = round(sum(model_times) / len(model_times))
    return result


def build_report(log_path, metrics_path, hours, salt):
    now = datetime.now(timezone.utc)
    since = now - timedelta(hours=hours)
    rows = summarize_log(log_path, since, salt) if log_path else []
    counts = Counter(row["kind"] for row in rows)
    page_rows = [row for row in rows if row["kind"] == "page"]
    visitor_hashes = {
        row["visitor"] for row in rows
        if row["kind"] in {"page", "agent", "api"} and row["kind"] not in {"internal", "bot"}
    }
    statuses = Counter(row["status"] for row in rows)
    metrics = read_metrics(metrics_path, since)
    return {
        "generatedAt": now.isoformat(timespec="seconds"),
        "windowHours": hours,
        "classification": dict(counts),
        "pageViews": len(page_rows),
        "uniqueVisitors": len(visitor_hashes),
        "sessions": sessions_for(rows),
        "httpStatus": {
            "2xx": sum(value for key, value in statuses.items() if 200 <= key < 300),
            "3xx": sum(value for key, value in statuses.items() if 300 <= key < 400),
            "4xx": sum(value for key, value in statuses.items() if 400 <= key < 500),
            "5xx": sum(value for key, value in statuses.items() if key >= 500),
        },
        "ai": metrics,
        "note": "Unique visitors are daily salted hashes of IP and user agent; no raw addresses are stored in the report.",
    }


def markdown(report):
    ai = report["ai"]
    return "\n".join([
        f"# Holiday Rush access report ({report['windowHours']}h)",
        "",
        f"Generated: {report['generatedAt']}",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Page views | {report['pageViews']} |",
        f"| Unique visitors | {report['uniqueVisitors']} |",
        f"| Sessions (30 min) | {report['sessions']} |",
        f"| Bot requests excluded | {report['classification'].get('bot', 0)} |",
        f"| Internal/test requests excluded | {report['classification'].get('internal', 0)} |",
        f"| Health checks excluded | {report['classification'].get('health', 0)} |",
        f"| AI requests | {ai['requests']} ({ai['ok']} ok / {ai['errors']} error) |",
        f"| AI validation errors | {ai['validationErrors']} (intentional input checks) |",
        f"| AI service errors | {ai['serviceErrors']} |",
        f"| AI modes | {ai['by_mode']} |",
        f"| AI error codes | {ai['errorCodes']} |",
        f"| Tokens | {ai['tokens']} |",
        f"| Avg AI latency | {ai['avgLatencyMs']} ms (model {ai['avgModelMs']} ms) |",
        f"| Grounding partial | {ai['groundingPartial']} |",
        f"| Failed claims | {ai['failedClaims']} |",
        f"| HTTP 5xx | {report['httpStatus']['5xx']} |",
        "",
        report["note"],
    ])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nginx-log", type=Path)
    parser.add_argument("--metrics-db", type=Path)
    parser.add_argument("--hours", type=int, default=72)
    parser.add_argument("--salt", default="holiday-rush-access-report")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    report = build_report(args.nginx_log, args.metrics_db, args.hours, args.salt)
    print(json.dumps(report, indent=2) if args.json else markdown(report))


if __name__ == "__main__":
    main()
