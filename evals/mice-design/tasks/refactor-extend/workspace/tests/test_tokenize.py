import unittest

from txtsearch.tokenize import tokenize


class TokenizeTests(unittest.TestCase):
    def test_case_punctuation_and_numbers(self):
        self.assertEqual(tokenize("Alpha, beta-2! GAMMA"), ["alpha", "beta", "2", "gamma"])
        self.assertEqual(tokenize("Straße"), ["strasse"])
        self.assertEqual(tokenize("..."), [])

    def test_repeated_words_keep_order_and_duplicates(self):
        self.assertEqual(tokenize("One two one"), ["one", "two", "one"])


if __name__ == "__main__":
    unittest.main()
