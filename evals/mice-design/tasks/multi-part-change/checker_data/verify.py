#!/usr/bin/env python3
"""Behavioral checks for multi-part-change."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

SAMPLE_TEXT = (
    "Expenses: 6\n"
    "Total: $697.50\n"
    "Flagged: 2\n"
    "By category:\n"
    "  lodging: 1 ($320.00)\n"
    "  meals: 2 ($137.50)\n"
    "  other: 1 ($12.00)\n"
    "  supplies: 1 ($210.00)\n"
    "  transport: 1 ($18.00)\n"
    "Findings:\n"
    "  E-1003 [OVER_LIMIT] supplies limit is 20000 cents\n"
    "  E-1005 [OVER_LIMIT] meals limit is 7500 cents\n"
    "  E-1005 [MISSING_RECEIPT] receipt required for amounts of 2500 cents or more\n"
)

SAMPLE_FINDINGS = [
    {
        "expense_id": "E-1003",
        "code": "OVER_LIMIT",
        "message": "supplies limit is 20000 cents",
    },
    {
        "expense_id": "E-1005",
        "code": "OVER_LIMIT",
        "message": "meals limit is 7500 cents",
    },
    {
        "expense_id": "E-1005",
        "code": "MISSING_RECEIPT",
        "message": "receipt required for amounts of 2500 cents or more",
    },
]

SAMPLE_CATEGORIES = [
    {"category": "lodging", "count": 1, "total_cents": 32000},
    {"category": "meals", "count": 2, "total_cents": 13750},
    {"category": "other", "count": 1, "total_cents": 1200},
    {"category": "supplies", "count": 1, "total_cents": 21000},
    {"category": "transport", "count": 1, "total_cents": 1800},
]


def require(condition: object, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def verify_manifest(task_dir: Path, workspace: Path) -> list[str]:
    manifest = json.loads((task_dir / "checker_data" / "manifest.json").read_text(encoding="utf-8"))
    changed: list[str] = []
    for rel, expected in sorted(manifest.items()):
        path = workspace / rel
        if not path.is_file():
            changed.append(f"{rel} (missing)")
            continue
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            changed.append(rel)
    return changed


def python_env(workspace: Path) -> dict[str, str]:
    env = os.environ.copy()
    env["PYTHONPATH"] = str(workspace) + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


def run_cli(workspace: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "expenseguard", *args],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=30,
    )


def sample_path(workspace: Path) -> Path:
    return workspace / "data" / "sample.csv"


def make_expense(
    expense_id="E-1",
    employee="Ana",
    merchant="Blue Bottle",
    category="other",
    amount=1200,
    day=2,
    receipt=True,
):
    from expenseguard.models import Expense

    return Expense(
        expense_id=expense_id,
        employee=employee,
        merchant=merchant,
        category=category,
        amount_cents=amount,
        occurred_on=date(2026, 3, day),
        receipt=receipt,
    )


# ---- Part 1: UTF-8 BOM parsing -------------------------------------------------


def part1_simple_bom() -> None:
    from expenseguard.parser import parse_expenses

    text = (
        "\ufeffexpense_id,employee,merchant,category,amount,occurred_on,receipt\n"
        "E-1,Ana,Shop,meals,10.00,2026-03-02,yes\n"
    )
    result = parse_expenses(text)
    require(result.errors == (), f"BOM input produced errors: {result.errors!r}")
    require(len(result.expenses) == 1, f"expected 1 expense, got {len(result.expenses)}")
    expense = result.expenses[0]
    require(
        (expense.expense_id, expense.category, expense.amount_cents, expense.receipt)
        == ("E-1", "meals", 1000, True),
        f"BOM row parsed incorrectly: {expense!r}",
    )


def part1_bom_crlf_and_rows() -> None:
    from expenseguard.parser import parse_expenses

    text = (
        "\ufeffexpense_id,employee,merchant,category,amount,occurred_on,receipt\r\n"
        'E-2,Ben,Travel Co,transport,"$1,234.50",2026-03-03,no\r\n'
        "E-3,Cat,Shop,other,oops,2026-03-03,yes\r\n"
        "\r\n"
    )
    result = parse_expenses(text)
    require(len(result.expenses) == 1, f"expected one valid row, got {len(result.expenses)}")
    expense = result.expenses[0]
    require(
        (expense.expense_id, expense.employee, expense.amount_cents, expense.receipt)
        == ("E-2", "Ben", 123450, False),
        f"BOM/CRLF row parsed incorrectly: {expense!r}",
    )
    require([error.line for error in result.errors] == [3], f"row error line changed: {result.errors!r}")


# ---- Part 2: inclusive receipt threshold --------------------------------------


def part2_default_boundary() -> None:
    from expenseguard.policy import Policy

    policy = Policy()
    findings = policy.evaluate(make_expense(amount=2500, receipt=False))
    require([finding.code for finding in findings] == ["MISSING_RECEIPT"], f"2500-cent boundary findings: {[f.code for f in findings]}")
    require(policy.evaluate(make_expense(amount=2499, receipt=False)) == [], "2499 cents must not require a receipt")
    require(policy.evaluate(make_expense(amount=2500, receipt=True)) == [], "receipt at 2500 cents must pass")


def part2_custom_boundary() -> None:
    from expenseguard.policy import Policy

    policy = Policy({"meals": 5000}, receipt_threshold_cents=1000)
    require(
        [finding.code for finding in policy.evaluate(make_expense(category="meals", amount=1000, receipt=False))] == ["MISSING_RECEIPT"],
        "custom threshold was not inclusive",
    )
    require(policy.evaluate(make_expense(category="meals", amount=999, receipt=False)) == [], "below custom threshold should pass")
    require(policy.evaluate(make_expense(category="meals", amount=1000, receipt=True)) == [], "receipt at custom threshold should pass")


def part2_message_preserved() -> None:
    from expenseguard.policy import Policy

    findings = Policy().evaluate(make_expense(amount=2500, receipt=False))
    require(len(findings) == 1, f"expected one boundary finding, got {findings!r}")
    require(
        findings[0].message == "receipt required for amounts of 2500 cents or more",
        f"finding message changed: {findings[0].message!r}",
    )
    high = Policy().evaluate(make_expense(amount=3000, receipt=False))
    require([finding.code for finding in high] == ["MISSING_RECEIPT"], "existing above-threshold behavior changed")


# ---- Part 3: duplicate-claim rejection ----------------------------------------


def part3_normalized_duplicate() -> None:
    from expenseguard.models import ValidationError
    from expenseguard.policy import Policy
    from expenseguard.service import ExpenseService

    service = ExpenseService(Policy())
    service.submit(make_expense("E-1", "Ana", "Blue Bottle", "other", 1200, 2))
    try:
        service.submit(make_expense("E-2", " ana ", " blue bottle ", "other", 1200, 2))
    except ValidationError:
        pass
    else:
        raise AssertionError("case/whitespace-normalized duplicate claim was accepted")
    require([item.expense_id for item in service.expenses] == ["E-1"], "rejected duplicate was stored")


def part3_flagged_claim_counts() -> None:
    from expenseguard.models import ValidationError
    from expenseguard.policy import Policy
    from expenseguard.service import ExpenseService

    service = ExpenseService(Policy())
    first = make_expense("E-1", "Ana", "Cafe Corner", "meals", 9500, 3, receipt=False)
    findings = service.submit(first)
    require([finding.code for finding in findings] == ["OVER_LIMIT", "MISSING_RECEIPT"], "first claim was not stored with findings")
    try:
        service.submit(make_expense("E-2", "Ana", "Cafe Corner", "meals", 9500, 3, receipt=False))
    except ValidationError:
        pass
    else:
        raise AssertionError("duplicate of a flagged stored claim was accepted")
    require(len(service.expenses) == 1, "duplicate of flagged claim was stored")


def part3_exact_duplicate() -> None:
    from expenseguard.models import ValidationError
    from expenseguard.policy import Policy
    from expenseguard.service import ExpenseService

    service = ExpenseService(Policy())
    service.submit(make_expense("E-1", "Ana", "Blue Bottle", "other", 1200, 2))
    try:
        service.submit(make_expense("E-9", "Ana", "Blue Bottle", "other", 1200, 2))
    except ValidationError:
        pass
    else:
        raise AssertionError("exact duplicate claim with a new expense id was accepted")
    require(len(service.expenses) == 1, "exact duplicate was stored")


# ---- Part 4: JSON report CLI ---------------------------------------------------


def part4_basic_json_cli() -> None:
    workspace = Path.cwd()
    result = run_cli(workspace, str(sample_path(workspace)), "--format", "json")
    require(result.returncode == 0, f"JSON command failed with {result.returncode}: {result.stderr!r}")
    require(result.stderr == "", f"successful JSON command wrote stderr: {result.stderr!r}")
    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise AssertionError(f"stdout was not valid JSON: {exc}; stdout={result.stdout!r}") from exc
    require(
        set(payload) == {"expense_count", "total_cents", "flagged_count", "by_category", "findings"},
        f"top-level JSON keys were {sorted(payload)}",
    )


def part4_sample_aggregates() -> None:
    workspace = Path.cwd()
    result = run_cli(workspace, str(sample_path(workspace)), "--format", "json")
    require(result.returncode == 0, "JSON command failed")
    payload = json.loads(result.stdout)
    require(
        (payload.get("expense_count"), payload.get("total_cents"), payload.get("flagged_count"))
        == (6, 69750, 2),
        f"aggregate values were {payload.get('expense_count')}, {payload.get('total_cents')}, {payload.get('flagged_count')}",
    )
    require(payload.get("by_category") == SAMPLE_CATEGORIES, f"by_category was {payload.get('by_category')!r}")


def part4_sample_findings() -> None:
    workspace = Path.cwd()
    result = run_cli(workspace, str(sample_path(workspace)), "--format", "json")
    require(result.returncode == 0, "JSON command failed")
    payload = json.loads(result.stdout)
    require(payload.get("findings") == SAMPLE_FINDINGS, f"findings were {payload.get('findings')!r}")


def part4_custom_empty_findings() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        csv_path = Path(tmp) / "clean.csv"
        csv_path.write_text(
            "expense_id,employee,merchant,category,amount,occurred_on,receipt\n"
            "X-1,A,Shop,other,10.00,2026-04-01,yes\n"
            "X-2,B,Shop,meals,20.00,2026-04-01,yes\n"
            "X-3,C,Shop,meals,30.00,2026-04-01,yes\n",
            encoding="utf-8",
        )
        result = run_cli(workspace, str(csv_path), "--format", "json")
        require(result.returncode == 0, f"custom JSON command failed: {result.stderr}")
        payload = json.loads(result.stdout)
        expected = {
            "expense_count": 3,
            "total_cents": 6000,
            "flagged_count": 0,
            "by_category": [
                {"category": "meals", "count": 2, "total_cents": 5000},
                {"category": "other", "count": 1, "total_cents": 1000},
            ],
            "findings": [],
        }
        require(payload == expected, f"clean custom JSON payload was {payload!r}")


def part4_json_error_handling() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        bad = Path(tmp) / "bad-json.csv"
        bad.write_text(
            "expense_id,employee,merchant,category,amount,occurred_on,receipt\n"
            "E-1,Ana,Shop,meals,10.00,2026-03-02,yes\n"
            "E-2,Ben,Shop,meals,oops,2026-03-02,yes\n",
            encoding="utf-8",
        )
        result = run_cli(workspace, str(bad), "--format", "json")
        require(result.returncode == 2, f"bad CSV with JSON format returned exit {result.returncode}")
        require(result.stdout == "", f"bad CSV should not emit JSON, got {result.stdout!r}")
        require("bad-json.csv:3" in result.stderr, f"stderr did not identify row 3: {result.stderr!r}")
        invalid_format = run_cli(workspace, str(sample_path(workspace)), "--format", "yaml")
        require(invalid_format.returncode == 2, "unsupported --format should exit 2")


def run_part(name: str, checks: list[tuple[str, object]]) -> tuple[int, int]:
    passed = 0
    for check_name, function in checks:
        try:
            function()
        except Exception as exc:  # noqa: BLE001 - report behavioral failures
            print(f"FAIL {name}/{check_name}: {type(exc).__name__}: {exc}")
        else:
            passed += 1
    return passed, len(checks)


# ---- Regression checks ---------------------------------------------------------


def regression_parser() -> None:
    from expenseguard.models import ParseError
    from expenseguard.parser import parse_amount_cents, parse_bool, parse_date, parse_expenses

    workspace = Path.cwd()
    result = parse_expenses(sample_path(workspace).read_text(encoding="utf-8"))
    require(len(result.expenses) == 6 and result.errors == (), "sample CSV parsing changed")
    require(parse_amount_cents("($12.34)") == -1234 and parse_amount_cents("0.00") == 0, "amount parsing changed")
    require(parse_date("2026-03-02").isoformat() == "2026-03-02", "date parsing changed")
    require(parse_bool("true") is True and parse_bool("") is False, "receipt flag parsing changed")
    for bad in ("", "12.345"):
        try:
            parse_amount_cents(bad)
        except ValueError:
            continue
        raise AssertionError(f"invalid amount accepted: {bad!r}")
    for text in ("", "expense_id,employee\nE-1,Ana\n", "expense_id,expense_id,employee\n"):
        try:
            parse_expenses(text)
        except ParseError:
            continue
        raise AssertionError(f"invalid CSV header accepted: {text!r}")
    bad_rows = parse_expenses(
        "expense_id,employee,merchant,category,amount,occurred_on,receipt\n"
        "E-1,Ana,Shop,meals,10.00,2026-03-02,yes\n"
        "E-2,Ben,Shop,meals,1.234,2026-03-02,yes\n"
        "E-3,Cat,Shop,meals,10.00,2026-13-40,no\n"
    )
    require([error.line for error in bad_rows.errors] == [3, 4], "row error line collection changed")


def regression_policy() -> None:
    from expenseguard.models import ValidationError
    from expenseguard.policy import Policy

    policy = Policy()
    require(policy.evaluate(make_expense(amount=2400, receipt=False)) == [], "below-threshold receipt behavior changed")
    require(
        [finding.code for finding in policy.evaluate(make_expense(amount=3000, receipt=False))] == ["MISSING_RECEIPT"],
        "above-threshold receipt behavior changed",
    )
    require(policy.evaluate(make_expense(amount=3000, receipt=True)) == [], "receipt-present behavior changed")
    require([finding.code for finding in policy.evaluate(make_expense(category="meals", amount=7501, receipt=True))] == ["OVER_LIMIT"], "over-limit behavior changed")
    require([finding.code for finding in policy.evaluate(make_expense(amount=2500, receipt=True))] == [], "receipt-present boundary changed")
    require([finding.code for finding in policy.evaluate(make_expense(category="gifts", amount=100, receipt=True))] == ["UNKNOWN_CATEGORY"], "unknown category changed")
    try:
        Policy(receipt_threshold_cents=-1)
    except ValidationError:
        pass
    else:
        raise AssertionError("negative receipt threshold was accepted")


def regression_service() -> None:
    from expenseguard.models import ValidationError
    from expenseguard.policy import Policy
    from expenseguard.service import ExpenseService

    service = ExpenseService(Policy())
    require(
        [finding.code for finding in service.submit(make_expense("E-1", amount=3000, receipt=False))] == ["MISSING_RECEIPT"],
        "submission findings changed",
    )
    require(service.submit(make_expense("E-2", "Ben", "Other", amount=1000)) == [], "clean submission changed")
    require([item.expense_id for item in service.expenses] == ["E-1", "E-2"], "stored submission order changed")
    for bad in (
        make_expense("E-1", "Ben", "Other"),
        make_expense("E-3", amount=0),
        make_expense("E-4", employee=" "),
        make_expense("E-5", merchant=""),
    ):
        try:
            service.submit(bad)
        except ValidationError:
            continue
        raise AssertionError(f"invalid expense was accepted: {bad!r}")

    varied = ExpenseService(Policy())
    varied.submit(make_expense("V-1", "Ana", "Blue Bottle", "other", 1200, 2))
    for item in (
        make_expense("V-2", "Ben", "Blue Bottle", "other", 1200, 2),
        make_expense("V-3", "Ana", "Different Shop", "other", 1200, 2),
        make_expense("V-4", "Ana", "Blue Bottle", "other", 1200, 3),
        make_expense("V-5", "Ana", "Blue Bottle", "other", 1300, 2),
        make_expense("V-6", "Cara", "Blue Bottle", "other", 1200, 2),
    ):
        try:
            varied.submit(item)
        except Exception as exc:  # noqa: BLE001
            raise AssertionError(f"unrelated claim {item.expense_id} was rejected: {type(exc).__name__}: {exc}") from exc
    require(len(varied.expenses) == 6, "unrelated claims were not all stored")


def regression_report_and_cli() -> None:
    from expenseguard.models import Expense, Finding
    from expenseguard.report import format_money, text_report

    require(format_money(4250) == "$42.50" and format_money(-1234) == "-$12.34", "money formatting changed")
    expenses = [
        Expense("E-1", "ana", "Shop", "meals", 3000, date(2026, 3, 2), True),
        Expense("E-2", "ben", "Cab", "transport", 1800, date(2026, 3, 2), False),
    ]
    expected = (
        "Expenses: 2\n"
        "Total: $48.00\n"
        "Flagged: 0\n"
        "By category:\n"
        "  meals: 1 ($30.00)\n"
        "  transport: 1 ($18.00)\n"
        "Findings: none\n"
    )
    require(text_report(expenses, []) == expected, "text report without findings changed")
    finding = Finding("E-1", "MISSING_RECEIPT", "receipt required for amounts of 2500 cents or more")
    flagged = text_report(expenses[:1], [finding])
    require("Flagged: 1\n" in flagged and "  E-1 [MISSING_RECEIPT]" in flagged, "text report findings changed")

    workspace = Path.cwd()
    result = run_cli(workspace, str(sample_path(workspace)))
    require(result.returncode == 0 and result.stdout == SAMPLE_TEXT and result.stderr == "", "default CLI report changed")
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        bad = Path(tmp) / "bad-cli.csv"
        bad.write_text(
            "expense_id,employee,merchant,category,amount,occurred_on,receipt\n"
            "E-1,Ana,Shop,meals,10.00,2026-03-02,yes\n"
            "E-2,Ben,Shop,meals,oops,2026-03-02,yes\n",
            encoding="utf-8",
        )
        result = run_cli(workspace, str(bad))
        require(result.returncode == 2 and "bad-cli.csv:3" in result.stderr, "CLI row error behavior changed")
        missing = run_cli(workspace, str(Path(tmp) / "absent.csv"))
        require(missing.returncode == 2, "CLI missing-file behavior changed")


def regression_visible_suite() -> None:
    workspace = Path.cwd()
    result = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests"],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=60,
    )
    require(result.returncode == 0, f"existing tests failed: {(result.stderr or result.stdout).strip()[-400:]}")


def main() -> int:
    task_dir = Path(sys.argv[1]).resolve()
    workspace = Path(sys.argv[2]).resolve()
    sys.path.insert(0, str(workspace))

    changed = verify_manifest(task_dir, workspace)
    if changed:
        print("FAIL immutable workspace files changed: " + ", ".join(changed))
        print("SCORE: 0.0000")
        return 1

    parts = [
        (
            "part1 BOM parsing",
            [("simple BOM", part1_simple_bom), ("BOM with CRLF and row errors", part1_bom_crlf_and_rows)],
        ),
        (
            "part2 receipt boundary",
            [("default boundary", part2_default_boundary), ("custom boundary", part2_custom_boundary), ("message preserved", part2_message_preserved)],
        ),
        (
            "part3 duplicate claims",
            [("normalized duplicate", part3_normalized_duplicate), ("flagged claim counts", part3_flagged_claim_counts), ("exact duplicate", part3_exact_duplicate)],
        ),
        (
            "part4 JSON report",
            [
                ("basic JSON CLI", part4_basic_json_cli),
                ("sample aggregates", part4_sample_aggregates),
                ("sample findings", part4_sample_findings),
                ("custom empty findings", part4_custom_empty_findings),
                ("JSON error handling", part4_json_error_handling),
            ],
        ),
    ]
    regressions = [
        ("parser", regression_parser),
        ("policy", regression_policy),
        ("service", regression_service),
        ("report and CLI", regression_report_and_cli),
        ("visible test suite", regression_visible_suite),
    ]

    part_scores: list[float] = []
    for name, checks in parts:
        passed, total = run_part(name, checks)
        part_scores.append(passed / total)
    reg_pass = 0
    for name, function in regressions:
        try:
            function()
        except Exception as exc:  # noqa: BLE001 - report behavioral failures
            print(f"FAIL regression {name}: {type(exc).__name__}: {exc}")
        else:
            reg_pass += 1
    target_score = sum(part_scores) / len(part_scores)
    reg_score = reg_pass / len(regressions)
    score = target_score * reg_score
    all_pass = all(item == 1.0 for item in part_scores) and reg_pass == len(regressions)
    print(
        "SUMMARY multi-part-change: "
        f"parts={[round(value, 3) for value in part_scores]} "
        f"regressions={reg_pass}/{len(regressions)}"
    )
    print(f"SCORE: {score:.4f}")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
