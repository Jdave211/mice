import unittest

from shelflog.models import ValidationError
from shelflog.parser import parse_tags, parse_year


class ParserTests(unittest.TestCase):
    def test_parse_tags_trims_casefolds_and_deduplicates(self):
        self.assertEqual(parse_tags(" SciFi, classics , scifi,, "), ("scifi", "classics"))
        self.assertEqual(parse_tags(None), ())
        self.assertEqual(parse_tags(""), ())

    def test_parse_year_accepts_int_and_string(self):
        self.assertEqual(parse_year(1969), 1969)
        self.assertEqual(parse_year(" 1999 "), 1999)
        for invalid in ("abc", "999", "3000", True):
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValidationError):
                    parse_year(invalid)


if __name__ == "__main__":
    unittest.main()
