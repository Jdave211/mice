"""Command-line interface for shelflog."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from .formatter import format_json, format_table
from .models import ShelflogError
from .parser import parse_tags, parse_year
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
    listing.add_argument("--format", choices=("table", "json"), default="table")

    remove = commands.add_parser("remove", help="remove a book")
    remove.add_argument("book_id")
    return parser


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
        else:
            books = library.list(tag=args.tag)
            out.write(
                format_json(books)
                if args.format == "json"
                else format_table(books)
            )
    except (ShelflogError, ValueError) as exc:
        print(f"shelflog: {exc}", file=err)
        return 2
    return 0
