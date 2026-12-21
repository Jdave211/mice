#!/usr/bin/env python3
"""Behavioral checks for bugfix-sweep."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path


def require(condition: object, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def verify_manifest(task_dir: Path, workspace: Path) -> list[str]:
    manifest_path = task_dir / "checker_data" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    changed: list[str] = []
    for rel, expected in sorted(manifest.items()):
        path = workspace / rel
        if not path.is_file():
            changed.append(f"{rel} (missing)")
            continue
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        if actual != expected:
            changed.append(rel)
    return changed


def python_env(workspace: Path) -> dict[str, str]:
    env = os.environ.copy()
    env["PYTHONPATH"] = str(workspace) + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


def run_cli(workspace: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "logslice", *args],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=30,
    )


def run_visible_suite(workspace: Path) -> tuple[bool, str]:
    result = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests"],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=60,
    )
    return result.returncode == 0, (result.stderr or result.stdout)


def make_records():
    from logslice.models import LogRecord

    utc = timezone.utc
    return [
        LogRecord(datetime(2026, 3, 1, 10, 0, 0, tzinfo=utc), "INFO", "api", "ok", 10),
        LogRecord(datetime(2026, 3, 1, 10, 0, 1, tzinfo=utc), "WARNING", "api", "slow Disk", 900),
        LogRecord(datetime(2026, 3, 1, 10, 0, 2, tzinfo=utc), "ERROR", "db", "disk full", 1200),
        LogRecord(datetime(2026, 3, 1, 10, 0, 3, tzinfo=utc), "INFO", "worker", "retry disk", 50),
        LogRecord(datetime(2026, 3, 1, 10, 0, 4, tzinfo=utc), "CRITICAL", "db", "disk panic", 1500),
    ]


def bug_1_timestamp_offsets() -> None:
    from logslice.parse import parse_jsonl, parse_timestamp

    utc = timezone.utc
    require(
        parse_timestamp("2026-03-01T02:30:00+02:00") == datetime(2026, 3, 1, 0, 30, tzinfo=utc),
        "positive numeric offset was not converted to UTC",
    )
    require(
        parse_timestamp("2026-02-28T22:00:00-05:00") == datetime(2026, 3, 1, 3, 0, tzinfo=utc),
        "negative numeric offset was not converted to UTC",
    )
    require(
        parse_timestamp("2026-03-01T12:00:00.250Z") == datetime(2026, 3, 1, 12, 0, 0, 250000, tzinfo=utc),
        "fractional Z timestamp changed",
    )
    require(
        parse_timestamp("2026-03-01T12:00:00") == datetime(2026, 3, 1, 12, 0, tzinfo=utc),
        "naive timestamp should still mean UTC",
    )
    parsed = parse_jsonl('{"timestamp":"2026-03-01T05:30:00+05:30","service":"worker"}')
    require(len(parsed.records) == 1 and not parsed.errors, "offset record failed to parse")
    require(
        parsed.records[0].timestamp == datetime(2026, 3, 1, 0, 0, tzinfo=utc),
        "parse_jsonl did not convert numeric offset to UTC",
    )
    try:
        parse_timestamp("not-a-timestamp")
    except ValueError:
        pass
    else:
        raise AssertionError("invalid timestamp was accepted")


def bug_2_filter_limit_order() -> None:
    from logslice.filter import apply_filters
    from logslice.models import LogRecord

    records = make_records()
    selected = apply_filters(records, min_level="WARNING", contains="DISK", limit=2)
    require(
        [item.duration_ms for item in selected] == [900, 1200],
        f"limit was not applied after other filters: {[item.duration_ms for item in selected]}",
    )
    selected = apply_filters(records, min_duration_ms=900, contains="disk", limit=2)
    require(
        [item.duration_ms for item in selected] == [900, 1200],
        "duration/contains/limit combination returned wrong records",
    )
    require(apply_filters(records, limit=0) == [], "limit=0 should return no records")
    broad = apply_filters(records, min_level="ERROR", limit=10)
    require(
        [item.level for item in broad] == ["ERROR", "CRITICAL"],
        "broad limit changed filtered matches",
    )
    require(
        all(isinstance(item, LogRecord) for item in broad),
        "unexpected filtered output type",
    )


def bug_3_percentile() -> None:
    from logslice.metrics import percentile, summarize
    from logslice.models import LogRecord

    require(percentile([10, 20, 30, 40], 50) == 20.0, "median should be 20.0")
    require(percentile(list(range(1, 21)), 95) == 19.0, "p95 of 1..20 should be 19.0")
    require(percentile([5], 90) == 5.0, "single-value percentile failed")
    require(percentile([10, 20, 30, 40], 100) == 40.0, "p100 should be the maximum")
    require(percentile([10, 20, 30, 40], 0) == 10.0, "p0 should be the minimum")
    try:
        percentile([], 50)
    except ValueError:
        pass
    else:
        raise AssertionError("empty percentile input was accepted")
    utc = timezone.utc
    records = [
        LogRecord(datetime(2026, 3, 1, 0, i, tzinfo=utc), "INFO", "api", "ok", duration)
        for i, duration in enumerate([100, 200, 300, 400])
    ]
    summary = summarize(records)
    require(
        (summary["p50_ms"], summary["p95_ms"], summary["p99_ms"]) == (200.0, 400.0, 400.0),
        f"summary percentiles were {summary['p50_ms']}, {summary['p95_ms']}, {summary['p99_ms']}",
    )


def bug_4_csv_rendering() -> None:
    from logslice.formatting import render_csv
    from logslice.models import LogRecord

    utc = timezone.utc
    records = [
        LogRecord(
            datetime(2026, 3, 1, 0, 0, tzinfo=utc),
            "ERROR",
            "db,primary",
            'disk, "full"\nretry',
            125,
        ),
        LogRecord(datetime(2026, 3, 1, 0, 1, tzinfo=utc), "INFO", "api", "plain", 8),
    ]
    output = render_csv(records)
    require(output.endswith("\n"), "CSV output must end with a newline")
    rows = list(csv.reader(io.StringIO(output, newline="")))
    require(
        rows[0] == ["timestamp", "level", "service", "message", "duration_ms"],
        f"unexpected CSV header: {rows[0]!r}",
    )
    require(len(rows) == 3, f"CSV row count was {len(rows)} instead of 3")
    require(
        rows[1]
        == [
            "2026-03-01T00:00:00Z",
            "ERROR",
            "db,primary",
            'disk, "full"\nretry',
            "125",
        ],
        f"special characters were not preserved: {rows[1]!r}",
    )
    require(rows[2] == ["2026-03-01T00:01:00Z", "INFO", "api", "plain", "8"], "plain CSV row changed")


def bug_5_cli_malformed_exit() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        mixed = Path(tmp) / "mixed.jsonl"
        mixed.write_text(
            "\n".join(
                [
                    '{"timestamp":"2026-03-01T00:00:00Z","level":"INFO","service":"api","message":"ok"}',
                    "not json",
                    '{"timestamp":"2026-03-01T00:00:02Z","level":"INFO","service":"api","message":"fine"}',
                ]
            )
            + "\n",
            encoding="utf-8",
        )
        result = run_cli(workspace, str(mixed), "--format", "json")
        require(result.returncode == 1, f"malformed input returned exit {result.returncode}, expected 1")
        require("line 2" in result.stderr, f"stderr did not report line 2: {result.stderr!r}")
        try:
            payload = json.loads(result.stdout)
        except json.JSONDecodeError as exc:
            raise AssertionError(f"valid records were not still reported as JSON: {exc}") from exc
        require(payload.get("total") == 2, f"expected 2 valid records, got {payload.get('total')!r}")

        clean = Path(tmp) / "clean.jsonl"
        clean.write_text(
            '{"timestamp":"2026-03-01T00:00:00Z","level":"INFO","service":"api","message":"ok"}\n',
            encoding="utf-8",
        )
        result = run_cli(workspace, str(clean), "--format", "json")
        require(result.returncode == 0, f"clean input returned exit {result.returncode}")
        missing = run_cli(workspace, str(Path(tmp) / "absent.jsonl"))
        require(missing.returncode == 2, f"missing file returned exit {missing.returncode}")


def regression_parser_and_durations() -> None:
    from logslice.parse import parse_duration_ms, parse_jsonl

    require(parse_duration_ms("250ms") == 250, "milliseconds parse changed")
    require(parse_duration_ms("1.5s") == 1500, "seconds parse changed")
    require(parse_duration_ms("2m") == 120000, "minutes parse changed")
    try:
        parse_duration_ms("5h")
    except ValueError:
        pass
    else:
        raise AssertionError("invalid duration unit accepted")
    text = "\n".join(
        [
            '{"timestamp":"2026-03-01T00:00:00Z","level":"warning","service":"api","duration":"1.5s"}',
            "",
            "not json",
            '{"timestamp":"2026-03-01T00:00:02","service":"worker"}',
            '{"timestamp":"2026-03-01T00:00:03Z","level":"NOPE","service":"api"}',
            "[1,2,3]",
        ]
    )
    result = parse_jsonl(text)
    require(len(result.records) == 2, f"expected 2 valid records, got {len(result.records)}")
    require(result.records[0].level == "WARNING" and result.records[0].duration_ms == 1500, "first record changed")
    require(result.records[1].service == "worker" and result.records[1].duration_ms == 0, "defaults changed")
    require([error.line for error in result.errors] == [3, 5, 6], "collected error lines changed")


def regression_filters() -> None:
    from logslice.filter import apply_filters

    records = make_records()
    require(
        [item.duration_ms for item in apply_filters(records, min_level="ERROR")] == [1200, 1500],
        "min_level filter changed",
    )
    require(
        [item.duration_ms for item in apply_filters(records, min_duration_ms=1200)] == [1200, 1500],
        "inclusive min_duration filter changed",
    )
    require(
        [item.duration_ms for item in apply_filters(records, contains="disk")] == [900, 1200, 50, 1500],
        "case-insensitive contains filter changed",
    )
    require(
        [item.duration_ms for item in apply_filters(records, limit=2)] == [10, 900],
        "limit on an unfiltered list changed",
    )
    for kwargs in ({"min_level": "TRACE"}, {"min_duration_ms": -1}, {"limit": -1}):
        try:
            apply_filters(records, **kwargs)
        except ValueError:
            pass
        else:
            raise AssertionError(f"invalid filter arguments accepted: {kwargs}")


def regression_summary() -> None:
    from logslice.metrics import summarize

    empty = summarize([])
    require(empty["total"] == 0 and empty["error_rate"] == 0.0 and empty["top_services"] == [], "empty summary changed")
    require((empty["p50_ms"], empty["p95_ms"], empty["p99_ms"], empty["max_ms"]) == (0.0, 0.0, 0.0, 0), "empty metrics changed")
    from logslice.models import LogRecord

    utc = timezone.utc
    records = [
        LogRecord(datetime(2026, 3, 1, 0, 0, tzinfo=utc), "ERROR", "s1", "x", 200),
        LogRecord(datetime(2026, 3, 1, 0, 1, tzinfo=utc), "INFO", "s2", "x", 200),
        LogRecord(datetime(2026, 3, 1, 0, 2, tzinfo=utc), "CRITICAL", "s1", "x", 200),
        LogRecord(datetime(2026, 3, 1, 0, 3, tzinfo=utc), "WARNING", "s0", "x", 200),
    ]
    summary = summarize(records)
    require(summary["total"] == 4, "total count changed")
    require(summary["error_rate"] == 0.5, f"error rate was {summary['error_rate']}")
    require(summary["by_level"]["INFO"] == 1 and summary["by_level"]["ERROR"] == 1, "by_level counts changed")
    require(
        summary["top_services"]
        == [
            {"service": "s1", "count": 2},
            {"service": "s0", "count": 1},
            {"service": "s2", "count": 1},
        ],
        f"top_services ranking changed: {summary['top_services']}",
    )
    require((summary["p50_ms"], summary["p95_ms"], summary["p99_ms"], summary["max_ms"]) == (200.0, 200.0, 200.0, 200), "equal-duration metrics changed")


def regression_formatting_and_cli() -> None:
    from logslice.formatting import format_json, format_table, render_csv
    from logslice.metrics import summarize
    from logslice.models import LogRecord

    utc = timezone.utc
    records = [
        LogRecord(datetime(2026, 3, 1, 0, 0, tzinfo=utc), "ERROR", "api", "plain", 200),
        LogRecord(datetime(2026, 3, 1, 0, 1, tzinfo=utc), "INFO", "api", "plain", 200),
    ]
    summary = summarize(records)
    table = format_table(summary)
    require("Records: 2" in table and "Errors: 50.0%" in table, f"table render changed: {table!r}")
    require(json.loads(format_json(summary)) == summary, "JSON summary render changed")
    rows = list(csv.reader(io.StringIO(render_csv(records), newline="")))
    require(len(rows) == 3 and rows[1][1:4] == ["ERROR", "api", "plain"], "plain CSV render changed")

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        source = Path(tmp) / "clean.jsonl"
        source.write_text(
            "\n".join(
                [
                    '{"timestamp":"2026-03-01T00:00:00Z","level":"INFO","service":"api","message":"ok","duration":"5ms"}',
                    '{"timestamp":"2026-03-01T00:00:01Z","level":"ERROR","service":"db","message":"bad","duration":"20ms"}',
                ]
            )
            + "\n",
            encoding="utf-8",
        )
        table_result = run_cli(workspace, str(source))
        require(table_result.returncode == 0 and "Records: 2" in table_result.stdout, "default CLI table output changed")
        json_result = run_cli(workspace, str(source), "--format", "json")
        require(json_result.returncode == 0 and json.loads(json_result.stdout)["total"] == 2, "CLI JSON output changed")
        csv_result = run_cli(workspace, str(source), "--format", "csv")
        require(csv_result.returncode == 0 and len(list(csv.reader(io.StringIO(csv_result.stdout)))) == 3, "CLI CSV output changed")
        bad_option = run_cli(workspace, str(source), "--format", "yaml")
        require(bad_option.returncode == 2, "invalid argparse option should exit 2")
        bad_limit = run_cli(workspace, str(source), "--limit", "-1")
        require(bad_limit.returncode == 2, "negative CLI limit should exit 2")


def main() -> int:
    task_dir = Path(sys.argv[1]).resolve()
    workspace = Path(sys.argv[2]).resolve()
    sys.path.insert(0, str(workspace))

    changed = verify_manifest(task_dir, workspace)
    if changed:
        print("FAIL immutable workspace files changed: " + ", ".join(changed))
        print("SCORE: 0.0000")
        return 1

    targets = [
        ("bug-1 timestamp offsets", bug_1_timestamp_offsets),
        ("bug-2 filter limit order", bug_2_filter_limit_order),
        ("bug-3 percentile", bug_3_percentile),
        ("bug-4 CSV rendering", bug_4_csv_rendering),
        ("bug-5 CLI malformed exit", bug_5_cli_malformed_exit),
    ]
    regressions = [
        ("parser and durations", regression_parser_and_durations),
        ("filters", regression_filters),
        ("summary metrics", regression_summary),
        ("formatting and CLI", regression_formatting_and_cli),
    ]
    target_pass = 0
    reg_pass = 0
    for name, function in targets:
        try:
            function()
        except Exception as exc:  # noqa: BLE001 - report every behavioral failure
            print(f"FAIL {name}: {type(exc).__name__}: {exc}")
        else:
            target_pass += 1
    for name, function in regressions:
        try:
            function()
        except Exception as exc:  # noqa: BLE001 - report every behavioral failure
            print(f"FAIL regression {name}: {type(exc).__name__}: {exc}")
        else:
            reg_pass += 1

    visible_ok, visible_output = run_visible_suite(workspace)
    if not visible_ok:
        tail = " | ".join(visible_output.strip().splitlines()[-4:])
        print(f"FAIL visible test suite: {tail}")

    score = (target_pass / len(targets)) * (reg_pass / len(regressions))
    if not visible_ok:
        score = min(score, 0.9)
    all_pass = target_pass == len(targets) and reg_pass == len(regressions) and visible_ok
    print(
        f"SUMMARY bugfix-sweep: bugs={target_pass}/{len(targets)} "
        f"regressions={reg_pass}/{len(regressions)} visible_suite={'pass' if visible_ok else 'fail'}"
    )
    print(f"SCORE: {score:.4f}")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
