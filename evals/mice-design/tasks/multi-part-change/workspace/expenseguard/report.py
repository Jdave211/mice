"""Text report rendering for accepted expenses and policy findings."""

from __future__ import annotations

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
