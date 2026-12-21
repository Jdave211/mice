"""Command-line interface for expenseguard."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from .models import ExpenseError, ParseError
from .parser import parse_expenses
from .policy import Policy
from .report import json_report, text_report
from .service import ExpenseService


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="expenseguard",
        description="Check an employee expense CSV against reimbursement policy.",
    )
    parser.add_argument("csv_file", metavar="CSV", help="expense CSV file")
    parser.add_argument(
        "--format",
        choices=("text", "json"),
        default="text",
        help="report output format (default: text)",
    )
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
        text = Path(args.csv_file).read_text(encoding="utf-8")
    except OSError as exc:
        print(f"expenseguard: cannot read {args.csv_file}: {exc.strerror or exc}", file=err)
        return 2
    try:
        parsed = parse_expenses(text)
    except ParseError as exc:
        print(f"expenseguard: {args.csv_file}: {exc}", file=err)
        return 2
    if parsed.errors:
        for error in parsed.errors:
            print(f"expenseguard: {args.csv_file}:{error.line}: {error.message}", file=err)
        return 2
    service = ExpenseService(Policy())
    findings = []
    try:
        for expense in parsed.expenses:
            findings.extend(service.submit(expense))
    except ExpenseError as exc:
        print(f"expenseguard: {exc}", file=err)
        return 2
    if args.format == "json":
        out.write(json_report(service.expenses, findings))
    else:
        out.write(text_report(service.expenses, findings))
    return 0
