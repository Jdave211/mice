"""Command-line interface for txtsearch."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from .index import SearchIndex
from .models import Document, SearchError
from .store import load_index, save_index


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="txtsearch", description="Manage a persistent text index.")
    parser.add_argument("--store", default="txtsearch.json", help="index JSON file")
    commands = parser.add_subparsers(dest="command", required=True)

    add = commands.add_parser("add", help="add a document")
    add.add_argument("doc_id")
    add.add_argument("title")
    add.add_argument("text")

    remove = commands.add_parser("remove", help="remove a document")
    remove.add_argument("doc_id")

    commands.add_parser("list", help="list indexed document ids and titles")

    search = commands.add_parser("search", help="search indexed documents")
    search.add_argument("query")
    search.add_argument("--limit", type=int)
    return parser


def _render_hits(index: SearchIndex, query: str, limit: int | None) -> str:
    hits = index.search(query, limit=limit)
    if not hits:
        return "No matches.\n"
    return "".join(f"{hit.doc_id}\t{hit.score}\t{hit.title}\n" for hit in hits)


def main(
    argv: Sequence[str] | None = None,
    stdout: object | None = None,
    stderr: object | None = None,
) -> int:
    args = build_parser().parse_args(argv)
    out = sys.stdout if stdout is None else stdout
    err = sys.stderr if stderr is None else stderr
    try:
        index = load_index(args.store)
        if args.command == "add":
            document = Document(args.doc_id, args.title, args.text)
            index.add(document)
            save_index(index, args.store)
            out.write(f"added {document.doc_id}\n")
        elif args.command == "remove":
            document = index.remove(args.doc_id)
            save_index(index, args.store)
            out.write(f"removed {document.doc_id}\n")
        elif args.command == "list":
            documents = index.list()
            if not documents:
                out.write("No documents.\n")
            else:
                out.write("".join(f"{doc.doc_id}\t{doc.title}\n" for doc in documents))
        else:
            out.write(_render_hits(index, args.query, args.limit))
    except (SearchError, ValueError) as exc:
        print(f"txtsearch: {exc}", file=err)
        return 2
    return 0
