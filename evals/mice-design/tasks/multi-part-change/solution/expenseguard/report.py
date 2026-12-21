"""Text and JSON report rendering for accepted expenses and policy findings."""

from __future__ import annotations

import json

from .models import Expense, Finding


def format_money(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    amount = abs(cents)
    return f"{sign}${amount // 100}.{amount % 100:02d}"


def text_report(expenses: list[Expense], findings: list[Finding]) -> str:
    flagged = {finding.expense_id for finding in findings}
    totals: dict[str, list[int]] = {}
    for expense in expenses:
        bucket = totals.setdefault(expense.category, [0, 0])
        bucket[0] += 1
        bucket[1] += expense.amount_cents
    lines = [
        f"Expenses: {len(expenses)}",
        f"Total: {format_money(sum(expense.amount_cents for expense in expenses))}",
        f"Flagged: {len(flagged)}",
        "By category:",
    ]
    for category in sorted(totals):
        count, total = totals[category]
        lines.append(f"  {category}: {count} ({format_money(total)})")
    if findings:
        lines.append("Findings:")
        for finding in findings:
            lines.append(
                f"  {finding.expense_id} [{finding.code}] {finding.message}"
            )
    else:
        lines.append("Findings: none")
    return "\n".join(lines) + "\n"


def report_data(expenses: list[Expense], findings: list[Finding]) -> dict[str, object]:
    """Build the structured report shared by JSON output."""
    totals: dict[str, list[int]] = {}
    for expense in expenses:
        bucket = totals.setdefault(expense.category, [0, 0])
        bucket[0] += 1
        bucket[1] += expense.amount_cents
    return {
        "expense_count": len(expenses),
        "total_cents": sum(expense.amount_cents for expense in expenses),
        "flagged_count": len({finding.expense_id for finding in findings}),
        "by_category": [
            {
                "category": category,
                "count": totals[category][0],
                "total_cents": totals[category][1],
            }
            for category in sorted(totals)
        ],
        "findings": [
            {
                "expense_id": finding.expense_id,
                "code": finding.code,
                "message": finding.message,
            }
            for finding in findings
        ],
    }


def json_report(expenses: list[Expense], findings: list[Finding]) -> str:
    """Render the structured report as pretty-printed JSON."""
    return json.dumps(report_data(expenses, findings), indent=2, sort_keys=True) + "\n"
