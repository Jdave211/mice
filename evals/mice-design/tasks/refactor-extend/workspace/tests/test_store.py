import json
import tempfile
import unittest
from pathlib import Path

from txtsearch.index import SearchIndex
from txtsearch.models import Document, StoreError
from txtsearch.store import load_index, save_index


class StoreTests(unittest.TestCase):
    def test_missing_file_is_empty_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            index = load_index(Path(tmp) / "absent.json")
            self.assertEqual(index.list(), [])

    def test_save_and_load_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "index.json"
            index = SearchIndex()
            index.add(Document("b", "Beta", "two"))
            index.add(Document("a", "Alpha", "one"))
            save_index(index, path)
            data = json.loads(path.read_text(encoding="utf-8"))
            self.assertIn("documents", data)
            self.assertEqual([item["doc_id"] for item in data["documents"]], ["a", "b"])
            loaded = load_index(path)
            self.assertEqual([doc.to_dict() for doc in loaded.list()], [doc.to_dict() for doc in index.list()])
            self.assertEqual([hit.doc_id for hit in loaded.search("alpha")], ["a"])

    def test_corrupt_or_unsupported_files_raise_store_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "index.json"
            path.write_text("{not json", encoding="utf-8")
            with self.assertRaises(StoreError):
                load_index(path)
            path.write_text(json.dumps({"version": 99, "documents": []}), encoding="utf-8")
            with self.assertRaises(StoreError):
                load_index(path)
            path.write_text(json.dumps({"version": 1, "documents": [{"doc_id": "", "title": "X", "text": ""}]}), encoding="utf-8")
            with self.assertRaises(StoreError):
                load_index(path)


if __name__ == "__main__":
    unittest.main()
