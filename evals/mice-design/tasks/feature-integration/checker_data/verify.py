#!/usr/bin/env python3
"""Behavioral checks for feature-integration."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from datetime import date, timedelta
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
        [sys.executable, "-m", "shelflog", *args],
        cwd=workspace,
        env=python_env(workspace),
        capture_output=True,
        text=True,
        timeout=30,
    )


def expect_validation(function, label: str) -> None:
    from shelflog.models import ValidationError

    try:
        function()
    except ValidationError:
        return
    except Exception as exc:  # noqa: BLE001
        raise AssertionError(f"{label} raised {type(exc).__name__} instead of ValidationError: {exc}") from exc
    raise AssertionError(f"{label} did not raise ValidationError")


def group_loan_models() -> None:
    from shelflog.models import Book, Loan, ValidationError

    loan = Loan("Ana", date(2026, 3, 1), date(2026, 3, 15))
    require(
        loan.to_dict()
        == {"borrower": "Ana", "checked_out": "2026-03-01", "due_date": "2026-03-15"},
        f"Loan.to_dict() was {loan.to_dict()!r}",
    )
    book = Book("B1", "Title", "Author", 2000, ("scifi",), loan=loan)
    data = book.to_dict()
    require(data["loan"] == loan.to_dict(), "Book.to_dict() did not include the loan object")
    require(
        (data["book_id"], data["title"], data["author"], data["year"], data["tags"])
        == ("B1", "Title", "Author", 2000, ["scifi"]),
        "Book.to_dict() changed existing fields",
    )
    require(Book.from_dict(data) == book, "Book.from_dict() did not round-trip a loan")
    legacy = {
        "book_id": "B0",
        "title": "Old",
        "author": "Writer",
        "year": 1999,
        "tags": ["classics"],
    }
    require(Book.from_dict(legacy).loan is None, "legacy book did not default loan to None")
    with_null = dict(legacy, loan=None)
    require(Book.from_dict(with_null).loan is None, "null loan did not load as None")
    require(Book("B2", "T", "A", 2000).to_dict().get("loan") is None, "unloaned Book.to_dict() loan was not null")
    for bad in (
        {"borrower": "Ana", "checked_out": "2026-03-15", "due_date": "2026-03-01"},
        {"borrower": "  ", "checked_out": "2026-03-01", "due_date": "2026-03-02"},
        {"borrower": "Ana", "checked_out": "bad", "due_date": "2026-03-02"},
        {"borrower": "Ana", "checked_out": "2026-03-01"},
    ):
        try:
            Loan.from_dict(bad)
        except ValidationError:
            continue
        raise AssertionError(f"malformed loan was accepted: {bad!r}")


def group_checkout() -> None:
    from shelflog.models import BookNotFound, ValidationError
    from shelflog.store import Library

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        path = Path(tmp) / "catalog.json"
        library = Library(path, clock=lambda: date(2026, 4, 10))
        library.add("B1", "One", "A", 2000)
        library.add("B2", "Two", "B", 2001)
        library.add("B3", "Three", "C", 2002)
        updated = library.checkout("B1", " Ana ", days=10)
        require(
            updated.loan is not None
            and updated.loan.borrower == "Ana"
            and updated.loan.checked_out == date(2026, 4, 10)
            and updated.loan.due_date == date(2026, 4, 20),
            f"checkout loan fields were {updated.loan!r}",
        )
        require(library.get("B1").loan == updated.loan, "checkout did not update the stored book")
        default_loan = library.checkout("B2", "Ben").loan
        require(default_loan is not None and default_loan.due_date == date(2026, 4, 24), "default 14-day checkout was wrong")
        expect_validation(lambda: library.checkout("B1", "Other"), "already loaned checkout")
        expect_validation(lambda: library.checkout("B3", " "), "blank borrower checkout")
        expect_validation(lambda: library.checkout("B3", "Cat", days=0), "zero-day checkout")
        expect_validation(lambda: library.checkout("B3", "Cat", days=-2), "negative-day checkout")
        expect_validation(lambda: library.checkout("B3", "Cat", days=True), "boolean-day checkout")
        require(library.get("B3").loan is None, "failed checkouts modified the book")
        try:
            library.checkout("missing", "Cat")
        except BookNotFound:
            pass
        else:
            raise AssertionError("checkout of a missing book did not raise BookNotFound")


def group_return() -> None:
    from shelflog.models import BookNotFound
    from shelflog.store import Library

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        path = Path(tmp) / "catalog.json"
        today = [date(2026, 5, 1)]
        library = Library(path, clock=lambda: today[0])
        library.add("B1", "One", "A", 2000)
        library.checkout("B1", "Ana", days=3)
        returned = library.return_book("B1")
        require(returned.loan is None, "return_book did not clear the loan on the returned value")
        require(library.get("B1").loan is None, "return_book did not clear the stored loan")
        reloaded = Library(path, clock=lambda: today[0])
        require(reloaded.get("B1").loan is None, "returned state was not persisted")
        expect_validation(lambda: reloaded.return_book("B1"), "return of an available book")
        try:
            reloaded.return_book("missing")
        except BookNotFound:
            pass
        else:
            raise AssertionError("return of a missing book did not raise BookNotFound")
        today[0] = date(2026, 5, 10)
        second = reloaded.checkout("B1", "Ben", days=1)
        require(
            second.loan is not None
            and second.loan.checked_out == date(2026, 5, 10)
            and second.loan.due_date == date(2026, 5, 11),
            "book could not be checked out again after return",
        )


def group_overdue() -> None:
    from shelflog.store import Library

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        library = Library(Path(tmp) / "catalog.json", clock=lambda: date(2026, 1, 1))
        for book_id in ("B1", "B2", "B3", "B4"):
            library.add(book_id, book_id, "Author", 2000)
        library.checkout("B1", "Ana", days=5)
        library.checkout("B2", "Ben", days=3)
        library.checkout("B3", "Cat", days=5)
        require(
            [book.book_id for book in library.overdue(as_of=date(2026, 1, 6))] == ["B2"],
            "due date equal to as_of must not be overdue",
        )
        require(
            [book.book_id for book in library.overdue(as_of=date(2026, 1, 7))] == ["B2", "B1", "B3"],
            "overdue order must be due date then book id",
        )
        require(library.overdue(as_of=date(2026, 1, 1)) == [], "future loans were reported overdue")
        require(library.overdue() == [], "default clock overdue result was wrong")


def group_list_filters() -> None:
    from shelflog.store import Library

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        library = Library(Path(tmp) / "catalog.json", clock=lambda: date(2026, 1, 1))
        library.add("B1", "One", "A", 2000, ("scifi",))
        library.add("B2", "Two", "B", 2001, ("scifi",))
        library.add("B3", "Three", "C", 2002, ("classics",))
        library.add("B4", "Four", "D", 2003, ("scifi",))
        library.checkout("B1", "Ana", days=3)
        library.checkout("B2", "Ben", days=10)
        library.checkout("B3", "Ana", days=5)

        def ids(**kwargs):
            return [book.book_id for book in library.list(**kwargs)]

        require(ids() == ["B1", "B2", "B3", "B4"], "unfiltered list order changed")
        require(ids(available=True) == ["B4"], "available=True filter was wrong")
        require(ids(available=False) == ["B1", "B2", "B3"], "available=False filter was wrong")
        require(ids(borrower="  ANA ") == ["B1", "B3"], "borrower filter normalization was wrong")
        require(ids(tag="SCIFI") == ["B1", "B2", "B4"], "tag filter changed")
        require(ids(overdue=True, as_of=date(2026, 1, 6)) == ["B1"], "overdue=True filter was wrong")
        require(
            ids(overdue=False, as_of=date(2026, 1, 6)) == ["B2", "B3", "B4"],
            "overdue=False filter was wrong",
        )
        require(
            ids(tag="scifi", borrower="ana", overdue=True, as_of=date(2026, 1, 6)) == ["B1"],
            "combined filters were not ANDed",
        )
        require(ids(tag="scifi", available=True) == ["B4"], "tag plus available filter was wrong")
        require(ids(available=False, overdue=False, as_of=date(2026, 1, 6)) == ["B2", "B3"], "combined status filter was wrong")
        expect_validation(lambda: library.list(borrower=" "), "blank borrower filter")
        expect_validation(lambda: library.list(available="yes"), "non-boolean available filter")
        expect_validation(lambda: library.list(overdue="yes"), "non-boolean overdue filter")
        expect_validation(lambda: library.list(as_of="2026-01-06"), "non-date as_of filter")


def group_formatters() -> None:
    from shelflog.formatter import format_json, format_table
    from shelflog.models import Book, Loan

    as_of = date(2026, 5, 10)
    books = [
        Book("B1", "Available", "A", 2000, ("x",), None),
        Book("B2", "Checked", "B", 2001, (), Loan("Ana", date(2026, 5, 1), date(2026, 5, 12))),
        Book("B3", "Overdue", "C", 2002, ("y",), Loan("Ben", date(2026, 5, 1), date(2026, 5, 9))),
        Book("B4", "DueToday", "D", 2003, (), Loan("Cat", date(2026, 5, 1), date(2026, 5, 10))),
    ]
    table = format_table(books, as_of=as_of)
    lines = table.splitlines()
    require(lines and lines[0].split()[-1] == "STATUS", f"table header missing STATUS: {lines[0] if lines else ''!r}")
    for column in ("ID", "TITLE", "AUTHOR", "YEAR", "TAGS", "STATUS"):
        require(column in lines[0].split(), f"table header missing {column}")
    by_id = {line.split()[0]: line for line in lines[1:] if line.strip()}
    require("available" in by_id["B1"], f"available status missing: {by_id['B1']!r}")
    require("due 2026-05-12" in by_id["B2"], f"checked-out status missing: {by_id['B2']!r}")
    require("overdue 2026-05-09" in by_id["B3"], f"overdue status missing: {by_id['B3']!r}")
    require("due 2026-05-10" in by_id["B4"] and "overdue" not in by_id["B4"], f"due-today status was wrong: {by_id['B4']!r}")
    require(format_table([], as_of=as_of) == "No books.\n", "empty table rendering changed")

    payload = json.loads(format_json(books, as_of=as_of))
    require(len(payload) == 4, "JSON export length changed")
    expected_keys = {"book_id", "title", "author", "year", "tags", "loan", "status"}
    for item in payload:
        require(set(item) == expected_keys, f"JSON item keys were {sorted(item)}")
    states = {item["book_id"]: item for item in payload}
    require(states["B1"]["status"] == "available" and states["B1"]["loan"] is None, "available JSON state was wrong")
    require(states["B2"]["status"] == "checked_out" and states["B2"]["loan"]["due_date"] == "2026-05-12", "checked-out JSON state was wrong")
    require(states["B3"]["status"] == "overdue" and states["B3"]["loan"]["borrower"] == "Ben", "overdue JSON state was wrong")
    require(states["B4"]["status"] == "checked_out", "a book due on as_of must be checked_out, not overdue")
    require(states["B2"]["loan"] == {"borrower": "Ana", "checked_out": "2026-05-01", "due_date": "2026-05-12"}, "JSON loan object was wrong")


def group_persistence() -> None:
    from shelflog.models import ShelflogError
    from shelflog.store import Library

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        path = Path(tmp) / "catalog.json"
        legacy = {
            "version": 1,
            "books": [
                {
                    "book_id": "B1",
                    "title": "Legacy",
                    "author": "Writer",
                    "year": 1999,
                    "tags": ["classics"],
                }
            ],
        }
        path.write_text(json.dumps(legacy), encoding="utf-8")
        library = Library(path, clock=lambda: date(2026, 6, 1))
        require(library.get("B1").loan is None, "legacy catalog book gained a loan")
        library.checkout("B1", " Ana ", days=7)
        raw = json.loads(path.read_text(encoding="utf-8"))
        require(raw["version"] == 1, f"catalog version changed to {raw.get('version')!r}")
        saved_book = raw["books"][0]
        require(
            saved_book.get("loan")
            == {"borrower": "Ana", "checked_out": "2026-06-01", "due_date": "2026-06-08"},
            f"saved loan was {saved_book.get('loan')!r}",
        )
        reloaded = Library(path, clock=lambda: date(2026, 6, 2))
        loan = reloaded.get("B1").loan
        require(
            loan is not None
            and loan.borrower == "Ana"
            and loan.checked_out == date(2026, 6, 1)
            and loan.due_date == date(2026, 6, 8),
            f"reloaded loan was {loan!r}",
        )
        reloaded.return_book("B1")
        raw_after = json.loads(path.read_text(encoding="utf-8"))
        require(raw_after["books"][0].get("loan") is None, "saved return did not clear loan data")
        require(Library(path).get("B1").loan is None, "reloaded return state was wrong")

        bad = json.loads(json.dumps(legacy))
        bad["books"][0]["loan"] = {
            "borrower": "Ana",
            "checked_out": "2026-06-08",
            "due_date": "2026-06-01",
        }
        bad_path = Path(tmp) / "bad.json"
        bad_path.write_text(json.dumps(bad), encoding="utf-8")
        try:
            Library(bad_path)
        except ShelflogError:
            pass
        else:
            raise AssertionError("catalog with an inverted loan date range was accepted")


def group_cli() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        db = str(Path(tmp) / "catalog.json")
        for book_id, title, tags in (
            ("B1", "One", "SciFi,classics"),
            ("B2", "Two", "scifi"),
            ("B3", "Three", ""),
        ):
            result = run_cli(workspace, "--db", db, "add", book_id, title, "--author", "A", "--year", "2000", "--tags", tags)
            require(result.returncode == 0, f"add {book_id} failed: {result.stderr}")
        result = run_cli(workspace, "--db", db, "checkout", "B1", "--borrower", " Ana ", "--days", "5")
        require(result.returncode == 0, f"checkout B1 failed: {result.stderr}")
        result = run_cli(workspace, "--db", db, "checkout", "B2", "--borrower", "Ben", "--days", "20")
        require(result.returncode == 0, f"checkout B2 failed: {result.stderr}")
        raw = json.loads(Path(db).read_text(encoding="utf-8"))
        saved = {item["book_id"]: item for item in raw["books"]}
        require(saved["B1"].get("loan", {}).get("borrower") == "Ana", "CLI checkout did not persist borrower")
        due = date.fromisoformat(saved["B1"]["loan"]["due_date"])
        checked = date.fromisoformat(saved["B1"]["loan"]["checked_out"])
        require((due - checked).days == 5, "CLI checkout due date was wrong")

        result = run_cli(workspace, "--db", db, "overdue", "--as-of", due.isoformat(), "--format", "json")
        require(result.returncode == 0, f"overdue command failed: {result.stderr}")
        require(json.loads(result.stdout) == [], "book due on as-of must not be listed overdue")
        result = run_cli(workspace, "--db", db, "overdue", "--as-of", (due + timedelta(days=1)).isoformat(), "--format", "json")
        require(result.returncode == 0, f"overdue JSON failed: {result.stderr}")
        payload = json.loads(result.stdout)
        require([item["book_id"] for item in payload] == ["B1"], f"overdue JSON returned {payload!r}")
        require(payload[0]["status"] == "overdue", "overdue JSON status was wrong")
        result = run_cli(workspace, "--db", db, "overdue", "--as-of", (due + timedelta(days=1)).isoformat())
        require(result.returncode == 0 and "B1" in result.stdout and "overdue" in result.stdout, "overdue table output was wrong")

        result = run_cli(workspace, "--db", db, "list", "--loaned", "--borrower", "ANA", "--as-of", checked.isoformat(), "--format", "json")
        require(result.returncode == 0, f"list borrower failed: {result.stderr}")
        payload = json.loads(result.stdout)
        require([item["book_id"] for item in payload] == ["B1"], f"list --loaned --borrower returned {payload!r}")
        require(payload[0]["status"] == "checked_out", "loaned book status was wrong")
        result = run_cli(workspace, "--db", db, "list", "--available", "--as-of", checked.isoformat(), "--format", "json")
        require(result.returncode == 0, f"list available failed: {result.stderr}")
        require([item["book_id"] for item in json.loads(result.stdout)] == ["B3"], "list --available returned wrong ids")
        result = run_cli(workspace, "--db", db, "list", "--overdue", "--as-of", (due + timedelta(days=1)).isoformat(), "--format", "json")
        require(result.returncode == 0, f"list overdue flag failed: {result.stderr}")
        require([item["book_id"] for item in json.loads(result.stdout)] == ["B1"], "list --overdue returned wrong ids")

        result = run_cli(workspace, "--db", db, "return", "B1")
        require(result.returncode == 0, f"return command failed: {result.stderr}")
        result = run_cli(workspace, "--db", db, "list", "--available", "--as-of", checked.isoformat(), "--format", "json")
        require(result.returncode == 0 and [item["book_id"] for item in json.loads(result.stdout)] == ["B1", "B3"], "return command did not persist")
        for args in (
            ("checkout", "B2", "--borrower", "Other"),
            ("checkout", "B1", "--borrower", " ", "--days", "1"),
            ("checkout", "B1", "--borrower", "Ana", "--days", "0"),
            ("checkout", "missing", "--borrower", "Ana"),
            ("return", "B1"),
        ):
            result = run_cli(workspace, "--db", db, *args)
            require(result.returncode == 2, f"invalid command {args} returned {result.returncode}")
        for args in (
            ("list", "--available", "--loaned"),
            ("list", "--as-of", "2026-1-1"),
            ("overdue", "--as-of", "not-a-date"),
        ):
            result = run_cli(workspace, "--db", db, *args)
            require(result.returncode == 2, f"invalid options {args} returned {result.returncode}")
            require(bool(result.stderr.strip()), f"invalid options {args} produced no stderr")


def regression_parser() -> None:
    from shelflog.models import ValidationError
    from shelflog.parser import parse_tags, parse_year

    require(parse_tags(" SciFi, classics ,scifi,, ") == ("scifi", "classics"), "tag parsing changed")
    require(parse_tags(None) == (), "None tag parsing changed")
    require(parse_year(1969) == 1969 and parse_year(" 1999 ") == 1999, "year parsing changed")
    for bad in ("abc", "999", "3000", True):
        try:
            parse_year(bad)
        except ValidationError:
            continue
        raise AssertionError(f"invalid year accepted: {bad!r}")


def regression_store() -> None:
    from shelflog.models import BookNotFound, DuplicateBook, ValidationError
    from shelflog.store import Library

    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        path = Path(tmp) / "catalog.json"
        library = Library(path)
        library.add("B-2", "Second", "Author B", 2001, ("SciFi",))
        library.add("B-1", "First", "Author A", "1999", ("classics", "Classics"))
        require([book.book_id for book in library.list()] == ["B-1", "B-2"], "library id ordering changed")
        require(library.get("B-2").tags == ("scifi",), "tag storage changed")
        require([book.book_id for book in library.list(tag="SCIFI")] == ["B-2"], "tag filtering changed")
        reloaded = Library(path)
        require([book.title for book in reloaded.list()] == ["First", "Second"], "persistence round-trip changed")
        raw = json.loads(path.read_text(encoding="utf-8"))
        require(raw["version"] == 1 and raw["books"][0]["book_id"] == "B-1", "catalog layout changed")
        for action, expected in (
            (lambda: reloaded.add("B-1", "Again", "A", 2000), DuplicateBook),
            (lambda: reloaded.get("missing"), BookNotFound),
            (lambda: reloaded.add("B-3", "", "A", 2000), ValidationError),
        ):
            try:
                action()
            except expected:
                continue
            raise AssertionError(f"expected {expected.__name__}")
        removed = reloaded.remove("B-2")
        require(removed.book_id == "B-2" and [book.book_id for book in reloaded.list()] == ["B-1"], "remove behavior changed")


def regression_formatters() -> None:
    from shelflog.formatter import format_json, format_table
    from shelflog.models import Book

    books = [Book("B1", "First Book", "Ada Author", 1999, ("classics",))]
    table = format_table(books)
    require(table != "No books.\n" and "First Book" in table and "classics" in table, "table output changed")
    for column in ("ID", "TITLE", "AUTHOR", "YEAR", "TAGS"):
        require(column in table.splitlines()[0].split(), f"table lost {column}")
    parsed = json.loads(format_json(books))
    require(len(parsed) == 1, "JSON list length changed")
    expected = {"book_id": "B1", "title": "First Book", "author": "Ada Author", "year": 1999, "tags": ["classics"]}
    for key, value in expected.items():
        require(parsed[0].get(key) == value, f"JSON field {key} changed")
    require(format_table([]) == "No books.\n", "empty table output changed")


def regression_cli() -> None:
    workspace = Path.cwd()
    with tempfile.TemporaryDirectory(dir=workspace) as tmp:
        db = str(Path(tmp) / "catalog.json")
        result = run_cli(workspace, "--db", db, "add", "B-1", "First", "--author", "Ada", "--year", "1999", "--tags", "Classics, sci")
        require(result.returncode == 0 and result.stdout == "Added B-1\n", f"add output changed: {result.stdout!r}")
        result = run_cli(workspace, "--db", db, "add", "B-2", "Second", "--author", "Ben", "--year", "2005", "--tags", "scifi")
        require(result.returncode == 0, "second add failed")
        result = run_cli(workspace, "--db", db, "list", "--tag", "SCIFI", "--format", "json")
        require(result.returncode == 0, f"list failed: {result.stderr}")
        parsed = json.loads(result.stdout)
        require([item["book_id"] for item in parsed] == ["B-2"] and parsed[0]["title"] == "Second", "list JSON changed")
        result = run_cli(workspace, "--db", db, "remove", "B-2")
        require(result.returncode == 0 and result.stdout == "Removed B-2\n", "remove output changed")
        result = run_cli(workspace, "--db", db, "remove", "missing")
        require(result.returncode == 2 and "shelflog:" in result.stderr, "missing remove error changed")
        result = run_cli(workspace, "--db", db, "add", "B-1", "Again", "--author", "Ada", "--year", "1999")
        require(result.returncode == 2 and "shelflog:" in result.stderr, "duplicate add error changed")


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
        ("loan models and serialization", group_loan_models),
        ("checkout", group_checkout),
        ("return_book", group_return),
        ("overdue", group_overdue),
        ("list filters", group_list_filters),
        ("formatters", group_formatters),
        ("persistence compatibility", group_persistence),
        ("CLI integration", group_cli),
    ]
    regressions = [
        ("parser", regression_parser),
        ("store", regression_store),
        ("formatters", regression_formatters),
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
    print(f"SUMMARY feature-integration: requirements={group_pass}/{len(groups)} regressions={reg_pass}/{len(regressions)}")
    print(f"SCORE: {score:.4f}")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
