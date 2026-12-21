"""CSV parsing for employee expense exports."""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation

from .models import Expense, ParseError

REQUIRED_COLUMNS = (
    "expense_id",
    "employee",
    "merchant",
    "category",
    "amount",
    "occurred_on",
    "receipt",
)
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TRUE = {"yes", "true", "1", "y"}
_FALSE = {"no", "false", "0", "n", ""}


@dataclass(frozen=True)
class RowError:
    line: int
    message: str


@dataclass(frozen=True)
class ParseResult:
    expenses: tuple[Expense, ...]
    errors: tuple[RowError, ...]


def parse_amount_cents(raw: str) -> int:
    """Parse a dollar amount with optional $, commas, or parentheses."""
    text = str(raw).strip()
    if not text:
        raise ValueError("amount is required")
    negative = text.startswith("(") and text.endswith(")")
    if negative:
        text = text[1:-1].strip()
    text = text.replace("$", "").replace(",", "").strip()
    if not text:
        raise ValueError(f"invalid amount: {raw!r}")
    try:
        value = Decimal(text)
    except InvalidOperation as exc:
        raise ValueError(f"invalid amount: {raw!r}") from exc
    if not value.is_finite():
        raise ValueError(f"invalid amount: {raw!r}")
    if negative:
        value = -value
    if value != value.quantize(Decimal("0.01")):
        raise ValueError("amount has more than two decimal places")
    return int((value * 100).to_integral_value())


def parse_date(raw: str) -> date:
    """Parse a strict YYYY-MM-DD calendar date."""
    text = str(raw).strip()
    if not _DATE_RE.fullmatch(text):
        raise ValueError(f"invalid date: {raw!r}")
    try:
        return date.fromisoformat(text)
    except ValueError as exc:
        raise ValueError(f"invalid date: {raw!r}") from exc


def parse_bool(raw: str) -> bool:
    """Parse a receipt flag such as yes/no, true/false, or 1/0."""
    text = str(raw).strip().casefold()
    if text in _TRUE:
        return True
    if text in _FALSE:
        return False
    raise ValueError(f"invalid receipt flag: {raw!r}")


def parse_expenses(text: str) -> ParseResult:
    """Parse expense CSV rows, collecting per-row errors with line numbers."""
    if text.startswith("\ufeff"):
        text = text[1:]
    reader = csv.reader(io.StringIO(text, newline=""))
    try:
        raw_headers = next(reader)
    except StopIteration as exc:
        raise ParseError("empty CSV") from exc
    headers = [header.strip() for header in raw_headers]
    duplicates = sorted({name for name in headers if name and headers.count(name) > 1})
    if duplicates:
        raise ParseError("duplicate columns: " + ", ".join(duplicates))
    missing = [name for name in REQUIRED_COLUMNS if name not in headers]
    if missing:
        raise ParseError("missing required columns: " + ", ".join(missing))
    columns = {name: index for index, name in enumerate(headers)}
    expenses: list[Expense] = []
    errors: list[RowError] = []

    def cell(row: list[str], name: str) -> str:
        index = columns[name]
        if index >= len(row):
            raise ValueError(f"missing value for {name}")
        return row[index].strip()

    for line_no, row in enumerate(reader, start=2):
        if not row or all(not value.strip() for value in row):
            continue
        try:
            expense_id = cell(row, "expense_id")
            employee = cell(row, "employee")
            merchant = cell(row, "merchant")
            category = cell(row, "category").casefold()
            if not expense_id:
                raise ValueError("expense_id is required")
            if not employee:
                raise ValueError("employee is required")
            if not merchant:
                raise ValueError("merchant is required")
            if not category:
                raise ValueError("category is required")
            expenses.append(
                Expense(
                    expense_id=expense_id,
                    employee=employee,
                    merchant=merchant,
                    category=category,
                    amount_cents=parse_amount_cents(cell(row, "amount")),
                    occurred_on=parse_date(cell(row, "occurred_on")),
                    receipt=parse_bool(cell(row, "receipt")),
                )
            )
        except ValueError as exc:
            errors.append(RowError(line=line_no, message=str(exc)))
    return ParseResult(expenses=tuple(expenses), errors=tuple(errors))
