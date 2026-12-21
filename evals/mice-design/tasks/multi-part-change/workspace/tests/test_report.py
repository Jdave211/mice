import unittest
from datetime import date

from expenseguard.models import Expense, Finding
from expenseguard.report import format_money, text_report


class ReportTests(unittest.TestCase):
    def test_format_money(self):
        self.assertEqual(format_money(0), "$0.00")
        self.assertEqual(format_money(4250), "$42.50")
        self.assertEqual(format_money(-1234), "-$12.34")

    def test_text_report_without_findings(self):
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
        self.assertEqual(text_report(expenses, []), expected)

    def test_text_report_with_findings_in_input_order(self):
        expenses = [
            Expense("E-1", "ana", "Shop", "meals", 3000, date(2026, 3, 2), False),
            Expense("E-2", "ben", "Shop", "other", 1200, date(2026, 3, 2), True),
        ]
        findings = [
            Finding("E-1", "MISSING_RECEIPT", "receipt required for amounts of 2500 cents or more")
        ]
        output = text_report(expenses, findings)
        self.assertIn("Flagged: 1\n", output)
        self.assertIn("  E-1 [MISSING_RECEIPT] receipt required for amounts of 2500 cents or more\n", output)


if __name__ == "__main__":
    unittest.main()
