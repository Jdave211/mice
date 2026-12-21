"""Shared expense and finding types."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


class ExpenseError(Exception):
    """Base class for expected expenseguard failures."""


class ParseError(ExpenseError):
    """Raised when CSV input cannot be parsed at the file level."""


class ValidationError(ExpenseError):
    """Raised when an expense cannot be submitted."""


@dataclass(frozen=True)
class Expense:
    expense_id: str
    employee: str
    merchant: str
    category: str
    amount_cents: int
    occurred_on: date
    receipt: bool = False


@dataclass(frozen=True)
class Finding:
    expense_id: str
    code: str
    message: str
