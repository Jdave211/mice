import json
import tempfile
import unittest
from pathlib import Path

from shelflog.models import BookNotFound, DuplicateBook, ValidationError
from shelflog.store import Library


class StoreTests(unittest.TestCase):
    def test_add_list_get_remove_and_reload(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "catalog.json"
            library = Library(path)
            library.add("B-2", "Second", "Author B", 2001, ("SciFi",))
            library.add("B-1", "First", "Author A", "1999", ("classics", "Classics"))
            self.assertEqual([book.book_id for book in library.list()], ["B-1", "B-2"])
            self.assertEqual(library.get("B-2").tags, ("scifi",))
            self.assertEqual(library.get("B-1").tags, ("classics",))
            self.assertEqual([book.book_id for book in library.list(tag="SCIFI")], ["B-2"])

            reloaded = Library(path)
            self.assertEqual([book.title for book in reloaded.list()], ["First", "Second"])
            removed = reloaded.remove("B-2")
            self.assertEqual(removed.book_id, "B-2")
            with self.assertRaises(BookNotFound):
                reloaded.get("B-2")

    def test_duplicate_missing_and_invalid_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            library = Library(Path(tmp) / "catalog.json")
            library.add("B-1", "First", "Author A", 1999)
            with self.assertRaises(DuplicateBook):
                library.add("B-1", "Again", "Author A", 1999)
            with self.assertRaises(BookNotFound):
                library.get("missing")
            with self.assertRaises(ValidationError):
                library.add("B-2", "", "Author", 2000)

    def test_catalog_file_uses_version_one_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "catalog.json"
            library = Library(path)
            library.add("B-1", "First", "Author A", 1999)
            data = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(data["version"], 1)
            self.assertEqual(data["books"][0]["book_id"], "B-1")
            self.assertEqual(data["books"][0]["tags"], [])


if __name__ == "__main__":
    unittest.main()
