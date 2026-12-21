"""Command-line interface for shelflog."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from .formatter import format_json, format_table
from .models import ShelflogError
from .parser import parse_date, parse_tags, parse_year
from .store import Library


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="shelflog", description="Manage a persistent book catalog.")
    parser.add_argument("--db", default="shelflog.json", help="catalog JSON file")
    commands = parser.add_subparsers(dest="command", required=True)

    add = commands.add_parser("add", help="add a book")
    add.add_argument("book_id")
    add.add_argument("title")
    add.add_argument("--author", required=True)
    add.add_argument("--year", required=True)
    add.add_argument("--tags", default="")

    listing = commands.add_parser("list", help="list books")
    listing.add_argument("--tag")
    status = listing.add_mutually_exclusive_group()
    status.add_argument("--available", action="store_true", help="only available books")
    status.add_argument("--loaned", action="store_true", help="only checked-out books")
    listing.add_argument("--borrower", help="only books currently held by this borrower")
    listing.add_argument("--overdue", action="store_true", help="only overdue books")
    listing.add_argument("--as-of", dest="as_of", metavar="YYYY-MM-DD")
    listing.add_argument("--format", choices=("table", "json"), default="table")

    remove = commands.add_parser("remove", help="remove a book")
    remove.add_argument("book_id")

    checkout = commands.add_parser("checkout", help="check out a book")
    checkout.add_argument("book_id")
    checkout.add_argument("--borrower", required=True)
    checkout.add_argument("--days", type=int, default=14)

    returned = commands.add_parser("return", help="return a checked-out book")
    returned.add_argument("book_id")

    overdue = commands.add_parser("overdue", help="list overdue books")
    overdue.add_argument("--as-of", dest="as_of", metavar="YYYY-MM-DD")
    overdue.add_argument("--format", choices=("table", "json"), default="table")
    return parser


def _render_books(books, output_format: str, as_of) -> str:
    return format_json(books, as_of=as_of) if output_format == "json" else format_table(books, as_of=as_of)


def main(
    argv: Sequence[str] | None = None,
    stdout: object | None = None,
    stderr: object | None = None,
) -> int:
    args = build_parser().parse_args(argv)
    out = sys.stdout if stdout is None else stdout
    err = sys.stderr if stderr is None else stderr
    try:
        library = Library(args.db)
        if args.command == "add":
            book = library.add(
                args.book_id,
                args.title,
                args.author,
                parse_year(args.year),
                parse_tags(args.tags),
            )
            out.write(f"Added {book.book_id}\n")
        elif args.command == "remove":
            book = library.remove(args.book_id)
            out.write(f"Removed {book.book_id}\n")
        elif args.command == "checkout":
            book = library.checkout(args.book_id, args.borrower, days=args.days)
            out.write(
                f"Checked out {book.book_id} to {book.loan.borrower} "
                f"(due {book.loan.due_date.isoformat()})\n"
            )
        elif args.command == "return":
            book = library.return_book(args.book_id)
            out.write(f"Returned {book.book_id}\n")
        elif args.command == "overdue":
            as_of = parse_date(args.as_of) if args.as_of is not None else None
            day = as_of if as_of is not None else library.clock()
            books = library.overdue(as_of=day)
            out.write(_render_books(books, args.format, day))
        else:
            as_of = parse_date(args.as_of) if args.as_of is not None else None
            day = as_of if as_of is not None else library.clock()
            available = True if args.available else (False if args.loaned else None)
            books = library.list(
                tag=args.tag,
                available=available,
                borrower=args.borrower,
                overdue=True if args.overdue else None,
                as_of=day,
            )
            out.write(_render_books(books, args.format, day))
    except (ShelflogError, ValueError) as exc:
        print(f"shelflog: {exc}", file=err)
        return 2
    return 0
