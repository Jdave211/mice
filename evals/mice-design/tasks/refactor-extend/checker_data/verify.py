#!/usr/bin/env python3
"""Behavioral checks for refactor-extend."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def require(condition: object, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def verify_manifest(task_dir: Path, workspace: Path) -> list[str]:
    manifest = json.loads((task_dir / "checker_data" / "manifest.json").read_text(encoding="utf-8"))
    changed: list[str] = []
    for rel, expected in sorted(manifest.items()):
        path = workspace / rel
        if not path.is_file():
            changed.append(f"{rel} (missing)")
            continue
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            changed.append(rel)
    return changed


def python_env(workspace: Path) -> dict[str, str]:
    env = os.environ.copy()
    env["PYTHONPATH"] = str(workspace) + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


def run_cli(workspace: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "txtsearch", *args],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=30,
    )


def require_store_error(function, label: str) -> None:
    from txtsearch.models import StoreError

    try:
        function()
    except StoreError:
        return
    except Exception as exc:  # noqa: BLE001
        raise AssertionError(f"{label} raised {type(exc).__name__} instead of StoreError: {exc}") from exc
    raise AssertionError(f"{label} did not raise StoreError")


def make_docs():
    from txtsearch.models import Document

    return (
        Document("d1", "Alpha Beta", "alpha alpha gamma"),
        Document("d2", "Gamma", "beta beta alpha"),
    )


def expected_frequencies():
    return {
        "alpha": {"d1": 3, "d2": 1},
        "beta": {"d1": 1, "d2": 2},
        "gamma": {"d1": 1, "d2": 1},
    }


def group_postings_api() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document

    index = SearchIndex()
    index.add(Document("d2", "Beta", "alpha beta"))
    index.add(Document("d1", "Alpha", "alpha gamma"))
    index.add(Document("d3", "Noise", "gamma"))
    require(index.postings("alpha") == ("d1", "d2"), f"alpha postings were {index.postings('alpha')!r}")
    require(index.postings(" ALPHA ") == ("d1", "d2"), "postings did not normalize case/whitespace")
    require(index.postings("beta") == ("d2",), f"beta postings were {index.postings('beta')!r}")
    require(index.postings("missing") == (), "unknown term should have no postings")
    index.remove("d2")
    require(index.postings("alpha") == ("d1",), "postings were not updated after remove")
    for bad in ("", "   ", "two words", "alpha!", "alpha-beta", 123):
        try:
            index.postings(bad)  # type: ignore[arg-type]
        except ValueError:
            continue
        except Exception as exc:  # noqa: BLE001
            raise AssertionError(f"postings({bad!r}) raised {type(exc).__name__}, expected ValueError") from exc
        raise AssertionError(f"postings accepted invalid term {bad!r}")


def group_stats_maintenance() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document

    index = SearchIndex()
    require(index.stats() == {"documents": 0, "terms": 0, "postings": 0}, "empty stats were wrong")
    index.add(Document("d1", "Alpha Beta", "alpha alpha gamma"))
    require(index.stats() == {"documents": 1, "terms": 3, "postings": 3}, f"stats after d1: {index.stats()}")
    index.add(Document("d2", "Gamma", "beta beta alpha"))
    require(index.stats() == {"documents": 2, "terms": 3, "postings": 6}, f"stats after d2: {index.stats()}")
    index.add(Document("d3", "Zebra", "zebra zebra"))
    require(index.stats() == {"documents": 3, "terms": 4, "postings": 7}, f"stats after d3: {index.stats()}")
    index.remove("d3")
    require(index.stats() == {"documents": 2, "terms": 3, "postings": 6}, "stats did not drop removed document's term")
    index.add(Document("d4", "Delta", "delta"))
    require(index.stats() == {"documents": 3, "terms": 4, "postings": 7}, f"stats after d4: {index.stats()}")
    index.remove("d4")
    require(index.stats() == {"documents": 2, "terms": 3, "postings": 6}, "stats did not remove empty term")


def group_upsert() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document, DuplicateDocument

    index = SearchIndex()
    require(index.upsert(Document("d1", "Alpha", "alpha beta")) is False, "new upsert must return False")
    require(index.stats() == {"documents": 1, "terms": 2, "postings": 2}, "new upsert stats wrong")
    require([(hit.doc_id, hit.score) for hit in index.search("alpha")] == [("d1", 2)], "new upsert search wrong")
    require(index.upsert(Document("d1", "Gamma", "gamma delta")) is True, "replacement upsert must return True")
    require(index.stats() == {"documents": 1, "terms": 2, "postings": 2}, f"replacement stats were {index.stats()}")
    require(index.postings("alpha") == () and index.postings("beta") == (), "old upsert terms remained indexed")
    require(index.postings("gamma") == ("d1",) and index.postings("delta") == ("d1",), "new upsert terms missing")
    require(index.search("alpha") == [], "old text still matched after upsert")
    require(index.search("gamma")[0].title == "Gamma" and index.search("gamma")[0].score == 2, "replacement title/score wrong")
    require(index.search("gamma delta")[0].score == 3, "replacement combined score wrong")

    index.add(Document("d2", "Alpha", "alpha"))
    require(index.upsert(Document("d2", "Omega", "beta beta")) is True, "second replacement upsert must return True")
    require(index.stats() == {"documents": 2, "terms": 4, "postings": 4}, f"stats after d2 replacement: {index.stats()}")
    require(index.postings("alpha") == () and index.postings("beta") == ("d2",), "cross-document postings were wrong after upsert")
    require(index.list()[0].doc_id == "d1" and index.list()[1].title == "Omega", "upsert changed list order/content")
    try:
        index.add(Document("d2", "Again", "x"))
    except DuplicateDocument:
        pass
    else:
        raise AssertionError("add accepted an id that existed after upsert")
    index.remove("d2")
    require(index.postings("beta") == () and index.stats()["documents"] == 1, "remove after upsert was wrong")


def group_prefix_search() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document

    index = SearchIndex()
    index.add(Document("d1", "Engineer", "engine engine tools"))
    index.add(Document("d2", "Engines", "engineer"))
    index.add(Document("d3", "Other", "engineering engine"))
    index.add(Document("d4", "Nothing", "car"))
    require(index.search("eng") == [], "exact search unexpectedly matched a prefix")
    require(
        [(hit.doc_id, hit.score) for hit in index.search("engineer")] == [("d1", 1), ("d2", 1)],
        "exact search changed",
    )
    require(
        [(hit.doc_id, hit.score) for hit in index.search("eng", prefix=True)]
        == [("d1", 3), ("d2", 2), ("d3", 2)],
        f"prefix eng hits: {[(h.doc_id, h.score) for h in index.search('eng', prefix=True)]}",
    )
    require(
        [(hit.doc_id, hit.score) for hit in index.search("eng tool", prefix=True)] == [("d1", 4)],
        "prefix terms were not ANDed or scores were wrong",
    )
    require(
        [(hit.doc_id, hit.score) for hit in index.search("eng engine", prefix=True)]
        == [("d1", 6), ("d2", 4), ("d3", 4)],
        f"overlapping prefix scores: {[(h.doc_id, h.score) for h in index.search('eng engine', prefix=True)]}",
    )
    require([hit.doc_id for hit in index.search("ENG", prefix=True, limit=2)] == ["d1", "d2"], "prefix limit/order wrong")
    require(index.search("ENG", prefix=True, limit=0) == [], "prefix limit=0 wrong")
    require(index.search("zzz", prefix=True) == [], "prefix with no match should be empty")
    require(index.search("", prefix=True) == [], "empty prefix query should be empty")
    try:
        index.search("eng", prefix=True, limit=-1)
    except ValueError:
        pass
    else:
        raise AssertionError("negative prefix limit was accepted")


def group_v2_save() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.store import load_index, save_index

    d1, d2 = make_docs()
    index = SearchIndex()
    index.add(d2)
    index.add(d1)
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        path = Path(tmp) / "index.json"
        save_index(index, path)
        raw = json.loads(path.read_text(encoding="utf-8"))
        require(set(raw) == {"version", "documents", "term_frequencies"}, f"top-level version 2 keys were {sorted(raw)}")
        require(raw["version"] == 2, f"saved version was {raw['version']!r}")
        require(
            raw["documents"]
            == [
                {"doc_id": "d1", "title": "Alpha Beta", "text": "alpha alpha gamma"},
                {"doc_id": "d2", "title": "Gamma", "text": "beta beta alpha"},
            ],
            "saved documents were not sorted or preserved",
        )
        require(raw["term_frequencies"] == expected_frequencies(), "saved term_frequencies were wrong")
        loaded = load_index(path)
        require([doc.to_dict() for doc in loaded.list()] == [doc.to_dict() for doc in index.list()], "loaded documents differed")
        require([(h.doc_id, h.score) for h in loaded.search("alpha beta")] == [("d1", 4), ("d2", 3)], "loaded exact search was wrong")
        require([h.doc_id for h in loaded.search("ga", prefix=True)] == ["d1", "d2"], "loaded prefix search was wrong")
        require(loaded.stats() == {"documents": 2, "terms": 3, "postings": 6}, "loaded stats were wrong")
        second = Path(tmp) / "second.json"
        save_index(loaded, second)
        require(json.loads(second.read_text(encoding="utf-8")) == raw, "re-saved version 2 payload differed")
        empty_path = Path(tmp) / "empty.json"
        save_index(SearchIndex(), empty_path)
        empty_raw = json.loads(empty_path.read_text(encoding="utf-8"))
        require(
            empty_raw == {"version": 2, "documents": [], "term_frequencies": {}},
            "empty version 2 payload was wrong",
        )


def group_migration_and_validation() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document
    from txtsearch.store import load_index, save_index

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        root = Path(tmp)
        docs = [
            {"doc_id": "d2", "title": "Gamma", "text": "beta beta alpha"},
            {"doc_id": "d1", "title": "Alpha Beta", "text": "alpha alpha gamma"},
        ]
        legacy = root / "legacy.json"
        legacy.write_text(json.dumps({"version": 1, "documents": docs}), encoding="utf-8")
        loaded = load_index(legacy)
        require([doc.doc_id for doc in loaded.list()] == ["d1", "d2"], "version 1 migration did not sort documents")
        require(loaded.stats() == {"documents": 2, "terms": 3, "postings": 6}, "version 1 migration built wrong index")
        require([(h.doc_id, h.score) for h in loaded.search("alpha beta")] == [("d1", 4), ("d2", 3)], "migrated exact search wrong")
        require([(h.doc_id, h.score) for h in loaded.search("ga", prefix=True)] == [("d1", 1), ("d2", 1)], "migrated prefix search wrong")
        migrated = root / "migrated.json"
        save_index(loaded, migrated)
        migrated_raw = json.loads(migrated.read_text(encoding="utf-8"))
        require(migrated_raw["version"] == 2 and migrated_raw["term_frequencies"] == expected_frequencies(), "save after migration was not version 2")

        base = {"version": 2, "documents": docs, "term_frequencies": expected_frequencies()}
        valid = root / "valid2.json"
        valid.write_text(json.dumps(base), encoding="utf-8")
        require(load_index(valid).stats()["postings"] == 6, "valid version 2 file did not load")

        def variant(mutator):
            payload = json.loads(json.dumps(base))
            mutator(payload)
            path = root / f"bad-{len(list(root.glob('bad-*.json')))}.json"
            path.write_text(json.dumps(payload), encoding="utf-8")
            return lambda: load_index(path)

        cases = [
            ("missing term_frequencies", lambda p: p.pop("term_frequencies")),
            ("non-object term_frequencies", lambda p: p.__setitem__("term_frequencies", [])),
            ("missing term", lambda p: p["term_frequencies"].pop("alpha")),
            ("extra term", lambda p: p["term_frequencies"].__setitem__("zzz", {"d1": 1})),
            ("wrong count", lambda p: p["term_frequencies"]["alpha"].__setitem__("d1", 2)),
            ("wrong doc", lambda p: p["term_frequencies"]["alpha"].__setitem__("d9", 3)),
            ("zero count", lambda p: p["term_frequencies"]["beta"].__setitem__("d1", 0)),
            ("unsupported version 3", lambda p: p.__setitem__("version", 3)),
            ("boolean version", lambda p: p.__setitem__("version", True)),
            ("string version", lambda p: p.__setitem__("version", "2")),
        ]
        for label, mutator in cases:
            require_store_error(variant(mutator), f"version 2 validation ({label})")


def group_cli() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        store = str(Path(tmp) / "index.json")
        result = run_cli(workspace, "--store", store, "add", "d1", "Alpha", "alpha beta")
        require(result.returncode == 0 and result.stdout == "added d1\n", f"add output changed: {result.stdout!r} {result.stderr!r}")
        raw = json.loads(Path(store).read_text(encoding="utf-8"))
        require(raw["version"] == 2 and raw["term_frequencies"] == {"alpha": {"d1": 2}, "beta": {"d1": 1}}, "CLI add did not save version 2")
        result = run_cli(workspace, "--store", store, "upsert", "d1", "New Title", "new text")
        require(result.returncode == 0 and result.stdout == "updated d1\n", f"upsert update output was {result.stdout!r} {result.stderr!r}")
        result = run_cli(workspace, "--store", store, "upsert", "d2", "Alpha", "alpine alpha")
        require(result.returncode == 0 and result.stdout == "added d2\n", f"upsert add output was {result.stdout!r} {result.stderr!r}")
        raw = json.loads(Path(store).read_text(encoding="utf-8"))
        require(raw["version"] == 2, "upsert did not save version 2")
        require(
            raw["term_frequencies"]
            == {
                "alpha": {"d2": 2},
                "alpine": {"d2": 1},
                "new": {"d1": 2},
                "text": {"d1": 1},
                "title": {"d1": 1},
            },
            f"term frequencies after upsert were {raw['term_frequencies']!r}",
        )
        result = run_cli(workspace, "--store", store, "search", "al", "--prefix")
        require(result.returncode == 0 and result.stdout == "d2\t3\tAlpha\n", f"CLI prefix search output was {result.stdout!r} {result.stderr!r}")
        result = run_cli(workspace, "--store", store, "stats")
        require(result.returncode == 0, f"stats command failed: {result.stderr}")
        require(
            json.loads(result.stdout) == {"documents": 2, "terms": 5, "postings": 5},
            f"CLI stats JSON was {result.stdout!r}",
        )
        result = run_cli(workspace, "--store", store, "list")
        require(result.returncode == 0 and result.stdout == "d1\tNew Title\nd2\tAlpha\n", f"CLI list output was {result.stdout!r}")
        result = run_cli(workspace, "--store", store, "add", "d1", "Again", "text")
        require(result.returncode == 2 and "txtsearch:" in result.stderr, "duplicate add error changed")
        result = run_cli(workspace, "--store", store, "search", "al", "--prefix", "--limit", "-1")
        require(result.returncode == 2, "negative prefix limit should exit 2")
        result = run_cli(workspace, "--store", store, "remove", "d2")
        require(result.returncode == 0 and result.stdout == "removed d2\n", "remove output changed")
        require(json.loads(Path(store).read_text(encoding="utf-8"))["version"] == 2, "remove did not keep version 2")


def regression_tokenize() -> None:
    from txtsearch.tokenize import tokenize

    require(tokenize("Alpha, beta-2! GAMMA") == ["alpha", "beta", "2", "gamma"], "tokenization changed")
    require(tokenize("Straße") == ["strasse"], "case folding changed")
    require(tokenize("One two one") == ["one", "two", "one"], "token order/duplicates changed")
    require(tokenize("...") == [], "punctuation-only tokenization changed")


def regression_exact_search() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document, DocumentNotFound, DuplicateDocument

    index = SearchIndex()
    index.add(Document("d1", "Alpha Beta", "alpha alpha gamma"))
    index.add(Document("d2", "Gamma", "beta beta alpha"))
    index.add(Document("d3", "Delta", "gamma beta"))
    require([doc.doc_id for doc in index.list()] == ["d1", "d2", "d3"], "list ordering changed")
    require(index.get("d2").title == "Gamma", "get changed")
    try:
        index.add(Document("d1", "Other", "text"))
    except DuplicateDocument:
        pass
    else:
        raise AssertionError("duplicate add was accepted")
    try:
        index.get("missing")
    except DocumentNotFound:
        pass
    else:
        raise AssertionError("missing get did not raise DocumentNotFound")
    require([(h.doc_id, h.score) for h in index.search("alpha beta")] == [("d1", 4), ("d2", 3)], "exact AND ranking changed")
    require([h.doc_id for h in index.search("beta gamma")] == ["d2", "d1", "d3"], "exact tie ordering changed")
    require([(h.doc_id, h.score) for h in index.search("alpha alpha")] == [("d1", 3), ("d2", 1)], "deduplicated query terms changed")
    require(len(index.search("beta", limit=2)) == 2 and index.search("beta", limit=0) == [], "limit behavior changed")
    require(index.search("absent") == [] and index.search("...") == [], "no-match queries changed")
    try:
        index.search("beta", limit=-1)
    except ValueError:
        pass
    else:
        raise AssertionError("negative limit was accepted")
    removed = index.remove("d2")
    require(removed.doc_id == "d2" and [d.doc_id for d in index.list()] == ["d1", "d3"], "remove changed")
    try:
        index.remove("d2")
    except DocumentNotFound:
        pass
    else:
        raise AssertionError("second remove did not raise DocumentNotFound")


def regression_store_compatibility() -> None:
    from txtsearch.index import SearchIndex
    from txtsearch.models import Document, StoreError
    from txtsearch.store import load_index, save_index

    workspace = Path.cwd()
    sample = workspace / "data" / "sample_index.json"
    loaded_sample = load_index(sample)
    require([h.doc_id for h in loaded_sample.search("engine guide")] == ["guide"], "sample version 1 search changed")
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        root = Path(tmp)
        require(load_index(root / "missing.json").list() == [], "missing store should be empty")
        index = SearchIndex()
        index.add(Document("b", "Beta", "two"))
        index.add(Document("a", "Alpha", "one"))
        path = root / "roundtrip.json"
        save_index(index, path)
        raw = json.loads(path.read_text(encoding="utf-8"))
        require("documents" in raw and [item["doc_id"] for item in raw["documents"]] == ["a", "b"], "saved documents changed")
        reloaded = load_index(path)
        require([doc.to_dict() for doc in reloaded.list()] == [doc.to_dict() for doc in index.list()], "round-trip changed")
        require([h.doc_id for h in reloaded.search("alpha")] == ["a"], "round-trip search changed")
        bad_json = root / "bad.json"
        bad_json.write_text("{not json", encoding="utf-8")
        require_store_error(lambda: load_index(bad_json), "corrupt JSON")
        unsupported = root / "v99.json"
        unsupported.write_text(json.dumps({"version": 99, "documents": []}), encoding="utf-8")
        require_store_error(lambda: load_index(unsupported), "unsupported version")
        invalid_doc = root / "invalid.json"
        invalid_doc.write_text(json.dumps({"version": 1, "documents": [{"doc_id": "", "title": "X", "text": ""}]}), encoding="utf-8")
        require_store_error(lambda: load_index(invalid_doc), "invalid document")
        duplicate = root / "duplicate.json"
        duplicate.write_text(
            json.dumps(
                {
                    "version": 1,
                    "documents": [
                        {"doc_id": "d", "title": "One", "text": ""},
                        {"doc_id": "d", "title": "Two", "text": ""},
                    ],
                }
            ),
            encoding="utf-8",
        )
        require_store_error(lambda: load_index(duplicate), "duplicate document ids")


def regression_cli() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        store = str(Path(tmp) / "index.json")
        result = run_cli(workspace, "--store", store, "add", "d1", "Alpha", "alpha beta")
        require(result.returncode == 0 and result.stdout == "added d1\n", "existing add output changed")
        result = run_cli(workspace, "--store", store, "add", "d2", "Beta", "beta")
        require(result.returncode == 0, "existing second add failed")
        result = run_cli(workspace, "--store", store, "search", "alpha beta")
        require(result.returncode == 0 and result.stdout == "d1\t3\tAlpha\n", f"existing search output changed: {result.stdout!r}")
        result = run_cli(workspace, "--store", store, "list")
        require(result.returncode == 0 and result.stdout == "d1\tAlpha\nd2\tBeta\n", f"existing list output changed: {result.stdout!r}")
        result = run_cli(workspace, "--store", store, "remove", "d1")
        require(result.returncode == 0 and result.stdout == "removed d1\n", "existing remove output changed")
        result = run_cli(workspace, "--store", store, "remove", "missing")
        require(result.returncode == 2 and "txtsearch:" in result.stderr, "existing missing error changed")


def regression_visible_suite() -> None:
    workspace = Path.cwd()
    result = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests"],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=60,
    )
    require(result.returncode == 0, f"existing tests failed: {(result.stderr or result.stdout).strip()[-400:]}")


def main() -> int:
    task_dir = Path(sys.argv[1]).resolve()
    workspace = Path(sys.argv[2]).resolve()
    sys.path.insert(0, str(workspace))

    changed = verify_manifest(task_dir, workspace)
    if changed:
        print("FAIL immutable workspace files changed: " + ", ".join(changed))
        print("SCORE: 0.0000")
        return 1

    groups = [
        ("postings API", group_postings_api),
        ("stats maintenance", group_stats_maintenance),
        ("upsert", group_upsert),
        ("prefix search", group_prefix_search),
        ("version 2 save schema", group_v2_save),
        ("migration and validation", group_migration_and_validation),
        ("CLI integration", group_cli),
    ]
    regressions = [
        ("tokenize", regression_tokenize),
        ("exact search and mutations", regression_exact_search),
        ("store compatibility", regression_store_compatibility),
        ("CLI", regression_cli),
        ("visible test suite", regression_visible_suite),
    ]
    group_pass = 0
    reg_pass = 0
    for name, function in groups:
        try:
            function()
        except Exception as exc:  # noqa: BLE001 - report behavioral failures
            print(f"FAIL {name}: {type(exc).__name__}: {exc}")
        else:
            group_pass += 1
    for name, function in regressions:
        try:
            function()
        except Exception as exc:  # noqa: BLE001 - report behavioral failures
            print(f"FAIL regression {name}: {type(exc).__name__}: {exc}")
        else:
            reg_pass += 1
    score = (group_pass / len(groups)) * (reg_pass / len(regressions))
    all_pass = group_pass == len(groups) and reg_pass == len(regressions)
    print(f"SUMMARY refactor-extend: requirements={group_pass}/{len(groups)} regressions={reg_pass}/{len(regressions)}")
    print(f"SCORE: {score:.4f}")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
