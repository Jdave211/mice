import unittest

from expenseguard.models import ParseError
from expenseguard.parser import (
    parse_amount_cents,
    parse_bool,
    parse_date,
    parse_expenses,
)

HEADER = "expense_id,employee,merchant,category,amount,occurred_on,receipt\n"


class ParserTests(unittest.TestCase):
    def test_parse_valid_rows_and_normalize_fields(self):
        text = HEADER + "\n".join(
            [
                'E-1, Ana , Blue Bottle ,Meals,"$1,234.50",2026-03-02,YES',
                "E-2,Ben,Metro,transport,18.00,2026-03-02,no",
            ]
        )
        result = parse_expenses(text)
        self.assertEqual(result.errors, ())
        self.assertEqual(len(result.expenses), 2)
        first = result.expenses[0]
        self.assertEqual(first.expense_id, "E-1")
        self.assertEqual(first.employee, "Ana")
        self.assertEqual(first.merchant, "Blue Bottle")
        self.assertEqual(first.category, "meals")
        self.assertEqual(first.amount_cents, 123450)
        self.assertTrue(first.receipt)
        self.assertFalse(result.expenses[1].receipt)

    def test_row_errors_are_collected_with_line_numbers(self):
        text = HEADER + "\n".join(
            [
                "E-1,Ana,Shop,meals,10.00,2026-03-02,yes",
                "E-2,Ben,Shop,meals,1.234,2026-03-02,yes",
                "E-3,Cat,Shop,meals,10.00,2026-13-40,no",
                "E-4,Dan,Shop,meals,10.00,2026-03-03,maybe",
                "E-5,Eve,Shop,meals,10.00,2026-03-03,no",
            ]
        )
        result = parse_expenses(text)
        self.assertEqual([expense.expense_id for expense in result.expenses], ["E-1", "E-5"])
        self.assertEqual([error.line for error in result.errors], [3, 4, 5])

    def test_missing_or_duplicate_headers_raise_parse_error(self):
        with self.assertRaises(ParseError):
            parse_expenses("")
        with self.assertRaises(ParseError):
            parse_expenses("expense_id,employee\nE-1,Ana\n")
        with self.assertRaises(ParseError):
            parse_expenses("expense_id,expense_id,employee,merchant,category,amount,occurred_on,receipt\n")

    def test_scalar_parsers(self):
        self.assertEqual(parse_amount_cents("($12.34)"), -1234)
        self.assertEqual(parse_amount_cents("0.00"), 0)
        with self.assertRaises(ValueError):
            parse_amount_cents("")
        with self.assertRaises(ValueError):
            parse_amount_cents("12.345")
        self.assertEqual(parse_date("2026-03-02").isoformat(), "2026-03-02")
        with self.assertRaises(ValueError):
            parse_date("2026-3-2")
        self.assertTrue(parse_bool("true"))
        self.assertFalse(parse_bool(""))
        with self.assertRaises(ValueError):
            parse_bool("sometimes")


if __name__ == "__main__":
    unittest.main()
