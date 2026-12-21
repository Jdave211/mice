import unittest
from datetime import date

from expenseguard.models import Expense, ValidationError
from expenseguard.policy import Policy
from expenseguard.service import ExpenseService


def expense(expense_id="E-1", employee="ana", merchant="Blue Bottle", amount=3000, day=2, receipt=True):
    return Expense(
        expense_id=expense_id,
        employee=employee,
        merchant=merchant,
        category="meals",
        amount_cents=amount,
        occurred_on=date(2026, 3, day),
        receipt=receipt,
    )


class ServiceTests(unittest.TestCase):
    def test_submit_stores_and_returns_findings(self):
        service = ExpenseService(Policy())
        first = expense("E-1", amount=3000, receipt=False)
        second = expense("E-2", "ben", amount=1000)
        findings = service.submit(first)
        self.assertEqual([finding.code for finding in findings], ["MISSING_RECEIPT"])
        self.assertEqual(service.submit(second), [])
        self.assertEqual([item.expense_id for item in service.expenses], ["E-1", "E-2"])

    def test_existing_validation_errors(self):
        service = ExpenseService(Policy())
        service.submit(expense("E-1"))
        with self.assertRaises(ValidationError):
            service.submit(expense("E-1", "ben", "Other"))
        with self.assertRaises(ValidationError):
            service.submit(expense("E-2", amount=0))
        with self.assertRaises(ValidationError):
            service.submit(expense("E-3", employee=" "))
        with self.assertRaises(ValidationError):
            service.submit(expense("E-4", merchant=""))


if __name__ == "__main__":
    unittest.main()
