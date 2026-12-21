import unittest

from txtsearch.index import SearchIndex
from txtsearch.models import Document, DocumentNotFound, DuplicateDocument


def make_index():
    index = SearchIndex()
    index.add(Document("d1", "Alpha Beta", "alpha alpha gamma"))
    index.add(Document("d2", "Gamma", "beta beta alpha"))
    index.add(Document("d3", "Delta", "gamma beta"))
    return index


class IndexTests(unittest.TestCase):
    def test_add_list_get_and_duplicate(self):
        index = make_index()
        self.assertEqual([doc.doc_id for doc in index.list()], ["d1", "d2", "d3"])
        self.assertEqual(index.get("d2").title, "Gamma")
        with self.assertRaises(DuplicateDocument):
            index.add(Document("d1", "Other", "text"))
        with self.assertRaises(DocumentNotFound):
            index.get("missing")

    def test_remove(self):
        index = make_index()
        removed = index.remove("d2")
        self.assertEqual(removed.doc_id, "d2")
        self.assertEqual([doc.doc_id for doc in index.list()], ["d1", "d3"])
        with self.assertRaises(DocumentNotFound):
            index.remove("d2")

    def test_search_requires_all_distinct_terms_and_ranks_by_score(self):
        index = make_index()
        hits = index.search("alpha beta")
        self.assertEqual([(hit.doc_id, hit.score) for hit in hits], [("d1", 4), ("d2", 3)])
        self.assertEqual([hit.doc_id for hit in index.search("beta gamma")], ["d2", "d1", "d3"])
        repeated = index.search("alpha alpha")
        self.assertEqual([(hit.doc_id, hit.score) for hit in repeated], [("d1", 3), ("d2", 1)])

    def test_search_limit_empty_and_validation(self):
        index = make_index()
        self.assertEqual(len(index.search("beta", limit=2)), 2)
        self.assertEqual(index.search("absent"), [])
        self.assertEqual(index.search("..."), [])
        with self.assertRaises(ValueError):
            index.search("beta", limit=-1)


if __name__ == "__main__":
    unittest.main()
