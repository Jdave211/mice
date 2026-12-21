"""Reimbursement policy rules for expenses."""

from __future__ import annotations

from .models import Expense, Finding, ValidationError

CATEGORY_LIMITS = {
    "meals": 7500,
    "lodging": 45000,
    "supplies": 20000,
    "transport": 30000,
    "other": 10000,
}
DEFAULT_RECEIPT_THRESHOLD_CENTS = 2500


class Policy:
    """Evaluate category limits and receipt requirements."""

    def __init__(
        self,
        limits: dict[str, int] | None = None,
        receipt_threshold_cents: int = DEFAULT_RECEIPT_THRESHOLD_CENTS,
    ):
        self.limits = dict(CATEGORY_LIMITS if limits is None else limits)
        if receipt_threshold_cents < 0:
            raise ValidationError("receipt threshold must be non-negative")
        self.receipt_threshold_cents = receipt_threshold_cents

    def evaluate(self, expense: Expense) -> list[Finding]:
        findings: list[Finding] = []
        limit = self.limits.get(expense.category)
        if limit is None:
            findings.append(
                Finding(
                    expense.expense_id,
                    "UNKNOWN_CATEGORY",
                    f"unknown category: {expense.category}",
                )
            )
        elif expense.amount_cents > limit:
            findings.append(
                Finding(
                    expense.expense_id,
                    "OVER_LIMIT",
                    f"{expense.category} limit is {limit} cents",
                )
            )
        if not expense.receipt and expense.amount_cents >= self.receipt_threshold_cents:
            findings.append(
                Finding(
                    expense.expense_id,
                    "MISSING_RECEIPT",
                    f"receipt required for amounts of {self.receipt_threshold_cents} cents or more",
                )
            )
        return findings
