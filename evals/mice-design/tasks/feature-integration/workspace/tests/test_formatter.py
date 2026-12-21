import json
import unittest

from shelflog.formatter import format_json, format_table
from shelflog.models import Book


BOOKS = [
    Book("B-1", "First Book", "Ada Author", 1999, ("classics",)),
    Book("B-2", "Second Book", "Ben Author", 2005, ("scifi", "space")),
]


class FormatterTests(unittest.TestCase):
    def test_table_contains_existing_columns_and_values(self):
        output = format_table(BOOKS)
        header = output.splitlines()[0]
        for column in ("ID", "TITLE", "AUTHOR", "YEAR", "TAGS"):
            self.assertIn(column, header.split())
        self.assertIn("First Book", output)
        self.assertIn("scifi,space", output)
        self.assertEqual(format_table([]), "No books.\n")

    def test_json_contains_existing_book_fields(self):
        parsed = json.loads(format_json(BOOKS))
        self.assertEqual(len(parsed), 2)
        self.assertEqual(parsed[0]["book_id"], "B-1")
        self.assertEqual(parsed[0]["title"], "First Book")
        self.assertEqual(parsed[0]["author"], "Ada Author")
        self.assertEqual(parsed[0]["year"], 1999)
        self.assertEqual(parsed[0]["tags"], ["classics"])


if __name__ == "__main__":
    unittest.main()
