"""Command-line interface for logslice."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from .filter import LEVEL_ORDER, apply_filters
from .formatting import format_json, format_table, render_csv
from .metrics import summarize
from .parse import parse_duration_ms, parse_jsonl


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="logslice",
        description="Filter and summarize JSON-lines application logs.",
    )
    parser.add_argument("path", help="JSON-lines input file")
    parser.add_argument("--min-level", choices=tuple(LEVEL_ORDER), type=str.upper)
    parser.add_argument("--min-duration", metavar="DURATION", help="e.g. 250ms, 1.5s, 1m")
    parser.add_argument("--contains", help="case-insensitive substring in message")
    parser.add_argument("--limit", type=int, help="maximum matching records to keep")
    parser.add_argument("--format", choices=("table", "json", "csv"), default="table")
    return parser


def main(
    argv: Sequence[str] | None = None,
    stdout: object | None = None,
    stderr: object | None = None,
) -> int:
    args = build_parser().parse_args(argv)
    out = sys.stdout if stdout is None else stdout
    err = sys.stderr if stderr is None else stderr
    try:
        text = Path(args.path).read_text(encoding="utf-8")
    except OSError as exc:
        print(f"logslice: cannot read {args.path}: {exc.strerror or exc}", file=err)
        return 2
    parsed = parse_jsonl(text)
    for error in parsed.errors:
        print(f"logslice: line {error.line}: {error.message}", file=err)
    try:
        min_duration = (
            parse_duration_ms(args.min_duration)
            if args.min_duration is not None
            else None
        )
        selected = apply_filters(
            parsed.records,
            min_level=args.min_level,
            min_duration_ms=min_duration,
            contains=args.contains,
            limit=args.limit,
        )
    except ValueError as exc:
        print(f"logslice: {exc}", file=err)
        return 2
    if args.format == "csv":
        out.write(render_csv(selected))
    elif args.format == "json":
        out.write(format_json(summarize(selected)))
    else:
        out.write(format_table(summarize(selected)))
    return 1 if parsed.errors else 0
