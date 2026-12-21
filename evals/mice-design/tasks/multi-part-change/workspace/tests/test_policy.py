import unittest
from datetime import date

from expenseguard.models import Expense, ValidationError
from expenseguard.policy import Policy


def expense(category="meals", amount=3000, receipt=True):
    return Expense("E-1", "ana", "Shop", category, amount, date(2026, 3, 2), receipt)


class PolicyTests(unittest.TestCase):
    def test_category_limits_and_unknown_category(self):
        policy = Policy()
        self.assertEqual(policy.evaluate(expense("meals", 7500, True)), [])
        over = policy.evaluate(expense("meals", 7501, True))
        self.assertEqual([finding.code for finding in over], ["OVER_LIMIT"])
        unknown = policy.evaluate(expense("gifts", 100, True))
        self.assertEqual([finding.code for finding in unknown], ["UNKNOWN_CATEGORY"])

    def test_receipt_requirement_above_threshold(self):
        policy = Policy()
        self.assertEqual([finding.code for finding in policy.evaluate(expense(amount=3000, receipt=False))], ["MISSING_RECEIPT"])
        self.assertEqual(policy.evaluate(expense(amount=3000, receipt=True)), [])
        self.assertEqual(policy.evaluate(expense(amount=2400, receipt=False)), [])
        custom = Policy({"meals": 5000}, receipt_threshold_cents=1000)
        self.assertEqual([finding.code for finding in custom.evaluate(expense(amount=1100, receipt=False))], ["MISSING_RECEIPT"])
        self.assertEqual(custom.evaluate(expense(amount=900, receipt=False)), [])

    def test_invalid_threshold_rejected(self):
        with self.assertRaises(ValidationError):
            Policy(receipt_threshold_cents=-1)


if __name__ == "__main__":
    unittest.main()
