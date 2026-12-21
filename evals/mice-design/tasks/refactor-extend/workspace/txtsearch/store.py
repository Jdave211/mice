"""JSON persistence for a SearchIndex."""

from __future__ import annotations

import json
from pathlib import Path

from .index import SearchIndex
from .models import Document, SearchError, StoreError

FORMAT_VERSION = 1


def save_index(index: SearchIndex, path: str | Path) -> None:
    """Write a version 1 index file atomically."""
    target = Path(path)
    payload = {
        "version": FORMAT_VERSION,
        "documents": [document.to_dict() for document in index.list()],
    }
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(target.name + ".tmp")
        temp.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        temp.replace(target)
    except OSError as exc:
        raise StoreError(f"cannot write index {target}: {exc}") from exc


def load_index(path: str | Path) -> SearchIndex:
    """Load a version 1 index file, returning an empty index if absent."""
    source = Path(path)
    if not source.exists():
        return SearchIndex()
    try:
        data = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise StoreError(f"cannot read index {source}: {exc}") from exc
    if not isinstance(data, dict) or data.get("version") != FORMAT_VERSION:
        raise StoreError("unsupported index format")
    entries = data.get("documents")
    if not isinstance(entries, list):
        raise StoreError("index documents must be a list")
    index = SearchIndex()
    for entry in entries:
        document = Document.from_dict(entry)
        try:
            index.add(document)
        except SearchError as exc:
            raise StoreError(f"invalid index: {exc}") from exc
    return index
