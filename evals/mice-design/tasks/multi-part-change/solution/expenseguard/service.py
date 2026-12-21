"""Submission service holding accepted expenses."""

from __future__ import annotations

from .models import Expense, Finding, ValidationError
from .policy import Policy


class ExpenseService:
    """Validate, store, and evaluate submitted expenses in input order."""

    def __init__(self, policy: Policy):
        self.policy = policy
        self._expenses: list[Expense] = []

    @property
    def expenses(self) -> list[Expense]:
        return list(self._expenses)

    def submit(self, expense: Expense) -> list[Finding]:
        if not expense.expense_id.strip():
            raise ValidationError("expense_id is required")
        if not expense.employee.strip():
            raise ValidationError("employee is required")
        if not expense.merchant.strip():
            raise ValidationError("merchant is required")
        if expense.amount_cents <= 0:
            raise ValidationError("amount must be positive")
        if any(existing.expense_id == expense.expense_id for existing in self._expenses):
            raise ValidationError(f"duplicate expense_id: {expense.expense_id}")
        employee_key = expense.employee.strip().casefold()
        merchant_key = expense.merchant.strip().casefold()
        for existing in self._expenses:
            if (
                existing.employee.strip().casefold() == employee_key
                and existing.occurred_on == expense.occurred_on
                and existing.amount_cents == expense.amount_cents
                and existing.merchant.strip().casefold() == merchant_key
            ):
                raise ValidationError(
                    f"possible duplicate claim for {employee_key} on {expense.occurred_on.isoformat()}"
                )
        self._expenses.append(expense)
        return self.policy.evaluate(expense)
